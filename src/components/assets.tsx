import { Icon } from './Icon';
import { errMsg } from './ui';
import { useEffect, useRef, useState } from 'react';
import type { Asset, AssetLink, Character, Tag } from '../db/types';
import {
  addFiles, getAssetBlob, getAssetCategories, addAssetCategory, linksForAsset, listCharacters, listTags,
  updateAsset, trashAsset, linkAsset, unlinkAsset, setLinkOfficial, updateCharacter, getAsset, updateVariant, listAllVariants, listPrompts, linkPromptAsset,
} from '../db/repo';
import { useQuery, useThumbUrl } from '../lib/hooks';
import { extFromMime, formatBytes, shareOrDownload } from '../lib/image';
import { Modal, useConfirm, useToast, formatDate } from './ui';
import { TagEditor, Thumb } from './common';
import { go } from '../lib/router';

// ---------- 画像の一括登録 ----------
export function Uploader({ characterId, variantId, compact, onDone }: { characterId?: string; variantId?: string; compact?: boolean; onDone?: (a: Asset[]) => void }) {
  const toast = useToast();
  const { data: cats } = useQuery(getAssetCategories);
  const [category, setCategory] = useState('');
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [drag, setDrag] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!category && cats) setCategory(characterId ? cats[0] ?? 'その他' : 'その他');
  }, [cats, category, characterId]);

  const run = async (files: File[]) => {
    if (!files.length) return;
    setBusy({ done: 0, total: files.length });
    try {
      const r = await addFiles(files, { category: category || 'その他', characterId: variantId ? undefined : characterId, variantId }, (done, total) => setBusy({ done, total }));
      if (r.ok.length) toast(`${r.ok.length}件を保存しました`);
      if (r.failed.length) toast(`${r.failed.length}件は保存できませんでした（${r.failed[0].reason}）：${r.failed.map((f) => f.name).join('、')}`, 'error');
      if (r.ok.length + r.failed.length < files.length) toast(`容量不足のため、残り${files.length - r.ok.length - r.failed.length}件は追加していません`, 'error');
      onDone?.(r.ok);
    } catch (e) {
      toast('保存に失敗しました：' + errMsg(e), 'error');
    } finally {
      setBusy(null);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  return (
    <div
      className={'uploader' + (drag ? ' drag' : '') + (compact ? ' compact' : '')}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); run(Array.from(e.dataTransfer.files)); }}
    >
      <div className="uploader-row">
        <label className="field-inline">
          <span>カテゴリー</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            {(cats ?? []).map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <button className="btn btn-primary" onClick={() => inputRef.current?.click()} disabled={!!busy}>
          {busy ? `保存中… ${busy.done}/${busy.total}` : <><Icon n="plus" size={16} />画像を追加</>}
        </button>
      </div>
      {!compact && <div className="uploader-hint">写真ライブラリやファイルから複数まとめて選べます。PCではここにドラッグ＆ドロップもできます。元画像は劣化させずに保存します。</div>}
      <input ref={inputRef} type="file" multiple accept="image/*,.pdf,.zip,.txt,.psd,.clip" hidden onChange={(e) => run(Array.from(e.target.files ?? []))} />
    </div>
  );
}

// ---------- 素材グリッド ----------
export function AssetGrid({ assets, onOpen, reorder, mainId, promptLinked }: {
  assets: { asset: Asset; link?: AssetLink }[];
  onOpen: (a: Asset) => void;
  reorder?: { move: (index: number, dir: -1 | 1) => void };
  /** メイン画像（カードに出る画像）の id */
  mainId?: string;
  /** プロンプトに紐付いている画像の id */
  promptLinked?: Set<string>;
}) {
  return (
    <div className="asset-grid">
      {assets.map(({ asset, link }, i) => {
        const r = asset.width && asset.height ? asset.width / asset.height : 1;
        // 横長の画像（キャラシートなど）は2マス分の幅で、小さくならないように
        const wide = r >= 1.3;
        const ratio = wide ? Math.min(2.4, r) : Math.max(0.6, Math.min(1.2, r));
        const isMain = !!mainId && asset.id === mainId;
        const badges = [isMain && 'メイン', link?.official && '公式', promptLinked?.has(asset.id) && 'プロンプト紐付け済み'].filter(Boolean) as string[];
        return (
          <div key={asset.id} className={'asset-cell' + (wide ? ' wide' : '')}>
            <button className={'asset-btn' + (isMain ? ' is-main' : '')} onClick={() => onOpen(asset)} aria-label={asset.name + 'を開く' + (badges.length ? '（' + badges.join('・') + '）' : '')}>
              {asset.width ? (
                <Thumb assetId={asset.id} alt={asset.name} contain ratio={ratio} />
              ) : (
                <div className="thumb file-ph"><span>{extFromMime(asset.mimeType).toUpperCase()}</span></div>
              )}
              {asset.favorite && <span className="fav-badge"><Icon n="star" size={14} fill /></span>}
              {badges.length > 0 && (
                <span className="asset-badges">
                  {isMain && <span className="asset-badge main"><Icon n="user" size={12} />メイン</span>}
                  {link?.official && <span className="asset-badge official"><Icon n="check" size={12} />公式</span>}
                  {promptLinked?.has(asset.id) && <span className="asset-badge prompt" title="プロンプトに紐付け済み"><Icon n="pen" size={12} />プロンプト</span>}
                </span>
              )}
            </button>
            <div className="asset-meta">
              <span className="asset-name">{asset.name}</span>
              <span className="asset-cat">{asset.category}</span>
            </div>
            {reorder && (
              <div className="reorder">
                <button className="icon-btn" disabled={i === 0} onClick={() => reorder.move(i, -1)} aria-label="前へ"><Icon n="chevron-left" size={18} /></button>
                <button className="icon-btn" disabled={i === assets.length - 1} onClick={() => reorder.move(i, 1)} aria-label="後ろへ"><Icon n="chevron-right" size={18} /></button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ---------- 素材の詳細（拡大表示・編集） ----------
export function AssetViewer({ assetId, onClose, contextCharacterId, contextVariantId }: { assetId: string; onClose: () => void; contextCharacterId?: string; contextVariantId?: string }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { data: asset } = useQuery(() => getAsset(assetId), [assetId]);
  const { data: links } = useQuery(() => linksForAsset(assetId), [assetId]);
  const { data: chars } = useQuery(() => listCharacters(), []);
  const { data: allVariants } = useQuery(() => listAllVariants(), []);
  const { data: prompts } = useQuery(() => listPrompts(), []);
  const [addPrompt, setAddPrompt] = useState('');
  const { data: tags } = useQuery(listTags);
  const { data: cats } = useQuery(getAssetCategories);
  const fullUrl = useThumbUrl(asset?.width ? assetId : undefined, true);
  const [zoom, setZoom] = useState(false);
  const [name, setName] = useState('');
  const [memo, setMemo] = useState('');
  const [newCat, setNewCat] = useState('');
  const [addChar, setAddChar] = useState('');

  useEffect(() => {
    if (asset) {
      setName(asset.name);
      setMemo(asset.memo);
    }
  }, [asset?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!asset) return null;
  const charMap = new Map((chars ?? []).map((c) => [c.id, c]));
  const charLinks = (links ?? []).filter((l) => l.targetType === 'character');
  const variantLinks = (links ?? []).filter((l) => l.targetType === 'variant');
  const promptLinks = (links ?? []).filter((l) => l.targetType === 'prompt');
  const contentLinks = (links ?? []).filter((l) => l.targetType === 'content');
  const variantMap = new Map((allVariants ?? []).map((v) => [v.id, v]));

  const save = async (patch: Partial<Asset>, msg = '保存しました') => {
    try {
      await updateAsset(asset.id, patch);
      toast(msg);
    } catch (e) {
      toast('保存できませんでした：' + errMsg(e), 'error');
    }
  };

  const download = async () => {
    const b = await getAssetBlob(asset.id);
    if (!b) return toast('元画像が見つかりません', 'error');
    await shareOrDownload(b, `${asset.name}.${extFromMime(asset.mimeType)}`);
  };

  const remove = async () => {
    if (await confirm({ title: 'この素材をごみ箱に移しますか？', body: '設定画面の「ごみ箱」から元に戻せます。', ok: 'ごみ箱へ', danger: true })) {
      await trashAsset(asset.id);
      toast('ごみ箱に移しました');
      onClose();
    }
  };

  return (
    <Modal title={asset.name} onClose={onClose} wide>
      <div className="viewer">
        <div className={'viewer-img' + (zoom ? ' zoom' : '')} onClick={() => asset.width && setZoom(!zoom)}>
          {asset.width ? (
            fullUrl ? <img src={fullUrl} alt={asset.name} /> : <Thumb assetId={asset.id} contain />
          ) : (
            <div className="file-ph big"><span>{extFromMime(asset.mimeType).toUpperCase()}</span></div>
          )}
          {asset.width > 0 && <span className="zoom-hint">{zoom ? 'タップで全体表示' : 'タップで原寸表示'}</span>}
        </div>
        <div className="viewer-side">
          <div className="row-wrap">
            <button className={'btn' + (asset.favorite ? ' btn-fav' : '')} onClick={() => save({ favorite: !asset.favorite }, asset.favorite ? 'お気に入りを外しました' : 'お気に入りにしました')}>
              <Icon n="star" size={16} fill={!!asset.favorite} />お気に入り
            </button>
            <button className="btn" onClick={download}><Icon n="download" size={16} />元画像</button>
            {contextVariantId && asset.width > 0 && (
              <button className="btn" onClick={async () => { await updateVariant(contextVariantId, { mainAssetId: asset.id }); toast('この版のメイン画像にしました'); }}>
                メイン画像にする
              </button>
            )}
            {contextCharacterId && asset.width > 0 && (
              <button className="btn" onClick={async () => { await updateCharacter(contextCharacterId, { mainAssetId: asset.id }); toast('メイン画像にしました'); }}>
                メイン画像にする
              </button>
            )}
          </div>
          <div className="meta-line">
            {asset.width ? `${asset.width}×${asset.height}px・` : ''}
            {formatBytes(asset.size)}・{formatDate(asset.createdAt)} 登録
          </div>

          <label className="field">
            <span className="field-label">素材名</span>
            <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== asset.name && save({ name: name.trim() })} />
          </label>

          <label className="field">
            <span className="field-label">カテゴリー</span>
            <select value={asset.category} onChange={(e) => save({ category: e.target.value })}>
              {(cats ?? []).map((c) => <option key={c}>{c}</option>)}
              {cats && !cats.includes(asset.category) && <option>{asset.category}</option>}
            </select>
          </label>
          <div className="tag-input-row">
            <input value={newCat} placeholder="新しいカテゴリーを作る" onChange={(e) => setNewCat(e.target.value)} />
            <button className="btn btn-sm" disabled={!newCat.trim()} onClick={async () => { await addAssetCategory(newCat); await save({ category: newCat.trim() }, 'カテゴリーを追加しました'); setNewCat(''); }}>作成</button>
          </div>

          <div className="field">
            <span className="field-label">タグ</span>
            <TagEditor ids={asset.tagIds} tags={tags ?? []} onChange={(ids) => save({ tagIds: ids })} />
          </div>

          <label className="field">
            <span className="field-label">メモ</span>
            <textarea rows={3} value={memo} onChange={(e) => setMemo(e.target.value)} onBlur={() => memo !== asset.memo && save({ memo })} />
          </label>

          <div className="field">
            <span className="field-label">使っているキャラクター</span>
            {charLinks.length === 0 && variantLinks.length === 0 && <div className="muted small">まだどのキャラにも紐付いていません</div>}
            <ul className="link-list">
              {charLinks.map((l) => {
                const c = charMap.get(l.targetId) as Character | undefined;
                return (
                  <li key={l.id}>
                    <button className="link" onClick={() => { onClose(); go('/characters/' + l.targetId); }}>{c ? c.name : '（ごみ箱のキャラ）'}</button>
                    <label className="check">
                      <input type="checkbox" checked={l.official} onChange={(e) => setLinkOfficial(l.id, e.target.checked).then(() => toast(e.target.checked ? '公式デザインに指定しました' : '公式指定を外しました'))} />
                      公式デザイン
                    </label>
                    <button className="btn btn-sm btn-ghost" onClick={async () => { await unlinkAsset(asset.id, l.targetId); toast('紐付けを外しました'); }}>外す</button>
                  </li>
                );
              })}
            </ul>
            {variantLinks.map((l) => {
              const v = variantMap.get(l.targetId);
              const c = v && charMap.get(v.characterId);
              return (
                <ul className="link-list" key={l.id}><li>
                  <button className="link" onClick={() => { if (v) { onClose(); go(`/characters/${v.characterId}/images?scope=v:${v.id}`); } }}>{c ? c.name : '?'}・{v ? v.name : '（削除済みの派生）'}</button>
                  <button className="btn btn-sm btn-ghost" onClick={async () => { await unlinkAsset(asset.id, l.targetId); toast('紐付けを外しました'); }}>外す</button>
                </li></ul>
              );
            })}
            <div className="tag-input-row">
              <select value={addChar} onChange={(e) => setAddChar(e.target.value)}>
                <option value="">キャラを選んで紐付け…</option>
                {(chars ?? []).filter((c) => !charLinks.some((l) => l.targetId === c.id)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <button className="btn btn-sm" disabled={!addChar} onClick={async () => { await linkAsset(asset.id, 'character', addChar); setAddChar(''); toast('紐付けました'); }}>追加</button>
            </div>
          </div>

          <div className="field">
            <span className="field-label">紐付いているプロンプト</span>
            {promptLinks.length === 0 && <div className="muted small">まだありません</div>}
            <ul className="link-list">
              {promptLinks.map((l) => {
                const p = (prompts ?? []).find((x) => x.id === l.targetId);
                return (
                  <li key={l.id}>
                    <button className="link" onClick={() => { onClose(); go('/prompts/' + l.targetId); }}>{p ? p.title : '（削除済み）'}</button>
                    <span className="muted small">{l.role === 'result' ? '生成結果' : '参考画像'}</span>
                    <button className="btn btn-sm btn-ghost" onClick={async () => { await unlinkAsset(asset.id, l.targetId); toast('紐付けを外しました'); }}>外す</button>
                  </li>
                );
              })}
            </ul>
            {(prompts ?? []).length > 0 && asset.width > 0 && (
              <div className="tag-input-row">
                <select value={addPrompt} onChange={(e) => setAddPrompt(e.target.value)} aria-label="プロンプトを選ぶ">
                  <option value="">この画像を生成したプロンプトを選ぶ…</option>
                  {(prompts ?? []).filter((p) => !promptLinks.some((l) => l.targetId === p.id)).map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                </select>
                <button className="btn btn-sm" disabled={!addPrompt} onClick={async () => { await linkPromptAsset(addPrompt, asset.id, 'result'); setAddPrompt(''); toast('生成結果として紐付けました'); }}>紐付け</button>
              </div>
            )}
          </div>
          {contentLinks.length > 0 && (
            <div className="field">
              <span className="field-label">使っている成果物</span>
              <ul className="link-list">
                {contentLinks.map((l) => <li key={l.id}><button className="link" onClick={() => { onClose(); go('/contents/' + l.targetId); }}>成果物を開く</button></li>)}
              </ul>
            </div>
          )}

          <div className="row-end">
            <button className="btn btn-danger-ghost" onClick={remove}>ごみ箱へ</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export function useTagsList(): Tag[] {
  return useQuery(listTags).data ?? [];
}
