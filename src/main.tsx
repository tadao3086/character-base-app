import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { UIProvider } from './components/ui';
import { ErrorBoundary } from './components/ErrorBoundary';
import { initThemeEarly } from './lib/theme';
import { startUpdateWatcher } from './lib/update';
import { requestPersist } from './db/db';
import './styles.css';

initThemeEarly();
startUpdateWatcher();
requestPersist();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <UIProvider>
        <App />
      </UIProvider>
    </ErrorBoundary>
  </React.StrictMode>,
);
