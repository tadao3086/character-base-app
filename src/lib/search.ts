import { getAllSettings, listAssets, listCharacters, listTags, getCustomFields, listWorks, listWorkCharacters, listWorlds, listPrompts } from '../db/repo';
import type { Asset, Character, CharacterSetting, Tag, Work, Prompt } from '../db/types';
import { FIELD_MAP } from '../fields';
import type { CharSummary } from '../components/common';

export interface CharHit extends CharSummary {
  matches: { label: string; snippet: string }[];
}

export type SortKey = 'updated' | 'created' | 'name' | 'favorite';

export async function loadCharacterSummaries(): Promise<{ list: CharSummary[]; settings: CharacterSetting[]; tags: Tag[] }> {
  const [chars, settings, tags, works, wc] = await Promise.all([listCharacters(), getAllSettings(), listTags(), listWorks(), listWorkCharacters()]);
  const workTitle = new Map(works.map((w) => [w.id, w.title]));
  const worksOf = new Map<string, string[]>();
  for (const r of wc) if (workTitle.has(r.workId)) { if (!worksOf.has(r.characterId)) worksOf.set(r.characterId, []); worksOf.get(r.characterId)!.push(workTitle.get(r.workId)!); }
  const filled = new Map<string, number>();
  for (const s of settings) {
    if (s.variantId || s.worldId || !s.value.trim()) continue;
    filled.set(s.characterId, (filled.get(s.characterId) ?? 0) + 1);
  }
  const subtitle = new Map<string, string>();
  for (const s of settings) if (s.fieldKey === 'catchcopy' && !s.variantId && !s.worldId) subtitle.set(s.characterId, s.value);
  return {
    list: chars.map((c) => ({
      character: c, filledCount: filled.get(c.id) ?? 0,
      subtitle: worksOf.get(c.id)?.length ? '出演：' + worksOf.get(c.id)!.join('・') : subtitle.get(c.id),
      works: worksOf.get(c.id) ?? [],
    })),
    settings,
    tags,
  };
}

export function sortChars<T extends { character: Character }>(list: T[], key: SortKey): T[] {
  const arr = [...list];
  switch (key) {
    case 'name':
      return arr.sort((a, b) => a.character.name.localeCompare(b.character.name, 'ja'));
    case 'created':
      return arr.sort((a, b) => b.character.createdAt - a.character.createdAt);
    case 'favorite':
      return arr.sort((a, b) => Number(b.character.favorite) - Number(a.character.favorite) || b.character.updatedAt - a.character.updatedAt);
    default:
      return arr.sort((a, b) => b.character.updatedAt - a.character.updatedAt);
  }
}

function norm(s: string) {
  // ひらがな・カタカナ、全角・半角の違いを吸収
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

function snippet(text: string, q: string): string {
  const n = norm(text);
  const i = n.indexOf(q);
  const start = Math.max(0, i - 12);
  const s = text.slice(start, start + 48).replace(/\n/g, ' ');
  return (start > 0 ? '…' : '') + s + (start + 48 < text.length ? '…' : '');
}

export interface SearchFilters {
  q: string;
  tagIds: string[];
  favoriteOnly: boolean;
}

export async function searchAll(f: SearchFilters): Promise<{ chars: CharHit[]; assets: Asset[]; tags: Tag[]; works: Work[]; prompts: Prompt[] }> {
  const [{ list, settings, tags }, assets, custom, works, worlds, prompts] = await Promise.all([loadCharacterSummaries(), listAssets(), getCustomFields(), listWorks(), listWorlds(), listPrompts()]);
  const worldName = new Map(worlds.map((w) => [w.id, w.name]));
  const label = (k: string) => FIELD_MAP[k]?.label ?? custom.find((c) => c.key === k)?.label ?? '独自項目';
  const tagName = new Map(tags.map((t) => [t.id, t.name]));
  const terms = norm(f.q.trim()).split(/\s+/).filter(Boolean);
  const byChar = new Map<string, CharacterSetting[]>();
  const worldsOf = new Map<string, Set<string>>();
  for (const s of settings) {
    if (s.worldId && worldName.has(s.worldId)) { if (!worldsOf.has(s.characterId)) worldsOf.set(s.characterId, new Set()); worldsOf.get(s.characterId)!.add(worldName.get(s.worldId)!); }
    if (s.variantId || s.worldId) continue;
    if (!byChar.has(s.characterId)) byChar.set(s.characterId, []);
    byChar.get(s.characterId)!.push(s);
  }

  const chars: CharHit[] = [];
  for (const s of list) {
    const c = s.character;
    if (f.favoriteOnly && !c.favorite) continue;
    if (f.tagIds.length && !f.tagIds.every((t) => c.tagIds.includes(t))) continue;
    const fields: { label: string; text: string }[] = [
      { label: '名前', text: c.name },
      ...c.tagIds.map((t) => ({ label: 'タグ', text: tagName.get(t) ?? '' })),
      ...((s as CharSummary & { works?: string[] }).works ?? []).map((t) => ({ label: '所属作品', text: t })),
      ...[...(worldsOf.get(c.id) ?? [])].map((t) => ({ label: '世界線', text: t })),
      ...(byChar.get(c.id) ?? []).map((x) => ({ label: label(x.fieldKey), text: x.value })),
    ];
    if (!terms.length) {
      chars.push({ ...s, matches: [] });
      continue;
    }
    // すべての語がどこかに含まれていれば一致（複数条件の組み合わせ）
    const ok = terms.every((t) => fields.some((x) => norm(x.text).includes(t)));
    if (!ok) continue;
    const matches = fields
      .filter((x) => x.label !== '名前' && terms.some((t) => norm(x.text).includes(t)))
      .slice(0, 3)
      .map((x) => ({ label: x.label, snippet: snippet(x.text, terms.find((t) => norm(x.text).includes(t))!) }));
    chars.push({ ...s, matches });
  }

  const assetHits = assets.filter((a) => {
    if (f.favoriteOnly && !a.favorite) return false;
    if (f.tagIds.length && !f.tagIds.every((t) => a.tagIds.includes(t))) return false;
    if (!terms.length) return true;
    const hay = norm([a.name, a.category, a.memo, ...a.tagIds.map((t) => tagName.get(t) ?? '')].join(' '));
    return terms.every((t) => hay.includes(t));
  });

  const workHits = terms.length ? works.filter((w) => {
    const hay = norm([w.title, ...Object.values(w.fields)].join(' '));
    return terms.every((t) => hay.includes(t));
  }) : [];
  const promptHits = terms.length ? prompts.filter((p) => {
    const hay = norm([p.title, p.body, p.kind, ...Object.values(p.fields)].join(' '));
    return terms.every((t) => hay.includes(t));
  }) : [];
  return { chars, assets: assetHits, tags, works: workHits, prompts: promptHits };
}
