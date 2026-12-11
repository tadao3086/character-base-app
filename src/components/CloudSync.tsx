import { useEffect, useState, useSyncExternalStore, type FormEvent } from 'react';
import { connect, disconnect, enableSync, getConnection, getSyncStatus, pauseSync, subscribeSync, syncHostAllowed, syncNow } from '../sync/engine';
import { exportRecovery } from '../sync/local';
import { shareOrDownload } from '../lib/image';
import { formatDate, useConfirm, useToast } from './ui';

const phaseLabels = { off: '停止中', idle: '次の同期を待っています', syncing: '同期中…', synced: '同期済み', conflict: '内容の確認が必要です', error: '同期を再試行できます' };

export function CloudSyncPanel() {
  const state = useSyncExternalStore(subscribeSync, getSyncStatus);
  const [connection, setConnection] = useState<Awaited<ReturnType<typeof getConnection>>>();
  const [url, setUrl] = useState('');
  const [publicKey, setPublicKey] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();
  const confirm = useConfirm();
  const allowed = syncHostAllowed(location.hostname);
  useEffect(() => {
    let alive = true;
    getConnection().then((value) => {
      if (!alive) return;
      setConnection(value);
      if (value.config) { setUrl(value.config.url); setPublicKey(value.config.publicKey); }
      if (value.email) setEmail(value.email);
    }).catch(() => { if (alive) setError('同期設定を読み込めませんでした。端末の保存容量をご確認ください。'); });
    return () => { alive = false; };
  }, [state.phase]);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true); setError('');
    try { await fn(); setConnection(await getConnection()); }
    catch (e) { setError(e instanceof Error ? e.message : '処理を完了できませんでした。'); }
    finally { setBusy(false); }
  };
  const login = (event: FormEvent) => {
    event.preventDefault();
    void act(async () => {
      try { await connect({ url, publicKey }, email.trim(), password); }
      finally { setPassword(''); }
      toast('ログインしました。まだデータは送信していません。');
    });
  };
  const resolve = async (choice: 'local' | 'cloud') => {
    if (!await confirm({
      title: choice === 'local' ? 'この端末の内容を使いますか？' : 'クラウドの内容を使いますか？',
      body: '選んだ側の全データを同期します。端末の復旧用コピーとクラウドの直近の履歴を残してから反映します。先に下のボタンから復旧用コピーを保存できます。',
      ok: 'この内容で同期',
    })) return;
    await act(() => syncNow(choice));
  };
  const recovery = () => act(async () => {
    const { blob, filename } = await exportRecovery();
    await shareOrDownload(blob, filename);
  });
  return (
    <section className="card-section cloud-sync" aria-labelledby="cloud-sync-title">
      <h2 id="cloud-sync-title">iPhone・PCの自動同期</h2>
      <p className="muted small">同じアカウントでログインすると、キャラ・作品・画像などを自分用のクラウドに保存して同期します。端末の保存データも残ります。</p>
      {!allowed ? <p className="sync-message">お試し版ではクラウド同期を使いません。本番のアプリで設定してください。</p> : <>
        <div className="kv" role="status" aria-live="polite"><span>同期状態</span><strong>{phaseLabels[state.phase]}</strong></div>
        {state.lastSyncedAt ? <p className="muted small">最終同期：{formatDate(state.lastSyncedAt)}</p> : null}
        {state.message ? <p className="sync-message">{state.message}</p> : null}
        {!connection?.signedIn ? <form className="sync-form" onSubmit={login}>
          <details>
            <summary>初回の同期先設定</summary>
            <p className="muted small">準備した自分用のSupabaseプロジェクトを指定します。秘密キーは入力しないでください。</p>
            <label>同期先URL<input name="sync-url" type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://プロジェクト名.supabase.co" required disabled={busy} autoComplete="off" /></label>
            <label>公開用接続キー<input name="sync-public-key" type="password" value={publicKey} onChange={(e) => setPublicKey(e.target.value)} required disabled={busy} autoComplete="off" spellCheck={false} /></label>
          </details>
          <label>メールアドレス<input name="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required disabled={busy} /></label>
          <label>パスワード<input name="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required disabled={busy} /></label>
          <button className="btn btn-primary" type="submit" disabled={busy || !url || !publicKey}>{busy ? '接続中…' : 'ログイン'}</button>
          <p className="muted small">ログインだけではデータは送信されません。初回の準備で作成したアカウントを使ってください。</p>
        </form> : <>
          <p className="small sync-account">ログイン中：{connection.email ?? '自分のアカウント'}</p>
          {!connection.enabled ? <>
            <label className="check sync-consent"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} disabled={busy} />この端末のキャラ・作品・画像を自分用クラウドに保存し、同じアカウントの端末と同期します。</label>
            <button className="btn btn-primary" disabled={busy || !consent} onClick={() => void act(enableSync)}>自動同期を開始</button>
          </> : <div className="row-wrap">
            <button className="btn btn-primary" disabled={busy || state.phase === 'syncing'} onClick={() => void act(() => syncNow())}>今すぐ同期</button>
            <button className="btn" disabled={busy} onClick={() => void act(pauseSync)}>自動同期を停止</button>
          </div>}
          {state.phase === 'conflict' ? <div className="sync-conflict" role="alert">
            <strong>両端末で異なる変更があります</strong>
            <p>どちらも消さずに同期を止めています。使う側の全データを選んでください。</p>
            <div className="row-wrap">
              <button className="btn" disabled={busy} onClick={() => void resolve('local')}>この端末の内容を使う</button>
              <button className="btn" disabled={busy} onClick={() => void resolve('cloud')}>クラウドの内容を使う</button>
            </div>
          </div> : null}
          <div className="row-wrap">
            <button className="btn" disabled={busy} onClick={() => void recovery()}>同期前の復旧用コピーを保存</button>
            <button className="btn btn-ghost" disabled={busy} onClick={() => void act(disconnect)}>ログアウト</button>
          </div>
        </>}
        {error ? <p className="sync-error" role="alert">{error}</p> : null}
      </>}
      <p className="muted small">アプリを開いたとき・前面に戻したとき・編集後に自動同期します。オフライン中は端末に保存し、再接続後に同期します。アプリを閉じたままの常時同期には対応しません。</p>
      <p className="muted small">無料枠には画像容量などの上限があり、利用が少ない期間は同期先が一時停止することがあります。ZIPバックアップも保管してください。</p>
    </section>
  );
}

export function SyncNotice() {
  const state = useSyncExternalStore(subscribeSync, getSyncStatus);
  if (state.phase !== 'conflict' && state.phase !== 'error') return null;
  return <div className="sync-notice" role="status">{state.phase === 'conflict' ? '同期する内容の確認が必要です。' : '同期できていません。端末への保存は続いています。'} <a href="#/settings">設定で確認</a></div>;
}
