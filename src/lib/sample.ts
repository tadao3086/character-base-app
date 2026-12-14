// 見本（サンプル）の片付け
// 1.17.0〜 最初から入る見本は「パペットマン」2人だけ（puppets.ts）。
// 前の版で入った見本（「わたし（サンプル）」「作る側へ（サンプル）」「学園パロディ（サンプル）」など isSample 付きのもの）は、
// 次に開いたとき1回だけ自動で消す。自分で登録したキャラ・画像・作品と、パペットマンは消さない。
import { listCharacters, listAssets, purgeCharacter, purgeAsset, listWorlds, purgeWorld, listWorks, purgeWork, listPrompts, purgePrompt, listContents, purgeContent, getSetting, setSetting, listTags, deleteTag } from '../db/repo';

/** isSample 付きのデータ（架空の見本）だけを完全に消す。消した数を返す */
export async function removeSampleData(): Promise<number> {
  const chars = (await listCharacters(true)).filter((c) => c.isSample);
  const assets = (await listAssets(true)).filter((a) => a.isSample);
  const works = (await listWorks(true)).filter((x) => x.isSample);
  const prompts = (await listPrompts(true)).filter((x) => x.isSample);
  const contents = (await listContents(true)).filter((x) => x.isSample);
  const worlds = (await listWorlds(true)).filter((w) => w.isSample);
  for (const c of chars) await purgeCharacter(c.id);
  for (const a of assets) await purgeAsset(a.id);
  for (const wk of works) await purgeWork(wk.id);
  for (const p of prompts) await purgePrompt(p.id);
  for (const c of contents) await purgeContent(c.id);
  for (const w of worlds) await purgeWorld(w.id);
  return chars.length + assets.length + works.length + prompts.length + contents.length + worlds.length;
}

// 見本だけで使っていたタグ（だれにも付いていなければ消す。「主人公」は自分で使っているかもしれないので残す）
const SAMPLE_ONLY_TAGS = ['サンプル', 'ライバル'];

const RETIRED_KEY = 'samplesRetired';
let retiring: Promise<number> | null = null;

/** 前の版の見本を、1回だけ片付ける（アプリを開いたときに呼ぶ）。消した数を返す */
export function retireSamples(): Promise<number> {
  if (!retiring) retiring = doRetire().catch(() => 0);
  return retiring;
}

async function doRetire(): Promise<number> {
  if (await getSetting<boolean>(RETIRED_KEY, false)) return 0;
  // 消すのは何度やっても同じ結果なので、終わってから印を付ける（途中で閉じても次に続きをやる）
  const n = await removeSampleData();
  const used = new Set([...(await listCharacters(true)).flatMap((c) => c.tagIds), ...(await listAssets(true)).flatMap((a) => a.tagIds)]);
  for (const t of await listTags()) if (SAMPLE_ONLY_TAGS.includes(t.name) && !used.has(t.id)) await deleteTag(t.id);
  await setSetting(RETIRED_KEY, true);
  return n;
}

/** テスト用：片付けをもう一度できるようにする */
export function resetRetireForTest() {
  retiring = null;
}
