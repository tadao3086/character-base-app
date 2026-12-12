import { Icon } from './Icon';
import { errMsg } from './ui';
// 基本設定／派生デザイン／世界線 の切り替え
import { useEffect, useState } from 'react';
import type { CharacterVariant, Scope, World } from '../db/types';
import { BASE_SCOPE } from '../db/types';
import { createVariant, createWorld, updateVariant, updateWorld, trashVariant } from '../db/repo';
import { Modal, CopyButton, useConfirm, useToast } from './ui';
import { go } from '../lib/router';

export function parseScope(v: string | null | undefined): Scope {
  if (!v) return BASE_SCOPE;
  if (v.startsWith('v:')) return { variantId: v.slice(2), worldId: null };
  if (v.startsWith('w:')) return { variantId: null, worldId: v.slice(2) };
  return BASE_SCOPE;
}
export function scopeQuery(s: Scope): string {
  if (s.variantId) return '?scope=v:' + s.variantId;
  if (s.worldId) return '?scope=w:' + s.worldId;
  return '';
}

const VARIANT_IDEAS = ['漫画版', 'アニメ版', 'デフォルメ版', '3Dフィギュア版', 'レゴ風デザイン', 'ぬいぐるみ版', 'クリスマス版', 'お正月版', '学生時代版', '未来版'];
const WORLD_IDEAS = ['本編', '番外編', '学園パロディ', 'ファンタジー世界', '未来世界', '日常ギャグ漫画'];

export function ScopeBar({ characterId, tab, scope, variants, worlds }: { characterId: string; tab: string; scope: Scope; variants: CharacterVariant[]; worlds: World[] }) {
  const [adding, setAdding] = useState<'variant' | 'world' | null>(null);
  const link = (s: Scope) => `#/characters/${characterId}/${tab === 'history' ? 'profile' : tab}${scopeQuery(s)}`;
  const nav = (s: Scope) => location.replace(link(s));
  const isBase = !scope.variantId && !scope.worldId;
  return (
    <div className="scope-bar">
      <span className="scope-label">表示</span>
      <div className="scope-chips" role="group" aria-label="表示する設定">
        <button className={'scope-chip base' + (isBase ? ' on' : '')} aria-pressed={isBase} onClick={() => nav(BASE_SCOPE)}>基本設定</button>
        <span className="scope-sep" aria-hidden />
        <span className="scope-group">派生デザイン</span>
        {variants.map((v) => (
          <button key={v.id} className={'scope-chip' + (scope.variantId === v.id ? ' on' : '')} aria-pressed={scope.variantId === v.id} onClick={() => nav({ variantId: v.id, worldId: null })}>{v.name}</button>
        ))}
        <button className="scope-chip add" onClick={() => setAdding('variant')} aria-label="派生デザインを追加" title="派生デザインを追加"><Icon n="plus" size={14} />{variants.length ? '' : '追加'}</button>
        <span className="scope-sep" aria-hidden />
        <span className="scope-group">世界線</span>
        {worlds.map((w) => (
          <button key={w.id} className={'scope-chip world' + (scope.worldId === w.id ? ' on' : '')} aria-pressed={scope.worldId === w.id} onClick={() => nav({ variantId: null, worldId: w.id })}>{w.name}</button>
        ))}
        <button className="scope-chip add" onClick={() => setAdding('world')} aria-label="世界線を追加" title="世界線を追加"><Icon n="plus" size={14} />{worlds.length ? '' : '追加'}</button>
      </div>
      {adding && (
        <AddScopeModal
          kind={adding}
          existing={adding === 'variant' ? variants.map((v) => v.name) : worlds.map((w) => w.name)}
          onClose={() => setAdding(null)}
          onCreate={async (name) => {
            if (adding === 'variant') {
              const v = await createVariant(characterId, name);
              nav({ variantId: v.id, worldId: null });
            } else {
              const w = await createWorld(name);
              nav({ variantId: null, worldId: w.id });
            }
            setAdding(null);
          }}
        />
      )}
    </div>
  );
}

function AddScopeModal({ kind, existing, onClose, onCreate }: { kind: 'variant' | 'world'; existing: string[]; onClose: () => void; onCreate: (name: string) => Promise<void> }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const ideas = (kind === 'variant' ? VARIANT_IDEAS : WORLD_IDEAS).filter((x) => !existing.includes(x));
  const submit = async (n: string) => {
    if (!n.trim()) return;
    try {
      await onCreate(n);
      toast(`「${n.trim()}」を追加しました`);
    } catch (e) {
      toast('追加できませんでした：' + errMsg(e), 'error');
    }
  };
  return (
    <Modal title={kind === 'variant' ? '派生デザインを追加' : '世界線を追加'} onClose={onClose} small>
      <p className="muted small">
        {kind === 'variant'
          ? '同じキャラの別バージョン（衣装違い・画風違いなど）です。基本設定を下敷きにして、違う所だけ設定できます。'
          : '世界線は全キャラ共通です。追加すると、どのキャラのページにも出てきます。キャラごとに、その世界線での違い（年齢・職業・衣装など）だけ設定できます。'}
      </p>
      <label className="field">
        <span className="field-label">名前</span>
        <input value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder={kind === 'variant' ? '例：クリスマス版' : '例：学園パロディ'} onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && submit(name)} />
      </label>
      {ideas.length > 0 && (
        <div className="chips">
          {ideas.map((x) => <button key={x} className="chip chip-click" onClick={() => setName(x)}>{x}</button>)}
        </div>
      )}
      <div className="row-end">
        <button className="btn" onClick={onClose}>やめる</button>
        <button className="btn btn-primary" disabled={!name.trim()} onClick={() => submit(name)}>追加</button>
      </div>
    </Modal>
  );
}

/** 選んでいる派生デザイン／世界線の情報 */
export function ScopePanel({ characterId, variant, world, changed }: { characterId: string; variant?: CharacterVariant; world?: World; changed: number }) {
  const toast = useToast();
  const confirm = useConfirm();
  const [name, setName] = useState('');
  const [memo, setMemo] = useState('');
  const [prompt, setPrompt] = useState('');
  const target = variant ?? world!;
  useEffect(() => {
    setName(target.name);
    setMemo(target.memo);
    setPrompt(variant?.prompt ?? '');
  }, [target.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async (patch: { name?: string; memo?: string; prompt?: string }) => {
    try {
      if (variant) await updateVariant(variant.id, patch);
      else await updateWorld(world!.id, patch);
      toast('保存しました');
    } catch (e) {
      toast('保存できませんでした：' + errMsg(e), 'error');
    }
  };

  return (
    <div className={'scope-panel' + (world ? ' world' : '')}>
      <div className="scope-banner">
        <strong>{variant ? '派生デザイン' : '世界線'}「{target.name}」を表示中</strong>
        <span>基本設定から変えたい項目だけ入力してください。基本設定は書き換わりません（{variant ? 'この版' : 'この世界線'}で変えた項目：{changed}）</span>
      </div>
      <details className="scope-details">
        <summary>{variant ? 'この派生デザインの情報（名前・メモ・生成プロンプト）' : 'この世界線の情報（名前・メモ）'}</summary>
        <label className="field">
          <span className="field-label">名前</span>
          <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== target.name && save({ name: name.trim() })} />
        </label>
        <label className="field">
          <span className="field-label">{world ? 'メモ（全キャラ共通の世界観など）' : 'メモ'}</span>
          <textarea rows={2} value={memo} onChange={(e) => setMemo(e.target.value)} onBlur={() => memo !== target.memo && save({ memo })} />
        </label>
        {variant && (
          <div className="field">
            <div className="field-label-row">
              <span className="field-label">生成プロンプト（この版専用）</span>
              {prompt.trim() && <CopyButton text={prompt} small label="" />}
            </div>
            <textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} onBlur={() => prompt !== (variant.prompt ?? '') && save({ prompt })} placeholder="画像生成AI用のプロンプト（メモ用）" />
            <p className="muted small">本格的に管理したいときは、「画像」タブの下の「この版のプロンプト」→「＋ 作る」で、プロンプト管理に登録できます（評価・版・生成結果の画像も残せます）。</p>
          </div>
        )}
        {variant && (
          <div className="row-end">
            <button className="btn btn-sm btn-danger-ghost" onClick={async () => {
              if (await confirm({ title: `派生デザイン「${variant.name}」をごみ箱に移しますか？`, body: '基本設定には影響しません。「ごみ箱」から元に戻せます。', ok: 'ごみ箱へ', danger: true })) {
                await trashVariant(variant.id);
                toast('ごみ箱に移しました');
                go(`/characters/${characterId}/profile`);
              }
            }}>この派生デザインをごみ箱へ</button>
          </div>
        )}
        {world && <p className="muted small">世界線の削除は「作品」→「世界線」から行えます（全キャラ共通のため）。</p>}
      </details>
    </div>
  );
}
