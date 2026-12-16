import { useEffect, useState } from 'react';

export type ThemeId = 'auto' | 'classic' | 'dark' | 'night' | 'ocean';

export const THEMES: { id: ThemeId; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'classic', label: 'Classic' },
  { id: 'dark', label: 'Dark' },
  { id: 'night', label: 'Night shift' },
  { id: 'ocean', label: 'Ocean' },
];

/** Same key as the inline script in index.html, which applies the theme before the first paint. */
const KEY = 'sheshbet-theme';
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

/** "Auto" follows the system: Classic by day, Dark when the OS is dark. */
function apply(id: ThemeId) {
  const resolved = id === 'auto' ? (darkQuery().matches ? 'dark' : 'classic') : id;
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
