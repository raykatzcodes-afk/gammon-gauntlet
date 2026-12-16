import { useState } from 'react';
import { RunView } from './ui/RunView.tsx';
import { DashboardView } from './ui/DashboardView.tsx';
import { THEMES, useTheme, type ThemeId } from './ui/theme.ts';
import './App.css';
import './gauntlet.css';

type Tab = 'run' | 'fab';

export default function App() {
  // #fab opens the dashboard directly, handy for a wall screen.
  const [tab, setTab] = useState<Tab>(() => (location.hash === '#fab' ? 'fab' : 'run'));
  const [theme, setTheme] = useTheme();

  return (
    <main className="app">
      <header className="top">
        <h1>Gammon Gauntlet</h1>
        <nav className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'run'} className={tab === 'run' ? 'active' : ''} onClick={() => setTab('run')}>
            Gauntlet
          </button>
          <button role="tab" aria-selected={tab === 'fab'} className={tab === 'fab' ? 'active' : ''} onClick={() => setTab('fab')}>
            Fab dashboard
          </button>
        </nav>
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

      {/* Both stay mounted so a run in progress survives a look at the dashboard. */}
      <RunView active={tab === 'run'} />
      <DashboardView active={tab === 'fab'} />
    </main>
  );
}
