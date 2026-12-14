import { Icon } from '../components/Icon';
import { errMsg } from '../components/ui';
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '../lib/hooks';
import {
  listPrompts, getPrompt, createPrompt, updatePrompt, snapshotPrompt, duplicatePrompt, trashPrompt,
  listCharacters, listAllVariants, linksForTarget, listAssets, linkPromptAsset, unlinkAsset, PROMPT_KINDS,
} from '../db/repo';
import type { Prompt } from '../db/types';
import { Collapsible, Empty, Modal, copyText, formatDate, timeAgo, useConfirm, useToast } from '../components/ui';
import { Thumb } from '../components/common';
import { AutoField } from '../components/autofield';
import { AssetPicker, CharChips, Stars } from '../components/picker';
import { AssetViewer } from '../components/assets';
import { go, back } from '../lib/router';

export function PromptsPage({ query, id }: { query: URLSearchParams; id?: string }) {
  if (id === 'new') return <NewPrompt query={query} />;
  if (id) return <PromptDetail id={id} />;
  return <PromptList query={query} />;
}

function CopyBig({ text, label = '全文をコピー' }: { text: string; label?: string }) {
  const toast = useToast();
  return (
    <button className="btn btn-primary copy-big" disabled={!text.trim()} onClick={async (e) => {
      e.stopPropagation();
      toast((await copyText(text)) ? 'コピーしました' : 'コピーできませんでした');
    }}><Icon n="copy" size={16} />{label}</button>
  );
}

// ---------------- 一覧 ----------------
function PromptList({ query }: { query: URLSearchParams }) {
  const { data: prompts } = useQuery(() => listPrompts());
  const { data: chars } = useQuery(() => listCharacters());
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [charId, setCharId] = useState(query.get('character') ?? '');
  const [minStar, setMinStar] = useState(0);
  const [sort, setSort] = useState<'updated' | 'rating' | 'title'>('updated');
  const charMap = useMemo(() => new Map((chars ?? []).map((c) => [c.id, c])), [chars]);
  const list = (prompts ?? [])
    .filter((p) => !kind || p.kind === kind)
    .filter((p) => !charId || p.characterIds?.includes(charId))
    .filter((p) => (p.rating ?? 0) >= minStar)
    .filter((p) => {
      const t = q.trim().toLowerCase();
      if (!t) return true;
      return t.split(/\s+/).every((w) => [p.title, p.body, p.kind, ...Object.values(p.fields), ...(p.characterIds ?? []).map((id) => charMap.get(id)?.name ?? '')].join(' ').toLowerCase().includes(w));
    })
    .sort((a, b) => sort === 'rating' ? (b.rating ?? 0) - (a.rating ?? 0) || b.updatedAt - a.updatedAt : sort === 'title' ? a.title.localeCompare(b.title, 'ja') : b.updatedAt - a.updatedAt);

  return (
    <div className="page">
      <header className="page-head">
        <h1 className="page-title">プロンプト <span className="count">{prompts ? list.length : ''}</span></h1>
        <button className="btn btn-primary" onClick={() => go('/prompts/new' + (charId ? '?character=' + charId : ''))}><Icon n="plus" size={16} />新規作成</button>
      </header>
      <div className="filterbar">
        <div className="searchbox small"><span className="search-icon"><Icon n="search" size={18} /></span><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="タイトル・本文・AI名・メモで検索" /></div>
        <div className="filter-row">
          <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="種類">
            <option value="">すべての種類</option>
            {PROMPT_KINDS.map((k) => <option key={k}>{k}</option>)}
          </select>
          <select value={charId} onChange={(e) => setCharId(e.target.value)} aria-label="キャラ">
            <option value="">すべてのキャラ</option>
            {(chars ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select value={minStar} onChange={(e) => setMinStar(Number(e.target.value))} aria-label="評価">
            <option value={0}>すべての評価</option>
            {[3, 4, 5].map((n) => <option key={n} value={n}>評価{n}以上（成功）</option>)}
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value as 'updated')} aria-label="並べ替え">
            <option value="updated">更新順</option>
            <option value="rating">評価の高い順</option>
            <option value="title">タイトル順</option>
          </select>
        </div>
      </div>
      {prompts && prompts.length === 0 && <Empty icon="pen" title="まだプロンプトはありません">キャラをAIで再現するときのプロンプトを保存しておくと、ワンタップでコピーして使い回せます。<button className="btn btn-primary" onClick={() => go('/prompts/new')}>＋ 最初のプロンプトを作る</button></Empty>}
      {prompts && prompts.length > 0 && list.length === 0 && <Empty icon="search" title="条件に合うプロンプトがありません" />}
      <div className="prompt-list">
        {list.map((p) => (
          <div key={p.id} className="prompt-card" onClick={() => go('/prompts/' + p.id)} role="button" tabIndex={0}>
            <div className="prompt-head">
              <span className="pill">{p.kind}</span>
              <Stars value={p.rating ?? 0} size="sm" />
              <span className="muted small">版{p.version ?? 1}・{timeAgo(p.updatedAt)}</span>
            </div>
            <div className="char-card-name">{p.title}</div>
            <div className="prompt-body-preview">{p.body || '（本文なし）'}</div>
            <div className="prompt-foot">
              <div className="cast-avatars">
                {(p.characterIds ?? []).map((id) => charMap.get(id)).filter(Boolean).slice(0, 5).map((c) => <Thumb key={c!.id} assetId={c!.mainAssetId} className="avatar" alt={c!.name} />)}
                {p.fields.service && <span className="muted small ai-name">{p.fields.service}</span>}
              </div>
              <CopyBig text={p.body} label="コピー" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function NewPrompt({ query }: { query: URLSearchParams }) {
  const toast = useToast();
  const { data: chars } = useQuery(() => listCharacters());
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('イラスト生成');
  const [body, setBody] = useState(query.get('body') ?? '');
  const [cids, setCids] = useState<string[]>(query.get('character') ? [query.get('character')!] : []);
  const variantId = query.get('variant');
  const submit = async () => {
    try {
      const p = await createPrompt({ title, kind, body, characterIds: cids, variantIds: variantId ? [variantId] : [] });
      toast('作成しました');
      location.replace('#/prompts/' + p.id);
    } catch (e) {
      toast('作成できませんでした：' + errMsg(e), 'error');
    }
  };
  return (
    <div className="page narrow">
      <button className="back" onClick={() => back('/prompts')}><Icon n="arrow-left" size={18} />戻る</button>
      <h1 className="page-title">新しいプロンプト</h1>
      <label className="field">
        <span className="field-label">タイトル <span className="req">必須</span></span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus placeholder="例：パペットマン 立ち絵 基本" />
      </label>
      <div className="field">
        <span className="field-label">種類</span>
        <div className="chips">{PROMPT_KINDS.map((k) => <button key={k} className={'chip chip-click' + (kind === k ? ' chip-on' : '')} onClick={() => setKind(k)}>{k}</button>)}</div>
      </div>
      <label className="field">
        <span className="field-label">プロンプト本文</span>
        <textarea className="prompt-textarea" rows={6} value={body} onChange={(e) => setBody(e.target.value)} placeholder="AIに渡す文章をここに" />
      </label>
      <div className="field">
        <span className="field-label">使うキャラ</span>
        <CharChips chars={chars ?? []} value={cids} onChange={setCids} />
      </div>
      <button className="btn btn-primary btn-lg btn-block" disabled={!title.trim()} onClick={submit}>作成する</button>
    </div>
  );
}

// ---------------- 詳細 ----------------
function PromptDetail({ id }: { id: string }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { data: p, loading } = useQuery(() => getPrompt(id), [id]);
  const { data: chars } = useQuery(() => listCharacters());
  const { data: variants } = useQuery(() => listAllVariants());
  const { data: images } = useQuery(async () => {
    const [links, assets] = await Promise.all([linksForTarget(id), listAssets()]);
    const m = new Map(assets.map((a) => [a.id, a]));
    return links.filter((l) => m.has(l.assetId)).map((l) => ({ link: l, asset: m.get(l.assetId)! }));
  }, [id]);
  const [title, setTitle] = useState('');
  const [picker, setPicker] = useState<'ref' | 'result' | null>(null);
  const [snap, setSnap] = useState(false);
  const [openAsset, setOpenAsset] = useState<string | null>(null);
  useEffect(() => { if (p) setTitle(p.title); }, [p?.id, p?.title]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !p) return <div className="page"><div className="muted">読み込み中…</div></div>;
  if (!p) return <div className="page"><Empty icon="help" title="プロンプトが見つかりません"><button className="btn" onClick={() => go('/prompts')}>一覧へ</button></Empty></div>;
  if (p.deletedAt) return <div className="page"><Empty icon="trash" title="このプロンプトはごみ箱にあります"><button className="btn" onClick={() => go('/trash')}>ごみ箱を開く</button></Empty></div>;

  const save = (patch: Partial<Prompt>, msg?: string) => updatePrompt(p.id, patch).then(() => msg && toast(msg));
  const myVariants = (variants ?? []).filter((v) => p.characterIds?.includes(v.characterId));
  const charName = (cid: string) => chars?.find((c) => c.id === cid)?.name ?? '';
  const refs = (images ?? []).filter((x) => x.link.role !== 'result');
  const results = (images ?? []).filter((x) => x.link.role === 'result');

  const ImgGrid = ({ items, role }: { items: typeof refs; role: 'ref' | 'result' }) => (
    <div className="prompt-imgs">
      {items.map(({ asset }) => (
        <div key={asset.id} className="prompt-img">
          <button className="asset-btn" onClick={() => setOpenAsset(asset.id)} aria-label={asset.name}><Thumb assetId={asset.id} contain /></button>
          <button className="icon-btn" aria-label="紐付けを外す" onClick={async () => { await unlinkAsset(asset.id, p.id); toast('外しました'); }}><Icon n="x" size={18} /></button>
        </div>
      ))}
      <button className="prompt-img-add" onClick={() => setPicker(role)} aria-label="画像を追加"><Icon n="plus" size={26} /></button>
    </div>
  );

  return (
    <div className="page narrow prompt-detail">
      <button className="back" onClick={() => back('/prompts')}><Icon n="arrow-left" size={18} />戻る</button>
      <input className="name-input" value={title} aria-label="タイトル" onChange={(e) => setTitle(e.target.value)}
        onBlur={() => { if (title.trim() && title !== p.title) save({ title: title.trim() }, 'タイトルを保存しました'); else setTitle(p.title); }} />
      <div className="row-wrap">
        <Stars value={p.rating ?? 0} onChange={(v) => save({ rating: v }, v ? `評価を${v}にしました` : '評価を外しました')} />
        <span className="muted small">版{p.version ?? 1}・{formatDate(p.updatedAt)} 更新</span>
      </div>

      <div className="card-section prompt-main">
        <AutoField label="プロンプト本文" value={p.body} multiline onSave={(v) => updatePrompt(p.id, { body: v })} placeholder="AIに渡す文章" />
        <div className="row-wrap">
          <CopyBig text={p.body} />
          <span className="muted small">{p.body.length}文字</span>
          <button className="btn btn-sm" onClick={() => setSnap(true)} disabled={!p.body.trim()}><Icon n="pin" size={16} />今の内容を「版{p.version ?? 1}」として残す</button>
        </div>
        {!!p.versions?.length && (
          <Collapsible title={<>残した版 <span className="sec-count">{p.versions.length}</span></>} defaultOpen={false}>
            <ul className="version-list">
              {[...p.versions].reverse().map((v) => (
                <li key={v.no}>
                  <div className="hist-head"><strong>版{v.no}</strong><span className="muted small">{formatDate(v.savedAt)}</span></div>
                  {v.note && <div className="small">{v.note}</div>}
                  <div className="version-body">{v.body}</div>
                  <div className="row-end tight">
                    <CopyBig text={v.body} label="この版をコピー" />
                    <button className="btn btn-sm" onClick={async () => {
                      if (!(await confirm({ title: `版${v.no}の内容に戻しますか？`, body: `今の本文は「版${p.version ?? 1}」として残してから戻します。`, ok: '戻す' }))) return;
                      await snapshotPrompt(p.id, `版${v.no}に戻す前の内容`);
                      await updatePrompt(p.id, { body: v.body });
                      toast(`版${v.no}の内容に戻しました`);
                    }}>この版に戻す</button>
                  </div>
                </li>
              ))}
            </ul>
          </Collapsible>
        )}
      </div>

      <div className="field">
        <span className="field-label">種類</span>
        <div className="chips">{PROMPT_KINDS.map((k) => <button key={k} className={'chip chip-click' + (p.kind === k ? ' chip-on' : '')} onClick={() => save({ kind: k })}>{k}</button>)}</div>
      </div>
      <div className="field-grid">
        <AutoField label="使用したAI・サービス" value={p.fields.service ?? ''} placeholder="例：Midjourney、ChatGPT" onSave={(v) => updatePrompt(p.id, { fields: { ...p.fields, service: v } })} />
        <AutoField label="使用したモデル" value={p.fields.model ?? ''} placeholder="例：v7、GPT-image" onSave={(v) => updatePrompt(p.id, { fields: { ...p.fields, model: v } })} />
      </div>

      <div className="field">
        <span className="field-label">使うキャラ</span>
        <CharChips chars={chars ?? []} value={p.characterIds ?? []} onChange={(ids) => save({ characterIds: ids, variantIds: (p.variantIds ?? []).filter((vid) => myVariants.some((v) => v.id === vid && ids.includes(v.characterId))) })} />
      </div>
      {myVariants.length > 0 && (
        <div className="field">
          <span className="field-label">派生デザイン</span>
          <div className="chips">
            {myVariants.map((v) => {
              const on = p.variantIds?.includes(v.id);
              return <button key={v.id} className={'chip chip-click' + (on ? ' chip-on' : '')} onClick={() => save({ variantIds: on ? p.variantIds!.filter((x) => x !== v.id) : [...(p.variantIds ?? []), v.id] })}>{on && <Icon n="check" size={14} />}{charName(v.characterId)}・{v.name}</button>;
            })}
          </div>
        </div>
      )}

      <div className="field">
        <span className="field-label">参考画像</span>
        <ImgGrid items={refs} role="ref" />
      </div>
      <div className="field">
        <span className="field-label">生成結果</span>
        <ImgGrid items={results} role="result" />
      </div>
      <AutoField label="メモ" value={p.fields.memo ?? ''} multiline placeholder="うまくいったコツ・失敗した点など" onSave={(v) => updatePrompt(p.id, { fields: { ...p.fields, memo: v } })} />

      <div className="row-end">
        <button className="btn btn-sm" onClick={async () => { const n = await duplicatePrompt(p.id); toast('複製しました'); go('/prompts/' + n.id); }}>複製</button>
        <button className="btn btn-sm btn-danger-ghost" onClick={async () => { if (await confirm({ title: 'このプロンプトをごみ箱に移しますか？', body: '「ごみ箱」から元に戻せます。', ok: 'ごみ箱へ', danger: true })) { await trashPrompt(p.id); toast('ごみ箱に移しました'); go('/prompts'); } }}>ごみ箱へ</button>
      </div>

      {picker && <AssetPicker title={picker === 'ref' ? '参考画像を選ぶ' : '生成結果を選ぶ'} exclude={(images ?? []).map((x) => x.asset.id)} onClose={() => setPicker(null)}
        onPick={async (ids) => { for (const a of ids) await linkPromptAsset(p.id, a, picker); toast(`${ids.length}件を紐付けました`); }} />}
      {snap && <SnapshotModal no={p.version ?? 1} onClose={() => setSnap(false)} onOk={async (note) => { const no = await snapshotPrompt(p.id, note); toast(`版${no}として残しました。続きは版${no + 1}として編集できます`); setSnap(false); }} />}
      {openAsset && <AssetViewer assetId={openAsset} onClose={() => setOpenAsset(null)} />}
    </div>
  );
}

function SnapshotModal({ no, onOk, onClose }: { no: number; onOk: (note: string) => void; onClose: () => void }) {
  const [note, setNote] = useState('');
  return (
    <Modal title={`今の内容を「版${no}」として残す`} onClose={onClose} small>
      <p className="confirm-body">今の本文が版{no}として保存され、いつでもコピーしたり戻したりできます。このあと本文を書き換えると版{no + 1}になります。</p>
      <label className="field">
        <span className="field-label">メモ（任意）</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="例：髪色が安定した版" autoFocus />
      </label>
      <div className="row-end">
        <button className="btn" onClick={onClose}>やめる</button>
        <button className="btn btn-primary" onClick={() => onOk(note)}>残す</button>
      </div>
    </Modal>
  );
}
