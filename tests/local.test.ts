import 'fake-indexeddb/auto';
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { deleteDB } from 'idb';
import JSZip from 'jszip';
import { getDB, getChangeCounter } from '../src/db/db';
import { ALL_STORES } from '../src/db/types';
import { applyLocal, captureLocal, exportRecovery, saveRecovery } from '../src/sync/local';

const USER = 'test-user';

beforeEach(async () => {
  const db = await getDB();
  const tx = db.transaction(ALL_STORES, 'readwrite');
  for (const store of ALL_STORES) await tx.objectStore(store).clear();
  await tx.done;
  await deleteDB('character-base-sync-recovery');
});

async function fixture() {
  const db = await getDB();
  await db.put('characters', { id: 'c1', name: '架空のキャラ', favorite: false, tagIds: [], mainAssetId: 'a1', createdAt: 1, updatedAt: 1 });
  await db.put('assets', { id: 'a1', name: '架空の資料', category: 'その他', mimeType: 'image/png', size: 4, width: 1, height: 1, tagIds: [], favorite: false, memo: '', createdAt: 1, updatedAt: 1 });
  await db.put('asset_blobs', { id: 'a1', blob: new Blob(['abcd'], { type: 'image/png' }) });
  await db.put('asset_thumbs', { id: 'a1', blob: new Blob(['thumb'], { type: 'image/webp' }) });
  await db.put('app_settings', { key: 'customFields', value: [] });
  await db.put('app_settings', { key: 'assetCategories', value: ['その他'] });
  await db.put('app_settings', { key: 'theme', value: 'dark' });
  await db.put('app_settings', { key: 'lastBackupAt', value: 99 });
  return db;
}

test('capture includes original bytes and shared settings, preserving device settings separately', async () => {
  const db = await fixture();
  const capture = await captureLocal(USER);
  assert.deepEqual(capture.snapshot.stores.app_settings?.map((row) => row.key), ['assetCategories', 'customFields']);
  assert.equal(capture.deviceSettings?.find((row) => row.key === 'theme')?.value, 'dark');
  const ref = capture.snapshot.files.a1.original;
  assert.match(ref.path, /^test-user\/[0-9a-f]{64}$/);
  assert.equal(ref.size, 4);
  assert.equal(await capture.blobs.get(ref.path)?.text(), 'abcd');
  assert.equal((await db.get('app_settings', 'lastBackupAt')).value, 99);
});

test('a missing original prevents a lossy snapshot', async () => {
  const db = await fixture();
  await db.delete('asset_blobs', 'a1');
  await assert.rejects(captureLocal(USER), /元ファイル/);
});

test('an unchanged apply verifies current data without writes or change notifications', async () => {
  const db = await fixture();
  const capture = await captureLocal(USER);
  const before = getChangeCounter();
  assert.equal(await applyLocal(capture, capture.snapshot, capture.blobs), true);
  assert.equal(getChangeCounter(), before);
  assert.equal((await db.get('app_settings', 'lastBackupAt')).value, 99);
});

test('applying incoming data preserves device settings and detects edits during network work', async () => {
  const db = await fixture();
  const expected = await captureLocal(USER);
  const next = structuredClone(expected.snapshot);
  next.stores.characters![0].name = 'クラウド側の架空キャラ';
  await db.put('characters', { ...next.stores.characters![0], name: '端末で編集中' });
  assert.equal(await applyLocal(expected, next, expected.blobs), false);
  assert.equal((await db.get('characters', 'c1')).name, '端末で編集中');
  const fresh = await captureLocal(USER);
  assert.equal(await applyLocal(fresh, next, expected.blobs), true);
  assert.equal((await db.get('characters', 'c1')).name, 'クラウド側の架空キャラ');
  assert.equal((await db.get('app_settings', 'theme')).value, 'dark');
  assert.equal((await db.get('app_settings', 'lastBackupAt')).value, 99);
});

test('same-size original replacement is detected before local writes', async () => {
  const db = await fixture();
  const capture = await captureLocal(USER);
  const next = structuredClone(capture.snapshot);
  next.stores.characters![0].name = '取り込まない';
  await db.put('asset_blobs', { id: 'a1', blob: new Blob(['efgh'], { type: 'image/png' }) });
  assert.equal(await applyLocal(capture, next, capture.blobs), false);
  assert.equal((await db.get('characters', 'c1')).name, '架空のキャラ');
  assert.equal(await (await db.get('asset_blobs', 'a1')).blob.text(), 'efgh');
});

test('unverified downloaded bytes cannot overwrite local records', async () => {
  const db = await fixture();
  const capture = await captureLocal(USER);
  const blobs = new Map(capture.blobs);
  blobs.set(capture.snapshot.files.a1.original.path, new Blob(['evil'], { type: 'image/png' }));
  await assert.rejects(applyLocal(capture, capture.snapshot, blobs), /一致しません/);
  assert.equal(await (await db.get('asset_blobs', 'a1')).blob.text(), 'abcd');
});

test('a failure after writes start aborts all store changes', async () => {
  const db = await fixture();
  const capture = await captureLocal(USER);
  const next = structuredClone(capture.snapshot);
  next.stores.character_settings!.push({ id: 'not-cloneable', value: () => undefined });
  await assert.rejects(applyLocal(capture, next, capture.blobs));
  assert.equal((await db.get('characters', 'c1')).name, '架空のキャラ');
  assert.equal(await db.count('character_settings'), 0);
  assert.equal(await (await db.get('asset_blobs', 'a1')).blob.text(), 'abcd');
});

test('an edit that starts during file hashing prevents local writes', async () => {
  const db = await fixture();
  const capture = await captureLocal(USER);
  const next = structuredClone(capture.snapshot);
  next.stores.characters![0].name = '取り込まない';
  let checks = 0;
  const before = getChangeCounter();
  assert.equal(await applyLocal(capture, next, capture.blobs, () => ++checks < 2), false);
  assert.equal(checks, 2);
  assert.equal((await db.get('characters', 'c1')).name, '架空のキャラ');
  assert.equal(getChangeCounter(), before);
});

test('an edit that starts after local writes begin rolls back the entire transaction', async () => {
  const db = await fixture();
  const capture = await captureLocal(USER);
  const next = structuredClone(capture.snapshot);
  next.stores.characters![0].name = '取り込まない';
  next.stores.assets = [];
  delete next.stores.characters![0].mainAssetId;
  next.files = {};
  let checks = 0;
  const before = getChangeCounter();
  assert.equal(await applyLocal(capture, next, new Map(), () => ++checks < 3), false);
  assert.equal(checks, 3);
  assert.equal((await db.get('characters', 'c1')).name, '架空のキャラ');
  assert.equal((await db.get('characters', 'c1')).mainAssetId, 'a1');
  assert.equal(await db.count('assets'), 1);
  assert.equal(await (await db.get('asset_blobs', 'a1')).blob.text(), 'abcd');
  assert.equal(await (await db.get('asset_thumbs', 'a1')).blob.text(), 'thumb');
  assert.equal(getChangeCounter(), before);
});

test('deleting synced assets retains unrelated orphan files', async () => {
  const db = await fixture();
  await db.put('asset_blobs', { id: 'orphan', blob: new Blob(['keep']) });
  const capture = await captureLocal(USER);
  const next = structuredClone(capture.snapshot);
  next.stores.assets = [];
  delete next.stores.characters![0].mainAssetId;
  next.files = {};
  await saveRecovery(capture);
  assert.equal(await applyLocal(capture, next, new Map()), true);
  assert.equal(await db.get('asset_blobs', 'a1'), undefined);
  assert.equal(await (await db.get('asset_blobs', 'orphan')).blob.text(), 'keep');
});

test('recovery ZIP contains previous original bytes and every device setting without changing backup time', async () => {
  const db = await fixture();
  const capture = await captureLocal(USER);
  await saveRecovery(capture);
  const next = structuredClone(capture.snapshot);
  next.stores.characters![0].name = '後から変えた名前';
  assert.equal(await applyLocal(capture, next, capture.blobs), true);
  const result = await exportRecovery();
  const zip = await JSZip.loadAsync(await result.blob.arrayBuffer());
  const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'));
  const data = JSON.parse(await zip.file('data.json')!.async('string'));
  assert.equal(manifest.app, 'CHARACTER BASE');
  assert.equal(manifest.kind, 'full');
  assert.equal(data.stores.characters[0].name, '架空のキャラ');
  assert.equal(data.stores.app_settings.find((row: { key: string }) => row.key === 'theme').value, 'dark');
  assert.equal(await zip.file(manifest.files[0].original)!.async('string'), 'abcd');
  assert.equal((await db.get('app_settings', 'lastBackupAt')).value, 99);
});
