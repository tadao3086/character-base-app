import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getDB } from '../src/db/db';
import { HANDOFF_BEGIN, HANDOFF_END, buildHandoffPayload, handoffText } from '../src/lib/handoff';

// ほかのアプリへの受け渡し（1.4.0）
test('受け渡しの文：目印の行で囲んだ中身に、キャラ・作品・キャスト・設定が入る。ごみ箱・空の設定は入れない', async () => {
  const db = await getDB();
  await db.put('characters', { id: 'c1', name: '架空のハナ', favorite: false, tagIds: [], createdAt: 1, updatedAt: 1 });
  await db.put('characters', { id: 'c2', name: '消したキャラ', favorite: false, tagIds: [], createdAt: 1, updatedAt: 1, deletedAt: 5 });
  await db.put('works', { id: 'w1', title: '架空の作品', fields: {}, createdAt: 1, updatedAt: 1 } as never);
  await db.put('work_characters', { id: 'wc1', workId: 'w1', characterId: 'c1', role: '主人公' });
  await db.put('character_settings', { id: 's1', characterId: 'c1', variantId: null, worldId: null, fieldKey: 'hairColor', value: 'ピンク', status: 'confirmed', locked: false, updatedAt: 1 });
  await db.put('character_settings', { id: 's2', characterId: 'c1', variantId: null, worldId: null, fieldKey: 'eyeColor', value: '  ', status: 'confirmed', locked: false, updatedAt: 1 });
  const text = handoffText(await buildHandoffPayload('9.9.9'));
  const lines = text.split('\n');
  assert.ok(lines[0].startsWith('【CHARACTER BASE からの受け渡し】キャラ1人分'));
  assert.equal(lines[1], HANDOFF_BEGIN);
  assert.equal(lines[3], HANDOFF_END);
  const p = JSON.parse(lines[2]);
  assert.equal(p.app, 'CHARACTER BASE');
  assert.equal(p.kind, 'handoff');
  assert.deepEqual(p.stores.characters.map((c: { name: string }) => c.name), ['架空のハナ']);
  assert.deepEqual(p.stores.work_characters.map((r: { role: string }) => r.role), ['主人公']);
  assert.deepEqual(p.stores.character_settings.map((s: { value: string }) => s.value), ['ピンク']);
});

// 選んだキャラだけの受け渡し（1.16.0）：形は同じで、選んだキャラと、そのキャラが出ている作品だけに絞る
test('選んだキャラだけの受け渡し：選んだキャラ・その出演作品・その設定だけが入り、目印と kind は同じ', async () => {
  const db = await getDB();
  await db.put('characters', { id: 'c3', name: '架空のソウ', favorite: false, tagIds: [], createdAt: 1, updatedAt: 1 });
  await db.put('works', { id: 'w2', title: 'ソウだけの作品', fields: {}, createdAt: 1, updatedAt: 1 } as never);
  await db.put('work_characters', { id: 'wc2', workId: 'w2', characterId: 'c3', role: '主人公' });
  await db.put('character_settings', { id: 's3', characterId: 'c3', variantId: null, worldId: null, fieldKey: 'hairColor', value: '黒', status: 'confirmed', locked: false, updatedAt: 1 });
  const all = JSON.parse(handoffText(await buildHandoffPayload('9.9.9')).split('\n')[2]);
  assert.deepEqual(all.stores.characters.map((c: { name: string }) => c.name).sort(), ['架空のソウ', '架空のハナ']);
  const text = handoffText(await buildHandoffPayload('9.9.9', ['c1']), true);
  const lines = text.split('\n');
  assert.ok(lines[0].startsWith('【CHARACTER BASE からの受け渡し】キャラ1人分（選んだキャラだけ）'));
  assert.equal(lines[1], HANDOFF_BEGIN);
  assert.equal(lines[3], HANDOFF_END);
  const p = JSON.parse(lines[2]);
  assert.equal(p.kind, 'handoff');
  assert.equal(p.handoffVersion, 1);
  assert.deepEqual(p.stores.characters.map((c: { name: string }) => c.name), ['架空のハナ']);
  assert.deepEqual(p.stores.works.map((w: { title: string }) => w.title), ['架空の作品']);
  assert.deepEqual(p.stores.work_characters.map((r: { characterId: string }) => r.characterId), ['c1']);
  assert.deepEqual(p.stores.character_settings.map((s: { value: string }) => s.value), ['ピンク']);
});
