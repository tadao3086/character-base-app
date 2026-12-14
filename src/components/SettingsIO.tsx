import { Icon } from './Icon';
import { errMsg } from './ui';
import { useRef, useState } from 'react';
import { exportText, exportCsv, parseAny, buildImportPlan, applyImport, colorsToText, type PlanItem, type ImportAction } from '../lib/settingsIO';
import { listCharacters } from '../db/repo';
import { FIELD_MAP } from '../fields';
import { useQuery } from '../lib/hooks';
import { shareOrDownload } from '../lib/image';
import { Modal, copyText, useToast } from './ui';

function stamp() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}
const safe = (s: string) => s.replace(/[\\/:*?"<>|\s]/g, '_').slice(0, 40);

/** 書き出し・取り込みパネル（characterId を渡すとそのキャラ1人分） */
export function SettingsIOPanel({ characterId, characterName }: { characterId?: string; characterName?: string }) {
  const toast = useToast();
  const { data: chars } = useQuery(listCharacters);
  const [pick, setPick] = useState<string[] | null>(null); // null = 全キャラ
  const [paste, setPaste] = useState('');
  const [showPaste, setShowPaste] = useState(false);
  const [plan, setPlan] = useState<PlanItem[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const ids = characterId ? [characterId] : pick ?? undefined;
  const base = characterId ? safe(characterName ?? 'キャラ') : pick ? `${pick.length}人` : '全キャラ';
  const none = !characterId && pick !== null && pick.length === 0;

  const run = async (fn: () => Promise<void>) => {
    try { await fn(); } catch (e) { toast(errMsg(e), 'error'); }
  };
  const copy = (text: string, msg: string) => copyText(text).then((ok) => toast(ok ? msg : 'コピーできませんでした', ok ? 'ok' : 'error'));

  const load = async (text: string, filename = '') => {
    await run(async () => {
      const parsed = await parseAny(text, filename);
      setPlan(await buildImportPlan(parsed));
    });
  };

  return (
    <div className="io">
      <h3>書き出し</h3>
      {!characterId && (
        <div className="seg seg-wide" role="group" aria-label="対象">
          <button className={pick === null ? 'on' : ''} onClick={() => setPick(null)}>全キャラ（{chars?.length ?? 0}人）</button>
          <button className={pick !== null ? 'on' : ''} onClick={() => setPick(pick ?? [])}>キャラを選ぶ</button>
        </div>
      )}
      {!characterId && pick !== null && (
        <div className="chips pick-list">
          {(chars ?? []).map((c) => {
            const on = pick.includes(c.id);
            return <button key={c.id} className={'chip chip-click' + (on ? ' chip-on' : '')} onClick={() => setPick(on ? pick.filter((x) => x !== c.id) : [...pick, c.id])}>{on && <Icon n="check" size={14} />}{c.name}</button>;
          })}
        </div>
      )}
      <div className="row-wrap">
        <button className="btn" disabled={none} onClick={() => run(async () => copy(await exportText(ids), 'テキストをコピーしました'))}><Icon n="copy" size={16} />テキストをコピー</button>
        <button className="btn" disabled={none} onClick={() => run(async () => { const t = await exportText(ids); await shareOrDownload(new Blob([t], { type: 'text/plain' }), `キャラ設定_${base}_${stamp()}.txt`); })}><Icon n="download" size={16} />テキスト(.txt)</button>
        <button className="btn" disabled={none} onClick={() => run(async () => { const t = await exportCsv(ids); await shareOrDownload(new Blob([t], { type: 'text/csv' }), `キャラ設定_${base}_${stamp()}.csv`); })}><Icon n="download" size={16} />表(.csv)</button>
      </div>
      <p className="muted small">テキストはAIへの貼り付けやメモ向け、CSVはスプレッドシートで一覧編集する向けです。画像は含みません（画像ごと移すときは「バックアップ」）。</p>

      <h3>取り込み</h3>
      <div className="row-wrap">
        <button className="btn btn-primary" onClick={() => setShowPaste(!showPaste)}><Icon n="clipboard" size={16} />貼り付けて取り込む</button>
        <button className="btn" onClick={() => fileRef.current?.click()}><Icon n="upload" size={16} />ファイルから（.txt / .csv）</button>
      </div>
      <input ref={fileRef} type="file" accept=".txt,.md,.csv,text/plain,text/csv" hidden onChange={async (e) => {
        const f = e.target.files?.[0];
        if (f) await load(await f.text(), f.name);
        e.target.value = '';
      }} />
      {showPaste && (
        <div className="paste-box">
          <textarea rows={8} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={'ここに貼り付け\n例）\n=== キャラクター ===\n名前: わたし\n職業: マンガを読むのが好きな人'} />
          <button className="btn btn-primary" disabled={!paste.trim()} onClick={() => load(paste)}>内容を確認する</button>
        </div>
      )}
      <p className="muted small">取り込む前に、変わる項目を一覧で確認できます。空欄の項目は今の設定を残します。</p>

      {plan && <ImportPreview plan={plan} onClose={() => setPlan(null)} onDone={() => { setPlan(null); setPaste(''); setShowPaste(false); }} />}
    </div>
  );
}

function short(v: string, key: string) {
  const s = key === 'imageColors' ? colorsToText(v) : v;
  const one = s.replace(/\n/g, ' ⏎ ');
  return one.length > 60 ? one.slice(0, 60) + '…' : one || '（空）';
}

function ImportPreview({ plan: initial, onClose, onDone }: { plan: PlanItem[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [plan, setPlan] = useState(initial);
  const [allowNew, setAllowNew] = useState(true);
  const [allowLocked, setAllowLocked] = useState(false);
  const hasLocked = plan.some((p) => p.action === 'update' && p.changes.some((c) => c.locked));
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<number | null>(initial.length === 1 ? 0 : null);
  const hasNewFields = plan.some((p) => p.parsed.newFields.length);
  const active = plan.filter((p) => p.action !== 'skip');

  const setAction = (i: number, a: ImportAction) => setPlan(plan.map((p, j) => (j === i ? { ...p, action: a } : p)));

  const apply = async () => {
    setBusy(true);
    try {
      const r = await applyImport(plan, allowNew, allowLocked);
      toast(`取り込みました（新規 ${r.created}人・更新 ${r.updated}人・項目 ${r.fields}件）`);
      onDone();
    } catch (e) {
      toast(errMsg(e), 'error');
      setBusy(false);
    }
  };

  return (
    <Modal title={`取り込み内容の確認（${plan.length}人）`} onClose={() => !busy && onClose()}>
      <div className="import-list">
        {plan.map((p, i) => {
          const changes = allowNew ? p.changes : p.changes.filter((c) => !c.key.startsWith('__new:'));
          const asNew = p.action === 'new';
          const shown = asNew
            ? [
                ...[...p.parsed.values.entries()].map(([k, v]) => ({ key: k, label: FIELD_MAP[k]?.label ?? p.changes.find((c) => c.key === k)?.label ?? '独自項目', before: '', after: v })),
                ...(allowNew ? p.parsed.newFields.map((f) => ({ key: '__new:' + f.label, label: f.label + '（新しい独自項目）', before: '', after: f.value })) : []),
              ]
            : changes;
          return (
            <div key={i} className={'import-item' + (p.action === 'skip' ? ' skip' : '')}>
              <div className="import-head">
                <div>
                  <strong>{p.parsed.name || '（名前なし）'}</strong>
                  <div className="muted small">
                    {p.matchId ? `今いる「${p.matchName}」と一致（${p.matchBy === 'id' ? 'ID' : '同じ名前'}）` : '新しいキャラ'}
                    ・入力あり {p.parsed.values.size + p.parsed.newFields.length}項目
                  </div>
                </div>
                <select value={p.action} onChange={(e) => setAction(i, e.target.value as ImportAction)} aria-label="取り込み方">
                  {p.matchId && <option value="update">今のキャラを更新</option>}
                  <option value="new">新しいキャラとして追加</option>
                  <option value="skip">取り込まない</option>
                </select>
              </div>
              {p.action === 'update' && (
                <div className="small">
                  変わる項目 <strong>{changes.length}</strong>件・同じ内容 {p.unchanged}件
                  {p.parsed.tags.length > 0 && `・タグ追加：${p.parsed.tags.map((t) => '#' + t).join(' ')}`}
                </div>
              )}
              {p.action !== 'skip' && shown.length > 0 && (
                <>
                  <button className="btn btn-sm btn-ghost" onClick={() => setOpen(open === i ? null : i)}><Icon n={open === i ? 'chevron-down' : 'chevron-right'} size={16} />{open === i ? '内容を閉じる' : '内容を見る'}</button>
                  {open === i && (
                    <ul className="diff-list">
                      {shown.map((c) => (
                        <li key={c.key}>
                          <span className="diff-label">{c.label}{!asNew && 'locked' in c && !!c.locked && (allowLocked ? '（ロック中・更新する）' : '（🔒ロック中のため変更しません）')}</span>
                          {!asNew && c.before && <span className="diff-before">{short(c.before, c.key)}</span>}
                          <span className="diff-after">{!asNew && c.before ? '→ ' : ''}{short(c.after, c.key)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>
      {hasNewFields && (
        <label className="check">
          <input type="checkbox" checked={allowNew} onChange={(e) => setAllowNew(e.target.checked)} />
          アプリにない項目名は「独自の項目」として追加する
        </label>
      )}
      {hasLocked && (
        <label className="check">
          <input type="checkbox" checked={allowLocked} onChange={(e) => setAllowLocked(e.target.checked)} />
          ロック中の項目も更新する（変更前の内容は履歴に残ります）
        </label>
      )}
      <p className="muted small">空欄の項目は今の設定を残します。途中で失敗した場合は自動で取り消され、今のデータは変わりません。</p>
      <div className="row-end">
        <button className="btn" onClick={onClose} disabled={busy}>やめる</button>
        <button className="btn btn-primary" onClick={apply} disabled={busy || active.length === 0}>{busy ? '取り込み中…' : `${active.length}人分を取り込む`}</button>
      </div>
    </Modal>
  );
}
