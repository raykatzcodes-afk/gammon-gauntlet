import { useEffect, useState } from 'react';

/**
 * Is a newer build of the site out than the one running? GitHub Pages lets a browser keep the page for 10 minutes
 * (and an installed copy longer), so a player could go on playing last week's game after a deploy (F-047).
 * `running` is the main script this page was started from (assets/index-<hash>.js); `html` is the site's index.html
 * as the server has it now. Gives the new script's name, or null when it is the same build or nothing can be told.
 */
export function newerBuild(running: string | null, html: string): string | null {
  const name = (s: string) => /assets\/(index-[\w-]+\.js)/.exec(s)?.[1] ?? null;
  const now = running ? name(running) : null;
  const served = name(html);
  return now && served && served !== now ? served : null;
}

/** How often the page asks the server whether a newer build is out, and how soon after it opens. */
const EVERY_MS = 5 * 60_000;
const FIRST_MS = 5_000;

/** True once the server has a newer build than the one this page runs (built pages only; the dev server never). */
export function useSiteUpdate(): boolean {
  const [newer, setNewer] = useState(false);
  useEffect(() => {
    const running = document.querySelector<HTMLScriptElement>('script[type="module"][src*="assets/index-"]')?.src ?? null;
    if (!running) return;
    let stop = false;
    const check = async () => {
      if (stop || document.hidden) return;
      try {
        // no-store: past the browser's copy, to what the site serves now.
        const res = await fetch(new URL('index.html', document.baseURI), { cache: 'no-store' });
        if (res.ok && newerBuild(running, await res.text())) setNewer(true);
      } catch {
        // Offline or blocked: ask again later.
      }
    };
    const first = setTimeout(check, FIRST_MS);
    const timer = setInterval(check, EVERY_MS);
    const onShow = () => !document.hidden && void check();
    document.addEventListener('visibilitychange', onShow);
    return () => {
      stop = true;
      clearTimeout(first);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, []);
  return newer;
}
