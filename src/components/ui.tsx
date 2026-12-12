import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';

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
                {t.kind === 'ok' ? <Icon n="check" size={16} /> : t.kind === 'error' ? <Icon n="alert" size={16} /> : <Icon n="info" size={16} />}
                <span>{t.text}</span>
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
            <button className="icon-btn" onClick={onClose} aria-label="閉じる"><Icon n="x" size={20} /></button>
          </div>
        )}
        <div className="modal-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

// ---------- 小物 ----------
export function Empty({ icon = 'sparkle', title, children }: { icon?: string; title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon"><Icon n={icon} size={34} /></div>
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
          <span className="chev"><Icon n={open ? 'chevron-down' : 'chevron-right'} size={16} /></span>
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
      aria-label={label ? undefined : 'コピー'} title={label ? undefined : 'この内容をコピー'}
    >
      <Icon n="copy" size={16} />{label}
    </button>
  );
}

/** エラーを分かりやすい日本語に（英語の技術的なメッセージはそのまま出さない） */
export function errMsg(e: unknown): string {
  const err = e as Error & { name?: string };
  const m = String(err?.message ?? e ?? '');
  if (err?.name === 'QuotaExceededError' || /quota|QuotaExceeded|disk space/i.test(m)) {
    return '端末の保存容量が足りません。いらない画像を削除するか、「設定」でバックアップを保存してから整理してください。';
  }
  if (err?.name === 'InvalidStateError' || /database connection is closing|transaction|IDBDatabase|connection/i.test(m)) {
    return '端末の保存場所に一時的につながりませんでした。入力した文字は画面に残っています。「もう一度保存」を押すか、念のため文字をコピーしてから画面を再読み込みしてください。';
  }
  if (err?.name === 'NotAllowedError' || /permission|not allowed/i.test(m)) {
    return 'ブラウザに操作を止められました。もう一度ボタンを押してみてください。';
  }
  if (/failed to fetch|network|load failed/i.test(m)) {
    return '通信できませんでした。電波のよい所で、もう一度お試しください。';
  }
  // アプリが自分で出した日本語の説明は、そのまま使う
  if (/[\u3040-\u30ff\u4e00-\u9fff]/.test(m)) return m;
  return 'うまくいきませんでした。もう一度お試しください。何度も続くときは、画面を再読み込みしてください。';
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

// ---------- 「…」メニュー（ふだん使わない管理の操作をしまう。1.14.0〜） ----------
export interface MenuItem { label: string; icon?: string; onClick: () => void; danger?: boolean; disabled?: boolean; hint?: string }
export function MoreMenu({ items, label = 'その他の操作', compact, align }: { items: (MenuItem | 'divider')[]; label?: string; compact?: boolean; align?: 'right' }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', outside);
    window.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', outside); window.removeEventListener('keydown', esc); };
  }, [open]);
  return (
    <div className={'more-menu' + (open ? ' open' : '')} ref={box}>
      {compact ? (
        <button type="button" className={'icon-btn more-menu-icon' + (open ? ' on' : '')} aria-haspopup="menu" aria-expanded={open} aria-label={label} title={label} onClick={() => setOpen(!open)}>
          <Icon n="more" size={18} />
        </button>
      ) : (
        <button className={'btn btn-sm more-menu-btn' + (open ? ' on' : '')} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} title={label}>
          <Icon n="more" size={18} /><span>{label}</span>
        </button>
      )}
      {open && <div className="more-menu-back" onClick={() => setOpen(false)} aria-hidden />}
      {open && (
        <div className={'more-menu-list' + (align === 'right' ? ' right' : '')} role="menu" aria-label={label}>
          {items.map((it, i) => it === 'divider' ? <div key={i} className="more-menu-divider" role="separator" /> : (
            <button key={i} role="menuitem" className={'more-menu-item' + (it.danger ? ' danger' : '')} disabled={it.disabled} onClick={() => { setOpen(false); it.onClick(); }}>
              {it.icon && <Icon n={it.icon} size={18} />}
              <span><span className="more-menu-label">{it.label}</span>{it.hint && <small>{it.hint}</small>}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
