import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { subscribe, getChangeCounter } from '../db/db';
import { getThumbBlob, getAssetBlob } from '../db/repo';

/** DBが変わるたびに再取得する */
export function useQuery<T>(fn: () => Promise<T>, deps: unknown[] = []): { data: T | undefined; loading: boolean; error?: Error } {
  const version = useSyncExternalStore(subscribe, getChangeCounter);
  const [state, setState] = useState<{ data: T | undefined; loading: boolean; error?: Error }>({ data: undefined, loading: true });
  useEffect(() => {
    let alive = true;
    fn().then(
      (data) => alive && setState({ data, loading: false }),
      (error) => alive && setState((s) => ({ data: s.data, loading: false, error })),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, ...deps]);
  return state;
}

// サムネイルURLのキャッシュ（同じ画像を何度も読まない）
const thumbCache = new Map<string, string>();
const fullCache = new Map<string, string>();

export function useThumbUrl(assetId: string | undefined, full = false): string | undefined {
  const cache = full ? fullCache : thumbCache;
  const [url, setUrl] = useState<string | undefined>(assetId ? cache.get(assetId) : undefined);
  useEffect(() => {
    if (!assetId) {
      setUrl(undefined);
      return;
    }
    const hit = cache.get(assetId);
    if (hit) {
      setUrl(hit);
      return;
    }
    let alive = true;
    (full ? getAssetBlob(assetId) : getThumbBlob(assetId)).then(async (b) => {
      if (!b && !full) b = await getAssetBlob(assetId); // サムネイルが無い場合は元画像
      if (!b || !alive) return;
      const u = URL.createObjectURL(b);
      cache.set(assetId, u);
      setUrl(u);
    });
    return () => {
      alive = false;
    };
  }, [assetId, full, cache]);
  return url;
}

export function forgetImageCache(assetId?: string) {
  for (const c of [thumbCache, fullCache]) {
    if (assetId) {
      const u = c.get(assetId);
      if (u) URL.revokeObjectURL(u);
      c.delete(assetId);
    } else {
      c.forEach((u) => URL.revokeObjectURL(u));
      c.clear();
    }
  }
}

/** 画面に入ったら true（大量画像でも重くならないように遅延読み込み） */
export function useInView<T extends Element>(rootMargin = '300px'): [React.RefObject<T>, boolean] {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    if (inView || !ref.current) return;
    if (!('IntersectionObserver' in window)) {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(
      (ents) => {
        if (ents.some((e) => e.isIntersecting)) {
          setInView(true);
          io.disconnect();
        }
      },
      { rootMargin },
    );
    io.observe(ref.current);
    return () => io.disconnect();
  }, [inView, rootMargin]);
  return [ref, inView];
}

export function useMediaQuery(q: string): boolean {
  const [m, setM] = useState(() => matchMedia(q).matches);
  useEffect(() => {
    const mq = matchMedia(q);
    const h = () => setM(mq.matches);
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, [q]);
  return m;
}
