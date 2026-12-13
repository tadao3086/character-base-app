// 保存状態のお知らせ（1.13.0〜）。表示のためだけの仕組みで、保存のしかたそのものは変えない。
// 入力欄などが「保存中・保存した・失敗した」を知らせ、詳細画面の上部にいつでも見える形で出す。
import { useSyncExternalStore } from 'react';
import { withReconnect } from '../db/db';

export type SaveKind = 'idle' | 'saving' | 'saved' | 'error';
export interface SaveStatus {
  kind: SaveKind;
  /** 何を保存したか（例：「性格」） */
  label?: string;
  /** 最後に保存できた時刻 */
  savedAt?: number;
  /** 失敗したときの、分かりやすい日本語の説明 */
  message?: string;
  /** 失敗したときに「もう一度保存」で呼ぶ */
  retry?: () => void;
}

let state: SaveStatus = { kind: 'idle' };
let active = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function reportSaving(label?: string) {
  active++;
  // 失敗の表示は、別の保存が始まっても消さない（成功したときにだけ消す）
  if (state.kind !== 'error') state = { ...state, kind: 'saving', label };
  emit();
}

export function reportSaved(label?: string) {
  active = Math.max(0, active - 1);
  state = { kind: active ? 'saving' : 'saved', label, savedAt: Date.now() };
  emit();
}

export function reportSaveError(label: string | undefined, message: string, retry?: () => void) {
  active = Math.max(0, active - 1);
  state = { kind: 'error', label, savedAt: state.savedAt, message, retry };
  emit();
}

/** 保存の処理を包んで、状態を知らせる（中身の処理はそのまま） */
export async function trackSave<T>(label: string | undefined, fn: () => Promise<T>, onErrorMessage: (e: unknown) => string): Promise<T> {
  reportSaving(label);
  try {
    // 保存場所との接続が切れていたら、つなぎ直して1回だけやり直す
    const r = await withReconnect(fn);
    reportSaved(label);
    return r;
  } catch (e) {
    reportSaveError(label, onErrorMessage(e));
    throw e;
  }
}

export function useSaveStatus(): SaveStatus {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state);
}
