import { test } from 'node:test';
import assert from 'node:assert/strict';
import { b64ToBytes, bytesToB64, groupItems, MMB_KIND, parseLinkPaste, splitParts, type BoxItem } from '../src/sync/mmbLink';

const code = 'mmbl_' + 'a'.repeat(43);

test('連携コードの貼り付け：https の住所とコードに分ける（http・ちがう形は断る）', () => {
  assert.deepEqual(parseLinkPaste(`  https://mmb.someone.workers.dev/link/${code}\n`), { base: 'https://mmb.someone.workers.dev', code });
  assert.equal(parseLinkPaste(`http://mmb.someone.workers.dev/link/${code}`), null);
  assert.equal(parseLinkPaste(`https://mmb.someone.workers.dev/mcp/${code}`), null);
  assert.equal(parseLinkPaste('mmbl_short'), null);
  assert.deepEqual(parseLinkPaste(`http://localhost:5173/link/${code}`), { base: 'http://localhost:5173', code });
});

test('ZIPのバイト列を文字にしてかけらに分け、元に戻せる', () => {
  const bytes = new Uint8Array(70_000).map((_, i) => (i * 37) % 256);
  const text = bytesToB64(bytes);
  const parts = splitParts(text, 10_000);
  assert.ok(parts.length > 1);
  assert.deepEqual(b64ToBytes(parts.join('')), bytes);
});

test('箱の中身を送りごとにまとめ、そろっているか・自分が送ったものかを見分ける', () => {
  const it = (id: string, batch: string, part: number, parts: number, device: string, kind = MMB_KIND): BoxItem => ({ id, title: 'x', size: 10, createdAt: `2026-12-11T00:00:0${part}Z`, meta: { kind, batch, part, parts, device, deviceName: 'iPhone', projectName: '架空の全データ' } });
  const g = groupItems([it('a2', 'b1', 2, 2, 'devA'), it('a1', 'b1', 1, 2, 'devA'), it('c1', 'b2', 1, 3, 'devB'), it('z', 'b3', 1, 1, 'devB', 'other')], 'devA');
  assert.equal(g.length, 2, 'ほかの種類は混ぜない');
  const b1 = g.find((x) => x.batch === 'b1')!;
  assert.deepEqual(b1.ids, ['a1', 'a2']);
  assert.equal(b1.complete, true);
  assert.equal(b1.mine, true);
  const b2 = g.find((x) => x.batch === 'b2')!;
  assert.equal(b2.complete, false);
  assert.equal(b2.mine, false);
});
