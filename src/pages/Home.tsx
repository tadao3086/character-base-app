import { Icon } from '../components/Icon';
import { errMsg } from '../components/ui';
import { UpdateNotice } from '../components/UpdateNotice';
import { FlowBar } from '../components/FlowBar';
import { useState } from 'react';
import { useQuery } from '../lib/hooks';
import { counts, getAllSettings, getCustomFields, getSetting, listAssets, listCharacters } from '../db/repo';
import { loadCharacterSummaries } from '../lib/search';
import { CharacterCard, CharacterRow, Thumb, ViewToggle, CardSkeleton, LoadError } from '../components/common';
import { Empty, timeAgo, useToast } from '../components/ui';
import { AssetViewer } from '../components/assets';
import { go } from '../lib/router';
import { FIELD_MAP } from '../fields';
import { restorePuppets } from '../lib/puppets';

export function SearchBox({ initial = '', autoFocus }: { initial?: string; autoFocus?: boolean }) {
  const [q, setQ] = useState(initial);
  return (
    <form className="searchbox" role="search" onSubmit={(e) => { e.preventDefault(); go('/search?q=' + encodeURIComponent(q.trim())); }}>
      <span className="search-icon"><Icon n="search" size={18} /></span>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="キャラ・設定・タグ・素材を検索" autoFocus={autoFocus} enterKeyHint="search" />
    </form>
  );
}

function useViewMode(key: string): ['card' | 'list', (m: 'card' | 'list') => void] {
  const [m, setM] = useState<'card' | 'list'>(() => {
    try {
      return (localStorage.getItem(key) as 'card' | 'list') || 'card';
    } catch {
      return 'card';
    }
  });
  return [m, (v) => { setM(v); try { localStorage.setItem(key, v); } catch { /* noop */ } }];
}
export { useViewMode };

export function HomePage() {
  const toast = useToast();
  const { data: c } = useQuery(counts);
  const { data: sum, error: sumError } = useQuery(loadCharacterSummaries);
  const { data: assets } = useQuery(listAssets);
  const { data: recentSettings } = useQuery(async () => {
    const [s, chars, custom] = await Promise.all([getAllSettings(), listCharacters(), getCustomFields()]);
    const live = new Map(chars.map((x) => [x.id, x]));
    return s
      .filter((x) => live.has(x.characterId) && !x.variantId && !x.worldId)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 6)
      .map((x) => ({ ...x, charName: live.get(x.characterId)!.name, label: FIELD_MAP[x.fieldKey]?.label ?? custom.find((f) => f.key === x.fieldKey)?.label ?? '独自項目' }));
  });
  const { data: lastBackup } = useQuery(() => getSetting<number | null>('lastBackupAt', null));
  const [mode, setMode] = useViewMode('cb-home-view');
  const [openAsset, setOpenAsset] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const list = sum?.list ?? [];
  const tags = sum?.tags ?? [];
  const favorites = list.filter((s) => s.character.favorite);
  const recent = [...list].sort((a, b) => b.character.updatedAt - a.character.updatedAt).slice(0, 8);
  const recentAssets = [...(assets ?? [])].sort((a, b) => b.createdAt - a.createdAt).filter((a) => a.width > 0).slice(0, 12);
  const backupStale = (c?.characters ?? 0) > 0 && (!lastBackup || Date.now() - lastBackup > 7 * 86400_000);

  const Cards = ({ items }: { items: typeof list }) =>
    mode === 'card' ? (
      <div className="card-grid">{items.map((s) => <CharacterCard key={s.character.id} s={s} tags={tags} />)}</div>
    ) : (
      <div className="row-list">{items.map((s) => <CharacterRow key={s.character.id} s={s} tags={tags} />)}</div>
    );

  return (
    <div className="page">
      <header className="home-head">
        <div>
          <div className="eyebrow">MY CHARACTER STUDIO</div>
          <h1 className="page-title">CHARACTER BASE</h1>
        </div>
        <button className="btn btn-primary btn-lg" onClick={() => go('/characters/new')}><Icon n="plus" size={16} />キャラを登録</button>
      </header>
      <UpdateNotice />
      <FlowBar here={[1]} />
      <SearchBox />

      {backupStale && (
        <button className="notice" onClick={() => go('/settings')}>
          <strong>バックアップのおすすめ</strong>
          <span>{lastBackup ? `最後のバックアップから ${Math.floor((Date.now() - lastBackup) / 86400_000)} 日たちました。` : 'まだ一度もバックアップしていません。'}ときどきZIPを書き出して保管してください。<span className="link-inline">設定へ<Icon n="chevron-right" size={14} /></span></span>
        </button>
      )}

      <div className="stats">
        <button className="stat" onClick={() => go('/characters')}><span className="stat-n">{c?.characters ?? '–'}</span><span className="stat-l">キャラクター</span></button>
        <button className="stat" onClick={() => go('/works')}><span className="stat-n">{c?.works ?? '–'}</span><span className="stat-l">作品</span></button>
        <button className="stat" onClick={() => go('/assets')}><span className="stat-n">{c?.assets ?? '–'}</span><span className="stat-l">素材</span></button>
      </div>

      {!sum && !sumError && <section className="block"><CardSkeleton count={4} mode={mode} /></section>}
      {!sum && sumError && <LoadError message={errMsg(sumError)} />}
      {sum && list.length === 0 && (
        <Empty icon="sparkle" title="最初のキャラクターを迎えましょう">
          <p>名前だけで登録できます。設定は思いついたときに少しずつ育てていけます。</p>
          <div className="row-center">
            <button className="btn btn-primary" onClick={() => go('/characters/new')}><Icon n="plus" size={16} />キャラを登録</button>
            <button className="btn" disabled={busy} onClick={async () => { setBusy(true); try { await restorePuppets(); toast('見本のキャラ「パペットマン」を入れました（設定画面から消せます）'); } catch (e) { toast('追加できませんでした：' + errMsg(e), 'error'); } finally { setBusy(false); } }}>
              {busy ? '入れています…' : '見本のパペットマンを入れる'}
            </button>
          </div>
        </Empty>
      )}

      {favorites.length > 0 && (
        <section className="block">
          <div className="block-head"><h2 className="h-icon"><Icon n="star" size={18} fill />お気に入り</h2><ViewToggle mode={mode} onChange={setMode} /></div>
          <Cards items={favorites} />
        </section>
      )}

      {recent.length > 0 && (
        <section className="block">
          <div className="block-head">
            <h2>最近編集したキャラ</h2>
            {favorites.length === 0 ? <ViewToggle mode={mode} onChange={setMode} /> : <a className="more-link" href="#/characters">すべて見る<Icon n="chevron-right" size={15} /></a>}
          </div>
          <Cards items={recent} />
        </section>
      )}

      {recentAssets.length > 0 && (
        <section className="block">
          <div className="block-head"><h2>最近追加した画像</h2><a className="more-link" href="#/assets">素材ライブラリ<Icon n="chevron-right" size={15} /></a></div>
          <div className="strip">
            {recentAssets.map((a) => (
              <button key={a.id} className="strip-item" onClick={() => setOpenAsset(a.id)} aria-label={a.name}>
                <Thumb assetId={a.id} alt={a.name} />
              </button>
            ))}
          </div>
        </section>
      )}

      {recentSettings && recentSettings.length > 0 && (
        <section className="block">
          <div className="block-head"><h2>最近更新した設定</h2></div>
          <ul className="activity">
            {recentSettings.map((s) => (
              <li key={s.id}>
                <button onClick={() => go('/characters/' + s.characterId)}>
                  <span className="act-who">{s.charName}</span>
                  <span className="act-what">{s.label}</span>
                  <span className="act-val">{s.fieldKey === 'imageColors' ? '（色）' : s.value.replace(/\n/g, ' ').slice(0, 40)}</span>
                  <span className="act-when">{timeAgo(s.updatedAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {openAsset && <AssetViewer assetId={openAsset} onClose={() => setOpenAsset(null)} />}
    </div>
  );
}
