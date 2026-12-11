// データ操作の窓口（画面から直接IndexedDBを触らない）
import { getDB, getAll, getOne, getByIndex, put, del, notifyChange, uid } from './db';
import { BASE_SCOPE } from './types';
import type {
  CharacterHistory, SettingStatus, CharacterVariant, World, Scope, Work, WorkCharacter, LifeEvent, Relationship, RelationshipHistory, Prompt, Content, RelationMap,
  Character, CharacterSetting, Tag, Asset, AssetLink, CustomFieldDef, ID, LinkTarget,
} from './types';
import { DEFAULT_ASSET_CATEGORIES } from '../fields';
import { makeThumbnail, readImageSize } from '../lib/image';

const now = () => Date.now();

// ---------------- アプリ設定 ----------------
export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const r = await getOne('app_settings', key);
  return r ? (r.value as T) : fallback;
}
export async function setSetting(key: string, value: unknown) {
  await put('app_settings', { key, value });
}

export async function getAssetCategories(): Promise<string[]> {
  return getSetting<string[]>('assetCategories', DEFAULT_ASSET_CATEGORIES);
}
export async function addAssetCategory(name: string) {
  const list = await getAssetCategories();
  const n = name.trim();
  if (!n || list.includes(n)) return;
  // 「その他」は最後に保つ
  const idx = list.indexOf('その他');
  const next = [...list];
  if (idx >= 0) next.splice(idx, 0, n);
  else next.push(n);
  await setSetting('assetCategories', next);
}
export async function removeAssetCategory(name: string) {
  const list = await getAssetCategories();
  await setSetting('assetCategories', list.filter((c) => c !== name));
}

export async function getCustomFields(): Promise<CustomFieldDef[]> {
  return getSetting<CustomFieldDef[]>('customFields', []);
}
export async function addCustomField(label: string, tab: string, multiline: boolean) {
  const list = await getCustomFields();
  const def: CustomFieldDef = { key: 'custom:' + uid().slice(0, 8), label: label.trim(), tab, multiline };
  await setSetting('customFields', [...list, def]);
  return def;
}
export async function removeCustomField(key: string) {
  const list = await getCustomFields();
  await setSetting('customFields', list.filter((f) => f.key !== key));
}

// ---------------- タグ ----------------
export async function listTags(): Promise<Tag[]> {
  const all = await getAll('tags');
  return all.sort((a, b) => a.name.localeCompare(b.name, 'ja'));
}
export async function ensureTag(name: string): Promise<Tag> {
  const n = name.trim().replace(/^#/, '');
  const all = await getAll('tags');
  const hit = all.find((t) => t.name === n);
  if (hit) return hit;
  const tag: Tag = { id: uid(), name: n, createdAt: now() };
  await put('tags', tag);
  return tag;
}
export async function deleteTag(id: ID) {
  const db = await getDB();
  const tx = db.transaction(['tags', 'characters', 'assets'], 'readwrite');
  await tx.objectStore('tags').delete(id);
  for (const store of ['characters', 'assets'] as const) {
    const os = tx.objectStore(store);
    const rows = (await os.getAll()) as (Character | Asset)[];
    for (const r of rows) {
      if (r.tagIds.includes(id)) await os.put({ ...r, tagIds: r.tagIds.filter((x) => x !== id) });
    }
  }
  await tx.done;
  notifyChange();
}

// ---------------- キャラクター ----------------
export async function listCharacters(includeDeleted = false): Promise<Character[]> {
  const all = await getAll('characters');
  return includeDeleted ? all : all.filter((c) => !c.deletedAt);
}
export async function getCharacter(id: ID) {
  return getOne('characters', id);
}
export async function createCharacter(name: string, isSample = false): Promise<Character> {
  const c: Character = {
    id: uid(), name: name.trim(), favorite: false, tagIds: [], createdAt: now(), updatedAt: now(), isSample,
  };
  await put('characters', c);
  return c;
}
export async function updateCharacter(id: ID, patch: Partial<Character>) {
  const c = await getOne('characters', id);
  if (!c) throw new Error('キャラクターが見つかりません');
  await put('characters', { ...c, ...patch, id, updatedAt: now() });
}
export async function trashCharacter(id: ID) {
  await updateCharacter(id, { deletedAt: now() });
}
export async function restoreCharacter(id: ID) {
  const c = await getOne('characters', id);
  if (!c) return;
  const { deletedAt: _d, ...rest } = c;
  await put('characters', { ...rest, updatedAt: now() });
}
/** 完全削除：設定・紐付けもまとめて消す（画像そのものは残す） */
export async function purgeCharacter(id: ID) {
  const db = await getDB();
  const stores = ['characters', 'character_settings', 'asset_links', 'character_variants', 'character_history', 'life_events', 'work_characters', 'world_overrides', 'relationships', 'relationship_history'];
  const tx = db.transaction(stores, 'readwrite');
  await tx.objectStore('characters').delete(id);
  const variantIds = (await tx.objectStore('character_variants').index('characterId').getAllKeys(id)).map(String);
  for (const s of ['character_settings', 'character_variants', 'character_history', 'life_events', 'work_characters', 'world_overrides']) {
    const os = tx.objectStore(s);
    const keys = await os.index('characterId').getAllKeys(id);
    for (const k of keys) await os.delete(k);
  }
  const links = tx.objectStore('asset_links');
  for (const k of await links.index('targetId').getAllKeys(id)) await links.delete(k);
  for (const v of variantIds) for (const k of await links.index('targetId').getAllKeys(v)) await links.delete(k);
  const rel = tx.objectStore('relationships');
  const rh = tx.objectStore('relationship_history');
  for (const k of [...(await rel.index('fromId').getAllKeys(id)), ...(await rel.index('toId').getAllKeys(id))]) {
    await rel.delete(k);
    for (const hk of await rh.index('relationshipId').getAllKeys(k)) await rh.delete(hk);
  }
  await tx.done;
  notifyChange();
}

// ---------------- 設定値 ----------------
export async function getSettings(characterId: ID, scope: Scope = BASE_SCOPE): Promise<CharacterSetting[]> {
  const rows = await getByIndex('character_settings', 'characterId', characterId);
  return rows.filter((r) => r.variantId === scope.variantId && r.worldId === scope.worldId);
}
export async function getAllScopesSettings(characterId: ID): Promise<CharacterSetting[]> {
  return getByIndex('character_settings', 'characterId', characterId);
}
export async function getAllSettings(): Promise<CharacterSetting[]> {
  return getAll('character_settings');
}

/** 基本設定の値を保存（空にしたら削除） */
export async function saveSettingValue(characterId: ID, fieldKey: string, value: string, scope: Scope = BASE_SCOPE) {
  const db = await getDB();
  const tx = db.transaction(['character_settings', 'characters'], 'readwrite');
  const os = tx.objectStore('character_settings');
  const rows = (await os.index('characterId').getAll(characterId)) as CharacterSetting[];
  const hit = rows.find((r) => r.fieldKey === fieldKey && r.variantId === scope.variantId && r.worldId === scope.worldId);
  const t = now();
  if (!value.trim()) {
    if (hit) await os.delete(hit.id);
  } else if (hit) {
    if (hit.value !== value) await os.put({ ...hit, value, updatedAt: t });
  } else {
    const rec: CharacterSetting = {
      id: uid(), characterId, variantId: scope.variantId, worldId: scope.worldId, fieldKey, value,
      status: 'confirmed', locked: false, updatedAt: t,
    };
    await os.put(rec);
  }
  const cs = tx.objectStore('characters');
  const c = (await cs.get(characterId)) as Character | undefined;
  if (c) await cs.put({ ...c, updatedAt: t });
  await tx.done;
  notifyChange();
}

// ---------------- 素材 ----------------
export async function listAssets(includeDeleted = false): Promise<Asset[]> {
  const all = await getAll('assets');
  return includeDeleted ? all : all.filter((a) => !a.deletedAt);
}
export async function getAsset(id: ID) {
  return getOne('assets', id);
}
export async function getAssetBlob(id: ID): Promise<Blob | undefined> {
  return (await getOne('asset_blobs', id))?.blob;
}
export async function getThumbBlob(id: ID): Promise<Blob | undefined> {
  return (await getOne('asset_thumbs', id))?.blob;
}
export async function listLinks(): Promise<AssetLink[]> {
  return getAll('asset_links');
}
export async function linksForTarget(targetId: ID): Promise<AssetLink[]> {
  const rows = await getByIndex('asset_links', 'targetId', targetId);
  return rows.sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
}
export async function linksForAsset(assetId: ID): Promise<AssetLink[]> {
  return getByIndex('asset_links', 'assetId', assetId);
}

export interface AddFileResult { ok: Asset[]; failed: { name: string; reason: string }[] }

/** 画像を一括登録。元ファイルはそのまま保存し、サムネイルを別に作る */
export async function addFiles(
  files: File[],
  opts: { category: string; characterId?: ID; variantId?: ID; isSample?: boolean },
  onProgress?: (done: number, total: number) => void,
): Promise<AddFileResult> {
  const result: AddFileResult = { ok: [], failed: [] };
  let baseOrder = 0;
  const target = opts.variantId ?? opts.characterId;
  if (target) baseOrder = (await linksForTarget(target)).length;
  let i = 0;
  for (const file of files) {
    try {
      const isImage = file.type.startsWith('image/');
      let width = 0, height = 0;
      let thumb: Blob | null = null;
      if (isImage) {
        try {
          const size = await readImageSize(file);
          width = size.width; height = size.height;
          thumb = await makeThumbnail(file, 480);
        } catch {
          // 表示できない画像形式でも元ファイルは保存する
        }
      }
      const t = now();
      const asset: Asset = {
        id: uid(), name: file.name.replace(/\.[^.]+$/, '') || '無題', category: opts.category,
        mimeType: file.type || 'application/octet-stream', size: file.size, width, height,
        tagIds: [], favorite: false, memo: '', createdAt: t, updatedAt: t, isSample: opts.isSample,
      };
      const db = await getDB();
      const tx = db.transaction(['assets', 'asset_blobs', 'asset_thumbs', 'asset_links', 'characters', 'character_variants'], 'readwrite');
      await tx.objectStore('assets').put(asset);
      await tx.objectStore('asset_blobs').put({ id: asset.id, blob: file });
      if (thumb) await tx.objectStore('asset_thumbs').put({ id: asset.id, blob: thumb });
      if (opts.variantId) {
        await tx.objectStore('asset_links').put({
          id: uid(), assetId: asset.id, targetType: 'variant', targetId: opts.variantId, official: false, order: baseOrder + i, createdAt: t,
        } as AssetLink);
        const vs = tx.objectStore('character_variants');
        const v = (await vs.get(opts.variantId)) as CharacterVariant | undefined;
        if (v) await vs.put({ ...v, updatedAt: t, mainAssetId: v.mainAssetId ?? (isImage && thumb ? asset.id : undefined) });
      } else if (opts.characterId) {
        const link: AssetLink = {
          id: uid(), assetId: asset.id, targetType: 'character', targetId: opts.characterId,
          official: false, order: baseOrder + i, createdAt: t,
        };
        await tx.objectStore('asset_links').put(link);
        const cs = tx.objectStore('characters');
        const c = (await cs.get(opts.characterId)) as Character | undefined;
        if (c) await cs.put({ ...c, updatedAt: t, mainAssetId: c.mainAssetId ?? (isImage && thumb ? asset.id : undefined) });
      }
      await tx.done;
      result.ok.push(asset);
    } catch (e) {
      const err = e as Error;
      const quota = err?.name === 'QuotaExceededError' || /quota/i.test(err?.message ?? '');
      result.failed.push({ name: file.name, reason: quota ? '端末の保存容量が足りません' : err?.message || '保存できませんでした' });
      if (quota) break; // 容量不足のときは残りも入らないので止める
    }
    i++;
    onProgress?.(i, files.length);
  }
  notifyChange();
  return result;
}

export async function updateAsset(id: ID, patch: Partial<Asset>) {
  const a = await getOne('assets', id);
  if (!a) throw new Error('素材が見つかりません');
  await put('assets', { ...a, ...patch, id, updatedAt: now() });
}
export async function trashAsset(id: ID) {
  await updateAsset(id, { deletedAt: now() });
}
export async function restoreAsset(id: ID) {
  const a = await getOne('assets', id);
  if (!a) return;
  const { deletedAt: _d, ...rest } = a;
  await put('assets', { ...rest, updatedAt: now() });
}
export async function purgeAsset(id: ID) {
  const db = await getDB();
  const tx = db.transaction(['assets', 'asset_blobs', 'asset_thumbs', 'asset_links', 'characters', 'character_variants'], 'readwrite');
  const vs = tx.objectStore('character_variants');
  for (const v of (await vs.getAll()) as CharacterVariant[]) if (v.mainAssetId === id) await vs.put({ ...v, mainAssetId: undefined });
  await tx.objectStore('assets').delete(id);
  await tx.objectStore('asset_blobs').delete(id);
  await tx.objectStore('asset_thumbs').delete(id);
  const links = tx.objectStore('asset_links');
  for (const k of await links.index('assetId').getAllKeys(id)) await links.delete(k);
  const cs = tx.objectStore('characters');
  for (const c of (await cs.getAll()) as Character[]) {
    if (c.mainAssetId === id) await cs.put({ ...c, mainAssetId: undefined });
  }
  await tx.done;
  notifyChange();
}

export async function linkAsset(assetId: ID, targetType: LinkTarget, targetId: ID) {
  const existing = await linksForAsset(assetId);
  if (existing.some((l) => l.targetId === targetId)) return;
  const order = (await linksForTarget(targetId)).length;
  await put('asset_links', { id: uid(), assetId, targetType, targetId, official: false, order, createdAt: now() });
}
export async function unlinkAsset(assetId: ID, targetId: ID) {
  const db = await getDB();
  const tx = db.transaction(['asset_links', 'characters', 'character_variants'], 'readwrite');
  const links = tx.objectStore('asset_links');
  for (const l of (await links.index('assetId').getAll(assetId)) as AssetLink[]) {
    if (l.targetId === targetId) await links.delete(l.id);
  }
  const vs = tx.objectStore('character_variants');
  const v = (await vs.get(targetId)) as CharacterVariant | undefined;
  if (v && v.mainAssetId === assetId) await vs.put({ ...v, mainAssetId: undefined });
  const cs = tx.objectStore('characters');
  const c = (await cs.get(targetId)) as Character | undefined;
  if (c && c.mainAssetId === assetId) await cs.put({ ...c, mainAssetId: undefined });
  await tx.done;
  notifyChange();
}
export async function setLinkOfficial(linkId: ID, official: boolean) {
  const l = await getOne('asset_links', linkId);
  if (l) await put('asset_links', { ...l, official });
}
/** キャラ内の並び順を入れ替え */
export async function reorderLinks(targetId: ID, orderedLinkIds: ID[]) {
  const db = await getDB();
  const tx = db.transaction('asset_links', 'readwrite');
  for (let i = 0; i < orderedLinkIds.length; i++) {
    const l = (await tx.store.get(orderedLinkIds[i])) as AssetLink | undefined;
    if (l && l.targetId === targetId) await tx.store.put({ ...l, order: i });
  }
  await tx.done;
  notifyChange();
}

// ---------------- 全体の件数 ----------------
export async function counts() {
  const [c, a, w] = await Promise.all([listCharacters(), listAssets(), getAll('works')]);
  return { characters: c.length, assets: a.length, works: w.filter((x) => !x.deletedAt).length };
}

// ---------------- 状態・ロック・履歴（フェーズ2-A） ----------------

export async function setSettingMeta(characterId: ID, fieldKey: string, patch: { status?: SettingStatus; locked?: boolean }) {
  const rows = await getByIndex('character_settings', 'characterId', characterId);
  const hit = rows.find((r) => r.fieldKey === fieldKey && r.variantId === null && r.worldId === null);
  if (!hit) return null;
  const next = { ...hit, ...patch };
  await put('character_settings', next);
  return { before: hit, after: next };
}

/** タブ内の入力済み・確定の項目をまとめてロック／解除 */
export async function setLockMany(characterId: ID, fieldKeys: string[], locked: boolean): Promise<number> {
  const db = await getDB();
  const tx = db.transaction('character_settings', 'readwrite');
  const rows = (await tx.store.index('characterId').getAll(characterId)) as CharacterSetting[];
  let n = 0;
  for (const r of rows) {
    if (r.variantId || r.worldId || !fieldKeys.includes(r.fieldKey) || !r.value.trim()) continue;
    if (locked && r.status !== 'confirmed') continue;
    if (r.locked !== locked) { await tx.store.put({ ...r, locked }); n++; }
  }
  await tx.done;
  notifyChange();
  return n;
}

export async function addHistory(e: Omit<CharacterHistory, 'id' | 'changedAt' | 'variantId' | 'worldId'> & Partial<Pick<CharacterHistory, 'variantId' | 'worldId'>>) {
  if (e.before === e.after && e.beforeStatus === e.afterStatus) return;
  await put('character_history', { variantId: null, worldId: null, ...e, id: uid(), changedAt: now() });
}

export async function listHistory(characterId: ID): Promise<CharacterHistory[]> {
  const rows = await getByIndex('character_history', 'characterId', characterId);
  return rows.sort((a, b) => b.changedAt - a.changedAt);
}

/** 履歴から元に戻す（戻したこと自体も履歴に残す） */
export async function revertFromHistory(h: CharacterHistory, reason = '履歴から元に戻した') {
  const rows = await getByIndex('character_settings', 'characterId', h.characterId);
  const cur = rows.find((r) => r.fieldKey === h.fieldKey && r.variantId === h.variantId && r.worldId === h.worldId);
  const curValue = cur?.value ?? '';
  const curStatus = cur?.status;
  await saveSettingValue(h.characterId, h.fieldKey, h.before);
  if (h.before.trim() && h.beforeStatus && h.beforeStatus !== 'unset') {
    await setSettingMeta(h.characterId, h.fieldKey, { status: h.beforeStatus });
  }
  await addHistory({
    characterId: h.characterId, fieldKey: h.fieldKey, before: curValue, after: h.before,
    beforeStatus: curStatus, afterStatus: h.before.trim() ? h.beforeStatus ?? curStatus : undefined,
    reason, relatedNote: '',
  });
}

// ---------------- 派生デザイン（フェーズ2-B） ----------------
export async function listVariants(characterId: ID, includeDeleted = false): Promise<CharacterVariant[]> {
  const rows = await getByIndex('character_variants', 'characterId', characterId);
  return rows.filter((v) => includeDeleted || !v.deletedAt).sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
}
export async function listAllVariants(includeDeleted = false): Promise<CharacterVariant[]> {
  const rows = await getAll('character_variants');
  return rows.filter((v) => includeDeleted || !v.deletedAt);
}
export async function getVariant(id: ID) {
  return getOne('character_variants', id);
}
export async function createVariant(characterId: ID, name: string, isSample = false): Promise<CharacterVariant> {
  const order = (await listVariants(characterId, true)).length;
  const v: CharacterVariant = { id: uid(), characterId, name: name.trim(), memo: '', prompt: '', order, createdAt: now(), updatedAt: now(), isSample };
  await put('character_variants', v);
  return v;
}
export async function updateVariant(id: ID, patch: Partial<CharacterVariant>) {
  const v = await getOne('character_variants', id);
  if (!v) throw new Error('派生デザインが見つかりません');
  await put('character_variants', { ...v, ...patch, id, updatedAt: now() });
}
export async function trashVariant(id: ID) {
  await updateVariant(id, { deletedAt: now() });
}
export async function restoreVariant(id: ID) {
  const v = await getOne('character_variants', id);
  if (!v) return;
  const { deletedAt: _d, ...rest } = v;
  await put('character_variants', { ...rest, updatedAt: now() });
}
export async function purgeVariant(id: ID) {
  const db = await getDB();
  const tx = db.transaction(['character_variants', 'character_settings', 'asset_links'], 'readwrite');
  const v = (await tx.objectStore('character_variants').get(id)) as CharacterVariant | undefined;
  await tx.objectStore('character_variants').delete(id);
  if (v) {
    const ss = tx.objectStore('character_settings');
    for (const r of (await ss.index('characterId').getAll(v.characterId)) as CharacterSetting[]) if (r.variantId === id) await ss.delete(r.id);
  }
  const links = tx.objectStore('asset_links');
  for (const k of await links.index('targetId').getAllKeys(id)) await links.delete(k);
  await tx.done;
  notifyChange();
}

// ---------------- 世界線（フェーズ2-B） ----------------
export async function listWorlds(includeDeleted = false): Promise<World[]> {
  const rows = await getAll('worlds');
  return rows.filter((w) => includeDeleted || !w.deletedAt).sort((a, b) => a.createdAt - b.createdAt);
}
export async function getWorld(id: ID) {
  return getOne('worlds', id);
}
export async function createWorld(name: string, isSample = false): Promise<World> {
  const w: World = { id: uid(), name: name.trim(), memo: '', createdAt: now(), updatedAt: now(), isSample };
  await put('worlds', w);
  return w;
}
export async function updateWorld(id: ID, patch: Partial<World>) {
  const w = await getOne('worlds', id);
  if (!w) throw new Error('世界線が見つかりません');
  await put('worlds', { ...w, ...patch, id, updatedAt: now() });
}
export async function trashWorld(id: ID) {
  await updateWorld(id, { deletedAt: now() });
}
export async function restoreWorld(id: ID) {
  const w = await getOne('worlds', id);
  if (!w) return;
  const { deletedAt: _d, ...rest } = w;
  await put('worlds', { ...rest, updatedAt: now() });
}
export async function purgeWorld(id: ID) {
  const db = await getDB();
  const tx = db.transaction(['worlds', 'character_settings'], 'readwrite');
  await tx.objectStore('worlds').delete(id);
  const ss = tx.objectStore('character_settings');
  for (const r of (await ss.getAll()) as CharacterSetting[]) if (r.worldId === id) await ss.delete(r.id);
  await tx.done;
  notifyChange();
}
/** 世界線ごとに、変更点を登録しているキャラ数 */
export async function worldUsage(): Promise<Map<ID, number>> {
  const rows = await getAll('character_settings');
  const m = new Map<ID, Set<ID>>();
  for (const r of rows) if (r.worldId) { if (!m.has(r.worldId)) m.set(r.worldId, new Set()); m.get(r.worldId)!.add(r.characterId); }
  return new Map([...m].map(([k, v]) => [k, v.size]));
}

// ---------------- 作品（フェーズ2-C） ----------------
export const WORK_FORMATS = ['漫画', 'アニメ', 'ゲーム', '小説', '動画', 'SNSシリーズ', 'イラスト集', 'その他'];
export const WORK_STATUSES = ['構想中', '制作中', '公開中', '完結', '休止中'];
export const WORK_ROLES = ['主人公', '主要人物', '脇役', '敵役', 'ゲスト'];

export async function listWorks(includeDeleted = false): Promise<Work[]> {
  const rows = await getAll('works');
  return rows.filter((w) => includeDeleted || !w.deletedAt);
}
export async function getWork(id: ID) {
  return getOne('works', id);
}
export async function createWork(title: string, isSample = false): Promise<Work> {
  const w: Work = { id: uid(), title: title.trim(), fields: {}, createdAt: now(), updatedAt: now(), isSample };
  await put('works', w);
  // 作品の相関図を自動で作る（登場キャラが自動で入る）
  await createMap({ name: '', workId: w.id, autoCast: true, isSample });
  return w;
}
export async function updateWork(id: ID, patch: Partial<Work>) {
  const w = await getOne('works', id);
  if (!w) throw new Error('作品が見つかりません');
  await put('works', { ...w, ...patch, id, updatedAt: now() });
}
export async function setWorkField(id: ID, key: string, value: string) {
  const w = await getOne('works', id);
  if (!w) throw new Error('作品が見つかりません');
  const fields = { ...w.fields };
  if (value.trim()) fields[key] = value;
  else delete fields[key];
  await put('works', { ...w, fields, updatedAt: now() });
}
export async function trashWork(id: ID) {
  await updateWork(id, { deletedAt: now() });
}
export async function restoreWork(id: ID) {
  const w = await getOne('works', id);
  if (!w) return;
  const { deletedAt: _d, ...rest } = w;
  await put('works', { ...rest, updatedAt: now() });
}
export async function purgeWork(id: ID) {
  const db = await getDB();
  const tx = db.transaction(['works', 'work_characters', 'asset_links', 'relation_maps'], 'readwrite');
  await tx.objectStore('works').delete(id);
  const rm = tx.objectStore('relation_maps');
  for (const k of await rm.index('workId').getAllKeys(id)) await rm.delete(k);
  const wc = tx.objectStore('work_characters');
  for (const k of await wc.index('workId').getAllKeys(id)) await wc.delete(k);
  const links = tx.objectStore('asset_links');
  for (const k of await links.index('targetId').getAllKeys(id)) await links.delete(k);
  await tx.done;
  notifyChange();
}
export async function listWorkCharacters(workId?: ID): Promise<WorkCharacter[]> {
  return workId ? getByIndex('work_characters', 'workId', workId) : getAll('work_characters');
}
export async function worksForCharacter(characterId: ID): Promise<WorkCharacter[]> {
  return getByIndex('work_characters', 'characterId', characterId);
}
/** 登場キャラを追加（すでにいれば役割を更新） */
export async function setWorkCharacter(workId: ID, characterId: ID, role: string) {
  const rows = await getByIndex('work_characters', 'workId', workId);
  const hit = rows.find((r) => r.characterId === characterId);
  await put('work_characters', hit ? { ...hit, role } : { id: uid(), workId, characterId, role });
  const w = await getOne('works', workId);
  if (w) await put('works', { ...w, updatedAt: now() });
}
export async function removeWorkCharacter(id: ID) {
  const db = await getDB();
  await db.delete('work_characters', id);
  notifyChange();
}
/** 作品の表紙に設定（素材との紐付けも作る） */
export async function setWorkCover(workId: ID, assetId: ID | undefined) {
  await updateWork(workId, { coverAssetId: assetId });
  if (assetId) await linkAsset(assetId, 'work', workId);
}

// ---------------- 人生の出来事（フェーズ3-A） ----------------
export const LIFE_KINDS = ['幼少期', '学生時代', '家族との出来事', '出会い', '別れ', '挫折', '成功体験', '人格形成', '現在の生活', '将来の予定', 'その他'];

export async function listLifeEvents(characterId: ID, includeDeleted = false): Promise<LifeEvent[]> {
  const rows = await getByIndex('life_events', 'characterId', characterId);
  return rows.filter((e) => includeDeleted || !e.deletedAt).sort((a, b) => a.sortKey - b.sortKey || a.createdAt - b.createdAt);
}
export async function listAllLifeEvents(includeDeleted = false): Promise<LifeEvent[]> {
  return (await getAll('life_events')).filter((e) => includeDeleted || !e.deletedAt);
}
export async function saveLifeEvent(e: Partial<LifeEvent> & { characterId: ID; title: string }): Promise<LifeEvent> {
  const t = now();
  if (e.id) {
    const cur = await getOne('life_events', e.id);
    if (!cur) throw new Error('出来事が見つかりません');
    const next = { ...cur, ...e, updatedAt: t } as LifeEvent;
    await put('life_events', next);
    return next;
  }
  const list = await listLifeEvents(e.characterId, true);
  const rec: LifeEvent = {
    id: uid(), characterId: e.characterId, title: e.title, when: e.when ?? '', body: e.body ?? '', kind: e.kind ?? '',
    relatedIds: e.relatedIds ?? [], sortKey: list.length ? Math.max(...list.map((x) => x.sortKey)) + 1 : 0, createdAt: t, updatedAt: t, isSample: e.isSample,
  };
  await put('life_events', rec);
  return rec;
}
export async function reorderLifeEvents(ids: ID[]) {
  const db = await getDB();
  const tx = db.transaction('life_events', 'readwrite');
  for (let i = 0; i < ids.length; i++) {
    const e = (await tx.store.get(ids[i])) as LifeEvent | undefined;
    if (e) await tx.store.put({ ...e, sortKey: i });
  }
  await tx.done;
  notifyChange();
}
export async function trashLifeEvent(id: ID) {
  const e = await getOne('life_events', id);
  if (e) await put('life_events', { ...e, deletedAt: now() });
}
export async function restoreLifeEvent(id: ID) {
  const e = await getOne('life_events', id);
  if (!e) return;
  const { deletedAt: _d, ...rest } = e;
  await put('life_events', rest);
}
export async function purgeLifeEvent(id: ID) {
  await del('life_events', id);
}

// ---------------- 人物関係（フェーズ3-A） ----------------
export const REL_KINDS = ['友人', '親友', '幼なじみ', '家族', '兄弟姉妹', '恋人', '片思い', 'ライバル', '師匠と弟子', '先輩と後輩', '上司と部下', '仲間', '敵', '因縁'];
export const REL_FEELINGS: { key: string; label: string }[] = [
  { key: 'like', label: '好意' }, { key: 'trust', label: '信頼' }, { key: 'wary', label: '警戒' }, { key: 'respect', label: '尊敬' }, { key: 'jealous', label: '嫉妬' },
];

export async function listRelationships(includeDeleted = false): Promise<Relationship[]> {
  return (await getAll('relationships')).filter((r) => includeDeleted || !r.deletedAt);
}
export async function getRelationship(id: ID) {
  return getOne('relationships', id);
}
export async function saveRelationship(r: Partial<Relationship> & { fromId: ID; toId: ID }): Promise<Relationship> {
  const t = now();
  if (r.id) {
    const cur = await getOne('relationships', r.id);
    if (!cur) throw new Error('関係が見つかりません');
    const next = { ...cur, ...r, updatedAt: t } as Relationship;
    await put('relationships', next);
    return next;
  }
  const rec: Relationship = { id: uid(), fromId: r.fromId, toId: r.toId, kind: r.kind ?? '', fields: r.fields ?? {}, worldId: r.worldId ?? null, createdAt: t, updatedAt: t, isSample: r.isSample };
  await put('relationships', rec);
  return rec;
}
export async function trashRelationship(id: ID) {
  const r = await getOne('relationships', id);
  if (r) await put('relationships', { ...r, deletedAt: now() });
}
export async function restoreRelationship(id: ID) {
  const r = await getOne('relationships', id);
  if (!r) return;
  const { deletedAt: _d, ...rest } = r;
  await put('relationships', rest);
}
export async function purgeRelationship(id: ID) {
  const db = await getDB();
  const tx = db.transaction(['relationships', 'relationship_history'], 'readwrite');
  await tx.objectStore('relationships').delete(id);
  const h = tx.objectStore('relationship_history');
  for (const k of await h.index('relationshipId').getAllKeys(id)) await h.delete(k);
  await tx.done;
  notifyChange();
}
export async function listRelHistory(relationshipId: ID): Promise<RelationshipHistory[]> {
  const rows = await getByIndex('relationship_history', 'relationshipId', relationshipId);
  return rows.sort((a, b) => a.changedAt - b.changedAt);
}
export async function addRelHistory(relationshipId: ID, when: string, note: string) {
  await put('relationship_history', { id: uid(), relationshipId, when, note, changedAt: now() });
}
export async function deleteRelHistory(id: ID) {
  await del('relationship_history', id);
}

/** 世界線を考えた「その時点で有効な関係」：世界線用があればそちら、なければ基本 */
export function effectiveRelations(all: Relationship[], worldId: ID | null): Relationship[] {
  const base = all.filter((r) => !r.worldId);
  if (!worldId) return base;
  const w = all.filter((r) => r.worldId === worldId);
  const key = (r: Relationship) => r.fromId + '>' + r.toId;
  const wKeys = new Set(w.map(key));
  return [...base.filter((r) => !wKeys.has(key(r))), ...w];
}

export async function getMapPositions(): Promise<Record<ID, { x: number; y: number }>> {
  return getSetting('mapPositions', {});
}
export async function saveMapPosition(id: ID, x: number, y: number) {
  const cur = await getMapPositions();
  await setSetting('mapPositions', { ...cur, [id]: { x: Math.round(x), y: Math.round(y) } });
}

// ---------------- プロンプト（フェーズ3-B） ----------------
export const PROMPT_KINDS = ['基本キャラクター再現', 'イラスト生成', '漫画生成', 'アニメーション生成', '動画生成', '3Dモデル生成', 'LINEスタンプ生成', 'グッズ制作', '衣装変更', '表情変更', 'ネガティブプロンプト'];

export async function listPrompts(includeDeleted = false): Promise<Prompt[]> {
  return (await getAll('prompts')).filter((p) => includeDeleted || !p.deletedAt);
}
export async function getPrompt(id: ID) {
  return getOne('prompts', id);
}
export async function createPrompt(init: Partial<Prompt> & { title: string }): Promise<Prompt> {
  const t = now();
  const p: Prompt = {
    id: uid(), title: init.title.trim(), body: init.body ?? '', kind: init.kind ?? 'イラスト生成', fields: init.fields ?? {},
    characterIds: init.characterIds ?? [], variantIds: init.variantIds ?? [], rating: init.rating ?? 0, version: 1, versions: [],
    createdAt: t, updatedAt: t, isSample: init.isSample,
  };
  await put('prompts', p);
  return p;
}
export async function updatePrompt(id: ID, patch: Partial<Prompt>) {
  const p = await getOne('prompts', id);
  if (!p) throw new Error('プロンプトが見つかりません');
  await put('prompts', { ...p, ...patch, id, updatedAt: now() });
}
/** 今の本文を「版N」として残し、次の版へ */
export async function snapshotPrompt(id: ID, note: string) {
  const p = await getOne('prompts', id);
  if (!p) throw new Error('プロンプトが見つかりません');
  const no = p.version ?? 1;
  const versions = [...(p.versions ?? []), { no, body: p.body, note, savedAt: now() }];
  await put('prompts', { ...p, versions, version: no + 1, updatedAt: now() });
  return no;
}
export async function duplicatePrompt(id: ID): Promise<Prompt> {
  const p = await getOne('prompts', id);
  if (!p) throw new Error('プロンプトが見つかりません');
  return createPrompt({ ...p, title: p.title + '（コピー）', versions: [], version: 1 });
}
export async function trashPrompt(id: ID) { await updatePrompt(id, { deletedAt: now() }); }
export async function restorePrompt(id: ID) {
  const p = await getOne('prompts', id);
  if (!p) return;
  const { deletedAt: _d, ...rest } = p;
  await put('prompts', rest);
}
export async function purgePrompt(id: ID) {
  const db = await getDB();
  const tx = db.transaction(['prompts', 'asset_links'], 'readwrite');
  await tx.objectStore('prompts').delete(id);
  const links = tx.objectStore('asset_links');
  for (const k of await links.index('targetId').getAllKeys(id)) await links.delete(k);
  await tx.done;
  notifyChange();
}
/** プロンプトに画像を紐付け（参考画像／生成結果） */
export async function linkPromptAsset(promptId: ID, assetId: ID, role: 'ref' | 'result') {
  const existing = await linksForTarget(promptId);
  const hit = existing.find((l) => l.assetId === assetId);
  if (hit) {
    if (hit.role !== role) await put('asset_links', { ...hit, role });
    return;
  }
  await put('asset_links', { id: uid(), assetId, targetType: 'prompt', targetId: promptId, official: false, order: existing.length, role, createdAt: now() });
}

// ---------------- 成果物（フェーズ3-B） ----------------
export const CONTENT_KINDS = ['漫画', 'アニメーション', '動画', 'イラスト', 'LINEスタンプ', 'アクリルスタンド', 'ポスター', 'BOOTHグッズ', 'SNS投稿', 'ゲーム素材', 'その他'];
export const CONTENT_STATUSES = ['未公開', '制作中', '公開済み'];

export async function listContents(includeDeleted = false): Promise<Content[]> {
  return (await getAll('contents')).filter((c) => includeDeleted || !c.deletedAt);
}
export async function getContent(id: ID) {
  return getOne('contents', id);
}
export async function createContent(init: Partial<Content> & { title: string }): Promise<Content> {
  const t = now();
  const c: Content = {
    id: uid(), title: init.title.trim(), kind: init.kind ?? 'イラスト', status: init.status ?? '制作中', fields: init.fields ?? {},
    characterIds: init.characterIds ?? [], workId: init.workId, createdAt: t, updatedAt: t, isSample: init.isSample,
  };
  await put('contents', c);
  return c;
}
export async function updateContent(id: ID, patch: Partial<Content>) {
  const c = await getOne('contents', id);
  if (!c) throw new Error('成果物が見つかりません');
  await put('contents', { ...c, ...patch, id, updatedAt: now() });
}
export async function trashContent(id: ID) { await updateContent(id, { deletedAt: now() }); }
export async function restoreContent(id: ID) {
  const c = await getOne('contents', id);
  if (!c) return;
  const { deletedAt: _d, ...rest } = c;
  await put('contents', rest);
}
export async function purgeContent(id: ID) {
  const db = await getDB();
  const tx = db.transaction(['contents', 'asset_links'], 'readwrite');
  await tx.objectStore('contents').delete(id);
  const links = tx.objectStore('asset_links');
  for (const k of await links.index('targetId').getAllKeys(id)) await links.delete(k);
  await tx.done;
  notifyChange();
}
export async function listAllRelHistory(): Promise<RelationshipHistory[]> {
  return (await getAll('relationship_history')).sort((a, b) => a.changedAt - b.changedAt);
}

// ---------------- 相関図（複数） ----------------
export async function listMaps(includeDeleted = false): Promise<RelationMap[]> {
  return (await getAll('relation_maps')).filter((m) => includeDeleted || !m.deletedAt).sort((a, b) => a.createdAt - b.createdAt);
}
export async function getMap(id: ID) {
  return getOne('relation_maps', id);
}
export async function createMap(init: Partial<RelationMap> & { name: string }): Promise<RelationMap> {
  const t = now();
  const m: RelationMap = {
    id: uid(), name: init.name.trim(), workId: init.workId ?? null, autoCast: init.autoCast ?? false, memberIds: init.memberIds ?? [],
    excludedIds: [], worldId: init.worldId ?? null, positions: {}, createdAt: t, updatedAt: t, isSample: init.isSample,
  };
  await put('relation_maps', m);
  return m;
}
export async function updateMap(id: ID, patch: Partial<RelationMap>) {
  const m = await getOne('relation_maps', id);
  if (!m) throw new Error('相関図が見つかりません');
  await put('relation_maps', { ...m, ...patch, id, updatedAt: now() });
}
export async function saveMapPos(id: ID, charId: ID, x: number, y: number) {
  const m = await getOne('relation_maps', id);
  if (!m) return;
  await put('relation_maps', { ...m, positions: { ...m.positions, [charId]: { x: Math.round(x), y: Math.round(y) } } });
}
export async function trashMap(id: ID) { await updateMap(id, { deletedAt: now() }); }
export async function restoreMap(id: ID) {
  const m = await getOne('relation_maps', id);
  if (!m) return;
  const { deletedAt: _d, ...rest } = m;
  await put('relation_maps', rest);
}
export async function purgeMap(id: ID) { await del('relation_maps', id); }

/** 相関図に入っているキャラ（作品連動なら登場キャラ＋手動追加−外したキャラ） */
export function mapMembers(m: RelationMap, cast: WorkCharacter[]): ID[] {
  const set = new Set(m.memberIds);
  if (m.workId && m.autoCast) for (const c of cast) if (c.workId === m.workId) set.add(c.characterId);
  for (const x of m.excludedIds ?? []) set.delete(x);
  return [...set];
}

/** まだ相関図が無い作品に、作品の相関図を作る */
export async function ensureWorkMaps(): Promise<number> {
  const [works, maps] = await Promise.all([listWorks(), listMaps(true)]);
  let n = 0;
  for (const w of works) {
    if (maps.some((m) => m.workId === w.id)) continue;
    await createMap({ name: '', workId: w.id, autoCast: true, isSample: w.isSample });
    n++;
  }
  return n;
}
