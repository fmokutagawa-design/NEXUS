const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createDiskSnapshotStore } = require('./diskSnapshots.cjs');

async function fixture(t, options) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-disk-snapshots-'));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    return { root, ...createDiskSnapshotStore(root, options) };
}

test('compressed history survives reopening and preserves a 410,000-character manuscript', async t => {
    const store = await fixture(t);
    const filePath = '/作品/長編.txt';
    const line = '　「｜硝子《がらす》」𠮷😀［＃傍点］\r\n';
    const manuscript = line.repeat(Math.ceil(410000 / line.length)) + '［METADATA］\ntags: [試験]\n［/METADATA］\n';
    const saved = await store.save(filePath, manuscript);
    assert.ok(saved.bytes < Buffer.byteLength(manuscript));
    const reopened = createDiskSnapshotStore(store.root);
    assert.deepEqual(await reopened.list(filePath), [saved]);
    assert.equal(await reopened.read(filePath, saved.id), manuscript);
});

test('concurrent writes retain the newest thirty versions even with the same clock time', async t => {
    const store = await fixture(t, { now: () => 1765400000000 });
    const filePath = '/作品/長編.txt';
    await Promise.all(Array.from({ length: 33 }, (_, index) => store.save(filePath, `版${index}`)));
    const entries = await store.list(filePath);
    assert.equal(entries.length, 30);
    assert.equal(new Set(entries.map(entry => entry.id)).size, 30);
    const texts = await Promise.all(entries.map(entry => store.read(filePath, entry.id)));
    assert.deepEqual(texts, Array.from({ length: 30 }, (_, index) => `版${index + 3}`));
});

test('the same filename in different projects has separate history and can be deleted independently', async t => {
    const store = await fixture(t);
    const first = '/作品1/序章.txt';
    const second = '/作品2/序章.txt';
    const entry = await store.save(first, '一');
    await store.save(second, '二');
    assert.deepEqual((await store.groups()).map(group => group.filePath).sort(), [first, second]);
    await assert.rejects(store.read(second, entry.id), { code: 'ENOENT' });
    assert.equal((await store.deleteGroups([first])).snapshotCount, 1);
    assert.deepEqual(await store.list(first), []);
    assert.equal((await store.list(second)).length, 1);
    await store.clear(second);
    assert.deepEqual(await store.groups(), []);
});

test('invalid ids and empty snapshots are rejected without preventing the next save', async t => {
    const store = await fixture(t);
    const filePath = '/作品/長編.txt';
    await assert.rejects(store.read(filePath, '../other.txt'), /invalid snapshot id/);
    await assert.rejects(store.save(filePath, ''), /non-empty/);
    await store.save(filePath, '本文');
    assert.equal((await store.list(filePath)).length, 1);
});
