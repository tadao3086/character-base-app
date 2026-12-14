import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { addFiles, createCharacter, createWork, createWorld, ensureTag, updateCharacter, listCharacters, listWorks, listWorlds, listTags, listAssets, setSetting, purgeCharacter, trashCharacter } from '../src/db/repo';
import { getOne } from '../src/db/db';
import { retireSamples, resetRetireForTest } from '../src/lib/sample';
import { seedPuppets, hasPuppets, removePuppets, restorePuppets } from '../src/lib/puppets';

let mineId = '';

test('前の版の見本は1回だけ消え、自分で登録したデータは残る', async () => {
  const sampleTag = await ensureTag('サンプル');
  const heroTag = await ensureTag('主人公');
  const rival = await ensureTag('ライバル');
  const a = await createCharacter('わたし（サンプル）', true);
  await updateCharacter(a.id, { tagIds: [sampleTag.id, heroTag.id] });
  const old = await createCharacter('ナツ（サンプル）', true);
  await updateCharacter(old.id, { tagIds: [rival.id] });
  await createWork('作る側へ（サンプル）', true);
  await createWork('てんてこ舞い（サンプル）', true);
  await createWorld('学園パロディ（サンプル）', true);
  await addFiles([new File(['x'], 'sample.txt', { type: 'text/plain' })], { category: 'その他', isSample: true });
  const mine = await createCharacter('ですと');
  mineId = mine.id;
  await addFiles([new File(['y'], 'mine.txt', { type: 'text/plain' })], { category: 'その他', characterId: mine.id });
  await createWork('自分の作品');
  await createWorld('自分の世界線');
  await setSetting('sampleSeeded', true);

  assert.ok((await retireSamples()) >= 6);
  assert.deepEqual((await listCharacters(true)).map((c) => c.id), [mine.id]);
  assert.deepEqual((await listWorks(true)).map((w) => w.title), ['自分の作品']);
  assert.deepEqual((await listWorlds(true)).map((w) => w.name), ['自分の世界線']);
  assert.deepEqual((await listAssets(true)).map((x) => x.name), ['mine']);
  const tags = (await listTags()).map((t) => t.name);
  assert.ok(!tags.includes('サンプル'));
  assert.ok(!tags.includes('ライバル'));
  assert.ok(tags.includes('主人公'), '「主人公」タグは残す');

  // 2回目以降は何もしない（あとで見本の印が付いたデータが来ても消さない）
  resetRetireForTest();
  await createCharacter('あとから（サンプル）', true);
  assert.equal(await retireSamples(), 0);
  assert.equal((await listCharacters(true)).length, 2);
});

test('最初に入る見本はパペットマン2人だけ', async () => {
  await seedPuppets();
  const p = await getOne('characters', 'puppetman');
  const g = await getOne('characters', 'puppetman-girl');
  assert.ok(p && !p.isSample && !p.deletedAt);
  assert.ok(g && !g.isSample && !g.deletedAt);
  assert.equal(await hasPuppets(), true);
  assert.ok(!(await listWorlds(true)).some((w) => w.isSample), '見本の世界線は入らない');
  assert.ok(!(await listWorks(true)).some((w) => w.isSample), '見本の作品は入らない');
});

test('片付けをやり直しても、パペットマンは消えない', async () => {
  resetRetireForTest();
  await setSetting('samplesRetired', false);
  await retireSamples();
  assert.equal(await hasPuppets(), true);
  assert.ok(await getOne('characters', 'puppetman'));
});

test('パペットマンを消す → ごみ箱へ。入れ直すで戻る', async () => {
  // テストでは設定画が読めないので、同じ名前の画像を付けておく
  const added = await addFiles([new File(['z'], 'パペットマン 設定画.jpg', { type: 'text/plain' })], { category: 'キャラクターシート', characterId: 'puppetman' });
  const sheetId = added.ok[0].id;
  await updateCharacter('puppetman', { mainAssetId: sheetId });
  const myPic = await addFiles([new File(['w'], 'わたしの絵.jpg', { type: 'text/plain' })], { category: 'その他', characterId: 'puppetman' });
  assert.equal(await removePuppets(), 2);
  assert.equal(await hasPuppets(), false);
  const visible = (await listCharacters()).map((c) => c.id);
  assert.ok(!visible.includes('puppetman') && !visible.includes('puppetman-girl'));
  assert.ok(visible.includes(mineId), '自分のキャラは残る');
  assert.ok((await getOne('characters', 'puppetman'))?.deletedAt, 'ごみ箱にいる（戻せる）');
  assert.equal(await removePuppets(), 0, 'もう一度押しても何もしない');
  assert.ok((await getOne('assets', sheetId))?.deletedAt, '設定画も一緒にごみ箱へ');
  assert.ok(!(await getOne('assets', myPic.ok[0].id))?.deletedAt, '自分で足した画像はそのまま');

  assert.equal(await restorePuppets(), 2);
  assert.equal(await hasPuppets(), true);
  assert.ok(!(await getOne('characters', 'puppetman'))?.deletedAt);
  assert.ok(!(await getOne('assets', sheetId))?.deletedAt, '設定画も戻る');
  assert.equal(await restorePuppets(), 0, '入っていれば何もしない');
});

test('ごみ箱を空にしたあとでも、入れ直せる', async () => {
  await trashCharacter('puppetman-girl');
  const sheetId = (await getOne('characters', 'puppetman'))?.mainAssetId;
  await removePuppets();
  await purgeCharacter('puppetman');
  assert.equal(await getOne('characters', 'puppetman'), undefined);
  assert.equal(await restorePuppets(), 2);
  const p = await getOne('characters', 'puppetman');
  assert.equal(p?.name, 'パペットマン');
  assert.equal(p?.mainAssetId, sheetId, '残っていた設定画を使う（二重に増やさない）');
  assert.ok(!(await getOne('assets', sheetId!))?.deletedAt);
  assert.equal((await listAssets(true)).filter((a) => a.name === 'パペットマン 設定画').length, 1);
  assert.ok(!(await getOne('characters', 'puppetman-girl'))?.deletedAt);
  const ids = (await listCharacters()).map((c) => c.id);
  assert.equal(ids.filter((x) => x === 'puppetman').length, 1, '二重に入らない');
});
