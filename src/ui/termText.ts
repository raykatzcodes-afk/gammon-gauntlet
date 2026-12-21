// What the floor terminal says besides the sets going by: the handshake when a run starts, a digest of every week
// (the SECS/GEM report the line sends, quality, the top loss, costs, staff, events, the beerbots), and the one-line
// status in its title bar. Plain data, so it is tested without the UI.

import { BREWS, DEFECT_LABEL, EVENT, LOOKBACK_LOTS, STATION, type StationId } from '../factory/content.ts';
import type { Line, LotResult } from '../factory/sim.ts';

export interface InfoLine {
  /** A short channel name, shown in a column: HSMS, S6F11, QUAL... */
  tag: string;
  text: string;
  level: 'ok' | 'warn' | 'fail' | 'dim';
}

const usd = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`;
const pct1 = (n: number) => `${(Math.round(n * 10) / 10).toFixed(1)}%`;
const lotId = (lotNo: number) => `W${String(lotNo).padStart(3, '0')}`;

/** A run starts: the host connects to the line and tells it to go, the way a fab's MES does. */
export function runBanner(line: Line, runNo: number): InfoLine[] {
  const tests = line.route.filter((s) => s.kind === 'test').length;
  const aids = line.route.filter((s) => s.kind === 'aid').length;
  return [
    { tag: 'HSMS', text: 'select.req → select.rsp (0)   link up, T7 not needed today', level: 'dim' },
    { tag: 'S1F13', text: 'establish communications → S1F14 COMMACK=0   control state ONLINE-REMOTE', level: 'ok' },
    { tag: 'S2F41', text: `RCMD=START run=${runNo} product=${line.product.id} → S2F42 HCACK=0`, level: 'ok' },
    {
      tag: 'ROUTE',
      text: `${line.route.length} stations (${line.route.length - tests - aids} steps, ${tests} test${tests === 1 ? '' : 's'}, ${aids} aid${aids === 1 ? '' : 's'}) · ${line.staff.workers}/${line.staff.need} operators · about ${line.lotSize} sets a week · hold at ${line.shutdownPct}%`,
      level: line.staff.workers < line.staff.need ? 'warn' : 'dim',
    },
  ];
}

/** A week is over: what the line reported, and what it means. */
export function weekDigest(lot: LotResult, line: Line): InfoLine[] {
  const sets = lot.sets.length;
  const shipped = lot.good + lot.reworked;
  const out: InfoLine[] = [
    {
      tag: 'S6F11',
      text: `CEID=LOT_COMPLETE lot=${lotId(lot.lotNo)} sets=${sets} good=${lot.good} rework=${lot.reworked} scrap=${lot.scrapped} returned=${lot.escaped} → S6F12 ACKC6=0`,
      level: 'dim',
    },
    {
      tag: 'QUAL',
      text: `yield ${pct1(sets ? (100 * shipped) / sets : 0)} · failed ${pct1(lot.failurePct)} this week, ${pct1(lot.rollingPct)} over ${LOOKBACK_LOTS} weeks (warn ${line.warnPct}%, hold ${line.shutdownPct}%)`,
      level: lot.rollingPct >= line.shutdownPct ? 'fail' : lot.rollingPct >= line.warnPct ? 'warn' : 'ok',
    },
  ];
  // Where the week's defects came from, worst first.
  const by = new Map<string, { n: number; station: StationId; code: string | null }>();
  for (const s of lot.sets) {
    if (!s.defectAt) continue;
    const k = `${s.defectAt}|${s.code ?? ''}`;
    const e = by.get(k) ?? { n: 0, station: s.defectAt, code: s.code };
    e.n++;
    by.set(k, e);
  }
  const top = [...by.values()].sort((a, b) => b.n - a.n).slice(0, 2);
  if (top.length) {
    out.push({
      tag: 'PARETO',
      text: top.map((t) => `${STATION[t.station]?.name ?? t.station} ×${t.n}${t.code ? ` (${DEFECT_LABEL[t.code] ?? t.code})` : ''}`).join(' · '),
      level: top[0].n >= 3 ? 'warn' : 'dim',
    });
  }
  out.push({
    tag: 'COST',
    text: `a set sells ${usd(lot.price)}, costs $${lot.unitCost.toFixed(2)} in parts, a return costs ${usd(lot.returnCost)} · wages ${usd(lot.money.wages)}`,
    level: lot.unitCost > lot.price ? 'fail' : 'dim',
  });
  const short = lot.staff.onSite < lot.staff.need;
  if (short) out.push({ tag: 'STAFF', text: `${lot.staff.onSite} on site, the line needs ${lot.staff.need}: fewer sets, more defects`, level: 'warn' });
  if (lot.maintenance.length) {
    const repairs = lot.maintenance.filter((m) => m.kind === 'repair').length;
    out.push({ tag: 'MAINT', text: `${repairs} repair${repairs === 1 ? '' : 's'}, ${lot.maintenance.length - repairs} services done by the crew`, level: 'dim' });
  }
  for (const e of lot.events) {
    const def = EVENT[e.id];
    out.push({ tag: def.good ? 'NEWS' : 'S5F1', text: `${def.good ? '' : 'ALARM '}${def.icon} ${def.name}${e.weeksLeft > 1 ? ` · ${e.weeksLeft - 1} more week${e.weeksLeft > 2 ? 's' : ''}` : ' · over after this week'}`, level: def.good ? 'ok' : 'warn' });
  }
  if (lot.news) out.push({ tag: 'NEXT', text: `${EVENT[lot.news.id].icon} ${EVENT[lot.news.id].name} starts next week`, level: EVENT[lot.news.id].good ? 'ok' : 'warn' });
  if (line.beer.poured > 0) {
    const brew = BREWS[line.beer.brew - 1];
    out.push({
      tag: 'BEER',
      text: `${line.beer.poured} beerbot${line.beer.poured === 1 ? '' : 's'} pouring ${brew.name} · ${Math.round(line.beer.chance * 100)}% odds of a tipsy week or a hangover day next week`,
      level: line.beer.chance > 0.25 ? 'warn' : 'dim',
    });
  }
  return out;
}

/** The terminal's title bar: where the run stands, in a line. */
export function termStatus(lot: LotResult | null, line: Line | null, bank: number): string {
  if (!line) return `bank ${usd(bank)}`;
  if (!lot) return `week 1 · ~${line.lotSize} sets/wk · bank ${usd(bank)}`;
  const sets = lot.sets.length;
  return `week ${lot.lotNo} · ${sets} sets · yield ${Math.round(sets ? (100 * (lot.good + lot.reworked)) / sets : 0)}% · fail ${pct1(lot.rollingPct)}/${line.shutdownPct}% · bank ${usd(bank)}`;
}
