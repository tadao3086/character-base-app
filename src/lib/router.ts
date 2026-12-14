// シンプルなハッシュ式ルーター（オフラインでも確実に動く）
import { useEffect, useState } from 'react';

export interface Route {
  path: string; // 例: /characters/abc
  parts: string[];
  query: URLSearchParams;
}

function parse(): Route {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  return { path, parts: path.split('/').filter(Boolean), query: new URLSearchParams(qs || '') };
}

// 同じキャラの中でタブを切り替えたときの、切り替える前のスクロール位置（画面が作り直されるので外に置く）
let keptScroll: number | null = null;
export function takeKeptScroll(): number | null {
  const y = keptScroll;
  keptScroll = null;
  return y;
}

export function useRoute(): Route {
  const [r, setR] = useState(parse);
  useEffect(() => {
    let prev = parse().path;
    const h = () => {
      const next = parse();
      // 同じキャラの中でタブを切り替えたときは、見ていた場所を保つ
      const key = (path: string) => path.split('/').slice(0, 3).join('/');
      const sameChar = prev.startsWith('/characters/') && key(prev) === key(next.path);
      prev = next.path;
      keptScroll = sameChar ? window.scrollY : null;
      setR(next);
      if (!sameChar) window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', h);
    return () => window.removeEventListener('hashchange', h);
  }, []);
  return r;
}

export function go(path: string) {
  location.hash = path;
}

export function back(fallback = '/') {
  if (history.length > 1) history.back();
  else go(fallback);
}
