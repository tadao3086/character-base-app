// 制作資料の自動組み立て（生成AIは使わず、保存済みの情報をテンプレートに沿って並べる）
import JSZip from 'jszip';
import {
  listCharacters, getAllSettings, getCustomFields, listTags, listAllVariants, listWorlds, listWorks, listWorkCharacters,
  listRelationships, effectiveRelations, listAllLifeEvents, listAssets, listLinks, listPrompts, getAssetBlob, REL_FEELINGS, listAllRelHistory,
} from '../db/repo';
import type { Asset, Character, CharacterSetting, CustomFieldDef, Prompt } from '../db/types';
import { FIELD_MAP } from '../fields';
import { colorsToText } from './settingsIO';
import { extFromMime } from './image';

// ---------------- 用途とテンプレート ----------------
export type SectionKey = 'basic' | 'likes' | 'appearance' | 'colors' | 'drawRules' | 'voiceMotion' | 'personality' | 'speech' | 'life' | 'relations' | 'works' | 'images' | 'prompts';

export const SECTIONS: { key: SectionKey; label: string; fields?: string[]; customTab?: string }[] = [
  { key: 'basic', label: '基本プロフィール', fields: ['reading', 'nickname', 'catchcopy', 'intro', 'age', 'birthday', 'gender', 'species', 'height', 'weight', 'job', 'affiliation', 'residence', 'family', 'free'], customTab: 'profile' },
  { key: 'likes', label: '好み・特技・能力', fields: ['hobby', 'skill', 'ability', 'likes', 'dislikes'] },
  { key: 'appearance', label: '外見', fields: ['hairStyle', 'hairColor', 'bangs', 'eyeShape', 'eyeColor', 'face', 'skin', 'bodyType', 'headRatio', 'outfit', 'outfitVariations', 'accessory', 'extra', 'silhouette'], customTab: 'appearance' },
  { key: 'colors', label: 'イメージカラー', fields: ['imageColors'] },
  { key: 'drawRules', label: '作画ルール', fields: ['mustKeep', 'mustNot'] },
  { key: 'voiceMotion', label: '声・動き', fields: ['voice', 'motion'] },
  { key: 'personality', label: '人格・内面', fields: ['personality', 'strengths', 'weaknessTrait', 'weakPoint', 'complex', 'values', 'belief', 'desire', 'fear', 'dream', 'lifeGoal', 'principle', 'emotion', 'stress', 'treatOthers', 'past', 'trauma', 'contradiction', 'growth'], customTab: 'personality' },
  { key: 'speech', label: '口調・セリフ', fields: ['firstPerson', 'secondPerson', 'speechStyle', 'catchphrase', 'ending', 'oftenWords', 'neverWords', 'lineHappy', 'lineAngry', 'lineSad', 'callOthers', 'lineSamples'], customTab: 'speech' },
  { key: 'life', label: '人生の出来事' },
  { key: 'relations', label: '人間関係' },
  { key: 'works', label: '出演作品' },
  { key: 'images', label: '参考画像' },
  { key: 'prompts', label: 'プロンプト' },
];

export interface Purpose {
  key: string;
  label: string;
  sections: SectionKey[];
  imageCategories: string[];
  promptKinds: string[];
  focus: string;
}

export const PURPOSES: Purpose[] = [
  { key: 'manga', label: '漫画制作', sections: ['basic', 'appearance', 'colors', 'drawRules', 'personality', 'speech', 'relations', 'works'], imageCategories: ['漫画版', 'キャラクターシート', '表情差分', 'モノクロ版'], promptKinds: ['漫画生成', '基本キャラクター再現'], focus: '外見・人格・口調・人間関係を守り、キャラクターらしいセリフと行動で描いてください。' },
  { key: 'illust', label: 'イラスト制作', sections: ['basic', 'appearance', 'colors', 'drawRules', 'images', 'prompts'], imageCategories: ['立ち絵', '三面図', 'キャラクターシート', '衣装差分'], promptKinds: ['イラスト生成', '基本キャラクター再現', '衣装変更', 'ネガティブプロンプト'], focus: '外見・衣装・配色・作画ルールを必ず守ってください。' },
  { key: 'anime', label: 'アニメ制作', sections: ['basic', 'appearance', 'colors', 'drawRules', 'voiceMotion', 'personality', 'speech', 'images'], imageCategories: ['三面図', '表情差分', 'ポーズ集', 'アニメ版'], promptKinds: ['アニメーション生成', '動画生成', '表情変更'], focus: '外見・表情・動作・声・人格を守ってください。' },
  { key: 'game', label: 'ゲーム制作', sections: ['basic', 'likes', 'personality', 'speech', 'images'], imageCategories: ['立ち絵', '表情差分', '3Dモデル資料'], promptKinds: ['3Dモデル生成', 'イラスト生成'], focus: '基本設定・人格・能力を守ってください。' },
  { key: 'stamp', label: 'LINEスタンプ', sections: ['appearance', 'colors', 'drawRules', 'speech', 'images', 'prompts'], imageCategories: ['表情差分', 'デフォルメ版', 'LINEスタンプ'], promptKinds: ['LINEスタンプ生成', '表情変更'], focus: '外見・表情・口癖・デフォルメの特徴を守ってください。' },
  { key: 'goods', label: 'グッズ制作', sections: ['basic', 'appearance', 'colors', 'drawRules', 'images'], imageCategories: ['グッズ用画像', 'メインビジュアル', 'デフォルメ版'], promptKinds: ['グッズ制作'], focus: '公式デザインと配色を必ず守ってください。' },
  { key: 'intro', label: 'キャラクター紹介', sections: ['basic', 'likes', 'personality', 'works'], imageCategories: ['メインビジュアル'], promptKinds: [], focus: 'プロフィールと紹介文をもとに、キャラクターの魅力が伝わるように紹介してください。' },
];

// ---------------- 渡すAI（1.3.0）：Claude／Nano Banana 3／ChatGPT Image 2.6 ----------------
export type TargetAI = '' | 'claude' | 'nb3' | 'chatgpt';
export const TARGET_AIS: { key: Exclude<TargetAI, ''>; label: string; sub: string; sections: SectionKey[]; preface: string }[] = [
  {
    key: 'claude', label: 'Claude', sub: '設定・口調・関係（文章づくり）',
    sections: ['basic', 'personality', 'speech', 'relations', 'life', 'works'],
    preface: 'あなたは、このキャラクターが登場するマンガのストーリーとセリフを一緒に考える担当です。人格と口調のルール（一人称・語尾・口癖・言わない言葉）と人間関係を守り、キャラクターらしい言動で書いてください。',
  },
  {
    key: 'nb3', label: 'Nano Banana 3', sub: '外見・作画ルール＋参照画像',
    sections: ['basic', 'appearance', 'colors', 'drawRules', 'images'],
    preface: 'Gemini（Nano Banana 3）で絵を描くための資料です。一緒に添付するキャラクター参照画像（「参考画像」の一覧。合わせて14枚まで）と外見の設定を覚え、どの絵でも同じ顔・髪型・服・配色の同じ人物として描いてください。作画ルールの「必ず守る」「描かない」を守ってください。',
  },
  {
    key: 'chatgpt', label: 'ChatGPT Image 2.6', sub: '外見・作画ルール＋参照画像',
    sections: ['basic', 'appearance', 'colors', 'drawRules', 'images'],
    preface: 'ChatGPT（Image 2.6）で絵を描くための資料です。一緒に添付するキャラクター参照画像（「参考画像」の一覧）と外見の設定を覚え、どの絵でも同じ顔・髪型・服・配色の同じ人物として描いてください。名前から見た目・年齢・性別を想像せず、作画ルールの「必ず守る」「描かない」を守ってください。',
  },
];
/** 用途と渡すAIから、最初にチェックしておく項目 */
export function sectionsFor(purposeKey: string, ai: TargetAI): SectionKey[] {
  const t = TARGET_AIS.find((x) => x.key === ai);
  return t ? t.sections : (PURPOSES.find((p) => p.key === purposeKey) ?? PURPOSES[0]).sections;
}

export interface ExportOptions {
  /** 渡すAI（''＝指定しない。今までと同じ資料） */
  ai?: TargetAI;
  characterIds: string[];
  purpose: string;
  sections: SectionKey[];
  workId: string | null;
  worldId: string | null;
  /** キャラごとの派生デザイン */
  variants: Record<string, string>;
  includeDraft: boolean;
  preamble: boolean;
  imageIds: Record<string, string[]>;
  promptIds: Record<string, string[]>;
}

// ---------------- 組み立て結果（JSONの形） ----------------
export interface DocItem { label: string; value: string; draft?: boolean; from?: string }
export interface DocSection { title: string; items: DocItem[] }
export interface DocCharacter {
  name: string;
  variant?: string;
  world?: string;
  tags: string[];
  sections: DocSection[];
  life?: { when: string; kind: string; title: string; body: string }[];
  relations?: { to: string; direction: 'to' | 'from'; kind: string; feelings: string; surface?: string; honne?: string; current?: string; past?: string; trigger?: string; changes?: string[] }[];
  works?: { title: string; role: string; format?: string }[];
  images?: { name: string; category: string; official: boolean; file: string }[];
  prompts?: { title: string; kind: string; body: string; service?: string; model?: string; rating?: number }[];
}
export interface ExportDoc {
  app: 'CHARACTER BASE';
  purpose: string;
  generatedAt: string;
  preamble?: string;
  /** 渡すAI（指定したときだけ） */
  ai?: string;
  work?: { title: string; format?: string; genre?: string; synopsis?: string; world?: string; theme?: string };
  world?: string;
  characters: DocCharacter[];
}

/** 用途ごとに、最初に選んでおく画像 */
export async function defaultImages(characterId: string, variantId: string | undefined, purposeKey: string): Promise<string[]> {
  const p = PURPOSES.find((x) => x.key === purposeKey)!;
  const [chars, assets, links, variants] = await Promise.all([listCharacters(), listAssets(), listLinks(), listAllVariants()]);
  const c = chars.find((x) => x.id === characterId);
  const v = variants.find((x) => x.id === variantId);
  const live = new Map(assets.filter((a) => a.width > 0).map((a) => [a.id, a]));
  const targets = new Set([characterId, ...(variantId ? [variantId] : [])]);
  const mine = links.filter((l) => targets.has(l.targetId) && live.has(l.assetId));
  const pick = new Set<string>();
  const main = v?.mainAssetId ?? c?.mainAssetId;
  if (main && live.has(main)) pick.add(main);
  for (const l of mine) {
    if (l.official) pick.add(l.assetId);
    if (p.imageCategories.includes(live.get(l.assetId)!.category)) pick.add(l.assetId);
    if (variantId && l.targetId === variantId) pick.add(l.assetId);
  }
  return [...pick];
}

export async function imagesFor(characterId: string, variantId?: string): Promise<{ asset: Asset; official: boolean; variant: boolean }[]> {
  const [assets, links] = await Promise.all([listAssets(), listLinks()]);
  const live = new Map(assets.filter((a) => a.width > 0).map((a) => [a.id, a]));
  const out = new Map<string, { asset: Asset; official: boolean; variant: boolean }>();
  for (const l of links) {
    if (!live.has(l.assetId)) continue;
    if (l.targetId === characterId || (variantId && l.targetId === variantId)) {
      const cur = out.get(l.assetId);
      out.set(l.assetId, { asset: live.get(l.assetId)!, official: (cur?.official ?? false) || l.official, variant: (cur?.variant ?? false) || l.targetId === variantId });
    }
  }
  return [...out.values()].sort((a, b) => Number(b.variant) - Number(a.variant) || Number(b.official) - Number(a.official));
}

export async function promptsFor(characterId: string, variantId?: string): Promise<Prompt[]> {
  return (await listPrompts()).filter((p) => p.characterIds?.includes(characterId) || (variantId && p.variantIds?.includes(variantId)))
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
}
export async function defaultPrompts(characterId: string, variantId: string | undefined, purposeKey: string): Promise<string[]> {
  const p = PURPOSES.find((x) => x.key === purposeKey)!;
  const list = await promptsFor(characterId, variantId);
  return list.filter((x) => p.promptKinds.includes(x.kind) && (x.rating ?? 0) !== 1 && (!variantId || !x.variantIds?.length || x.variantIds.includes(variantId))).map((x) => x.id);
}

const safe = (s: string) => s.replace(/[\\/:*?"<>|\n\r\t]/g, '_').slice(0, 50) || 'file';
const imgFile = (a: Asset) => `参考画像/${safe(a.category)}_${safe(a.name)}_${a.id.slice(0, 4)}.${extFromMime(a.mimeType, a.name)}`;

export async function buildDoc(o: ExportOptions): Promise<ExportDoc> {
  const [chars, settings, custom, tags, variants, worlds, works, wc, rels, events, assets, links, prompts, relHist] = await Promise.all([
    listCharacters(), getAllSettings(), getCustomFields(), listTags(), listAllVariants(), listWorlds(), listWorks(), listWorkCharacters(),
    listRelationships(), listAllLifeEvents(), listAssets(), listLinks(), listPrompts(), listAllRelHistory(),
  ]);
  const purpose = PURPOSES.find((p) => p.key === o.purpose) ?? PURPOSES[0];
  const charMap = new Map(chars.map((c) => [c.id, c]));
  const tagName = new Map(tags.map((t) => [t.id, t.name]));
  const world = o.worldId ? worlds.find((w) => w.id === o.worldId) : undefined;
  const work = o.workId ? works.find((w) => w.id === o.workId) : undefined;
  const label = (k: string) => FIELD_MAP[k]?.label ?? custom.find((c) => c.key === k)?.label ?? k;
  const effRels = effectiveRelations(rels, o.worldId);
  const assetMap = new Map(assets.map((a) => [a.id, a]));
  const selected = o.characterIds.map((id) => charMap.get(id)).filter(Boolean) as Character[];

  const doc: ExportDoc = {
    app: 'CHARACTER BASE',
    purpose: purpose.label,
    generatedAt: new Date().toLocaleString('ja-JP'),
    characters: [],
  };
  if (world) doc.world = world.name + (world.memo ? `（${world.memo}）` : '');
  if (work) doc.work = { title: work.title, format: work.fields.format, genre: work.fields.genre, synopsis: work.fields.synopsis, world: work.fields.world, theme: work.fields.theme };
  const target = TARGET_AIS.find((x) => x.key === o.ai);
  if (target) doc.ai = target.label;
  if (o.preamble) {
    const names = selected.map((c) => `「${c.name}」`).join('');
    doc.preamble = `以下は、オリジナルキャラクター${names}の設定資料です（用途：${purpose.label}）。${target ? target.preface : purpose.focus}` +
      (o.includeDraft ? '「（仮）」の付いた項目は検討中の設定です。' : '') +
      'ここに書かれていない設定は、勝手に付け加えないでください。';
  }

  for (const c of selected) {
    const variantId = o.variants[c.id] || null;
    const variant = variantId ? variants.find((v) => v.id === variantId) : undefined;
    const rows = settings.filter((s) => s.characterId === c.id);
    const base = new Map(rows.filter((s) => !s.variantId && !s.worldId).map((s) => [s.fieldKey, s]));
    const wOver = new Map(rows.filter((s) => o.worldId && s.worldId === o.worldId).map((s) => [s.fieldKey, s]));
    const vOver = new Map(rows.filter((s) => variantId && s.variantId === variantId).map((s) => [s.fieldKey, s]));
    const resolve = (k: string): DocItem | null => {
      const v = vOver.get(k), w = wOver.get(k), b = base.get(k);
      const pick = (s: CharacterSetting | undefined, from?: string) => {
        if (!s || !s.value.trim()) return null;
        const value = k === 'imageColors' ? colorsToText(s.value) : s.value;
        return { label: label(k), value, from, draft: !from && s.status === 'draft' } as DocItem;
      };
      if (v?.value.trim()) return pick(v, variant?.name);
      if (w?.value.trim()) return pick(w, world?.name);
      if (!b || !b.value.trim()) return null;
      if (b.status === 'draft' && !o.includeDraft) return null;
      if (b.status === 'old' || b.status === 'unset') return null;
      return pick(b);
    };

    const dc: DocCharacter = { name: c.name, tags: c.tagIds.map((t) => tagName.get(t)).filter(Boolean) as string[], sections: [] };
    if (variant) dc.variant = variant.name;
    if (world) dc.world = world.name;
    for (const sec of SECTIONS) {
      if (!o.sections.includes(sec.key) || !sec.fields) continue;
      const keys = [...sec.fields, ...custom.filter((f: CustomFieldDef) => sec.customTab && f.tab === sec.customTab).map((f) => f.key)];
      const items = keys.map(resolve).filter(Boolean) as DocItem[];
      if (items.length) dc.sections.push({ title: sec.label, items });
    }
    if (o.sections.includes('life')) {
      const ev = events.filter((e) => e.characterId === c.id).sort((a, b) => a.sortKey - b.sortKey);
      if (ev.length) dc.life = ev.map((e) => ({ when: e.when, kind: e.kind ?? '', title: e.title, body: e.body }));
    }
    if (o.sections.includes('relations')) {
      const list = effRels.filter((r) => (r.fromId === c.id || r.toId === c.id) && charMap.has(r.fromId) && charMap.has(r.toId));
      const histMap = new Map<string, string[]>();
      for (const h of relHist) { if (!histMap.has(h.relationshipId)) histMap.set(h.relationshipId, []); histMap.get(h.relationshipId)!.push((h.when ? h.when + '：' : '') + h.note); }
      if (list.length) {
        dc.relations = list.map((r) => {
          const out = r.fromId === c.id;
          return {
            to: charMap.get(out ? r.toId : r.fromId)!.name,
            direction: out ? 'to' : 'from',
            kind: r.kind,
            feelings: REL_FEELINGS.filter((f) => Number(r.fields[f.key] || 0) > 0).map((f) => `${f.label}${r.fields[f.key]}/5`).join('、'),
            surface: r.fields.surface, honne: r.fields.honne, current: r.fields.current, past: r.fields.past, trigger: r.fields.trigger,
            changes: histMap.get(r.id),
          };
        });
      }
    }
    if (o.sections.includes('works')) {
      const ws = wc.filter((x) => x.characterId === c.id).map((x) => ({ x, w: works.find((w) => w.id === x.workId) })).filter((y) => y.w);
      if (ws.length) dc.works = ws.map(({ x, w }) => ({ title: w!.title, role: x.role, format: w!.fields.format }));
    }
    if (o.sections.includes('images')) {
      const ids = o.imageIds[c.id] ?? [];
      const officialSet = new Set(links.filter((l) => l.official && (l.targetId === c.id)).map((l) => l.assetId));
      const imgs = ids.map((id) => assetMap.get(id)).filter(Boolean) as Asset[];
      if (imgs.length) dc.images = imgs.map((a) => ({ name: a.name, category: a.category, official: officialSet.has(a.id), file: imgFile(a) }));
    }
    if (o.sections.includes('prompts')) {
      const ids = o.promptIds[c.id] ?? [];
      const ps = ids.map((id) => prompts.find((p) => p.id === id)).filter(Boolean) as Prompt[];
      if (ps.length) dc.prompts = ps.map((p) => ({ title: p.title, kind: p.kind, body: p.body, service: p.fields.service, model: p.fields.model, rating: p.rating }));
    }
    doc.characters.push(dc);
  }
  return doc;
}

// ---------------- 出力形式 ----------------
const mark = (i: DocItem) => (i.draft ? '（仮）' : '') + (i.from ? `［${i.from}］` : '');

function charMarkdown(c: DocCharacter, level = 2): string {
  const h = '#'.repeat(level);
  const out: string[] = [];
  out.push(`${h} ${c.name}${c.variant ? `（${c.variant}）` : ''}`);
  const meta = [c.world && `世界線：${c.world}`, c.tags.length && `タグ：${c.tags.join('、')}`].filter(Boolean);
  if (meta.length) out.push(meta.join('　'));
  for (const s of c.sections) {
    out.push('', `${h}# ${s.title}`);
    for (const i of s.items) {
      if (i.value.includes('\n')) out.push(`- **${i.label}**${mark(i)}：`, ...i.value.split('\n').map((l) => `  - ${l}`));
      else out.push(`- **${i.label}**${mark(i)}：${i.value}`);
    }
  }
  if (c.life?.length) {
    out.push('', `${h}# 人生の出来事（時系列）`);
    for (const e of c.life) out.push(`- **${e.when || '時期不明'}**${e.kind ? `［${e.kind}］` : ''} ${e.title}${e.body ? `：${e.body.replace(/\n/g, ' ')}` : ''}`);
  }
  if (c.relations?.length) {
    out.push('', `${h}# 人間関係`);
    for (const r of c.relations) {
      const head = r.direction === 'to' ? `${c.name} → ${r.to}` : `${r.to} → ${c.name}`;
      const parts = [r.kind && `関係：${r.kind}`, r.feelings && `気持ち：${r.feelings}`, r.surface && `表向き：${r.surface}`, r.honne && `本音：${r.honne}`, r.current && `現在：${r.current}`, r.past && `過去：${r.past}`, r.trigger && `きっかけ：${r.trigger}`, r.changes?.length && `変化：${r.changes.join('→')}`].filter(Boolean);
      out.push(`- **${head}**　${parts.join('／').replace(/\n/g, ' ')}`);
    }
  }
  if (c.works?.length) {
    out.push('', `${h}# 出演作品`);
    for (const w of c.works) out.push(`- ${w.title}${w.format ? `（${w.format}）` : ''}${w.role ? `：${w.role}` : ''}`);
  }
  if (c.images?.length) {
    out.push('', `${h}# 参考画像`);
    for (const i of c.images) out.push(`- ${i.file}${i.official ? '（公式デザイン）' : ''}`);
  }
  if (c.prompts?.length) {
    out.push('', `${h}# プロンプト`);
    for (const p of c.prompts) {
      out.push('', `**${p.title}**（${p.kind}${p.service ? `・${p.service}` : ''}${p.model ? `・${p.model}` : ''}${p.rating ? `・★${p.rating}` : ''}）`, '```', p.body, '```');
    }
  }
  return out.join('\n');
}

function headerMarkdown(d: ExportDoc): string {
  const out = [`# キャラクター制作資料（${d.purpose}${d.ai ? `・${d.ai}向け` : ''}）`, ''];
  if (d.preamble) out.push(`> ${d.preamble}`, '');
  if (d.work) {
    out.push('## 作品情報', `- **作品**：${d.work.title}${d.work.format ? `（${d.work.format}）` : ''}`);
    if (d.work.genre) out.push(`- **ジャンル**：${d.work.genre}`);
    if (d.work.synopsis) out.push(`- **あらすじ**：${d.work.synopsis.replace(/\n/g, ' ')}`);
    if (d.work.world) out.push(`- **世界観**：${d.work.world.replace(/\n/g, ' ')}`);
    if (d.work.theme) out.push(`- **テーマ**：${d.work.theme.replace(/\n/g, ' ')}`);
    out.push('');
  }
  if (d.world) out.push(`**世界線**：${d.world}`, '');
  return out.join('\n');
}

export function toMarkdown(d: ExportDoc): string {
  return [headerMarkdown(d), ...d.characters.map((c) => charMarkdown(c))].join('\n').trim() + `\n\n---\n作成：CHARACTER BASE（${d.generatedAt}）\n`;
}

export function toPlain(d: ExportDoc): string {
  const md = toMarkdown(d);
  return md
    .replace(/^```$/gm, '')
    .replace(/^#{1,6} (.*)$/gm, (_m, t) => `■ ${t}`)
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/^> /gm, '')
    .replace(/^(\s*)- /gm, '$1・')
    .replace(/^---$/gm, '────────')
    .replace(/\n{3,}/g, '\n\n');
}

export function toJson(d: ExportDoc): string {
  return JSON.stringify(d, null, 2);
}

/** AIに渡す・PCに移す用のZIP */
export async function toZip(d: ExportDoc, o: ExportOptions): Promise<Blob> {
  const zip = new JSZip();
  const assets = new Map((await listAssets()).map((a) => [a.id, a]));
  const index: string[] = [
    `# キャラクター制作資料（${d.purpose}${d.ai ? `・${d.ai}向け` : ""}）`, '',
    d.preamble ? `> ${d.preamble}\n` : '',
    '## このZIPの中身',
    '- `全体_設定資料.md` … すべてのキャラの設定をまとめた資料（まずはこれを読んでください）',
    '- `全体_設定資料.json` … 同じ内容のJSON（プログラムやAIで扱う用）',
    ...d.characters.map((c) => `- \`${safe(c.name)}/\` … ${c.name}${c.variant ? `（${c.variant}）` : ''}の設定資料・参考画像${c.prompts?.length ? '・プロンプト' : ''}`),
    '', `作成：CHARACTER BASE（${d.generatedAt}）`,
  ];
  zip.file('00_はじめにお読みください.md', index.filter((x) => x !== '').join('\n') + '\n');
  zip.file('全体_設定資料.md', toMarkdown(d));
  zip.file('全体_設定資料.json', toJson(d));
  for (let i = 0; i < d.characters.length; i++) {
    const c = d.characters[i];
    const id = o.characterIds[i];
    const dir = zip.folder(safe(c.name))!;
    dir.file('設定資料.md', [headerMarkdown({ ...d, characters: [c] }), charMarkdown(c)].join('\n'));
    dir.file('設定資料.json', JSON.stringify({ ...d, characters: [c] }, null, 2));
    if (c.prompts?.length) dir.file('プロンプト.txt', c.prompts.map((p) => `【${p.title}】（${p.kind}）\n${p.body}`).join('\n\n----------\n\n') + '\n');
    for (const imgId of o.imageIds[id] ?? []) {
      const a = assets.get(imgId);
      const blob = a && (await getAssetBlob(a.id));
      if (a && blob) dir.file(imgFile(a), blob, { compression: 'STORE' });
    }
  }
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}
