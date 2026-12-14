import { Icon } from './Icon';
import { errMsg } from './ui';
import { useState } from 'react';
import type { Character, LifeEvent } from '../db/types';
import { listLifeEvents, saveLifeEvent, reorderLifeEvents, trashLifeEvent, listCharacters, LIFE_KINDS } from '../db/repo';
import { useQuery } from '../lib/hooks';
import { Empty, Modal, useConfirm, useToast } from './ui';
import { go } from '../lib/router';

export function LifeTab({ characterId }: { characterId: string }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { data: events } = useQuery(() => listLifeEvents(characterId), [characterId]);
  const { data: chars } = useQuery(() => listCharacters());
  const [edit, setEdit] = useState<LifeEvent | 'new' | null>(null);
  const [reorder, setReorder] = useState(false);
  const list = events ?? [];
  const charMap = new Map((chars ?? []).map((c) => [c.id, c]));

  const move = async (i: number, dir: -1 | 1) => {
    const ids = list.map((e) => e.id);
    [ids[i], ids[i + dir]] = [ids[i + dir], ids[i]];
    await reorderLifeEvents(ids);
  };

  return (
    <div className="life-tab">
      <div className="tab-tools">
        <span className="muted small">出来事 {list.length}件・時期は「10歳ごろ」のように自由に書けます</span>
        <div className="row-wrap">
          {list.length > 1 && <button className={'btn btn-sm' + (reorder ? ' on' : '')} onClick={() => setReorder(!reorder)}>{reorder ? '並べ替え完了' : <><Icon n="swap" size={16} />並べ替え</>}</button>}
          <button className="btn btn-sm btn-primary" onClick={() => setEdit('new')}><Icon n="plus" size={16} />出来事を追加</button>
        </div>
      </div>
      {events && list.length === 0 && <Empty icon="timeline" title="まだ人生の出来事はありません">幼少期の思い出、大切な出会い、挫折や成功など、キャラを形づくった出来事を年表にできます。</Empty>}
      <ol className="timeline">
        {list.map((e, i) => (
          <li key={e.id} className="tl-item">
            <div className="tl-dot" />
            <div className="tl-card">
              <div className="tl-head">
                <span className="tl-when">{e.when || '時期未設定'}</span>
                {e.kind && <span className="pill">{e.kind}</span>}
              </div>
              <button className="tl-title" onClick={() => setEdit(e)}>{e.title}</button>
              {e.body && <div className="tl-body">{e.body}</div>}
              {!!e.relatedIds?.length && (
                <div className="chips">
                  {e.relatedIds.map((id) => charMap.get(id)).filter(Boolean).map((c) => (
                    <button key={c!.id} className="chip chip-click" onClick={() => go('/characters/' + c!.id + '/life')}><Icon n="user" size={14} />{c!.name}</button>
                  ))}
                </div>
              )}
              {reorder ? (
                <div className="row-end tight">
                  <button className="icon-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label="上へ"><Icon n="arrow-up" size={18} /></button>
                  <button className="icon-btn" disabled={i === list.length - 1} onClick={() => move(i, 1)} aria-label="下へ"><Icon n="arrow-down" size={18} /></button>
                </div>
              ) : (
                <div className="row-end tight">
                  <button className="btn btn-sm btn-ghost" onClick={() => setEdit(e)}>編集</button>
                  <button className="btn btn-sm btn-ghost" onClick={async () => { if (await confirm({ title: `「${e.title}」をごみ箱に移しますか？`, body: '「ごみ箱」から元に戻せます。', ok: 'ごみ箱へ', danger: true })) { await trashLifeEvent(e.id); toast('ごみ箱に移しました'); } }}>削除</button>
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
      {edit && <LifeEditor characterId={characterId} event={edit === 'new' ? undefined : edit} chars={(chars ?? []).filter((c) => c.id !== characterId)} onClose={() => setEdit(null)} />}
    </div>
  );
}

function LifeEditor({ characterId, event, chars, onClose }: { characterId: string; event?: LifeEvent; chars: Character[]; onClose: () => void }) {
  const toast = useToast();
  const [title, setTitle] = useState(event?.title ?? '');
  const [when, setWhen] = useState(event?.when ?? '');
  const [kind, setKind] = useState(event?.kind ?? '');
  const [body, setBody] = useState(event?.body ?? '');
  const [related, setRelated] = useState<string[]>(event?.relatedIds ?? []);
  const save = async () => {
    try {
      await saveLifeEvent({ id: event?.id, characterId, title: title.trim(), when, kind, body, relatedIds: related });
      toast('保存しました');
      onClose();
    } catch (e) {
      toast('保存できませんでした：' + errMsg(e), 'error');
    }
  };
  return (
    <Modal title={event ? '出来事を編集' : '出来事を追加'} onClose={onClose}>
      <label className="field">
        <span className="field-label">出来事 <span className="req">必須</span></span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus placeholder="例：はじめてネームを描き上げる" />
      </label>
      <label className="field">
        <span className="field-label">時期（自由に書けます）</span>
        <input value={when} onChange={(e) => setWhen(e.target.value)} placeholder="例：10歳ごろ／高校2年の夏／不明" />
      </label>
      <div className="field">
        <span className="field-label">種類</span>
        <div className="chips">
          {LIFE_KINDS.map((k) => <button key={k} className={'chip chip-click' + (kind === k ? ' chip-on' : '')} onClick={() => setKind(kind === k ? '' : k)}>{k}</button>)}
        </div>
      </div>
      <label className="field">
        <span className="field-label">内容</span>
        <textarea rows={4} value={body} onChange={(e) => setBody(e.target.value)} placeholder="何が起きて、キャラにどう影響したか" />
      </label>
      {chars.length > 0 && (
        <div className="field">
          <span className="field-label">関わったキャラ</span>
          <div className="chips">
            {chars.map((c) => {
              const on = related.includes(c.id);
              return <button key={c.id} className={'chip chip-click' + (on ? ' chip-on' : '')} onClick={() => setRelated(on ? related.filter((x) => x !== c.id) : [...related, c.id])}>{on && <Icon n="check" size={14} />}{c.name}</button>;
            })}
          </div>
        </div>
      )}
      <div className="row-end">
        <button className="btn" onClick={onClose}>やめる</button>
        <button className="btn btn-primary" disabled={!title.trim()} onClick={save}>保存</button>
      </div>
    </Modal>
  );
}
