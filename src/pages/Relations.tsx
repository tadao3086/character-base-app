import { Icon } from '../components/Icon';
import { errMsg } from '../components/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useThumbUrl } from '../lib/hooks';
import {
  listCharacters, listRelationships, listWorlds, listWorks, listWorkCharacters,
  effectiveRelations, REL_FEELINGS, listMaps, getMap, createMap, updateMap, saveMapPos, trashMap, mapMembers, ensureWorkMaps,
} from '../db/repo';
import type { Character, Relationship, RelationMap as RMap } from '../db/types';
import { RelationEditor, RelationList } from '../components/relations';
import { Empty, Modal, useConfirm, useToast } from '../components/ui';
import { Thumb } from '../components/common';
import { CharChips } from '../components/picker';
import { go, back } from '../lib/router';

type RelationMap = RMap;

const R = 34; // ノードの半径
const FEEL_COLOR: Record<string, string> = { like: '#E07A9B', trust: '#3F8B67', wary: '#D9822B', respect: '#4A7BD0', jealous: '#8E5CC2' };

type EditTarget = Relationship | { fromId?: string; toId?: string; worldId?: string | null };

export function RelationsPage({ query, id }: { query: URLSearchParams; id?: string }) {
  if (id) return <MapPage id={id} query={query} />;
  return <MapList query={query} />;
}

// ---------------- 相関図の一覧 ----------------
function MapList({ query }: { query: URLSearchParams }) {
  const toast = useToast();
  const { data: maps } = useQuery(async () => { await ensureWorkMaps(); return listMaps(); });
  const { data: works } = useQuery(() => listWorks());
  const { data: wc } = useQuery(() => listWorkCharacters());
  const { data: chars } = useQuery(() => listCharacters());
  const { data: rels } = useQuery(() => listRelationships());
  const [creating, setCreating] = useState(false);
  const charFilter = query.get('character') ?? '';
  const charMap = new Map((chars ?? []).map((c) => [c.id, c]));
  const workMap = new Map((works ?? []).map((w) => [w.id, w]));
  const list = (maps ?? [])
    .filter((m) => !m.workId || workMap.has(m.workId)) // ごみ箱の作品の図は出さない
    .map((m) => ({ m, members: mapMembers(m, wc ?? []).filter((id) => charMap.has(id)) }))
    .filter((x) => !charFilter || x.members.includes(charFilter));

  // キャラから来て、そのキャラの図が1枚だけならそのまま開く
  useEffect(() => {
    if (charFilter && maps && list.length === 1) location.replace('#/relations/' + list[0].m.id + '?center=' + charFilter);
  }, [charFilter, maps?.length]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="page">
      <header className="page-head">
        <h1 className="page-title">人物相関図</h1>
        <button className="btn btn-primary" onClick={() => setCreating(true)}><Icon n="plus" size={16} />新しい相関図</button>
      </header>
      <p className="muted small">相関図は何枚でも作れます。作品を登録すると、その作品の相関図が自動でできます（登場キャラが自動で入ります）。キャラ同士の関係はすべての図で共通です。</p>
      {charFilter && <div className="warn">「{charMap.get(charFilter)?.name}」が入っている相関図だけを表示中　<a href="#/relations">すべて表示</a></div>}
      {maps && list.length === 0 && (
        <Empty icon="network" title={charFilter ? 'このキャラが入っている相関図はありません' : 'まだ相関図はありません'}>
          「＋ 新しい相関図」から、入れたいキャラを選んで作れます。
          <button className="btn btn-primary" onClick={() => setCreating(true)}><Icon n="plus" size={16} />新しい相関図</button>
        </Empty>
      )}
      <div className="map-cards">
        {list.map(({ m, members }) => {
          const nRel = (rels ?? []).filter((r) => members.includes(r.fromId) && members.includes(r.toId) && (!r.worldId || r.worldId === m.worldId)).length;
          const title = m.name || workMap.get(m.workId ?? '')?.title || '無題の相関図';
          return (
            <button key={m.id} className="map-card" onClick={() => go('/relations/' + m.id + (charFilter ? '?center=' + charFilter : ''))}>
              <div className="map-card-head">
                <strong>{title}</strong>
                {m.workId && <span className="pill">作品の相関図</span>}
              </div>
              <div className="cast-avatars">
                {members.slice(0, 8).map((id) => <Thumb key={id} assetId={charMap.get(id)?.mainAssetId} className="avatar" alt={charMap.get(id)?.name} />)}
                {members.length > 8 && <span className="avatar more">+{members.length - 8}</span>}
              </div>
              <span className="muted small">キャラ {members.length}人・関係 {nRel}本</span>
            </button>
          );
        })}
      </div>
      {creating && chars && (
        <MapEditor chars={chars} works={works ?? []} wc={wc ?? []} onClose={() => setCreating(false)} onSaved={(m) => { toast('相関図を作りました'); go('/relations/' + m.id); }} />
      )}
    </div>
  );
}

/** 相関図の作成・編集（名前・作品・入れるキャラ） */
function MapEditor({ map, chars, works, wc, onClose, onSaved }: {
  map?: RelationMap; chars: Character[]; works: { id: string; title: string }[]; wc: { workId: string; characterId: string }[];
  onClose: () => void; onSaved: (m: RelationMap) => void;
}) {
  const toast = useToast();
  const [name, setName] = useState(map?.name ?? '');
  const [workId, setWorkId] = useState(map?.workId ?? '');
  const [autoCast, setAutoCast] = useState(map?.autoCast ?? false);
  const [members, setMembers] = useState<string[]>(() => (map ? mapMembers(map, wc as never) : []));
  const castOf = (w: string) => wc.filter((x) => x.workId === w).map((x) => x.characterId);
  const save = async () => {
    try {
      const cast = workId && autoCast ? castOf(workId) : [];
      const manual = members.filter((id) => !cast.includes(id));
      const excluded = cast.filter((id) => !members.includes(id));
      if (map) {
        await updateMap(map.id, { name: name.trim(), workId: workId || null, autoCast, memberIds: manual, excludedIds: excluded });
        onSaved({ ...map });
      } else {
        const m = await createMap({ name: name.trim() || '新しい相関図', workId: workId || null, autoCast, memberIds: manual });
        if (excluded.length) await updateMap(m.id, { excludedIds: excluded });
        onSaved(m);
      }
      onClose();
    } catch (e) {
      toast('保存できませんでした：' + errMsg(e), 'error');
    }
  };
  return (
    <Modal title={map ? '相関図を編集' : '新しい相関図'} onClose={onClose}>
      <label className="field">
        <span className="field-label">名前{map?.workId && '（空欄なら作品名）'}</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="例：本編メイン、学園パロディ組" autoFocus={!map} />
      </label>
      <label className="field">
        <span className="field-label">作品とつなげる（任意）</span>
        <select value={workId} onChange={(e) => {
          const w = e.target.value;
          setWorkId(w);
          if (w) { setAutoCast(true); setMembers([...new Set([...members, ...castOf(w)])]); } else setAutoCast(false);
        }}>
          <option value="">つなげない</option>
          {works.map((w) => <option key={w.id} value={w.id}>{w.title}</option>)}
        </select>
      </label>
      {workId && (
        <label className="check"><input type="checkbox" checked={autoCast} onChange={(e) => setAutoCast(e.target.checked)} /> 作品の登場キャラを自動で入れる（あとで登場キャラが増えても自動で入ります）</label>
      )}
      <div className="field">
        <span className="field-label">入れるキャラ（{members.length}人）</span>
        <CharChips chars={chars} value={members} onChange={setMembers} />
      </div>
      <div className="row-end">
        <button className="btn" onClick={onClose}>やめる</button>
        <button className="btn btn-primary" disabled={!map && !name.trim() && !workId} onClick={save}>{map ? '保存' : '作る'}</button>
      </div>
    </Modal>
  );
}

// ---------------- 1枚の相関図 ----------------
function MapPage({ id, query }: { id: string; query: URLSearchParams }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { data: map, loading } = useQuery(() => getMap(id), [id]);
  const { data: chars } = useQuery(() => listCharacters());
  const { data: allRels } = useQuery(() => listRelationships());
  const { data: worlds } = useQuery(() => listWorlds());
  const { data: works } = useQuery(() => listWorks());
  const { data: wc } = useQuery(() => listWorkCharacters());
  const [view, setView] = useState<'map' | 'list'>('map');
  const [center, setCenter] = useState(query.get('center') ?? '');
  const [edit, setEdit] = useState<EditTarget | null>(null);
  const [linkFrom, setLinkFrom] = useState<string | null>(null);
  const [linkMode, setLinkMode] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  if (loading && !map) return <div className="page"><div className="muted">読み込み中…</div></div>;
  if (!map || map.deletedAt) return <div className="page"><Empty icon="help" title="相関図が見つかりません"><button className="btn" onClick={() => go('/relations')}>一覧へ</button></Empty></div>;

  const worldId = map.worldId ?? '';
  const memberIds = mapMembers(map, wc ?? []);
  const members = (chars ?? []).filter((c) => memberIds.includes(c.id));
  const work = (works ?? []).find((w) => w.id === map.workId);
  const title = map.name || work?.title || '無題の相関図';
  const rels = effectiveRelations(allRels ?? [], worldId || null);
  let nodes = members;
  let shownRels = rels.filter((r) => memberIds.includes(r.fromId) && memberIds.includes(r.toId));
  if (center && memberIds.includes(center)) {
    const related = new Set([center, ...shownRels.filter((r) => r.fromId === center || r.toId === center).flatMap((r) => [r.fromId, r.toId])]);
    nodes = nodes.filter((n) => related.has(n.id));
    shownRels = shownRels.filter((r) => related.has(r.fromId) && related.has(r.toId));
  }

  const editRel = edit && 'id' in edit ? (edit as Relationship) : undefined;

  return (
    <div className="page relations-page">
      <button className="back" onClick={() => back('/relations')}><Icon n="arrow-left" size={18} />相関図の一覧</button>
      <header className="page-head">
        <h1 className="page-title">{title}</h1>
        <div className="row-wrap">
          <button className="btn btn-sm" onClick={() => setEditing(true)}><Icon n="pen" size={16} />名前・キャラを編集</button>
          <button className="btn btn-sm btn-primary" onClick={() => setEdit({ worldId: worldId || null })}><Icon n="plus" size={16} />関係を追加</button>
        </div>
      </header>
      {work && <div className="muted small">作品「{work.title}」の相関図{map.autoCast ? '（登場キャラが自動で入ります）' : ''}</div>}
      <div className="filterbar">
        <div className="filter-row">
          <div className="seg" role="group" aria-label="表示">
            <button className={view === 'map' ? 'on' : ''} onClick={() => setView('map')}>図</button>
            <button className={view === 'list' ? 'on' : ''} onClick={() => setView('list')}>一覧</button>
          </div>
          {(worlds ?? []).length > 0 && (
            <select value={worldId} onChange={(e) => updateMap(map.id, { worldId: e.target.value || null })} aria-label="世界線">
              <option value="">基本の関係</option>
              {(worlds ?? []).map((w) => <option key={w.id} value={w.id}>世界線：{w.name}</option>)}
            </select>
          )}
          <select value={center} onChange={(e) => setCenter(e.target.value)} aria-label="中心のキャラ">
            <option value="">全体を表示</option>
            {members.map((c) => <option key={c.id} value={c.id}>{c.name}を中心に</option>)}
          </select>
        </div>
      </div>

      {members.length < 2 && <Empty icon="network" title="キャラが2人以上いると線を引けます"><button className="btn btn-primary" onClick={() => setEditing(true)}>キャラを入れる</button></Empty>}

      {members.length >= 2 && view === 'map' && (
        <>
          <div className="map-tools">
            <button className={'btn btn-sm' + (linkMode ? ' on' : '')} onClick={() => { setLinkMode(!linkMode); setLinkFrom(null); }}>
              {linkMode ? (linkFrom ? `「${members.find((c) => c.id === linkFrom)?.name}」→ 相手をタップ` : '線を引く元のキャラをタップ') : <><Icon n="pen" size={16} />線を引いて関係を追加</>}
            </button>
            {selected && !linkMode && (
              <>
                <button className="btn btn-sm" onClick={() => setCenter(selected)}><Icon n="target" size={16} />中心に表示</button>
                <button className="btn btn-sm" onClick={() => go('/characters/' + selected + '/relations')}>キャラを開く</button>
              </>
            )}
          </div>
          <RelationMap
            nodes={nodes}
            rels={shownRels}
            saved={map.positions ?? {}}
            onMoved={(cid, x, y) => saveMapPos(map.id, cid, x, y)}
            center={center && memberIds.includes(center) ? center : null}
            selected={selected}
            linkFrom={linkFrom}
            onNodeTap={(nid) => {
              if (linkMode) {
                if (!linkFrom) setLinkFrom(nid);
                else if (linkFrom !== nid) {
                  const hit = (allRels ?? []).find((r) => r.fromId === linkFrom && r.toId === nid && (r.worldId ?? '') === worldId);
                  setEdit(hit ?? { fromId: linkFrom, toId: nid, worldId: worldId || null });
                  setLinkFrom(null);
                  setLinkMode(false);
                }
              } else setSelected(selected === nid ? null : nid);
            }}
            onEdgeTap={(r) => setEdit(r)}
          />
          <div className="map-legend">
            {REL_FEELINGS.map((f) => <span key={f.key}><i style={{ background: FEEL_COLOR[f.key] }} />{f.label}</span>)}
            <span className="muted">線の色＝いちばん強い気持ち／→＝気持ちの向き</span>
          </div>
          {shownRels.length === 0 && <div className="muted small center-text">まだ関係がありません。「線を引いて関係を追加」から、キャラを2人タップしてください。</div>}
        </>
      )}

      {members.length >= 2 && view === 'list' && (
        shownRels.length === 0
          ? <Empty icon="network" title="まだ関係がありません">「＋ 関係を追加」から登録できます。</Empty>
          : <RelationList rels={shownRels} chars={members} worlds={worlds ?? []} focusId={center || undefined} onEdit={(r) => setEdit(r)} />
      )}

      <div className="row-end">
        <button className="btn btn-sm btn-danger-ghost" onClick={async () => {
          if (await confirm({ title: `相関図「${title}」をごみ箱に移しますか？`, body: 'キャラや関係のデータは消えません（ほかの相関図にはそのまま出ます）。「ごみ箱」から元に戻せます。', ok: 'ごみ箱へ', danger: true })) {
            await trashMap(map.id); toast('ごみ箱に移しました'); go('/relations');
          }
        }}>この相関図をごみ箱へ</button>
      </div>

      {edit && chars && worlds && (
        <RelationEditor
          key={editRel?.id ?? JSON.stringify(edit)}
          rel={editRel}
          init={editRel ? undefined : (edit as { fromId?: string; toId?: string; worldId?: string | null })}
          chars={members}
          worlds={worlds}
          all={allRels ?? []}
          onClose={() => setEdit(null)}
          onOpen={(r) => setEdit(r)}
        />
      )}
      {editing && chars && <MapEditor map={map} chars={chars} works={works ?? []} wc={wc ?? []} onClose={() => setEditing(false)} onSaved={() => toast('保存しました')} />}
    </div>
  );
}

// ---------------- 図 ----------------
interface Pt { x: number; y: number }

function RelationMap({ nodes, rels, saved, onMoved, center, selected, linkFrom, onNodeTap, onEdgeTap }: {
  nodes: Character[]; rels: Relationship[]; saved: Record<string, Pt>; onMoved: (id: string, x: number, y: number) => void; center: string | null; selected: string | null; linkFrom: string | null;
  onNodeTap: (id: string) => void; onEdgeTap: (r: Relationship) => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 360, h: 420 });
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [local, setLocal] = useState<Record<string, Pt>>({});
  const pointers = useRef(new Map<number, Pt>());
  const drag = useRef<{ kind: 'pan' | 'node'; id?: string; start: Pt; orig: Pt; moved: boolean; pinch?: { d: number; k: number } } | null>(null);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 配置：中心表示は自動の円形、それ以外は保存した位置（無ければ円形）
  const pos = useMemo(() => {
    const p: Record<string, Pt> = {};
    if (center) {
      const others = nodes.filter((n) => n.id !== center);
      p[center] = { x: 0, y: 0 };
      const rad = Math.max(170, others.length * 32);
      others.forEach((n, i) => { const a = (i / others.length) * Math.PI * 2 - Math.PI / 2; p[n.id] = { x: Math.cos(a) * rad, y: Math.sin(a) * rad }; });
      return p;
    }
    const missing = nodes.filter((n) => !saved[n.id] && !local[n.id]);
    const rad = Math.max(160, nodes.length * 30);
    nodes.forEach((n, i) => {
      if (local[n.id]) p[n.id] = local[n.id];
      else if (saved[n.id]) p[n.id] = saved[n.id];
      else { const j = missing.indexOf(n); const a = (j / Math.max(1, missing.length)) * Math.PI * 2 - Math.PI / 2; p[n.id] = { x: Math.cos(a) * rad, y: Math.sin(a) * rad }; }
      void i;
    });
    return p;
  }, [nodes, saved, local, center]);

  const fit = () => {
    const pts = Object.values(pos);
    if (!pts.length) return;
    const minX = Math.min(...pts.map((p) => p.x)) - R - 30, maxX = Math.max(...pts.map((p) => p.x)) + R + 30;
    const minY = Math.min(...pts.map((p) => p.y)) - R - 30, maxY = Math.max(...pts.map((p) => p.y)) + R + 50;
    const k = Math.min(1.6, Math.min(size.w / (maxX - minX), size.h / (maxY - minY)));
    setView({ k, x: size.w / 2 - ((minX + maxX) / 2) * k, y: size.h / 2 - ((minY + maxY) / 2) * k });
  };
  const nodeKey = nodes.map((n) => n.id).join(',') + center;
  useEffect(() => { fit(); }, [nodeKey, size.w, size.h]); // eslint-disable-line react-hooks/exhaustive-deps

  const toWorld = (cx: number, cy: number): Pt => {
    const r = wrap.current!.getBoundingClientRect();
    return { x: (cx - r.left - view.x) / view.k, y: (cy - r.top - view.y) / view.k };
  };
  const zoomAt = (factor: number, cx?: number, cy?: number) => {
    setView((v) => {
      const k = Math.min(3, Math.max(0.3, v.k * factor));
      const r = wrap.current!.getBoundingClientRect();
      const px = cx === undefined ? size.w / 2 : cx - r.left;
      const py = cy === undefined ? size.h / 2 : cy - r.top;
      return { k, x: px - ((px - v.x) / v.k) * k, y: py - ((py - v.y) / v.k) * k };
    });
  };

  const onDown = (e: React.PointerEvent, nodeId?: string) => {
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      drag.current = { kind: 'pan', start: { x: 0, y: 0 }, orig: { x: view.x, y: view.y }, moved: true, pinch: { d: Math.hypot(a.x - b.x, a.y - b.y), k: view.k } };
      return;
    }
    if (nodeId && !center) drag.current = { kind: 'node', id: nodeId, start: { x: e.clientX, y: e.clientY }, orig: pos[nodeId], moved: false };
    else drag.current = { kind: 'pan', id: nodeId, start: { x: e.clientX, y: e.clientY }, orig: { x: view.x, y: view.y }, moved: false };
    e.stopPropagation();
  };
  const onMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const d = drag.current;
    if (!d) return;
    if (d.pinch && pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const target = Math.min(3, Math.max(0.3, d.pinch.k * (dist / d.pinch.d)));
      zoomAt(target / view.k, mid.x, mid.y);
      return;
    }
    const dx = e.clientX - d.start.x, dy = e.clientY - d.start.y;
    if (Math.abs(dx) + Math.abs(dy) > 6) d.moved = true;
    if (!d.moved) return;
    if (d.kind === 'node' && d.id) setLocal((l) => ({ ...l, [d.id!]: { x: d.orig.x + dx / view.k, y: d.orig.y + dy / view.k } }));
    else setView((v) => ({ ...v, x: d.orig.x + dx, y: d.orig.y + dy }));
  };
  const onUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    const d = drag.current;
    if (pointers.current.size > 0) return;
    drag.current = null;
    if (!d) return;
    if (d.kind === 'node' && d.id && d.moved) {
      const p = local[d.id] ?? toWorld(e.clientX, e.clientY);
      onMoved(d.id, p.x, p.y);
    } else if (!d.moved && d.id) onNodeTap(d.id);
  };

  const pairKey = (a: string, b: string) => (a < b ? a + b : b + a);
  const pairCount = new Map<string, number>();
  rels.forEach((r) => pairCount.set(pairKey(r.fromId, r.toId), (pairCount.get(pairKey(r.fromId, r.toId)) ?? 0) + 1));
  const focus = selected || linkFrom;

  return (
    <div className="map-wrap" ref={wrap}
      onPointerDown={(e) => onDown(e)} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
      onWheel={(e) => zoomAt(e.deltaY < 0 ? 1.1 : 0.9, e.clientX, e.clientY)}>
      <svg width={size.w} height={size.h} className="map-svg">
        <defs>
          {['gray', ...Object.keys(FEEL_COLOR)].map((k) => (
            <marker key={k} id={'arrow-' + k} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill={k === 'gray' ? 'var(--ink-3)' : FEEL_COLOR[k]} />
            </marker>
          ))}
        </defs>
        <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
          {rels.map((r) => {
            const a = pos[r.fromId], b = pos[r.toId];
            if (!a || !b) return null;
            const both = (pairCount.get(pairKey(r.fromId, r.toId)) ?? 1) > 1;
            const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
            const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
            const bend = both ? 38 : 0;
            // 名前ラベル（ノードの下）を避ける
            const startGap = R + (uy > 0.5 ? 24 : 2), endGap = R + 7 + (uy < -0.5 ? 24 : 0);
            const sx = a.x + ux * startGap, sy = a.y + uy * startGap, ex = b.x - ux * endGap, ey = b.y - uy * endGap;
            const mx = (sx + ex) / 2 + nx * bend, my = (sy + ey) / 2 + ny * bend;
            const strongest = REL_FEELINGS.map((f) => ({ k: f.key, v: Number(r.fields[f.key] || 0) })).sort((p, q) => q.v - p.v)[0];
            const col = strongest && strongest.v > 0 ? strongest.k : 'gray';
            const dim = focus && r.fromId !== focus && r.toId !== focus;
            // ラベルは線の出発側寄り（両方向の線でラベルが重ならないように）
            const t = both ? 0.36 : 0.5;
            const lx = (1 - t) * (1 - t) * sx + 2 * (1 - t) * t * mx + t * t * ex;
            const ly = (1 - t) * (1 - t) * sy + 2 * (1 - t) * t * my + t * t * ey;
            return (
              <g key={r.id} className={'edge' + (dim ? ' dim' : '')} onPointerDown={(e) => e.stopPropagation()} onClick={() => onEdgeTap(r)}>
                <path d={`M${sx},${sy} Q${mx},${my} ${ex},${ey}`} className="edge-hit" />
                <path d={`M${sx},${sy} Q${mx},${my} ${ex},${ey}`} fill="none" stroke={col === 'gray' ? 'var(--ink-3)' : FEEL_COLOR[col]} strokeWidth={2.2} markerEnd={`url(#arrow-${col})`} />
                {r.kind && (
                  <g transform={`translate(${lx},${ly})`}>
                    <rect x={-r.kind.length * 6.5 - 6} y={-11} width={r.kind.length * 13 + 12} height={22} rx={11} className="edge-label-bg" />
                    <text textAnchor="middle" dy="4.5" className="edge-label">{r.kind}</text>
                  </g>
                )}
              </g>
            );
          })}
          {nodes.map((n) => {
            const p = pos[n.id];
            if (!p) return null;
            const dim = focus && focus !== n.id && !rels.some((r) => (r.fromId === focus && r.toId === n.id) || (r.toId === focus && r.fromId === n.id));
            return (
              <MapNode key={n.id} c={n} p={p} k={view.k} dim={!!dim} on={selected === n.id || linkFrom === n.id || center === n.id}
                onPointerDown={(e) => onDown(e, n.id)} />
            );
          })}
        </g>
      </svg>
      <div className="map-zoom" onPointerDown={(e) => e.stopPropagation()}>
        <button className="icon-btn" onClick={() => zoomAt(1.2)} aria-label="拡大"><Icon n="plus" size={18} /></button>
        <button className="icon-btn" onClick={() => zoomAt(1 / 1.2)} aria-label="縮小">－</button>
        <button className="icon-btn" onClick={fit} aria-label="全体を表示"><Icon n="expand" size={18} /></button>
      </div>
      {!center && <div className="map-hint">キャラは指で動かせます（位置は保存されます）</div>}
    </div>
  );
}

/** ノードの下に出す名前：2行まで（1行9文字まで）。「（」の前・空白・「・」で区切れればそこで、
 *  無ければ2行の長さをそろえる。それでも入らない長い名前だけ最後に「…」 */
export function nameLines(name: string, per = 9): string[] {
  const chars = Array.from(name.trim());
  if (chars.length <= per) return [chars.join('')];
  const n = chars.length;
  let cut = -1;
  for (let i = Math.min(per, n - 1); i >= 2; i--) {
    const ch = chars[i], prev = chars[i - 1];
    if (ch === '（' || ch === '(' || prev === ' ' || prev === '　' || prev === '・') { cut = i; break; }
  }
  if (cut < 0 || n - cut > per) cut = Math.min(per, Math.ceil(n / 2));
  const first = chars.slice(0, cut).join('').trimEnd();
  const rest = chars.slice(cut);
  const second = rest.length > per ? rest.slice(0, per - 1).join('') + '…' : rest.join('');
  return [first, second.trimStart()];
}

function MapNode({ c, p, k, on, dim, onPointerDown }: { c: Character; p: Pt; k: number; on: boolean; dim: boolean; onPointerDown: (e: React.PointerEvent) => void }) {
  const url = useThumbUrl(c.mainAssetId);
  const clip = 'clip-' + c.id;
  return (
    <g transform={`translate(${p.x},${p.y})`} className={'node' + (on ? ' on' : '') + (dim ? ' dim' : '')} onPointerDown={onPointerDown} role="button" aria-label={c.name}>
      <clipPath id={clip}><circle r={R} /></clipPath>
      <circle r={R + 3} className="node-ring" />
      <circle r={R} className="node-bg" />
      {url ? <image href={url} x={-R} y={-R} width={R * 2} height={R * 2} clipPath={`url(#${clip})`} preserveAspectRatio="xMidYMin slice" /> : <text textAnchor="middle" dy="8" className="node-initial">{c.name.slice(0, 1)}</text>}
      {/* 図を縮小しても、名前が画面上で11px より小さくならないようにする（拡大しているときは13pxのまま） */}
      {(() => {
        const fs = Math.max(13, 11 / Math.max(k, 0.01));
        return nameLines(c.name).map((line, i) => (
          <text key={i} y={R + 4 + fs * (1.05 + i * 1.2)} textAnchor="middle" className="node-name" style={{ fontSize: fs, strokeWidth: fs * 0.3 }}>{line}</text>
        ));
      })()}
    </g>
  );
}
