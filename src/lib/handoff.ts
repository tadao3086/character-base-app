// ============================================================
// ほかのアプリへの受け渡し（1.4.0）：全キャラの設定（文字だけ）を1つの文にしてコピーする。
// 同じ文を MANGA BLOCKING（キャラ登録）と MANGA MASTER BASE（CHARACTER BASE 連携）の両方に貼り付けられる。
// 中身はバックアップの data.json と同じ名前・同じ形の一部（ごみ箱のもの・画像・履歴は入れない）。
// 本文の目印の行（<<<CHARACTER-BASE-HANDOFF v1>>>〜<<<END>>>）は、貼り付け先が探すので変えない。
// 1.16.0：選んだキャラだけの受け渡しも作れる（MANGA BLOCKING 向け）。中身の形は同じで、キャラ・作品・キャスト・設定を選んだキャラの分に絞るだけ。
// MANGA MASTER BASE は貼った文を「全体の写し」として置き換えるので、MANGA MASTER BASE には全員の方を貼る。
// ============================================================
import { DATA_FORMAT_VERSION } from '../db/types';
import { getAllSettings, getCustomFields, listAllVariants, listCharacters, listWorkCharacters, listWorks, listWorlds } from '../db/repo';

export const HANDOFF_BEGIN = '<<<CHARACTER-BASE-HANDOFF v1>>>';
export const HANDOFF_END = '<<<END CHARACTER-BASE-HANDOFF>>>';

export interface HandoffPayload {
  app: 'CHARACTER BASE';
  kind: 'handoff';
  handoffVersion: 1;
  formatVersion: number;
  appVersion: string;
  exportedAt: number;
  stores: Record<string, unknown[]>;
}

/** onlyIds を渡すと、そのキャラだけに絞る（作品は、選んだキャラが出ている作品だけ） */
export async function buildHandoffPayload(appVersion: string, onlyIds?: string[]): Promise<HandoffPayload> {
  const [allChars, variants, worlds, allWorks, wc, settings, custom] = await Promise.all([
    listCharacters(), listAllVariants(), listWorlds(), listWorks(), listWorkCharacters(), getAllSettings(), getCustomFields(),
  ]);
  const only = onlyIds ? new Set(onlyIds) : null;
  const chars = only ? allChars.filter((c) => only.has(c.id)) : allChars;
  const charIds = new Set(chars.map((c) => c.id));
  const works = only ? allWorks.filter((w) => wc.some((r) => r.workId === w.id && charIds.has(r.characterId))) : allWorks;
  const workIds = new Set(works.map((w) => w.id));
  return {
    app: 'CHARACTER BASE',
    kind: 'handoff',
    handoffVersion: 1,
    formatVersion: DATA_FORMAT_VERSION,
    appVersion,
    exportedAt: Date.now(),
    stores: {
      characters: chars.map((c) => ({ id: c.id, name: c.name, favorite: !!c.favorite, isSample: !!c.isSample, updatedAt: c.updatedAt })),
      character_variants: variants.filter((v) => charIds.has(v.characterId)).map((v) => ({ id: v.id, characterId: v.characterId, name: v.name, order: v.order })),
      worlds: worlds.map((w) => ({ id: w.id, name: w.name })),
      works: works.map((w) => ({ id: w.id, title: w.title })),
      work_characters: wc.filter((r) => charIds.has(r.characterId) && workIds.has(r.workId)).map((r) => ({ id: r.id, workId: r.workId, characterId: r.characterId, role: r.role })),
      character_settings: settings
        .filter((s) => charIds.has(s.characterId) && s.value.trim())
        .map((s) => ({ id: s.id, characterId: s.characterId, variantId: s.variantId, worldId: s.worldId, fieldKey: s.fieldKey, value: s.value, status: s.status, locked: s.locked })),
      app_settings: custom.length ? [{ key: 'customFields', value: custom.map((f) => ({ key: f.key, label: f.label })) }] : [],
    },
  };
}

/** 貼り付ける文：説明の1行＋目印の行で囲んだ中身 */
export function handoffText(p: HandoffPayload, picked = false): string {
  const n = p.stores.characters.length;
  return [
    picked
      ? `【CHARACTER BASE からの受け渡し】キャラ${n}人分（選んだキャラだけ）の設定です。このまま MANGA BLOCKING（キャラ登録）に貼り付けてください。MANGA MASTER BASE には「全員をコピー」の方を貼ってください。中身は書き換えないでください。`
      : `【CHARACTER BASE からの受け渡し】キャラ${n}人分の設定です。このまま MANGA BLOCKING（キャラ登録）か MANGA MASTER BASE（CHARACTER BASE 連携）に貼り付けてください。中身は書き換えないでください。`,
    HANDOFF_BEGIN,
    JSON.stringify(p),
    HANDOFF_END,
    '',
  ].join('\n');
}
