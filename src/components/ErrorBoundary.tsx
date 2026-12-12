import { Icon } from './Icon';
import { errMsg } from './ui';
import { Component, type ReactNode } from 'react';
import { exportAll } from '../backup/backup';
import { downloadBlob } from '../lib/image';

interface State { error: Error | null }

/** 画面の表示中に問題が起きても、真っ白にせず案内を出す */
export class ErrorBoundary extends Component<{ children: ReactNode; full?: boolean }, State> {
  state: State = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    console.error(error);
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="page narrow">
        <div className="crash">
          <div className="empty-icon"><Icon n="alert" size={34} /></div>
          <h1 className="page-title">画面の表示中に問題が起きました</h1>
          <p>データは端末に保存されたままです。下のボタンで画面を開き直してください。</p>
          <p className="muted small">内容：{this.state.error.message}</p>
          <div className="row-wrap">
            <button className="btn btn-primary" onClick={() => location.reload()}>再読み込み</button>
            <button className="btn" onClick={() => { this.setState({ error: null }); location.hash = '/'; }}>ホームへ</button>
            <button className="btn" onClick={async () => {
              try {
                const { blob, filename } = await exportAll();
                downloadBlob(blob, filename);
              } catch (e) {
                alert('バックアップを作れませんでした：' + errMsg(e));
              }
            }}>念のため全データをバックアップ</button>
          </div>
        </div>
      </div>
    );
  }
}
