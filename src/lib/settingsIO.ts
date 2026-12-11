// キャラ設定のテキスト／CSV 書き出し・取り込み（画像は含めない）
import { getDB, notifyChange, uid } from '../db/db';
import type { Character, CharacterSetting, CustomFieldDef, Tag } from '../db/types';
import { FIELD_TABS, FIELD_MAP } from '../fields';
import { getCustomFields, listCharacters, listTags, getAllSettings } from '../db/repo';
import { parseColors } from '../components/fields';

export const TEXT_HEADER = '# CHARACTER BASE キャラ設定';
const CHAR_SEP = '=== キャラクター ===';
const META = { id: 'ID', name: '名前', tags: 'タグ', fav: 'お気に入り' };

// ---------------- 項目ラベル ⇔ キー ----------------
interface LabelInfo { key: string; tab: string; multiline: boolean; colors?: boolean }

function labelIndex(custom: CustomFieldDef[]): Map<string, LabelInfo> {
  const m = new Map<string, LabelInfo>();
  for (const tab of FIELD_TABS)
    for (const s of tab.sections)
      for (const f of s.fields) m.set(normLabel(f.label), { key: f.key, tab: tab.key, multiline: f.type === 'textarea', colors: f.type === 'colors' });
  for (const c of custom) if (!m.has(normLabel(c.label))) m.set(normLabel(c.label), { key: c.key, tab: c.tab, multiline: c.multiline });
  return m;
}
function normLabel(s: string) {
  return s.normalize('NFKC').replace(/[\s【】\[\]「」*#]/g, '').toLowerCase();
}
const TAB_BY_LABEL = new Map(FIELD_TABS.map((t) => [normLabel(t.label), t.key]));
TAB_BY_LABEL.set(normLabel('独自項目'), '');

// ---------------- 色の書式 ----------------
export function colorsToText(v: string): string {
  return parseColors(v).map((c) => (c.name ? `${c.hex} ${c.name}` : c.hex)).join(', ');
}
export function textToColors(t: string): string {
  const items = t
    .split(/[,、;；\n]/)
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => {
      const m = x.match(/#?([0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b\s*(.*)$/);
      if (!m) return null;
      let hex = m[1];
      if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
      return { hex: '#' + hex.toUpperCase(), name: m[2].replace(/^[（(]|[)）]$/g, '').trim() };
    })
    .filter(Boolean);
  return items.length ? JSON.stringify(items) : '';
}

// ---------------- 書き出し ----------------
interface ExportChar { character: Character; values: Map<string, string>; tagNames: string[] }

async function collect(ids?: string[]): Promise<{ list: ExportChar[]; custom: CustomFieldDef[] }> {
  const [chars, settings, tags, custom] = await Promise.all([listCharacters(), getAllSettings(), listTags(), getCustomFields()]);
  const tagName = new Map(tags.map((t) => [t.id, t.name]));
  const target = ids ? chars.filter((c) => ids.includes(c.id)) : chars;
  target.sort((a, b) => a.name.localeCompare(b.name, 'ja'));
  const byChar = new Map<string, Map<string, string>>();
  for (const s of settings) {
    if (s.variantId || s.worldId) continue;
    if (!byChar.has(s.characterId)) byChar.set(s.characterId, new Map());
    byChar.get(s.characterId)!.set(s.fieldKey, s.value);
  }
  return {
    custom,
    list: target.map((c) => ({ character: c, values: byChar.get(c.id) ?? new Map(), tagNames: c.tagIds.map((t) => tagName.get(t)).filter(Boolean) as string[] })),
  };
}

function tabFields(tabKey: string, custom: CustomFieldDef[]) {
  const tab = FIELD_TABS.find((t) => t.key === tabKey)!;
  const builtin = tab.sections.flatMap((s) => s.fields).map((f) => ({ key: f.key, label: f.label, colors: f.type === 'colors' }));
  const own = custom.filter((c) => c.tab === tabKey).map((c) => ({ key: c.key, label: c.label, colors: false }));
  return [...builtin, ...own];
}

function textValue(label: string, v: string): string {
  if (!v.includes('\n')) return `${label}: ${v}`;
  return `${label}: |\n` + v.split('\n').map((l) => '  ' + l).join('\n');
}

/** テキスト形式（includeEmpty で空欄の項目も出す＝テンプレート） */
export async function exportText(ids?: string[], includeEmpty = false): Promise<string> {
  const { list, custom } = await collect(ids);
  const out: string[] = [TEXT_HEADER, ''];
  for (const x of list) out.push(charText(x, custom, includeEmpty), '');
  return out.join('\n').trimEnd() + '\n';
}

function charText(x: ExportChar, custom: CustomFieldDef[], includeEmpty: boolean, withId = true): string {
  const lines: string[] = [CHAR_SEP];
  if (withId && x.character.id) lines.push(`${META.id}: ${x.character.id}`);
  lines.push(`${META.name}: ${x.character.name}`);
  if (x.tagNames.length || includeEmpty) lines.push(`${META.tags}: ${x.tagNames.join(', ')}`);
  if (x.character.favorite) lines.push(`${META.fav}: はい`);
  for (const tab of FIELD_TABS) {
    const fields = tabFields(tab.key, custom);
    const rows = fields
      .map((f) => {
        const raw = x.values.get(f.key) ?? '';
        const v = f.colors ? colorsToText(raw) : raw;
        return v.trim() || includeEmpty ? textValue(f.label, v) : null;
      })
      .filter(Boolean) as string[];
    if (rows.length) lines.push('', `--- ${tab.label} ---`, ...rows);
  }
  return lines.join('\n');
}

/** 空のテンプレート（AIに書いてもらう用） */
export async function templateText(): Promise<string> {
  const custom = await getCustomFields();
  const dummy: ExportChar = { character: { id: '', name: '', favorite: false, tagIds: [], createdAt: 0, updatedAt: 0 }, values: new Map(), tagNames: [] };
  return TEXT_HEADER + '\n\n' + charText(dummy, custom, true, false) + '\n';
}

export async function aiPromptText(): Promise<string> {
  return [
    '次のフォーマットで、オリジナルキャラクターの設定を書いてください。',
    'ルール：',
    '・「項目名: 内容」の形で1項目1行。項目名は変えないでください。',
    '・内容が複数行になる項目は「項目名: |」と書き、次の行から先頭に半角スペース2つを付けて書いてください。',
    '・決まっていない項目は空欄のままで構いません（空欄は取り込み時に無視されます）。',
    '・イメージカラーは「#RRGGBB 用途」をカンマ区切りで（例：#8FD3C1 髪, #F2B84B 目）。',
    '・複数のキャラを書くときは「=== キャラクター ===」から繰り返してください。',
    '・出力はフォーマット部分だけにしてください。',
    '',
    '```',
    (await templateText()).trimEnd(),
    '```',
  ].join('\n');
}

// ---------- CSV ----------
function csvCell(v: string) {
  return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
}
export async function exportCsv(ids?: string[]): Promise<string> {
  const { list, custom } = await collect(ids);
  const cols: { label: string; get: (x: ExportChar) => string }[] = [
    { label: META.id, get: (x) => x.character.id },
    { label: META.name, get: (x) => x.character.name },
    { label: META.tags, get: (x) => x.tagNames.join(', ') },
    { label: META.fav, get: (x) => (x.character.favorite ? 'はい' : '') },
  ];
  for (const tab of FIELD_TABS)
    for (const f of tabFields(tab.key, custom))
      cols.push({ label: f.label, get: (x) => (f.colors ? colorsToText(x.values.get(f.key) ?? '') : x.values.get(f.key) ?? '') });
  const rows = [cols.map((c) => csvCell(c.label)).join(','), ...list.map((x) => cols.map((c) => csvCell(c.get(x))).join(','))];
  return '﻿' + rows.join('\r\n') + '\r\n'; // BOM付き（Excelで文字化けしない）
}

export function parseCsv(text: string): string[][] {
  const s = text.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) {
      if (ch === '"') {
        if (s[i + 1] === '"') { cell += '"'; i++; } else q = false;
      } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',' || ch === '\t') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

// ---------------- 取り込み（解析） ----------------
export interface ParsedChar {
  id?: string;
  name: string;
  tags: string[];
  favorite?: boolean;
  values: Map<string, string>; // key → value（空欄は含めない）
  newFields: { label: string; tab: string; value: string; multiline: boolean }[];
}

function parseBool(v: string): boolean | undefined {
  const t = v.trim().toLowerCase();
  if (!t) return undefined;
  return ['はい', 'yes', 'true', '1', '★', 'o', '○', 'あり'].includes(t);
}

const LABEL_LINE = /^([^\s:：|][^:：]{0,29}?)\s*[:：]\s?(.*)$/;

export async function parseText(text: string): Promise<ParsedChar[]> {
  const custom = await getCustomFields();
  const idx = labelIndex(custom);
  let src = text.replace(/\r\n?/g, '\n');
  // AIの返事など、``` で囲まれた部分があればその中だけを読む
  const fenced = [...src.matchAll(/```[^\n]*\n([\s\S]*?)(?:```|$)/g)].map((m) => m[1]);
  if (fenced.length && fenced.some((f) => /[:：]/.test(f))) src = fenced.join('\n');
  const lines = src.split('\n');
  const chars: ParsedChar[] = [];
  let cur: ParsedChar | null = null;
  let tab = 'profile';
  let field: { kind: 'known'; info: LabelInfo } | { kind: 'new'; i: number } | { kind: 'meta'; name: string } | null = null;
  let buf: string[] = [];
  let block = false;

  const commit = () => {
    if (!cur || !field) return;
    const v = (block ? dedent(buf) : buf.join('\n')).replace(/\s+$/, '');
    if (field.kind === 'known') {
      const val = field.info.colors ? textToColors(v) : v;
      if (val.trim()) cur.values.set(field.info.key, val);
    } else if (field.kind === 'new') {
      cur.newFields[field.i].value = v;
      if (v.includes('\n')) cur.newFields[field.i].multiline = true;
    } else if (field.name === 'name') cur.name = v.trim();
    else if (field.name === 'id') cur.id = v.trim() || undefined;
    else if (field.name === 'tags') cur.tags = v.split(/[,、，#\s]+/).map((t) => t.trim()).filter(Boolean);
    else if (field.name === 'fav') cur.favorite = parseBool(v);
    field = null;
    buf = [];
    block = false;
  };
  const startChar = () => {
    commit();
    if (cur && (cur.name || cur.values.size)) chars.push(cur);
    cur = { name: '', tags: [], values: new Map(), newFields: [] };
    tab = 'profile';
  };

  for (const raw of lines) {
    const line = raw.replace(/　/g, '  ');
    const t = line.trim();
    if (/^=+\s*キャラ/.test(t)) { startChar(); continue; }
    if (/^#\s*CHARACTER BASE/i.test(t)) continue;
    const sec = t.match(/^-{2,}\s*(.+?)\s*-{2,}$/) || t.match(/^#{2,}\s*(.+)$/);
    if (sec && TAB_BY_LABEL.has(normLabel(sec[1]))) {
      commit();
      tab = TAB_BY_LABEL.get(normLabel(sec[1])) || tab;
      continue;
    }
    const indented = /^\s/.test(line);
    // 「|」の複数行は、字下げのない行が来たら終わり
    if (field && block && !indented && t) commit();
    const m = !indented ? line.match(LABEL_LINE) : null;
    if (m) {
      const label = normLabel(m[1]);
      const metaKey = (Object.entries(META) as [string, string][]).find(([, l]) => normLabel(l) === label)?.[0];
      const info = idx.get(label);
      const isNewCandidate = !info && !metaKey && cur && !(field && block) && m[1].trim().length <= 20 && !/^https?$/i.test(m[1].trim());
      if (metaKey || info || isNewCandidate) {
        if (!cur) startChar();
        commit();
        const rest = m[2];
        block = rest.trim() === '|';
        buf = block ? [] : [rest];
        if (metaKey) field = { kind: 'meta', name: metaKey };
        else if (info) field = { kind: 'known', info };
        else {
          cur!.newFields.push({ label: m[1].trim(), tab: tab || 'profile', value: '', multiline: false });
          field = { kind: 'new', i: cur!.newFields.length - 1 };
        }
        continue;
      }
    }
    if (field) buf.push(line);
    else if (t && !m && cur && !indented) {
      /* 項目外の文章は無視 */
    }
  }
  commit();
  if (cur && ((cur as ParsedChar).name || (cur as ParsedChar).values.size)) chars.push(cur);
  // 空欄だけの新項目は捨てる
  for (const c of chars) c.newFields = c.newFields.filter((f) => f.value.trim());
  return chars;
}

function dedent(lines: string[]): string {
  const ls = [...lines];
  while (ls.length && !ls[ls.length - 1].trim()) ls.pop();
  const ind = Math.min(...ls.filter((l) => l.trim()).map((l) => l.match(/^\s*/)![0].length), 99);
  return ls.map((l) => l.slice(Math.min(ind, l.match(/^\s*/)![0].length))).join('\n');
}

export async function parseCsvChars(text: string): Promise<ParsedChar[]> {
  const custom = await getCustomFields();
  const idx = labelIndex(custom);
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error('CSVに見出し行とデータ行がありません');
  const head = rows[0].map((h) => h.trim());
  const nameCol = head.findIndex((h) => normLabel(h) === normLabel(META.name));
  if (nameCol < 0) throw new Error('CSVの見出しに「名前」の列がありません');
  return rows.slice(1).map((r) => {
    const c: ParsedChar = { name: (r[nameCol] ?? '').trim(), tags: [], values: new Map(), newFields: [] };
    head.forEach((h, i) => {
      const v = (r[i] ?? '').replace(/\r/g, '');
      const lab = normLabel(h);
      if (!h || i === nameCol) return;
      if (lab === normLabel(META.id)) c.id = v.trim() || undefined;
      else if (lab === normLabel(META.tags)) c.tags = v.split(/[,、，#\s]+/).map((t) => t.trim()).filter(Boolean);
      else if (lab === normLabel(META.fav)) c.favorite = parseBool(v);
      else {
        const info = idx.get(lab);
        if (info) {
          const val = info.colors ? textToColors(v) : v;
          if (val.trim()) c.values.set(info.key, val);
        } else if (v.trim()) c.newFields.push({ label: h, tab: 'profile', value: v, multiline: v.includes('\n') });
      }
    });
    return c;
  }).filter((c) => c.name || c.values.size);
}

export async function parseAny(text: string, filename = ''): Promise<ParsedChar[]> {
  const isCsv = /\.csv$/i.test(filename) || (!text.includes(CHAR_SEP) && !/^.{1,30}[:：]/m.test(text.split('\n')[0]) && /,/.test(text.split('\n')[0]) && /名前/.test(text.split('\n')[0]));
  const list = isCsv ? await parseCsvChars(text) : await parseText(text);
  if (!list.length) throw new Error('取り込めるキャラ設定が見つかりませんでした。「名前: 〇〇」の行があるか確認してください。');
  return list;
}

// ---------------- 取り込み（計画と実行） ----------------
export type ImportAction = 'update' | 'new' | 'skip';

export interface PlanChange { key: string; label: string; before: string; after: string; locked?: boolean }
export interface PlanItem {
  parsed: ParsedChar;
  matchId?: string;
  matchName?: string;
  matchBy?: 'id' | 'name';
  action: ImportAction;
  changes: PlanChange[]; // update 時の変更
  unchanged: number;
  newTagNames: string[];
}

export async function buildImportPlan(parsed: ParsedChar[]): Promise<PlanItem[]> {
  const [chars, settings, tags, custom] = await Promise.all([listCharacters(), getAllSettings(), listTags(), getCustomFields()]);
  const label = (k: string) => FIELD_MAP[k]?.label ?? custom.find((c) => c.key === k)?.label ?? k;
  const tagByName = new Set(tags.map((t) => t.name));
  return parsed.map((p) => {
    let match = p.id ? chars.find((c) => c.id === p.id) : undefined;
    let matchBy: PlanItem['matchBy'] = match ? 'id' : undefined;
    if (!match && p.name) {
      const same = chars.filter((c) => c.name === p.name);
      if (same.length === 1) { match = same[0]; matchBy = 'name'; }
    }
    const curRows = settings.filter((s) => match && s.characterId === match.id && !s.variantId && !s.worldId);
    const cur = new Map(curRows.map((s) => [s.fieldKey, s.value]));
    const lockedKeys = new Set(curRows.filter((s) => s.locked && s.value.trim()).map((s) => s.fieldKey));
    const changes: PlanChange[] = [];
    let unchanged = 0;
    p.values.forEach((v, k) => {
      const before = cur.get(k) ?? '';
      if (before === v) unchanged++;
      else changes.push({ key: k, label: label(k), before, after: v, locked: lockedKeys.has(k) });
    });
    if (match && p.name && p.name !== match.name) changes.unshift({ key: '__name', label: '名前', before: match.name, after: p.name });
    for (const f of p.newFields) changes.push({ key: '__new:' + f.label, label: f.label + '（新しい独自項目）', before: '', after: f.value });
    return {
      parsed: p, matchId: match?.id, matchName: match?.name, matchBy,
      action: match ? 'update' : 'new',
      changes, unchanged,
      newTagNames: p.tags.filter((t) => !tagByName.has(t)),
    };
  });
}

/** すべてを1回の書き込みで反映（失敗時は何も変わらない） */
export async function applyImport(plan: PlanItem[], allowNewFields = true, allowLocked = false): Promise<{ created: number; updated: number; fields: number }> {
  const db = await getDB();
  const tx = db.transaction(['characters', 'character_settings', 'tags', 'app_settings', 'character_history'], 'readwrite');
  const hs = tx.objectStore('character_history');
  const t = Date.now();
  let created = 0, updated = 0, fields = 0;
  try {
    // タグ
    const tagStore = tx.objectStore('tags');
    const tags = (await tagStore.getAll()) as Tag[];
    const tagId = async (name: string) => {
      let tg = tags.find((x) => x.name === name);
      if (!tg) { tg = { id: uid(), name, createdAt: t }; tags.push(tg); await tagStore.put(tg); }
      return tg.id;
    };
    // 新しい独自項目
    const as = tx.objectStore('app_settings');
    const customRec = (await as.get('customFields')) as { key: string; value: CustomFieldDef[] } | undefined;
    const customList = [...(customRec?.value ?? [])];
    const customKey = (label: string, tab: string, multiline: boolean) => {
      let d = customList.find((c) => normLabel(c.label) === normLabel(label));
      if (!d) { d = { key: 'custom:' + uid().slice(0, 8), label, tab, multiline }; customList.push(d); }
      return d.key;
    };

    const cs = tx.objectStore('characters');
    const ss = tx.objectStore('character_settings');
    for (const item of plan) {
      if (item.action === 'skip') continue;
      const p = item.parsed;
      let c: Character;
      if (item.action === 'update' && item.matchId) {
        c = (await cs.get(item.matchId)) as Character;
        if (!c) throw new Error('更新先のキャラが見つかりません');
        updated++;
      } else {
        c = { id: uid(), name: p.name || '名前未設定', favorite: false, tagIds: [], createdAt: t, updatedAt: t };
        created++;
      }
      const tagIds = new Set(c.tagIds);
      for (const n of p.tags) tagIds.add(await tagId(n));
      c = { ...c, name: p.name || c.name, tagIds: [...tagIds], favorite: p.favorite ?? c.favorite, updatedAt: t };
      await cs.put(c);

      const values = new Map(p.values);
      if (allowNewFields) for (const f of p.newFields) values.set(customKey(f.label, f.tab, f.multiline), f.value);
      const existing = (await ss.index('characterId').getAll(c.id)) as CharacterSetting[];
      for (const [k, v] of values) {
        if (!v.trim()) continue; // 空欄は今の設定を残す
        const hit = existing.find((s) => s.fieldKey === k && !s.variantId && !s.worldId);
        if (hit) {
          if (hit.value !== v) {
            if (hit.locked && !allowLocked) continue; // ロック中は変えない
            await ss.put({ ...hit, value: v, updatedAt: t });
            await hs.put({ id: uid(), characterId: c.id, variantId: null, worldId: null, fieldKey: k, before: hit.value, after: v, beforeStatus: hit.status, afterStatus: hit.status, reason: '取り込みで更新', relatedNote: '', changedAt: t });
            fields++;
          }
        } else {
          await ss.put({ id: uid(), characterId: c.id, variantId: null, worldId: null, fieldKey: k, value: v, status: 'confirmed', locked: false, updatedAt: t });
          fields++;
        }
      }
    }
    if (customList.length !== (customRec?.value ?? []).length) await as.put({ key: 'customFields', value: customList });
    await tx.done;
  } catch (e) {
    try { tx.abort(); } catch { /* 既に中断 */ }
    throw new Error('取り込み中にエラーが起きたため取り消しました（今のデータは変わっていません）：' + (e as Error).message);
  }
  notifyChange();
  return { created, updated, fields };
}
