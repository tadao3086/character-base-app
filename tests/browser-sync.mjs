// Isolated browser profiles and a mock HTTPS service: no personal data or real cloud.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';

const base = process.env.TEST_APP_URL ?? 'http://localhost:3000';
const owner = '00000000-0000-0000-0000-000000000001';
const service = 'https://synthetic-sync.supabase.co';
const files = new Map();
let cloud = { revision: 0, snapshot: null };
let writes = 0;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH ?? '/usr/bin/chromium', headless: true, args: ['--no-sandbox'] });
const errors = [];
const contexts = [];
await mkdir('/tmp/character-base-sync-check', { recursive: true });
async function device(viewport) {
  const context = await browser.newContext({ viewport });
  contexts.push(context);
  await context.route(service + '/**', async (route) => {
    const request = route.request(), url = new URL(request.url());
    const answer = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    if (url.pathname === '/auth/v1/token') return answer({ access_token: 'synthetic-access', refresh_token: 'synthetic-refresh', expires_in: 3600, user: { id: owner, email: 'fictional@example.invalid' } });
    if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204 });
    if (url.pathname === '/rest/v1/cb_sync_state') return answer(cloud.snapshot ? [url.searchParams.get('select') === 'revision' ? { revision: cloud.revision } : cloud] : []);
    if (url.pathname === '/rest/v1/rpc/cb_sync_write') {
      const body = request.postDataJSON();
      if (body.p_expected_revision !== cloud.revision) return answer({ code: 'P0001', message: 'CB_SYNC_CONFLICT' }, 400);
      cloud = { revision: cloud.revision + 1, snapshot: structuredClone(body.p_snapshot) }; writes++;
      return answer(cloud);
    }
    if (url.pathname.startsWith('/storage/v1/object/')) {
      const key = url.pathname.replace('/authenticated/', '/');
      if (request.method() === 'POST') {
        if (files.has(key)) return answer({ statusCode: '409', error: 'Duplicate' }, 409);
        files.set(key, { body: request.postDataBuffer(), type: request.headers()['content-type'] });
        return answer({ Key: key });
      }
      const file = files.get(key);
      return file ? route.fulfill({ status: 200, body: file.body, contentType: file.type }) : answer({}, 404);
    }
    throw new Error('Unexpected mock route: ' + url.pathname);
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base + '/#/settings');
  await page.getByRole('heading', { name: 'iPhone・PCの自動同期' }).waitFor();
  return { page, context };
}
async function login(page) {
  await page.locator('.sync-form summary').click();
  await page.locator('[name="sync-url"]').fill(service);
  await page.locator('[name="sync-public-key"]').fill('sb_publishable_synthetic');
  await page.locator('[name="email"]').fill('fictional@example.invalid');
  await page.locator('[name="password"]').fill('synthetic-password-only');
  await page.getByRole('button', { name: 'ログイン', exact: true }).click();
  await page.getByRole('button', { name: '自動同期を開始', exact: true }).waitFor();
}
async function enable(page) {
  await page.locator('.sync-consent input').check();
  await page.getByRole('button', { name: '自動同期を開始', exact: true }).click();
  await page.locator('.cloud-sync .kv strong').filter({ hasText: /^同期済み$/ }).waitFor();
}
async function manual(page) {
  await page.goto(base + '/#/settings');
  await page.getByRole('button', { name: '今すぐ同期', exact: true }).click();
}
async function age(page, id) {
  return page.evaluate(async (cid) => {
    const { getSettings } = await import('/src/db/repo.ts');
    return (await getSettings(cid)).find((s) => s.fieldKey === 'age')?.value;
  }, id);
}
try {
  const phone = await device({ width: 320, height: 800 });
  const pc = await device({ width: 1280, height: 900 });
  const id = await phone.page.evaluate(async () => {
    const repo = await import('/src/db/repo.ts');
    const c = await repo.createCharacter('同期テストの架空キャラ');
    await repo.saveSettingValue(c.id, 'age', '20');
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 2;
    canvas.getContext('2d').fillRect(0, 0, 2, 2);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    const result = await repo.addFiles([new File([blob], 'fictional.png', { type: 'image/png' })], { category: 'メインビジュアル', characterId: c.id });
    if (result.failed.length) throw new Error('fixture image failed');
    return c.id;
  });
  await login(phone.page);
  assert.equal(writes, 0, 'login must not upload characters');
  await enable(phone.page);
  assert.equal(cloud.snapshot.stores.characters[0].id, id);
  assert.ok(files.size > 0, 'original/thumbnail must be uploaded');
  await login(pc.page); await enable(pc.page);
  assert.equal(await age(pc.page, id), '20');
  const fileEqual = await pc.page.evaluate(async (cid) => {
    const r = await import('/src/db/repo.ts'); const c = await r.getCharacter(cid);
    return !!c.mainAssetId && (await r.getAssetBlob(c.mainAssetId))?.size > 0;
  }, id);
  assert.equal(fileEqual, true);
  // Real input debounce/blur → cloud → the other profile.
  await phone.page.goto(base + '/#/characters/' + id);
  await phone.page.getByLabel('年齢', { exact: true }).fill('21');
  await phone.page.getByLabel('年齢', { exact: true }).blur();
  await phone.page.waitForFunction(async (cid) => (await (await import('/src/db/repo.ts')).getSettings(cid)).find((s) => s.fieldKey === 'age')?.value === '21', id);
  await manual(phone.page);
  await phone.page.locator('.cloud-sync .kv strong').filter({ hasText: /^同期済み$/ }).waitFor();
  await manual(pc.page);
  await pc.page.waitForFunction(async (cid) => (await (await import('/src/db/repo.ts')).getSettings(cid)).find((s) => s.fieldKey === 'age')?.value === '21', id);
  // Both profiles edit the same setting offline; neither version is silently lost.
  await phone.context.setOffline(true); await pc.context.setOffline(true);
  for (const [page, value] of [[phone.page, '22'], [pc.page, '23']]) {
    await page.evaluate(async ({ cid, value }) => { await (await import('/src/db/repo.ts')).saveSettingValue(cid, 'age', value); }, { cid: id, value });
  }
  await phone.context.setOffline(false); await manual(phone.page);
  await phone.page.locator('.cloud-sync .kv strong').filter({ hasText: /^同期済み$/ }).waitFor();
  await pc.context.setOffline(false); await manual(pc.page);
  await pc.page.getByText('両端末で異なる変更があります', { exact: true }).waitFor();
  assert.equal(await age(pc.page, id), '23');
  assert.equal(cloud.snapshot.stores.character_settings.find((s) => s.fieldKey === 'age').value, '22');
  await pc.page.getByRole('button', { name: 'クラウドの内容を使う', exact: true }).click();
  await pc.page.getByRole('button', { name: 'この内容で同期', exact: true }).click();
  await pc.page.waitForFunction(async (cid) => (await (await import('/src/db/repo.ts')).getSettings(cid)).find((s) => s.fieldKey === 'age')?.value === '22', id);
  // Mobile settings overflow, touch controls, and recovery action remain usable.
  for (const width of [320, 390]) {
    await phone.page.setViewportSize({ width, height: 844 });
    await phone.page.goto(base + '/#/settings');
    assert.equal(await phone.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no horizontal overflow at ' + width);
    await phone.page.screenshot({ path: `/tmp/character-base-sync-check/iphone-${width}.png`, fullPage: true });
  }
  await pc.page.screenshot({ path: '/tmp/character-base-sync-check/pc.png', fullPage: true });
  await phone.page.getByRole('button', { name: '自動同期を停止', exact: true }).click();
  await phone.page.getByRole('button', { name: '自動同期を開始', exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS: 2 isolated profiles; explicit opt-in; metadata + images; real auto-save; offline conflict; recovery choice; stop; 320px/390px overflow; no page errors.');
} finally {
  await Promise.all(contexts.map((context) => context.close()));
  await browser.close();
}
