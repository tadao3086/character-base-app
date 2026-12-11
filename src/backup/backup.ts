// バックアップ（ZIP）の書き出しと復元
import JSZip from 'jszip';
import { getDB, notifyChange } from '../db/db';
import { DATA_FORMAT_VERSION, DATA_STORES, type StoreName, type Asset, type AssetLink, type Character, type CustomFieldDef } from '../db/types';
import { extFromMime } from '../lib/image';
import { setSetting } from '../db/repo';

declare const __APP_VERSION__: string;
const APP_NAME = 'CHARACTER BASE';

export interface Manifest {
  app: string;
  kind: 'full' | 'character';
  formatVersion: number;
  appVersion: string;
  exportedAt: number;
  title: string;
  counts: Record<string, number>;
  files: { assetId: string; original: string; thumb?: string }[];
}

type Rows = Partial<Record<StoreName, Record<string, unknown>[]>>;

function stamp(t = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${t.getFullYear()}${p(t.getMonth() + 1)}${p(t.getDate())}-${p(t.getHours())}${p(t.getMinutes())}`;
}

function safeName(s: string) {
  return s.replace(/[\\/:*?"<>|\n\r\t]/g, '_').slice(0, 60) || 'file';
}

async function buildZip(kind: Manifest['kind'], title: string, rows: Rows, assetIds: string[]): Promise<Blob> {
  const db = await getDB();
  const zip = new JSZip();
  const files: Manifest['files'] = [];
  const assetMap = new Map(((rows.assets ?? []) as unknown as Asset[]).map((a) => [a.id, a]));
  for (const id of assetIds) {
    const a = assetMap.get(id);
    const blob = (await db.get('asset_blobs', id))?.blob as Blob | undefined;
    if (!a || !blob) continue;
    const original = `images/${id}/${safeName(a.name)}.${extFromMime(a.mimeType)}`;
    zip.file(original, blob, { compression: 'STORE' });
    const tb = (await db.get('asset_thumbs', id))?.blob as Blob | undefined;
    let thumb: string | undefined;
    if (tb) {
      thumb = `thumbs/${id}.${extFromMime(tb.type)}`;
      zip.file(thumb, tb, { compression: 'STORE' });
    }
    files.push({ assetId: id, original, thumb });
  }
  const counts: Record<string, number> = {};
  for (const [k, v] of Object.entries(rows)) counts[k] = v?.length ?? 0;
  const manifest: Manifest = {
    app: APP_NAME, kind, formatVersion: DATA_FORMAT_VERSION, appVersion: __APP_VERSION__,
    exportedAt: Date.now(), title, counts, files,
  };
  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('data.json', JSON.stringify({ formatVersion: DATA_FORMAT_VERSION, stores: rows }));
  zip.file('はじめにお読みください.txt',
    `${APP_NAME} のバックアップファイルです。\n` +
    `アプリの「設定」→「バックアップから復元」でこのZIPを選ぶと元に戻せます。\n` +
    `images フォルダには元画像（劣化なし）が入っています。\n\n作成日時：${new Date().toLocaleString('ja-JP')}\n内容：${title}\n`);
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

/** 全データの一括バックアップ */
export async function exportAll(): Promise<{ blob: Blob; filename: string }> {
  const db = await getDB();
  const rows: Rows = {};
  const t = Date.now();
  for (const s of DATA_STORES) rows[s] = (await db.getAll(s)) as Record<string, unknown>[];
  // バックアップ内の「最終バックアップ日時」もこの時刻にしておく（復元後に古い日時へ戻らないように）
  rows.app_settings = [...(rows.app_settings ?? []).filter((r) => r.key !== 'lastBackupAt'), { key: 'lastBackupAt', value: t }];
  const assetIds = (rows.assets ?? []).map((a) => a.id as string);
  const blob = await buildZip('full', '全データ', rows, assetIds);
  await setSetting('lastBackupAt', t);
  return { blob, filename: `character-base_全データ_${stamp()}.zip` };
}

/** キャラクター単位のバックアップ */
export async function exportCharacter(characterId: string): Promise<{ blob: Blob; filename: string }> {
  const db = await getDB();
  const c = (await db.get('characters', characterId)) as Character | undefined;
  if (!c) throw new Error('キャラクターが見つかりません');
  const byChar = async (s: StoreName) => (await db.getAllFromIndex(s, 'characterId', characterId)) as Record<string, unknown>[];
  const variantRows = (await db.getAllFromIndex('character_variants', 'characterId', characterId)) as { id: string }[];
  const promptRows = ((await db.getAll('prompts')) as { id: string; characterIds?: string[] }[]).filter((p) => p.characterIds?.includes(characterId));
  const contentRows = ((await db.getAll('contents')) as { id: string; characterIds?: string[] }[]).filter((p) => p.characterIds?.includes(characterId));
  const links: AssetLink[] = [];
  for (const t of [characterId, ...variantRows.map((v) => v.id), ...promptRows.map((p) => p.id), ...contentRows.map((p) => p.id)]) links.push(...((await db.getAllFromIndex('asset_links', 'targetId', t)) as AssetLink[]));
  const assetIds = [...new Set(links.map((l) => l.assetId))];
  const assets: Record<string, unknown>[] = [];
  for (const id of assetIds) {
    const a = await db.get('assets', id);
    if (a) assets.push(a);
  }
  const tagIds = new Set<string>([...c.tagIds, ...assets.flatMap((a) => (a as unknown as Asset).tagIds)]);
  const tags = ((await db.getAll('tags')) as { id: string }[]).filter((t) => tagIds.has(t.id));
  const settingRows = await byChar('character_settings');
  const wcRows = await byChar('work_characters');
  const relRows = [
    ...((await db.getAllFromIndex('relationships', 'fromId', characterId)) as Record<string, unknown>[]),
    ...((await db.getAllFromIndex('relationships', 'toId', characterId)) as Record<string, unknown>[]),
  ];
  const relHist: Record<string, unknown>[] = [];
  for (const r of relRows) relHist.push(...((await db.getAllFromIndex('relationship_history', 'relationshipId', r.id as string)) as Record<string, unknown>[]));
  const workIds = new Set(wcRows.map((r) => r.workId as string));
  const workRows = ((await db.getAll('works')) as { id: string }[]).filter((w) => workIds.has(w.id));
  const worldIds = new Set(settingRows.map((s) => s.worldId as string | null).filter(Boolean) as string[]);
  const worlds = ((await db.getAll('worlds')) as { id: string }[]).filter((w) => worldIds.has(w.id));
  const appSettings = ((await db.getAll('app_settings')) as { key: string }[]).filter((s) => s.key === 'customFields' || s.key === 'assetCategories');
  const rows: Rows = {
    characters: [c as unknown as Record<string, unknown>],
    character_settings: settingRows,
    worlds: worlds as unknown as Record<string, unknown>[],
    works: workRows as unknown as Record<string, unknown>[],
    work_characters: wcRows,
    relationships: relRows,
    prompts: promptRows as unknown as Record<string, unknown>[],
    contents: contentRows as unknown as Record<string, unknown>[],
    relationship_history: relHist,
    character_variants: await byChar('character_variants'),
    character_history: await byChar('character_history'),
    life_events: await byChar('life_events'),
    world_overrides: await byChar('world_overrides'),
    assets,
    asset_links: links as unknown as Record<string, unknown>[],
    tags,
    app_settings: appSettings,
  };
  const blob = await buildZip('character', c.name, rows, assetIds);
  return { blob, filename: `character-base_${safeName(c.name)}_${stamp()}.zip` };
}

// ---------------- 復元 ----------------
export interface RestorePlan {
  manifest: Manifest;
  rows: Rows;
  blobs: Map<string, { original: Blob; thumb?: Blob }>;
  warnings: string[];
  duplicates: { store: StoreName; count: number }[];
  sameNameCharacters: string[];
  totalDuplicates: number;
}

export class BackupError extends Error {}

const REQUIRED_KEY: Partial<Record<StoreName, string>> = { app_settings: 'key' };

/** ZIPを読み込んで中身を検証する（この段階ではデータは一切変更しない） */
export async function inspectBackup(file: File): Promise<RestorePlan> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    throw new BackupError('ZIPファイルとして読み込めませんでした。CHARACTER BASE のバックアップファイルを選んでください。');
  }
  const mf = zip.file('manifest.json');
  const df = zip.file('data.json');
  if (!mf || !df) throw new BackupError('CHARACTER BASE のバックアップではありません（manifest.json または data.json がありません）。');
  let manifest: Manifest;
  let data: { formatVersion: number; stores: Rows };
  try {
    manifest = JSON.parse(await mf.async('string'));
    data = JSON.parse(await df.async('string'));
  } catch {
    throw new BackupError('バックアップの中身が壊れています（JSONを読み込めません）。');
  }
  if (manifest.app !== APP_NAME) throw new BackupError('CHARACTER BASE 以外のアプリのファイルです。');
  if (typeof manifest.formatVersion !== 'number' || manifest.formatVersion > DATA_FORMAT_VERSION) {
    throw new BackupError(`このバックアップは新しい版のアプリで作られています（形式 v${manifest.formatVersion}）。アプリを更新してから復元してください。`);
  }
  if (!data || typeof data.stores !== 'object' || data.stores === null) throw new BackupError('バックアップのデータ部分が見つかりません。');

  const rows: Rows = {};
  const warnings: string[] = [];
  for (const [store, list] of Object.entries(data.stores)) {
    if (!DATA_STORES.includes(store as StoreName)) {
      warnings.push(`知らないデータ「${store}」は読み飛ばします`);
      continue;
    }
    if (!Array.isArray(list)) throw new BackupError(`「${store}」の形式が正しくありません。`);
    const key = REQUIRED_KEY[store as StoreName] ?? 'id';
    for (const r of list) {
      if (!r || typeof r !== 'object' || typeof (r as Record<string, unknown>)[key] !== 'string') {
        throw new BackupError(`「${store}」に壊れたデータが含まれています。`);
      }
    }
    rows[store as StoreName] = list as Record<string, unknown>[];
  }
  for (const c of (rows.characters ?? []) as unknown as Character[]) {
    if (typeof c.name !== 'string' || !Array.isArray(c.tagIds)) throw new BackupError('キャラクターのデータが壊れています。');
  }

  // 画像ファイル
  const blobs = new Map<string, { original: Blob; thumb?: Blob }>();
  const assets = (rows.assets ?? []) as unknown as Asset[];
  const fileMap = new Map((manifest.files ?? []).map((f) => [f.assetId, f]));
  let missing = 0;
  for (const a of assets) {
    const f = fileMap.get(a.id);
    const of = f && zip.file(f.original);
    if (!of) {
      missing++;
      continue;
    }
    const original = new Blob([await of.async('arraybuffer')], { type: a.mimeType });
    const tf = f.thumb ? zip.file(f.thumb) : null;
    const ext = (f.thumb ?? '').split('.').pop()?.toLowerCase();
    const thumbType = ext === 'webp' ? 'image/webp' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : 'image/png';
    const thumb = tf ? new Blob([await tf.async('arraybuffer')], { type: thumbType }) : undefined;
    blobs.set(a.id, { original, thumb });
  }
  if (missing) warnings.push(`画像ファイルが見つからない素材が ${missing} 件あります（素材の情報だけ復元されます）`);

  // 重複の検出
  const db = await getDB();
  const duplicates: RestorePlan['duplicates'] = [];
  let totalDuplicates = 0;
  for (const [store, list] of Object.entries(rows) as [StoreName, Record<string, unknown>[]][]) {
    if (store === 'app_settings') continue;
    const keys = new Set((await db.getAllKeys(store)).map(String));
    const n = list.filter((r) => keys.has(String(r.id))).length;
    if (n) {
      duplicates.push({ store, count: n });
      totalDuplicates += n;
    }
  }
  const existingNames = new Set(((await db.getAll('characters')) as Character[]).filter((c) => !c.deletedAt).map((c) => c.name));
  const existingIds = new Set((await db.getAllKeys('characters')).map(String));
  const sameNameCharacters = ((rows.characters ?? []) as unknown as Character[])
    .filter((c) => !existingIds.has(c.id) && existingNames.has(c.name))
    .map((c) => c.name);

  return { manifest, rows, blobs, warnings, duplicates, sameNameCharacters, totalDuplicates };
}

export type RestoreMode = 'replace' | 'add-skip' | 'add-update';

/**
 * 復元を実行。すべてを1つのトランザクションで書き込むため、
 * 途中で失敗した場合は何も変更されず、既存データは守られる。
 */
export async function applyRestore(plan: RestorePlan, mode: RestoreMode): Promise<{ added: number; updated: number; skipped: number }> {
  const db = await getDB();
  const stores = [...DATA_STORES, 'asset_blobs', 'asset_thumbs'] as StoreName[];
  const tx = db.transaction(stores, 'readwrite');
  let added = 0, updated = 0, skipped = 0;
  try {
    if (mode === 'replace') {
      for (const s of stores) await tx.objectStore(s).clear();
    }
    for (const [store, list] of Object.entries(plan.rows) as [StoreName, Record<string, unknown>[]][]) {
      const os = tx.objectStore(store);
      if (store === 'app_settings') {
        for (const r of list) {
          const key = r.key as string;
          if (mode === 'replace') {
            await os.put(r);
            continue;
          }
          if (key === 'lastBackupAt') continue;
          const cur = (await os.get(key)) as { key: string; value: unknown } | undefined;
          if (!cur) {
            await os.put(r);
          } else if (key === 'assetCategories') {
            const merged = [...new Set([...(cur.value as string[]), ...((r.value as string[]) ?? [])])];
            await os.put({ key, value: merged });
          } else if (key === 'customFields') {
            const curList = cur.value as CustomFieldDef[];
            const add = ((r.value as CustomFieldDef[]) ?? []).filter((d) => !curList.some((x) => x.key === d.key));
            await os.put({ key, value: [...curList, ...add] });
          } else if (mode === 'add-update') {
            await os.put(r);
          }
        }
        continue;
      }
      for (const r of list) {
        const exists = mode === 'replace' ? false : (await os.getKey(r.id as string)) !== undefined;
        if (exists && mode === 'add-skip') {
          skipped++;
          continue;
        }
        await os.put(r);
        if (exists) updated++;
        else added++;
        if (store === 'assets') {
          const b = plan.blobs.get(r.id as string);
          if (b) {
            await tx.objectStore('asset_blobs').put({ id: r.id, blob: b.original });
            if (b.thumb) await tx.objectStore('asset_thumbs').put({ id: r.id, blob: b.thumb });
          }
        }
      }
    }
    await tx.done;
  } catch (e) {
    try {
      tx.abort();
    } catch {
      /* すでに中断済み */
    }
    throw new BackupError('復元中にエラーが起きたため、取り消しました。既存のデータは変更されていません。（' + (e as Error).message + '）');
  }
  notifyChange();
  return { added, updated, skipped };
}

export const STORE_LABEL: Partial<Record<StoreName, string>> = {
  characters: 'キャラクター', character_settings: '設定項目', assets: '素材', asset_links: '素材の紐付け', tags: 'タグ',
  character_variants: '派生デザイン', character_history: '設定履歴', life_events: '人生の出来事', worlds: '世界線',
  world_overrides: '世界線の設定', relationships: '人物関係', relationship_history: '関係の変化', works: '作品',
  work_characters: '作品の登場キャラ', prompts: 'プロンプト', contents: '成果物', app_settings: 'アプリ設定',
};
