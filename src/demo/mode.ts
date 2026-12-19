// The demo build (`vite build --mode demo`, what GitHub Pages serves): the whole
// game as static files, with the MES running in the browser instead of on a server.

/** True in the demo build. In every other build this is a constant false, so the demo code is left out of it. */
export const DEMO = import.meta.env.MODE === 'demo';

export const REPO_URL = 'https://github.com/raykatzcodes-afk/gammon-gauntlet';
