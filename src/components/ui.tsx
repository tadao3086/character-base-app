import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

// ---------- トースト（保存成功・失敗のお知らせ） ----------
type ToastKind = 'ok' | 'error' | 'info';
interface ToastItem { id: number; kind: ToastKind; text: string }
const ToastCtx = createContext<(text: string, kind?: ToastKind) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

// ---------- 確認ダイアログ ----------
interface ConfirmOpts { title: string; body?: ReactNode; ok?: string; cancel?: string; danger?: boolean }
const ConfirmCtx = createContext<(o: ConfirmOpts) => Promise<boolean>>(async () => false);
export const useConfirm = () => useContext(ConfirmCtx);

export function UIProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirm, setConfirm] = useState<(ConfirmOpts & { resolve: (v: boolean) => void }) | null>(null);
  const seq = useRef(0);

  const toast = useCallback((text: string, kind: ToastKind = 'ok') => {
    const id = ++seq.current;
    setToasts((t) => [...t.slice(-1), { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 2600);
  }, []);
  const ask = useCallback((o: ConfirmOpts) => new Promise<boolean>((resolve) => setConfirm({ ...o, resolve })), []);
  const close = (v: boolean) => {
    confirm?.resolve(v);
    setConfirm(null);
  };

  return (
    <ToastCtx.Provider value={toast}>
      <ConfirmCtx.Provider value={ask}>
        {children}
        {createPortal(
          <div className="toasts" role="status" aria-live="polite">
            {toasts.map((t) => (
              <div key={t.id} className={'toast toast-' + t.kind}>
                {t.kind === 'ok' ? '✓ ' : t.kind === 'error' ? '⚠ ' : ''}
                {t.text}
              </div>
            ))}
          </div>,
          document.body,
        )}
        {confirm && (
          <Modal onClose={() => close(false)} title={confirm.title} small>
            {confirm.body && <div className="confirm-body">{confirm.body}</div>}
            <div className="row-end">
              <button className="btn" onClick={() => close(false)}>{confirm.cancel ?? 'やめる'}</button>
              <button className={'btn ' + (confirm.danger ? 'btn-danger' : 'btn-primary')} onClick={() => close(true)} autoFocus>
                {confirm.ok ?? 'OK'}
              </button>
            </div>
          </Modal>
        )}
      </ConfirmCtx.Provider>
    </ToastCtx.Provider>
  );
}

// ---------- モーダル ----------
export function Modal({ title, children, onClose, small, wide, bare }: { title?: ReactNode; children: ReactNode; onClose: () => void; small?: boolean; wide?: boolean; bare?: boolean }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', h);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return createPortal(
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (small ? ' modal-small' : '') + (wide ? ' modal-wide' : '') + (bare ? ' modal-bare' : '')} role="dialog" aria-modal="true">
        {title !== undefined && (
          <div className="modal-head">
            <h2>{title}</h2>
            <button className="icon-btn" onClick={onClose} aria-label="閉じる">✕</button>
          </div>
        )}
        <div className="modal-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

// ---------- 小物 ----------
export function Empty({ icon = '✦', title, children }: { icon?: string; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon}</div>
      <div className="empty-title">{title}</div>
      {children && <div className="empty-body">{children}</div>}
    </div>
  );
}

export function Collapsible({ title, children, defaultOpen = true, right }: { title: ReactNode; children: ReactNode; defaultOpen?: boolean; right?: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={'collapse' + (open ? ' open' : '')}>
      <div className="collapse-head">
        <button className="collapse-toggle" onClick={() => setOpen(!open)} aria-expanded={open}>
          <span className="chev">{open ? '▾' : '▸'}</span>
          <span>{title}</span>
        </button>
        {right}
      </div>
      {open && <div className="collapse-body">{children}</div>}
    </section>
  );
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // 古い環境向け
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export function CopyButton({ text, label = 'コピー', small }: { text: string; label?: string; small?: boolean }) {
  const toast = useToast();
  return (
    <button
      type="button"
      className={'btn btn-ghost' + (small ? ' btn-sm' : '')}
      onClick={async () => toast((await copyText(text)) ? 'コピーしました' : 'コピーできませんでした', 'ok')}
    >
      ⧉ {label}
    </button>
  );
}

/** エラーを分かりやすい日本語に */
export function errMsg(e: unknown): string {
  const err = e as Error & { name?: string };
  const m = String(err?.message ?? e);
  if (err?.name === 'QuotaExceededError' || /quota|QuotaExceeded|disk space/i.test(m)) {
    return '端末の保存容量が足りません。いらない画像を削除するか、バックアップを書き出してから整理してください。';
  }
  if (err?.name === 'InvalidStateError' || /database connection is closing|transaction/i.test(m)) {
    return 'データベースが一時的に使えませんでした。画面を再読み込みしてください。';
  }
  return m;
}

export function formatDate(t?: number, withTime = true): string {
  if (!t) return '—';
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  const s = `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())}`;
  return withTime ? `${s} ${p(d.getHours())}:${p(d.getMinutes())}` : s;
}

export function timeAgo(t: number): string {
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 60) return 'たった今';
  if (s < 3600) return Math.floor(s / 60) + '分前';
  if (s < 86400) return Math.floor(s / 3600) + '時間前';
  if (s < 86400 * 30) return Math.floor(s / 86400) + '日前';
  return formatDate(t, false);
}
