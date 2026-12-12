// 新しい版のお知らせ（配布版）。配布元の release.json と、いまの版を比べる。
// しっかりコース：GitHub の「最新版を取り込む」で更新。手軽コース：開き直すと新しくなる
import { useEffect, useState } from 'react';

declare const __APP_VERSION__: string;
const REPO = 'character-base-app';
const RELEASE_URL = `https://raw.githubusercontent.com/tadao3086/${REPO}/main/release.json`;
const GUIDE_URL = 'https://github.com/tadao3086/manga-master-base-app#%E6%9B%B4%E6%96%B0%E3%81%AB%E3%81%A4%E3%81%84%E3%81%A6';
const SEEN_KEY = 'update-notice-dismissed';

/** a が b より新しいか（1.2.10 > 1.2.9） */
export function isNewer(a: string, b: string): boolean {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  }
  return false;
}

export function UpdateNotice({ current = __APP_VERSION__ }: { current?: string }) {
  const [latest, setLatest] = useState<{ version: string; notes?: string } | null>(null);
  useEffect(() => {
    if (!navigator.onLine) return;
    let alive = true;
    fetch(RELEASE_URL, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { version?: string; notes?: string } | null) => {
        if (!alive || !j?.version || !isNewer(j.version, current)) return;
        try {
          if (localStorage.getItem(SEEN_KEY) === j.version) return;
        } catch {
          /* 覚えられない端末では毎回出す */
        }
        setLatest({ version: j.version, notes: j.notes });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [current]);
  if (!latest) return null;
  return (
    <div role="status" style={{ border: '1px solid #c9b88a', background: '#fff8e6', color: '#3a3320', borderRadius: 12, padding: '10px 12px', margin: '8px 0', fontSize: 14, lineHeight: 1.6 }}>
      <strong>新しい版 {latest.version} があります</strong>（いまは {current}）
      {latest.notes && <div>{latest.notes}</div>}
      <div>
        手軽コースの人は、アプリを開き直すと新しくなります。しっかりコースの人は、自分の GitHub の「Actions」→「最新版を取り込む」で更新できます。{' '}
        <a href={GUIDE_URL} target="_blank" rel="noopener noreferrer">
          更新のしかた
        </a>
      </div>
      <button
        type="button"
        style={{ marginTop: 6, border: '1px solid #c9b88a', background: '#fff', borderRadius: 8, padding: '4px 10px', fontSize: 13, color: 'inherit' }}
        onClick={() => {
          try {
            localStorage.setItem(SEEN_KEY, latest.version);
          } catch {
            /* 何もしない */
          }
          setLatest(null);
        }}
      >
        この版のお知らせを閉じる
      </button>
    </div>
  );
}
