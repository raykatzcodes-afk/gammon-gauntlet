// One way to say what you have, everywhere a part, a station or an upgrade is listed: "✓ In use" (gold: it is
// working on the line), "Owned" (bought, not in use), or its price (not bought yet). Styles in Owned.css.

import type { ReactNode } from 'react';
import './Owned.css';

export type HaveState = 'on' | 'idle' | 'shelf' | 'buy';

export function Have({ state, children, title }: { state: HaveState; children: ReactNode; title?: string }) {
  return (
    <span className={`have h-${state}`} title={title}>
      {children}
    </span>
  );
}
