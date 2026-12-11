// MANGA MASTER BASE とつないで、ほかの端末（iPhone ⇄ PC）へ全データを送る・受け取る。
// ・つなぎ先は、本人が貼った連携コードの住所（本人の MANGA MASTER BASE）だけ。ほかの所には送らない
// ・連携コードは、この端末の中（localStorage）だけに置く。バックアップ・送るデータには入れない
// ・送るのはバックアップと同じZIP。箱の1件は約1.8MBまでなので、文字（base64）にして「かけら」に分けて入れる
// ・受け取ったものは、いつものバックアップの復元と同じ画面で、中身を確かめてから入れる（勝手に上書きしない）
// ・箱は一時置き場。受け取らなくても7日で自動で消える

export const MMB_KIND = 'cb-backup';
export const PART_CHARS = 1_500_000;
const LINK_KEY = 'cb-mmb-link';
const DEVICE_KEY = 'cb-device';

export interface MmbLink {
  base: string; // 本人の MANGA MASTER BASE の住所（https://…）
  code: string; // 連携コード（mmbl_…）
  name?: string;
}

/** 貼った文（https://…/link/mmbl_…）を、住所とコードに分ける。鍵のない http は使わない */
export function parseLinkPaste(text: string): { base: string; code: string } | null {
  const m = text.trim().match(/^(https:\/\/[a-z0-9.-]+(?::\d{2,5})?)\/link\/(mmbl_[\w-]{20,100})$/i);
  if (m) return { base: m[1], code: m[2] };
  const local = text.trim().match(/^(http:\/\/(?:localhost|127\.0\.0\.1):\d{2,5})\/link\/(mmbl_[\w-]{20,100})$/);
  return local ? { base: local[1], code: local[2] } : null;
}
export function loadLink(): MmbLink | null {
  try {
    const v = JSON.parse(localStorage.getItem(LINK_KEY) ?? 'null') as MmbLink | null;
    return v && typeof v.base === 'string' && typeof v.code === 'string' && parseLinkPaste(`${v.base}/link/${v.code}`) ? v : null;
  } catch {
    return null;
  }
}
export function saveLink(l: MmbLink | null) {
  try {
    if (l) localStorage.setItem(LINK_KEY, JSON.stringify(l));
    else localStorage.removeItem(LINK_KEY);
  } catch {
    /* 保存できない端末では、その場だけ使う */
  }
}

// ---------------- この端末の目印 ----------------
export function guessDeviceName(ua: string, touch: number): string {
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1)) return 'iPad';
  if (/Macintosh/.test(ua)) return 'Mac';
  if (/Android/.test(ua)) return 'Android';
  if (/Windows/.test(ua)) return 'Windows';
  return 'ほかの端末';
}
export function thisDevice(): { id: string; name: string } {
  const name = typeof navigator === 'undefined' ? 'ほかの端末' : guessDeviceName(navigator.userAgent, navigator.maxTouchPoints ?? 0);
  try {
    const saved = localStorage.getItem(DEVICE_KEY);
    if (saved && /^[\w-]{6,80}$/.test(saved)) return { id: saved, name };
    const id = `dev_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    localStorage.setItem(DEVICE_KEY, id);
    return { id, name };
  } catch {
    return { id: 'dev_unknown', name };
  }
}

// ---------------- 文字にする・かけらに分ける ----------------
export function bytesToB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function b64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
export function splitParts(text: string, size = PART_CHARS): string[] {
  const out: string[] = [];
  for (let i = 0; i < text.length; i += size) out.push(text.slice(i, i + size));
  return out.length ? out : [''];
}

// ---------------- 箱の中身 ----------------
export interface BoxItem {
  id: string;
  title: string;
  meta: { kind: string; projectName?: string; batch?: string; part?: number; parts?: number; device?: string; deviceName?: string };
  size: number;
  createdAt: string;
}
export interface BoxGroup {
  batch: string;
  ids: string[]; // かけらの順
  name: string;
  deviceName: string;
  mine: boolean; // この端末が送ったもの
  complete: boolean;
  size: number;
  createdAt: string;
}
export function groupItems(items: BoxItem[], myDevice: string): BoxGroup[] {
  const map = new Map<string, BoxItem[]>();
  for (const it of items) {
    if (it.meta.kind !== MMB_KIND || !it.meta.batch) continue;
    map.set(it.meta.batch, [...(map.get(it.meta.batch) ?? []), it]);
  }
  return [...map.entries()]
    .map(([batch, list]) => {
      const sorted = [...list].sort((a, b) => (a.meta.part ?? 0) - (b.meta.part ?? 0));
      const parts = sorted[0].meta.parts ?? 1;
      const nums = new Set(sorted.map((x) => x.meta.part));
      return {
        batch,
        ids: sorted.map((x) => x.id),
        name: sorted[0].meta.projectName ?? sorted[0].title,
        deviceName: sorted[0].meta.deviceName ?? 'ほかの端末',
        mine: sorted[0].meta.device === myDevice,
        complete: Array.from({ length: parts }, (_, i) => i + 1).every((n) => nums.has(n)),
        size: sorted.reduce((a, x) => a + x.size, 0),
        createdAt: sorted[sorted.length - 1].createdAt,
      };
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

// ---------------- サーバーとのやり取り（本人の MANGA MASTER BASE だけ） ----------------
export class MmbLinkError extends Error {
  constructor(message: string, public status = 0) {
    super(message);
  }
}
async function call<T>(l: { base: string; code: string }, path: string, init: RequestInit = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${l.base}${path}`, { ...init, headers: { Authorization: `Bearer ${l.code}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) }, credentials: 'omit', cache: 'no-store' });
  } catch {
    throw new MmbLinkError('MANGA MASTER BASE につながりませんでした（電波を確かめてください）。');
  }
  const body = (await r.json().catch(() => null)) as (T & { ok?: boolean; error?: string }) | null;
  if (r.status === 404 && (!body?.error || body.error === 'not found')) throw new MmbLinkError('MANGA MASTER BASE が古い版です。MANGA MASTER BASE を新しい版にしてから試してください。', 404);
  if (!r.ok || !body || body.ok === false) throw new MmbLinkError(body?.error ?? `うまくいきませんでした（${r.status}）。`, r.status);
  return body;
}

/** つながるか確かめる（CHARACTER BASE 用のコードか） */
export async function hello(l: { base: string; code: string }): Promise<{ name: string }> {
  const r = await call<{ name: string; for?: string }>(l, '/link/v1/hello');
  if (r.for !== 'cb') throw new MmbLinkError('これは MANGA BLOCKING 用の連携コードです。MANGA MASTER BASE の「設定」→「CHARACTER BASEとの連携」で、CHARACTER BASE 用のコードを作ってください。');
  return { name: r.name };
}
export const listBox = (l: MmbLink) => call<{ items: BoxItem[] }>(l, '/link/v1/cb/items').then((r) => r.items ?? []);
const getPart = (l: MmbLink, id: string) => call<{ item: { body: string } }>(l, `/link/v1/cb/items/${encodeURIComponent(id)}`).then((r) => r.item.body);
export const doneItem = (l: MmbLink, id: string) => call(l, `/link/v1/cb/items/${encodeURIComponent(id)}/done`, { method: 'POST' });

/** 全データ（バックアップZIP）を送る。途中で失敗したら、入れたかけらを消す */
export async function sendBackup(l: MmbLink, zip: Blob, name: string, onProgress?: (done: number, total: number) => void): Promise<{ parts: number }> {
  const text = bytesToB64(new Uint8Array(await zip.arrayBuffer()));
  const parts = splitParts(text);
  const me = thisDevice();
  const batch = `snd_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const sent: string[] = [];
  try {
    for (let i = 0; i < parts.length; i++) {
      onProgress?.(i, parts.length);
      const meta = { kind: MMB_KIND, projectName: name, batch, part: i + 1, parts: parts.length, device: me.id, deviceName: me.name };
      const r = await call<{ id: string }>(l, '/link/v1/cb/items', { method: 'POST', body: JSON.stringify({ title: name, meta, body: parts[i] }) });
      sent.push(r.id);
    }
    onProgress?.(parts.length, parts.length);
  } catch (e) {
    for (const id of sent) await doneItem(l, id).catch(() => undefined);
    throw e;
  }
  return { parts: parts.length };
}

/** 届いたものを1つのZIPファイルに戻す（まだ保存しない。復元の画面で確かめてから入れる） */
export async function fetchBackup(l: MmbLink, g: BoxGroup): Promise<File> {
  if (!g.complete) throw new MmbLinkError('まだ全部届いていません。少し待ってから試してください。');
  let text = '';
  for (const id of g.ids) text += await getPart(l, id);
  let bytes: Uint8Array;
  try {
    bytes = b64ToBytes(text);
  } catch {
    throw new MmbLinkError('届いたデータが壊れています。送った端末から、もう一度送ってください。');
  }
  return new File([bytes as BlobPart], `${g.name}.zip`, { type: 'application/zip' });
}

/** 箱から消す（受け取り終えた・送るのを取り消した） */
export async function removeGroup(l: MmbLink, g: BoxGroup): Promise<void> {
  for (const id of g.ids) await doneItem(l, id).catch(() => undefined);
}
