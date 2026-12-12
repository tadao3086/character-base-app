import { Icon } from './Icon';
import { errMsg } from './ui';
import { useState } from 'react';
import type { Character, Relationship, World } from '../db/types';
import {
  saveRelationship, trashRelationship, listRelHistory, addRelHistory, deleteRelHistory,
  REL_KINDS, REL_FEELINGS,
} from '../db/repo';
import { useQuery } from '../lib/hooks';
import { Modal, useConfirm, useToast } from './ui';
import { Thumb } from './common';

const TEXT_FIELDS: { key: string; label: string; placeholder?: string }[] = [
  { key: 'surface', label: '相手に対する表向きの態度', placeholder: '例：そっけなく接する' },
  { key: 'honne', label: '相手に対する本音', placeholder: '例：本当は認めている' },
  { key: 'trigger', label: '関係が始まったきっかけ' },
  { key: 'current', label: '現在の関係' },
  { key: 'past', label: '過去の関係' },
];

export function feelingSummary(r: Relationship): string {
  return REL_FEELINGS.filter((f) => Number(r.fields[f.key] || 0) > 0).map((f) => `${f.label}${r.fields[f.key]}`).join(' ');
}

/** 関係の編集（AからBへの1本） */
export function RelationEditor({ rel, init, chars, worlds, all, onClose, onOpen }: {
  rel?: Relationship;
  init?: { fromId?: string; toId?: string; worldId?: string | null };
  chars: Character[];
  worlds: World[];
  all: Relationship[];
  onClose: () => void;
  onOpen?: (r: Relationship | { fromId: string; toId: string; worldId: string | null }) => void;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const [fromId, setFromId] = useState(rel?.fromId ?? init?.fromId ?? '');
  const [toId, setToId] = useState(rel?.toId ?? init?.toId ?? '');
  const [worldId, setWorldId] = useState<string | null>(rel?.worldId ?? init?.worldId ?? null);
  const [kind, setKind] = useState(rel?.kind ?? '');
  const [fields, setFields] = useState<Record<string, string>>(rel?.fields ?? {});
  const [hWhen, setHWhen] = useState('');
  const [hNote, setHNote] = useState('');
  const [current, setCurrent] = useState<Relationship | undefined>(rel);
  const { data: hist } = useQuery(() => (current ? listRelHistory(current.id) : Promise.resolve([])), [current?.id]);
  const name = (id: string) => chars.find((c) => c.id === id)?.name ?? '?';
  const dup = !current && all.find((r) => r.fromId === fromId && r.toId === toId && (r.worldId ?? null) === worldId);
  const reverse = all.find((r) => r.fromId === toId && r.toId === fromId && (r.worldId ?? null) === worldId);
  const valid = fromId && toId && fromId !== toId && !dup;

  const save = async (close = true) => {
    if (!valid && !current) return undefined;
    try {
      const r = await saveRelationship({ id: current?.id, fromId, toId, worldId, kind: kind.trim(), fields });
      setCurrent(r);
      toast('保存しました');
      if (close) onClose();
      return r;
    } catch (e) {
      toast('保存できませんでした：' + errMsg(e), 'error');
      return undefined;
    }
  };

  return (
    <Modal title={current ? `${name(fromId)} → ${name(toId)}` : '関係を追加'} onClose={onClose}>
      <div className="rel-editor">
        <div className="rel-pair">
          <label className="field">
            <span className="field-label">だれが（A）</span>
            <select value={fromId} disabled={!!current} onChange={(e) => setFromId(e.target.value)}>
              <option value="">選ぶ…</option>
              {chars.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <span className="rel-arrow"><Icon n="arrow-right-long" size={22} /></span>
          <label className="field">
            <span className="field-label">だれに（B）</span>
            <select value={toId} disabled={!!current} onChange={(e) => setToId(e.target.value)}>
              <option value="">選ぶ…</option>
              {chars.filter((c) => c.id !== fromId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        </div>
        <p className="muted small">AからBへの気持ちだけを保存します。BからAへの気持ちは、別に登録します（片思いや一方的なライバル意識も表せます）。</p>
        {worlds.length > 0 && (
          <label className="field">
            <span className="field-label">世界線</span>
            <select value={worldId ?? ''} disabled={!!current} onChange={(e) => setWorldId(e.target.value || null)}>
              <option value="">基本（すべての世界線の共通）</option>
              {worlds.map((w) => <option key={w.id} value={w.id}>{w.name}だけの関係</option>)}
            </select>
          </label>
        )}
        {dup && <div className="warn">この組み合わせの関係はすでにあります。一覧から開いて編集してください。</div>}

        <label className="field">
          <span className="field-label">関係の種類</span>
          <input value={kind} onChange={(e) => setKind(e.target.value)} placeholder="例：ライバル" />
        </label>
        <div className="chips rel-kinds">
          {REL_KINDS.map((k) => <button key={k} className={'chip chip-click' + (kind === k ? ' chip-on' : '')} onClick={() => setKind(k)}>{k}</button>)}
        </div>

        <div className="feelings">
          {REL_FEELINGS.map((f) => {
            const v = Number(fields[f.key] || 0);
            return (
              <div key={f.key} className="feeling">
                <span className="feeling-label">{f.label}</span>
                <div className="dots" role="radiogroup" aria-label={f.label}>
                  {[0, 1, 2, 3, 4, 5].map((n) => (
                    <button key={n} role="radio" aria-checked={v === n} aria-label={`${f.label}${n}`} className={'dot' + (n > 0 && n <= v ? ' on f-' + f.key : '') + (n === 0 ? ' zero' : '')} onClick={() => setFields({ ...fields, [f.key]: String(n) })}>{n === 0 ? '0' : ''}</button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        {TEXT_FIELDS.map((f) => (
          <label key={f.key} className="field">
            <span className="field-label">{f.label}</span>
            <textarea rows={2} value={fields[f.key] ?? ''} placeholder={f.placeholder} onChange={(e) => setFields({ ...fields, [f.key]: e.target.value })} />
          </label>
        ))}

        <div className="field">
          <span className="field-label">関係が変化した出来事</span>
          {!current && <div className="muted small">一度保存すると追加できます。</div>}
          {current && (
            <>
              <ul className="rel-hist">
                {(hist ?? []).map((h) => (
                  <li key={h.id}>
                    <span className="tl-when">{h.when || '時期未設定'}</span>
                    <span className="rel-hist-note">{h.note}</span>
                    <button className="icon-btn" aria-label="削除" onClick={async () => { if (await confirm({ title: 'この出来事を削除しますか？', ok: '削除', danger: true })) await deleteRelHistory(h.id); }}><Icon n="x" size={18} /></button>
                  </li>
                ))}
              </ul>
              <div className="rel-hist-add">
                <input value={hWhen} onChange={(e) => setHWhen(e.target.value)} placeholder="時期（例：第5話）" />
                <input value={hNote} onChange={(e) => setHNote(e.target.value)} placeholder="何が起きて、どう変わったか" />
                <button className="btn btn-sm" disabled={!hNote.trim()} onClick={async () => { await addRelHistory(current.id, hWhen, hNote.trim()); setHWhen(''); setHNote(''); toast('追加しました'); }}>追加</button>
              </div>
            </>
          )}
        </div>

        <div className="row-end">
          {current && (
            <button className="btn btn-danger-ghost" onClick={async () => {
              if (await confirm({ title: 'この関係をごみ箱に移しますか？', body: '逆向き（B→A）の関係は残ります。「ごみ箱」から元に戻せます。', ok: 'ごみ箱へ', danger: true })) {
                await trashRelationship(current.id); toast('ごみ箱に移しました'); onClose();
              }
            }}>ごみ箱へ</button>
          )}
          {fromId && toId && fromId !== toId && onOpen && (
            <button className="btn" onClick={async () => {
              const saved = await save(false);
              if (!saved) return;
              onOpen(reverse ?? { fromId: toId, toId: fromId, worldId });
            }}>{reverse ? '逆向き（B→A）を開く' : <><Icon n="plus" size={16} />逆向き（B→A）も登録</>}</button>
          )}
          <button className="btn btn-primary" disabled={!current && !valid} onClick={() => save(true)}>保存</button>
        </div>
      </div>
    </Modal>
  );
}

/** 関係の一覧（スマホ向け・キャラページ向け） */
export function RelationList({ rels, chars, worlds, focusId, onEdit }: {
  rels: Relationship[]; chars: Character[]; worlds: World[]; focusId?: string; onEdit: (r: Relationship) => void;
}) {
  const map = new Map(chars.map((c) => [c.id, c]));
  const wName = new Map(worlds.map((w) => [w.id, w.name]));
  const list = rels.filter((r) => map.has(r.fromId) && map.has(r.toId))
    .sort((a, b) => map.get(a.fromId)!.name.localeCompare(map.get(b.fromId)!.name, 'ja'));
  return (
    <ul className="rel-list">
      {list.map((r) => {
        const a = map.get(r.fromId)!, b = map.get(r.toId)!;
        const back = rels.find((x) => x.fromId === r.toId && x.toId === r.fromId && (x.worldId ?? null) === (r.worldId ?? null));
        return (
          <li key={r.id}>
            <button className="rel-row" onClick={() => onEdit(r)}>
              <span className="rel-who">
                <Thumb assetId={a.mainAssetId} className="avatar lg" alt={a.name} />
                <span className={focusId === a.id ? 'me' : ''}>{a.name}</span>
              </span>
              <span className="rel-mid">
                <span className="rel-kind">{r.kind || '（種類なし）'}</span>
                <span className="rel-line"><Icon n="arrow-right-long" size={22} /></span>
                {r.worldId && <span className="scope-tag">{wName.get(r.worldId) ?? '?'}</span>}
                {!back && <span className="oneway">一方向</span>}
              </span>
              <span className="rel-who">
                <Thumb assetId={b.mainAssetId} className="avatar lg" alt={b.name} />
                <span className={focusId === b.id ? 'me' : ''}>{b.name}</span>
              </span>
              {(feelingSummary(r) || r.fields.honne) && (
                <span className="rel-sub">{feelingSummary(r)}{r.fields.honne ? `　本音：${r.fields.honne.replace(/\n/g, ' ').slice(0, 30)}` : ''}</span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
