import { Icon } from '../components/Icon';
import { SearchBox } from './Home';
import { Version } from '../App';

export function ComingSoon({ title, phase, desc }: { title: string; phase: number; desc: string }) {
  return (
    <div className="page narrow">
      <h1 className="page-title">{title}</h1>
      <div className="coming">
        <div className="coming-badge">フェーズ{phase}で追加予定</div>
        <p>{desc}</p>
        <p className="muted small">この画面はまだ使えません（未実装です）。完成したらこのお知らせが消えます。</p>
      </div>
    </div>
  );
}

export function MorePage({ nav }: { nav: { path: string; label: string; icon: string; phase?: number }[] }) {
  const items = nav.filter((n) => ['/relations', '/prompts', '/export', '/settings'].includes(n.path));
  return (
    <div className="page narrow">
      <h1 className="page-title">その他</h1>
      <SearchBox />
      <div className="more-list">
        {items.map((n) => (
          <a key={n.path} href={'#' + n.path} className="more-item">
            <span className="nav-icon"><Icon n={n.icon} size={20} /></span>
            <span>{n.label}</span>
            {n.phase && <span className="soon">準備中</span>}
            <span className="chev-r"><Icon n="chevron-right" size={18} /></span>
          </a>
        ))}
        <a href="#/trash" className="more-item"><span className="nav-icon"><Icon n="trash" size={20} /></span><span>ごみ箱</span><span className="chev-r"><Icon n="chevron-right" size={18} /></span></a>
      </div>
      <Version />
    </div>
  );
}
