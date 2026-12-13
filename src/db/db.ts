// 保存処理（IndexedDB）。画面側はこのファイルと repo/* だけを通してデータを扱う。
// 将来クラウドDBへ移る場合は、この層を差し替える。
import { openDB, type IDBPDatabase } from 'idb';
import type { StoreMap, StoreName } from './types';

const DB_NAME = 'character-base';
const DB_VERSION = 2; // v2：relation_maps を追加

let dbPromise: Promise<IDBPDatabase> | null = null;
let conn: IDBPDatabase | null = null; // 開き終わった接続（まだ使えるか確かめるため）
let suspect = false; // アプリが裏に回った・別の画面（写真選び・共有）を開いた → 次に使う前に確かめる

/**
 * iPhone の Safari は、アプリを裏に回したときや写真選び・共有シートのあとに、
 * 端末内の保存場所との接続を切ることがある。切れた接続を使うと
 * 「The database connection is closing.」「Connection to Indexed Database server lost」になる。
 * そのエラーかどうか。
 */
export function isConnectionLost(e: unknown): boolean {
  const err = e as { name?: string; message?: string } | null;
  const msg = `${err?.name ?? ''} ${err?.message ?? String(e)}`;
  return /Connection to Indexed Database server lost|database connection is closing|connection was closed|InvalidStateError|UnknownError/i.test(msg);
}

/** 今の接続を使わないことにする（次の getDB() で新しくつなぎ直す）。
 *  進行中の読み書き（復元・同期など）を止めないよう、ここでは閉じない。 */
export function dropConnection(): void {
  conn = null;
  dbPromise = null;
  suspect = false;
}

/** 接続が切れていたら、つなぎ直してもう一度だけやり直す。
 *  1回の保存が「全部保存される／何も保存されない」のどちらかになる処理にだけ使う。 */
export async function withReconnect<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (!isConnectionLost(e)) throw e;
    dropConnection();
    return await fn();
  }
}

/** 接続がまだ開いているか（閉じた接続は transaction を作るときにエラーになる） */
function alive(db: IDBPDatabase): boolean {
  try {
    db.transaction('app_settings', 'readonly');
    return true;
  } catch {
    return false;
  }
}

/** 実際に小さく読んでみて、つながっているか確かめる（裏から戻ったあとに1回だけ） */
async function ping(db: IDBPDatabase): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      db.get('app_settings', '__connection_check__').then(() => true),
      // 別の大きな読み書き（復元など）を待っているだけのこともあるので、長めに待つ
      new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), 5000); }),
    ]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const mark = () => { suspect = true; };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') mark(); });
  window.addEventListener('pagehide', mark);
  window.addEventListener('blur', mark); // 写真選び・共有シートなど
}

function open(): Promise<IDBPDatabase> {
  const p: Promise<IDBPDatabase> = openDB(DB_NAME, DB_VERSION, {
    upgrade(db) {
      const mk = (name: string, keyPath = 'id', indexes: [string, string | string[]][] = []) => {
        if (db.objectStoreNames.contains(name)) return;
        const s = db.createObjectStore(name, { keyPath });
        for (const [n, k] of indexes) s.createIndex(n, k);
      };
      mk('characters', 'id', [['updatedAt', 'updatedAt']]);
      mk('character_settings', 'id', [['characterId', 'characterId'], ['updatedAt', 'updatedAt']]);
      mk('character_variants', 'id', [['characterId', 'characterId']]);
      mk('character_history', 'id', [['characterId', 'characterId']]);
      mk('life_events', 'id', [['characterId', 'characterId']]);
      mk('worlds');
      mk('world_overrides', 'id', [['characterId', 'characterId']]);
      mk('relationships', 'id', [['fromId', 'fromId'], ['toId', 'toId']]);
      mk('relationship_history', 'id', [['relationshipId', 'relationshipId']]);
      mk('works');
      mk('work_characters', 'id', [['workId', 'workId'], ['characterId', 'characterId']]);
      mk('assets', 'id', [['createdAt', 'createdAt']]);
      mk('asset_blobs');
      mk('asset_thumbs');
      mk('asset_links', 'id', [['assetId', 'assetId'], ['targetId', 'targetId']]);
      mk('prompts');
      mk('contents');
      mk('tags');
      mk('app_settings', 'key');
      mk('relation_maps', 'id', [['workId', 'workId']]);
    },
    blocked() {
      // 別タブで古い版が開いている
      console.warn('DB upgrade blocked');
    },
    blocking() {
      // 新しい版が別タブで開かれた → こちらを閉じて読み込み直す
      location.reload();
    },
    terminated() {
      // ブラウザ側で接続が切られた → 次に使うときにつなぎ直す
      if (dbPromise === p) dropConnection();
    },
  });
  dbPromise = p;
  p.then(
    (db) => {
      if (dbPromise !== p) return;
      conn = db;
      // 閉じられたときも、次に使うときにつなぎ直す
      db.addEventListener('close', () => { if (conn === db) dropConnection(); });
    },
    () => {
      if (dbPromise === p) dbPromise = null; // 開けなかったときは、次にもう一度試す
    },
  );
  return p;
}

/** 端末内の保存場所への接続。切れていたら、つなぎ直したものを返す。 */
let checking: Promise<void> | null = null;
export async function getDB(): Promise<IDBPDatabase> {
  if (conn && !alive(conn)) dropConnection();
  if (conn && suspect && !checking) {
    const db = conn;
    suspect = false;
    checking = ping(db).then((ok) => {
      if (!ok && conn === db) dropConnection();
    }).finally(() => { checking = null; });
  }
  if (checking) await checking; // 同時に呼ばれたときも、確かめ終わるのを待つ
  return dbPromise ?? open();
}

export async function getAll<S extends StoreName>(store: S): Promise<StoreMap[S][]> {
  return withReconnect(async () => (await getDB()).getAll(store) as Promise<StoreMap[S][]>);
}

export async function getOne<S extends StoreName>(store: S, id: string): Promise<StoreMap[S] | undefined> {
  return withReconnect(async () => (await getDB()).get(store, id) as Promise<StoreMap[S] | undefined>);
}

export async function getByIndex<S extends StoreName>(store: S, index: string, value: string): Promise<StoreMap[S][]> {
  return withReconnect(async () => (await getDB()).getAllFromIndex(store, index, value) as Promise<StoreMap[S][]>);
}

export async function put<S extends StoreName>(store: S, value: StoreMap[S]): Promise<void> {
  // 同じ内容を書き直すだけなので、やり直しても二重にならない
  await withReconnect(async () => { await (await getDB()).put(store, value); });
  notifyChange();
}

export async function del(store: StoreName, id: string): Promise<void> {
  await withReconnect(async () => { await (await getDB()).delete(store, id); });
  notifyChange();
}

// ---- 変更通知（画面の自動再読み込み用） ----
type Listener = () => void;
const listeners = new Set<Listener>();
let changeCounter = 0;
export function notifyChange() {
  changeCounter++;
  listeners.forEach((l) => l());
}
export function subscribe(l: Listener) {
  listeners.add(l);
  return () => listeners.delete(l);
}
export function getChangeCounter() {
  return changeCounter;
}

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

/** ブラウザにデータを消されにくくする（対応ブラウザのみ） */
export async function requestPersist(): Promise<boolean | null> {
  try {
    if (navigator.storage && navigator.storage.persist) {
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    }
  } catch {
    /* noop */
  }
  return null;
}
