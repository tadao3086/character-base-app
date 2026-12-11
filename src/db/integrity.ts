// データの点検と修復（壊れた紐付け・欠けたサムネイルなどを見つけて直す）
import { getDB, notifyChange } from './db';
import type { Asset, AssetLink, Character, CharacterSetting, CharacterVariant, LifeEvent, Relationship, WorkCharacter } from './types';
import { makeThumbnail } from '../lib/image';

export interface CheckReport {
  orphanSettings: string[];
  orphanLinks: string[];
  orphanWorkChars: string[];
  orphanRelations: string[];
  orphanEvents: string[];
  orphanVariants: string[];
  missingBlobs: string[]; // 元画像が無い素材
  missingThumbs: string[]; // サムネイルが無い画像素材
  badMainAssets: string[]; // メイン画像が存在しないキャラ
  total: number;
}

export async function checkData(): Promise<CheckReport> {
  const db = await getDB();
  const [chars, settings, links, assets, variants, works, wc, rels, events, prompts, contents, blobKeys, thumbKeys] = await Promise.all([
    db.getAll('characters') as Promise<Character[]>,
    db.getAll('character_settings') as Promise<CharacterSetting[]>,
    db.getAll('asset_links') as Promise<AssetLink[]>,
    db.getAll('assets') as Promise<Asset[]>,
    db.getAll('character_variants') as Promise<CharacterVariant[]>,
    db.getAllKeys('works'),
    db.getAll('work_characters') as Promise<WorkCharacter[]>,
    db.getAll('relationships') as Promise<Relationship[]>,
    db.getAll('life_events') as Promise<LifeEvent[]>,
    db.getAllKeys('prompts'),
    db.getAllKeys('contents'),
    db.getAllKeys('asset_blobs'),
    db.getAllKeys('asset_thumbs'),
  ]);
  const charIds = new Set(chars.map((c) => c.id));
  const assetIds = new Set(assets.map((a) => a.id));
  const variantIds = new Set(variants.map((v) => v.id));
  const targets = new Set<string>([...charIds, ...variantIds, ...works.map(String), ...prompts.map(String), ...contents.map(String)]);
  const blobs = new Set(blobKeys.map(String));
  const thumbs = new Set(thumbKeys.map(String));
  const r: CheckReport = {
    orphanSettings: settings.filter((s) => !charIds.has(s.characterId) || (s.variantId && !variantIds.has(s.variantId))).map((s) => s.id),
    orphanLinks: links.filter((l) => !assetIds.has(l.assetId) || !targets.has(l.targetId)).map((l) => l.id),
    orphanWorkChars: wc.filter((x) => !charIds.has(x.characterId) || !works.map(String).includes(x.workId)).map((x) => x.id),
    orphanRelations: rels.filter((x) => !charIds.has(x.fromId) || !charIds.has(x.toId)).map((x) => x.id),
    orphanEvents: events.filter((x) => !charIds.has(x.characterId)).map((x) => x.id),
    orphanVariants: variants.filter((x) => !charIds.has(x.characterId)).map((x) => x.id),
    missingBlobs: assets.filter((a) => !blobs.has(a.id)).map((a) => a.id),
    missingThumbs: assets.filter((a) => a.width > 0 && blobs.has(a.id) && !thumbs.has(a.id)).map((a) => a.id),
    badMainAssets: chars.filter((c) => c.mainAssetId && !assetIds.has(c.mainAssetId)).map((c) => c.id),
    total: 0,
  };
  r.total = r.orphanSettings.length + r.orphanLinks.length + r.orphanWorkChars.length + r.orphanRelations.length + r.orphanEvents.length +
    r.orphanVariants.length + r.missingBlobs.length + r.missingThumbs.length + r.badMainAssets.length;
  return r;
}

/** 修復：紐付け先が無いデータを消し、サムネイルを作り直す（元画像が無い素材は消さずに残す） */
export async function repairData(r: CheckReport): Promise<number> {
  const db = await getDB();
  let n = 0;
  const tx = db.transaction(['character_settings', 'asset_links', 'work_characters', 'relationships', 'life_events', 'character_variants', 'characters'], 'readwrite');
  for (const id of r.orphanSettings) { await tx.objectStore('character_settings').delete(id); n++; }
  for (const id of r.orphanLinks) { await tx.objectStore('asset_links').delete(id); n++; }
  for (const id of r.orphanWorkChars) { await tx.objectStore('work_characters').delete(id); n++; }
  for (const id of r.orphanRelations) { await tx.objectStore('relationships').delete(id); n++; }
  for (const id of r.orphanEvents) { await tx.objectStore('life_events').delete(id); n++; }
  for (const id of r.orphanVariants) { await tx.objectStore('character_variants').delete(id); n++; }
  for (const id of r.badMainAssets) {
    const c = (await tx.objectStore('characters').get(id)) as Character | undefined;
    if (c) { await tx.objectStore('characters').put({ ...c, mainAssetId: undefined }); n++; }
  }
  await tx.done;
  for (const id of r.missingThumbs) {
    try {
      const b = (await db.get('asset_blobs', id))?.blob as Blob | undefined;
      if (!b) continue;
      const thumb = await makeThumbnail(b, 480);
      await db.put('asset_thumbs', { id, blob: thumb });
      n++;
    } catch {
      /* 作り直せない画像は飛ばす */
    }
  }
  notifyChange();
  return n;
}
