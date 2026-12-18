// Parts of the game are fetched when they are first needed (the 3D line, the
// rendered set, the dashboard). After a deploy, a tab that was already open
// asks for files that no longer exist. This reloads the page once to pick up
// the new build; if the part still cannot be fetched, the error is left to show.

const FLAG = 'gammon-gauntlet-reloaded-for-chunk';

/** What to do when a part cannot be fetched: 'reload' the first time in this tab, 'fail' after that. */
export function onChunkError(storage: Pick<Storage, 'getItem' | 'setItem'>): 'reload' | 'fail' {
  try {
    if (storage.getItem(FLAG)) return 'fail';
    storage.setItem(FLAG, '1');
    return 'reload';
  } catch {
    // No session storage: a reload could loop, so do not.
    return 'fail';
  }
}

/** Wraps a dynamic import for React.lazy. */
export function fresh<T>(load: () => Promise<T>): () => Promise<T> {
  return () =>
    load().catch((e: unknown) => {
      if (onChunkError(sessionStorage) === 'reload') {
        location.reload();
        // The page is going away: never settle, so nothing flashes an error first.
        return new Promise<T>(() => {});
      }
      throw e;
    });
}
