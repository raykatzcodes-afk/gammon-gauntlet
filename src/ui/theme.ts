import type { Area } from '../factory/content.ts';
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

/** The colour each area of the plant wears: on the line builder, the floor plan and the 3D line. */
export const AREA_COLOR: Record<Area, string> = {
  FAB: '#5b6bd6', WOOD: '#a0703c', PCBA: '#2f8a6e', SMART: '#3a7bd5', TRACK: '#7a5cc7', CASE: '#6b7480', MECHA: '#c0508a',
  ASSY: '#b5532f', SEAL: '#2a8fa8', ENV: '#8a8f2a', FINAL: '#c98a12', PACK: '#7d6a55',
};
