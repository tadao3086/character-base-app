import { DATA_FORMAT_VERSION, DATA_STORES } from '../db/types';
import type { StoreName } from '../db/types';
import type { FileRef, MergeConflict, MergeResult, SyncRow, SyncSnapshot } from './types';

// Bounds match the private cloud manifest and bucket limits. Validation errors never
// include record values, names, image paths or credentials.
const MAX_SNAPSHOT_BYTES = 10 * 1024 * 1024;
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_ROWS = 100_000;
const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const SYNC_STORES = DATA_STORES;
const INVALID = '同期データの形式を確認できません。元のデータは変更していません。';
const own = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);

type JsonObject = Record<string, unknown>;
type Check = (value: unknown) => boolean;

function invalid(): never { throw new Error(INVALID); }
function object(value: unknown): value is JsonObject {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
const text: Check = (v) => typeof v === 'string' && v.length <= 2 * 1024 * 1024;
const id: Check = (v) => typeof v === 'string' && v.length > 0 && v.length <= 512 && !FORBIDDEN_KEYS.has(v);
const bool: Check = (v) => typeof v === 'boolean';
const number: Check = (v) => typeof v === 'number' && Number.isFinite(v);
const nonnegative: Check = (v) => number(v) && (v as number) >= 0;
const integer: Check = (v) => nonnegative(v) && Number.isSafeInteger(v);
const nullableId: Check = (v) => v === null || id(v);
const ids: Check = (v) => Array.isArray(v) && v.every(id);
const strings: Check = (v) => Array.isArray(v) && v.every(text);
const fields: Check = (v) => object(v) && Object.entries(v).every(([k, x]) => !FORBIDDEN_KEYS.has(k) && text(x));
const status: Check = (v) => ['confirmed', 'draft', 'unset', 'old'].includes(v as string);

function shape(value: unknown, required: Record<string, Check>, optional: Record<string, Check> = {}): boolean {
  if (!object(value)) return false;
  return Object.entries(required).every(([key, check]) => own(value, key) && check(value[key])) &&
    Object.entries(value).every(([key, v]) => !FORBIDDEN_KEYS.has(key) &&
      (own(required, key) ? required[key](v) : own(optional, key) && (v === undefined || optional[key](v))));
}

const base = { id, createdAt: nonnegative, updatedAt: nonnegative };
const baseOptional = { deletedAt: nonnegative, isSample: bool };
const setting = { id, characterId: id, variantId: nullableId, worldId: nullableId, fieldKey: id, value: text, status, locked: bool, updatedAt: nonnegative };
const validators: Partial<Record<StoreName, Check>> = {
  characters: (v) => shape(v, { ...base, name: text, favorite: bool, tagIds: ids }, { ...baseOptional, mainAssetId: id }),
  character_settings: (v) => shape(v, setting),
  character_variants: (v) => shape(v, { ...base, characterId: id, name: text, memo: text, order: number }, { ...baseOptional, prompt: text, mainAssetId: id }),
  character_history: (v) => shape(v, { id, characterId: id, variantId: nullableId, worldId: nullableId, fieldKey: id, before: text, after: text, reason: text, relatedNote: text, changedAt: nonnegative }, { beforeStatus: status, afterStatus: status }),
  life_events: (v) => shape(v, { ...base, characterId: id, title: text, when: text, sortKey: number, body: text }, { ...baseOptional, kind: text, relatedIds: ids }),
  worlds: (v) => shape(v, { ...base, name: text, memo: text }, baseOptional),
  world_overrides: (v) => shape(v, setting),
  relationships: (v) => shape(v, { ...base, fromId: id, toId: id, kind: text, fields, worldId: nullableId }, baseOptional),
  relationship_history: (v) => shape(v, { id, relationshipId: id, note: text, changedAt: nonnegative }, { when: text }),
  relation_maps: (v) => shape(v, { ...base, name: text, memberIds: ids, positions: (p) => object(p) && Object.entries(p).every(([k, x]) => id(k) && shape(x, { x: number, y: number })) }, { ...baseOptional, workId: nullableId, autoCast: bool, excludedIds: ids, worldId: nullableId }),
  works: (v) => shape(v, { ...base, title: text, fields }, { ...baseOptional, coverAssetId: id }),
  work_characters: (v) => shape(v, { id, workId: id, characterId: id, role: text }),
  assets: (v) => shape(v, { ...base, name: text, category: text, mimeType: text, size: integer, width: nonnegative, height: nonnegative, tagIds: ids, favorite: bool, memo: text }, baseOptional),
  asset_links: (v) => shape(v, { id, assetId: id, targetType: (x) => ['character', 'variant', 'work', 'prompt', 'content'].includes(x as string), targetId: id, official: bool, order: number, createdAt: nonnegative }, { role: (x) => x === 'ref' || x === 'result' }),
  prompts: (v) => shape(v, { ...base, title: text, body: text, kind: text, fields }, { ...baseOptional, characterIds: ids, variantIds: ids, rating: number, version: integer, versions: (x) => Array.isArray(x) && x.every((p) => shape(p, { no: integer, body: text, note: text, savedAt: nonnegative })) }),
  contents: (v) => shape(v, { ...base, title: text, kind: text, status: text, fields }, { ...baseOptional, characterIds: ids, workId: id, coverAssetId: id }),
  tags: (v) => shape(v, { id, name: text, createdAt: nonnegative }),
  app_settings: (v) => shape(v, { key: (key) => key === 'customFields' || key === 'assetCategories', value: () => true }) &&
    ((v as JsonObject).key === 'assetCategories' ? strings((v as JsonObject).value) : customFields((v as JsonObject).value)),
};

function customFields(value: unknown): boolean {
  if (!Array.isArray(value)) return false;
  const seen = new Set<string>();
  return value.every((v) => {
    if (!shape(v, { key: (k) => id(k) && (k as string).startsWith('custom:'), label: text, tab: text, multiline: bool })) return false;
    const key = (v as JsonObject).key as string;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Sort JSON object keys without changing array order or retaining undefined fields. */
export function canonicalJson(value: unknown): string {
  const ancestors = new Set<object>();
  function normalized(v: unknown): unknown {
    if (v === undefined || v === null) return null;
    if (typeof v === 'string' || typeof v === 'boolean') return v;
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (!Array.isArray(v) && !object(v)) return invalid();
    if (ancestors.has(v)) return invalid();
    ancestors.add(v);
    const result = Array.isArray(v) ? v.map(normalized) : Object.fromEntries(Object.keys(v).sort()
      .filter((key) => v[key] !== undefined).map((key) => [key, normalized(v[key])]));
    ancestors.delete(v);
    return result;
  }
  return JSON.stringify(normalized(value));
}

function rowKey(store: StoreName, row: SyncRow): string { return row[store === 'app_settings' ? 'key' : 'id'] as string; }

function normalizeSnapshot(snapshot: SyncSnapshot): SyncSnapshot {
  const stores: SyncSnapshot['stores'] = {};
  for (const store of SYNC_STORES) stores[store] = [...(snapshot.stores[store] ?? [])].sort((a, b) => {
    const x = rowKey(store, a), y = rowKey(store, b);
    return x < y ? -1 : x > y ? 1 : 0;
  });
  return { formatVersion: snapshot.formatVersion, stores, files: snapshot.files };
}

export function snapshotsEqual(a: SyncSnapshot | null, b: SyncSnapshot | null): boolean {
  if (a === null || b === null) return a === b;
  return canonicalJson(normalizeSnapshot(a)) === canonicalJson(normalizeSnapshot(b));
}

export function snapshotIsEmpty(snapshot: SyncSnapshot): boolean {
  return SYNC_STORES.every((store) => !(snapshot.stores[store]?.length)) && !Object.keys(snapshot.files).length;
}

function validFileRef(value: unknown): value is FileRef {
  if (!shape(value, { path: text, hash: (v) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v), mime: text, size: (v) => integer(v) && (v as number) <= MAX_FILE_BYTES })) return false;
  const ref = value as unknown as FileRef;
  return /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\/[a-f0-9]{64}$/.test(ref.path) && ref.path.split('/')[1] === ref.hash;
}

/** Validate untrusted cloud JSON before it can be compared with or applied to local data. */
export function validateSnapshot(value: unknown): asserts value is SyncSnapshot {
  // Bound traversal before serialization; reject cycles, non-JSON values and deep input.
  let units = 0;
  const ancestors = new Set<object>();
  function bounded(v: unknown, depth: number): void {
    if (depth > 32) invalid();
    units += typeof v === 'string' ? v.length : 1;
    if (units > MAX_SNAPSHOT_BYTES) invalid();
    if (v === null || v === undefined || typeof v === 'string' || typeof v === 'boolean' || number(v)) return;
    if (!Array.isArray(v) && !object(v)) invalid();
    if (ancestors.has(v)) invalid();
    ancestors.add(v);
    if (Array.isArray(v)) {
      if (v.length > MAX_ROWS) invalid();
      for (const x of v) bounded(x, depth + 1);
    } else for (const [k, x] of Object.entries(v)) {
      if (FORBIDDEN_KEYS.has(k)) invalid();
      units += k.length;
      bounded(x, depth + 1);
    }
    ancestors.delete(v);
  }
  bounded(value, 0);
  if (!shape(value, { formatVersion: (v) => v === DATA_FORMAT_VERSION, stores: object, files: object })) invalid();
  const snapshot = value as unknown as SyncSnapshot;
  if (Object.keys(snapshot.stores).some((store) => !SYNC_STORES.includes(store as StoreName))) invalid();
  let totalRows = 0;
  for (const store of SYNC_STORES) {
    const rows = own(snapshot.stores, store) ? snapshot.stores[store] : [];
    if (!Array.isArray(rows)) invalid();
    totalRows += rows.length;
    if (totalRows > MAX_ROWS) invalid();
    const seen = new Set<string>();
    const naturalKeys = new Set<string>();
    for (const row of rows) {
      if (!validators[store]?.(row)) invalid();
      const key = rowKey(store, row);
      if (seen.has(key)) invalid();
      seen.add(key);
      if (store === 'character_settings' || store === 'world_overrides') {
        const naturalKey = canonicalJson([row.characterId, row.variantId, row.worldId, row.fieldKey]);
        if (naturalKeys.has(naturalKey)) invalid();
        naturalKeys.add(naturalKey);
      }
    }
  }
  const assetIds = new Set((snapshot.stores.assets ?? []).map((row) => row.id as string));
  if (Object.keys(snapshot.files).length !== assetIds.size) invalid();
  for (const [assetId, files] of Object.entries(snapshot.files)) {
    if (!id(assetId) || !assetIds.has(assetId) || !shape(files, { original: validFileRef }, { thumb: validFileRef })) invalid();
  }
  if (new TextEncoder().encode(canonicalJson(snapshot)).byteLength > MAX_SNAPSHOT_BYTES) invalid();
}

function same(a: unknown, b: unknown): boolean {
  if (a === undefined || b === undefined) return a === b;
  return canonicalJson(a) === canonicalJson(b);
}

function sameContent(a: unknown, b: unknown): boolean {
  const withoutTimestamp = (value: unknown) => object(value) && typeof value.updatedAt === 'number'
    ? Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'updatedAt')) : value;
  return same(withoutTimestamp(a), withoutTimestamp(b));
}

function containsDeletion(base: SyncSnapshot, side: SyncSnapshot): boolean {
  return SYNC_STORES.some((store) => {
    const remaining = new Set((side.stores[store] ?? []).map((row) => rowKey(store, row)));
    return (base.stores[store] ?? []).some((row) => !remaining.has(rowKey(store, row)));
  }) || Object.keys(base.files).some((key) => !own(side.files, key));
}

/** Three-way record merge. No timestamps are used as a last-writer-wins shortcut. */
export function mergeSnapshots(base: SyncSnapshot | null, local: SyncSnapshot, remote: SyncSnapshot): MergeResult {
  validateSnapshot(local);
  validateSnapshot(remote);
  if (base) validateSnapshot(base);
  const success = (snapshot: SyncSnapshot): MergeResult => ({ snapshot: normalizeSnapshot(snapshot), conflicts: [] });
  const conflict = (id: string): MergeResult => ({ snapshot: null, conflicts: [{ store: '*', id }] });
  if (snapshotsEqual(local, remote)) return success(local);
  if (base === null) {
    if (snapshotIsEmpty(local)) return success(remote);
    if (snapshotIsEmpty(remote)) return success(local);
    return conflict('first-sync');
  }
  if (snapshotsEqual(local, base)) return success(remote);
  if (snapshotsEqual(remote, base)) return success(local);
  // A deleted parent plus an independently changed child can silently orphan data.
  // Keep both device versions untouched and ask the user to resolve this explicitly.
  if (containsDeletion(base, local) || containsDeletion(base, remote)) return conflict('deletion-with-concurrent-change');

  const conflicts: MergeConflict[] = [];
  function mergeRows<T>(store: string, before: Map<string, T>, left: Map<string, T>, right: Map<string, T>): Map<string, T> {
    const result = new Map<string, T>();
    const keys = [...new Set([...before.keys(), ...left.keys(), ...right.keys()])].sort();
    for (const key of keys) {
      const b = before.get(key), l = left.get(key), r = right.get(key);
      let chosen: T | undefined;
      if (sameContent(l, r)) chosen = l;
      else if (sameContent(l, b)) chosen = r;
      else if (sameContent(r, b)) chosen = l;
      else { conflicts.push({ store, id: key }); continue; }
      // Both field edits can bump their shared parent character's timestamp. That
      // alone is not a content conflict; preserve the newest observed timestamp.
      if (object(chosen) && typeof chosen.updatedAt === 'number') {
        const timestamps = [b, l, r].map((row) => object(row) && typeof row.updatedAt === 'number' ? row.updatedAt : 0);
        chosen = { ...chosen, updatedAt: Math.max(...timestamps) } as T;
      }
      if (chosen !== undefined) result.set(key, chosen);
    }
    return result;
  }
  const stores: SyncSnapshot['stores'] = {};
  for (const store of SYNC_STORES) {
    const rows = (s: SyncSnapshot) => new Map((s.stores[store] ?? []).map((row) => [rowKey(store, row), row]));
    stores[store] = [...mergeRows(store, rows(base), rows(local), rows(remote)).values()];
  }
  const files = Object.fromEntries(mergeRows('files', new Map(Object.entries(base.files)), new Map(Object.entries(local.files)), new Map(Object.entries(remote.files))));
  if (conflicts.length) return { snapshot: null, conflicts };
  const merged: SyncSnapshot = { formatVersion: DATA_FORMAT_VERSION, stores, files };
  try { validateSnapshot(merged); } catch { return conflict('merged-data-incompatible'); }
  return success(merged);
}
