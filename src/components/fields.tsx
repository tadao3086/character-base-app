import { Icon } from './Icon';
import { useEffect, useRef, useState } from 'react';
import type { CharacterSetting, CustomFieldDef, SettingStatus, Scope } from '../db/types';
import { BASE_SCOPE } from '../db/types';
import type { FieldDef } from '../fields';
import { LINE_COPY_FIELDS } from '../fields';
import { saveSettingValue, addHistory, setSettingMeta } from '../db/repo';
import { CopyButton, Modal, copyText, useToast, errMsg } from './ui';
import { holdPendingEdit } from '../sync/editing';
import { reportSaving, reportSaved, reportSaveError } from '../lib/saveStatus';

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

/**
 * 1項目の入力欄。入力が止まったら自動保存（入力途中の内容を失わない）。
 * 編集を終えた（別の所をタップした）ときに変更履歴を1件残す。
 */
export function FieldInput({ characterId, def, setting, scope = BASE_SCOPE, baseValue }: {
  characterId: string; def: FieldDef; setting?: CharacterSetting;
  /** 派生デザイン・世界線のとき：その範囲 */
  scope?: Scope;
  /** 派生デザイン・世界線のとき：下敷きになる基本設定の値 */
  baseValue?: string;
}) {
  const toast = useToast();
  const isOverride = !!(scope.variantId || scope.worldId);
  const value = setting?.value ?? '';
  const status = setting?.status ?? 'confirmed';
  const locked = !isOverride && !!setting?.locked && !!value.trim();
  const [text, setText] = useState(value);
  const [state, setState] = useState<SaveState>('idle');
  const [unlocked, setUnlocked] = useState(false);
  const [askUnlock, setAskUnlock] = useState(false);
  const timer = useRef<number>();
  const pending = useRef<string | null>(null);
  const releaseEdit = useRef<(() => void) | null>(null);
  const saving = useRef(0);
  const lastSaved = useRef(value);
  const focused = useRef(false);
  const sessionStart = useRef<string | null>(null);
  const sessionStatus = useRef<SettingStatus | undefined>(undefined);
  const reason = useRef({ reason: '', related: '' });
  const inputRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const editable = !locked || unlocked;
  const statusRef = useRef(status);
  statusRef.current = status;

  // 他の場所で更新された値を反映（入力中は上書きしない）
  useEffect(() => {
    if (!focused.current && pending.current === null) {
      setText(value);
      lastSaved.current = value;
    }
  }, [value]);

  const flush = async () => {
    window.clearTimeout(timer.current);
    const v = pending.current;
    if (v === null) return;
    pending.current = null;
    if (v === lastSaved.current) { if (!saving.current) { releaseEdit.current?.(); releaseEdit.current = null; } return; }
    saving.current++;
    setState('saving');
    reportSaving(def.label);
    try {
      await saveSettingValue(characterId, def.key, v, scope);
      lastSaved.current = v;
      setState('saved');
      reportSaved(def.label);
    } catch (e) {
      if (pending.current === null) pending.current = v;
      setState('error');
      reportSaveError(def.label, errMsg(e), () => flushRef.current());
      toast(`「${def.label}」を保存できませんでした：${errMsg(e)}`, 'error');
    } finally {
      saving.current--;
      if (!saving.current && pending.current === null) { releaseEdit.current?.(); releaseEdit.current = null; }
    }
  };

  /** 編集の区切り：保存して、変わっていれば履歴を1件残す */
  const finish = async () => {
    await flush();
    const start = sessionStart.current;
    sessionStart.current = null;
    if (start !== null && start !== lastSaved.current) {
      try {
        await addHistory({
          characterId, variantId: scope.variantId, worldId: scope.worldId, fieldKey: def.key, before: start, after: lastSaved.current,
          beforeStatus: start.trim() ? sessionStatus.current : undefined,
          afterStatus: lastSaved.current.trim() ? (start.trim() ? sessionStatus.current : 'confirmed') : undefined,
          reason: reason.current.reason, relatedNote: reason.current.related,
        });
      } catch {
        /* 履歴が残せなくても値は保存済み */
      }
    }
    reason.current = { reason: '', related: '' };
    if (locked) setUnlocked(false);
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => () => { finishRef.current(); }, []); // 画面を離れるときも保存
  // アプリを閉じる・切り替えるときも、入力途中の内容を保存
  useEffect(() => {
    // ここでは保存だけ（履歴は編集を終えたときに残す）
    const h = (e: Event) => { if (e.type === 'pagehide' || document.visibilityState === 'hidden') flushRef.current(); };
    window.addEventListener('pagehide', h);
    document.addEventListener('visibilitychange', h);
    return () => { window.removeEventListener('pagehide', h); document.removeEventListener('visibilitychange', h); };
  }, []);

  const begin = () => {
    if (sessionStart.current === null) {
      sessionStart.current = lastSaved.current;
      sessionStatus.current = statusRef.current;
    }
  };

  const onChange = (v: string) => {
    if (!editable) return;
    begin();
    setText(v);
    pending.current = v;
    releaseEdit.current ??= holdPendingEdit();
    setState('idle');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 700);
  };

  const requestEdit = () => {
    if (locked && !unlocked) setAskUnlock(true);
  };

  const common = {
    ref: inputRef,
    value: text,
    readOnly: !editable,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(e.target.value),
    onFocus: () => { focused.current = true; requestEdit(); },
    onBlur: () => { focused.current = false; finish(); },
    placeholder: isOverride ? (baseValue?.trim() ? (def.type === 'colors' ? '' : baseValue) : '（基本設定も未設定）') : def.placeholder ?? '',
    'aria-label': def.label,
  };

  const resetToBase = async () => {
    begin();
    pending.current = '';
    releaseEdit.current ??= holdPendingEdit();
    setText('');
    await finish();
    toast(`「${def.label}」を基本設定に戻しました`);
  };

  const toggleStatus = async () => {
    const next: SettingStatus = status === 'confirmed' ? 'draft' : 'confirmed';
    const r = await setSettingMeta(characterId, def.key, { status: next });
    if (r) {
      await addHistory({ characterId, fieldKey: def.key, before: value, after: value, beforeStatus: status, afterStatus: next, reason: '状態を変更', relatedNote: '' });
      toast(next === 'draft' ? `「${def.label}」を仮設定にしました` : `「${def.label}」を確定にしました`);
    }
  };
  const toggleLock = async () => {
    await setSettingMeta(characterId, def.key, { locked: !setting?.locked });
    toast(setting?.locked ? `「${def.label}」のロックを外しました` : `「${def.label}」をロックしました`);
  };

  const filled = !!text.trim();
  return (
    <div className={'field' + (filled ? ' filled' : '') + (status === 'draft' && filled && !isOverride ? ' draft' : '') + (locked ? ' locked' : '') + (isOverride ? ' override' + (filled ? ' changed' : '') : '')}>
      <div className="field-label-row">
        <span className="field-label">{def.label}</span>
        {isOverride ? (
          filled ? (
            <>
              <span className="status-chip changed">{scope.worldId ? 'この世界線で変更' : 'この版で変更'}</span>
              <button type="button" className="btn btn-sm btn-ghost reset-base" onClick={resetToBase}>基本に戻す</button>
            </>
          ) : <span className="status-chip unset">基本のまま</span>
        ) : filled && value.trim() ? (
          <button type="button" className={'status-chip ' + status} onClick={toggleStatus} disabled={locked} title={locked ? 'ロック中は変更できません' : 'タップで確定／仮設定を切り替え'}>
            {status === 'draft' ? '仮設定' : '確定'}
          </button>
        ) : !filled ? <span className="status-chip unset">未設定</span> : null}
        {!isOverride && filled && value.trim() && status === 'confirmed' && (
          <button type="button" className={'lock-btn' + (setting?.locked ? ' on' : '')} onClick={toggleLock} aria-label={setting?.locked ? 'ロックを外す' : 'ロックする'} title={setting?.locked ? 'ロック中（タップで解除）' : 'ロックする'}>
            <Icon n={setting?.locked ? 'lock' : 'unlock'} size={16} />
          </button>
        )}
        <SaveMark state={state} />
        {text.trim() && def.type !== 'colors' && <CopyButton text={text} small label="" />}
      </div>
      {isOverride && def.type === 'colors' && !filled && baseValue?.trim() && (
        <div className="base-colors">基本：{parseColors(baseValue).map((c, i) => <span key={i}><i style={{ background: c.hex }} />{c.hex}{c.name && ' ' + c.name}</span>)}</div>
      )}
      {def.type === 'colors' ? (
        <>
          <ColorsInput value={text} disabled={!editable} onChange={(v) => onChange(v)} onCommit={() => { begin(); finish(); }} />
          {locked && !unlocked && <button className="btn btn-sm" onClick={() => setAskUnlock(true)}><Icon n="lock" size={16} />ロック中・編集する</button>}
        </>
      ) : def.type === 'textarea' ? (
        <AutoTextarea {...common} />
      ) : (
        <input {...common} />
      )}
      {locked && !unlocked && def.type !== 'colors' && <div className="lock-note" onClick={() => setAskUnlock(true)}><Icon n="lock" size={13} />確定・ロック中（タップで編集）</div>}
      {LINE_COPY_FIELDS.has(def.key) && text.includes('\n') && <LineCopyList text={text} />}
      {askUnlock && (
        <UnlockDialog
          label={def.label}
          onCancel={() => { setAskUnlock(false); inputRef.current?.blur(); }}
          onOk={(r) => {
            reason.current = r;
            setUnlocked(true);
            setAskUnlock(false);
            setTimeout(() => inputRef.current?.focus(), 50);
          }}
        />
      )}
    </div>
  );
}

function UnlockDialog({ label, onOk, onCancel }: { label: string; onOk: (r: { reason: string; related: string }) => void; onCancel: () => void }) {
  const [reason, setReason] = useState('');
  const [related, setRelated] = useState('');
  return (
    <Modal title="ロック中の設定を変更しますか？" onClose={onCancel} small>
      <p className="confirm-body">「{label}」は確定・ロックされた設定です。変更すると、今の内容は履歴に残ります。</p>
      <label className="field">
        <span className="field-label">変更理由（任意）</span>
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="例：第3話の展開に合わせて" />
      </label>
      <label className="field">
        <span className="field-label">関連する作品・出来事（任意）</span>
        <input value={related} onChange={(e) => setRelated(e.target.value)} placeholder="例：本編 第3話" />
      </label>
      <div className="row-end">
        <button className="btn" onClick={onCancel}>やめる</button>
        <button className="btn btn-primary" onClick={() => onOk({ reason, related })}>変更する</button>
      </div>
    </Modal>
  );
}

function SaveMark({ state }: { state: SaveState }) {
  if (state === 'saving') return <span className="save-mark">保存中…</span>;
  if (state === 'saved') return <span className="save-mark ok"><Icon n="check" size={13} />保存済み</span>;
  if (state === 'error') return <span className="save-mark err"><Icon n="alert" size={13} />未保存</span>;
  return null;
}

function AutoTextarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(600, Math.max(44, el.scrollHeight + 2)) + 'px';
  }, [props.value]);
  return <textarea ref={ref} rows={1} {...props} />;
}

function LineCopyList({ text }: { text: string }) {
  const toast = useToast();
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  return (
    <ul className="line-copy">
      {lines.map((l, i) => (
        <li key={i}>
          <span>{l}</span>
          <button className="btn btn-sm btn-ghost" onClick={async () => toast((await copyText(l)) ? 'コピーしました' : 'コピーできませんでした')} aria-label="この行をコピー"><Icon n="copy" size={16} /></button>
        </li>
      ))}
    </ul>
  );
}

// ---------- イメージカラー ----------
interface ColorItem { hex: string; name: string }
export function parseColors(v: string): ColorItem[] {
  if (!v) return [];
  try {
    const arr = JSON.parse(v);
    if (Array.isArray(arr)) return arr.filter((x) => x && typeof x.hex === 'string');
  } catch {
    /* 文字で書かれていた場合 */
  }
  return [];
}

function ColorsInput({ value, onChange, onCommit, disabled }: { value: string; onChange: (v: string) => void; onCommit: () => void; disabled?: boolean }) {
  const toast = useToast();
  const items = parseColors(value);
  const set = (next: ColorItem[], commit = false) => {
    onChange(next.length ? JSON.stringify(next) : '');
    if (commit) setTimeout(onCommit, 0);
  };
  return (
    <fieldset className="colors" disabled={disabled}>
      {items.map((c, i) => (
        <div key={i} className="color-row">
          <input type="color" value={c.hex} onChange={(e) => set(items.map((x, j) => (j === i ? { ...x, hex: e.target.value.toUpperCase() } : x)))} onBlur={onCommit} aria-label="色を選ぶ" />
          <button className="color-hex" onClick={async () => toast((await copyText(c.hex)) ? c.hex + ' をコピーしました' : 'コピーできませんでした')} title="カラーコードをコピー">
            {c.hex} <Icon n="copy" size={14} />
          </button>
          <input className="color-name" value={c.name} placeholder="用途（髪・目など）" onChange={(e) => set(items.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} onBlur={onCommit} />
          <button className="icon-btn" aria-label="この色を削除" onClick={() => set(items.filter((_, j) => j !== i), true)}><Icon n="x" size={18} /></button>
        </div>
      ))}
      <button className="btn btn-sm" onClick={() => set([...items, { hex: '#9B8EC4', name: '' }], true)}><Icon n="plus" size={16} />色を追加</button>
    </fieldset>
  );
}

export function customToDef(c: CustomFieldDef): FieldDef {
  return { key: c.key, label: c.label, type: c.multiline ? 'textarea' : 'text' };
}
