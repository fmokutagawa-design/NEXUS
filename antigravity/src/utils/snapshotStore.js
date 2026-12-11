/**
 * snapshotStore.js
 *
 * 短い原稿は従来の localStorage、長い原稿は Electron のユーザーデータ領域に保存。
 */

const MAX_SNAPSHOTS = 50;
const LS_PREFIX = 'nexus-snap-';

function makeKey(filePath) {
    try {
        return LS_PREFIX + btoa(unescape(encodeURIComponent(filePath))).replace(/=/g, '');
    } catch {
        return LS_PREFIX + filePath.replace(/[^a-zA-Z0-9]/g, '_');
    }
}

function readList(filePath) {
    try {
        const raw = localStorage.getItem(makeKey(filePath));
        return raw ? JSON.parse(raw) : [];
    } catch {
        return [];
    }
}

function writeList(filePath, list) {
    try {
        localStorage.setItem(makeKey(filePath), JSON.stringify(list));
    } catch (e) {
        // localStorage full — trim to 10
        console.warn('localStorage full, trimming snapshots:', e.message);
        try {
            localStorage.setItem(makeKey(filePath), JSON.stringify(list.slice(-10)));
        } catch { throw e; }
    }
}

const SNAPSHOT_CHAR_LIMIT = 100000;

const diskStore = () => globalThis.window?.api?.snapshots;

export function canSnapshot(length) {
    return length <= SNAPSHOT_CHAR_LIMIT || Boolean(diskStore());
}

export function snapshotFilePath(handle) {
    return typeof handle === 'string' ? handle : handle?.handle || handle?.path || handle?.name || '';
}

function storageEntryBytes(key, value) {
    return (String(key || '').length + String(value || '').length) * 2;
}

function getLocalSnapshotGroups() {
    const groups = [];
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (!key?.startsWith(LS_PREFIX)) continue;
            const raw = localStorage.getItem(key) || '[]';
            let snapshots;
            try { snapshots = JSON.parse(raw); } catch { snapshots = []; }
            if (!Array.isArray(snapshots) || snapshots.length === 0) continue;
            const timestamps = snapshots.map(item => Number(item.timestamp) || 0).filter(Boolean);
            groups.push({
                storageKey: key,
                filePath: snapshots[0]?.filePath || '保存元不明',
                count: snapshots.length,
                bytes: storageEntryBytes(key, raw),
                oldestAt: timestamps.length ? Math.min(...timestamps) : null,
                newestAt: timestamps.length ? Math.max(...timestamps) : null,
            });
        }
    } catch (error) {
        console.warn('Failed to enumerate snapshots:', error);
    }
    return groups;
}

export async function getSnapshotGroups() {
    const groups = new Map(getLocalSnapshotGroups().map(group => [group.filePath, group]));
    for (const disk of (await diskStore()?.groups()) ?? []) {
        const local = groups.get(disk.filePath);
        groups.set(disk.filePath, {
            ...disk,
            storageKey: local?.storageKey ?? disk.filePath,
            count: disk.count + (local?.count ?? 0),
            bytes: disk.bytes + (local?.bytes ?? 0),
            diskBytes: disk.bytes,
            oldestAt: Math.min(disk.oldestAt, local?.oldestAt ?? disk.oldestAt),
            newestAt: Math.max(disk.newestAt, local?.newestAt ?? disk.newestAt),
        });
    }
    return [...groups.values()].sort((a, b) => a.filePath.localeCompare(b.filePath, 'ja'));
}

export async function deleteSnapshotGroups(filePaths) {
    const targets = new Set(filePaths || []);
    const selected = (await getSnapshotGroups()).filter(group => targets.has(group.filePath));
    await diskStore()?.deleteGroups([...targets]);
    getLocalSnapshotGroups().filter(group => targets.has(group.filePath))
        .forEach(group => localStorage.removeItem(group.storageKey));
    return {
        groupCount: selected.length,
        snapshotCount: selected.reduce((sum, group) => sum + group.count, 0),
        bytes: selected.reduce((sum, group) => sum + group.bytes, 0),
    };
}

export function getLocalStorageBreakdown() {
    const result = { snapshotBytes: 0, draftBytes: 0, otherBytes: 0, totalBytes: 0 };
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            const value = localStorage.getItem(key) || '';
            const bytes = storageEntryBytes(key, value);
            result.totalBytes += bytes;
            if (key?.startsWith(LS_PREFIX)) result.snapshotBytes += bytes;
            else if (key === 'novel-editor-text') result.draftBytes += bytes;
            else result.otherBytes += bytes;
        }
    } catch (error) {
        console.warn('Failed to calculate local storage usage:', error);
    }
    return result;
}

export async function saveSnapshot(filePath, content, charCount) {
    if (!filePath || !content) return false;
    if (content.length > SNAPSHOT_CHAR_LIMIT) {
        const disk = diskStore();
        if (!disk) return false;
        await disk.save(filePath, content);
        return true;
    }
    const list = readList(filePath);
    const timestamp = Math.max(Date.now(), (Number(list.at(-1)?.id) || 0) + 1);
    list.push({ id: timestamp, filePath, content, charCount, timestamp });
    if (list.length > MAX_SNAPSHOTS) {
        list.splice(0, list.length - MAX_SNAPSHOTS);
    }
    writeList(filePath, list);
    return true;
}

export async function getSnapshots(filePath) {
    const list = readList(filePath);
    const disk = (await diskStore()?.list(filePath)) ?? [];
    return [...list, ...disk.map(item => ({ ...item, onDisk: true }))]
        .sort((a, b) => b.timestamp - a.timestamp);
}

export async function loadSnapshotContent(snapshot) {
    if (!snapshot.onDisk) return snapshot.content;
    const disk = diskStore();
    if (!disk) throw new Error('スナップショットの保存先にアクセスできません。');
    return disk.read(snapshot.filePath, snapshot.id);
}

export async function clearSnapshots(filePath) {
    await diskStore()?.clear(filePath);
    localStorage.removeItem(makeKey(filePath));
}
