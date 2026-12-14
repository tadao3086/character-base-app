import { Icon } from './components/Icon';
import { errMsg } from './components/ui';
import { useEffect, useState } from 'react';
import { useRoute, go } from './lib/router';
import { useQuery } from './lib/hooks';
import { getSetting } from './db/repo';
import { HomePage } from './pages/Home';
import { CharactersPage, NewCharacterPage } from './pages/Characters';
import { CharacterDetailPage } from './pages/CharacterDetail';
import { AssetsPage } from './pages/Assets';
import { SearchPage } from './pages/Search';
import { SettingsPage, TrashPage } from './pages/Settings';
import { MorePage } from './pages/Misc';
import { WorksPage } from './pages/Works';
import { RelationsPage } from './pages/Relations';
import { PromptsPage } from './pages/Prompts';
import { ContentPage } from './pages/Contents';
import { ExportPage } from './pages/Export';
import { applyTheme, type ThemeMode } from './lib/theme';
import { ErrorBoundary } from './components/ErrorBoundary';
import { getDB } from './db/db';
import { startSyncWatcher } from './sync/engine';
import { seedPuppets } from './lib/puppets';
import { retireSamples } from './lib/sample';
import { SyncNotice } from './components/CloudSync';

interface NavItem { path: string; label: string; icon: string; phase?: number }
export const NAV: NavItem[] = [
  { path: '/', label: 'ホーム', icon: 'home' },
  { path: '/characters', label: 'キャラクター', icon: 'user' },
  { path: '/works', label: '作品', icon: 'book' },
  { path: '/assets', label: '素材ライブラリ', icon: 'image' },
  { path: '/relations', label: '人物相関図', icon: 'network' },
  { path: '/prompts', label: 'プロンプト', icon: 'pen' },
  { path: '/export', label: '制作資料出力', icon: 'export' },
  { path: '/settings', label: '設定', icon: 'settings' },
];

const MOBILE_NAV: NavItem[] = [
  { path: '/', label: 'ホーム', icon: 'home' },
  { path: '/characters', label: 'キャラ', icon: 'user' },
  { path: '/works', label: '作品', icon: 'book' },
  { path: '/assets', label: '素材', icon: 'image' },
  { path: '/more', label: 'その他', icon: 'menu' },
];

function isActive(itemPath: string, path: string) {
  if (itemPath === '/') return path === '/';
  if (itemPath === '/assets') return path.startsWith('/assets') || path.startsWith('/contents');
  if (itemPath === '/more') return ['/more', '/relations', '/prompts', '/export', '/settings', '/trash', '/search'].some((p) => path.startsWith(p));
  return path.startsWith(itemPath);
}

export default function App() {
  useEffect(startSyncWatcher, []);
  const route = useRoute();
  const { data: theme } = useQuery(() => getSetting<ThemeMode>('theme', 'system'));
  const [dbError, setDbError] = useState<string | null>(null);
  useEffect(() => {
    getDB()
      // 前の版の見本を1回だけ片付けてから、最初の見本「パペットマン」を入れる
      .then(() => retireSamples())
      .then(() => seedPuppets())
      .catch((e) => setDbError(errMsg(e)));
  }, []);
  useEffect(() => {
    if (theme) applyTheme(theme);
  }, [theme]);

  const p = route.parts;
  let page: JSX.Element;
  switch (p[0]) {
    case undefined: page = <HomePage />; break;
    case 'characters':
      page = p[1] === 'new' ? <NewCharacterPage /> : p[1] ? <CharacterDetailPage id={p[1]} tab={p[2]} query={route.query} /> : <CharactersPage query={route.query} />;
      break;
    case 'assets': page = <AssetsPage query={route.query} />; break;
    case 'search': page = <SearchPage query={route.query} />; break;
    case 'settings': page = <SettingsPage />; break;
    case 'trash': page = <TrashPage />; break;
    case 'more': page = <MorePage nav={NAV} />; break;
    case 'works': page = <WorksPage query={route.query} id={p[1]} />; break;
    case 'relations': page = <RelationsPage key={route.path + route.query.toString()} query={route.query} id={p[1]} />; break;
    case 'prompts': page = <PromptsPage key={route.path} query={route.query} id={p[1]} />; break;
    case 'contents': page = <ContentPage key={route.path} id={p[1] ?? 'new'} query={route.query} />; break;
    case 'export': page = <ExportPage key={route.query.toString()} query={route.query} />; break;
    default: page = <NotFound />;
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <button className="brand" onClick={() => go('/')}>
          <span className="brand-mark"><Icon n="sparkle" size={18} fill /></span>
          <span className="brand-text">CHARACTER<br />BASE</span>
        </button>
        <nav>
          {NAV.map((n) => (
            <a key={n.path} href={'#' + n.path} className={'side-link' + (isActive(n.path, route.path) ? ' on' : '')}>
              <span className="nav-icon"><Icon n={n.icon} size={20} /></span>
              <span>{n.label}</span>
              {n.phase && <span className="soon">準備中</span>}
            </a>
          ))}
        </nav>
        <Version />
      </aside>
      <main className="main"><SyncNotice />{dbError ? <DbError message={dbError} /> : <ErrorBoundary key={route.path}>{page}</ErrorBoundary>}</main>
      <nav className="bottom-nav">
        {MOBILE_NAV.map((n) => (
          <a key={n.path} href={'#' + n.path} className={isActive(n.path, route.path) ? 'on' : ''}>
            <span className="nav-icon"><Icon n={n.icon} size={22} /></span>
            <span className="nav-label">{n.label}</span>
          </a>
        ))}
      </nav>
    </div>
  );
}

declare const __APP_VERSION__: string;
declare const __BUILD_ID__: string;
export function Version() {
  return <div className="version">v{__APP_VERSION__}（{__BUILD_ID__}）</div>;
}

function DbError({ message }: { message: string }) {
  return (
    <div className="page narrow">
      <div className="crash">
        <div className="empty-icon"><Icon n="alert" size={34} /></div>
        <h1 className="page-title">データの保存場所を開けませんでした</h1>
        <p>ブラウザの「プライベートブラウズ」では、データを保存できないことがあります。通常の画面で開くか、ホーム画面に追加したアイコンから開いてください。別のタブでこのアプリを開いている場合は、そちらを閉じてから再読み込みしてください。</p>
        <p className="muted small">内容：{message}</p>
        <button className="btn btn-primary" onClick={() => location.reload()}>再読み込み</button>
      </div>
    </div>
  );
}

function NotFound() {
  const [n] = useState(0);
  return (
    <div className="page" key={n}>
      <h1 className="page-title">ページが見つかりません</h1>
      <button className="btn btn-primary" onClick={() => go('/')}>ホームへ</button>
    </div>
  );
}
