// One switch for all game sound, remembered in this browser. The stage, the HUD
// button and the M key all read and flip the same value.

import { useSyncExternalStore } from 'react';

const KEY = 'gammon-gauntlet-sound';
const listeners = new Set<() => void>();
let on = (() => {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
})();

export const soundOn = () => on;

export function setSound(value: boolean): void {
  on = value;
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // Storage blocked: the choice lasts until the tab closes.
  }
  for (const l of listeners) l();
}

export const toggleSound = () => setSound(!on);

/** [sound is on, flip it]. */
export function useSound(): [boolean, () => void] {
  const value = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    soundOn,
  );
  return [value, toggleSound];
}
