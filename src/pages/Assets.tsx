import { Icon } from '../components/Icon';
import { useMemo, useState } from 'react';
import { useQuery } from '../lib/hooks';
import { listAssets, listLinks, listTags, getAssetCategories } from '../db/repo';
import { AssetGrid, AssetViewer, Uploader } from '../components/assets';
import { Empty } from '../components/ui';
import { ContentList } from './Contents';

const PAGE = 60;

export function AssetsPage({ query }: { query: URLSearchParams }) {
  const tab = query.get('tab') === 'contents' ? 'contents' : 'assets';
  return (
    <div className="page">
      <header className="page-head">
        <h1 className="page-title">素材ライブラリ</h1>
      </header>
      <div className="seg seg-wide works-seg" role="tablist">
        <button className={tab === 'assets' ? 'on' : ''} onClick={() => location.replace('#/assets')}>素材</button>
        <button className={tab === 'contents' ? 'on' : ''} onClick={() => location.replace('#/assets?tab=contents')}>成果物</button>
      </div>
      {tab === 'contents' ? <ContentList /> : <AssetsTab query={query} />}
    </div>
  );
}

function AssetsTab({ query }: { query: URLSearchParams }) {
  const { data: assets } = useQuery(listAssets);
  const { data: links } = useQuery(listLinks);
  const { data: tags } = useQuery(listTags);
  const { data: cats } = useQuery(getAssetCategories);
  const [q, setQ] = useState(query.get('q') ?? '');
  const [cat, setCat] = useState('');
  const [tag, setTag] = useState('');
  const [fav, setFav] = useState(false);
  const [unlinked, setUnlinked] = useState(false);
  const [sort, setSort] = useState<'new' | 'old' | 'name'>('new');
  const [limit, setLimit] = useState(PAGE);
  const [open, setOpen] = useState<string | null>(null);

  const linked = useMemo(() => new Set((links ?? []).map((l) => l.assetId)), [links]);
  const tagName = useMemo(() => new Map((tags ?? []).map((t) => [t.id, t.name])), [tags]);
  const list = useMemo(() => {
    const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const arr = (assets ?? []).filter((a) => {
      if (cat && a.category !== cat) return false;
      if (tag && !a.tagIds.includes(tag)) return false;
      if (fav && !a.favorite) return false;
      if (unlinked && linked.has(a.id)) return false;
      if (terms.length) {
        const hay = [a.name, a.category, a.memo, ...a.tagIds.map((t) => tagName.get(t) ?? '')].join(' ').toLowerCase();
        if (!terms.every((t) => hay.includes(t))) return false;
      }
      return true;
    });
    if (sort === 'name') arr.sort((a, b) => a.name.localeCompare(b.name, 'ja'));
    else if (sort === 'old') arr.sort((a, b) => a.createdAt - b.createdAt);
    else arr.sort((a, b) => b.createdAt - a.createdAt);
    return arr;
  }, [assets, q, cat, tag, fav, unlinked, sort, linked, tagName]);

  const usedCats = useMemo(() => {
    const s = new Set((assets ?? []).map((a) => a.category));
    return (cats ?? []).filter((c) => s.has(c)).concat([...s].filter((c) => !(cats ?? []).includes(c)));
  }, [assets, cats]);

  return (
    <div>
      <Uploader compact />
      <div className="muted small">{assets ? `${list.length}件` : ''}</div>
      <div className="filterbar">
        <div className="searchbox small">
          <span className="search-icon"><Icon n="search" size={18} /></span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="素材名・メモ・タグで検索" />
        </div>
        <div className="filter-row">
          <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="カテゴリー">
            <option value="">すべてのカテゴリー</option>
            {usedCats.map((c) => <option key={c}>{c}</option>)}
          </select>
          {(tags ?? []).length > 0 && (
            <select value={tag} onChange={(e) => setTag(e.target.value)} aria-label="タグ">
              <option value="">すべてのタグ</option>
              {(tags ?? []).map((t) => <option key={t.id} value={t.id}>#{t.name}</option>)}
            </select>
          )}
          <select value={sort} onChange={(e) => setSort(e.target.value as 'new')} aria-label="並べ替え">
            <option value="new">新しい順</option>
            <option value="old">古い順</option>
            <option value="name">名前順</option>
          </select>
          <button className={'btn btn-sm' + (fav ? ' btn-fav' : '')} onClick={() => setFav(!fav)}><Icon n="star" size={16} fill={fav} />お気に入り</button>
          <button className={'btn btn-sm' + (unlinked ? ' on' : '')} onClick={() => setUnlinked(!unlinked)}>キャラ未設定</button>
        </div>
      </div>
      {assets && assets.length === 0 && <Empty icon="image" title="素材はまだありません">上の「＋ 画像を追加」から登録できます。キャラのページから登録すると、そのキャラに自動で紐付きます。</Empty>}
      {assets && assets.length > 0 && list.length === 0 && <Empty icon="search" title="条件に合う素材がありません" />}
      <AssetGrid assets={list.slice(0, limit).map((asset) => ({ asset }))} onOpen={(a) => setOpen(a.id)} />
      {list.length > limit && <button className="btn btn-block" onClick={() => setLimit(limit + PAGE)}>さらに表示（残り {list.length - limit} 件）</button>}
      {open && <AssetViewer assetId={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
