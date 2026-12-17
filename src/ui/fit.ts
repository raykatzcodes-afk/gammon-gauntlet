// Scales the app down so it fits the window's height without scrolling, for small
// windows such as the side panel of the Claude app. Never scales up, and never below
// `min`, so text stays readable: past that the page scrolls as usual.

export function fitToWindow(el: HTMLElement, min = 0.7): () => void {
  let frame = 0;
  const apply = () => {
    frame = 0;
    el.style.zoom = '1';
    const natural = el.getBoundingClientRect().height;
    const z = Math.max(min, Math.min(1, window.innerHeight / natural));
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
