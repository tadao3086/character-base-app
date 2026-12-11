// 架空のサンプルデータ（isSample 付きで、まとめて削除できる）
import { addFiles, createCharacter, ensureTag, saveSettingValue, updateCharacter, listCharacters, listAssets, purgeCharacter, purgeAsset, createVariant, createWorld, listWorlds, purgeWorld, linksForTarget, linkAsset, createWork, setWorkField, setWorkCharacter, listWorks, purgeWork, saveRelationship, saveLifeEvent, createPrompt, snapshotPrompt, createContent, listPrompts, purgePrompt, listContents, purgeContent } from '../db/repo';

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

// 3アプリ共通のサンプル（1.6.0〜。MANGA MASTER BASE・MANGA BLOCKING のサンプルと同じ作品・キャラ）
//  A「空とぶ配達便（サンプル）」：ソラ（見習い配達員）とジン（速達便のエース）
//  B「てんてこ舞い（サンプル）」：ナツ（いつも忙しい）とハル（ツッコミ役）
// キャラは見た目の特徴を決めない「顔無し」（名前・性格・話し方だけ）
export async function addSampleData() {
  const tagA = await ensureTag('サンプル');
  const tagB = await ensureTag('主人公');
  const tagC = await ensureTag('ライバル');

  const a = await createCharacter('ソラ（サンプル）', true);
  await updateCharacter(a.id, { tagIds: [tagA.id, tagB.id], favorite: true });
  const aVals: Record<string, string> = {
    reading: 'そら', job: '見習い配達員', catchcopy: '空飛ぶ自転車で、どこへでも届けます！',
    intro: '空を走る自転車で町じゅうに荷物を届ける、元気いっぱいの見習い配達員。見た目の特徴は決めていません。（架空のサンプルです）',
    hobby: '地図を集めること', likes: '晴れた日の風', dislikes: '雷、早起き',
    personality: '明るく前向き。考えるより先に体が動く。', firstPerson: 'わたし', secondPerson: 'きみ', ending: '〜だよ！',
    lineSamples: 'お届けものでーす！\n今日も空はいい天気！\nまかせて、ぜったい間に合わせるから！',
  };
  for (const [k, v] of Object.entries(aVals)) await saveSettingValue(a.id, k, v);

  const b = await createCharacter('ジン（サンプル）', true);
  await updateCharacter(b.id, { tagIds: [tagA.id, tagC.id] });
  const bVals: Record<string, string> = {
    reading: 'じん', job: '速達便のエース', catchcopy: '最速以外に意味はない。',
    personality: 'クールで負けず嫌い。実は面倒見がいい。', firstPerson: '俺', secondPerson: 'お前',
    lineSamples: 'その荷物、俺なら5分で届く。\n道を知ってるやつが速い、か。',
  };
  for (const [k, v] of Object.entries(bVals)) await saveSettingValue(b.id, k, v);

  const c = await createCharacter('ナツ（サンプル）', true);
  await updateCharacter(c.id, { tagIds: [tagA.id, tagB.id] });
  const cVals: Record<string, string> = {
    reading: 'なつ', job: '会社員', catchcopy: '予定はいつも、ぎっしりです。',
    personality: 'まじめで働き者。いつも予定に追われている。', firstPerson: 'わたし', secondPerson: 'ハルさん', ending: 'ていねい語（〜です、〜でして）',
    lineSamples: 'いやぁ、今日は朝からてんてこ舞いでして💦\nそっちの“舞い”じゃないです！',
  };
  for (const [k, v] of Object.entries(cVals)) await saveSettingValue(c.id, k, v);

  const d = await createCharacter('ハル（サンプル）', true);
  await updateCharacter(d.id, { tagIds: [tagA.id] });
  const dVals: Record<string, string> = {
    reading: 'はる', job: '会社員（ナツの同僚）', catchcopy: '言葉はそのまま受け取ります。',
    personality: '落ち着いていて、言葉を文字どおりに受け取る。ツッコミが鋭い。', firstPerson: 'わたし', secondPerson: 'ナツさん', ending: 'ていねい語',
    lineSamples: 'いつから、踊り子になったんですか⁉︎',
  };
  for (const [k, v] of Object.entries(dVals)) await saveSettingValue(d.id, k, v);

  // 仮の立ち絵（顔無しのシルエット）
  const imgsA = await Promise.all([
    drawSample(['#CDEBE3', '#9B8EC4'], '#E9E6EF', '#8FD3C1', 'ソラ 立ち絵'),
    drawSample(['#DDE6F2', '#A9B8CF'], '#E9E6EF', '#7FA3C8', 'ソラ 雨の日', 900, 900),
  ]);
  await addFiles([imgsA[0]], { category: '立ち絵', characterId: a.id, isSample: true });
  const rainy = await addFiles([imgsA[1]], { category: '衣装差分', characterId: a.id, isSample: true });
  const imgB = await drawSample(['#3A3650', '#9B8EC4'], '#E9E6EF', '#5C5A6E', 'ジン 立ち絵');
  await addFiles([imgB], { category: '立ち絵', characterId: b.id, isSample: true });
  const imgC = await drawSample(['#FFF2D6', '#F7C9A9'], '#E9E6EF', '#E78F6C', 'ナツ 立ち絵');
  await addFiles([imgC], { category: '立ち絵', characterId: c.id, isSample: true });
  const imgD = await drawSample(['#E6F0DC', '#B9CFA3'], '#E9E6EF', '#8BAA72', 'ハル 立ち絵');
  await addFiles([imgD], { category: '立ち絵', characterId: d.id, isSample: true });

  // 派生デザインと世界線の例
  const v = await createVariant(a.id, '雨の日版（サンプル）', true);
  await saveSettingValue(a.id, 'outfit', 'レインコート', { variantId: v.id, worldId: null });
  if (rainy.ok[0]) await linkAsset(rainy.ok[0].id, 'variant', v.id);
  const w = await createWorld('学園パロディ（サンプル）', true);
  await saveSettingValue(a.id, 'job', '高校2年生・配達部の部長', { variantId: null, worldId: w.id });

  // 作品A・B（3アプリ共通のサンプル作品）
  const workA = await createWork('空とぶ配達便（サンプル）', true);
  await setWorkField(workA.id, 'format', '漫画');
  await setWorkField(workA.id, 'status', '制作中');
  await setWorkField(workA.id, 'synopsis', '空飛ぶ自転車で荷物を届ける見習い配達員ソラと、ライバルのジンの物語。第1話「正午の速達便」（4ページ）。（架空のサンプルです）');
  await setWorkCharacter(workA.id, a.id, '主人公');
  await setWorkCharacter(workA.id, b.id, 'ライバル');
  const workB = await createWork('てんてこ舞い（サンプル）', true);
  await setWorkField(workB.id, 'format', '漫画');
  await setWorkField(workB.id, 'status', '制作中');
  await setWorkField(workB.id, 'synopsis', '「てんてこ舞いでして」を「踊り子」と受け取ってしまう、1ページの会話ギャグ。（架空のサンプルです）');
  await setWorkCharacter(workB.id, c.id, 'ボケ');
  await setWorkCharacter(workB.id, d.id, 'ツッコミ');

  // 関係・プロンプト・制作物・人生の出来事の例
  await saveRelationship({ fromId: a.id, toId: b.id, kind: 'ライバル', fields: { like: '2', trust: '3', respect: '4', jealous: '2', surface: '負けないぞ！と張り合う', honne: '本当は速さに憧れている' }, isSample: true });
  await saveRelationship({ fromId: b.id, toId: a.id, kind: 'ライバル', fields: { wary: '3', respect: '1', surface: '相手にしていないふり', honne: 'まっすぐさが少しうらやましい' }, isSample: true });
  await saveRelationship({ fromId: c.id, toId: d.id, kind: '同僚', fields: { trust: '4', surface: '何でも話せる相手', honne: 'ツッコミに助けられている' }, isSample: true });
  const pr = await createPrompt({ title: 'ソラ 立ち絵 基本（サンプル）', kind: '基本キャラクター再現', rating: 4, characterIds: [a.id], fields: { service: '画像生成AI', memo: '見た目の特徴は決めていない（架空のメモ）' }, body: 'a cheerful young delivery courier riding a flying bicycle, simple design, full body, white background', isSample: true });
  await snapshotPrompt(pr.id, '最初の版');
  await createContent({ title: 'ソラのLINEスタンプ 第1弾（サンプル）', kind: 'LINEスタンプ', status: '制作中', characterIds: [a.id], workId: workA.id, fields: { memo: '架空のサンプルです' }, isSample: true });
  await saveLifeEvent({ characterId: a.id, title: '空飛ぶ自転車を拾う', when: '10歳ごろ', kind: '幼少期', body: '町はずれの倉庫で古い自転車を見つけ、空を走れることに気づく。', isSample: true });
  await saveLifeEvent({ characterId: a.id, title: 'ジンに配達勝負で負ける', when: '見習い1年目の春', kind: '挫折', body: '初めての大負け。速さだけでなく道を知ることの大切さを学ぶ。', relatedIds: [b.id], isSample: true });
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
