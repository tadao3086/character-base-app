import { Icon } from '../components/Icon';
import { useRef, useState } from 'react';
import { useQuery } from '../lib/hooks';
import {
  getSetting, setSetting, listCharacters, listAssets, purgeCharacter, purgeAsset, restoreCharacter, restoreAsset,
  getAssetCategories, addAssetCategory, removeAssetCategory, getCustomFields, removeCustomField, listTags, deleteTag,
  listAllVariants, restoreVariant, purgeVariant, listWorlds, restoreWorld, purgeWorld, listWorks, restoreWork, purgeWork,
  listAllLifeEvents, restoreLifeEvent, purgeLifeEvent, listRelationships, restoreRelationship, purgeRelationship,
  listPrompts, restorePrompt, purgePrompt, listContents, restoreContent, purgeContent, listMaps, restoreMap, purgeMap,
} from '../db/repo';
import { exportAll, inspectBackup, applyRestore, STORE_LABEL, type RestorePlan, type RestoreMode } from '../backup/backup';
import { shareOrDownload, formatBytes } from '../lib/image';
import { Collapsible, Empty, Modal, formatDate, useConfirm, useToast } from '../components/ui';
import { Thumb } from '../components/common';
import { hasPuppets, removePuppets, restorePuppets } from '../lib/puppets';
import { applyTheme, type ThemeMode } from '../lib/theme';
import { checkServerVersion } from '../lib/update';
import { requestPersist } from '../db/db';
import { forgetImageCache } from '../lib/hooks';
import { FIELD_TABS } from '../fields';
import { SettingsIOPanel } from '../components/SettingsIO';
import { checkData, repairData, type CheckReport } from '../db/integrity';
import { errMsg } from '../components/ui';
import { MmbDevicePanel } from '../components/MmbDevicePanel';

declare const __APP_VERSION__: string;
declare const __BUILD_ID__: string;

export function SettingsPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const { data: last } = useQuery(() => getSetting<number | null>('lastBackupAt', null));
  const { data: theme } = useQuery(() => getSetting<ThemeMode>('theme', 'system'));
  const { data: puppets } = useQuery(hasPuppets);
  const { data: storage } = useQuery(async () => {
    const est = navigator.storage?.estimate ? await navigator.storage.estimate() : null;
    const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : null;
    return { usage: est?.usage ?? null, quota: est?.quota ?? null, persisted };
  });
  const [busy, setBusy] = useState('');
  const [plan, setPlan] = useState<RestorePlan | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const backup = async () => {
    setBusy('backup');
    try {
      const { blob, filename } = await exportAll();
      await shareOrDownload(blob, filename);
      toast(`バックアップを書き出しました（${formatBytes(blob.size)}）`);
    } catch (e) {
      toast('書き出せませんでした：' + errMsg(e), 'error');
    } finally {
      setBusy('');
    }
  };

  const pick = async (f?: File) => {
    if (!f) return;
    setBusy('inspect');
    try {
      setPlan(await inspectBackup(f));
    } catch (e) {
      toast(errMsg(e), 'error');
    } finally {
      setBusy('');
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="page narrow">
      <h1 className="page-title">設定</h1>

      <MmbDevicePanel onReceived={async (f) => setPlan(await inspectBackup(f))} />

      <section className="card-section">
        <h2>バックアップ</h2>
        <p className="muted small">データはこの端末のブラウザに保存されています。ブラウザのデータ削除や機種変更に備え、ときどきバックアップも書き出してください。</p>
        <div className="kv"><span>最終バックアップ</span><strong>{last ? formatDate(last) : 'まだありません'}</strong></div>
        <div className="row-wrap">
          <button className="btn btn-primary" onClick={backup} disabled={!!busy}>{busy === 'backup' ? '作成中…' : <><Icon n="download" size={16} />全データをバックアップ（画像込みZIP）</>}</button>
          <button className="btn" onClick={() => fileRef.current?.click()} disabled={!!busy}>{busy === 'inspect' ? '確認中…' : <><Icon n="upload" size={16} />バックアップから復元</>}</button>
        </div>
        <p className="muted small">キャラ1人だけのバックアップは、各キャラのページの「このキャラをバックアップ」から作れます。iPhoneでは書き出し時に「"ファイル"に保存」を選ぶと残しておけます。</p>
        <input ref={fileRef} type="file" accept=".zip,application/zip" hidden onChange={(e) => pick(e.target.files?.[0])} />
      </section>

      <section className="card-section">
        <h2>キャラ設定の書き出し・取り込み</h2>
        <SettingsIOPanel />
      </section>

      <section className="card-section">
        <h2>表示</h2>
        <div className="seg seg-wide" role="group" aria-label="テーマ">
          {([['system', '端末に合わせる'], ['light', 'ライト'], ['dark', 'ダーク']] as [ThemeMode, string][]).map(([k, l]) => (
            <button key={k} className={theme === k ? 'on' : ''} onClick={async () => { applyTheme(k); await setSetting('theme', k); }}>{l}</button>
          ))}
        </div>
      </section>

      <section className="card-section">
        <h2>データ</h2>
        <div className="kv"><span>使用量</span><strong>{storage?.usage != null ? formatBytes(storage.usage) : '—'}{storage?.quota ? ` / 目安上限 ${formatBytes(storage.quota)}` : ''}</strong></div>
        <div className="kv">
          <span>データの保護</span>
          <strong>{storage?.persisted ? '保護されています' : '未保護（ホーム画面に追加すると消えにくくなります）'}</strong>
        </div>
        {!storage?.persisted && <button className="btn btn-sm" onClick={async () => toast((await requestPersist()) ? 'データを保護しました' : 'このブラウザでは保護を設定できませんでした', 'info')}>保護をお願いする</button>}
        <a className="more-item" href="#/trash"><span className="nav-icon"><Icon n="trash" size={20} /></span><span>ごみ箱（削除したデータの復元）</span><span className="chev-r"><Icon n="chevron-right" size={18} /></span></a>
        <div className="row-wrap">
          {busy === 'puppets' ? (
            <button className="btn" disabled>入れています…</button>
          ) : puppets ? (
            <button className="btn btn-danger-ghost" onClick={async () => {
              if (await confirm({ title: 'パペットマンを消しますか？', body: '最初から入っている見本のキャラ「パペットマン」と「パペットマン（女の子Ver.）」を、設定画と一緒にごみ箱へ移します。ごみ箱から戻せます。あなたが登録したデータは消えません。', ok: 'ごみ箱へ移す', danger: true })) {
                const n = await removePuppets();
                toast(n ? 'パペットマンをごみ箱へ移しました（ごみ箱から戻せます）' : 'パペットマンは入っていません');
              }
            }}>パペットマンを消す</button>
          ) : (
            <button className="btn" onClick={async () => {
              setBusy('puppets');
              try {
                const n = await restorePuppets();
                forgetImageCache();
                toast(n ? 'パペットマンを入れ直しました' : 'パペットマンはもう入っています');
              } catch (e) {
                toast('入れ直せませんでした：' + errMsg(e), 'error');
              } finally {
                setBusy('');
              }
            }}>パペットマンを入れ直す</button>
          )}
        </div>
      </section>

      <Collapsible title="データの点検・修復" defaultOpen={false}><DataCheck /></Collapsible>
      <Collapsible title="素材カテゴリーの管理" defaultOpen={false}><CategoryManager /></Collapsible>
      <Collapsible title="独自項目の管理" defaultOpen={false}><CustomFieldManager /></Collapsible>
      <Collapsible title="タグの管理" defaultOpen={false}><TagManager /></Collapsible>

      <section className="card-section">
        <h2>アプリについて</h2>
        <div className="kv"><span>バージョン</span><strong>v{__APP_VERSION__}（{__BUILD_ID__}）</strong></div>
        <button className="btn btn-sm" onClick={async () => {
          const r = await checkServerVersion();
          if (!r) return toast('サーバーに接続できませんでした（オフライン？）', 'info');
          if (r.build === __BUILD_ID__) toast('最新版です（サーバーと同じ版）');
          else { toast('新しい版があります。読み込み直します…', 'info'); setTimeout(() => location.reload(), 800); }
        }}>最新版か確認</button>
        <p className="muted small">データはこの端末に保存されます。本人が自動同期を開始した場合だけ、自分用のクラウドにも保存します。</p>
      </section>

      {plan && <RestoreModal plan={plan} onClose={() => setPlan(null)} onBackupFirst={backup} />}
    </div>
  );
}

function RestoreModal({ plan, onClose, onBackupFirst }: { plan: RestorePlan; onClose: () => void; onBackupFirst: () => Promise<void> }) {
  const toast = useToast();
  const [mode, setMode] = useState<RestoreMode>('add-skip');
  const [busy, setBusy] = useState(false);
  const [agree, setAgree] = useState(false);
  const m = plan.manifest;
  const nChars = plan.rows.characters?.length ?? 0;
  const nAssets = plan.rows.assets?.length ?? 0;
  const nImg = plan.blobs.size;

  const run = async () => {
    setBusy(true);
    try {
      const r = await applyRestore(plan, mode);
      forgetImageCache();
      toast(`復元しました（追加 ${r.added}・更新 ${r.updated}・スキップ ${r.skipped}）`);
      onClose();
    } catch (e) {
      toast(errMsg(e), 'error');
      setBusy(false);
    }
  };

  return (
    <Modal title="バックアップから復元" onClose={() => !busy && onClose()}>
      <div className="restore">
        <div className="kv"><span>内容</span><strong>{m.kind === 'full' ? '全データ' : `キャラ単位：${m.title}`}</strong></div>
        <div className="kv"><span>作成日時</span><strong>{formatDate(m.exportedAt)}</strong></div>
        <div className="kv"><span>キャラクター</span><strong>{nChars} 人</strong></div>
        <div className="kv"><span>素材</span><strong>{nAssets} 件（画像ファイル {nImg} 件）</strong></div>
        {plan.warnings.map((w, i) => <div key={i} className="warn"><Icon n="alert" size={16} />{w}</div>)}
        {plan.totalDuplicates > 0 && (
          <div className="warn">
            すでに同じデータがあります：{plan.duplicates.map((d) => `${STORE_LABEL[d.store] ?? d.store} ${d.count}件`).join('、')}
          </div>
        )}
        {plan.sameNameCharacters.length > 0 && <div className="warn">同じ名前の別キャラがいます：{plan.sameNameCharacters.join('、')}（別々のキャラとして追加されます）</div>}

        <div className="field-label">復元のしかた</div>
        <div className="radio-list">
          <label className={mode === 'add-skip' ? 'on' : ''}><input type="radio" checked={mode === 'add-skip'} onChange={() => setMode('add-skip')} /><div><strong>追加（今のデータを残す）</strong><span>すでにあるデータはそのまま。ないものだけ追加します。</span></div></label>
          <label className={mode === 'add-update' ? 'on' : ''}><input type="radio" checked={mode === 'add-update'} onChange={() => setMode('add-update')} /><div><strong>追加＋重複はバックアップの内容で更新</strong><span>同じデータはバックアップ時点の内容に置き換えます。</span></div></label>
          <label className={mode === 'replace' ? 'on' : ''}><input type="radio" checked={mode === 'replace'} onChange={() => setMode('replace')} /><div><strong>上書き（今のデータをすべて置き換え）</strong><span>今あるデータはすべて消え、バックアップの内容だけになります。</span></div></label>
        </div>
        {mode === 'replace' && (
          <div className="danger-box">
            <p>今のデータはすべて消えます。先に今の状態をバックアップしておくと安心です。</p>
            <button className="btn btn-sm" onClick={onBackupFirst}><Icon n="download" size={16} />今のデータを先にバックアップ</button>
            <label className="check"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /> 今のデータが消えることを理解しました</label>
          </div>
        )}
        <p className="muted small">途中で失敗した場合は自動で取り消され、今のデータは変更されません。</p>
        <div className="row-end">
          <button className="btn" onClick={onClose} disabled={busy}>やめる</button>
          <button className={'btn ' + (mode === 'replace' ? 'btn-danger' : 'btn-primary')} disabled={busy || (mode === 'replace' && !agree)} onClick={run}>
            {busy ? '復元中…' : '復元する'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function DataCheck() {
  const toast = useToast();
  const [report, setReport] = useState<CheckReport | null>(null);
  const [busy, setBusy] = useState(false);
  const rows: [keyof CheckReport, string][] = [
    ['orphanSettings', '持ち主のいない設定項目'], ['orphanLinks', '紐付け先が無い画像の紐付け'], ['orphanWorkChars', '紐付け先が無い出演情報'],
    ['orphanRelations', '相手がいない人物関係'], ['orphanEvents', '持ち主のいない人生の出来事'], ['orphanVariants', '持ち主のいない派生デザイン'],
    ['badMainAssets', '見つからないメイン画像'], ['missingThumbs', '一覧用サムネイルの欠け（作り直せます）'], ['missingBlobs', '元画像が見つからない素材（情報は残します）'],
  ];
  return (
    <div className="data-check">
      <p className="muted small">データの中に、紐付け先が消えたものや欠けたサムネイルが無いかを調べます。調べるだけでは何も変わりません。</p>
      <button className="btn" disabled={busy} onClick={async () => { setBusy(true); try { setReport(await checkData()); } finally { setBusy(false); } }}>{busy ? '点検中…' : <><Icon n="search" size={16} />点検する</>}</button>
      {report && (
        report.total === 0 ? <div className="ok-box"><Icon n="check" size={16} />問題は見つかりませんでした</div> : (
          <>
            <ul className="simple-list">
              {rows.filter(([k]) => (report[k] as string[]).length).map(([k, label]) => <li key={k}><span>{label}</span><strong>{(report[k] as string[]).length}件</strong></li>)}
            </ul>
            <button className="btn btn-primary" disabled={busy} onClick={async () => {
              setBusy(true);
              try {
                const n = await repairData(report);
                forgetImageCache();
                toast(`${n}件を修復しました`);
                setReport(await checkData());
              } catch (e) {
                toast('修復できませんでした：' + errMsg(e), 'error');
              } finally { setBusy(false); }
            }}>修復する</button>
            <p className="muted small">修復では、紐付け先が無いデータを片付け、サムネイルを作り直します。キャラ・作品・素材そのものは消しません。</p>
          </>
        )
      )}
    </div>
  );
}

function CategoryManager() {
  const toast = useToast();
  const confirm = useConfirm();
  const { data: cats } = useQuery(getAssetCategories);
  const [name, setName] = useState('');
  return (
    <div>
      <div className="tag-input-row">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="新しいカテゴリー名" />
        <button className="btn btn-sm" disabled={!name.trim()} onClick={async () => { await addAssetCategory(name); toast('追加しました'); setName(''); }}>追加</button>
      </div>
      <div className="chips">
        {(cats ?? []).map((c) => (
          <span key={c} className="chip chip-edit">{c}
            {c !== 'その他' && <button aria-label={c + 'を削除'} onClick={async () => { if (await confirm({ title: `カテゴリー「${c}」を一覧から外しますか？`, body: 'このカテゴリーの素材は消えません（カテゴリー名もそのまま残ります）。', ok: '外す' })) { await removeAssetCategory(c); toast('外しました'); } }}><Icon n="x" size={14} /></button>}
          </span>
        ))}
      </div>
    </div>
  );
}

function CustomFieldManager() {
  const toast = useToast();
  const confirm = useConfirm();
  const { data } = useQuery(getCustomFields);
  if (!data?.length) return <div className="muted small">まだありません。キャラのページの各タブの下にある「＋ 独自の項目を追加」から作れます。</div>;
  return (
    <ul className="simple-list">
      {data.map((f) => (
        <li key={f.key}>
          <span>{f.label}</span><span className="muted small">{FIELD_TABS.find((t) => t.key === f.tab)?.label}タブ</span>
          <button className="btn btn-sm btn-ghost" onClick={async () => { if (await confirm({ title: `項目「${f.label}」を削除しますか？`, ok: '削除', danger: true })) { await removeCustomField(f.key); toast('削除しました'); } }}>削除</button>
        </li>
      ))}
    </ul>
  );
}

function TagManager() {
  const toast = useToast();
  const confirm = useConfirm();
  const { data } = useQuery(listTags);
  if (!data?.length) return <div className="muted small">まだタグはありません。</div>;
  return (
    <div className="chips">
      {data.map((t) => (
        <span key={t.id} className="chip chip-edit">
          <a href={'#/characters?tag=' + t.id}>#{t.name}</a>
          <button aria-label={t.name + 'を削除'} onClick={async () => { if (await confirm({ title: `タグ「${t.name}」を削除しますか？`, body: 'キャラや素材からこのタグが外れます。', ok: '削除', danger: true })) { await deleteTag(t.id); toast('削除しました'); } }}><Icon n="x" size={14} /></button>
        </span>
      ))}
    </div>
  );
}

export function TrashPage() {
  const toast = useToast();
  const confirm = useConfirm();
  const { data: chars } = useQuery(async () => (await listCharacters(true)).filter((c) => c.deletedAt).sort((a, b) => b.deletedAt! - a.deletedAt!));
  const { data: assets } = useQuery(async () => (await listAssets(true)).filter((a) => a.deletedAt).sort((a, b) => b.deletedAt! - a.deletedAt!));
  const { data: variants } = useQuery(async () => (await listAllVariants(true)).filter((v) => v.deletedAt));
  const { data: worlds } = useQuery(async () => (await listWorlds(true)).filter((w) => w.deletedAt));
  const { data: allChars } = useQuery(() => listCharacters(true));
  const { data: works } = useQuery(async () => (await listWorks(true)).filter((w) => w.deletedAt));
  const { data: events } = useQuery(async () => (await listAllLifeEvents(true)).filter((e) => e.deletedAt));
  const { data: rels } = useQuery(async () => (await listRelationships(true)).filter((r) => r.deletedAt));
  const { data: prompts } = useQuery(async () => (await listPrompts(true)).filter((r) => r.deletedAt));
  const { data: contents } = useQuery(async () => (await listContents(true)).filter((r) => r.deletedAt));
  const { data: maps } = useQuery(async () => (await listMaps(true)).filter((r) => r.deletedAt));
  const charName = (id: string) => allChars?.find((c) => c.id === id)?.name ?? '?';
  const empty = chars && assets && variants && worlds && works && events && rels && prompts && contents && maps && chars.length + assets.length + variants.length + worlds.length + works.length + events.length + rels.length + prompts.length + contents.length + maps.length === 0;

  const purgeAll = async () => {
    if (!(await confirm({ title: 'ごみ箱を空にしますか？', body: '中のキャラと素材を完全に削除します。元に戻せません。', ok: '完全に削除', danger: true }))) return;
    for (const c of chars ?? []) await purgeCharacter(c.id);
    for (const a of assets ?? []) { await purgeAsset(a.id); forgetImageCache(a.id); }
    for (const v of variants ?? []) await purgeVariant(v.id);
    for (const w of worlds ?? []) await purgeWorld(w.id);
    for (const w of works ?? []) await purgeWork(w.id);
    for (const e of events ?? []) await purgeLifeEvent(e.id);
    for (const r of rels ?? []) await purgeRelationship(r.id);
    for (const p of prompts ?? []) await purgePrompt(p.id);
    for (const c of contents ?? []) await purgeContent(c.id);
    for (const m of maps ?? []) await purgeMap(m.id);
    toast('ごみ箱を空にしました');
  };

  return (
    <div className="page narrow">
      <h1 className="page-title">ごみ箱</h1>
      <p className="muted small">削除したキャラや素材はここに残ります。「元に戻す」で復元できます。自動では消えません。</p>
      {empty && <Empty icon="trash" title="ごみ箱は空です" />}
      {!!chars?.length && (
        <section className="block">
          <h2>キャラクター</h2>
          <ul className="trash-list">
            {chars.map((c) => (
              <li key={c.id}>
                <Thumb assetId={c.mainAssetId} className="trash-img" />
                <div className="trash-body"><strong>{c.name}</strong><span className="muted small">{formatDate(c.deletedAt)} 削除</span></div>
                <button className="btn btn-sm" onClick={async () => { await restoreCharacter(c.id); toast(`「${c.name}」を元に戻しました`); }}>元に戻す</button>
                <button className="btn btn-sm btn-danger-ghost" onClick={async () => { if (await confirm({ title: `「${c.name}」を完全に削除しますか？`, body: '設定・紐付けも消えます（画像そのものは素材ライブラリに残ります）。元に戻せません。', ok: '完全に削除', danger: true })) { await purgeCharacter(c.id); toast('完全に削除しました'); } }}>完全に削除</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!!assets?.length && (
        <section className="block">
          <h2>素材</h2>
          <ul className="trash-list">
            {assets.map((a) => (
              <li key={a.id}>
                <Thumb assetId={a.width ? a.id : undefined} className="trash-img" />
                <div className="trash-body"><strong>{a.name}</strong><span className="muted small">{a.category}・{formatDate(a.deletedAt)} 削除</span></div>
                <button className="btn btn-sm" onClick={async () => { await restoreAsset(a.id); toast('元に戻しました'); }}>元に戻す</button>
                <button className="btn btn-sm btn-danger-ghost" onClick={async () => { if (await confirm({ title: '素材を完全に削除しますか？', body: '元画像も消えます。元に戻せません。', ok: '完全に削除', danger: true })) { await purgeAsset(a.id); forgetImageCache(a.id); toast('完全に削除しました'); } }}>完全に削除</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!!variants?.length && (
        <section className="block">
          <h2>派生デザイン</h2>
          <ul className="trash-list">
            {variants.map((v) => (
              <li key={v.id}>
                <Thumb assetId={v.mainAssetId} className="trash-img" />
                <div className="trash-body"><strong>{charName(v.characterId)}・{v.name}</strong><span className="muted small">{formatDate(v.deletedAt)} 削除</span></div>
                <button className="btn btn-sm" onClick={async () => { await restoreVariant(v.id); toast('元に戻しました'); }}>元に戻す</button>
                <button className="btn btn-sm btn-danger-ghost" onClick={async () => { if (await confirm({ title: '派生デザインを完全に削除しますか？', body: 'この版で変えた設定と画像の紐付けも消えます（画像そのものは素材ライブラリに残ります）。元に戻せません。', ok: '完全に削除', danger: true })) { await purgeVariant(v.id); toast('完全に削除しました'); } }}>完全に削除</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {(!!prompts?.length || !!contents?.length) && (
        <section className="block">
          <h2>プロンプト・成果物</h2>
          <ul className="trash-list">
            {(prompts ?? []).map((p) => (
              <li key={p.id}>
                <div className="trash-body"><strong>{p.title}</strong><span className="muted small">プロンプト・{formatDate(p.deletedAt)} 削除</span></div>
                <button className="btn btn-sm" onClick={async () => { await restorePrompt(p.id); toast('元に戻しました'); }}>元に戻す</button>
                <button className="btn btn-sm btn-danger-ghost" onClick={async () => { if (await confirm({ title: '完全に削除しますか？', ok: '完全に削除', danger: true })) { await purgePrompt(p.id); toast('完全に削除しました'); } }}>完全に削除</button>
              </li>
            ))}
            {(contents ?? []).map((c) => (
              <li key={c.id}>
                <Thumb assetId={c.coverAssetId} className="trash-img" />
                <div className="trash-body"><strong>{c.title}</strong><span className="muted small">成果物・{formatDate(c.deletedAt)} 削除</span></div>
                <button className="btn btn-sm" onClick={async () => { await restoreContent(c.id); toast('元に戻しました'); }}>元に戻す</button>
                <button className="btn btn-sm btn-danger-ghost" onClick={async () => { if (await confirm({ title: '完全に削除しますか？', body: '画像やファイルそのものは素材ライブラリに残ります。', ok: '完全に削除', danger: true })) { await purgeContent(c.id); toast('完全に削除しました'); } }}>完全に削除</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {(!!events?.length || !!rels?.length || !!maps?.length) && (
        <section className="block">
          <h2>人生の出来事・人物関係・相関図</h2>
          <ul className="trash-list">
            {(events ?? []).map((e) => (
              <li key={e.id}>
                <div className="trash-body"><strong>{charName(e.characterId)}：{e.title}</strong><span className="muted small">人生の出来事・{formatDate(e.deletedAt)} 削除</span></div>
                <button className="btn btn-sm" onClick={async () => { await restoreLifeEvent(e.id); toast('元に戻しました'); }}>元に戻す</button>
                <button className="btn btn-sm btn-danger-ghost" onClick={async () => { if (await confirm({ title: '完全に削除しますか？', ok: '完全に削除', danger: true })) { await purgeLifeEvent(e.id); toast('完全に削除しました'); } }}>完全に削除</button>
              </li>
            ))}
            {(maps ?? []).map((m) => (
              <li key={m.id}>
                <div className="trash-body"><strong>{m.name || '作品の相関図'}</strong><span className="muted small">相関図・{formatDate(m.deletedAt)} 削除</span></div>
                <button className="btn btn-sm" onClick={async () => { await restoreMap(m.id); toast('元に戻しました'); }}>元に戻す</button>
                <button className="btn btn-sm btn-danger-ghost" onClick={async () => { if (await confirm({ title: '相関図を完全に削除しますか？', body: 'キャラや関係のデータは消えません。', ok: '完全に削除', danger: true })) { await purgeMap(m.id); toast('完全に削除しました'); } }}>完全に削除</button>
              </li>
            ))}
            {(rels ?? []).map((r) => (
              <li key={r.id}>
                <div className="trash-body"><strong>{charName(r.fromId)} → {charName(r.toId)}{r.kind ? `（${r.kind}）` : ''}</strong><span className="muted small">人物関係・{formatDate(r.deletedAt)} 削除</span></div>
                <button className="btn btn-sm" onClick={async () => { await restoreRelationship(r.id); toast('元に戻しました'); }}>元に戻す</button>
                <button className="btn btn-sm btn-danger-ghost" onClick={async () => { if (await confirm({ title: '完全に削除しますか？', body: '関係の変化の記録も消えます。', ok: '完全に削除', danger: true })) { await purgeRelationship(r.id); toast('完全に削除しました'); } }}>完全に削除</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!!works?.length && (
        <section className="block">
          <h2>作品</h2>
          <ul className="trash-list">
            {works.map((w) => (
              <li key={w.id}>
                <Thumb assetId={w.coverAssetId} className="trash-img" />
                <div className="trash-body"><strong>{w.title}</strong><span className="muted small">{formatDate(w.deletedAt)} 削除</span></div>
                <button className="btn btn-sm" onClick={async () => { await restoreWork(w.id); toast('元に戻しました'); }}>元に戻す</button>
                <button className="btn btn-sm btn-danger-ghost" onClick={async () => { if (await confirm({ title: '作品を完全に削除しますか？', body: '登場キャラとの紐付けも消えます（キャラ自体は消えません）。元に戻せません。', ok: '完全に削除', danger: true })) { await purgeWork(w.id); toast('完全に削除しました'); } }}>完全に削除</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!!worlds?.length && (
        <section className="block">
          <h2>世界線</h2>
          <ul className="trash-list">
            {worlds.map((w) => (
              <li key={w.id}>
                <div className="trash-body"><strong>{w.name}</strong><span className="muted small">{formatDate(w.deletedAt)} 削除</span></div>
                <button className="btn btn-sm" onClick={async () => { await restoreWorld(w.id); toast('元に戻しました'); }}>元に戻す</button>
                <button className="btn btn-sm btn-danger-ghost" onClick={async () => { if (await confirm({ title: '世界線を完全に削除しますか？', body: '全キャラの、この世界線での設定も消えます。元に戻せません。', ok: '完全に削除', danger: true })) { await purgeWorld(w.id); toast('完全に削除しました'); } }}>完全に削除</button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {!empty && chars && assets && <button className="btn btn-danger-ghost btn-block" onClick={purgeAll}>ごみ箱を空にする</button>}
    </div>
  );
}
