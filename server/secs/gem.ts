// GEM (SEMI E30) messages this "fab" uses, and how run events map onto them.
//
// Equipment (a headless tool) -> host (the MES):
//   S1F13/F14  establish communications      <L <A MDLN> <A SOFTREV>> / <L <B COMMACK> <L ...>>
//   S6F11/F12  event report                  <L <U4 DATAID> <U4 CEID> <L <L <U4 RPTID> <L vars...>>>> / <B ACKC6>
//   S5F1/F2    alarm report                  <L <B ALCD> <U4 ALID> <A ALTX>> / <B ACKC5>
// Host -> equipment:
//   S1F1/F2    are you there                 header only / <L <A MDLN> <A SOFTREV>>
//   S2F41/F42  host command (START, STOP)    <L <A RCMD> <L <L <A CPNAME> <CPVAL>>...>> / <L <B HCACK> <L>>
//
// The report layouts below are fixed, as if the host had already linked them
// with S2F33/S2F35; a real tool would let the host define them.

import type { LossCode, RunEvent, WinKind } from '../../src/telemetry/events.ts';
import { A, asList, asNumber, asText, B, I2, L, U1, U2, U4, type Item } from './secs2.ts';

export const MDLN = 'GG-AUTOPLAYER';
export const SOFTREV = '0.1.0';

/** Collection event ids. */
export const CEID = {
  RUN_STARTED: 1001,
  MATCH_ENDED: 1002,
  RELIC_PICKED: 1003,
  RUN_ENDED: 1004,
} as const;

/** Report ids, one per event. */
const RPTID: Record<RunEvent['type'], number> = { RUN_STARTED: 101, MATCH_ENDED: 102, RELIC_PICKED: 103, RUN_ENDED: 104 };

export const ALARMS = {
  HP_CRITICAL: { alid: 1, text: 'HP critical: lot at risk of scrap' },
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
  switch (e.type) {
    case 'RUN_STARTED':
      return [clock, A(e.runId), U4(e.seed)];
    case 'MATCH_ENDED':
      return [
        clock, A(e.runId), U1(e.floor), A(e.opponent), A(e.result), U2(e.points), A(e.lossCode ?? ''), A(e.winKind ?? ''),
        U2(e.turns), U2(e.pipsLeft), U2(e.hitsFor), U2(e.hitsAgainst), U4(e.durationMs), I2(e.hpAfter),
      ];
    case 'RELIC_PICKED':
      return [clock, A(e.runId), U1(e.floor), A(e.relic)];
    case 'RUN_ENDED':
      return [clock, A(e.runId), A(e.outcome), U1(e.floor), U4(e.chips), L(...e.relics.map(A))];
  }
}

/** S6F11 body for a run event. */
export function eventReport(dataId: number, e: RunEvent): Item {
  return L(U4(dataId), U4(CEID[e.type]), L(L(U4(RPTID[e.type]), L(...vars(e)))));
}

/**
 * Turns an S6F11 body back into a run event. Tool runs carry no `source`
 * on the wire: it is always 'tool', with the tool id from the connection.
 */
export function parseEventReport(body: Item | null, toolId: string): RunEvent {
  const [, ceidItem, reports] = asList(body ?? undefined, 3);
  const ceid = asNumber(ceidItem);
  const [report] = asList(reports);
  const [, values] = asList(report, 2);
  const v = asList(values);
  const at = fromClock(asText(v[0]));
  const runId = asText(v[1]);
  switch (ceid) {
    case CEID.RUN_STARTED:
      return { type: 'RUN_STARTED', at, runId, seed: asNumber(v[2]), source: 'tool', toolId };
    case CEID.MATCH_ENDED: {
      const loss = asText(v[6]);
      const win = asText(v[7]);
      return {
        type: 'MATCH_ENDED', at, runId,
        floor: asNumber(v[2]),
        opponent: asText(v[3]),
        result: asText(v[4]) === 'PASS' ? 'PASS' : 'FAIL',
        points: asNumber(v[5]),
        lossCode: loss ? (loss as LossCode) : null,
        winKind: win ? (win as WinKind) : null,
        turns: asNumber(v[8]),
        pipsLeft: asNumber(v[9]),
        hitsFor: asNumber(v[10]),
        hitsAgainst: asNumber(v[11]),
        durationMs: asNumber(v[12]),
        hpAfter: asNumber(v[13]),
      };
    }
    case CEID.RELIC_PICKED:
      return { type: 'RELIC_PICKED', at, runId, floor: asNumber(v[2]), relic: asText(v[3]) };
    case CEID.RUN_ENDED:
      return {
        type: 'RUN_ENDED', at, runId,
        outcome: asText(v[2]) === 'CLEARED' ? 'CLEARED' : 'SCRAPPED',
        floor: asNumber(v[3]),
        chips: asNumber(v[4]),
        relics: asList(v[5]).map(asText),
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
