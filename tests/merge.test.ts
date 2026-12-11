import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalJson, mergeSnapshots, snapshotIsEmpty, snapshotsEqual, validateSnapshot } from '../src/sync/merge';
import type { SyncRow, SyncSnapshot } from '../src/sync/types';

const empty = (): SyncSnapshot => ({ formatVersion: 2, stores: {}, files: {} });
const character = (id = 'c1', name = '架空のキャラ'): SyncRow => ({ id, name, favorite: false, tagIds: [], createdAt: 1, updatedAt: 1 });
const field = (id = 's1', fieldKey = 'age', value = '20'): SyncRow => ({ id, characterId: 'c1', variantId: null, worldId: null, fieldKey, value, status: 'confirmed', locked: false, updatedAt: 1 });
const snapshot = (...characters: SyncRow[]): SyncSnapshot => ({ ...empty(), stores: { characters } });
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const withImage = (): SyncSnapshot => {
  const result = snapshot(character());
  const hash = 'a'.repeat(64);
  result.stores.assets = [{ id: 'a1', name: '架空の画像', category: 'その他', mimeType: 'image/png', size: 12, width: 2, height: 2, tagIds: [], favorite: false, memo: '', createdAt: 1, updatedAt: 1 }];
  result.files.a1 = { original: { hash, path: `00000000-0000-0000-0000-000000000001/${hash}`, mime: 'image/png', size: 12 } };
  return result;
};

test('canonical JSON is deterministic and snapshot row order is immaterial', () => {
  assert.equal(canonicalJson({ b: 1, a: { z: 2, x: undefined } }), '{"a":{"z":2},"b":1}');
  assert.equal(snapshotsEqual(snapshot(character('a'), character('b')), snapshot(character('b'), character('a'))), true);
  assert.equal(snapshotsEqual(empty(), { ...empty(), stores: { characters: [] } }), true);
  assert.equal(snapshotIsEmpty(empty()), true);
  assert.equal(snapshotIsEmpty(snapshot(character())), false);
});

test('first pairing seeds an empty side, but stops on different nonempty libraries', () => {
  const data = snapshot(character());
  assert.equal(snapshotsEqual(mergeSnapshots(null, empty(), data).snapshot, data), true);
  assert.equal(snapshotsEqual(mergeSnapshots(null, data, empty()).snapshot, data), true);
  assert.equal(snapshotsEqual(mergeSnapshots(null, data, clone(data)).snapshot, data), true);
  const conflict = mergeSnapshots(null, data, snapshot(character('c2')));
  assert.equal(conflict.snapshot, null);
  assert.deepEqual(conflict.conflicts, [{ store: '*', id: 'first-sync' }]);
});

test('three-way merge preserves independent records without relying on parent timestamps', () => {
  const base = snapshot(character());
  base.stores.character_settings = [field('s1', 'age'), field('s2', 'job', '配達員')];
  const local = clone(base), remote = clone(base);
  local.stores.character_settings![0].value = '21';
  remote.stores.character_settings![1].value = '研究員';
  local.stores.characters![0].updatedAt = 2;
  remote.stores.characters![0].updatedAt = 3;
  const result = mergeSnapshots(base, local, remote);
  assert.deepEqual(result.conflicts, []);
  assert.deepEqual(result.snapshot!.stores.character_settings!.map((row) => row.value), ['21', '研究員']);
  assert.equal(result.snapshot!.stores.characters![0].updatedAt, 3);
  assert.deepEqual(base.stores.character_settings.map((row) => row.value), ['20', '配達員']);
});

test('a changed record wins only when the other side still matches baseline', () => {
  const base = snapshot(character());
  const changed = snapshot({ ...character(), name: '変更後', updatedAt: 0 });
  assert.equal(snapshotsEqual(mergeSnapshots(base, base, changed).snapshot, changed), true);
  assert.equal(snapshotsEqual(mergeSnapshots(base, changed, base).snapshot, changed), true);
});

test('same-value edits converge while divergent edits preserve conflict without exposing contents', () => {
  const base = snapshot(character());
  const local = snapshot({ ...character(), name: '端末Aの架空情報' });
  assert.deepEqual(mergeSnapshots(base, local, clone(local)).conflicts, []);
  const result = mergeSnapshots(base, local, snapshot({ ...character(), name: '端末Bの架空情報' }));
  assert.equal(result.snapshot, null);
  assert.deepEqual(result.conflicts, [{ store: 'characters', id: 'c1' }]);
  assert.equal(JSON.stringify(result).includes('架空情報'), false);
});

test('independent additions survive and concurrent natural-key duplicates stop safely', () => {
  const base = snapshot(character());
  const local = clone(base), remote = clone(base);
  local.stores.characters!.push(character('c2'));
  remote.stores.characters!.push(character('c3'));
  assert.deepEqual(mergeSnapshots(base, local, remote).snapshot!.stores.characters!.map((row) => row.id), ['c1', 'c2', 'c3']);
  const a = clone(base), b = clone(base);
  a.stores.character_settings = [field('s1')];
  b.stores.character_settings = [field('s2')];
  assert.equal(mergeSnapshots(base, a, b).snapshot, null);
});

test('deletions apply when uncontested and stop against concurrent changes', () => {
  const base = snapshot(character('c1'), character('c2'));
  const deleted = snapshot(character('c2'));
  assert.equal(snapshotsEqual(mergeSnapshots(base, deleted, base).snapshot, deleted), true);
  assert.equal(snapshotsEqual(mergeSnapshots(base, deleted, clone(deleted)).snapshot, deleted), true);
  const changed = snapshot(character('c1'), { ...character('c2'), favorite: true });
  assert.deepEqual(mergeSnapshots(base, deleted, changed).conflicts, [{ store: '*', id: 'deletion-with-concurrent-change' }]);
});

test('files merge with independent text edits and conflicting file replacements stop', () => {
  const base = withImage(), local = clone(base), remote = clone(base);
  local.stores.characters![0].name = '別名';
  const hash = 'b'.repeat(64);
  remote.files.a1.original = { ...remote.files.a1.original, hash, path: `00000000-0000-0000-0000-000000000001/${hash}` };
  const merged = mergeSnapshots(base, local, remote);
  assert.equal(merged.snapshot!.stores.characters![0].name, '別名');
  assert.equal(merged.snapshot!.files.a1.original.hash, hash);
  const other = clone(base), otherHash = 'c'.repeat(64);
  other.files.a1.original = { ...other.files.a1.original, hash: otherHash, path: `00000000-0000-0000-0000-000000000001/${otherHash}` };
  assert.deepEqual(mergeSnapshots(base, other, remote).conflicts, [{ store: 'files', id: 'a1' }]);
});

test('validator rejects unsupported versions, unknown stores and unknown row properties', () => {
  assert.throws(() => validateSnapshot({ ...empty(), formatVersion: 3 }));
  assert.throws(() => validateSnapshot({ ...empty(), stores: { secrets: [] } }));
  assert.throws(() => validateSnapshot({ ...empty(), stores: { asset_blobs: [] } }));
  assert.throws(() => validateSnapshot(snapshot({ ...character(), unexpected: 'value' })));
  assert.throws(() => validateSnapshot(snapshot({ ...character(), updatedAt: 'yesterday' })));
  assert.throws(() => validateSnapshot({ ...empty(), stores: { characters: null } }));
});

test('validator rejects duplicate IDs, setting natural keys and unsafe application settings', () => {
  assert.throws(() => validateSnapshot(snapshot(character(), character())));
  const data = snapshot(character());
  data.stores.character_settings = [field('s1'), field('s2')];
  assert.throws(() => validateSnapshot(data));
  data.stores.character_settings = [];
  data.stores.app_settings = [{ key: 'syncSession', value: 'pretend-token' }];
  assert.throws(() => validateSnapshot(data));
  data.stores.app_settings = [{ key: 'customFields', value: [{ key: 'custom:a', label: '特技', tab: 'profile', multiline: true }] }, { key: 'assetCategories', value: ['その他'] }];
  assert.doesNotThrow(() => validateSnapshot(data));
});

test('validator rejects broken file manifests, path/hash mismatches and oversized files', () => {
  assert.doesNotThrow(() => validateSnapshot(withImage()));
  const missing = withImage(); delete missing.files.a1;
  assert.throws(() => validateSnapshot(missing));
  const orphan = withImage(); orphan.stores.assets = [];
  assert.throws(() => validateSnapshot(orphan));
  const mismatched = withImage(); mismatched.files.a1.original.path = 'other-account/../object';
  assert.throws(() => validateSnapshot(mismatched));
  const tooLarge = withImage(); tooLarge.files.a1.original.size = 50 * 1024 * 1024 + 1;
  assert.throws(() => validateSnapshot(tooLarge));
});

test('validator preserves legacy orphan references but refuses prototype keys and non-JSON data', () => {
  const legacy = snapshot(character());
  legacy.stores.work_characters = [{ id: 'wc1', workId: 'missing-work', characterId: 'missing-character', role: '主人公' }];
  assert.doesNotThrow(() => validateSnapshot(legacy));
  assert.throws(() => validateSnapshot(JSON.parse('{"formatVersion":2,"stores":{},"files":{},"__proto__":{}}')));
  const cyclic: Record<string, unknown> = {}; cyclic.self = cyclic;
  assert.throws(() => validateSnapshot(cyclic));
  assert.throws(() => validateSnapshot(snapshot({ ...character(), name: new Date() })));
});

test('resource guards bound huge snapshots and error messages omit private values', () => {
  const rows = Array.from({ length: 100_001 }, (_, i) => character(`c${i}`));
  assert.throws(() => validateSnapshot({ ...empty(), stores: { characters: rows } }));
  const invalid = snapshot({ ...character(), unexpected: 'PRIVATE_FAKE_VALUE' });
  assert.throws(() => validateSnapshot(invalid), (error: unknown) => error instanceof Error && !error.message.includes('PRIVATE_FAKE_VALUE'));
});
