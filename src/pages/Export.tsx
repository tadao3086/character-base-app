import { Icon } from '../components/Icon';
import { errMsg } from '../components/ui';
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '../lib/hooks';
import { listCharacters, listAllVariants, listWorlds, listWorks, listWorkCharacters } from '../db/repo';
import {
  PURPOSES, SECTIONS, TARGET_AIS, sectionsFor, buildDoc, toMarkdown, toPlain, toJson, toZip, defaultImages, defaultPrompts, imagesFor, promptsFor,
  type ExportOptions, type SectionKey, type ExportDoc, type TargetAI,
} from '../lib/export';
import { buildHandoffPayload, handoffText } from '../lib/handoff';

declare const __APP_VERSION__: string;
import { Collapsible, Empty, copyText, useToast } from '../components/ui';
import { Thumb } from '../components/common';
import { CharChips, Stars } from '../components/picker';
import { shareOrDownload, formatBytes } from '../lib/image';
import { go } from '../lib/router';

type Fmt = 'md' | 'txt' | 'json';

function stamp() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

export function ExportPage({ query }: { query: URLSearchParams }) {
  const toast = useToast();
  const { data: chars } = useQuery(() => listCharacters());
  const { data: variants } = useQuery(() => listAllVariants());
  const { data: worlds } = useQuery(() => listWorlds());
  const { data: works } = useQuery(() => listWorks());
  const [ids, setIds] = useState<string[]>(query.get('character') ? [query.get('character')!] : []);
  const [purpose, setPurpose] = useState(() => { try { return localStorage.getItem('cb-export-purpose') || 'illust'; } catch { return 'illust'; } });
  // 渡すAI（端末ごとに覚える。''＝指定しない）
  const [ai, setAi] = useState<TargetAI>(() => { try { const v = localStorage.getItem('cb-export-ai'); return v === 'claude' || v === 'nb3' || v === 'chatgpt' ? v : ''; } catch { return ''; } });
  const [sections, setSections] = useState<SectionKey[]>(() => sectionsFor(purpose, ai));
  const [workId, setWorkId] = useState('');
  const [worldId, setWorldId] = useState('');
  const [vmap, setVmap] = useState<Record<string, string>>(query.get('variant') && query.get('character') ? { [query.get('character')!]: query.get('variant')! } : {});
  const [includeDraft, setIncludeDraft] = useState(false);
  const [preamble, setPreamble] = useState(true);
  const [imageIds, setImageIds] = useState<Record<string, string[]>>({});
  const [promptIds, setPromptIds] = useState<Record<string, string[]>>({});
  const [doc, setDoc] = useState<ExportDoc | null>(null);
  const [fmt, setFmt] = useState<Fmt>('md');
  const [busy, setBusy] = useState(false);
  const [handoffBusy, setHandoffBusy] = useState(false);
  // 選んだキャラだけの受け渡し（1.16.0）。キャラ画面から来たときは、そのキャラを最初から選んでおく
  const [pickOpen, setPickOpen] = useState(false);
  const [pickIds, setPickIds] = useState<string[]>(query.get('character') ? [query.get('character')!] : []);
  const { data: cast } = useQuery(() => listWorkCharacters());
  const castWorks = useMemo(() => {
    const live = new Set((chars ?? []).map((c) => c.id));
    return (works ?? [])
      .map((w) => ({ id: w.id, title: w.title, ids: [...new Set((cast ?? []).filter((r) => r.workId === w.id && live.has(r.characterId)).map((r) => r.characterId))] }))
      .filter((w) => w.ids.length > 0);
  }, [works, cast, chars]);
  const copyHandoff = async (only?: string[]) => {
    setHandoffBusy(true);
    try {
      const text = handoffText(await buildHandoffPayload(__APP_VERSION__, only), !!only);
      const ok = await copyText(text);
      toast(ok ? (only ? `${only.length}人をコピーしました。MANGA BLOCKING に貼り付けてください` : 'コピーしました。MANGA BLOCKING か MANGA MASTER BASE に貼り付けてください') : 'コピーできませんでした', ok ? 'ok' : 'error');
    } catch (e) {
      toast('コピーできませんでした：' + errMsg(e), 'error');
    } finally {
      setHandoffBusy(false);
    }
  };

  const p = PURPOSES.find((x) => x.key === purpose)!;

  // 用途・渡すAIを変えたら、項目と画像・プロンプトの初期選択を作り直す
  useEffect(() => {
    setSections(sectionsFor(purpose, ai));
    if (ai) setFmt('md');
    try { localStorage.setItem('cb-export-purpose', purpose); localStorage.setItem('cb-export-ai', ai); } catch { /* noop */ }
  }, [purpose, ai]); // eslint-disable-line react-hooks/exhaustive-deps
  const selKey = ids.join(',') + '|' + purpose + '|' + JSON.stringify(vmap);
  useEffect(() => {
    let alive = true;
    (async () => {
      const im: Record<string, string[]> = {};
      const pm: Record<string, string[]> = {};
      for (const id of ids) {
        im[id] = await defaultImages(id, vmap[id], purpose);
        pm[id] = await defaultPrompts(id, vmap[id], purpose);
      }
      if (alive) { setImageIds(im); setPromptIds(pm); }
    })();
    return () => { alive = false; };
  }, [selKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const opts: ExportOptions = { ai, characterIds: ids, purpose, sections, workId: workId || null, worldId: worldId || null, variants: vmap, includeDraft, preamble, imageIds, promptIds };
  const optKey = JSON.stringify(opts);
  useEffect(() => {
    if (!ids.length) { setDoc(null); return; }
    let alive = true;
    buildDoc(opts).then((d) => alive && setDoc(d));
    return () => { alive = false; };
  }, [optKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const text = useMemo(() => (doc ? (fmt === 'md' ? toMarkdown(doc) : fmt === 'txt' ? toPlain(doc) : toJson(doc)) : ''), [doc, fmt]);
  const baseName = `制作資料_${p.label}_${(doc?.characters.map((c) => c.name).join('・') ?? '').slice(0, 30)}_${stamp()}`.replace(/[\\/:*?"<>|\s]/g, '_');
  const emptyChars = doc?.characters.filter((c) => !c.sections.length && !c.life && !c.relations && !c.works && !c.images && !c.prompts) ?? [];
  const nImages = Object.values(imageIds).reduce((n, a) => n + a.length, 0);

  if (chars && chars.length === 0) return <div className="page narrow"><h1 className="page-title">制作資料出力</h1><Empty icon="export" title="まずキャラを登録してください"><button className="btn btn-primary" onClick={() => go('/characters/new')}>＋ キャラを登録</button></Empty></div>;

  return (
    <div className="page export-page">
      <h1 className="page-title">制作資料出力</h1>
      <p className="muted small">キャラと用途を選ぶと、保存済みの設定から資料を自動で組み立てます（AIは使いません）。ChatGPTやClaudeにそのまま貼り付けられます。</p>

      <section className="card-section handoff-section">
        <h2>ほかのアプリへ渡す</h2>
        <p className="muted small">キャラの設定（文字だけ）をコピーして、MANGA BLOCKING（キャラ登録）や MANGA MASTER BASE（CHARACTER BASE 連携）に貼り付けます。画像は入りません。</p>
        <button className="btn btn-primary wide" disabled={handoffBusy} onClick={() => void copyHandoff()}>
          <Icon n="copy" size={16} />{handoffBusy ? '用意しています…' : '全員をコピー（2アプリ共通）'}
        </button>
        <p className="muted small">MANGA MASTER BASE には、こちらの全員の方を貼ってください（貼った内容で写しを丸ごと入れ替えるため）。</p>
        <button className={'btn wide' + (pickOpen ? ' on' : '')} aria-expanded={pickOpen} onClick={() => setPickOpen(!pickOpen)}>
          <Icon n="check" size={16} />選んだキャラだけコピー（MANGA BLOCKING用）
        </button>
        {pickOpen && (
          <div className="handoff-pick">
            {castWorks.length > 0 && (
              <>
                <p className="muted small">作品の登場キャラをまとめて選ぶ</p>
                <div className="chips">
                  {castWorks.map((w) => (
                    <button key={w.id} className="chip chip-click" onClick={() => setPickIds([...new Set([...pickIds, ...w.ids])])}>
                      <Icon n="plus" size={14} />{w.title}（{w.ids.length}人）
                    </button>
                  ))}
                </div>
              </>
            )}
            <p className="muted small">キャラを選ぶ（もう一度押すと外れます）</p>
            <CharChips chars={chars ?? []} value={pickIds} onChange={setPickIds} />
            <div className="row-wrap">
              <button className="btn btn-primary" disabled={!pickIds.length || handoffBusy} onClick={() => void copyHandoff(pickIds)}>
                <Icon n="copy" size={16} />{pickIds.length ? `${pickIds.length}人をコピー` : 'キャラを選んでください'}
              </button>
              {pickIds.length > 0 && <button className="btn btn-ghost" onClick={() => setPickIds([])}>選び直す</button>}
            </div>
          </div>
        )}
      </section>

      <section className="card-section">
        <h2>① キャラを選ぶ</h2>
        <CharChips chars={chars ?? []} value={ids} onChange={setIds} />
      </section>

      <section className="card-section">
        <h2>② 用途を選ぶ</h2>
        <div className="purpose-grid">
          {PURPOSES.map((x) => (
            <button key={x.key} className={'purpose' + (purpose === x.key ? ' on' : '')} onClick={() => setPurpose(x.key)}>
              <strong>{x.label}</strong>
              <span>{x.sections.map((s) => SECTIONS.find((y) => y.key === s)!.label).slice(0, 4).join('・')}{x.sections.length > 4 ? '…' : ''}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="card-section">
        <h2>③ どのAIに渡す？</h2>
        <div className="purpose-grid ai-grid">
          <button className={'purpose' + (ai === '' ? ' on' : '')} onClick={() => setAi('')}>
            <strong>指定しない</strong>
            <span>今と同じ資料</span>
          </button>
          {TARGET_AIS.map((x) => (
            <button key={x.key} className={'purpose' + (ai === x.key ? ' on' : '')} onClick={() => setAi(x.key)}>
              <strong>{x.label}</strong>
              <span>{x.sub}</span>
            </button>
          ))}
        </div>
        <p className="muted small">選ぶと、出す項目と前置き文がそのAI向けに切り替わります（「細かい設定」で変えることもできます）。</p>
      </section>

      {ids.length > 0 && (
        <Collapsible title="④ 細かい設定（作品・世界線・派生デザイン・項目・画像・プロンプト）" defaultOpen={false}>
          <div className="export-opts">
            <div className="field-grid">
              <label className="field">
                <span className="field-label">対象作品（作品情報を先頭に付けます）</span>
                <select value={workId} onChange={(e) => setWorkId(e.target.value)}>
                  <option value="">指定しない</option>
                  {(works ?? []).map((w) => <option key={w.id} value={w.id}>{w.title}</option>)}
                </select>
              </label>
              <label className="field">
                <span className="field-label">世界線（その世界線での変更を反映）</span>
                <select value={worldId} onChange={(e) => setWorldId(e.target.value)}>
                  <option value="">基本設定</option>
                  {(worlds ?? []).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </label>
            </div>
            {ids.map((id) => {
              const vs = (variants ?? []).filter((v) => v.characterId === id);
              if (!vs.length) return null;
              const c = chars?.find((x) => x.id === id);
              return (
                <label key={id} className="field">
                  <span className="field-label">{c?.name}の派生デザイン</span>
                  <select value={vmap[id] ?? ''} onChange={(e) => setVmap({ ...vmap, [id]: e.target.value })}>
                    <option value="">基本（通常版）</option>
                    {vs.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                  </select>
                </label>
              );
            })}

            <div className="field">
              <span className="field-label">出力する項目</span>
              <div className="chips">
                {SECTIONS.map((s) => {
                  const on = sections.includes(s.key);
                  return <button key={s.key} className={'chip chip-click' + (on ? ' chip-on' : '')} onClick={() => setSections(on ? sections.filter((x) => x !== s.key) : [...sections, s.key])}>{on ? <Icon n="check" size={14} /> : ''}{s.label}</button>;
                })}
              </div>
              <button className="btn btn-sm btn-ghost" onClick={() => setSections(sectionsFor(purpose, ai))}>「{p.label}{ai ? `・${TARGET_AIS.find((x) => x.key === ai)!.label}` : ''}」のおすすめに戻す</button>
            </div>

            <label className="check"><input type="checkbox" checked={includeDraft} onChange={(e) => setIncludeDraft(e.target.checked)} /> 仮設定も含める（「（仮）」の印付き）</label>
            <label className="check"><input type="checkbox" checked={preamble} onChange={(e) => setPreamble(e.target.checked)} /> 先頭にAIへの前置き文を付ける</label>

            {sections.includes('images') && ids.map((id) => <ImagePick key={id + (vmap[id] ?? '')} characterId={id} variantId={vmap[id]} name={chars?.find((c) => c.id === id)?.name ?? ''} value={imageIds[id] ?? []} onChange={(v) => setImageIds({ ...imageIds, [id]: v })} />)}
            {sections.includes('prompts') && ids.map((id) => <PromptPick key={id + (vmap[id] ?? '')} characterId={id} variantId={vmap[id]} name={chars?.find((c) => c.id === id)?.name ?? ''} value={promptIds[id] ?? []} onChange={(v) => setPromptIds({ ...promptIds, [id]: v })} />)}
          </div>
        </Collapsible>
      )}

      {ids.length === 0 && <Empty icon="export" title="キャラを選ぶと、ここに資料ができあがります" />}

      {doc && (
        <section className="card-section output" id="export-output">
          <div className="output-head">
            <h2>⑤ できあがった資料</h2>
            <div className="seg" role="tablist" aria-label="形式">
              <button className={fmt === 'md' ? 'on' : ''} onClick={() => setFmt('md')}>Markdown</button>
              <button className={fmt === 'txt' ? 'on' : ''} onClick={() => setFmt('txt')}>テキスト</button>
              <button className={fmt === 'json' ? 'on' : ''} onClick={() => setFmt('json')}>JSON</button>
            </div>
          </div>
          {emptyChars.length > 0 && <div className="warn">{emptyChars.map((c) => c.name).join('、')}は、この用途で出せる設定がまだありません（確定の項目がない、または項目のチェックが外れています）。</div>}
          <pre className="output-text" aria-label="出力内容">{text}</pre>
          <div className="row-wrap">
            <button className="btn btn-primary" onClick={async () => toast((await copyText(text)) ? 'コピーしました（AIに貼り付けられます）' : 'コピーできませんでした')}><Icon n="copy" size={16} />コピー</button>
            <button className="btn" onClick={() => shareOrDownload(new Blob([text], { type: fmt === 'json' ? 'application/json' : 'text/plain' }), `${baseName}.${fmt}`)}><Icon n="download" size={16} />.{fmt}で保存</button>
            <button className="btn" disabled={busy} onClick={async () => {
              setBusy(true);
              try {
                const blob = await toZip(doc, opts);
                await shareOrDownload(blob, `${baseName}.zip`);
                toast(`ZIPを作りました（${formatBytes(blob.size)}）`);
              } catch (e) {
                toast('ZIPを作れませんでした：' + errMsg(e), 'error');
              } finally { setBusy(false); }
            }}>{busy ? 'ZIP作成中…' : <><Icon n="download" size={16} />{`ZIPで保存（画像${nImages}枚）`}</>}</button>
          </div>
          <p className="muted small">{text.length.toLocaleString()}文字・ZIPには、設定資料（.md／.json）・参考画像（元の画質）・プロンプトが、キャラごとのフォルダに入ります。</p>
        </section>
      )}
      {doc && (
        <div className="export-sticky">
          <button className="btn" onClick={() => document.getElementById('export-output')?.scrollIntoView({ behavior: 'smooth' })}><Icon n="arrow-down" size={16} />資料を見る</button>
          <button className="btn btn-primary" onClick={async () => toast((await copyText(text)) ? 'コピーしました（AIに貼り付けられます）' : 'コピーできませんでした')}><Icon n="copy" size={16} />コピー</button>
        </div>
      )}
    </div>
  );
}

function ImagePick({ characterId, variantId, name, value, onChange }: { characterId: string; variantId?: string; name: string; value: string[]; onChange: (v: string[]) => void }) {
  const { data } = useQuery(() => imagesFor(characterId, variantId), [characterId, variantId]);
  if (!data) return null;
  return (
    <div className="field">
      <span className="field-label">{name}の参考画像（{value.length}枚選択中）</span>
      {data.length === 0 && <div className="muted small">画像がありません</div>}
      <div className="asset-grid picker-grid">
        {data.map(({ asset, official, variant }) => {
          const on = value.includes(asset.id);
          return (
            <button key={asset.id} className={'asset-btn' + (on ? ' picked' : '')} onClick={() => onChange(on ? value.filter((x) => x !== asset.id) : [...value, asset.id])} aria-label={asset.name}>
              <Thumb assetId={asset.id} contain />
              {on && <span className="pick-check"><Icon n="check" size={14} /></span>}
              {(official || variant) && <span className="official-badge">{variant ? '派生' : '公式'}</span>}
              <span className="pick-cat">{asset.category}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function PromptPick({ characterId, variantId, name, value, onChange }: { characterId: string; variantId?: string; name: string; value: string[]; onChange: (v: string[]) => void }) {
  const { data } = useQuery(() => promptsFor(characterId, variantId), [characterId, variantId]);
  if (!data) return null;
  return (
    <div className="field">
      <span className="field-label">{name}のプロンプト（{value.length}件選択中）</span>
      {data.length === 0 && <div className="muted small">紐付いたプロンプトがありません</div>}
      <ul className="prompt-pick">
        {data.map((pr) => {
          const on = value.includes(pr.id);
          return (
            <li key={pr.id}>
              <label className="check">
                <input type="checkbox" checked={on} onChange={() => onChange(on ? value.filter((x) => x !== pr.id) : [...value, pr.id])} />
                <span>{pr.title}<small className="muted">　{pr.kind}</small></span>
              </label>
              <Stars value={pr.rating ?? 0} size="sm" />
            </li>
          );
        })}
      </ul>
    </div>
  );
}
