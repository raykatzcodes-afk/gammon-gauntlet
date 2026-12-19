// GEM (SEMI E30) messages this factory uses, and how run events map onto them.
//
// Equipment (a headless production line, tools/line.ts) -> host (the MES):
//   S1F13/F14  establish communications      <L <A MDLN> <A SOFTREV>> / <L <B COMMACK> <L ...>>
//   S6F11/F12  event report                  <L <U4 DATAID> <U4 CEID> <L <L <U4 RPTID> <L vars...>>>> / <B ACKC6>
//   S5F1/F2    alarm report                  <L <B ALCD> <U4 ALID> <A ALTX>> / <B ACKC5>
// Host -> equipment:
//   S1F1/F2    are you there                 header only / <L <A MDLN> <A SOFTREV>>
//   S2F41/F42  host command (START, STOP)    <L <A RCMD> <L <L <A CPNAME> <CPVAL>>...>> / <L <B HCACK> <L>>
//
// The report layouts below are fixed, as if the host had already linked them
// with S2F33/S2F35; a real tool would let the host define them.

import { LEGACY_ROUTE, PRODUCT_IDS, routeFor, type KaizenId, type ProductId, type StationId } from '../../src/factory/content.ts';
import { withRoute, type RunEvent } from '../../src/telemetry/events.ts';
import { DETAIL_TYPES, type DetailEvent } from '../../src/telemetry/detail.ts';
import { A, asList, asNumber, asText, B, BOOLEAN, I4, L, U2, U4, type Item } from './secs2.ts';

export const MDLN = 'GG-LINE';
export const SOFTREV = '0.5.0';

/** Collection event ids. */
export const CEID = {
  RUN_STARTED: 1001,
  LOT_COMPLETED: 1002,
  KAIZEN_PICKED: 1003,
  RUN_ENDED: 1004,
  // Since 0.5.0: the detail of a run (src/telemetry/detail.ts).
  PLANT_REPORTED: 1010,
  LOT_DETAIL: 1011,
  PURCHASE: 1012,
  MAINTENANCE: 1013,
  RUN_REVIEWED: 1014,
  HOLIDAY: 1015,
  SPIN: 1016,
} as const;

/** Report ids, one per event. */
const RPTID: Record<RunEvent['type'], number> = {
  RUN_STARTED: 101, LOT_COMPLETED: 102, KAIZEN_PICKED: 103, RUN_ENDED: 104,
  PLANT_REPORTED: 110, LOT_DETAIL: 111, PURCHASE: 112, MAINTENANCE: 113, RUN_REVIEWED: 114, HOLIDAY: 115, SPIN: 116,
};

/**
 * A detail event's variables as one structured item: whole numbers are I4, text is A, yes/no is BOOLEAN, a list is
 * <L <A arr> items...> and a record is <L <A obj> <L <A name> value>...>, so the host reads it back without knowing
 * the layout. (Every number of a detail event is a whole number that fits I4: see detail.ts.)
 */
export function toItem(v: unknown): Item {
  if (typeof v === 'number') {
    if (!Number.isInteger(v) || Math.abs(v) > 0x7fffffff) throw new Error(`not an I4: ${v}`);
    return I4(v);
  }
  if (typeof v === 'string') return A(v);
  if (typeof v === 'boolean') return BOOLEAN(v);
  if (Array.isArray(v)) return L(A('arr'), ...v.map(toItem));
  if (typeof v === 'object' && v !== null) return L(A('obj'), ...Object.entries(v).map(([k, x]) => L(A(k), toItem(x))));
  throw new Error(`cannot send ${typeof v} over SECS`);
}

export function fromItem(item: Item | undefined): unknown {
  if (!item) throw new Error('missing item');
  if (item.f === 'A') return item.v;
  if (item.f === 'BOOLEAN') return item.v[0] === true;
  if (item.f !== 'L') return asNumber(item);
  const [tag, ...rest] = item.v;
  const kind = tag ? asText(tag) : '';
  if (kind === 'arr') return rest.map(fromItem);
  if (kind === 'obj') return Object.fromEntries(rest.map((p) => { const [k, x] = asList(p, 2); return [asText(k), fromItem(x)]; }));
  throw new Error('expected a list or a record');
}

const isDetail = (e: RunEvent): e is DetailEvent => (DETAIL_TYPES as readonly string[]).includes(e.type);
const DETAIL_BY_CEID = new Map<number, DetailEvent['type']>(DETAIL_TYPES.map((t) => [CEID[t], t]));

export const ALARMS = {
  QUALITY_WARNING: { alid: 1, text: 'Failure rate over warning limit' },
  QUALITY_HOLD: { alid: 2, text: 'Quality hold: line shut down' },
} as const;

/** ALCD bit 8 = alarm set; low bits are the category (6 = equipment status warning). */
export const ALCD_SET = 0x80;
const CATEGORY_WARNING = 6;

/** GEM CLOCK, 16 characters: YYYYMMDDhhmmsscc (cc = centiseconds), in UTC. */
export function toClock(ms: number): string {
  const d = new Date(ms);
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return (
    p(d.getUTCFullYear(), 4) + p(d.getUTCMonth() + 1) + p(d.getUTCDate()) +
    p(d.getUTCHours()) + p(d.getUTCMinutes()) + p(d.getUTCSeconds()) + p(Math.floor(d.getUTCMilliseconds() / 10))
  );
}

export function fromClock(s: string): number {
  if (!/^\d{16}$/.test(s)) throw new Error(`Bad CLOCK "${s}"`);
  const n = (a: number, b: number) => Number(s.slice(a, b));
  return Date.UTC(n(0, 4), n(4, 6) - 1, n(6, 8), n(8, 10), n(10, 12), n(12, 14), n(14, 16) * 10);
}

/** The variables of each report, in order. CLOCK always comes first. */
function vars(e: RunEvent): Item[] {
  const clock = A(toClock(e.at));
  if (isDetail(e)) {
    // Everything but the three every report carries anyway.
    const rest = Object.fromEntries(Object.entries(e).filter(([k]) => k !== 'type' && k !== 'runId' && k !== 'at'));
    return [clock, A(e.runId), toItem(rest)];
  }
  switch (e.type) {
    case 'RUN_STARTED': {
      const { product, route } = withRoute(e);
      return [clock, A(e.runId), U4(e.seed), U2(e.upgradeLevels), A(product), L(...route.map(A))];
    }
    case 'LOT_COMPLETED':
      return [
        clock, A(e.runId), U2(e.lotNo), U2(e.sets), U2(e.good), U2(e.reworked), U2(e.scrapped), U2(e.escaped),
        I4(e.capital), U4(e.cycleMs),
        L(...e.defects.map((d) => L(A(d.station), A(d.code), U2(d.count)))),
        // Since 0.4.0: the lot's route, only when it changed since the last report.
        ...(e.route ? [L(...e.route.map(A))] : []),
      ];
    case 'KAIZEN_PICKED':
      return [clock, A(e.runId), U2(e.lotNo), A(e.kaizen)];
    case 'RUN_ENDED':
      return [clock, A(e.runId), A(e.reason), U2(e.lots), U4(e.shipped), U4(e.capital), L(...e.kaizens.map(A))];
  }
}

/** S6F11 body for a run event. */
export function eventReport(dataId: number, e: RunEvent): Item {
  return L(U4(dataId), U4(CEID[e.type]), L(L(U4(RPTID[e.type]), L(...vars(e)))));
}

/**
 * Turns an S6F11 body back into a run event. Line runs carry no `source`
 * on the wire: it is always 'tool', with the tool id from the connection.
 * The result still goes through parseEvent before the MES stores it.
 */
export function parseEventReport(body: Item | null, toolId: string): RunEvent {
  const [, ceidItem, reports] = asList(body ?? undefined, 3);
  const ceid = asNumber(ceidItem);
  const [report] = asList(reports);
  const [, values] = asList(report, 2);
  const v = asList(values);
  const at = fromClock(asText(v[0]));
  const runId = asText(v[1]);
  const detail = DETAIL_BY_CEID.get(ceid);
  // A detail event: whatever it says goes through parseEvent before the MES stores it.
  if (detail) return { ...(fromItem(v[2]) as object), type: detail, runId, at } as RunEvent;
  switch (ceid) {
    case CEID.RUN_STARTED: {
      // Lines older than 0.3.0 send no product or route: a classic set down the classic line.
      // An unknown product goes through as sent, and parseEvent turns the report down.
      const product = (v[4] ? asText(v[4]) : 'classic') as ProductId;
      const route = v[5]
        ? asList(v[5]).map((s) => asText(s) as StationId)
        : product === 'classic' ? [...LEGACY_ROUTE]
        : PRODUCT_IDS.includes(product) ? routeFor(product, []).map((s) => s.id) : [];
      return { type: 'RUN_STARTED', at, runId, seed: asNumber(v[2]), upgradeLevels: asNumber(v[3]), product, route, source: 'tool', toolId };
    }
    case CEID.LOT_COMPLETED:
      return {
        type: 'LOT_COMPLETED', at, runId,
        lotNo: asNumber(v[2]),
        sets: asNumber(v[3]),
        good: asNumber(v[4]),
        reworked: asNumber(v[5]),
        scrapped: asNumber(v[6]),
        escaped: asNumber(v[7]),
        capital: asNumber(v[8]),
        cycleMs: asNumber(v[9]),
        defects: asList(v[10]).map((d) => {
          const [station, code, count] = asList(d, 3);
          return { station: asText(station) as StationId, code: asText(code), count: asNumber(count) };
        }),
        ...(v[11] ? { route: asList(v[11]).map((s) => asText(s) as StationId) } : {}),
      };
    case CEID.KAIZEN_PICKED:
      return { type: 'KAIZEN_PICKED', at, runId, lotNo: asNumber(v[2]), kaizen: asText(v[3]) as KaizenId };
    case CEID.RUN_ENDED:
      return {
        type: 'RUN_ENDED', at, runId,
        reason: asText(v[2]) === 'QUALITY_HOLD' ? 'QUALITY_HOLD' : 'STOPPED',
        lots: asNumber(v[3]),
        shipped: asNumber(v[4]),
        capital: asNumber(v[5]),
        kaizens: asList(v[6]).map((k) => asText(k) as KaizenId),
      };
    default:
      throw new Error(`Unknown CEID ${ceid}`);
  }
}

export function alarmReport(alarm: keyof typeof ALARMS, set: boolean): Item {
  const a = ALARMS[alarm];
  return L(B((set ? ALCD_SET : 0) | CATEGORY_WARNING), U4(a.alid), A(a.text));
}

export function parseAlarm(body: Item | null): { alid: number; set: boolean; text: string } {
  const [alcd, alid, altx] = asList(body ?? undefined, 3);
  if (alcd.f !== 'B' || alcd.v.length !== 1) throw new Error('Expected ALCD');
  return { alid: asNumber(alid), set: (alcd.v[0] & ALCD_SET) !== 0, text: asText(altx) };
}

export const establishComms = () => L(A(MDLN), A(SOFTREV));

export function parseEstablishComms(body: Item | null): { mdln: string; softrev: string } {
  const [mdln, softrev] = asList(body ?? undefined, 2);
  return { mdln: asText(mdln).slice(0, 20), softrev: asText(softrev).slice(0, 20) };
}

/** HCACK values from E30. */
export const HCACK = { ok: 0, invalidCommand: 1, cannotDoNow: 2 } as const;

export function hostCommand(rcmd: 'START' | 'STOP', params: Record<string, number> = {}): Item {
  return L(A(rcmd), L(...Object.entries(params).map(([k, v]) => L(A(k), U4(v)))));
}

export function parseHostCommand(body: Item | null): { rcmd: string; params: Record<string, number> } {
  const [rcmd, list] = asList(body ?? undefined, 2);
  const params: Record<string, number> = {};
  for (const p of asList(list)) {
    const [name, value] = asList(p, 2);
    params[asText(name)] = asNumber(value);
  }
  return { rcmd: asText(rcmd), params };
}
