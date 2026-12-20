import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { FactoryView } from './ui/FactoryView.tsx';
import { THEMES, useTheme, type ThemeId } from './ui/theme.ts';
import { fitToWindow } from './ui/fit.ts';
import { fresh } from './ui/lazyChunk.ts';
import { DEMO, REPO_URL } from './demo/mode.ts';
import { GlobalCount } from './ui/leaderboard.tsx';
import { useSiteUpdate } from './ui/siteUpdate.ts';
import { TOUR_EVENT } from './ui/tutorial.ts';
import './styles.css';

// The dashboard's code is fetched the first time its tab is opened.
const DashboardView = lazy(fresh(() => import('./ui/DashboardView.tsx').then((m) => ({ default: m.DashboardView }))));

type Tab = 'factory' | 'mes';

export default function App() {
  // #mes opens the dashboard directly, handy for a wall screen.
  const [tab, setTab] = useState<Tab>(() => (location.hash === '#mes' ? 'mes' : 'factory'));
  // Once opened, the dashboard stays mounted (it keeps refreshing behind the factory floor, as before).
  const [openedMes, setOpenedMes] = useState(tab === 'mes');
  const [theme, setTheme] = useTheme();
  const appRef = useRef<HTMLElement>(null);
  useEffect(() => fitToWindow(appRef.current!), []);
  const newer = useSiteUpdate();

  return (
    <main className="app" ref={appRef}>
      <header className="top">
        <h1>
          Gammon Gauntlet<span className="sub">backgammon-set factory</span>
        </h1>
        <nav className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'factory'} className={tab === 'factory' ? 'active' : ''} onClick={() => setTab('factory')}>
            Factory floor
          </button>
          <button role="tab" data-tour="mes-tab" aria-selected={tab === 'mes'} className={tab === 'mes' ? 'active' : ''} onClick={() => {
              setTab('mes');
              setOpenedMes(true);
            }}
          >
            MES dashboard
          </button>
        </nav>
        <GlobalCount />
        <button
          type="button"
          className="tour-btn"
          title="A short tour of the game: what to press, and what everything is"
          onClick={() => {
            setTab('factory');
            window.dispatchEvent(new Event(TOUR_EVENT));
          }}
        >
          🎓 Tutorial
        </button>
        {DEMO && (
          <a className="repo-link" href={REPO_URL} target="_blank" rel="noreferrer">
            Source on GitHub ↗<span className="build" title="The version this page runs (its commit)"> · {import.meta.env.VITE_BUILD ?? 'dev'}</span>
          </a>
        )}
        <label className="theme-picker">
          <span>Theme</span>
          <select value={theme} onChange={(e) => setTheme(e.target.value as ThemeId)}>
            {THEMES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
      </header>
      {newer && (
        // A deploy since this page opened (F-047): the browser's copy is old. The save is in the browser, so a reload keeps the bank (not a run in progress).
        <div className="site-update" role="status">
          A new version of the game is out.
          <button className="primary" onClick={() => location.reload()}>
            Reload
          </button>
          <span className="muted small">Your bank and upgrades are kept; a run in progress is not.</span>
        </div>
      )}

      {/* Both stay mounted so a run keeps going while you look at the dashboard. */}
      <FactoryView active={tab === 'factory'} />
      {openedMes && (
        <Suspense fallback={<section className="view">Loading the dashboard…</section>}>
          <DashboardView active={tab === 'mes'} />
        </Suspense>
      )}
    </main>
  );
}
