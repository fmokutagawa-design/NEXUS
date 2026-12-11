const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { promisify } = require('node:util');
const { gzip, gunzip } = require('node:zlib');

const compress = promisify(gzip);
const decompress = promisify(gunzip);
const GENERATIONS = 30;
const SNAPSHOT_ID = /^(\d{13})-(\d+)$/;
const EXTENSION = '.json.gz';

function groupKey(filePath) {
    if (typeof filePath !== 'string' || !filePath) throw new Error('missing snapshot file path');
    return createHash('sha256').update(filePath).digest('hex');
}

async function filenames(dir) {
    try {
        return await fs.readdir(dir);
    } catch (error) {
        if (error.code === 'ENOENT') return [];
        throw error;
    }
}

async function writeAtomic(target, data) {
    const temporary = `${target}.${randomUUID()}.tmp`;
    try {
        await fs.writeFile(temporary, data, { flag: 'wx', mode: 0o600 });
        await fs.rename(temporary, target);
    } finally {
        await fs.rm(temporary, { force: true });
    }
}

function createDiskSnapshotStore(root, { now = Date.now } = {}) {
    const directory = filePath => path.join(root, groupKey(filePath));
    // Timestamp allocation, retention, and deletion are carried out in order.
    let pending = Promise.resolve();
    function serialize(task) {
        const result = pending.then(task);
        pending = result.catch(() => {});
        return result;
    }

    async function list(filePath) {
        const dir = directory(filePath);
        const entries = await Promise.all((await filenames(dir)).map(async name => {
            if (!name.endsWith(EXTENSION)) return null;
            const id = name.slice(0, -EXTENSION.length);
            const match = SNAPSHOT_ID.exec(id);
            if (!match) return null;
            try {
                const { size } = await fs.stat(path.join(dir, name));
                return { id, timestamp: Number(match[1]), charCount: Number(match[2]), bytes: size, filePath };
            } catch (error) {
                if (error.code === 'ENOENT') return null;
                throw error;
            }
        }));
        return entries.filter(Boolean).sort((left, right) => left.timestamp - right.timestamp);
    }

    function save(filePath, content) {
        return serialize(async () => {
            if (typeof content !== 'string' || !content) {
                throw new Error('snapshot content must be a non-empty string');
            }
            const dir = directory(filePath);
            await fs.mkdir(dir, { recursive: true, mode: 0o700 });
            const existing = await list(filePath);
            if (existing.length === 0) {
                await writeAtomic(path.join(dir, 'source.json'), JSON.stringify(filePath));
            }
            const timestamp = Math.max(now(), (existing.at(-1)?.timestamp ?? 0) + 1);
            const charCount = content.length;
            const id = `${timestamp}-${charCount}`;
            const compressed = await compress(JSON.stringify(content));
            await writeAtomic(path.join(dir, id + EXTENSION), compressed);
            for (const old of existing.slice(0, Math.max(0, existing.length + 1 - GENERATIONS))) {
                await fs.rm(path.join(dir, old.id + EXTENSION), { force: true });
            }
            return { id, timestamp, charCount, bytes: compressed.length, filePath };
        });
    }

    async function read(filePath, id) {
        if (typeof id !== 'string' || !SNAPSHOT_ID.test(id)) throw new Error('invalid snapshot id');
        const compressed = await fs.readFile(path.join(directory(filePath), id + EXTENSION));
        return JSON.parse((await decompress(compressed)).toString('utf8'));
    }

    async function groups() {
        const result = [];
        for (const name of await filenames(root)) {
            if (!/^[0-9a-f]{64}$/.test(name)) continue;
            let filePath;
            try {
                filePath = JSON.parse(await fs.readFile(path.join(root, name, 'source.json'), 'utf8'));
            } catch (error) {
                if (error.code === 'ENOENT') continue;
                throw error;
            }
            if (groupKey(filePath) !== name) continue;
            const entries = await list(filePath);
            if (entries.length === 0) continue;
            result.push({
                filePath,
                count: entries.length,
                bytes: entries.reduce((total, entry) => total + entry.bytes, 0),
                oldestAt: entries[0].timestamp,
                newestAt: entries.at(-1).timestamp,
            });
        }
        return result;
    }

    function deleteGroups(filePaths) {
        return serialize(async () => {
            const paths = [...new Set(filePaths)];
            const removed = { groupCount: 0, snapshotCount: 0, bytes: 0 };
            for (const filePath of paths) {
                const entries = await list(filePath);
                await fs.rm(directory(filePath), { recursive: true, force: true });
                if (entries.length === 0) continue;
                removed.groupCount += 1;
                removed.snapshotCount += entries.length;
                removed.bytes += entries.reduce((total, entry) => total + entry.bytes, 0);
            }
            return removed;
        });
    }

    return {
        save,
        list: filePath => pending.then(() => list(filePath)),
        read,
        groups: () => pending.then(groups),
        deleteGroups,
        clear: filePath => deleteGroups([filePath]),
    };
}

function setupDiskSnapshotHandlers(ipcMain, root) {
    const store = createDiskSnapshotStore(root);
    ipcMain.handle('snapshots:save', (_event, filePath, content) => store.save(filePath, content));
    ipcMain.handle('snapshots:list', (_event, filePath) => store.list(filePath));
    ipcMain.handle('snapshots:read', (_event, filePath, id) => store.read(filePath, id));
    ipcMain.handle('snapshots:clear', (_event, filePath) => store.clear(filePath));
    ipcMain.handle('snapshots:groups', () => store.groups());
    ipcMain.handle('snapshots:deleteGroups', (_event, filePaths) => store.deleteGroups(filePaths));
}

module.exports = { createDiskSnapshotStore, setupDiskSnapshotHandlers };
