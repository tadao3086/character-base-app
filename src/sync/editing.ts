const pending = new Set<symbol>();

/** A pending or failed auto-save must never be rebased by an incoming snapshot. */
export function holdPendingEdit(): () => void {
  const token = Symbol();
  pending.add(token);
  return () => { pending.delete(token); };
}
export function hasPendingEdits(): boolean {
  if (pending.size) return true;
  if (typeof document === 'undefined') return false;
  const element = document.activeElement;
  if (!element) return false;
  if (element instanceof HTMLElement && element.isContentEditable) return true;
  if (element instanceof HTMLTextAreaElement) return !element.readOnly && !element.disabled;
  return element instanceof HTMLInputElement && !element.readOnly && !element.disabled
    && !['button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'range', 'color'].includes(element.type);
}
export class EditingInProgress extends Error {}
