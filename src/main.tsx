import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { startGameLog } from './ui/startGameLog.ts';
import { DEMO } from './demo/mode.ts';

// The demo build has no server: its MES starts in this page before anything asks for it.
// (DEMO is a constant false in every other build, so this import is not in them.)
if (DEMO) await (await import('./demo/install.ts')).installDemoMes();

startGameLog();

const show = (page: ReactNode) => createRoot(document.getElementById('root')!).render(<StrictMode>{page}</StrictMode>);
// #machines opens the machine gallery: every station's machine, at any Mk, with every option and improvement.
// (Not an awaited import: awaiting it here made the bundler split the game's first load into pieces the gallery
// could share, which cost 7 kB.)
if (location.hash.startsWith('#machines')) void import('./ui/MachineGallery.tsx').then((m) => show(<m.MachineGallery />));
else show(<App />);
