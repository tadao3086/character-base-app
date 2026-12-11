import { subscribe } from '../db/db';
import { createTransport, refreshSession, signIn, signOut, validateConfig } from './cloud';
import { applyLocal, captureLocal, saveRecovery } from './local';
import { mergeSnapshots, snapshotsEqual, validateSnapshot } from './merge';
import type { CloudTransport, LocalCapture, SyncConfig, SyncSession, SyncSnapshot, SyncStatus } from './types';
import { deviceDB, readDevice as readState, updateDevice } from './device';
import { EditingInProgress, hasPendingEdits } from './editing';
const listeners = new Set<() => void>();
let status: SyncStatus = { phase: 'off' };
export const subscribeSync = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const getSyncStatus = () => status;
function publish(next: SyncStatus) { status = next; listeners.forEach((fn) => fn()); }

/** Preview deployments must never connect to the personal production cloud. */
export function syncHostAllowed(hostname: string): boolean {
  // 配布版では Supabase の自動同期を使わない（端末の移動は MANGA MASTER BASE の受け渡し箱か、バックアップZIPで）。手元の確認用だけ
  return hostname === 'localhost' || hostname === '127.0.0.1';
}
function assertHost() {
  if (!syncHostAllowed(location.hostname)) throw new Error('お試し版ではクラウド同期を使えません。本番のアプリで設定してください。');
}
function binding(config: SyncConfig, session: SyncSession) { return `${config.url}|${session.user.id}`; }
export async function getConnection() {
  const state = await readState();
  return { config: state.config, email: state.session?.user.email, signedIn: !!state.session, enabled: state.enabled, bound: !!state.binding };
}

export async function connect(config: SyncConfig, email: string, password: string) {
  assertHost();
  const state = await readState();
  if (state.enabled) throw new Error('同期を停止してから接続先を変更してください。');
  const normalized = validateConfig(config);
  const session = await signIn(normalized, email, password);
  if (state.binding && state.binding !== binding(normalized, session)) {
    await signOut(normalized, session).catch(() => {});
    throw new Error('この端末は別の同期先に紐付いています。データの混在を防ぐため、以前と同じアカウントでログインしてください。');
  }
  if (!await updateDevice(state.epoch, (current) => ({ ...current, config: normalized, session, enabled: false, epoch: crypto.randomUUID() }))) {
    await signOut(normalized, session).catch(() => {});
    throw new Error('別の画面で同期設定が変更されたため、ログインを取り消しました。');
  }
  publish({ phase: 'off', lastSyncedAt: state.lastSyncedAt });
}

/** Explicit initial opt-in: signing in alone never uploads character data. */
export async function enableSync() {
  assertHost();
  const state = await readState();
  if (!state.config || !state.session) throw new Error('先にログインしてください。');
  await saveRecovery(await captureLocal(state.session.user.id));
  const identity = binding(state.config, state.session);
  if (!await updateDevice(state.epoch, (current) => ({ ...current, binding: identity, enabled: true, epoch: crypto.randomUUID() }))) {
    throw new Error('別の画面で同期設定が変更されたため、開始を取り消しました。');
  }
  await syncNow();
}
export async function pauseSync() {
  await updateDevice(null, (state) => ({ ...state, enabled: false, epoch: crypto.randomUUID() }));
  const state = await readState();
  publish({ phase: 'off', lastSyncedAt: state.lastSyncedAt });
}
export async function disconnect() {
  let state = await readState();
  await updateDevice(null, (current) => { state = current; return { ...current, session: undefined, enabled: false, epoch: crypto.randomUUID() }; });
  publish({ phase: 'off', lastSyncedAt: state.lastSyncedAt });
  if (state.config && state.session) await signOut(state.config, state.session).catch(() => {});
}

export interface CyclePorts {
  userId: string;
  base: SyncSnapshot | null;
  remoteRevision?: number;
  transport: CloudTransport;
  capture: () => Promise<LocalCapture>;
  recover: (capture: LocalCapture) => Promise<void>;
  apply: (expected: LocalCapture, next: SyncSnapshot, blobs: Map<string, Blob>) => Promise<boolean>;
  assertActive: () => Promise<void>;
}
export class LocalChanged extends Error {}
export class ConflictingChanges extends Error {
  constructor(public conflicts: { store: string; id: string }[]) { super('同じデータが別々に変更されています。'); }
}
function fileRefs(snapshot: SyncSnapshot) {
  return Object.values(snapshot.files).flatMap((f) => f.thumb ? [f.original, f.thumb] : [f.original]);
}
function ownedSnapshot(snapshot: SyncSnapshot, userId: string) {
  validateSnapshot(snapshot);
  if (fileRefs(snapshot).some((f) => !f.path.startsWith(userId + '/'))) throw new Error('画像の所有者が一致しません。同期を停止しました。');
}
async function verifyBlob(blob: Blob, ref: { hash: string; size: number }): Promise<void> {
  const bytes = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  const hash = [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (hash !== ref.hash || blob.size !== ref.size) throw new Error('画像の内容を確認できませんでした。元データは変更していません。');
}

/** Network work happens before the local transaction; the apply operation checks for intervening edits. */
export async function runSyncCycle(p: CyclePorts, resolution?: 'local' | 'cloud'): Promise<{ snapshot: SyncSnapshot; revision: number }> {
  await p.assertActive();
  const local = await p.capture();
  ownedSnapshot(local.snapshot, p.userId);
  const known = p.base && p.remoteRevision ? { snapshot: p.base, revision: p.remoteRevision } : undefined;
  const remote = await p.transport.read(known);
  if (remote.snapshot) ownedSnapshot(remote.snapshot, p.userId);
  let next: SyncSnapshot;
  if (resolution === 'cloud' && !remote.snapshot) throw new Error('クラウドのデータがありません。');
  if (resolution === 'local' || !remote.snapshot) next = local.snapshot;
  else if (resolution === 'cloud') next = remote.snapshot;
  else {
    const result = mergeSnapshots(p.base, local.snapshot, remote.snapshot);
    if (!result.snapshot) throw new ConflictingChanges(result.conflicts);
    next = result.snapshot;
  }
  ownedSnapshot(next, p.userId);
  // Store a complete local recovery copy before either side can be replaced.
  if (!snapshotsEqual(next, local.snapshot) || resolution) await p.recover(local);
  const remotePaths = new Set(remote.snapshot ? fileRefs(remote.snapshot).map((f) => f.path) : []);
  for (const ref of fileRefs(next)) {
    if (remotePaths.has(ref.path)) continue;
    await p.assertActive();
    const blob = local.blobs.get(ref.path);
    if (!blob) throw new Error('同期する元画像が見つかりません。同期を停止しました。');
    await verifyBlob(blob, ref);
    await p.transport.upload(ref, blob);
  }
  const blobs = new Map<string, Blob>();
  for (const ref of fileRefs(next)) {
    await p.assertActive();
    const blob = local.blobs.get(ref.path) ?? await p.transport.download(ref);
    await verifyBlob(blob, ref);
    blobs.set(ref.path, blob);
  }
  await p.assertActive();
  if (!snapshotsEqual((await p.capture()).snapshot, local.snapshot)) throw new LocalChanged();
  const committed = !snapshotsEqual(next, remote.snapshot) ? await p.transport.write(remote.revision, next) : remote;
  await p.assertActive();
  if (!await p.apply(local, next, blobs)) throw new LocalChanged();
  return { snapshot: next, revision: committed.revision };
}

let refreshing: Promise<SyncSession> | null = null;
async function activeSession(epoch: string): Promise<SyncSession> {
  const state = await readState();
  if (!state.enabled || state.epoch !== epoch || !state.session || !state.config) throw new Error('同期は停止されています。');
  if (state.session.expires_at > Date.now() / 1000 + 90) return state.session;
  if (!refreshing) refreshing = refreshSession(state.config, state.session).then(async (session) => {
    if (!await updateDevice(epoch, (current) => ({ ...current, session }))) throw new Error('同期は停止されています。');
    return session;
  }).finally(() => { refreshing = null; });
  return refreshing;
}
let running = false;
let applying = false;
async function withLease(fn: () => Promise<void>) {
  const db = await deviceDB();
  const token = crypto.randomUUID();
  const tx = db.transaction('private', 'readwrite');
  const lease = await tx.store.get('lease') as { token: string; until: number } | undefined;
  if (lease && lease.until > Date.now()) { await tx.done; return; }
  await tx.store.put({ token, until: Date.now() + 120000 }, 'lease');
  await tx.done;
  const renewLease = async () => {
    const t = db.transaction('private', 'readwrite');
    if ((await t.store.get('lease'))?.token === token) await t.store.put({ token, until: Date.now() + 120000 }, 'lease');
    await t.done;
  };
  const renew = setInterval(() => { void renewLease().catch(() => {}); }, 20000);
  try { await fn(); } finally {
    clearInterval(renew);
    const t = db.transaction('private', 'readwrite');
    if ((await t.store.get('lease'))?.token === token) await t.store.delete('lease');
    await t.done;
  }
}
export async function syncNow(resolution?: 'local' | 'cloud') {
  if (running) return;
  running = true;
  try {
    assertHost();
    await withLease(async () => {
      const state = await readState();
      if (!state.enabled || !state.config || !state.session) return;
      if (!navigator.onLine) throw new Error('オフラインです。接続が戻ると自動で再開します。');
      publish({ phase: 'syncing', lastSyncedAt: state.lastSyncedAt });
      const assertActive = async () => {
        if (hasPendingEdits()) throw new EditingInProgress();
        await activeSession(state.epoch);
      };
      const result = await runSyncCycle({
        userId: state.session.user.id, base: state.base, remoteRevision: state.remoteRevision,
        transport: createTransport(state.config, () => activeSession(state.epoch)),
        capture: () => captureLocal(state.session!.user.id), recover: saveRecovery, assertActive,
        apply: async (...args) => { applying = true; try { return await applyLocal(...args, () => !hasPendingEdits()); } finally { applying = false; } },
      }, resolution);
      const current = await readState();
      if (current.epoch !== state.epoch || !current.enabled) return;
      const lastSyncedAt = Date.now();
      if (!await updateDevice(state.epoch, (latest) => ({ ...latest, base: result.snapshot, remoteRevision: result.revision, lastSyncedAt }))) return;
      publish({ phase: 'synced', lastSyncedAt });
    });
  } catch (error) {
    const current = await readState().catch(() => null);
    if (!current) {
      publish({ phase: 'error', message: '同期設定を保存できませんでした。端末の保存容量を確認してください。' });
      return;
    }
    if (!current.enabled) return;
    if (error instanceof EditingInProgress) publish({ phase: 'idle', message: '入力の保存が終わってから同期します。', lastSyncedAt: current.lastSyncedAt });
    else if (error instanceof ConflictingChanges) publish({ phase: 'conflict', conflicts: error.conflicts, lastSyncedAt: current.lastSyncedAt, message: '両方の内容を保護したまま同期を止めています。設定で使う内容を選んでください。' });
    else if (error instanceof LocalChanged || (error as Error).name === 'SyncConflict') {
      publish({ phase: 'idle', message: '同期中に変更がありました。次回、自動で確認し直します。', lastSyncedAt: current.lastSyncedAt });
    } else publish({ phase: 'error', message: error instanceof Error ? error.message : '同期できませんでした。端末のデータは残っています。', lastSyncedAt: current.lastSyncedAt });
  } finally { running = false; }
}

let users = 0;
let cleanup: (() => void) | undefined;
export function startSyncWatcher(): () => void {
  users++;
  if (users === 1) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const request = () => {
      if (applying || status.phase === 'conflict' || !syncHostAllowed(location.hostname)) return;
      clearTimeout(timer);
      timer = setTimeout(() => { void syncNow(); }, 1800);
    };
    const visible = () => { if (document.visibilityState === 'visible') request(); };
    const unsubscribe = subscribe(request);
    window.addEventListener('online', request);
    document.addEventListener('visibilitychange', visible);
    document.addEventListener('focusout', request);
    const poll = setInterval(visible, 60000);
    void readState().then((s) => {
      publish({ phase: s.enabled ? 'idle' : 'off', lastSyncedAt: s.lastSyncedAt });
      if (s.enabled) request();
    }).catch(() => publish({ phase: 'error', message: '同期設定を読み込めませんでした。端末内の作品データはそのまま使えます。' }));
    cleanup = () => { clearTimeout(timer); clearInterval(poll); unsubscribe(); window.removeEventListener('online', request); document.removeEventListener('visibilitychange', visible); document.removeEventListener('focusout', request); };
  }
  return () => { if (--users === 0) cleanup?.(); };
}
