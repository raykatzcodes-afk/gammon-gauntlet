// Starts the demo build's MES in the page: plays back what this browser kept,
// gives the plant three lines with a past, keeps them running, and sends the
// game's /api requests to it. Loaded only by the demo build (src/main.tsx).

import { BrowserMes, routeApiTo } from './browserMes.ts';
import { keepRunning, seedPlant } from './virtualLines.ts';

export async function installDemoMes(): Promise<BrowserMes> {
  let storage: Storage | null = null;
  try {
    storage = localStorage;
  } catch {
    // No storage (blocked): the record lasts until the tab is closed.
  }
  const mes = new BrowserMes(storage);
  const lines = await seedPlant(mes.store, Date.now());
  await mes.restore();
  // Set at build time (the Pages workflow reads the repository variable GLOBAL_MES_URL); empty = this browser only.
  routeApiTo(mes, globalThis, (import.meta.env.VITE_GLOBAL_MES as string | undefined) ?? '');
  keepRunning(mes.store, lines);
  return mes;
}
