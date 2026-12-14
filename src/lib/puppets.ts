// ============================================================
// 最初から入っているオリジナルキャラ「パペットマン」（3アプリ共通・配布版）
// 顔を描かない役者キャラ。だれの話にも使える。ID は3アプリで同じ（CHARACTER BASE → MMB の参照がつながるように）
// ============================================================
import { addFiles, ensureTag, getSetting, linkAsset, listAssets, restoreAsset, restoreCharacter, saveSettingValue, setSetting, trashAsset, trashCharacter, updateCharacter } from '../db/repo';
import { getOne, put } from '../db/db';

export interface PuppetChar {
  id: string;
  name: string;
  /** 設定画（キャラクターシート） */
  sheet: string;
  /** MANGA BLOCKING の「見た目の目印」（80文字まで） */
  look: string;
  /** CHARACTER BASE の設定項目 */
  settings: Record<string, string>;
}

const COMMON = {
  face: '顔なし（目・鼻・口を描かない）',
  mustNot: '目・鼻・口を描かない。表情は顔で見せない',
  motion: '表情は頭の傾き・汗マーク・効果線で見せる（はっ＝頭のまわりに線、照れ＝汗マークと少しうつむく）',
  headRatio: '3〜4頭身くらい',
};

export const PUPPETS: PuppetChar[] = [
  {
    id: 'puppetman',
    name: 'パペットマン',
    sheet: '/puppets/puppetman.jpg',
    look: '顔なしの丸い頭・前髪がほんの少し・クルーネックのゆったりスウェットと長ズボン・厚底スニーカー',
    settings: {
      ...COMMON,
      catchcopy: 'どんな役でもこなす、顔のない役者',
      intro: '顔を描かない、どんな話にも出られるオリジナルキャラ。名前や役は、作品ごとに自由に決めてください。（最初から入っているキャラです）',
      hairStyle: 'つるんとした大きな丸い頭',
      bangs: '頭の前に、短い前髪がほんの少しだけ',
      bodyType: '細身。ぶかぶかの服',
      outfit: 'ゆったりしたクルーネックの長袖スウェット（袖口はリブ）と、ゆったりした長ズボン。厚底のスニーカー',
      silhouette: '大きな丸い頭と、ぶかぶかの服',
      mustKeep: '顔を描かない／前髪はほんの少しだけ／クルーネックのゆったりした服',
    },
  },
  {
    id: 'puppetman-girl',
    name: 'パペットマン（女の子Ver.）',
    sheet: '/puppets/puppetman-girl.jpg',
    look: '顔なし・あご丈のボブヘア・前髪が少し・クルーネックの長袖ロングワンピース・ソックスとスニーカー',
    settings: {
      ...COMMON,
      catchcopy: 'どんな役でもこなす、顔のない役者（女の子Ver.）',
      intro: '顔を描かない、どんな話にも出られるオリジナルキャラの女の子版。名前や役は、作品ごとに自由に決めてください。（最初から入っているキャラです）',
      hairStyle: 'あごの長さのボブヘア',
      bangs: '前髪がほんの少しだけ流れる',
      bodyType: '細身',
      outfit: 'クルーネックでふんわりした袖の長袖ロングワンピース（袖口はリブ）、白いソックス、ベルトで留めるスニーカー',
      silhouette: '丸いボブと、すその広がったワンピース',
      mustKeep: '顔を描かない／ボブヘア／前髪はほんの少しだけ／ロングワンピース',
    },
  },
];

// ---------------- CHARACTER BASE：初めて開いたときに入れる ----------------

const SEEDED_KEY = 'puppetsSeeded';
let running: Promise<void> | null = null;

/** 最初から入っているキャラを、まだ入れていなければ入れる（1回だけ。消した人には、もう入れない） */
export function seedPuppets(): Promise<void> {
  if (!running) running = doSeed().catch(() => undefined);
  return running;
}

async function doSeed() {
  if (await getSetting<boolean>(SEEDED_KEY, false)) return;
  // 先に印を付ける（途中で閉じても二重に入らないように）
  await setSetting(SEEDED_KEY, true);
  await addMissingPuppets();
}

/** まだ入っていないパペットマンだけを入れる（入っている人・ごみ箱にいる人はそのまま） */
async function addMissingPuppets(): Promise<number> {
  const tag = await ensureTag('パペットマン');
  let added = 0;
  // 一覧（新しい順）で「パペットマン」が先に来るよう、後ろから入れる
  for (const p of [...PUPPETS].reverse()) {
    if (await getOne('characters', p.id)) continue;
    const t = Date.now();
    await put('characters', { id: p.id, name: p.name, favorite: false, tagIds: [tag.id], createdAt: t, updatedAt: t, isSample: false });
    for (const [k, v] of Object.entries(p.settings)) await saveSettingValue(p.id, k, v);
    added++;
    // 前に入れた設定画が素材ライブラリに残っていれば、それを使う（同じ画像を二重に増やさない）
    const sheetName = `${p.name} 設定画`;
    const kept = (await listAssets(true)).find((a) => a.name === sheetName && a.category === 'キャラクターシート');
    if (kept) {
      if (kept.deletedAt) await restoreAsset(kept.id);
      await linkAsset(kept.id, 'character', p.id);
      await updateCharacter(p.id, { mainAssetId: kept.id });
      continue;
    }
    try {
      const r = await fetch(p.sheet);
      if (r.ok) {
        const file = new File([await r.blob()], `${sheetName}.jpg`, { type: 'image/jpeg' });
        const ok = await addFiles([file], { category: 'キャラクターシート', characterId: p.id });
        if (ok.ok[0]) await updateCharacter(p.id, { mainAssetId: ok.ok[0].id });
      }
    } catch {
      /* 画像が読めなくてもキャラは入れる */
    }
  }
  return added;
}

// ---------------- 設定画面：パペットマンを消す・入れ直す ----------------

const PUPPET_IDS = PUPPETS.map((p) => p.id);

/** 最初に一緒に入れた設定画（名前で見分ける。自分で足した画像には触らない） */
async function puppetSheet(id: string) {
  const p = PUPPETS.find((x) => x.id === id);
  const c = await getOne('characters', id);
  if (!p || !c?.mainAssetId) return undefined;
  const a = await getOne('assets', c.mainAssetId);
  return a && a.name === `${p.name} 設定画` ? a : undefined;
}

/** パペットマンが1人でも（ごみ箱ではなく）入っているか */
export async function hasPuppets(): Promise<boolean> {
  for (const id of PUPPET_IDS) {
    const c = await getOne('characters', id);
    if (c && !c.deletedAt) return true;
  }
  return false;
}

/** パペットマン2人を、最初に入れた設定画と一緒にごみ箱へ移す（ごみ箱から戻せる）。移した人数を返す */
export async function removePuppets(): Promise<number> {
  let n = 0;
  for (const id of PUPPET_IDS) {
    const c = await getOne('characters', id);
    if (c && !c.deletedAt) {
      const sheet = await puppetSheet(id);
      if (sheet && !sheet.deletedAt) await trashAsset(sheet.id);
      await trashCharacter(id);
      n++;
    }
  }
  return n;
}

/** パペットマン2人を入れ直す（ごみ箱にいれば戻し、完全に消していれば最初の状態で入れ直す）。戻した人数を返す */
export async function restorePuppets(): Promise<number> {
  // 初めて開いた直後に押されても二重に入らないよう、最初の入れ込みが終わるのを待つ
  await seedPuppets();
  let n = 0;
  for (const id of PUPPET_IDS) {
    const c = await getOne('characters', id);
    if (c?.deletedAt) {
      await restoreCharacter(id);
      const sheet = await puppetSheet(id);
      if (sheet?.deletedAt) await restoreAsset(sheet.id);
      n++;
    }
  }
  n += await addMissingPuppets();
  return n;
}
