import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCharacter, createWork, createWorld, ensureTag, updateCharacter, listCharacters, listWorks, listWorlds, listTags, getSetting, setSetting } from '../src/db/repo';
import { removeOldSamples } from '../src/lib/sample';

test('古い版のサンプルだけを消し、自分で登録したキャラは残す', async () => {
  const rival = await ensureTag('ライバル');
  const old = await createCharacter('ナツ（サンプル）', true);
  await updateCharacter(old.id, { tagIds: [rival.id] });
  await createCharacter('ソラ（サンプル）', true);
  await createWork('てんてこ舞い（サンプル）', true);
  await createWorld('学園パロディ（サンプル）', true);
  const mine = await createCharacter('ですと');
  await createWork('自分の作品');
  await setSetting('sampleSeeded', true);

  assert.equal(await removeOldSamples(), true);
  assert.deepEqual((await listCharacters(true)).map((c) => c.id), [mine.id]);
  assert.deepEqual((await listWorks(true)).map((w) => w.title), ['自分の作品']);
  assert.equal((await listWorlds(true)).length, 0);
  assert.ok(!(await listTags()).some((t) => t.name === 'ライバル'));
  assert.equal(await getSetting('sampleSeeded', true), false, '新しいサンプルを入れ直す印');
  // 2回目は何もしない
  assert.equal(await removeOldSamples(), false);
});
