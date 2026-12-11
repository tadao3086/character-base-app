import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getDB } from '../src/db/db';
import { PURPOSES, TARGET_AIS, buildDoc, sectionsFor, toMarkdown, type ExportOptions } from '../src/lib/export';

// 渡すAIのプリセット（1.3.0）
const base: ExportOptions = { characterIds: ['c1'], purpose: 'manga', sections: [], workId: null, worldId: null, variants: {}, includeDraft: false, preamble: true, imageIds: {}, promptIds: {} };

test('渡すAIを指定しないときは、今までと同じ項目・前置き', async () => {
  assert.deepEqual(sectionsFor('manga', ''), PURPOSES.find((p) => p.key === 'manga')!.sections);
  const db = await getDB();
  await db.put('characters', { id: 'c1', name: '架空のキャラ', favorite: false, tagIds: [], createdAt: 1, updatedAt: 1 });
  const d = await buildDoc({ ...base, sections: sectionsFor('manga', '') });
  assert.equal(d.ai, undefined);
  assert.ok(d.preamble!.includes(PURPOSES.find((p) => p.key === 'manga')!.focus));
  assert.ok(toMarkdown(d).startsWith('# キャラクター制作資料（漫画制作）'));
});

test('Claude 向け：設定・口調・関係の項目と、文章づくりの前置き', async () => {
  assert.deepEqual(sectionsFor('illust', 'claude'), ['basic', 'personality', 'speech', 'relations', 'life', 'works']);
  const d = await buildDoc({ ...base, ai: 'claude', sections: sectionsFor('manga', 'claude') });
  assert.equal(d.ai, 'Claude');
  assert.ok(d.preamble!.includes('口調のルール'));
  assert.ok(toMarkdown(d).startsWith('# キャラクター制作資料（漫画制作・Claude向け）'));
});

test('Nano Banana 3／ChatGPT Image 2.6 向け：外見・作画ルール・参考画像と、同じ人物で描く前置き', async () => {
  for (const key of ['nb3', 'chatgpt'] as const) {
    const s = sectionsFor('manga', key);
    assert.ok(s.includes('appearance') && s.includes('drawRules') && s.includes('images'));
    const d = await buildDoc({ ...base, ai: key, sections: s });
    assert.ok(d.preamble!.includes('同じ人物'));
  }
  assert.ok(TARGET_AIS.find((x) => x.key === 'nb3')!.preface.includes('14枚'));
});
