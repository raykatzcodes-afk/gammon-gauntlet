// Scales the app down so it fits the window's height without scrolling, but only
// in small windows such as the side panel of the Claude app. Never scales up, and
// never below `min`, so text stays readable: past that the page scrolls as usual.
//
// In an ordinary desktop window nothing is scaled and the page scrolls. It used to
// scale there too: the run screen is taller than any window, so the whole game was
// drawn at 70% size, and re-scaled whenever a panel opened or closed (finding F-022).

/** Windows at most this wide or this tall count as small (the same sizes as the stylesheet's small-window rules). */
export const SMALL = { width: 980, height: 820 };

/**
 * The zoom for an app `natural` px tall in a window of this size: 1 = as it is. A touch screen (a phone, a tablet)
 * is never scaled: it scrolls with a finger, and needs its text and buttons full size (finding F-031).
 */
export function zoomFor(windowWidth: number, windowHeight: number, natural: number, min = 0.7, touch = false): number {
  if (touch) return 1;
  if (windowWidth > SMALL.width && windowHeight > SMALL.height) return 1;
  if (natural <= 0) return 1;
  return Math.max(min, Math.min(1, windowHeight / natural));
}

export function fitToWindow(el: HTMLElement, min = 0.7): () => void {
  let frame = 0;
  const apply = () => {
    frame = 0;
    el.style.zoom = '1';
    const touch = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    const z = zoomFor(window.innerWidth, window.innerHeight, el.getBoundingClientRect().height, min, touch);
    el.style.zoom = z === 1 ? '' : z.toFixed(3);
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(apply);
  };
  // The app's height changes with the phase, the tab and the content; the window's with resizing.
  const ro = new ResizeObserver(schedule);
  ro.observe(el);
  window.addEventListener('resize', schedule);
  apply();
  return () => {
    ro.disconnect();
    window.removeEventListener('resize', schedule);
    cancelAnimationFrame(frame);
    el.style.zoom = '';
  };
}
