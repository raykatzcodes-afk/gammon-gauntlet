import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { startGameLog } from './ui/startGameLog.ts';
import { DEMO } from './demo/mode.ts';

// The demo build has no server: its MES starts in this page before anything asks for it.
// (DEMO is a constant false in every other build, so this import is not in them.)
if (DEMO) await (await import('./demo/install.ts')).installDemoMes();

startGameLog();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
