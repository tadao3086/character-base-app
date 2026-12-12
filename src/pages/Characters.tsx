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

export function FilterBar({ q, setQ, sort, setSort, fav, setFav, tagIds, setTagIds, allTags, extra }: {
  q: string; setQ: (v: string) => void; sort: SortKey; setSort: (v: SortKey) => void; fav: boolean; setFav: (v: boolean) => void;
  tagIds: string[]; setTagIds: (v: string[]) => void; allTags: { id: string; name: string }[]; extra?: React.ReactNode;
}) {
  const [showTags, setShowTags] = useState(tagIds.length > 0);
  return (
    <div className="filterbar">
      <div className="searchbox small">
        <span className="search-icon"><Icon n="search" size={18} /></span>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="名前・設定・タグで絞り込み（スペースで複数条件）" />
      </div>
      <div className="filter-row">
        <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="並べ替え">
          <option value="updated">最近更新した順</option>
          <option value="created">登録順（新しい順）</option>
          <option value="name">名前順</option>
          <option value="favorite">お気に入りを先に</option>
        </select>
        <button className={'btn btn-sm' + (fav ? ' btn-fav' : '')} onClick={() => setFav(!fav)}><Icon n="star" size={16} fill={fav} />お気に入り</button>
        {allTags.length > 0 && <button className={'btn btn-sm' + (tagIds.length ? ' on' : '')} onClick={() => setShowTags(!showTags)}># タグ{tagIds.length ? `（${tagIds.length}）` : ''}</button>}
        {extra}
      </div>
      {showTags && allTags.length > 0 && (
        <div className="chips">
          {allTags.map((t) => {
            const on = tagIds.includes(t.id);
            return (
              <button key={t.id} className={'chip chip-click' + (on ? ' chip-on' : '')} onClick={() => setTagIds(on ? tagIds.filter((x) => x !== t.id) : [...tagIds, t.id])}>
                #{t.name}
              </button>
            );
          })}
          {tagIds.length > 0 && <button className="btn btn-sm btn-ghost" onClick={() => setTagIds([])}>解除</button>}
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
        <button className="btn btn-primary" onClick={() => go('/characters/new')}><Icon n="plus" size={16} />新規登録</button>
      </header>
      <FilterBar q={q} setQ={setQ} sort={sort} setSort={setSort} fav={fav} setFav={setFav} tagIds={tagIds} setTagIds={setTagIds} allTags={tags} extra={<ViewToggle mode={mode} onChange={setMode} />} />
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
          <input value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="例：ソラ" maxLength={80} />
        </label>
        <button className="btn btn-primary btn-lg btn-block" disabled={!name.trim() || busy}>{busy ? '登録中…' : '登録する'}</button>
      </form>
    </div>
  );
}
