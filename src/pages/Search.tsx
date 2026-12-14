import { useEffect, useState } from 'react';
import { useQuery } from '../lib/hooks';
import { searchAll, sortChars, type SortKey } from '../lib/search';
import { CharacterRow, Thumb } from '../components/common';
import { go } from '../lib/router';
import { AssetGrid, AssetViewer } from '../components/assets';
import { Empty } from '../components/ui';
import { FilterBar } from './Characters';

export function SearchPage({ query }: { query: URLSearchParams }) {
  const [q, setQ] = useState(query.get('q') ?? '');
  const [sort, setSort] = useState<SortKey>('updated');
  const [fav, setFav] = useState(false);
  const [tagIds, setTagIds] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => setQ(query.get('q') ?? ''), [query.get('q')]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data } = useQuery(() => searchAll({ q, tagIds, favoriteOnly: fav }), [q, tagIds.join(','), fav]);
  const chars = sortChars(data?.chars ?? [], sort);
  const assets = data?.assets ?? [];
  const active = q.trim() || tagIds.length || fav;

  return (
    <div className="page">
      <h1 className="page-title">検索</h1>
      <FilterBar q={q} setQ={setQ} sort={sort} setSort={setSort} fav={fav} setFav={setFav} tagIds={tagIds} setTagIds={setTagIds} allTags={data?.tags ?? []} />
      <div className="muted small">対象：キャラ名・ニックネーム・すべての設定項目・タグ・所属作品・世界線・作品・プロンプト・素材名・素材メモ。</div>
      {!active && <Empty icon="search" title="キーワードを入れてください">例：「パペットマン 立ち絵」のようにスペースで区切ると、両方を含むものだけに絞れます。</Empty>}
      {active && data && (
        <>
          <section className="block">
            <div className="block-head"><h2>キャラクター {chars.length}</h2></div>
            {chars.length === 0 ? <div className="muted">見つかりませんでした</div> : (
              <div className="row-list">
                {chars.map((s) => (
                  <div key={s.character.id}>
                    <CharacterRow s={s} tags={data.tags} />
                    {s.matches.length > 0 && <div className="match-hint">{s.matches.map((m) => `${m.label}：${m.snippet}`).join(' ／ ')}</div>}
                  </div>
                ))}
              </div>
            )}
          </section>
          {data.works.length > 0 && (
            <section className="block">
              <div className="block-head"><h2>作品 {data.works.length}</h2></div>
              <div className="row-list">
                {data.works.map((w) => (
                  <button key={w.id} className="char-row" onClick={() => go('/works/' + w.id)}>
                    <Thumb assetId={w.coverAssetId} className="char-row-img" alt={w.title} />
                    <div className="char-row-body"><div className="char-card-name">{w.title}</div><div className="char-card-sub">{[w.fields.format, w.fields.status].filter(Boolean).join('・')}</div></div>
                  </button>
                ))}
              </div>
            </section>
          )}
          {data.prompts.length > 0 && (
            <section className="block">
              <div className="block-head"><h2>プロンプト {data.prompts.length}</h2></div>
              <div className="row-list">
                {data.prompts.map((p) => (
                  <button key={p.id} className="char-row" onClick={() => go('/prompts/' + p.id)}>
                    <div className="char-row-body"><div className="char-card-name">{p.title}</div><div className="char-card-sub">{p.kind}・{p.body.slice(0, 60)}</div></div>
                  </button>
                ))}
              </div>
            </section>
          )}
          <section className="block">
            <div className="block-head"><h2>素材 {assets.length}</h2></div>
            {assets.length === 0 ? <div className="muted">見つかりませんでした</div> : <AssetGrid assets={assets.slice(0, 60).map((asset) => ({ asset }))} onOpen={(a) => setOpen(a.id)} />}
          </section>
        </>
      )}
      {open && <AssetViewer assetId={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
