import test from 'node:test';
import assert from 'node:assert/strict';
import { runSyncCycle, ConflictingChanges, LocalChanged, syncHostAllowed, type CyclePorts } from '../src/sync/engine';
import type { CloudState, LocalCapture, SyncSnapshot } from '../src/sync/types';

const userId = '00000000-0000-0000-0000-000000000001';
const character = (name = '架空キャラ') => ({ id: 'c1', name, favorite: false, tagIds: [], createdAt: 1, updatedAt: 1 });
const snapshot = (name?: string): SyncSnapshot => ({ formatVersion: 2, stores: { characters: name ? [character(name)] : [] }, files: {} });
const clone = <T>(x: T): T => structuredClone(x);
function setup(local: SyncSnapshot, remote: CloudState = { revision: 0, snapshot: null }, base: SyncSnapshot | null = null) {
  let cloud = clone(remote), onDevice = clone(local);
  const calls: string[] = [];
  const p: CyclePorts = {
    userId, base,
    capture: async () => ({ snapshot: clone(onDevice), blobs: new Map() }),
    recover: async () => { calls.push('recover'); },
    assertActive: async () => {},
    apply: async (expected, next) => { assert.deepEqual(expected.snapshot, onDevice); onDevice = clone(next); calls.push('apply'); return true; },
    transport: {
      read: async () => { calls.push('read'); return clone(cloud); },
      write: async (expected, next) => { assert.equal(expected, cloud.revision); cloud = { revision: expected + 1, snapshot: clone(next) }; calls.push('write'); return clone(cloud); },
      upload: async () => { calls.push('upload'); }, download: async () => { throw new Error('unexpected download'); },
    },
  };
  return { p, calls, local: () => onDevice, cloud: () => cloud, edit: (next: SyncSnapshot) => { onDevice = next; } };
}

test('first phone publishes without treating an empty cloud as deletion', async () => {
  const s = setup(snapshot('端末の架空キャラ'));
  await runSyncCycle(s.p);
  assert.deepEqual(s.cloud().snapshot, s.local());
  assert.deepEqual(s.calls, ['read', 'write', 'apply']);
});
test('empty PC recovers before downloading and never clears the cloud', async () => {
  const s = setup(snapshot(), { revision: 1, snapshot: snapshot('iPhoneの架空キャラ') });
  await runSyncCycle(s.p);
  assert.equal(s.local().stores.characters![0].name, 'iPhoneの架空キャラ');
  assert.deepEqual(s.calls, ['read', 'recover', 'apply']);
});
test('different nonempty first pairing changes neither side until explicitly resolved', async () => {
  const s = setup(snapshot('端末A'), { revision: 1, snapshot: snapshot('端末B') });
  await assert.rejects(runSyncCycle(s.p), ConflictingChanges);
  assert.deepEqual(s.calls, ['read']);
  assert.equal(s.local().stores.characters![0].name, '端末A');
  assert.equal(s.cloud().snapshot!.stores.characters![0].name, '端末B');
});
test('explicit cloud selection creates recovery before local replacement', async () => {
  const s = setup(snapshot('端末A'), { revision: 3, snapshot: snapshot('端末B') });
  await runSyncCycle(s.p, 'cloud');
  assert.deepEqual(s.calls, ['read', 'recover', 'apply']);
  assert.equal(s.local().stores.characters![0].name, '端末B');
});
test('explicit local selection backs up before CAS replacement', async () => {
  const s = setup(snapshot('端末A'), { revision: 3, snapshot: snapshot('端末B') });
  await runSyncCycle(s.p, 'local');
  assert.deepEqual(s.calls, ['read', 'recover', 'write', 'apply']);
  assert.equal(s.cloud().snapshot!.stores.characters![0].name, '端末A');
});
test('CAS rejection never applies remote data locally', async () => {
  const s = setup(snapshot('変更後'), { revision: 1, snapshot: snapshot('変更前') }, snapshot('変更前'));
  s.p.transport.write = async () => { throw new Error('CAS conflict'); };
  await assert.rejects(runSyncCycle(s.p), /CAS conflict/);
  assert.equal(s.calls.includes('apply'), false);
});
test('editing during network work is detected before CAS write', async () => {
  const s = setup(snapshot('作業中'));
  s.p.transport.read = async () => { s.edit(snapshot('新しい編集')); return { revision: 0, snapshot: null }; };
  await assert.rejects(runSyncCycle(s.p), LocalChanged);
  assert.equal(s.calls.includes('write'), false);
  assert.equal(s.calls.includes('apply'), false);
});
test('editing after cloud commit prevents local overwrite', async () => {
  const s = setup(snapshot('作業中'));
  s.p.apply = async () => false;
  await assert.rejects(runSyncCycle(s.p), LocalChanged);
  assert.equal(s.local().stores.characters![0].name, '作業中');
});
test('recovery failure stops before cloud or local writes', async () => {
  const s = setup(snapshot('端末A'), { revision: 2, snapshot: snapshot('端末B') });
  s.p.recover = async () => { throw new Error('quota'); };
  await assert.rejects(runSyncCycle(s.p, 'cloud'), /quota/);
  assert.deepEqual(s.calls, ['read']);
});
test('pause/signout invalidation stops before uploading data', async () => {
  const s = setup(snapshot('端末A'));
  let assertions = 0;
  s.p.assertActive = async () => { if (++assertions > 1) throw new Error('paused'); };
  await assert.rejects(runSyncCycle(s.p), /paused/);
  assert.equal(s.calls.includes('write'), false);
});
test('foreign-owned image path is rejected before download or apply', async () => {
  const s = setup(snapshot());
  const hash = 'a'.repeat(64);
  const image = snapshot('架空');
  image.stores.assets = [{ id: 'a1', name: '架空画像', category: 'その他', mimeType: 'image/png', size: 1, width: 1, height: 1, tagIds: [], favorite: false, memo: '', createdAt: 1, updatedAt: 1 }];
  image.files.a1 = { original: { hash, path: `00000000-0000-0000-0000-000000000002/${hash}`, size: 1, mime: 'image/png' } };
  s.p.transport.read = async () => ({ revision: 1, snapshot: image });
  await assert.rejects(runSyncCycle(s.p), /所有者/);
  assert.equal(s.calls.includes('apply'), false);
});
test('image bytes are verified before commit; damaged downloads preserve device', async () => {
  const s = setup(snapshot());
  const image = snapshot('架空');
  const blob = new Blob(['good'], { type: 'image/png' });
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map((x) => x.toString(16).padStart(2, '0')).join('');
  image.stores.assets = [{ id: 'a1', name: '架空画像', category: 'その他', mimeType: 'image/png', size: 4, width: 1, height: 1, tagIds: [], favorite: false, memo: '', createdAt: 1, updatedAt: 1 }];
  image.files.a1 = { original: { hash, path: `${userId}/${hash}`, mime: 'image/png', size: 4 } };
  s.p.transport.read = async () => ({ revision: 1, snapshot: image });
  s.p.transport.download = async () => new Blob(['evil']);
  await assert.rejects(runSyncCycle(s.p), /画像/);
  assert.equal(s.calls.includes('apply'), false);
});
test('matching snapshots are not uploaded again', async () => {
  const data = snapshot('架空');
  const s = setup(data, { revision: 5, snapshot: data }, data);
  await runSyncCycle(s.p);
  assert.equal(s.calls.includes('write'), false);
});
test('cloud synchronization is disabled on preview and unrelated origins', () => {
  assert.equal(syncHostAllowed('character-base.someone.workers.dev'), false, '配布版ではクラウド同期を使わない');
  assert.equal(syncHostAllowed('localhost'), true);
  assert.equal(syncHostAllowed('preview-character-base.someone.workers.dev'), false);
  assert.equal(syncHostAllowed('character-base.someone.workers.dev.evil.example'), false);
});
