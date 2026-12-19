// Starts the browser's game log (src/telemetry/gameLog.ts): listens to the MES
// reporter, checks for a stuck post every 5 s, samples and ships once a minute.
// Browser only (localStorage, document), so it lives apart from the shared telemetry code.

import { onReport } from '../telemetry/client.ts';
import { GameLog } from '../telemetry/gameLog.ts';

/** Starts the browser's game log: listens to the reporter, samples and ships on timers. */
export function startGameLog(): GameLog {
  const client = Math.random().toString(36).slice(2, 10);
  const log = new GameLog({
    client,
    storage: typeof localStorage === 'undefined' ? null : localStorage,
    post: async (entries) => {
      const res = await fetch('/api/log', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(entries),
        signal: AbortSignal.timeout(10_000),
      });
      // Read to the end, so the request is finished (F-029).
      await res.arrayBuffer().catch(() => {});
      return res.ok || (res.status >= 400 && res.status < 500);
    },
  });
  onReport((events, dropped) => log.onReport(events, dropped));
  setInterval(() => log.check(), 5000);
  setInterval(() => {
    log.sample();
    void log.ship();
  }, 60_000);
  const g = globalThis as { gammonLog?: unknown };
  g.gammonLog = {
    entries: () => log.entries(),
    download: () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([log.jsonl()], { type: 'application/x-ndjson' }));
      a.download = `gammon-gauntlet-${client}.jsonl`;
      a.click();
    },
  };
  return log;
}
