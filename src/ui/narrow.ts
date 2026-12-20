// The phone layout: whether this screen gets it (PHONE_QUERY: narrow, or a phone held sideways) and how wide the
// stage is, for what the stylesheet cannot do (the 3D line's rows, the stage's height). Follows rotation and resizing.

import { useEffect, useState } from 'react';
import { PHONE_QUERY, WIDE_WIDTH } from './stageSize.ts';

/** The width the stage gets on a phone: the window less the page's margins and the stage's border. */
const stageWidth = () => Math.max(200, Math.round((typeof window === 'undefined' ? 390 : window.innerWidth) - 24));
const matches = () => typeof window !== 'undefined' && !!window.matchMedia?.(PHONE_QUERY).matches;

export interface PhoneScreen {
  /** The width the stage gets, px. */
  width: number;
  /** The window's height, px. */
  height: number;
}

/** The stage's width and the screen's height when the phone layout is on, undefined when it is not. */
export function usePhone(): PhoneScreen | undefined {
  const read = (): PhoneScreen | undefined => (matches() ? { width: stageWidth(), height: window.innerHeight } : undefined);
  const [screen, setScreen] = useState(read);
  useEffect(() => {
    let frame = 0;
    const on = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() =>
        setScreen((was) => {
          const now = read();
          // The same numbers: keep the same object, so nothing that depends on it runs again.
          return was && now && was.width === now.width && was.height === now.height ? was : now;
        }),
      );
    };
    window.addEventListener('resize', on);
    window.matchMedia?.(PHONE_QUERY).addEventListener('change', on);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', on);
      window.matchMedia?.(PHONE_QUERY).removeEventListener('change', on);
    };
  }, []);
  return screen;
}

/**
 * The stage's column on a wide window, where the 3D line stands beside the workbench (styles.css, min-width WIDE_WIDTH):
 * its width (0.8 of the 2 shares, less the page's padding and the gap) and the height left under the run's header.
 * Undefined on a narrower window.
 */
export function useColumn(): { width: number; height: number } | undefined {
  const read = () =>
    typeof window !== 'undefined' && window.innerWidth >= WIDE_WIDTH && !matches()
      ? { width: Math.round((Math.min(window.innerWidth, 2560) - 32 - 14) * 0.4), height: Math.max(360, window.innerHeight - 292) }
      : undefined;
  const [box, setBox] = useState(read);
  useEffect(() => {
    let frame = 0;
    const on = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() =>
        setBox((was) => {
          const now = read();
          return was && now && was.width === now.width && was.height === now.height ? was : now;
        }),
      );
    };
    window.addEventListener('resize', on);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', on);
    };
  }, []);
  return box;
}

/** Whether the phone layout is on. */
export const useNarrow = (): boolean => usePhone() !== undefined;

/** A finger, not a mouse: drag and drop is not offered, taps are. */
export const isTouch = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
