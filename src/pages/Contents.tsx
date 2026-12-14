import { Icon } from '../components/Icon';
import { errMsg } from '../components/ui';
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '../lib/hooks';
import {
  listContents, getContent, createContent, updateContent, trashContent, listCharacters, listWorks,
  linksForTarget, listAssets, linkAsset, unlinkAsset, addFiles, CONTENT_KINDS, CONTENT_STATUSES,
} from '../db/repo';
import type { Content } from '../db/types';
import { Empty, useConfirm, useToast } from '../components/ui';
import { Thumb } from '../components/common';
import { AutoField } from '../components/autofield';
import { AssetPicker, CharChips } from '../components/picker';
import { AssetViewer } from '../components/assets';
import { extFromMime, shareOrDownload } from '../lib/image';
import { getAssetBlob } from '../db/repo';
import { go, back } from '../lib/router';

const STATUS_CLASS: Record<string, string> = { 未公開: 'st-0', 制作中: 'st-1', 公開済み: 'st-2' };

/** 素材ライブラリの「成果物」タブ */
export function ContentList() {
  const { data: contents } = useQuery(() => listContents());
  const { data: chars } = useQuery(() => listCharacters());
  const { data: works } = useQuery(() => listWorks());
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [kind, setKind] = useState('');
  const [charId, setCharId] = useState('');
  const charMap = useMemo(() => new Map((chars ?? []).map((c) => [c.id, c])), [chars]);
  const workMap = useMemo(() => new Map((works ?? []).map((w) => [w.id, w])), [works]);
  const list = (contents ?? [])
    .filter((c) => !status || c.status === status)
    .filter((c) => !kind || c.kind === kind)
    .filter((c) => !charId || c.characterIds?.includes(charId))
    .filter((c) => !q.trim() || [c.title, c.kind, ...Object.values(c.fields), workMap.get(c.workId ?? '')?.title ?? ''].join(' ').toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => (b.fields.date ?? '').localeCompare(a.fields.date ?? '') || b.updatedAt - a.updatedAt);
  return (
    <div>
      <div className="row-wrap" style={{ marginBottom: 8 }}>
        <button className="btn btn-primary" onClick={() => go('/contents/new')}><Icon n="plus" size={16} />成果物を登録</button>
      </div>
      <div className="filterbar">
        <div className="searchbox small"><span className="search-icon"><Icon n="search" size={18} /></span><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="タイトル・メモ・作品名で検索" /></div>
        <div className="filter-row">
          <div className="seg" role="group" aria-label="公開状況">
            <button className={!status ? 'on' : ''} onClick={() => setStatus('')}>すべて</button>
            {CONTENT_STATUSES.map((s) => <button key={s} className={status === s ? 'on' : ''} onClick={() => setStatus(s)}>{s}</button>)}
          </div>
          <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="種類">
            <option value="">すべての種類</option>
            {CONTENT_KINDS.map((k) => <option key={k}>{k}</option>)}
          </select>
          <select value={charId} onChange={(e) => setCharId(e.target.value)} aria-label="キャラ">
            <option value="">すべてのキャラ</option>
            {(chars ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </div>
      {contents && contents.length === 0 && <Empty icon="star" title="まだ成果物はありません">漫画・イラスト・LINEスタンプ・グッズ・SNS投稿など、キャラを使って作ったものを記録できます。</Empty>}
      {contents && contents.length > 0 && list.length === 0 && <Empty icon="search" title="条件に合う成果物がありません" />}
      <div className="work-grid">
        {list.map((c) => (
          <button key={c.id} className="work-card" onClick={() => go('/contents/' + c.id)}>
            <Thumb assetId={c.coverAssetId} alt={c.title} className="work-cover" />
            <div className="work-card-body">
              <div className="work-meta">
                <span className="pill">{c.kind}</span>
                <span className={'pill ' + (STATUS_CLASS[c.status] ?? '')}>{c.status}</span>
              </div>
              <div className="char-card-name">{c.title}</div>
              <div className="char-card-sub">{[c.fields.date, workMap.get(c.workId ?? '')?.title].filter(Boolean).join('・')}</div>
              <div className="cast-avatars">
                {(c.characterIds ?? []).map((id) => charMap.get(id)).filter(Boolean).slice(0, 5).map((ch) => <Thumb key={ch!.id} assetId={ch!.mainAssetId} className="avatar" alt={ch!.name} />)}
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

export function ContentPage({ id, query }: { id: string; query: URLSearchParams }) {
  if (id === 'new') return <NewContent query={query} />;
  return <ContentDetail id={id} />;
}

function NewContent({ query }: { query: URLSearchParams }) {
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('イラスト');
  const submit = async () => {
    try {
      const today = new Date();
      const p = (n: number) => String(n).padStart(2, '0');
      const c = await createContent({
        title, kind, status: '制作中',
        fields: { date: `${today.getFullYear()}-${p(today.getMonth() + 1)}-${p(today.getDate())}` },
        characterIds: query.get('character') ? [query.get('character')!] : [],
      });
      toast('登録しました');
      location.replace('#/contents/' + c.id);
    } catch (e) {
      toast('登録できませんでした：' + errMsg(e), 'error');
    }
  };
  return (
    <div className="page narrow">
      <button className="back" onClick={() => back('/assets?tab=contents')}><Icon n="arrow-left" size={18} />戻る</button>
      <h1 className="page-title">新しい成果物</h1>
      <label className="field">
        <span className="field-label">タイトル <span className="req">必須</span></span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus placeholder="例：パペットマンのLINEスタンプ第1弾" />
      </label>
      <div className="field">
        <span className="field-label">種類</span>
        <div className="chips">{CONTENT_KINDS.map((k) => <button key={k} className={'chip chip-click' + (kind === k ? ' chip-on' : '')} onClick={() => setKind(k)}>{k}</button>)}</div>
      </div>
      <button className="btn btn-primary btn-lg btn-block" disabled={!title.trim()} onClick={submit}>登録する</button>
    </div>
  );
}

function ContentDetail({ id }: { id: string }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { data: c, loading } = useQuery(() => getContent(id), [id]);
  const { data: chars } = useQuery(() => listCharacters());
  const { data: works } = useQuery(() => listWorks());
  const { data: files } = useQuery(async () => {
    const [links, assets] = await Promise.all([linksForTarget(id), listAssets()]);
    const m = new Map(assets.map((a) => [a.id, a]));
    return links.filter((l) => m.has(l.assetId)).map((l) => m.get(l.assetId)!);
  }, [id]);
  const [title, setTitle] = useState('');
  const [picker, setPicker] = useState(false);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { if (c) setTitle(c.title); }, [c?.id, c?.title]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !c) return <div className="page"><div className="muted">読み込み中…</div></div>;
  if (!c) return <div className="page"><Empty icon="help" title="成果物が見つかりません"><button className="btn" onClick={() => go('/assets?tab=contents')}>一覧へ</button></Empty></div>;
  if (c.deletedAt) return <div className="page"><Empty icon="trash" title="この成果物はごみ箱にあります"><button className="btn" onClick={() => go('/trash')}>ごみ箱を開く</button></Empty></div>;

  const save = (patch: Partial<Content>, msg?: string) => updateContent(c.id, patch).then(() => msg && toast(msg));
  const attach = async (ids: string[]) => {
    for (const a of ids) await linkAsset(a, 'content', c.id);
    const firstImg = (await listAssets()).find((a) => ids.includes(a.id) && a.width > 0);
    if (!c.coverAssetId && firstImg) await updateContent(c.id, { coverAssetId: firstImg.id });
    toast(`${ids.length}件を追加しました`);
  };
  const urls = (c.fields.url ?? '').split(/\s+/).filter((u) => /^https?:\/\//.test(u));

  return (
    <div className="page narrow">
      <button className="back" onClick={() => back('/assets?tab=contents')}><Icon n="arrow-left" size={18} />戻る</button>
      <input className="name-input" value={title} aria-label="タイトル" onChange={(e) => setTitle(e.target.value)}
        onBlur={() => { if (title.trim() && title !== c.title) save({ title: title.trim() }, 'タイトルを保存しました'); else setTitle(c.title); }} />
      <div className="field">
        <span className="field-label">公開状況</span>
        <div className="seg seg-wide">{CONTENT_STATUSES.map((s) => <button key={s} className={c.status === s ? 'on' : ''} onClick={() => save({ status: s }, `「${s}」にしました`)}>{s}</button>)}</div>
      </div>
      <div className="field">
        <span className="field-label">種類</span>
        <div className="chips">{CONTENT_KINDS.map((k) => <button key={k} className={'chip chip-click' + (c.kind === k ? ' chip-on' : '')} onClick={() => save({ kind: k })}>{k}</button>)}</div>
      </div>

      <div className="field">
        <span className="field-label">画像・ファイル</span>
        <div className="prompt-imgs">
          {(files ?? []).map((a) => (
            <div key={a.id} className="prompt-img">
              <button className="asset-btn" onClick={() => setOpen(a.id)} aria-label={a.name}>
                {a.width ? <Thumb assetId={a.id} contain /> : <div className="thumb file-ph"><span>{extFromMime(a.mimeType, a.name).toUpperCase()}</span></div>}
                {c.coverAssetId === a.id && <span className="official-badge">表紙</span>}
              </button>
              <div className="row-wrap tight-row">
                {a.width > 0 && c.coverAssetId !== a.id && <button className="btn btn-sm btn-ghost" onClick={() => save({ coverAssetId: a.id }, '表紙にしました')}>表紙に</button>}
                {!a.width && <button className="btn btn-sm btn-ghost" onClick={async () => { const b = await getAssetBlob(a.id); if (b) shareOrDownload(b, `${a.name}.${extFromMime(a.mimeType, a.name)}`); }} aria-label="ダウンロード"><Icon n="download" size={16} /></button>}
                <button className="icon-btn" aria-label="外す" onClick={async () => { await unlinkAsset(a.id, c.id); if (c.coverAssetId === a.id) await updateContent(c.id, { coverAssetId: undefined }); toast('外しました'); }}><Icon n="x" size={18} /></button>
              </div>
            </div>
          ))}
          <label className="prompt-img-add">
            {busy ? '…' : <Icon n="plus" size={26} />}
            <input type="file" multiple hidden onChange={async (e) => {
              const fl = Array.from(e.target.files ?? []);
              if (!fl.length) return;
              setBusy(true);
              try { const r = await addFiles(fl, { category: 'その他' }); await attach(r.ok.map((a) => a.id)); } finally { setBusy(false); }
            }} />
          </label>
          <button className="prompt-img-add small-text" onClick={() => setPicker(true)}>ライブラリから</button>
        </div>
      </div>

      <div className="field">
        <span className="field-label">使用キャラ</span>
        <CharChips chars={chars ?? []} value={c.characterIds ?? []} onChange={(ids) => save({ characterIds: ids })} />
      </div>
      <label className="field">
        <span className="field-label">関連作品</span>
        <select value={c.workId ?? ''} onChange={(e) => save({ workId: e.target.value || undefined }, '保存しました')}>
          <option value="">なし</option>
          {(works ?? []).map((w) => <option key={w.id} value={w.id}>{w.title}</option>)}
        </select>
      </label>
      <div className="field-grid">
        <AutoField label="制作日" type="date" value={c.fields.date ?? ''} onSave={(v) => updateContent(c.id, { fields: { ...c.fields, date: v } })} />
        <AutoField label="公開URL" type="url" value={c.fields.url ?? ''} placeholder="https://" onSave={(v) => updateContent(c.id, { fields: { ...c.fields, url: v } })} />
      </div>
      {urls.length > 0 && <div className="row-wrap">{urls.map((u) => <a key={u} className="btn btn-sm" href={u} target="_blank" rel="noreferrer"><Icon n="external" size={16} />公開先を開く</a>)}</div>}
      <AutoField label="メモ" value={c.fields.memo ?? ''} multiline onSave={(v) => updateContent(c.id, { fields: { ...c.fields, memo: v } })} />
      <div className="row-end">
        <button className="btn btn-sm btn-danger-ghost" onClick={async () => { if (await confirm({ title: 'この成果物をごみ箱に移しますか？', body: '画像やファイルそのものは素材ライブラリに残ります。「ごみ箱」から元に戻せます。', ok: 'ごみ箱へ', danger: true })) { await trashContent(c.id); toast('ごみ箱に移しました'); go('/assets?tab=contents'); } }}>ごみ箱へ</button>
      </div>
      {picker && <AssetPicker title="画像・ファイルを選ぶ" allowFiles exclude={(files ?? []).map((a) => a.id)} onClose={() => setPicker(false)} onPick={attach} />}
      {open && <AssetViewer assetId={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
