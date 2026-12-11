import { DATA_FORMAT_VERSION, DATA_STORES } from '../db/types';
import type { CloudState, CloudTransport, FileRef, SyncConfig, SyncSession, SyncSnapshot } from './types';

const MAX_SNAPSHOT_BYTES = 10 * 1024 * 1024;
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HASH = /^[0-9a-f]{64}$/;
const BUCKET = 'cb-sync-files';

export class SyncConflict extends Error {
  constructor() {
    super('別の端末で更新されています。もう一度同期してください。');
    this.name = 'SyncConflict';
  }
}

/** Accept public client keys only. A public key never replaces the signed-in user's JWT. */
export function validateConfig(config: SyncConfig): SyncConfig {
  let url: URL;
  try { url = new URL(config.url.trim()); } catch { throw new Error('SupabaseのProject URLを確認してください。'); }
  if (url.protocol !== 'https:' || !/^[a-z0-9-]+\.supabase\.co$/.test(url.hostname)
    || url.username || url.password || url.port || (url.pathname !== '/' && url.pathname !== '') || url.search || url.hash) {
    throw new Error('HTTPSのSupabase Project URLを指定してください。');
  }
  const publicKey = config.publicKey.trim();
  let allowed = /^sb_publishable_[A-Za-z0-9_-]+$/.test(publicKey);
  if (!allowed && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(publicKey)) {
    try {
      const part = publicKey.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      const payload = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, '=')));
      allowed = payload.role === 'anon';
    } catch { /* Invalid keys are rejected without including their values in an error. */ }
  }
  if (!allowed || publicKey.length > 4096) {
    throw new Error('Publishable keyまたはanon公開キーを指定してください。秘密キーは使えません。');
  }
  return { url: url.origin, publicKey };
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertSession(value: SyncSession): void {
  if (!value || !UUID.test(value.user?.id ?? '') || !value.access_token || !value.refresh_token
    || !Number.isFinite(value.expires_at)) throw new Error('ログインし直してください。');
}

function sessionFrom(value: unknown): SyncSession {
  if (!object(value) || !object(value.user) || typeof value.access_token !== 'string'
    || typeof value.refresh_token !== 'string' || typeof value.user.id !== 'string') {
    throw new Error('ログイン情報を受け取れませんでした。');
  }
  const expires = typeof value.expires_at === 'number' ? value.expires_at
    : typeof value.expires_in === 'number' ? Math.floor(Date.now() / 1000) + value.expires_in : NaN;
  const session: SyncSession = {
    access_token: value.access_token, refresh_token: value.refresh_token, expires_at: expires,
    user: { id: value.user.id, ...(typeof value.user.email === 'string' ? { email: value.user.email } : {}) },
  };
  assertSession(session);
  return session;
}

async function request(config: SyncConfig, path: string, init: RequestInit = {}, session?: SyncSession): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  try {
    const headers = new Headers(init.headers);
    headers.set('apikey', config.publicKey);
    if (session) { assertSession(session); headers.set('Authorization', 'Bearer ' + session.access_token); }
    const response = await fetch(config.url + path, {
      ...init, headers, signal: controller.signal, credentials: 'omit', cache: 'no-store',
      redirect: 'error', referrerPolicy: 'no-referrer',
    });
    // Keep the timeout active while receiving the body too (not just headers).
    // Storage limits files to 50MiB; allow a small envelope for REST responses.
    if (Number(response.headers.get('Content-Length')) > MAX_FILE_BYTES + 512 * 1024) throw new Error('response-size');
    if (response.status === 204 || response.status === 205 || response.status === 304) return response;
    const body = await response.blob();
    if (body.size > MAX_FILE_BYTES + 512 * 1024) throw new Error('response-size');
    return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
  } catch {
    throw new Error('クラウドに接続できませんでした。通信を確認して、もう一度お試しください。');
  } finally { clearTimeout(timeout); }
}

async function json(response: Response): Promise<unknown> {
  try { return await response.json(); } catch { throw new Error('クラウドの応答を読み取れませんでした。'); }
}

function failure(response: Response): Error {
  if (response.status === 401 || response.status === 403) return new Error('ログインまたはクラウドのアクセス設定を確認してください。');
  if (response.status === 413) return new Error('同期するデータが容量の上限を超えています。');
  if (response.status === 429) return new Error('アクセスが集中しています。少し待ってから同期してください。');
  return new Error('クラウドの処理に失敗しました。設定と通信を確認してください。');
}

export async function signIn(input: SyncConfig, email: string, password: string): Promise<SyncSession> {
  const config = validateConfig(input);
  const response = await request(config, '/auth/v1/token?grant_type=password', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.trim(), password }),
  });
  if (!response.ok) throw new Error('ログインできませんでした。メールアドレス・パスワードと接続設定を確認してください。');
  return sessionFrom(await json(response));
}

export async function refreshSession(input: SyncConfig, previous: SyncSession): Promise<SyncSession> {
  const config = validateConfig(input);
  assertSession(previous);
  const response = await request(config, '/auth/v1/token?grant_type=refresh_token', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: previous.refresh_token }),
  });
  if (!response.ok) throw new Error('ログインの有効期限が切れました。ログインし直してください。');
  const next = sessionFrom(await json(response));
  if (next.user.id !== previous.user.id) throw new Error('ログイン先を確認してください。');
  return next;
}

export async function signOut(input: SyncConfig, session: SyncSession): Promise<void> {
  const response = await request(validateConfig(input), '/auth/v1/logout?scope=local', { method: 'POST' }, session);
  if (!response.ok && response.status !== 401) throw failure(response);
}

function assertSnapshot(snapshot: SyncSnapshot): void {
  if (!object(snapshot) || snapshot.formatVersion !== DATA_FORMAT_VERSION || !object(snapshot.stores)
    || !object(snapshot.files) || Object.keys(snapshot).some((k) => !['formatVersion', 'stores', 'files'].includes(k))) {
    throw new Error('同期データの形式が対応していません。');
  }
  for (const [name, rows] of Object.entries(snapshot.stores)) {
    if (!(DATA_STORES as string[]).includes(name) || !Array.isArray(rows) || rows.some((row) => !object(row))) {
      throw new Error('同期データの形式が対応していません。');
    }
    if (name === 'app_settings' && rows.some((row) => !['customFields', 'assetCategories'].includes(String(row.key)))) {
      throw new Error('接続設定やログイン情報は同期できません。');
    }
  }
  if (new TextEncoder().encode(JSON.stringify(snapshot)).byteLength > MAX_SNAPSHOT_BYTES) {
    throw new Error('文字データが同期上限の10MBを超えています。ZIPバックアップで保管してください。');
  }
}

function stateFrom(value: unknown): CloudState {
  if (!object(value) || !Number.isSafeInteger(value.revision) || Number(value.revision) < 1 || !object(value.snapshot)) {
    throw new Error('クラウドの保存データを確認できませんでした。');
  }
  assertSnapshot(value.snapshot as unknown as SyncSnapshot);
  return { revision: Number(value.revision), snapshot: value.snapshot as unknown as SyncSnapshot };
}

function assertRef(ref: FileRef, session: SyncSession): void {
  if (!HASH.test(ref.hash) || ref.path !== session.user.id + '/' + ref.hash || !Number.isSafeInteger(ref.size)
    || ref.size < 0 || ref.size > MAX_FILE_BYTES || typeof ref.mime !== 'string' || ref.mime.length > 255 || /[\r\n]/.test(ref.mime)) {
    throw new Error('ファイルの同期先または容量が不正です（上限50MB）。');
  }
}

async function assertBlob(ref: FileRef, blob: Blob): Promise<void> {
  if (blob.size !== ref.size) throw new Error('ファイルの容量が保存情報と一致しません。');
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  const hash = Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('');
  if (hash !== ref.hash) throw new Error('ファイルの内容が保存情報と一致しません。');
}

export function createTransport(input: SyncConfig, getSession: () => Promise<SyncSession>): CloudTransport {
  const config = validateConfig(input);
  const filePath = (ref: FileRef) => '/storage/v1/object/' + BUCKET + '/' + ref.path;
  async function downloadFile(ref: FileRef, session: SyncSession): Promise<Blob> {
    assertRef(ref, session);
    const response = await request(config, '/storage/v1/object/authenticated/' + BUCKET + '/' + ref.path, {}, session);
    if (!response.ok) throw failure(response);
    const blob = await response.blob();
    await assertBlob(ref, blob);
    return blob;
  }
  return {
    async read(known?: CloudState) {
      const session = await getSession(); assertSession(session);
      const ownerQuery = '&owner_id=eq.' + encodeURIComponent(session.user.id) + '&limit=1';
      if (known?.snapshot && Number.isSafeInteger(known.revision) && known.revision > 0) {
        assertSnapshot(known.snapshot);
        const revisionResponse = await request(config, '/rest/v1/cb_sync_state?select=revision' + ownerQuery, {}, session);
        if (!revisionResponse.ok) throw failure(revisionResponse);
        const revisions = await json(revisionResponse);
        if (!Array.isArray(revisions) || revisions.length > 1) throw new Error('クラウドの応答を確認できませんでした。');
        if (!revisions.length) return { revision: 0, snapshot: null };
        const current = revisions[0];
        if (!object(current) || !Number.isSafeInteger(current.revision) || Number(current.revision) < 1) {
          throw new Error('クラウドの保存データを確認できませんでした。');
        }
        if (current.revision === known.revision) return known;
      }
      const response = await request(config, '/rest/v1/cb_sync_state?select=revision,snapshot' + ownerQuery, {}, session);
      if (!response.ok) throw failure(response);
      const rows = await json(response);
      if (!Array.isArray(rows) || rows.length > 1) throw new Error('クラウドの応答を確認できませんでした。');
      return rows.length ? stateFrom(rows[0]) : { revision: 0, snapshot: null };
    },
    async write(expectedRevision, snapshot) {
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw new Error('同期の版番号が不正です。');
      assertSnapshot(snapshot);
      const session = await getSession(); assertSession(session);
      const response = await request(config, '/rest/v1/rpc/cb_sync_write', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ p_expected_revision: expectedRevision, p_snapshot: snapshot }),
      }, session);
      if (!response.ok) {
        // Never surface server error text: it may contain user data or credentials.
        let body: unknown; try { body = await response.json(); } catch { /* Generic failure below. */ }
        if (response.status === 409 || (object(body) && body.code === 'P0001' && body.message === 'CB_SYNC_CONFLICT')) throw new SyncConflict();
        throw failure(response);
      }
      return stateFrom(await json(response));
    },
    async upload(ref, blob) {
      const session = await getSession(); assertSession(session); assertRef(ref, session); await assertBlob(ref, blob);
      const response = await request(config, filePath(ref), {
        method: 'POST', headers: { 'Content-Type': ref.mime || 'application/octet-stream', 'x-upsert': 'false' }, body: blob,
      }, session);
      if (response.ok) return;
      let body: unknown; try { body = await response.json(); } catch { /* Generic failure below. */ }
      if (response.status === 409 || (object(body) && (body.error === 'Duplicate' || body.code === 'Duplicate' || String(body.statusCode) === '409'))) {
        await downloadFile(ref, session); // An immutable duplicate must contain the expected bytes.
        return;
      }
      throw failure(response);
    },
    async download(ref) { const session = await getSession(); assertSession(session); return downloadFile(ref, session); },
  };
}
