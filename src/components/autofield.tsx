import { Icon } from './Icon';
import { useEffect, useRef, useState } from 'react';
import { useToast, errMsg } from './ui';
import { holdPendingEdit } from '../sync/editing';
import { reportSaving, reportSaved, reportSaveError } from '../lib/saveStatus';
import { withReconnect } from '../db/db';

/** 汎用の自動保存入力欄（入力が止まったら保存・離れたら保存） */
export function AutoField({ label, value, onSave, multiline, placeholder, type = 'text' }: {
  label: string; value: string; onSave: (v: string) => Promise<void>; multiline?: boolean; placeholder?: string; type?: string;
}) {
  const toast = useToast();
  const [text, setText] = useState(value);
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const pending = useRef<string | null>(null);
  const releaseEdit = useRef<(() => void) | null>(null);
  const saving = useRef(0);
  const last = useRef(value);
  const timer = useRef<number>();
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current && pending.current === null) { setText(value); last.current = value; }
  }, [value]);
  const flush = async () => {
    window.clearTimeout(timer.current);
    const v = pending.current;
    if (v === null) return;
    pending.current = null;
    if (v === last.current) { if (!saving.current) { releaseEdit.current?.(); releaseEdit.current = null; } return; }
    saving.current++;
    setState('saving');
    reportSaving(label);
    try {
      // 保存場所との接続が切れていたら、つなぎ直して1回だけやり直す
      await withReconnect(() => onSave(v));
      last.current = v;
      setState('saved');
      reportSaved(label);
    } catch (e) {
      if (pending.current === null) pending.current = v;
      setState('error');
      reportSaveError(label, errMsg(e), () => flushRef.current());
      toast(`「${label}」を保存できませんでした：${errMsg(e)}`, 'error');
    } finally {
      saving.current--;
      if (!saving.current && pending.current === null) { releaseEdit.current?.(); releaseEdit.current = null; }
    }
  };
  const flushRef = useRef(flush);
  flushRef.current = flush;
  useEffect(() => () => { flushRef.current(); }, []);
  useEffect(() => {
    const h = (e: Event) => { if (e.type === 'pagehide' || document.visibilityState === 'hidden') flushRef.current(); };
    window.addEventListener('pagehide', h);
    document.addEventListener('visibilitychange', h);
    return () => { window.removeEventListener('pagehide', h); document.removeEventListener('visibilitychange', h); };
  }, []);
  const change = (v: string) => {
    setText(v);
    pending.current = v;
    releaseEdit.current ??= holdPendingEdit();
    setState('idle');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 700);
  };
  const common = {
    value: text,
    placeholder,
    'aria-label': label,
    onFocus: () => (focused.current = true),
    onBlur: () => { focused.current = false; flush(); },
  };
  return (
    <div className={'field' + (text.trim() ? ' filled' : '')}>
      <div className="field-label-row">
        <span className="field-label">{label}</span>
        {state === 'saving' && <span className="save-mark">保存中…</span>}
        {state === 'saved' && <span className="save-mark ok"><Icon n="check" size={13} />保存済み</span>}
        {state === 'error' && <span className="save-mark err"><Icon n="alert" size={13} />未保存</span>}
      </div>
      {multiline ? (
        <textarea rows={3} {...common} onChange={(e) => change(e.target.value)} />
      ) : (
        <input type={type} {...common} onChange={(e) => change(e.target.value)} />
      )}
    </div>
  );
}
