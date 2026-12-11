// 保存処理（IndexedDB）。画面側はこのファイルと repo/* だけを通してデータを扱う。
// 将来クラウドDBへ移る場合は、この層を差し替える。
import { openDB, type IDBPDatabase } from 'idb';
import type { StoreMap, StoreName } from './types';

const DB_NAME = 'character-base';
const DB_VERSION = 2; // v2：relation_maps を追加

let dbPromise: Promise<IDBPDatabase> | null = null;

export function getDB(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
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
    }).catch((e) => {
      dbPromise = null; // 次回やり直せるように
      throw e;
    });
  }
  return dbPromise;
}

export async function getAll<S extends StoreName>(store: S): Promise<StoreMap[S][]> {
  const db = await getDB();
  return db.getAll(store) as Promise<StoreMap[S][]>;
}

export async function getOne<S extends StoreName>(store: S, id: string): Promise<StoreMap[S] | undefined> {
  const db = await getDB();
  return db.get(store, id) as Promise<StoreMap[S] | undefined>;
}

export async function getByIndex<S extends StoreName>(store: S, index: string, value: string): Promise<StoreMap[S][]> {
  const db = await getDB();
  return db.getAllFromIndex(store, index, value) as Promise<StoreMap[S][]>;
}

export async function put<S extends StoreName>(store: S, value: StoreMap[S]): Promise<void> {
  const db = await getDB();
  await db.put(store, value);
  notifyChange();
}

export async function del(store: StoreName, id: string): Promise<void> {
  const db = await getDB();
  await db.delete(store, id);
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
