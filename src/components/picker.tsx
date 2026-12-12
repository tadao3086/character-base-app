import { Icon } from './Icon';
import { useState } from 'react';
import { listAssets, addFiles, getAssetCategories } from '../db/repo';
import { useQuery } from '../lib/hooks';
import { Modal, useToast } from './ui';
import { Thumb } from './common';
import type { Character } from '../db/types';

/** 画像を選ぶ（新しく追加 or 素材ライブラリから・複数可） */
export function AssetPicker({ title, onPick, onClose, exclude = [], allowFiles }: {
  title: string; onPick: (ids: string[]) => Promise<void> | void; onClose: () => void; exclude?: string[]; allowFiles?: boolean;
}) {
  const toast = useToast();
  const { data: assets } = useQuery(() => listAssets());
  const { data: cats } = useQuery(getAssetCategories);
  const [sel, setSel] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const list = (assets ?? [])
    .filter((a) => (allowFiles || a.width > 0) && !exclude.includes(a.id))
    .filter((a) => !q.trim() || (a.name + a.category + a.memo).includes(q.trim()))
    .sort((a, b) => b.createdAt - a.createdAt);
  const done = async (ids: string[]) => {
    await onPick(ids);
    onClose();
  };
  return (
    <Modal title={title} onClose={onClose}>
      <div className="row-wrap">
        <label className="btn btn-primary">
          {busy ? '保存中…' : <><Icon n="plus" size={16} />新しく追加（複数可）</>}
          <input type="file" multiple accept={allowFiles ? undefined : 'image/*'} hidden onChange={async (e) => {
            const files = Array.from(e.target.files ?? []);
            if (!files.length) return;
            setBusy(true);
            try {
              const r = await addFiles(files, { category: cats?.includes('その他') ? 'その他' : (cats?.[0] ?? 'その他') });
              if (r.failed.length) toast(`${r.failed.length}件は保存できませんでした`, 'error');
              if (r.ok.length) await done(r.ok.map((a) => a.id));
            } finally { setBusy(false); }
          }} />
        </label>
      </div>
      <p className="muted small">または、素材ライブラリから選んでください（複数選べます）。</p>
      <div className="searchbox small"><span className="search-icon"><Icon n="search" size={18} /></span><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="素材名・カテゴリーで絞り込み" /></div>
      <div className="asset-grid picker-grid">
        {list.slice(0, 90).map((a) => {
          const on = sel.includes(a.id);
          return (
            <button key={a.id} className={'asset-btn' + (on ? ' picked' : '')} onClick={() => setSel(on ? sel.filter((x) => x !== a.id) : [...sel, a.id])} aria-label={a.name}>
              {a.width ? <Thumb assetId={a.id} alt={a.name} contain /> : <div className="thumb file-ph"><span>{a.name.slice(0, 6)}</span></div>}
              {on && <span className="pick-check"><Icon n="check" size={14} /></span>}
            </button>
          );
        })}
      </div>
      {list.length === 0 && <div className="muted small pad">選べる素材がありません</div>}
      <div className="row-end sticky-actions">
        <button className="btn" onClick={onClose}>やめる</button>
        <button className="btn btn-primary" disabled={!sel.length} onClick={() => done(sel)}>{sel.length}件を選ぶ</button>
      </div>
    </Modal>
  );
}

/** キャラを複数選ぶチップ */
export function CharChips({ chars, value, onChange }: { chars: Character[]; value: string[]; onChange: (ids: string[]) => void }) {
  if (!chars.length) return <div className="muted small">キャラがまだいません</div>;
  return (
    <div className="chips">
      {[...chars].sort((a, b) => a.name.localeCompare(b.name, 'ja')).map((c) => {
        const on = value.includes(c.id);
        return <button key={c.id} className={'chip chip-click' + (on ? ' chip-on' : '')} onClick={() => onChange(on ? value.filter((x) => x !== c.id) : [...value, c.id])}>{on && <Icon n="check" size={14} />}{c.name}</button>;
      })}
    </div>
  );
}

export function Stars({ value, onChange, size = 'md' }: { value: number; onChange?: (v: number) => void; size?: 'sm' | 'md' }) {
  return (
    <span className={'stars ' + size} role={onChange ? 'radiogroup' : undefined} aria-label={`評価 ${value}`}>
      {[1, 2, 3, 4, 5].map((n) => (
        onChange
          ? <button key={n} className={n <= value ? 'on' : ''} aria-label={`★${n}`} onClick={() => onChange(n === value ? 0 : n)}><Icon n="star" size={22} fill={n <= value} /></button>
          : <span key={n} className={n <= value ? 'on' : ''}><Icon n="star" size={12} fill={n <= value} /></span>
      ))}
    </span>
  );
}
