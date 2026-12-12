import { Icon } from './Icon';
import { useMemo, useState } from 'react';
import type { Character, Tag } from '../db/types';
import { ensureTag } from '../db/repo';
import { useInView, useThumbUrl } from '../lib/hooks';
import { go } from '../lib/router';

// ---------- 画像サムネイル（画面に入ってから読み込む） ----------
export function Thumb({ assetId, alt = '', className = '', ratio, contain }: { assetId?: string; alt?: string; className?: string; ratio?: number; contain?: boolean }) {
  const [ref, inView] = useInView<HTMLDivElement>();
  const url = useThumbUrl(inView ? assetId : undefined);
  return (
    <div ref={ref} className={'thumb ' + className} style={ratio ? { aspectRatio: String(ratio) } : undefined}>
      {assetId && url ? (
        <img src={url} alt={alt} loading="lazy" decoding="async" style={{ objectFit: contain ? 'contain' : 'cover' }} />
      ) : (
        <div className="thumb-ph">{assetId ? '' : <Icon n="user" size={30} />}</div>
      )}
    </div>
  );
}

// ---------- タグ ----------
export function TagChips({ ids, tags, onClick }: { ids: string[]; tags: Tag[]; onClick?: (t: Tag) => void }) {
  const map = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);
  const list = ids.map((id) => map.get(id)).filter(Boolean) as Tag[];
  if (!list.length) return null;
  return (
    <div className="chips">
      {list.map((t) => (
        <span key={t.id} className={'chip' + (onClick ? ' chip-click' : '')} onClick={onClick ? (e) => { e.stopPropagation(); onClick(t); } : undefined}>
          #{t.name}
        </span>
      ))}
    </div>
  );
}

export function TagEditor({ ids, tags, onChange }: { ids: string[]; tags: Tag[]; onChange: (ids: string[]) => void }) {
  const [text, setText] = useState('');
  const map = new Map(tags.map((t) => [t.id, t]));
  const suggestions = text.trim()
    ? tags.filter((t) => t.name.includes(text.trim().replace(/^#/, '')) && !ids.includes(t.id)).slice(0, 6)
    : [];
  const add = async (name: string) => {
    const n = name.trim().replace(/^#/, '');
    if (!n) return;
    const tag = await ensureTag(n);
    if (!ids.includes(tag.id)) onChange([...ids, tag.id]);
    setText('');
  };
  return (
    <div className="tag-editor">
      <div className="chips">
        {ids.map((id) => map.get(id)).filter(Boolean).map((t) => (
          <span key={t!.id} className="chip chip-edit">
            #{t!.name}
            <button aria-label={t!.name + 'を外す'} onClick={() => onChange(ids.filter((x) => x !== t!.id))}><Icon n="x" size={14} /></button>
          </span>
        ))}
      </div>
      <div className="tag-input-row">
        <input
          value={text}
          placeholder="タグを入力して追加"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ',' || e.key === '、') && !e.nativeEvent.isComposing) {
              e.preventDefault();
              add(text);
            }
          }}
        />
        <button className="btn btn-sm" onClick={() => add(text)} disabled={!text.trim()}>追加</button>
      </div>
      {suggestions.length > 0 && (
        <div className="chips">
          {suggestions.map((t) => (
            <button key={t.id} className="chip chip-click" onClick={() => add(t.name)}><Icon n="plus" size={14} />#{t.name}</button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- キャラクターカード ----------
export interface CharSummary {
  character: Character;
  filledCount: number;
  subtitle?: string; // 所属作品、なければキャッチコピー
  works?: string[];
}

export function setupLabel(filled: number): { label: string; cls: string } {
  if (filled === 0) return { label: 'まだ白紙', cls: 'lv0' };
  if (filled < 8) return { label: `設定 ${filled}項目`, cls: 'lv1' };
  if (filled < 25) return { label: `設定 ${filled}項目`, cls: 'lv2' };
  return { label: `設定 ${filled}項目`, cls: 'lv3' };
}

export function CharacterCard({ s, tags }: { s: CharSummary; tags: Tag[] }) {
  const c = s.character;
  const st = setupLabel(s.filledCount);
  return (
    <button className="char-card" onClick={() => go('/characters/' + c.id)}>
      <Thumb assetId={c.mainAssetId} alt={c.name} className="char-card-img" />
      {c.favorite && <span className="fav-badge" aria-label="お気に入り"><Icon n="star" size={14} fill /></span>}
      <div className="char-card-body">
        <div className="char-card-name">{c.name}</div>
        {s.subtitle && <div className="char-card-sub">{s.subtitle}</div>}
        <TagChips ids={c.tagIds.slice(0, 3)} tags={tags} />
        <span className={'setup ' + st.cls}>{st.label}</span>
      </div>
    </button>
  );
}

export function CharacterRow({ s, tags }: { s: CharSummary; tags: Tag[] }) {
  const c = s.character;
  const st = setupLabel(s.filledCount);
  return (
    <button className="char-row" onClick={() => go('/characters/' + c.id)}>
      <Thumb assetId={c.mainAssetId} alt={c.name} className="char-row-img" />
      <div className="char-row-body">
        <div className="char-card-name">
          {c.favorite && <span className="star"><Icon n="star" size={14} fill /> </span>}
          {c.name}
        </div>
        {s.subtitle && <div className="char-card-sub">{s.subtitle}</div>}
        <TagChips ids={c.tagIds.slice(0, 4)} tags={tags} />
      </div>
      <span className={'setup ' + st.cls}>{st.label}</span>
    </button>
  );
}

export function ViewToggle({ mode, onChange }: { mode: 'card' | 'list'; onChange: (m: 'card' | 'list') => void }) {
  return (
    <div className="seg" role="group" aria-label="表示切り替え">
      <button className={mode === 'card' ? 'on' : ''} onClick={() => onChange('card')} aria-label="カード表示" title="カード表示（画像を大きく）"><Icon n="grid" size={17} /></button>
      <button className={mode === 'list' ? 'on' : ''} onClick={() => onChange('list')} aria-label="一覧表示" title="リスト表示（名前を一覧で）"><Icon n="list" size={17} /></button>
    </div>
  );
}

/** 読み込み中のカード（灰色のカードの形）。0件とは見分けられるように、文言も添える */
export function CardSkeleton({ count = 6, mode = 'card' }: { count?: number; mode?: 'card' | 'list' }) {
  return (
    <div className="skeleton-wrap" role="status" aria-live="polite">
      <div className="loading-line"><span className="spin" aria-hidden />キャラクターを読み込み中…</div>
      <div className={mode === 'card' ? 'card-grid' : 'row-list'} aria-hidden>
        {Array.from({ length: count }, (_, i) =>
          mode === 'card' ? (
            <div key={i} className="char-card sk-card"><div className="sk sk-img" /><div className="char-card-body"><div className="sk sk-line w70" /><div className="sk sk-line w45" /></div></div>
          ) : (
            <div key={i} className="char-row sk-card"><div className="sk sk-avatar" /><div className="char-row-body"><div className="sk sk-line w45" /><div className="sk sk-line w70" /></div></div>
          ))}
      </div>
    </div>
  );
}

/** 読み込みに失敗したとき（真っ白のままにしない） */
export function LoadError({ message }: { message: string }) {
  return (
    <div className="load-error" role="alert">
      <Icon n="alert" size={20} />
      <div><strong>読み込めませんでした</strong><span>{message}</span></div>
      <button className="btn btn-sm" onClick={() => location.reload()}><Icon n="refresh" size={16} />再読み込み</button>
    </div>
  );
}
