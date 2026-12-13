// 保存場所との接続が切れても、つなぎ直して保存できる（1.15.1）
import 'fake-indexeddb/auto';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getDB, isConnectionLost, withReconnect, put, getOne } from '../src/db/db';
import { createCharacter, saveSettingValue, getSettings } from '../src/db/repo';

test('切れたときのエラーを見分ける', async () => {
  assert.ok(isConnectionLost({ name: 'InvalidStateError', message: "Failed to execute 'transaction' on 'IDBDatabase': The database connection is closing." }));
  assert.ok(isConnectionLost(new Error('UnknownError: Connection to Indexed Database server lost. Refresh the page to try again')));
  assert.ok(!isConnectionLost(new Error('端末の保存容量が足りません。')));
  assert.ok(!isConnectionLost({ name: 'QuotaExceededError', message: 'quota' }));
});

test('接続が閉じられたあとも、設定の保存が続けてできる', async () => {
  const c = await createCharacter('再接続テスト');
  await saveSettingValue(c.id, 'strength', 'あきらめない');
  (await getDB()).close(); // iPhone の Safari が裏で接続を切ったときと同じ状態
  for (const n of [1, 2, 3]) {
    await saveSettingValue(c.id, 'strength', 'あきらめない' + n);
    (await getDB()).close();
  }
  const s = (await getSettings(c.id)).filter((x) => x.fieldKey === 'strength');
  assert.equal(s.length, 1, '同じ項目が二重にできない');
  assert.equal(s[0].value, 'あきらめない3');
});

test('簡単な読み書きも、閉じた接続のあとで動く', async () => {
  (await getDB()).close();
  await put('app_settings', { key: 'theme', value: 'dark' } as never);
  (await getDB()).close();
  assert.equal(((await getOne('app_settings', 'theme')) as { value: string }).value, 'dark');
});

test('途中で切れた処理は1回だけやり直す／関係ないエラーはやり直さない', async () => {
  let n = 0;
  assert.equal(await withReconnect(async () => { if (n++ === 0) throw new Error('Connection to Indexed Database server lost'); return 'ok'; }), 'ok');
  assert.equal(n, 2);
  let m = 0;
  await assert.rejects(() => withReconnect(async () => { m++; throw new Error('別のエラー'); }));
  assert.equal(m, 1);
  let k = 0;
  await assert.rejects(() => withReconnect(async () => { k++; throw { name: 'InvalidStateError', message: 'The database connection is closing.' }; }));
  assert.equal(k, 2, '2回目も失敗したらあきらめてエラーを見せる');
});

