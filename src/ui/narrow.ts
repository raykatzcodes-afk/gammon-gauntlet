// Whether the screen gets the phone layout: as wide as a phone (PHONE_WIDTH), or a touch screen held upright.
// The stylesheet's phone rules use the same width; this is for what CSS cannot change (the 3D line's rows).

import { useEffect, useState } from 'react';
import { PHONE_WIDTH } from './stageSize.ts';

const QUERY = `(max-width: ${PHONE_WIDTH}px)`;
const now = () => typeof window !== 'undefined' && !!window.matchMedia?.(QUERY).matches;

export function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(now);
  useEffect(() => {
    const mq = window.matchMedia?.(QUERY);
    if (!mq) return;
    const on = () => setNarrow(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return narrow;
}

/** A finger, not a mouse: drag and drop is not offered, taps are. */
export const isTouch = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
