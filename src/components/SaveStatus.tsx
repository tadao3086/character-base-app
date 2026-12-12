// 保存状態の常設表示（1.13.0〜）。トーストが消えたあとでも、最後にどうなったかを確かめられる。
import { useEffect, useState } from 'react';
import { useSaveStatus } from '../lib/saveStatus';
import { Icon } from './Icon';

const hm = (t?: number) => {
  if (!t) return '';
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** 1行の小さな表示（タブの横・下に置く） */
export function SaveStatusLine() {
  const s = useSaveStatus();
  // 「保存しました」の時刻は、ページを開いた後の保存だけ出す
  const [since] = useState(() => Date.now());
  const fresh = s.savedAt && s.savedAt >= since;
  if (s.kind === 'saving') return <span className="save-status saving" role="status"><span className="spin" aria-hidden />保存中…</span>;
  if (s.kind === 'error') return <span className="save-status error" role="status"><Icon n="alert" size={15} />保存に失敗しました</span>;
  if (s.kind === 'saved' && fresh) return <span className="save-status ok" role="status"><Icon n="check" size={15} />保存しました（{s.label ? s.label + '・' : ''}{hm(s.savedAt)}）</span>;
  return <span className="save-status idle"><Icon n="save" size={15} />入力すると自動で保存されます</span>;
}

/** 失敗したときだけ出る、次にすることが分かる説明 */
export function SaveErrorBox() {
  const s = useSaveStatus();
  const [retrying, setRetrying] = useState(false);
  // 結果が届いたら（失敗が続いたときも）ボタンを戻す
  useEffect(() => { setRetrying(false); }, [s]);
  useEffect(() => {
    if (!retrying) return;
    const t = window.setTimeout(() => setRetrying(false), 5000);
    return () => window.clearTimeout(t);
  }, [retrying]);
  if (s.kind !== 'error') return null;
  return (
    <div className="save-error" role="alert">
      <Icon n="alert" size={20} />
      <div className="save-error-body">
        <strong>{s.label ? `「${s.label}」を保存できませんでした` : '保存できませんでした'}</strong>
        <span>{s.message}</span>
        {s.savedAt && <span className="muted small">最後に保存できたのは {hm(s.savedAt)} です。</span>}
      </div>
      {s.retry && (
        <button className="btn btn-sm btn-primary" disabled={retrying} onClick={() => { setRetrying(true); s.retry?.(); }}>
          <Icon n="refresh" size={16} />{retrying ? '保存しています…' : 'もう一度保存'}
        </button>
      )}
    </div>
  );
}
