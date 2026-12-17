import { useEffect, useRef, useState } from 'react';
import { FactoryView } from './ui/FactoryView.tsx';
import { DashboardView } from './ui/DashboardView.tsx';
import { THEMES, useTheme, type ThemeId } from './ui/theme.ts';
import { fitToWindow } from './ui/fit.ts';
import './styles.css';

type Tab = 'factory' | 'mes';

export default function App() {
  // #mes opens the dashboard directly, handy for a wall screen.
  const [tab, setTab] = useState<Tab>(() => (location.hash === '#mes' ? 'mes' : 'factory'));
  const [theme, setTheme] = useTheme();
  const appRef = useRef<HTMLElement>(null);
  useEffect(() => fitToWindow(appRef.current!), []);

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
          <button role="tab" aria-selected={tab === 'mes'} className={tab === 'mes' ? 'active' : ''} onClick={() => setTab('mes')}>
            MES dashboard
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

      {/* Both stay mounted so a run keeps going while you look at the dashboard. */}
      <FactoryView active={tab === 'factory'} />
      <DashboardView active={tab === 'mes'} />
    </main>
  );
}
