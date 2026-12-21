// A button that cannot do its own job yet. When what it waits for can be got somewhere (a station, a machine's next
// Mk, a product's tooling, a robot), it stays greyed but takes a click as a shortcut to that place.

import type { Go, Locked as Lock } from '../factory/shortcut.ts';

export function Locked({ lock, onGo, className = '' }: { lock: Lock; onGo?: (g: Go) => void; className?: string }) {
  const go = lock.go;
  if (!go || !onGo) {
    return (
      <button type="button" className={className} disabled title={lock.why}>
        🔒 {lock.label}
      </button>
    );
  }
  return (
    // Greyed by its class, not disabled: a disabled button takes no click (and this one works).
    <button type="button" className={`shortcut ${className}`} data-go={`${go.to}:${go.id}`} title={`${lock.why} Click to go there.`} onClick={() => onGo(go)}>
      🔒 {lock.label} →
    </button>
  );
}

/** After a shortcut: bring what it points at into view and flash it. */
export function flashTarget(g: Go) {
  // The tab it lives in renders first.
  setTimeout(() => {
    const el = document.querySelector<HTMLElement>(`[data-at="${g.to}:${g.id}"]`);
    if (!el) return;
    el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    el.classList.remove('go-flash');
    void el.offsetWidth;
    el.classList.add('go-flash');
  }, 80);
}
