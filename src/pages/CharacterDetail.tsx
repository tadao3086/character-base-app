import { Icon } from '../components/Icon';
import { errMsg } from '../components/ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '../lib/hooks';
import {
  getCharacter, getSettings, updateCharacter, trashCharacter, listTags, linksForTarget, listAssets,
  reorderLinks, getCustomFields, addCustomField, removeCustomField, setLockMany, listHistory, revertFromHistory,
  listVariants, listWorlds, listAllVariants, worksForCharacter, listWorks, setWorkCharacter, removeWorkCharacter,
} from '../db/repo';
import { RoleSelect } from './Works';
import { LifeTab } from '../components/life';
import { RelationEditor, RelationList } from '../components/relations';
import { listRelationships, listCharacters, listPrompts, getVariant, addFiles, getAssetCategories } from '../db/repo';
import type { Relationship } from '../db/types';
import type { CharacterSetting, CharacterHistory, Scope } from '../db/types';
import { BASE_SCOPE } from '../db/types';
import { ScopeBar, ScopePanel, parseScope, scopeQuery } from '../components/scope';
import { FIELD_MAP } from '../fields';
import { colorsToText } from '../lib/settingsIO';
import { formatDate, copyText } from '../components/ui';
import { FIELD_TABS, LONG_FIELDS } from '../fields';
import { Thumb, TagEditor, setupLabel } from '../components/common';
import { Collapsible, Empty, Modal, useConfirm, useToast } from '../components/ui';
import { FieldInput, customToDef, parseColors } from '../components/fields';
import { AssetGrid, AssetViewer, Uploader } from '../components/assets';
import { go, back, takeKeptScroll } from '../lib/router';
import { exportCharacter } from '../backup/backup';
import { shareOrDownload } from '../lib/image';
import { SettingsIOPanel } from '../components/SettingsIO';
import { SaveStatusLine, SaveErrorBox } from '../components/SaveStatus';
import { trackSave } from '../lib/saveStatus';
import { listLifeEvents, getAsset } from '../db/repo';
import { MoreMenu } from '../components/ui';

/** 「出演：作品名」から出演作品タブを開いたとき、表示後にタブの位置まで下げるための印（キャラのID） */
let pendingTabsScroll: string | null = null;

const TABS = [{ key: 'images', label: '画像' }, ...FIELD_TABS.map((t) => ({ key: t.key, label: t.label })), { key: 'life', label: '人生' }, { key: 'relations', label: '関係' }, { key: 'works', label: '出演作品' }, { key: 'history', label: '履歴' }];

export function CharacterDetailPage({ id, tab = 'profile', query }: { id: string; tab?: string; query?: URLSearchParams }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { data: c, loading } = useQuery(() => getCharacter(id), [id]);
  const { data: settings } = useQuery(() => getSettings(id), [id]);
  const scope = parseScope(query?.get('scope'));
  const isOverride = !!(scope.variantId || scope.worldId);
  const { data: scopeSettings } = useQuery(() => (isOverride ? getSettings(id, scope) : Promise.resolve([])), [id, scope.variantId, scope.worldId]);
  const { data: variants } = useQuery(() => listVariants(id), [id]);
  const { data: worlds } = useQuery(() => listWorlds());
  const variant = scope.variantId ? variants?.find((v) => v.id === scope.variantId) : undefined;
  const world = scope.worldId ? worlds?.find((w) => w.id === scope.worldId) : undefined;
  const q = scopeQuery(scope);
  const { data: tags } = useQuery(listTags);
  // メイン画像の縦横比（枠の形を画像に合わせる）
  const heroId = (scope.variantId ? variants?.find((v) => v.id === scope.variantId)?.mainAssetId : undefined) ?? c?.mainAssetId;
  const { data: heroInfo } = useQuery(() => (heroId ? getAsset(heroId) : Promise.resolve(undefined)), [heroId]);
  // タブごとの入力済みの数（開かなくても埋まり具合が分かるように）
  const { data: counts } = useQuery(async () => {
    const [links, life, rels, cast, works, hist, custom] = await Promise.all([
      linksForTarget(id), listLifeEvents(id), listRelationships(), worksForCharacter(id), listWorks(), listHistory(id), getCustomFields(),
    ]);
    const workIds = new Set(works.map((w) => w.id));
    const castIds = new Set(cast.map((r) => r.workId));
    return {
      images: links.length, life: life.length, history: hist.length,
      relations: rels.filter((r) => r.fromId === id || r.toId === id).length,
      works: cast.filter((r) => workIds.has(r.workId)).length,
      // 名前の下の「出演：作品名」用（作品画面と同じ並び）
      workTitles: works.filter((w) => castIds.has(w.id)).map((w) => w.title),
      custom,
    };
  }, [id]);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [io, setIo] = useState(false);

  // スマホで、選んでいるタブが見える位置まで横に送る
  const tabsRef = useRef<HTMLDivElement>(null);
  const stickyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = tabsRef.current, on = box?.querySelector<HTMLElement>('a.on');
    if (box && on) box.scrollLeft = Math.max(0, on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2);
  }, [tab, !!c]);
  // タブ列の左右に続きがあるか（あれば端に「‹」「›」を出す）
  const [more, setMore] = useState({ left: false, right: false });
  useEffect(() => {
    const box = tabsRef.current;
    if (!box) return;
    const check = () => {
      const left = box.scrollLeft > 4, right = box.scrollLeft + box.clientWidth < box.scrollWidth - 4;
      setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
    };
    check();
    box.addEventListener('scroll', check, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(check) : undefined;
    ro?.observe(box);
    window.addEventListener('resize', check);
    return () => { box.removeEventListener('scroll', check); ro?.disconnect(); window.removeEventListener('resize', check); };
  }, [!!c, counts]); // eslint-disable-line react-hooks/exhaustive-deps
  // 名前の下の「出演：作品名」から来たとき、出演作品タブが表示されたらタブの位置まで下げる
  // （タブを切り替えると画面ごと作り直されるので、印は画面の外に置く）
  const [worksJump, setWorksJump] = useState(0);
  useEffect(() => {
    if (pendingTabsScroll !== id || tab !== 'works' || !c) return;
    pendingTabsScroll = null;
    const down = () => {
      const el = stickyRef.current;
      if (el && Math.abs(el.getBoundingClientRect().top - 8) > 24) window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - 8), behavior: 'smooth' });
    };
    // 画像などの読み込みで位置がずれることがあるので、少し後にもう一度合わせる
    const t1 = window.setTimeout(down, 80), t2 = window.setTimeout(down, 700);
    return () => { window.clearTimeout(t1); window.clearTimeout(t2); };
  }, [id, tab, !!c, worksJump]); // eslint-disable-line react-hooks/exhaustive-deps
  // 同じキャラの中でタブを切り替えたとき：見ていた場所を保つ。タブより下を見ていたら、タブが画面の上に来る位置にする
  useEffect(() => {
    if (!c) return;
    const y = takeKeptScroll();
    if (y == null || y <= 0) return;
    const keep = () => {
      const el = stickyRef.current;
      const tabsTop = el ? el.getBoundingClientRect().top + window.scrollY - (parseFloat(getComputedStyle(el).top) || 0) : y;
      window.scrollTo(0, Math.min(y, tabsTop));
    };
    keep();
    const t = window.setTimeout(keep, 60);
    return () => window.clearTimeout(t);
  }, [tab, !!c]); // eslint-disable-line react-hooks/exhaustive-deps
  const slideTabs = (dir: 1 | -1) => {
    const box = tabsRef.current;
    if (box) box.scrollBy({ left: dir * Math.max(120, box.clientWidth * 0.7), behavior: 'smooth' });
  };
  useEffect(() => {
    if (c) setName(c.name);
  }, [c?.id, c?.name]); // eslint-disable-line react-hooks/exhaustive-deps

  if (loading && !c) return <div className="page"><div className="muted">読み込み中…</div></div>;
  if (!c) return <div className="page"><Empty icon="help" title="キャラクターが見つかりません"><button className="btn" onClick={() => go('/characters')}>一覧へ</button></Empty></div>;
  if (c.deletedAt) return (
    <div className="page"><Empty icon="trash" title="このキャラはごみ箱にあります"><button className="btn" onClick={() => go('/trash')}>ごみ箱を開く</button></Empty></div>
  );

  const filled = (settings ?? []).filter((s) => s.value.trim()).length;
  const st = setupLabel(filled);
  const values = Object.fromEntries((settings ?? []).map((s) => [s.fieldKey, s.value]));
  const settingMap = Object.fromEntries((settings ?? []).map((s) => [s.fieldKey, s]));
  const nDraft = (settings ?? []).filter((s) => s.value.trim() && s.status === 'draft').length;
  const nLocked = (settings ?? []).filter((s) => s.value.trim() && s.locked).length;
  const overrideMap = Object.fromEntries((scopeSettings ?? []).map((s) => [s.fieldKey, s]));
  const shown = (k: string) => (isOverride && overrideMap[k]?.value.trim() ? overrideMap[k].value : values[k]);
  const catch_ = shown('catchcopy');
  const heroAsset = variant?.mainAssetId ?? c.mainAssetId;
  const heroColors = parseColors(shown('imageColors') ?? '');
  const heroR = heroInfo?.width && heroInfo.height ? Math.max(0.5, Math.min(2.4, heroInfo.width / heroInfo.height)) : 0.75;
  const heroWide = heroR >= 1.15;
  // PCでの画像の幅：横長は広く、縦長は高さ320pxに収まる幅（プロフィールの最初の項目が最初の画面に見えるように）
  const heroW = heroWide ? 440 : Math.round(Math.max(180, Math.min(260, 320 * heroR)));
  const heroStyle = { '--hero-r': String(heroR), '--hero-w': heroW + 'px' } as React.CSSProperties;

  const saveName = async () => {
    const n = name.trim();
    if (!n) {
      setName(c.name);
      toast('名前は空にできません', 'error');
      return;
    }
    if (n === c.name) return;
    try {
      await trackSave('名前', () => updateCharacter(c.id, { name: n }), errMsg);
      toast('名前を保存しました');
    } catch (e) {
      toast('保存できませんでした：' + errMsg(e), 'error');
    }
  };

  // 名前の下の「出演：作品名」から、出演作品タブを開いてタブの位置まで下げる
  // （画面の切り替えでいったん一番上に戻るので、出演作品タブが表示されたあとで下げる：下の useEffect）
  const openWorks = () => {
    pendingTabsScroll = c.id;
    const target = `#/characters/${c.id}/works${q}`;
    if (location.hash === target) setWorksJump((n) => n + 1);
    else location.replace(target);
  };

  const doBackup = async () => {
    setBusy(true);
    try {
      const { blob, filename } = await exportCharacter(c.id);
      await shareOrDownload(blob, filename);
      toast('このキャラのバックアップを書き出しました');
    } catch (e) {
      toast('書き出せませんでした：' + errMsg(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const doTrash = async () => {
    if (await confirm({ title: `「${c.name}」をごみ箱に移しますか？`, body: '設定や画像の紐付けはそのまま残り、「設定」→「ごみ箱」から元に戻せます。', ok: 'ごみ箱へ', danger: true })) {
      await trashCharacter(c.id);
      toast('ごみ箱に移しました');
      go('/characters');
    }
  };

  return (
    <div className="page detail">
      <button className="back" onClick={() => back('/characters')}><Icon n="arrow-left" size={18} />戻る</button>
      <div className={'hero' + (heroWide ? ' wide' : '')} style={heroStyle}>
        <div className="hero-media">
        <div className={'hero-img' + (heroAsset ? '' : ' hero-empty')}>
          <Thumb key={heroAsset} assetId={heroAsset} alt={c.name} contain />
          {!heroAsset && <HeroAdd characterId={c.id} variantId={scope.variantId ?? undefined} />}
          {(variant || world) && <span className="hero-scope">{variant ? variant.name : world!.name}</span>}
        </div>
        {heroColors.length > 0 && (
          <ul className="hero-colors" aria-label="イメージカラー">
            {heroColors.map((col, i) => (
              <li key={i}>
                <button onClick={async () => toast((await copyText(col.hex)) ? `${col.name || 'イメージカラー'}（${col.hex}）をコピーしました` : 'コピーできませんでした')} title={`${col.name ? col.name + '：' : ''}${col.hex}（タップでコピー）`}>
                  <i style={{ background: col.hex }} /><span>{col.name || col.hex}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        </div>
        <div className="hero-info">
          <input className="name-input" value={name} onChange={(e) => setName(e.target.value)} onBlur={saveName} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} aria-label="名前" />
          {shown('reading') && <div className="reading">{shown('reading')}</div>}
          {catch_ && <div className="catch">「{catch_}」</div>}
          {counts && (
            <button className="hero-works" onClick={openWorks}>
              <Icon n="book" size={15} />
              {counts.workTitles.length > 0
                ? <span><b>出演：</b>{counts.workTitles.slice(0, 2).join('、')}{counts.workTitles.length > 2 && ` ほか${counts.workTitles.length - 2}作品`}</span>
                : <span>出演作品を追加</span>}
              <Icon n="chevron-right" size={15} />
            </button>
          )}
          <div className="row-wrap">
            <button className={'btn btn-sm' + (c.favorite ? ' btn-fav' : '')} onClick={() => trackSave('お気に入り', () => updateCharacter(c.id, { favorite: !c.favorite }), errMsg).then(() => toast(c.favorite ? 'お気に入りを外しました' : 'お気に入りにしました'))}>
              <Icon n="star" size={16} fill={!!c.favorite} />お気に入り
            </button>
            <span className={'setup ' + st.cls}>{st.label}</span>
            {nDraft > 0 && <span className="setup draft" title="仮設定の項目">仮設定 {nDraft}</span>}
            {nLocked > 0 && <span className="setup" title="ロック中の項目"><Icon n="lock" size={12} />{nLocked}</span>}
          </div>
          <TagEditor compact ids={c.tagIds} tags={tags ?? []} onChange={(ids) => trackSave('タグ', () => updateCharacter(c.id, { tagIds: ids }), errMsg).then(() => toast('タグを保存しました'), () => {})} />
          <div className="hero-actions">
            <button className="btn btn-primary" onClick={() => go('/export?character=' + c.id + (scope.variantId ? '&variant=' + scope.variantId : ''))}><Icon n="export" size={16} />制作資料を作る</button>
            <MoreMenu label={busy ? '書き出し中…' : 'その他の操作'} items={[
              { label: '設定の書き出し・取り込み', icon: 'swap', hint: 'テキスト・表で書き出す／貼り付けて取り込む', onClick: () => setIo(true) },
              { label: 'このキャラをバックアップ', icon: 'download', hint: '画像込みのZIPを保存', onClick: doBackup, disabled: busy },
              'divider',
              { label: 'ごみ箱へ移す', icon: 'trash', hint: '「設定」→「ごみ箱」から元に戻せます', onClick: doTrash, danger: true },
            ]} />
          </div>
        </div>
      </div>

      <ScopeBar characterId={c.id} tab={tab} scope={scope} variants={variants ?? []} worlds={worlds ?? []} />
      {isOverride && (variant || world) && <ScopePanel characterId={c.id} variant={variant} world={world} changed={(scopeSettings ?? []).filter((s) => s.value.trim()).length} />}
      {isOverride && !variant && !world && variants && worlds && <div className="warn">この派生デザイン／世界線は見つかりません（削除された可能性があります）。<a href={`#/characters/${c.id}/${tab}`}>基本設定に戻る</a></div>}

      <div className="detail-sticky" ref={stickyRef}>
        <div className="tabs-wrap">
        {more.left && <button type="button" className="tabs-more left" aria-label="左のタブを表示" onClick={() => slideTabs(-1)}><Icon n="chevron-left" size={18} /></button>}
        <div className="tabs" role="tablist" ref={tabsRef}>
          {TABS.map((t) => {
            const badge = tabBadge(t.key, settings ?? [], counts);
            return (
              <a key={t.key} role="tab" aria-selected={tab === t.key} href={`#/characters/${c.id}/${t.key}${q}`} className={tab === t.key ? 'on' : ''} onClick={(e) => { e.preventDefault(); location.replace(`#/characters/${c.id}/${t.key}${q}`); }}>
                {t.label}
                {badge && <span className={'tab-badge' + (badge.n ? '' : ' zero')} title={badge.title}>{badge.text}</span>}
              </a>
            );
          })}
        </div>
        {more.right && <button type="button" className="tabs-more right" aria-label="右のタブを表示（ほかのタブがあります）" onClick={() => slideTabs(1)}><Icon n="chevron-right" size={18} /></button>}
        </div>
        <div className="detail-status"><SaveStatusLine /></div>
        <SaveErrorBox />
      </div>


      {io && <Modal title={`「${c.name}」の設定の書き出し・取り込み`} onClose={() => setIo(false)}><SettingsIOPanel characterId={c.id} characterName={c.name} /></Modal>}

      {tab === 'images' ? (
        world ? <div className="muted small world-img-note">世界線では、画像は基本設定と共通です。世界線ごとの見た目の違いは「外見」タブに書けます。衣装ごとの画像は「派生デザイン」で管理できます。</div>
          : <ImagesTab key={scope.variantId ?? 'base'} characterId={c.id} variantId={scope.variantId ?? undefined} />
      ) : tab === 'history' ? <HistoryTab characterId={c.id} />
        : tab === 'works' ? <WorksTab characterId={c.id} />
        : tab === 'life' ? <LifeTab characterId={c.id} />
        : tab === 'relations' ? <RelationsTab characterId={c.id} />
        : <FieldsTab key={(scope.variantId ?? '') + (scope.worldId ?? '')} characterId={c.id} tabKey={tab} values={values} settingMap={settingMap} scope={scope} overrideMap={overrideMap} />}
    </div>
  );
}

/** タブのバッジ：項目のタブは「入力済み/全項目」、それ以外は登録数 */
function tabBadge(key: string, settings: CharacterSetting[], counts?: { images: number; life: number; history: number; relations: number; works: number; workTitles: string[]; custom: { key: string; tab: string }[] }) {
  const ft = FIELD_TABS.find((t) => t.key === key);
  if (ft) {
    const keys = [...ft.sections.flatMap((s) => s.fields.map((f) => f.key)), ...(counts?.custom ?? []).filter((f) => f.tab === key).map((f) => f.key)];
    const filled = new Set(settings.filter((s) => s.value.trim()).map((s) => s.fieldKey));
    const n = keys.filter((k) => filled.has(k)).length;
    return { n, text: `${n}/${keys.length}`, title: `${keys.length}項目中 ${n}項目 入力済み` };
  }
  if (!counts) return null;
  const n = (counts as unknown as Record<string, number>)[key];
  if (typeof n !== 'number') return null;
  const unit = key === 'images' ? '枚' : '件';
  return { n, text: String(n), title: `${n}${unit}` };
}

function FieldsTab({ characterId, tabKey, values, settingMap, scope = BASE_SCOPE, overrideMap = {} }: { characterId: string; tabKey: string; values: Record<string, string>; settingMap: Record<string, CharacterSetting>; scope?: Scope; overrideMap?: Record<string, CharacterSetting> }) {
  const isOverride = !!(scope.variantId || scope.worldId);
  const toast = useToast();
  const confirm = useConfirm();
  const tab = FIELD_TABS.find((t) => t.key === tabKey) ?? FIELD_TABS[0];
  const { data: custom } = useQuery(getCustomFields);
  const [onlyFilled, setOnlyFilled] = useState(false);
  const [adding, setAdding] = useState(false);
  const myCustom = (custom ?? []).filter((f) => f.tab === tab.key);
  const sections = [...tab.sections, ...(myCustom.length ? [{ title: '独自の項目', fields: myCustom.map(customToDef) }] : [])];
  const has = (k: string) => (isOverride ? !!overrideMap[k]?.value.trim() : !!values[k]?.trim());
  const tabFilled = sections.flatMap((s) => s.fields).filter((f) => has(f.key)).length;
  const tabKeys = sections.flatMap((s) => s.fields).map((f) => f.key);
  const lockable = tabKeys.filter((k) => settingMap[k]?.value.trim() && settingMap[k].status === 'confirmed');
  const allLocked = lockable.length > 0 && lockable.every((k) => settingMap[k].locked);

  return (
    <div className="fields-tab">
      <div className="tab-tools">
        <span className="muted small">{isOverride ? `${scope.worldId ? 'この世界線' : 'この版'}で変えた項目 ${tabFilled}・空欄は基本設定の内容を使います` : `${tabFilled}項目 入力済み・空欄はタップすると入力できます`}</span>
        <label className="switch">
          <input type="checkbox" checked={onlyFilled} onChange={(e) => setOnlyFilled(e.target.checked)} />
          <span>{isOverride ? '変えた項目だけ表示' : '入力済みだけ表示'}</span>
        </label>
        {!isOverride && lockable.length > 0 && (
          <button className="btn btn-sm" onClick={async () => {
            if (allLocked && !(await confirm({ title: `${tab.label}タブのロックをすべて外しますか？`, ok: '外す' }))) return;
            const n = await setLockMany(characterId, lockable, !allLocked);
            toast(allLocked ? `${n}項目のロックを外しました` : `確定の${n}項目をロックしました`);
          }}><Icon n={allLocked ? 'unlock' : 'lock'} size={16} />{allLocked ? 'タブのロックを外す' : 'このタブの確定項目をロック'}</button>
        )}
      </div>
      {!isOverride && (
        <details className="status-legend">
          <summary><Icon n="help" size={15} />「確定」「仮設定」「ロック」のちがい</summary>
          <dl>
            <div><dt>確定</dt><dd>この内容で決まり。入力するとまずこの状態になります（表示はしません）。</dd></div>
            <div><dt><span className="status-chip draft">仮設定</span></dt><dd>まだ迷っている案。あとで見直す印です。</dd></div>
            <div><dt><span className="lock-chip"><Icon n="lock" size={13} />ロック中</span></dt><dd>決まった設定を、うっかり書き換えないように守ります。変えるときは理由を残せます。</dd></div>
          </dl>
          <p className="muted small">切り替えは、各項目の右の「…」からできます。</p>
        </details>
      )}
      {sections.map((s) => {
        const fields = onlyFilled ? s.fields.filter((f) => has(f.key)) : s.fields;
        if (!fields.length) return null;
        const n = s.fields.filter((f) => has(f.key)).length;
        return (
          <Collapsible key={s.title} title={<>{s.title} <span className="sec-count">{n}/{s.fields.length}</span></>}>
            <div className="field-grid">
              {fields.map((f) => (
                <div key={f.key} className={'field-cell' + (LONG_FIELDS.has(f.key) || (f.key.startsWith('custom:') && f.type === 'textarea') ? ' span-2' : '')}>
                  {isOverride
                    ? <FieldInput characterId={characterId} def={f} setting={overrideMap[f.key]} scope={scope} baseValue={values[f.key] ?? ''} />
                    : <FieldInput characterId={characterId} def={f} setting={settingMap[f.key]} />}
                  {f.key.startsWith('custom:') && (
                    <button className="btn btn-sm btn-ghost remove-custom" onClick={async () => {
                      if (await confirm({ title: `項目「${f.label}」を削除しますか？`, body: 'すべてのキャラからこの項目が見えなくなります（入力済みの値はデータとしては残ります）。', ok: '削除', danger: true })) {
                        await removeCustomField(f.key);
                        toast('項目を削除しました');
                      }
                    }}>この項目を削除</button>
                  )}
                </div>
              ))}
            </div>
          </Collapsible>
        );
      })}
      {onlyFilled && tabFilled === 0 && <Empty icon="pen" title={isOverride ? 'このタブで変えた項目はありません' : 'このタブはまだ白紙です'}>チェックを外すと入力欄が出ます。</Empty>}
      <button className="btn btn-block add-field" onClick={() => setAdding(true)}><Icon n="plus" size={16} />独自の項目を追加（{tab.label}タブ）</button>
      {adding && <AddFieldModal tab={tab.key} tabLabel={tab.label} onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddFieldModal({ tab, tabLabel, onClose }: { tab: string; tabLabel: string; onClose: () => void }) {
  const toast = useToast();
  const [label, setLabel] = useState('');
  const [multi, setMulti] = useState(true);
  return (
    <Modal title="独自の項目を追加" onClose={onClose} small>
      <p className="muted small">追加した項目は、すべてのキャラの「{tabLabel}」タブに表示されます。入力しなかったキャラは空欄のままで大丈夫です。</p>
      <label className="field">
        <span className="field-label">項目名</span>
        <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="例：好きな食べ物、魔法属性" autoFocus />
      </label>
      <label className="check"><input type="checkbox" checked={multi} onChange={(e) => setMulti(e.target.checked)} /> 複数行で書ける欄にする</label>
      <div className="row-end">
        <button className="btn" onClick={onClose}>やめる</button>
        <button className="btn btn-primary" disabled={!label.trim()} onClick={async () => { await addCustomField(label, tab, multi); toast(`「${label.trim()}」を追加しました`); onClose(); }}>追加</button>
      </div>
    </Modal>
  );
}

function ImagesTab({ characterId, variantId }: { characterId: string; variantId?: string }) {
  const target = variantId ?? characterId;
  const { data } = useQuery(async () => {
    const [links, assets] = await Promise.all([linksForTarget(target), listAssets()]);
    const map = new Map(assets.map((a) => [a.id, a]));
    return links.filter((l) => map.has(l.assetId)).map((l) => ({ link: l, asset: map.get(l.assetId)! }));
  }, [target]);
  // 画像カードの状態バッジ用：メイン画像と、プロンプトに紐付いている画像
  const { data: marks } = useQuery(async () => {
    const [ch, v, prompts] = await Promise.all([getCharacter(characterId), variantId ? getVariant(variantId) : Promise.resolve(undefined), listPrompts()]);
    const linked = new Set<string>();
    (await Promise.all(prompts.map((p) => linksForTarget(p.id)))).flat().forEach((l) => linked.add(l.assetId));
    return { mainId: variantId ? v?.mainAssetId : ch?.mainAssetId, linked };
  }, [characterId, variantId]);
  const [cat, setCat] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [reorder, setReorder] = useState(false);
  const items = data ?? [];
  const catsHere = useMemo(() => [...new Set(items.map((x) => x.asset.category))], [items]);
  const shown = cat ? items.filter((x) => x.asset.category === cat) : items;

  const move = async (i: number, dir: -1 | 1) => {
    const ids = items.map((x) => x.link.id);
    const a = items.indexOf(shown[i]);
    const b = items.indexOf(shown[i + dir]);
    [ids[a], ids[b]] = [ids[b], ids[a]];
    await reorderLinks(target, ids);
  };

  return (
    <div className="images-tab">
      {variantId && <div className="muted small">この派生デザイン専用の画像です。最初に登録した画像が、この版のメイン画像になります。</div>}
      <Uploader characterId={characterId} variantId={variantId} compact />
      {items.length > 0 && (
        <div className="filter-row">
          <div className="chips">
            <button className={'chip chip-click' + (!cat ? ' chip-on' : '')} onClick={() => setCat('')}>すべて {items.length}</button>
            {catsHere.map((c) => (
              <button key={c} className={'chip chip-click' + (cat === c ? ' chip-on' : '')} onClick={() => setCat(c)}>
                {c} {items.filter((x) => x.asset.category === c).length}
              </button>
            ))}
          </div>
          {shown.length > 1 && <button className={'btn btn-sm' + (reorder ? ' on' : '')} onClick={() => setReorder(!reorder)}>{reorder ? '並べ替え完了' : '並べ替え'}</button>}
        </div>
      )}
      {data && items.length === 0 && <Empty icon="image" title="まだ画像がありません">立ち絵・表情差分・キャラシートなどをまとめて登録できます。最初に登録した画像がメイン画像になります。</Empty>}
      <AssetGrid assets={shown} onOpen={(a) => setOpen(a.id)} reorder={reorder ? { move } : undefined} mainId={marks?.mainId} promptLinked={marks?.linked} />
      {items.length > 0 && <div className="muted small">画像を開いて「メイン画像にする」で、{variantId ? 'この版の' : 'カードに出る'}画像を変えられます。</div>}
      {open && <AssetViewer assetId={open} onClose={() => setOpen(null)} contextCharacterId={variantId ? undefined : characterId} contextVariantId={variantId} />}
      <CharPrompts characterId={characterId} variantId={variantId} />
    </div>
  );
}

function CharPrompts({ characterId, variantId }: { characterId: string; variantId?: string }) {
  const toast = useToast();
  const { data: prompts } = useQuery(() => listPrompts());
  const { data: variant } = useQuery(() => (variantId ? getVariant(variantId) : Promise.resolve(undefined)), [variantId]);
  const mine = (prompts ?? []).filter((p) => (variantId ? p.variantIds?.includes(variantId) : p.characterIds?.includes(characterId)))
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || b.updatedAt - a.updatedAt);
  const newUrl = '/prompts/new?character=' + characterId + (variantId ? '&variant=' + variantId + (variant?.prompt ? '&body=' + encodeURIComponent(variant.prompt) : '') : '');
  return (
    <section className="block">
      <div className="block-head">
        <h2>{variantId ? 'この版のプロンプト' : 'このキャラのプロンプト'} {mine.length}</h2>
        <div className="row-wrap">
          {!variantId && mine.length > 0 && <button className="btn btn-sm" onClick={() => go('/prompts?character=' + characterId)}>すべて見る</button>}
          <button className="btn btn-sm btn-primary" onClick={() => go(newUrl)}><Icon n="plus" size={16} />作る</button>
        </div>
      </div>
      {mine.length === 0 && <div className="muted small">まだありません。{variantId && variant?.prompt ? '「＋ 作る」で、この版の生成プロンプト欄の内容から作れます。' : ''}</div>}
      <ul className="mini-prompts">
        {mine.slice(0, 6).map((p) => (
          <li key={p.id}>
            <button className="mini-prompt-title" onClick={() => go('/prompts/' + p.id)}>
              <strong>{p.title}</strong>
              <span className="muted small">{p.kind}{p.rating ? '・評価' + p.rating : ''}</span>
            </button>
            <button className="btn btn-sm" onClick={async () => toast((await copyText(p.body)) ? 'コピーしました' : 'コピーできませんでした')}><Icon n="copy" size={16} />コピー</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function HistoryTab({ characterId }: { characterId: string }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { data: hist } = useQuery(() => listHistory(characterId), [characterId]);
  const { data: scopeNames } = useQuery(async () => {
    const [vs, ws] = await Promise.all([listAllVariants(true), listWorlds(true)]);
    return new Map([...vs.map((v) => [v.id, '派生：' + v.name] as const), ...ws.map((w) => [w.id, '世界線：' + w.name] as const)]);
  });
  const { data: custom } = useQuery(getCustomFields);
  const [field, setField] = useState('');
  const label = (k: string) => FIELD_MAP[k]?.label ?? custom?.find((c) => c.key === k)?.label ?? '独自項目（削除済み）';
  const show = (v: string, k: string) => (k === 'imageColors' ? colorsToText(v) : v);
  const list = (hist ?? []).filter((h) => !field || h.fieldKey === field);
  const keys = [...new Set((hist ?? []).map((h) => h.fieldKey))];
  const stLabel = (s?: string) => (s === 'draft' ? '仮設定' : s === 'confirmed' ? '確定' : '');

  const revert = async (h: CharacterHistory) => {
    const ok = await confirm({
      title: `「${label(h.fieldKey)}」を変更前の内容に戻しますか？`,
      body: <div className="revert-preview">{h.before.trim() ? show(h.before, h.fieldKey) : '（空欄＝未設定に戻ります）'}</div>,
      ok: '戻す',
    });
    if (!ok) return;
    try {
      await revertFromHistory(h);
      toast('元に戻しました（この操作も履歴に残ります）');
    } catch (e) {
      toast('戻せませんでした：' + errMsg(e), 'error');
    }
  };

  if (hist && hist.length === 0) return <Empty icon="history" title="まだ変更履歴はありません">設定を書き換えると、変更前の内容（旧設定）がここに残り、いつでも戻せます。</Empty>;
  return (
    <div className="history">
      {keys.length > 1 && (
        <select value={field} onChange={(e) => setField(e.target.value)} aria-label="項目で絞り込み">
          <option value="">すべての項目（{hist?.length ?? 0}件）</option>
          {keys.map((k) => <option key={k} value={k}>{label(k)}</option>)}
        </select>
      )}
      <ul className="hist-list">
        {list.map((h) => {
          const statusOnly = h.before === h.after;
          return (
            <li key={h.id}>
              <div className="hist-head">
                <strong>{label(h.fieldKey)}{(h.variantId || h.worldId) && <span className="scope-tag">{scopeNames?.get((h.variantId || h.worldId)!) ?? '削除済みの版'}</span>}</strong>
                <span className="muted small">{formatDate(h.changedAt)}</span>
              </div>
              {statusOnly ? (
                <div className="small">状態：{stLabel(h.beforeStatus)} → <strong>{stLabel(h.afterStatus)}</strong></div>
              ) : (
                <>
                  <div className="hist-old"><span className="hist-tag">旧</span>{h.before.trim() ? show(h.before, h.fieldKey) : '（未設定）'}</div>
                  <div className="hist-new"><span className="hist-tag new">新</span>{h.after.trim() ? show(h.after, h.fieldKey) : '（削除して未設定に）'}</div>
                </>
              )}
              {(h.reason || h.relatedNote) && (
                <div className="muted small">{h.reason && `理由：${h.reason}`}{h.reason && h.relatedNote && '・'}{h.relatedNote && `関連：${h.relatedNote}`}</div>
              )}
              {!statusOnly && <div className="row-end tight"><button className="btn btn-sm" onClick={() => revert(h)}><Icon n="history" size={16} />変更前に戻す</button></div>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function WorksTab({ characterId }: { characterId: string }) {
  const toast = useToast();
  const confirm = useConfirm();
  const { data: rows } = useQuery(() => worksForCharacter(characterId), [characterId]);
  const { data: works } = useQuery(() => listWorks());
  const [add, setAdd] = useState('');
  const map = new Map((works ?? []).map((w) => [w.id, w]));
  const mine = (rows ?? []).filter((r) => map.has(r.workId));
  const others = (works ?? []).filter((w) => !mine.some((r) => r.workId === w.id));
  return (
    <div className="works-tab">
      {rows && mine.length === 0 && <Empty icon="book" title="まだ出演作品はありません">下から作品を選んで追加するか、「作品」画面で作品を登録してください。</Empty>}
      <ul className="cast-list">
        {mine.map((r) => {
          const w = map.get(r.workId)!;
          return (
            <li key={r.id}>
              <button className="cast-who" onClick={() => go('/works/' + w.id)}>
                <Thumb assetId={w.coverAssetId} className="avatar lg square" alt={w.title} />
                <span>{w.title}{w.fields.format && <small className="muted">　{w.fields.format}</small>}</span>
              </button>
              <RoleSelect value={r.role} onChange={(role) => setWorkCharacter(w.id, characterId, role).then(() => toast('役割を保存しました'))} />
              <button className="icon-btn" aria-label="出演を外す" onClick={async () => { if (await confirm({ title: `「${w.title}」から外しますか？`, ok: '外す' })) { await removeWorkCharacter(r.id); toast('外しました'); } }}><Icon n="x" size={18} /></button>
            </li>
          );
        })}
      </ul>
      <div className="tag-input-row">
        <select value={add} onChange={(e) => setAdd(e.target.value)} aria-label="作品を選ぶ">
          <option value="">作品を選んで出演を追加…</option>
          {others.map((w) => <option key={w.id} value={w.id}>{w.title}</option>)}
        </select>
        <button className="btn btn-sm" disabled={!add} onClick={async () => { await setWorkCharacter(add, characterId, '主要人物'); setAdd(''); toast('出演作品に追加しました'); }}>追加</button>
      </div>
      <button className="btn btn-sm btn-ghost" onClick={() => go('/works/new?character=' + characterId)}><Icon n="plus" size={16} />新しい作品を登録</button>
    </div>
  );
}

function RelationsTab({ characterId }: { characterId: string }) {
  const { data: rels } = useQuery(() => listRelationships());
  const { data: chars } = useQuery(() => listCharacters());
  const { data: worlds } = useQuery(() => listWorlds());
  const [edit, setEdit] = useState<Relationship | { fromId: string; toId?: string; worldId?: string | null } | null>(null);
  const mine = (rels ?? []).filter((r) => r.fromId === characterId || r.toId === characterId);
  const editRel = edit && 'id' in edit ? (edit as Relationship) : undefined;
  return (
    <div className="relations-tab">
      <div className="tab-tools">
        <span className="muted small">このキャラから／このキャラへの関係 {mine.length}件</span>
        <div className="row-wrap">
          <button className="btn btn-sm" onClick={() => go('/relations?character=' + characterId)}><Icon n="network" size={16} />相関図で見る</button>
          <button className="btn btn-sm btn-primary" onClick={() => setEdit({ fromId: characterId })}><Icon n="plus" size={16} />関係を追加</button>
        </div>
      </div>
      {rels && mine.length === 0 && <Empty icon="network" title="まだ関係がありません">友人・ライバル・片思いなど、ほかのキャラとの関係を登録できます。</Empty>}
      <RelationList rels={mine} chars={chars ?? []} worlds={worlds ?? []} focusId={characterId} onEdit={(r) => setEdit(r)} />
      {edit && chars && worlds && (
        <RelationEditor key={editRel?.id ?? JSON.stringify(edit)} rel={editRel} init={editRel ? undefined : edit} chars={chars} worlds={worlds} all={rels ?? []} onClose={() => setEdit(null)} onOpen={(r) => setEdit(r as Relationship)} />
      )}
    </div>
  );
}

/** キャラの顔（メイン画像）がまだないとき、上の大きな枠から直接画像を選んで登録する */
function HeroAdd({ characterId, variantId }: { characterId: string; variantId?: string }) {
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const run = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    try {
      const cats = await getAssetCategories();
      const category = cats.includes('立ち絵') ? '立ち絵' : cats[0] ?? 'その他';
      // 最初の画像は、そのままメイン画像になる
      const r = await addFiles(files, { category, characterId: variantId ? undefined : characterId, variantId });
      if (r.ok.length) toast(`画像を${r.ok.length}件保存しました（カテゴリー：${category}）`);
      if (r.failed.length) toast(`保存できませんでした（${r.failed[0].reason}）`, 'error');
    } catch (e) {
      toast('保存できませんでした：' + errMsg(e), 'error');
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };
  return (
    <>
      <button className="hero-add" disabled={busy} onClick={() => inputRef.current?.click()}>{busy ? '保存中…' : <><Icon n="plus" size={16} />画像を追加</>}</button>
      <input ref={inputRef} type="file" multiple accept="image/*" hidden onChange={(e) => run(Array.from(e.target.files ?? []))} />
    </>
  );
}
