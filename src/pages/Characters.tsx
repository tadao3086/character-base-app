import { Icon } from '../components/Icon';
import { errMsg } from '../components/ui';
import { useState } from 'react';
import { useQuery } from '../lib/hooks';
import { searchAll, sortChars, type SortKey } from '../lib/search';
import { CharacterCard, CharacterRow, ViewToggle, CardSkeleton, LoadError } from '../components/common';
import { Empty, useToast } from '../components/ui';
import { go, back } from '../lib/router';
import { createCharacter } from '../db/repo';
import { useViewMode } from './Home';

const SORT_LABEL: Record<SortKey, string> = { updated: '最近更新した順', created: '登録順（新しい順）', name: '名前順', favorite: 'お気に入りを先に' };

/** 検索（いつも見える）＋ 絞り込み・並べ替え・表示（ふだんは畳んでおく） */
export function FilterBar({ q, setQ, sort, setSort, fav, setFav, tagIds, setTagIds, allTags, extra, action }: {
  q: string; setQ: (v: string) => void; sort: SortKey; setSort: (v: SortKey) => void; fav: boolean; setFav: (v: boolean) => void;
  tagIds: string[]; setTagIds: (v: string[]) => void; allTags: { id: string; name: string }[];
  /** 畳んだ中に入れるもの（表示の切り替えなど） */
  extra?: React.ReactNode;
  /** 検索欄の横に置くボタン（新規登録など） */
  action?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const nActive = (fav ? 1 : 0) + tagIds.length + (sort !== 'updated' ? 1 : 0);
  const tagName = (id: string) => allTags.find((t) => t.id === id)?.name ?? '';
  return (
    <div className="filterbar">
      <div className="filter-top">
        <div className="searchbox small">
          <span className="search-icon"><Icon n="search" size={18} /></span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="名前・設定・タグで絞り込み" aria-label="名前・設定・タグで絞り込み（スペースで複数条件）" />
        </div>
        <button className={'btn filter-toggle' + (open || nActive ? ' on' : '')} aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon n="filter" size={16} /><span className="filter-toggle-label">絞り込み・並べ替え</span>{nActive > 0 && <span className="tab-badge">{nActive}</span>}
          <Icon n={open ? 'chevron-down' : 'chevron-right'} size={14} className="filter-chev" />
        </button>
        {action}
      </div>
      {!open && nActive > 0 && (
        <div className="chips active-filters">
          {sort !== 'updated' && <button className="chip chip-click chip-on" onClick={() => setSort('updated')} aria-label="並べ替えを元に戻す">{SORT_LABEL[sort]}<Icon n="x" size={13} /></button>}
          {fav && <button className="chip chip-click chip-on" onClick={() => setFav(false)} aria-label="お気に入りの絞り込みを外す"><Icon n="star" size={13} fill />お気に入りだけ<Icon n="x" size={13} /></button>}
          {tagIds.map((id) => <button key={id} className="chip chip-click chip-on" onClick={() => setTagIds(tagIds.filter((x) => x !== id))} aria-label={`タグ「${tagName(id)}」の絞り込みを外す`}>#{tagName(id)}<Icon n="x" size={13} /></button>)}
        </div>
      )}
      {open && (
        <div className="filter-panel">
          <div className="filter-line">
            <span className="filter-label">並び順</span>
            <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="並べ替え">
              {(Object.keys(SORT_LABEL) as SortKey[]).map((k) => <option key={k} value={k}>{SORT_LABEL[k]}</option>)}
            </select>
          </div>
          <div className="filter-line">
            <span className="filter-label">絞り込み</span>
            <button className={'btn btn-sm' + (fav ? ' btn-fav' : '')} onClick={() => setFav(!fav)} aria-pressed={fav}><Icon n="star" size={16} fill={fav} />お気に入りだけ</button>
          </div>
          {allTags.length > 0 && (
            <div className="filter-line top">
              <span className="filter-label">タグ</span>
              <div className="chips">
                {allTags.map((t) => {
                  const on = tagIds.includes(t.id);
                  return (
                    <button key={t.id} className={'chip chip-click' + (on ? ' chip-on' : '')} aria-pressed={on} onClick={() => setTagIds(on ? tagIds.filter((x) => x !== t.id) : [...tagIds, t.id])}>
                      {on && <Icon n="check" size={13} />}#{t.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {extra && <div className="filter-line"><span className="filter-label">表示</span>{extra}</div>}
          {nActive > 0 && <button className="btn btn-sm btn-ghost filter-reset" onClick={() => { setSort('updated'); setFav(false); setTagIds([]); }}>条件をすべて外す</button>}
        </div>
      )}
    </div>
  );
}

export function CharactersPage({ query }: { query: URLSearchParams }) {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<SortKey>('updated');
  const [fav, setFav] = useState(false);
  const [tagIds, setTagIds] = useState<string[]>(query.get('tag') ? [query.get('tag')!] : []);
  const [mode, setMode] = useViewMode('cb-chars-view');
  const { data, error } = useQuery(() => searchAll({ q, tagIds, favoriteOnly: fav }), [q, tagIds.join(','), fav]);
  const list = sortChars(data?.chars ?? [], sort);
  const tags = data?.tags ?? [];
  const filtered = q || fav || tagIds.length;

  return (
    <div className="page">
      <header className="page-head">
        <h1 className="page-title">キャラクター <span className="count">{data ? list.length + '人' : ''}</span></h1>
      </header>
      <FilterBar q={q} setQ={setQ} sort={sort} setSort={setSort} fav={fav} setFav={setFav} tagIds={tagIds} setTagIds={setTagIds} allTags={tags}
        extra={<ViewToggle mode={mode} onChange={setMode} />}
        action={<button className="btn btn-primary new-btn" onClick={() => go('/characters/new')}><Icon n="plus" size={16} />新規登録</button>} />
      {!data && !error && <CardSkeleton mode={mode} />}
      {!data && error && <LoadError message={errMsg(error)} />}
      {data && list.length === 0 && (
        filtered ? <Empty icon="search" title="条件に合うキャラがいません">条件をゆるめてみてください。</Empty>
          : <Empty icon="sparkle" title="まだキャラクターがいません"><button className="btn btn-primary" onClick={() => go('/characters/new')}><Icon n="plus" size={16} />最初のキャラを登録</button></Empty>
      )}
      {mode === 'card' ? (
        <div className="card-grid">{list.map((s) => <CharacterCard key={s.character.id} s={s} tags={tags} />)}</div>
      ) : (
        <div className="row-list">
          {list.map((s) => (
            <div key={s.character.id}>
              <CharacterRow s={s} tags={tags} />
              {s.matches.length > 0 && <div className="match-hint">{s.matches.map((m) => `${m.label}：${m.snippet}`).join(' ／ ')}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function NewCharacterPage() {
  const toast = useToast();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const c = await createCharacter(name);
      toast(`「${c.name}」を登録しました`);
      location.replace('#/characters/' + c.id);
    } catch (e) {
      toast('登録できませんでした：' + errMsg(e), 'error');
      setBusy(false);
    }
  };
  return (
    <div className="page narrow">
      <button className="back" onClick={() => back('/characters')}><Icon n="arrow-left" size={18} />戻る</button>
      <h1 className="page-title">新しいキャラクター</h1>
      <p className="muted">必要なのは名前だけ。画像や設定は、登録したあとで好きなときに足していけます。</p>
      <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <label className="field">
          <span className="field-label">名前 <span className="req">必須</span></span>
          <input value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="例：わたし" maxLength={80} />
        </label>
        <button className="btn btn-primary btn-lg btn-block" disabled={!name.trim() || busy}>{busy ? '登録中…' : '登録する'}</button>
      </form>
    </div>
  );
}
