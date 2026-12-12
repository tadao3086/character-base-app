// 架空のサンプルデータ（isSample 付きで、まとめて削除できる）
import { addFiles, createCharacter, ensureTag, saveSettingValue, updateCharacter, listCharacters, listAssets, purgeCharacter, purgeAsset, createVariant, createWorld, listWorlds, purgeWorld, linksForTarget, createWork, setWorkField, setWorkCharacter, listWorks, purgeWork, saveLifeEvent, createPrompt, snapshotPrompt, createContent, listPrompts, purgePrompt, listContents, purgeContent, getSetting, setSetting, listTags, deleteTag } from '../db/repo';

function drawSample(bg: [string, string], hair: string, accent: string, label: string, w = 900, h = 1200): Promise<File> {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const x = c.getContext('2d')!;
  const g = x.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, bg[0]);
  g.addColorStop(1, bg[1]);
  x.fillStyle = g;
  x.fillRect(0, 0, w, h);
  // 体
  x.fillStyle = accent;
  x.beginPath();
  x.ellipse(w / 2, h * 0.95, w * 0.36, h * 0.3, 0, Math.PI, 0);
  x.fill();
  // 首と頭（顔は描かない：サンプルは見た目の特徴を決めない「顔無し」のキャラ。2026-12-10 本人と決定）
  x.fillStyle = hair;
  x.fillRect(w / 2 - 40, h * 0.5, 80, 90);
  x.beginPath();
  x.arc(w / 2, h * 0.4, w * 0.17, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = 'rgba(255,255,255,.9)';
  x.font = 'bold 44px sans-serif';
  x.textAlign = 'center';
  x.fillText(label, w / 2, h * 0.1);
  x.font = '28px sans-serif';
  x.fillText('SAMPLE', w / 2, h * 0.14);
  return new Promise((res) => c.toBlob((b) => res(new File([b!], label + '.png', { type: 'image/png' })), 'image/png'));
}

// 3アプリ共通のサンプル（1.8.0〜。MANGA MASTER BASE・MANGA BLOCKING のサンプルと同じ作品・キャラ）
//  「作る側へ（サンプル）」：主人公は「わたし」（特徴のないパペット）。1ページ・4コマ
// キャラは見た目の特徴を決めない「顔無し」（名前・性格・話し方だけ）
async function sampleImage(url: string, name: string): Promise<File | null> {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    return new File([await r.blob()], name, { type: 'image/jpeg' });
  } catch {
    return null;
  }
}

export async function addSampleData() {
  const tagA = await ensureTag('サンプル');
  const tagB = await ensureTag('主人公');

  const a = await createCharacter('わたし（サンプル）', true);
  await updateCharacter(a.id, { tagIds: [tagA.id, tagB.id], favorite: true });
  const aVals: Record<string, string> = {
    reading: 'わたし', job: 'マンガを読むのが好きな人', catchcopy: '見てるだけの方が、もっと怖い。',
    intro: 'ほかの人が楽しそうにマンガを作るのを、スマホで見ているだけだった。怖さを越えて「作る側」へ一歩ふみ出す。見た目は、最初から入っているキャラ「パペットマン」と同じ（顔なしの丸い頭）。（架空のサンプルです）',
    hobby: 'マンガを読むこと、ネームの見本を集めること', likes: '描き文字「ドンッ」の気持ちよさ', dislikes: '最初の一歩',
    personality: 'こわがりだけど、決めたら一直線。心の声が多い。', firstPerson: '私', ending: '短く言い切る（〜だ。〜に行く。）',
    lineSamples: '怖い。\nでも、見てるだけの方が。\nもっと怖い。\n私は、作る側に行く。',
  };
  for (const [k, v] of Object.entries(aVals)) await saveSettingValue(a.id, k, v);

  // 仮の立ち絵（顔無しのシルエット）と、完成したマンガ（漫画版）
  const stand = await drawSample(['#B9B3A8', '#6F6A62'], '#FFFFFF', '#F2EFEA', 'わたし 立ち絵');
  await addFiles([stand], { category: '立ち絵', characterId: a.id, isSample: true });
  const manga = await sampleImage('/samples/sample-tsukuru-result.jpg', '作る側へ 第1話.jpg');
  if (manga) await addFiles([manga], { category: '漫画版', characterId: a.id, isSample: true });

  // 派生デザインと世界線の例
  const v = await createVariant(a.id, '作業着版（サンプル）', true);
  await saveSettingValue(a.id, 'outfit', 'エプロンとアームカバー', { variantId: v.id, worldId: null });
  const w = await createWorld('学園パロディ（サンプル）', true);
  await saveSettingValue(a.id, 'job', '高校2年生・漫画研究部（見学中）', { variantId: null, worldId: w.id });

  // 作品（3アプリ共通のサンプル作品）
  const work = await createWork('作る側へ（サンプル）', true);
  await setWorkField(work.id, 'format', '漫画');
  await setWorkField(work.id, 'status', '完結');
  await setWorkField(work.id, 'synopsis', 'マンガを見ているだけだった「わたし」が、怖さを越えて作る側へ一歩ふみ出す。第1話「作る側へ」（1ページ・4コマ）。（架空のサンプルです）');
  await setWorkCharacter(work.id, a.id, '主人公');

  // プロンプト・制作物・人生の出来事の例
  const pr = await createPrompt({ title: 'わたし 立ち絵 基本（サンプル）', kind: '基本キャラクター再現', rating: 4, characterIds: [a.id], fields: { service: '画像生成AI', memo: '特徴のないパペット（架空のメモ）' }, body: 'a simple faceless puppet character with a round white head and thin limbs, clean manga line art, full body, white background', isSample: true });
  await snapshotPrompt(pr.id, '最初の版');
  await createContent({ title: '作る側へ 第1話（サンプル）', kind: '漫画', status: '制作中', characterIds: [a.id], workId: work.id, fields: { memo: '1ページ・4コマ。架空のサンプルです' }, isSample: true });
  await saveLifeEvent({ characterId: a.id, title: 'マンガを見るだけの日々', when: '少し前', kind: '現在の生活', body: '寝る前に、ほかの人のマンガ制作の投稿をスマホで見るのが楽しみだった。', isSample: true });
  await saveLifeEvent({ characterId: a.id, title: '作る側に行くと決める', when: '第1話', kind: '成功体験', body: '見ているだけのままの方が、もっと怖いと気づく。スマホを掲げて、作る側へ一歩ふみ出す。', isSample: true });
}

export async function removeSampleData(): Promise<number> {
  const chars = (await listCharacters(true)).filter((c) => c.isSample);
  const assets = (await listAssets(true)).filter((a) => a.isSample);
  for (const c of chars) await purgeCharacter(c.id);
  for (const a of assets) await purgeAsset(a.id);
  for (const wk of (await listWorks(true)).filter((x) => x.isSample)) await purgeWork(wk.id);
  for (const p of (await listPrompts(true)).filter((x) => x.isSample)) await purgePrompt(p.id);
  for (const c of (await listContents(true)).filter((x) => x.isSample)) await purgeContent(c.id);
  const worlds = (await listWorlds(true)).filter((w) => w.isSample);
  for (const w of worlds) await purgeWorld(w.id);
  void linksForTarget;
  return chars.length + assets.length + worlds.length;
}

export async function hasSampleData(): Promise<boolean> {
  return (await listCharacters(true)).some((c) => c.isSample);
}

// ---------------- 初めて開いたときに「作る側へ」のサンプルを入れる ----------------

const SAMPLE_SEEDED_KEY = 'sampleSeeded';
let seeding: Promise<void> | null = null;

/** 「作る側へ（サンプル）」を、まだ入れていなければ入れる（1回だけ。消した人には、もう入れない） */
export function seedSample(): Promise<void> {
  if (!seeding) seeding = doSeedSample().catch(() => undefined);
  return seeding;
}

async function doSeedSample() {
  await removeOldSamples();
  if (await getSetting<boolean>(SAMPLE_SEEDED_KEY, false)) return;
  // 先に印を付ける（途中で閉じても二重に入らないように）
  await setSetting(SAMPLE_SEEDED_KEY, true);
  const has = (await listWorks(true)).some((w) => w.title === '作る側へ（サンプル）') || (await listCharacters(true)).some((c) => c.name === 'わたし（サンプル）');
  if (has) return;
  await addSampleData();
}

// ---------------- 古い版のサンプル（てんてこ舞い・空とぶ配達便・ナツたち）を消す ----------------

const CURRENT_SAMPLE_CHARS = ['わたし（サンプル）'];
const CURRENT_SAMPLE_WORKS = ['作る側へ（サンプル）'];

/** 古い版のサンプルが端末に残っていたら、サンプルをまとめて消して、新しいサンプルを入れ直す（自分で登録したデータは消さない） */
export async function removeOldSamples(): Promise<boolean> {
  const oldChar = (await listCharacters(true)).some((c) => c.isSample && !CURRENT_SAMPLE_CHARS.includes(c.name));
  const oldWork = (await listWorks(true)).some((w) => w.isSample && !CURRENT_SAMPLE_WORKS.includes(w.title));
  if (!oldChar && !oldWork) return false;
  await removeSampleData();
  // 古いサンプルだけで使っていたタグ（だれにも付いていなければ消す）
  const used = new Set([...(await listCharacters(true)).flatMap((c) => c.tagIds), ...(await listAssets(true)).flatMap((a) => a.tagIds)]);
  for (const t of await listTags()) if (t.name === 'ライバル' && !used.has(t.id)) await deleteTag(t.id);
  // 新しいサンプルを入れ直す
  await setSetting(SAMPLE_SEEDED_KEY, false);
  return true;
}
