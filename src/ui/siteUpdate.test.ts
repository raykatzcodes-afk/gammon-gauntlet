import { describe, expect, it } from 'vitest';
import { newerBuild } from './siteUpdate.ts';

const page = (hash: string) => `<!doctype html><script type="module" crossorigin src="./assets/index-${hash}.js"></script>`;

describe('a newer build of the site', () => {
  it('F-047: a page started from an older build sees the newer one the server lists', () => {
    expect(newerBuild('https://x.github.io/gammon-gauntlet/assets/index-OLD123.js', page('CPLJI8FN'))).toBe('index-CPLJI8FN.js');
  });
  it('F-047: the same build, the dev server (no built script) or an answer that is not the page: nothing to offer', () => {
    expect(newerBuild('https://x.github.io/gammon-gauntlet/assets/index-CPLJI8FN.js', page('CPLJI8FN'))).toBeNull();
    expect(newerBuild(null, page('CPLJI8FN'))).toBeNull();
    expect(newerBuild('https://x.github.io/gammon-gauntlet/assets/index-OLD123.js', '<html>404</html>')).toBeNull();
  });
});
