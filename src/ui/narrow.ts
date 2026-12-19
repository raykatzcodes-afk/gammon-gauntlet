// The phone layout: whether this screen gets it (PHONE_QUERY: narrow, or a phone held sideways) and how wide the
// stage is, for what the stylesheet cannot do (the 3D line's rows, the stage's height). Follows rotation and resizing.

import { useEffect, useState } from 'react';
import { PHONE_QUERY } from './stageSize.ts';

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

/** Whether the phone layout is on. */
export const useNarrow = (): boolean => usePhone() !== undefined;

/** A finger, not a mouse: drag and drop is not offered, taps are. */
export const isTouch = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
