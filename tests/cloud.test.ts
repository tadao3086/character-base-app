import test from 'node:test';
import assert from 'node:assert/strict';
import { createTransport, refreshSession, signIn, SyncConflict, validateConfig } from '../src/sync/cloud';
import type { SyncConfig, SyncSession, SyncSnapshot } from '../src/sync/types';

const config: SyncConfig = { url: 'https://fictional-test.supabase.co', publicKey: 'sb_publishable_test_only_not_a_real_key' };
const session: SyncSession = {
  access_token: 'fictional-access', refresh_token: 'fictional-refresh', expires_at: 2000000000,
  user: { id: '11111111-1111-4111-8111-111111111111', email: 'fictional@example.invalid' },
};
const snapshot: SyncSnapshot = { formatVersion: 2, stores: { characters: [], app_settings: [{ key: 'customFields', value: [] }] }, files: {} };
const respond = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });

test('accepts only HTTPS Supabase projects and public client keys', () => {
  assert.equal(validateConfig({ ...config, url: config.url + '/' }).url, config.url);
  const jwt = (role: string) => 'e30.' + btoa(JSON.stringify({ role })).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_') + '.fake';
  assert.doesNotThrow(() => validateConfig({ ...config, publicKey: jwt('anon') }));
  for (const publicKey of ['sb_secret_fictional', jwt('service_role'), jwt('authenticated'), 'invalid']) {
    assert.throws(() => validateConfig({ ...config, publicKey }), /公開キー|Publishable/);
  }
  for (const url of ['http://fictional-test.supabase.co', 'https://supabase.co.attacker.invalid', 'https://fictional-test.supabase.co/path', 'https://user:password@fictional-test.supabase.co', config.url + '?key=fictional']) {
    assert.throws(() => validateConfig({ ...config, url }));
  }
});

test('password login sends credentials only to the selected HTTPS Auth endpoint', async (t) => {
  const previous = globalThis.fetch; t.after(() => { globalThis.fetch = previous; });
  globalThis.fetch = async (url, init) => {
    assert.equal(url, config.url + '/auth/v1/token?grant_type=password');
    assert.equal(init?.method, 'POST');
    assert.equal(new Headers(init?.headers).get('apikey'), config.publicKey);
    assert.equal(new Headers(init?.headers).get('Authorization'), null);
    assert.equal(init?.credentials, 'omit');
    assert.equal(init?.redirect, 'error');
    assert.deepEqual(JSON.parse(String(init?.body)), { email: 'fictional@example.invalid', password: 'fictional-password' });
    return respond(session);
  };
  assert.deepEqual(await signIn(config, ' fictional@example.invalid ', 'fictional-password'), session);
});

test('server failure text never becomes a login error', async (t) => {
  const previous = globalThis.fetch; t.after(() => { globalThis.fetch = previous; });
  globalThis.fetch = async () => respond({ message: 'fictional-private-value-must-not-escape' }, 401);
  await assert.rejects(signIn(config, 'fictional@example.invalid', 'fictional-password'), (error: Error) => {
    assert.equal(error.message.includes('fictional-private-value-must-not-escape'), false);
    return true;
  });
});

test('refresh cannot switch the signed-in owner', async (t) => {
  const previous = globalThis.fetch; t.after(() => { globalThis.fetch = previous; });
  globalThis.fetch = async () => respond({ ...session, user: { id: '22222222-2222-4222-8222-222222222222' } });
  await assert.rejects(refreshSession(config, session), /ログイン先/);
});

test('owner read starts at revision zero if there is no cloud state', async (t) => {
  const previous = globalThis.fetch; t.after(() => { globalThis.fetch = previous; });
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url).includes('owner_id=eq.' + session.user.id), true);
    assert.equal(new Headers(init?.headers).get('Authorization'), 'Bearer ' + session.access_token);
    return respond([]);
  };
  assert.deepEqual(await createTransport(config, async () => session).read(), { revision: 0, snapshot: null });
});

test('CAS write includes expected revision and maps only fixed conflict signals', async (t) => {
  const previous = globalThis.fetch; t.after(() => { globalThis.fetch = previous; });
  globalThis.fetch = async (url, init) => {
    assert.equal(url, config.url + '/rest/v1/rpc/cb_sync_write');
    assert.deepEqual(JSON.parse(String(init?.body)), { p_expected_revision: 3, p_snapshot: snapshot });
    return respond({ code: 'P0001', message: 'CB_SYNC_CONFLICT' }, 400);
  };
  await assert.rejects(createTransport(config, async () => session).write(3, snapshot), SyncConflict);
});

test('unchanged known revision reuses the validated snapshot without downloading it', async (t) => {
  const previous = globalThis.fetch; t.after(() => { globalThis.fetch = previous; });
  const urls: string[] = [];
  globalThis.fetch = async (url) => {
    urls.push(String(url));
    return respond([{ revision: 4 }]);
  };
  const known = { revision: 4, snapshot };
  assert.equal(await createTransport(config, async () => session).read(known), known);
  assert.equal(urls.length, 1);
  assert.equal(new URL(urls[0]).searchParams.get('select'), 'revision');
});

test('changed known revision fetches the current full snapshot', async (t) => {
  const previous = globalThis.fetch; t.after(() => { globalThis.fetch = previous; });
  const selections: string[] = [];
  const updated: SyncSnapshot = { ...snapshot, stores: { ...snapshot.stores, app_settings: [{ key: 'assetCategories', value: ['fictional'] }] } };
  globalThis.fetch = async (url) => {
    const select = new URL(String(url)).searchParams.get('select')!;
    selections.push(select);
    return select === 'revision' ? respond([{ revision: 5 }]) : respond([{ revision: 5, snapshot: updated }]);
  };
  assert.deepEqual(await createTransport(config, async () => session).read({ revision: 4, snapshot }), { revision: 5, snapshot: updated });
  assert.deepEqual(selections, ['revision', 'revision,snapshot']);
});

test('missing or invalid cloud revision never reuses stale cached data', async (t) => {
  const previous = globalThis.fetch; t.after(() => { globalThis.fetch = previous; });
  const transport = createTransport(config, async () => session);
  globalThis.fetch = async () => respond([]);
  assert.deepEqual(await transport.read({ revision: 4, snapshot }), { revision: 0, snapshot: null });
  globalThis.fetch = async () => respond([{ revision: 0 }]);
  await assert.rejects(transport.read({ revision: 4, snapshot }), /保存データ/);
});

test('server error details stay private and unexpected state revisions are rejected', async (t) => {
  const previous = globalThis.fetch; t.after(() => { globalThis.fetch = previous; });
  const transport = createTransport(config, async () => session);
  globalThis.fetch = async () => respond({ code: 'P0001', message: 'fictional-private-value-must-not-escape' }, 400);
  await assert.rejects(transport.write(0, snapshot), (error: Error) => !(error instanceof SyncConflict) && !error.message.includes('fictional-private'));
  globalThis.fetch = async () => respond([{ revision: -1, snapshot }]);
  await assert.rejects(transport.read(), /保存データ/);
});

test('auth configuration cannot be included in synced app settings', async () => {
  const transport = createTransport(config, async () => session);
  const invalid: SyncSnapshot = { ...snapshot, stores: { app_settings: [{ key: 'cloudConfig', value: { url: 'fictional' } }] } };
  await assert.rejects(transport.write(0, invalid), /同期できません/);
});

test('file ownership and content hash are checked before upload', async (t) => {
  const previous = globalThis.fetch; t.after(() => { globalThis.fetch = previous; });
  let calls = 0;
  globalThis.fetch = async () => { calls++; return respond({}); };
  const transport = createTransport(config, async () => session);
  const ref = { path: session.user.id + '/' + '0'.repeat(64), hash: '0'.repeat(64), mime: 'text/plain', size: 3 };
  await assert.rejects(transport.upload({ ...ref, path: 'another-owner/' + ref.hash }, new Blob(['abc'])), /同期先/);
  await assert.rejects(transport.upload(ref, new Blob(['abc'])), /内容/);
  assert.equal(calls, 0);
});

test('duplicate immutable object is downloaded and verified instead of overwritten', async (t) => {
  const previous = globalThis.fetch; t.after(() => { globalThis.fetch = previous; });
  const blob = new Blob(['abc'], { type: 'text/plain' });
  const hash = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
  const ref = { path: session.user.id + '/' + hash, hash, mime: 'text/plain', size: 3 };
  const methods: string[] = [];
  globalThis.fetch = async (_url, init) => {
    methods.push(init?.method ?? 'GET');
    if (init?.method === 'POST') {
      assert.equal(new Headers(init.headers).get('x-upsert'), 'false');
      return respond({ error: 'Duplicate' }, 409);
    }
    return new Response(blob);
  };
  await createTransport(config, async () => session).upload(ref, blob);
  assert.deepEqual(methods, ['POST', 'GET']);
});
