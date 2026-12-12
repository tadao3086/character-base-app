// 線画アイコン（1.13.0〜）。記号文字・絵文字の代わりに、すべてここから使う。
// どれも 24×24・線の太さ 1.8・角は丸め・色は文字色（currentColor）で統一。
import type { CSSProperties } from 'react';

const P: Record<string, string> = {
  home: 'M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z',
  user: 'M12 12.5a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c.8-3.6 3.8-5.6 7.5-5.6s6.7 2 7.5 5.6',
  book: 'M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3M9 7h6',
  image: 'M4 5h16v14H4zM8.5 10.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM4 16l4.5-4.5L12 15l3-3 5 5',
  network: 'M12 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM5.5 20a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM18.5 20a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM10.8 7.6 6.8 15.3M13.2 7.6l4 7.7M8 17.5h8',
  pen: 'M15.5 4.5l4 4L9 19H5v-4zM13.5 6.5l4 4',
  export: 'M12 15V3.5M7.5 8 12 3.5 16.5 8M5 12v7.5h14V12',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM9 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  menu: 'M4 7h16M4 12h16M4 17h16',
  more: 'M5.5 12h.01M12 12h.01M18.5 12h.01',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20',
  plus: 'M12 5v14M5 12h14',
  x: 'M6 6l12 12M18 6 6 18',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  copy: 'M9 9h11v11H9zM15 9V4H4v11h5',
  download: 'M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14',
  upload: 'M12 15V4M7.5 8.5 12 4l4.5 4.5M5 19.5h14',
  swap: 'M7 4v15M3.5 15.5 7 19l3.5-3.5M17 20V5M13.5 8.5 17 5l3.5 3.5',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  unlock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 6.8-1.2',
  trash: 'M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10.5 11v5.5M13.5 11v5.5',
  star: 'M12 3.8l2.5 5.2 5.6.7-4.1 3.9 1 5.6-5-2.7-5 2.7 1-5.6-4.1-3.9 5.6-.7z',
  alert: 'M12 4 2.8 19.5h18.4zM12 10v4.5M12 17.3h.01',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5.5M12 7.7h.01',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5v.4M12 16.8h.01',
  'chevron-down': 'M6 9.5l6 6 6-6',
  'chevron-right': 'M9.5 6l6 6-6 6',
  'chevron-left': 'M14.5 6l-6 6 6 6',
  'arrow-left': 'M19 12H5.5M11 6l-6 6 6 6',
  'arrow-right-long': 'M2.5 12h18M15 6.5l5.5 5.5-5.5 5.5',
  'arrow-up': 'M12 19V5.5M6 11l6-6 6 6',
  'arrow-down': 'M12 5v13.5M6 13l6 6 6-6',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  list: 'M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01',
  refresh: 'M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4',
  history: 'M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v4h4M12 8v4.5l3 2',
  external: 'M14 4h6v6M20 4l-9 9M18 14v5.5H4.5V6H10',
  target: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  expand: 'M14.5 4H20v5.5M20 4l-6 6M9.5 20H4v-5.5M4 20l6-6',
  clipboard: 'M8.5 5H6v16h12V5h-2.5M9 3.5h6v3H9z',
  pin: 'M9 4h6M10 4v6.5L7 14h10l-3-3.5V4M12 14v6.5',
  sparkle: 'M12 3c.6 4.8 3.7 7.9 8.5 8.5v.1C15.7 12.2 12.6 15.3 12 20h-.1c-.6-4.7-3.7-7.8-8.4-8.4v-.1C8.3 10.9 11.4 7.8 12 3z',
  timeline: 'M6 4v16M6 7h.01M6 12h.01M6 17h.01M10 7h10M10 12h7M10 17h9',
  globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.6 3.7 5.6 3.7 9s-1.2 6.4-3.7 9c-2.5-2.6-3.7-5.6-3.7-9S9.5 5.6 12 3z',
  save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6',
  cloud: 'M7 18.5a4 4 0 0 1-.6-8 5.5 5.5 0 0 1 10.7-1.3A4.5 4.5 0 0 1 17.5 18.5z',
  'cloud-off': 'M7 18.5a4 4 0 0 1-.6-8M9.3 6.1a5.5 5.5 0 0 1 7.8 3.1 4.5 4.5 0 0 1 2.4 7.8M14 18.5H8.5M4 4l16 16',
  filter: 'M4 5h16l-6.2 7.3V19l-3.6-1.8v-4.9z',
  tag: 'M3.5 12.5V4h8.5l8.5 8.5-8 8zM8 8.5h.01',
  heart: 'M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z',
};

export type IconName = keyof typeof P;

/** 塗りつぶし版を出せるアイコン（お気に入りの★など） */
const FILLABLE = new Set(['star', 'heart']);

export function Icon({ n, size = 18, fill = false, className, style, label }: {
  n: IconName | string; size?: number; fill?: boolean; className?: string; style?: CSSProperties;
  /** 読み上げ用の名前。付けないときは飾り（読み上げない） */
  label?: string;
}) {
  const d = P[n] ?? P.help;
  return (
    <svg
      className={'ic' + (className ? ' ' + className : '')}
      width={size} height={size} viewBox="0 0 24 24"
      fill={fill && FILLABLE.has(n) ? 'currentColor' : 'none'}
      stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"
      style={style}
      role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} focusable="false"
    >
      <path d={d} />
    </svg>
  );
}
