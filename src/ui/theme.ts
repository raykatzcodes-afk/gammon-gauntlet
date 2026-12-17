import { useEffect, useState } from 'react';

export type ThemeId = 'auto' | 'light' | 'dark';

export const THEMES: { id: ThemeId; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

/** Same key as the inline script in index.html, which applies the theme before the first paint. */
const KEY = 'gammon-gauntlet-theme';
const darkQuery = () => window.matchMedia('(prefers-color-scheme: dark)');

function load(): ThemeId {
  try {
    const saved = localStorage.getItem(KEY);
    if (THEMES.some((t) => t.id === saved)) return saved as ThemeId;
  } catch {
    // Storage blocked: fall back to following the system.
  }
  return 'auto';
}

function save(id: ThemeId) {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // Not remembered, but still applied for this visit.
  }
}

/** "Auto" follows the system. */
function apply(id: ThemeId) {
  const resolved = id === 'auto' ? (darkQuery().matches ? 'dark' : 'light') : id;
  document.documentElement.dataset.theme = resolved;
}

export function useTheme(): [ThemeId, (id: ThemeId) => void] {
  const [theme, setTheme] = useState<ThemeId>(load);

  useEffect(() => {
    apply(theme);
    save(theme);
    if (theme !== 'auto') return;
    const query = darkQuery();
    const onChange = () => apply('auto');
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, [theme]);

  return [theme, setTheme];
}
