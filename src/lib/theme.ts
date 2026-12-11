export type ThemeMode = 'system' | 'light' | 'dark';

let mq: MediaQueryList | null = null;
let current: ThemeMode = 'system';

function paint() {
  const dark = current === 'dark' || (current === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#1E1D22' : '#FAF7F0');
}

export function applyTheme(mode: ThemeMode) {
  current = mode;
  try {
    localStorage.setItem('cb-theme', mode);
  } catch {
    /* noop */
  }
  if (!mq) {
    mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', paint);
  }
  paint();
}

/** 起動直後のちらつき防止 */
export function initThemeEarly() {
  let m: ThemeMode = 'system';
  try {
    m = (localStorage.getItem('cb-theme') as ThemeMode) || 'system';
  } catch {
    /* noop */
  }
  applyTheme(m);
}
