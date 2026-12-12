import { Icon } from './Icon';
import { errMsg } from './ui';
// 設定：MANGA MASTER BASE とつないで、ほかの端末（iPhone ⇄ PC）へ送る・受け取る
import { useEffect, useState } from 'react';
import { exportAll } from '../backup/backup';
import { formatBytes } from '../lib/image';
import { formatDate, useConfirm, useToast } from './ui';
import {
  fetchBackup, groupItems, hello, listBox, loadLink, parseLinkPaste, removeGroup, saveLink, sendBackup, thisDevice,
  type BoxGroup, type MmbLink,
} from '../sync/mmbLink';

export function MmbDevicePanel({ onReceived }: { onReceived: (file: File) => Promise<void> }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [link, setLink] = useState<MmbLink | null>(loadLink);
  const [paste, setPaste] = useState('');
  const [busy, setBusy] = useState('');
  const [progress, setProgress] = useState('');
  const [groups, setGroups] = useState<BoxGroup[] | null>(null);
  const [error, setError] = useState('');
  const me = thisDevice();

  const reload = async (l = link) => {
    if (!l) return;
    setError('');
    try {
      setGroups(groupItems(await listBox(l), me.id));
    } catch (e) {
      setError(errMsg(e));
    }
  };
  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link?.code]);

  const connect = async () => {
    const p = parseLinkPaste(paste);
    if (!p) {
      toast('連携コードの形がちがいます。MANGA MASTER BASE でコピーした文を、そのまま貼ってください。', 'error');
      return;
    }
    setBusy('connect');
    try {
      const h = await hello(p);
      const l = { ...p, name: h.name };
      saveLink(l);
      setLink(l);
      setPaste('');
      toast('つながりました');
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy('');
    }
  };

  const send = async () => {
    if (!link) return;
    setBusy('send');
    try {
      setProgress('まとめています…');
      const { blob } = await exportAll();
      const name = `${me.name}の全データ（${new Date().toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}）`;
      await sendBackup(link, blob, name, (d, t) => setProgress(`送っています… ${d}/${t}`));
      toast(`送りました（${formatBytes(blob.size)}）。もう一方の端末で「受け取る」を押してください`);
      await reload();
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy('');
      setProgress('');
    }
  };

  const receive = async (g: BoxGroup) => {
    if (!link) return;
    setBusy('recv:' + g.batch);
    try {
      const file = await fetchBackup(link, g);
      await onReceived(file);
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy('');
    }
  };

  const drop = async (g: BoxGroup) => {
    if (!link) return;
    if (!(await confirm({ title: g.mine ? '送ったものを取り消しますか？' : '受け渡し箱から消しますか？', body: '箱から消すだけです。この端末のデータは変わりません。', ok: '消す', danger: true }))) return;
    await removeGroup(link, g);
    await reload();
  };

  const unlink = async () => {
    if (!(await confirm({ title: 'つなぐのをやめますか？', body: 'この端末から連携コードを消します。この端末のデータは変わりません。また使うときは、MANGA MASTER BASE でコードを作って貼り直してください。', ok: 'やめる', danger: true }))) return;
    saveLink(null);
    setLink(null);
    setGroups(null);
  };

  const incoming = (groups ?? []).filter((g) => !g.mine);
  const outgoing = (groups ?? []).filter((g) => g.mine);

  return (
    <section className="card-section">
      <h2>ほかの端末へ送る・受け取る</h2>
      {!link ? (
        <>
          <p className="muted small">
            iPhone と PC など、もう一方の端末へ全データを送れます。自分の MANGA MASTER BASE の受け渡し箱（一時置き場）を通して運びます。
          </p>
          <ol className="small">
            <li>MANGA MASTER BASE の「設定」→「CHARACTER BASEとの連携」で、連携コードを作ってコピー</li>
            <li>下に貼って「つなぐ」（端末ごとに1回）</li>
          </ol>
          <p className="small"><b>MANGA MASTER BASE とつなぐ</b></p>
          <textarea rows={3} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="https://…/link/mmbl_…" aria-label="連携コード" />
          <div className="row-wrap">
            <button className="btn btn-primary" onClick={connect} disabled={!!busy || !paste.trim()}>{busy === 'connect' ? '確かめています…' : 'つなぐ'}</button>
          </div>
          <p className="muted small">連携コードは、この端末の中にだけ保存します。人に見せないでください。</p>
          <p className="muted small">※ つなげるのは、自分専用の MANGA MASTER BASE（しっかりコース）だけです。ログインなしの手軽コースでは、下の「バックアップ」の書き出し・復元で運んでください。</p>
        </>
      ) : (
        <>
          <p className="muted small">
            つながっています（{link.base.replace(/^https?:\/\//, '')}）。送ったものは、受け取らなくても7日で自動で消えます。受け取るときは、バックアップの復元と同じ画面で中身を確かめてから入れます。
          </p>
          <div className="row-wrap">
            <button className="btn btn-primary" onClick={send} disabled={!!busy}>{busy === 'send' ? progress || '送っています…' : <><Icon n="upload" size={16} />この端末の全データを送る</>}</button>
            <button className="btn" onClick={() => reload()} disabled={!!busy}><Icon n="refresh" size={16} />届いたものを確かめる</button>
          </div>
          {error && <p className="small" style={{ color: 'var(--danger)' }}>{error}</p>}
          <h3 className="small">届いたもの</h3>
          {groups === null ? (
            <p className="muted small">確かめています…</p>
          ) : incoming.length === 0 ? (
            <p className="muted small">まだ届いていません。もう一方の端末で「この端末の全データを送る」を押してください。</p>
          ) : (
            <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gap: 10 }}>
              {incoming.map((g) => (
                <li key={g.batch} className="kv">
                  <span>
                    {g.name}
                    <br />
                    <span className="muted small">{g.deviceName}から・{formatDate(Date.parse(g.createdAt))}・{formatBytes(Math.round(g.size * 0.75))}{g.complete ? '' : '・まだ届いている途中'}</span>
                  </span>
                  <span className="row-wrap">
                    <button className="btn btn-primary" onClick={() => receive(g)} disabled={!!busy || !g.complete}>{busy === 'recv:' + g.batch ? '受け取っています…' : '受け取る'}</button>
                    <button className="btn" onClick={() => drop(g)} disabled={!!busy}>消す</button>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {outgoing.length > 0 && (
            <>
              <h3 className="small">この端末から送ったもの（まだ受け取られていない）</h3>
              <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gap: 10 }}>
                {outgoing.map((g) => (
                  <li key={g.batch} className="kv">
                    <span>{g.name}</span>
                    <button className="btn" onClick={() => drop(g)} disabled={!!busy}>取り消す</button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <div className="row-wrap">
            <button className="btn" onClick={unlink} disabled={!!busy}>つなぐのをやめる</button>
          </div>
        </>
      )}
    </section>
  );
}
