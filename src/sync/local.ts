import { openDB, type IDBPTransaction } from 'idb';
import JSZip from 'jszip';
import { getDB, notifyChange } from '../db/db';
import { ALL_STORES, DATA_FORMAT_VERSION, DATA_STORES, type StoreName } from '../db/types';
import { forgetImageCache } from '../lib/hooks';
import { extFromMime } from '../lib/image';
import type { FileRef, LocalCapture, SyncRow, SyncSnapshot } from './types';

declare const __APP_VERSION__: string;

const SHARED_SETTINGS = new Set(['customFields', 'assetCategories']);
const RECOVERY_DB = 'character-base-sync-recovery';
const RECOVERY_STORE = 'recovery';
const COMMIT_TIMEOUT_MS = 30_000;
type LocalTransaction = IDBPTransaction<unknown, StoreName[], 'readonly' | 'readwrite'>;
interface RawCapture {
  stores: Partial<Record<StoreName, SyncRow[]>>;
  originals: Map<string, Blob>;
  thumbs: Map<string, Blob>;
  deviceSettings: SyncRow[];
}

function stable(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (item && typeof item === 'object' && !Array.isArray(item)) {
      return Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)));
    }
    return item;
  });
}

function ordered(rows: SyncRow[], store: StoreName): SyncRow[] {
  const key = store === 'app_settings' ? 'key' : 'id';
  return [...rows].sort((a, b) => String(a[key]).localeCompare(String(b[key])));
}

async function readRaw(tx: LocalTransaction): Promise<RawCapture> {
  const rows = await Promise.all(ALL_STORES.map(async (store) => [store, await tx.objectStore(store).getAll()] as const));
  const all = Object.fromEntries(rows) as Record<StoreName, SyncRow[]>;
  const stores: RawCapture['stores'] = {};
  for (const store of DATA_STORES) {
    const values = store === 'app_settings' ? all[store].filter((row) => SHARED_SETTINGS.has(String(row.key))) : all[store];
    stores[store] = ordered(values, store);
  }
  const blobMap = (name: 'asset_blobs' | 'asset_thumbs') => new Map(all[name].map((row) => [String(row.id), row.blob as Blob]));
  return { stores, originals: blobMap('asset_blobs'), thumbs: blobMap('asset_thumbs'), deviceSettings: all.app_settings };
}

async function hashBlob(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function captureRaw(raw: RawCapture, userId: string): Promise<LocalCapture> {
  const files: SyncSnapshot['files'] = {};
  const blobs = new Map<string, Blob>();
  const reference = async (blob: Blob, fallbackMime: string): Promise<FileRef> => {
    const hash = await hashBlob(blob);
    const ref = { path: `${userId}/${hash}`, hash, mime: blob.type || fallbackMime, size: blob.size };
    blobs.set(ref.path, blob);
    return ref;
  };
  for (const asset of raw.stores.assets ?? []) {
    const id = String(asset.id);
    const original = raw.originals.get(id);
    if (!(original instanceof Blob)) throw new Error('元ファイルが見つからない素材があります。同期を止めました。バックアップを確認してください。');
    const thumb = raw.thumbs.get(id);
    files[id] = {
      original: await reference(original, String(asset.mimeType || 'application/octet-stream')),
      ...(thumb instanceof Blob ? { thumb: await reference(thumb, 'image/png') } : {}),
    };
  }
  return { snapshot: { formatVersion: DATA_FORMAT_VERSION, stores: raw.stores, files }, blobs, deviceSettings: raw.deviceSettings };
}

/** Read a single, consistent local snapshot. Hashing runs after the read transaction ends. */
export async function captureLocal(userId: string): Promise<LocalCapture> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(userId)) throw new Error('同期するアカウントを確認してください。');
  const db = await getDB();
  const tx = db.transaction(ALL_STORES, 'readonly');
  const raw = await readRaw(tx);
  await tx.done;
  return captureRaw(raw, userId);
}

function validateSnapshot(snapshot: SyncSnapshot): void {
  if (snapshot.formatVersion !== DATA_FORMAT_VERSION) throw new Error('同期データの形式が違います。アプリを更新してください。');
  if (!snapshot.stores || !snapshot.files) throw new Error('同期データが壊れています。');
  for (const store of Object.keys(snapshot.stores)) if (!DATA_STORES.includes(store as StoreName)) throw new Error('同期できない種類のデータがあります。');
  for (const store of DATA_STORES) {
    const rows = snapshot.stores[store];
    if (!Array.isArray(rows)) throw new Error('同期データに必要な項目がありません。');
    const key = store === 'app_settings' ? 'key' : 'id';
    const seen = new Set<string>();
    for (const row of rows) {
      if (!row || typeof row !== 'object' || typeof row[key] !== 'string' || !row[key] || seen.has(row[key] as string)) throw new Error('同期データの識別番号が正しくありません。');
      seen.add(row[key] as string);
      if (store === 'app_settings' && !SHARED_SETTINGS.has(String(row.key))) throw new Error('端末専用の設定は同期できません。');
    }
  }
  const assetIds = new Set((snapshot.stores.assets ?? []).map((asset) => String(asset.id)));
  if (Object.keys(snapshot.files).some((id) => !assetIds.has(id))) throw new Error('同期画像の紐付けが正しくありません。');
  for (const id of assetIds) if (!snapshot.files[id]?.original) throw new Error('同期する元ファイルが不足しています。');
}

function sameStores(a: SyncSnapshot['stores'], b: SyncSnapshot['stores']): boolean {
  return DATA_STORES.every((store) => stable(ordered(a[store] ?? [], store)) === stable(ordered(b[store] ?? [], store)));
}

async function checkedBlobs(snapshot: SyncSnapshot, blobs: Map<string, Blob>): Promise<Map<string, Blob>> {
  const checked = new Map<string, Blob>();
  for (const files of Object.values(snapshot.files)) {
    for (const ref of [files.original, files.thumb].filter(Boolean) as FileRef[]) {
      if (!/^[a-zA-Z0-9_-]{1,128}\/[a-f0-9]{64}$/.test(ref.path) || !/^[a-f0-9]{64}$/.test(ref.hash) || ref.path.split('/')[1] !== ref.hash || !Number.isSafeInteger(ref.size) || ref.size < 0 || typeof ref.mime !== 'string') throw new Error('同期ファイルの情報が正しくありません。');
      const blob = blobs.get(ref.path);
      if (!(blob instanceof Blob) || blob.size !== ref.size) throw new Error('同期ファイルが不足しています。端末のデータは変更していません。');
      if (!checked.has(ref.path)) {
        if (await hashBlob(blob) !== ref.hash) throw new Error('同期ファイルの内容が一致しません。端末のデータは変更していません。');
        checked.set(ref.path, blob);
      }
    }
  }
  return checked;
}

/** Keep the transaction locked while checking immutable Blob bytes; no network is used here. */
function keepAlive(tx: LocalTransaction): () => void {
  let running = true;
  const pump = () => {
    if (!running) return;
    void tx.objectStore('app_settings').get('__sync_keepalive__').then(pump, () => { running = false; });
  };
  pump();
  return () => { running = false; };
}

/** Compare under the write lock, then commit all metadata and files together. */
export async function applyLocal(expected: LocalCapture, next: SyncSnapshot, blobs: Map<string, Blob>, canApply: () => boolean = () => true): Promise<boolean> {
  validateSnapshot(expected.snapshot);
  validateSnapshot(next);
  const checked = await checkedBlobs(next, blobs);
  if (!canApply()) return false;
  const db = await getDB();
  const tx = db.transaction(ALL_STORES, 'readwrite');
  // A transaction may fail while Blob hashing is awaiting another browser task.
  void tx.done.catch(() => undefined);
  const stop = keepAlive(tx);
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; stop(); try { tx.abort(); } catch { /* already closed */ } }, COMMIT_TIMEOUT_MS);
  try {
    const raw = await readRaw(tx);
    if (!sameStores(raw.stores, expected.snapshot.stores)) {
      stop();
      await tx.done;
      return false;
    }
    const namespace = Object.values(expected.snapshot.files)[0]?.original.path.split('/')[0] ?? 'local';
    const current = await captureRaw(raw, namespace);
    if (!canApply()) {
      stop();
      await tx.done;
      return false;
    }
    if (stable(current.snapshot.files) !== stable(expected.snapshot.files)) {
      stop();
      await tx.done;
      return false;
    }
    if (timedOut) throw new Error('端末の確認に時間がかかりました。もう一度同期してください。');
    if (sameStores(expected.snapshot.stores, next.stores) && stable(expected.snapshot.files) === stable(next.files)) {
      stop();
      await tx.done;
      return true;
    }
    for (const store of DATA_STORES) {
      const os = tx.objectStore(store);
      if (store === 'app_settings') {
        for (const key of SHARED_SETTINGS) await os.delete(key);
      } else await os.clear();
      for (const row of next.stores[store] ?? []) await os.put(row);
    }
    // Preserve any unreferenced files: they were not represented in the sync snapshot.
    for (const asset of expected.snapshot.stores.assets ?? []) {
      if (!next.files[String(asset.id)]) {
        await tx.objectStore('asset_blobs').delete(String(asset.id));
        await tx.objectStore('asset_thumbs').delete(String(asset.id));
      }
    }
    for (const [id, refs] of Object.entries(next.files)) {
      const original = checked.get(refs.original.path)!;
      await tx.objectStore('asset_blobs').put({ id, blob: original.type === refs.original.mime ? original : new Blob([original], { type: refs.original.mime }) });
      if (refs.thumb) {
        const thumb = checked.get(refs.thumb.path)!;
        await tx.objectStore('asset_thumbs').put({ id, blob: thumb.type === refs.thumb.mime ? thumb : new Blob([thumb], { type: refs.thumb.mime }) });
      } else await tx.objectStore('asset_thumbs').delete(id);
    }
    if (!canApply()) {
      stop();
      tx.abort();
      await tx.done.catch(() => undefined);
      return false;
    }
    stop();
    await tx.done;
  } catch (error) {
    stop();
    try { tx.abort(); } catch { /* already rolled back */ }
    await tx.done.catch(() => undefined);
    if (timedOut) throw new Error('端末の確認に時間がかかりました。データは変更していません。もう一度同期してください。');
    throw error;
  } finally {
    stop();
    clearTimeout(timer);
  }
  forgetImageCache();
  notifyChange();
  return true;
}

async function recoveryDB() {
  return openDB(RECOVERY_DB, 1, { upgrade(db) { db.createObjectStore(RECOVERY_STORE); } });
}

/** Save the exact previous state separately before applying downloaded records. */
export async function saveRecovery(capture: LocalCapture): Promise<void> {
  validateSnapshot(capture.snapshot);
  await checkedBlobs(capture.snapshot, capture.blobs);
  const db = await recoveryDB();
  try {
    await db.put(RECOVERY_STORE, { snapshot: capture.snapshot, blobs: capture.blobs, deviceSettings: capture.deviceSettings, savedAt: Date.now() }, 'latest');
  } finally { db.close(); }
}

/** Export a full-backup-compatible ZIP without changing the last-backup timestamp. */
export async function exportRecovery(): Promise<{ blob: Blob; filename: string }> {
  const db = await recoveryDB();
  let saved: (LocalCapture & { savedAt: number }) | undefined;
  try { saved = await db.get(RECOVERY_STORE, 'latest'); } finally { db.close(); }
  if (!saved) throw new Error('同期前の回復用データはまだありません。');
  validateSnapshot(saved.snapshot);
  await checkedBlobs(saved.snapshot, saved.blobs);
  const zip = new JSZip();
  const files: { assetId: string; original: string; thumb?: string }[] = [];
  for (const [id, refs] of Object.entries(saved.snapshot.files)) {
    const original = `images/${id}/original.${extFromMime(refs.original.mime)}`;
    zip.file(original, await saved.blobs.get(refs.original.path)!.arrayBuffer(), { compression: 'STORE' });
    let thumb: string | undefined;
    if (refs.thumb) {
      thumb = `thumbs/${id}.${extFromMime(refs.thumb.mime)}`;
      zip.file(thumb, await saved.blobs.get(refs.thumb.path)!.arrayBuffer(), { compression: 'STORE' });
    }
    files.push({ assetId: id, original, ...(thumb ? { thumb } : {}) });
  }
  const stores = { ...saved.snapshot.stores, app_settings: saved.deviceSettings ?? saved.snapshot.stores.app_settings ?? [] };
  zip.file('manifest.json', JSON.stringify({ app: 'CHARACTER BASE', kind: 'full', formatVersion: DATA_FORMAT_VERSION, appVersion: typeof __APP_VERSION__ === 'undefined' ? 'sync-recovery' : __APP_VERSION__, exportedAt: saved.savedAt, title: '同期前の回復用データ', counts: Object.fromEntries(Object.entries(stores).map(([key, rows]) => [key, rows?.length ?? 0])), files }, null, 2));
  zip.file('data.json', JSON.stringify({ formatVersion: DATA_FORMAT_VERSION, stores }));
  zip.file('はじめにお読みください.txt', '同期の取り込み前に保存した、この端末のデータです。CHARACTER BASE の「設定 → バックアップから復元」で読み込めます。\n');
  return { blob: await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }), filename: `character-base_同期前_${new Date(saved.savedAt).toISOString().replace(/[:.]/g, '-')}.zip` };
}
