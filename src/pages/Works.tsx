import { Icon } from '../components/Icon';
import { errMsg } from '../components/ui';
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '../lib/hooks';
import {
  listWorlds, createWorld, updateWorld, trashWorld, worldUsage,
  listWorks, getWork, createWork, updateWork, setWorkField, trashWork, listWorkCharacters, setWorkCharacter,
  removeWorkCharacter, setWorkCover, listCharacters, getCharacter, listAssets, addFiles,
  WORK_FORMATS, WORK_STATUSES, WORK_ROLES, ensureWorkMaps, listMaps,
} from '../db/repo';
import { Empty, Modal, useConfirm, useToast } from '../components/ui';
import { Thumb } from '../components/common';
import { AutoField } from '../components/autofield';
import { go, back } from '../lib/router';
import type { Character, Work, World } from '../db/types';

export function WorksPage({ query, id }: { query: URLSearchParams; id?: string }) {
  if (id === 'new') return <NewWorkPage characterId={query.get('character')} />;
  if (id) return <WorkDetailPage id={id} />;
  const tab = query.get('tab') === 'worlds' ? 'worlds' : 'works';
  return (
    <div className="page">
      <header className="page-head">
        <h1 className="page-title">作品</h1>
        {tab === 'works' && <button className="btn btn-primary" onClick={() => go('/works/new')}><Icon n="plus" size={16} />作品を登録</button>}
      </header>
      <div className="seg seg-wide works-seg" role="tablist">
        <button className={tab === 'works' ? 'on' : ''} onClick={() => location.replace('#/works')}>作品</button>
        <button className={tab === 'worlds' ? 'on' : ''} onClick={() => location.replace('#/works?tab=worlds')}>世界線</button>
      </div>
      {tab === 'worlds' ? <WorldsTab /> : <WorkList />}
    </div>
  );
}

// ---------------- 作品一覧 ----------------
function WorkList() {
  const { data: works } = useQuery(() => listWorks());
  const { data: wc } = useQuery(() => listWorkCharacters());
  const { data: chars } = useQuery(() => listCharacters());
  const [q, setQ] = useState('');
  const [format, setFormat] = useState('');
  const [status, setStatus] = useState('');
  const live = useMemo(() => new Map((chars ?? []).map((c) => [c.id, c])), [chars]);
  const castOf = (wid: string) => (wc ?? []).filter((x) => x.workId === wid && live.has(x.characterId)).map((x) => live.get(x.characterId)!);
  const list = (works ?? [])
    .filter((w) => !format || w.fields.format === format)
    .filter((w) => !status || w.fields.status === status)
    .filter((w) => {
      const t = q.trim().toLowerCase();
      if (!t) return true;
      return [w.title, ...Object.values(w.fields), ...castOf(w.id).map((c) => c.name)].join(' ').toLowerCase().includes(t);
    })
    .sort((a, b) => b.updatedAt - a.updatedAt);

  if (works && works.length === 0) {
    return <Empty icon="book" title="まだ作品はありません">漫画・アニメ・ゲーム・SNSシリーズなどを登録して、登場キャラと役割を結び付けられます。<button className="btn btn-primary" onClick={() => go('/works/new')}>＋ 最初の作品を登録</button></Empty>;
  }
  return (
    <>
      <div className="filterbar">
        <div className="searchbox small">
          <span className="search-icon"><Icon n="search" size={18} /></span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="作品名・あらすじ・登場キャラで検索" />
        </div>
        <div className="filter-row">
          <select value={format} onChange={(e) => setFormat(e.target.value)} aria-label="作品形式">
            <option value="">すべての形式</option>
            {WORK_FORMATS.map((f) => <option key={f}>{f}</option>)}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="制作状況">
            <option value="">すべての状況</option>
            {WORK_STATUSES.map((f) => <option key={f}>{f}</option>)}
          </select>
        </div>
      </div>
      {works && list.length === 0 && <Empty icon="search" title="条件に合う作品がありません" />}
      <div className="work-grid">
        {list.map((w) => {
          const cast = castOf(w.id);
          return (
            <button key={w.id} className="work-card" onClick={() => go('/works/' + w.id)}>
              <Thumb assetId={w.coverAssetId} alt={w.title} className="work-cover" />
              <div className="work-card-body">
                <div className="work-meta">
                  {w.fields.format && <span className="pill">{w.fields.format}</span>}
                  {w.fields.status && <span className={'pill st-' + WORK_STATUSES.indexOf(w.fields.status)}>{w.fields.status}</span>}
                </div>
                <div className="char-card-name">{w.title}</div>
                {w.fields.genre && <div className="char-card-sub">{w.fields.genre}</div>}
                {cast.length > 0 && (
                  <div className="cast-avatars">
                    {cast.slice(0, 5).map((c) => <Thumb key={c.id} assetId={c.mainAssetId} className="avatar" alt={c.name} />)}
                    {cast.length > 5 && <span className="avatar more">+{cast.length - 5}</span>}
                  </div>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </>
  );
}

function NewWorkPage({ characterId }: { characterId: string | null }) {
  const toast = useToast();
  // キャラ画面の「新しい作品を登録」から来たときは、そのキャラを主要人物として最初から入れる（1.16.0）
  const { data: fromChar } = useQuery(async () => (characterId ? (await getCharacter(characterId)) ?? null : null), [characterId]);
  const castChar = fromChar && !fromChar.deletedAt ? fromChar : null;
  const [title, setTitle] = useState('');
  const [format, setFormat] = useState('漫画');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!title.trim()) return;
    setBusy(true);
    try {
      const w = await createWork(title);
      await setWorkField(w.id, 'format', format);
      await setWorkField(w.id, 'status', '構想中');
      if (castChar) await setWorkCharacter(w.id, castChar.id, '主要人物');
      toast(castChar ? `「${w.title}」を登録し、${castChar.name}を登場キャラに入れました` : `「${w.title}」を登録しました`);
      location.replace('#/works/' + w.id);
    } catch (e) {
      toast('登録できませんでした：' + errMsg(e), 'error');
      setBusy(false);
    }
  };
  return (
    <div className="page narrow">
      <button className="back" onClick={() => back(castChar ? '/characters/' + castChar.id : '/works')}><Icon n="arrow-left" size={18} />戻る</button>
      <h1 className="page-title">新しい作品</h1>
      {castChar && <p className="muted small">登録すると、{castChar.name}が「主要人物」として登場キャラに入ります。役割はあとで変えられます。</p>}
      <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <label className="field">
          <span className="field-label">作品タイトル <span className="req">必須</span></span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus placeholder="例：作る側へ" />
        </label>
        <div className="field">
          <span className="field-label">作品形式</span>
          <div className="chips">
            {WORK_FORMATS.map((f) => <button type="button" key={f} className={'chip chip-click' + (format === f ? ' chip-on' : '')} onClick={() => setFormat(f)}>{f}</button>)}
          </div>
        </div>
        <button className="btn btn-primary btn-lg btn-block" disabled={!title.trim() || busy}>{busy ? '登録中…' : '登録する'}</button>
      </form>
    </div>
  );
}

// ---------------- 作品の詳細 ----------------
const WORK_FIELDS: { key: string; label: string; multiline?: boolean; placeholder?: string; type?: string }[] = [
  { key: 'genre', label: 'ジャンル', placeholder: '例：日常ファンタジー' },
  { key: 'synopsis', label: 'あらすじ', multiline: true },
  { key: 'world', label: '世界観', multiline: true },
  { key: 'theme', label: 'テーマ', multiline: true },
  { key: 'url', label: '公開先URL', placeholder: 'https://', type: 'url' },
  { key: 'memo', label: 'メモ', multiline: true },
];

function WorkDetailPage({ id }: { id: string }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { data: w, loading } = useQuery(() => getWork(id), [id]);
  const { data: cast } = useQuery(() => listWorkCharacters(id), [id]);
  const { data: chars } = useQuery(() => listCharacters());
  const [title, setTitle] = useState('');
  const [picking, setPicking] = useState<'cover' | 'cast' | null>(null);
  useEffect(() => { if (w) setTitle(w.title); }, [w?.id, w?.title]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !w) return <div className="page"><div className="muted">読み込み中…</div></div>;
  if (!w) return <div className="page"><Empty icon="help" title="作品が見つかりません"><button className="btn" onClick={() => go('/works')}>一覧へ</button></Empty></div>;
  if (w.deletedAt) return <div className="page"><Empty icon="trash" title="この作品はごみ箱にあります"><button className="btn" onClick={() => go('/trash')}>ごみ箱を開く</button></Empty></div>;

  const charMap = new Map((chars ?? []).map((c) => [c.id, c]));
  const castRows = (cast ?? []).filter((x) => charMap.has(x.characterId))
    .sort((a, b) => (WORK_ROLES.indexOf(a.role) + 99) % 99 - (WORK_ROLES.indexOf(b.role) + 99) % 99);
  const urls = (w.fields.url ?? '').split(/\s+/).filter((u) => /^https?:\/\//.test(u));

  return (
    <div className="page detail">
      <button className="back" onClick={() => back('/works')}><Icon n="arrow-left" size={18} />戻る</button>
      <div className="hero work-hero">
        <div className={'hero-img' + (w.coverAssetId ? '' : ' hero-empty')}>
          <Thumb assetId={w.coverAssetId} alt={w.title} contain />
          <button className={'hero-add' + (w.coverAssetId ? ' small' : '')} onClick={() => setPicking('cover')}>{w.coverAssetId ? '表紙を変える' : <><Icon n="plus" size={16} />表紙画像を設定</>}</button>
        </div>
        <div className="hero-info">
          <input className="name-input" value={title} aria-label="作品タイトル" onChange={(e) => setTitle(e.target.value)}
            onBlur={async () => { if (title.trim() && title !== w.title) { await updateWork(w.id, { title: title.trim() }); toast('タイトルを保存しました'); } else setTitle(w.title); }} />
          <div className="field">
            <span className="field-label">作品形式</span>
            <div className="chips">
              {WORK_FORMATS.map((f) => <button key={f} className={'chip chip-click' + (w.fields.format === f ? ' chip-on' : '')} onClick={() => setWorkField(w.id, 'format', w.fields.format === f ? '' : f)}>{f}</button>)}
            </div>
          </div>
          <div className="field">
            <span className="field-label">制作状況</span>
            <div className="chips">
              {WORK_STATUSES.map((f) => <button key={f} className={'chip chip-click' + (w.fields.status === f ? ' chip-on' : '')} onClick={() => setWorkField(w.id, 'status', w.fields.status === f ? '' : f)}>{f}</button>)}
            </div>
          </div>
          {urls.length > 0 && <div className="row-wrap">{urls.map((u) => <a key={u} className="btn btn-sm" href={u} target="_blank" rel="noreferrer"><Icon n="external" size={16} />公開先を開く</a>)}</div>}
          <div className="row-wrap">
            <button className="btn btn-sm" onClick={async () => {
              await ensureWorkMaps();
              const m = (await listMaps()).find((x) => x.workId === w.id);
              go(m ? '/relations/' + m.id : '/relations');
            }}><Icon n="network" size={16} />この作品の相関図</button>
          </div>
        </div>
      </div>

      <section className="block">
        <div className="block-head">
          <h2>登場キャラ {castRows.length}</h2>
          <button className="btn btn-sm btn-primary" onClick={() => setPicking('cast')}><Icon n="plus" size={16} />キャラを追加</button>
        </div>
        {castRows.length === 0 && <div className="muted small">まだ登場キャラがいません。「＋ キャラを追加」から選べます。</div>}
        <ul className="cast-list">
          {castRows.map((x) => {
            const c = charMap.get(x.characterId)!;
            return (
              <li key={x.id}>
                <button className="cast-who" onClick={() => go('/characters/' + c.id + '/works')}>
                  <Thumb assetId={c.mainAssetId} className="avatar lg" alt={c.name} />
                  <span>{c.name}</span>
                </button>
                <RoleSelect value={x.role} onChange={(r) => setWorkCharacter(w.id, c.id, r).then(() => toast('役割を保存しました'))} />
                <button className="icon-btn" aria-label={c.name + 'を外す'} onClick={async () => { if (await confirm({ title: `「${c.name}」をこの作品から外しますか？`, body: 'キャラ自体は消えません。', ok: '外す' })) { await removeWorkCharacter(x.id); toast('外しました'); } }}><Icon n="x" size={18} /></button>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="block">
        <h2 className="sec-title">作品情報</h2>
        <div className="card-section">
          {WORK_FIELDS.map((f) => (
            <AutoField key={f.key} label={f.label} value={w.fields[f.key] ?? ''} multiline={f.multiline} placeholder={f.placeholder} type={f.type}
              onSave={(v) => setWorkField(w.id, f.key, v)} />
          ))}
        </div>
      </section>

      <section className="block">
        <h2 className="sec-title">削除</h2>
        <div className="card-section">
          <p className="muted small">ごみ箱に移しても、キャラは消えません。「設定」→「ごみ箱」から元に戻せます。</p>
          <div className="row-wrap">
            <button className="btn btn-sm btn-danger-ghost" onClick={async () => {
              if (await confirm({ title: `「${w.title}」をごみ箱に移しますか？`, body: 'キャラは消えません。「ごみ箱」から元に戻せます。', ok: 'ごみ箱へ', danger: true })) {
                await trashWork(w.id); toast('ごみ箱に移しました'); go('/works');
              }
            }}><Icon n="trash" size={16} />この作品をごみ箱へ</button>
          </div>
        </div>
      </section>

      {picking === 'cover' && <CoverPicker work={w} onClose={() => setPicking(null)} />}
      {picking === 'cast' && <CastPicker workId={w.id} existing={castRows.map((x) => x.characterId)} chars={chars ?? []} onClose={() => setPicking(null)} />}
    </div>
  );
}

export function RoleSelect({ value, onChange }: { value: string; onChange: (r: string) => void }) {
  const custom = value && !WORK_ROLES.includes(value);
  const [other, setOther] = useState(custom ? value : '');
  const [mode, setMode] = useState(custom ? 'other' : value);
  return (
    <div className="role-select">
      <select value={mode} aria-label="役割" onChange={(e) => {
        setMode(e.target.value);
        if (e.target.value !== 'other') onChange(e.target.value);
      }}>
        <option value="">役割なし</option>
        {WORK_ROLES.map((r) => <option key={r}>{r}</option>)}
        <option value="other">その他（自由入力）</option>
      </select>
      {mode === 'other' && <input value={other} placeholder="例：語り手" onChange={(e) => setOther(e.target.value)} onBlur={() => other.trim() && onChange(other.trim())} />}
    </div>
  );
}

function CastPicker({ workId, existing, chars, onClose }: { workId: string; existing: string[]; chars: Character[]; onClose: () => void }) {
  const toast = useToast();
  const [sel, setSel] = useState<string[]>([]);
  const [role, setRole] = useState('主要人物');
  const [q, setQ] = useState('');
  const list = chars.filter((c) => !existing.includes(c.id) && c.name.includes(q.trim())).sort((a, b) => a.name.localeCompare(b.name, 'ja'));
  return (
    <Modal title="登場キャラを追加" onClose={onClose}>
      <div className="searchbox small"><span className="search-icon"><Icon n="search" size={18} /></span><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="名前で絞り込み" /></div>
      {list.length === 0 && <div className="muted small pad">追加できるキャラがいません</div>}
      <div className="pick-grid">
        {list.map((c) => {
          const on = sel.includes(c.id);
          return (
            <button key={c.id} className={'pick-card' + (on ? ' on' : '')} onClick={() => setSel(on ? sel.filter((x) => x !== c.id) : [...sel, c.id])}>
              <Thumb assetId={c.mainAssetId} className="avatar xl" alt={c.name} />
              <span>{on && <Icon n="check" size={14} />}{c.name}</span>
            </button>
          );
        })}
      </div>
      <div className="field">
        <span className="field-label">役割（あとで1人ずつ変えられます）</span>
        <div className="chips">
          {WORK_ROLES.map((r) => <button key={r} className={'chip chip-click' + (role === r ? ' chip-on' : '')} onClick={() => setRole(r)}>{r}</button>)}
        </div>
      </div>
      <div className="row-end">
        <button className="btn" onClick={onClose}>やめる</button>
        <button className="btn btn-primary" disabled={!sel.length} onClick={async () => {
          for (const id of sel) await setWorkCharacter(workId, id, role);
          toast(`${sel.length}人を追加しました`);
          onClose();
        }}>{sel.length}人を追加</button>
      </div>
    </Modal>
  );
}

function CoverPicker({ work, onClose }: { work: Work; onClose: () => void }) {
  const toast = useToast();
  const { data: assets } = useQuery(() => listAssets());
  const [busy, setBusy] = useState(false);
  const imgs = (assets ?? []).filter((a) => a.width > 0).sort((a, b) => b.createdAt - a.createdAt);
  const choose = async (id: string | undefined) => {
    await setWorkCover(work.id, id);
    toast(id ? '表紙を設定しました' : '表紙を外しました');
    onClose();
  };
  return (
    <Modal title="表紙画像" onClose={onClose}>
      <div className="row-wrap">
        <label className="btn btn-primary">
          {busy ? '保存中…' : <><Icon n="plus" size={16} />新しい画像を追加</>}
          <input type="file" accept="image/*" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            setBusy(true);
            try {
              const r = await addFiles([f], { category: 'その他' });
              if (r.ok[0]) await choose(r.ok[0].id);
              else toast('保存できませんでした', 'error');
            } finally { setBusy(false); }
          }} />
        </label>
        {work.coverAssetId && <button className="btn btn-danger-ghost" onClick={() => choose(undefined)}>表紙を外す</button>}
      </div>
      <p className="muted small">または、素材ライブラリから選んでください。</p>
      <div className="asset-grid">
        {imgs.slice(0, 60).map((a) => (
          <button key={a.id} className={'asset-btn' + (work.coverAssetId === a.id ? ' picked' : '')} onClick={() => choose(a.id)} aria-label={a.name}>
            <Thumb assetId={a.id} alt={a.name} contain />
          </button>
        ))}
      </div>
    </Modal>
  );
}

// ---------------- 世界線 ----------------
function WorldsTab() {
  const toast = useToast();
  const confirm = useConfirm();
  const { data: worlds } = useQuery(() => listWorlds());
  const { data: usage } = useQuery(worldUsage);
  const [edit, setEdit] = useState<World | 'new' | null>(null);

  return (
    <div className="worlds">
      <p className="muted small">世界線は全キャラ共通です。キャラのページで世界線を選ぶと、その世界線での違い（年齢・職業・衣装・性格など）だけを設定できます。基本設定は書き換わりません。</p>
      <button className="btn btn-primary" onClick={() => setEdit('new')}><Icon n="plus" size={16} />世界線を追加</button>
      {worlds && worlds.length === 0 && <Empty icon="globe" title="まだ世界線はありません">例：本編・番外編・学園パロディ・ファンタジー世界</Empty>}
      <ul className="world-list">
        {(worlds ?? []).map((w) => (
          <li key={w.id}>
            <div className="world-body">
              <strong>{w.name}</strong>
              {w.memo && <span className="muted small world-memo">{w.memo}</span>}
              <span className="muted small">設定のあるキャラ：{usage?.get(w.id) ?? 0}人</span>
            </div>
            <div className="row-wrap">
              <button className="btn btn-sm" onClick={() => setEdit(w)}>編集</button>
              <button className="btn btn-sm btn-danger-ghost" onClick={async () => {
                if (await confirm({ title: `世界線「${w.name}」をごみ箱に移しますか？`, body: `この世界線での各キャラの設定（${usage?.get(w.id) ?? 0}人分）も一緒に見えなくなります。基本設定には影響しません。「ごみ箱」から元に戻せます。`, ok: 'ごみ箱へ', danger: true })) {
                  await trashWorld(w.id);
                  toast('ごみ箱に移しました');
                }
              }}>ごみ箱へ</button>
            </div>
          </li>
        ))}
      </ul>
      {edit && <WorldEditor world={edit === 'new' ? undefined : edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function WorldEditor({ world, onClose }: { world?: World; onClose: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(world?.name ?? '');
  const [memo, setMemo] = useState(world?.memo ?? '');
  const save = async () => {
    try {
      if (world) await updateWorld(world.id, { name: name.trim(), memo });
      else {
        const w = await createWorld(name);
        if (memo) await updateWorld(w.id, { memo });
      }
      toast('保存しました');
      onClose();
    } catch (e) {
      toast('保存できませんでした：' + errMsg(e), 'error');
    }
  };
  return (
    <Modal title={world ? '世界線を編集' : '世界線を追加'} onClose={onClose} small>
      <label className="field">
        <span className="field-label">名前</span>
        <input value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="例：学園パロディ" />
      </label>
      <label className="field">
        <span className="field-label">メモ（世界観など）</span>
        <textarea rows={3} value={memo} onChange={(e) => setMemo(e.target.value)} />
      </label>
      <div className="row-end">
        <button className="btn" onClick={onClose}>やめる</button>
        <button className="btn btn-primary" disabled={!name.trim()} onClick={save}>保存</button>
      </div>
    </Modal>
  );
}
