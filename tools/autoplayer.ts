// A headless "tool": plays runs on its own and reports them to the MES host
// over HSMS, the way fab equipment reports to a factory host.
//
//   S1F13 establish communications, then for each run:
//   S6F11 event reports (RUN_STARTED, MATCH_ENDED, RELIC_PICKED, RUN_ENDED)
//   S5F1  alarm set when HP drops to 2 or less, cleared when the run ends
//   Answers S1F1 (are you there) and S2F41 (host command START / STOP).
//
//   HOST       MES host, default localhost
//   HSMS_PORT  default 5000
//   DEVICE_ID  HSMS session id, becomes the tool id (TOOL-NN); default random
//   RUNS       runs to play before idling, default 5 (0 = wait for START)
//   PACE_MS    pause between events so the dashboard moves, default 300

import { connect } from 'node:net';
import { randomUUID } from 'node:crypto';
import { HsmsConnection, type Message } from '../server/secs/hsms.ts';
import { A, B, L } from '../server/secs/secs2.ts';
import { alarmReport, establishComms, eventReport, HCACK, MDLN, parseHostCommand, SOFTREV } from '../server/secs/gem.ts';
import { simulateRun, type Pilot } from '../src/rogue/sim.ts';
import { makeRng, randomSeed } from '../src/rogue/rng.ts';
import type { RunEvent } from '../src/telemetry/events.ts';

const host = process.env.HOST ?? 'localhost';
const port = Number(process.env.HSMS_PORT ?? 5000);
const device = Number(process.env.DEVICE_ID ?? 1 + Math.floor(Math.random() * 99));
const pace = Number(process.env.PACE_MS ?? 300);
let queued = Number(process.env.RUNS ?? 5);

const PILOTS: Pilot[] = [
  { personality: 'balanced', jitter: 0.1 },
  { personality: 'primer', jitter: 0.2 },
  { personality: 'blitzer', jitter: 0.2 },
  { personality: 'runner', jitter: 0.3 },
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tag = `TOOL-${String(device).padStart(2, '0')}`;
const log = (s: string) => console.log(`[${tag}] ${s}`);

async function open(): Promise<HsmsConnection> {
  const socket = connect(port, host);
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('error', reject);
  });
  const conn = new HsmsConnection(socket, device);
  await conn.select();
  const r = await conn.request(1, 13, establishComms());
  const commack = r.body?.f === 'L' && r.body.v[0]?.f === 'B' ? r.body.v[0].v[0] : -1;
  if (commack !== 0) throw new Error(`host refused S1F13 (COMMACK ${commack})`);
  return conn;
}

let stopping = false;

function answerHost(conn: HsmsConnection, m: Message) {
  if (m.stream === 1 && m.fn === 1) return conn.reply(m, L(A(MDLN), A(SOFTREV)));
  if (m.stream === 2 && m.fn === 41) {
    try {
      const { rcmd, params } = parseHostCommand(m.body);
      if (rcmd === 'START') {
        queued += Math.min(100, params.RUNS ?? 1);
        stopping = false;
        log(`host START, ${queued} queued`);
        return conn.reply(m, L(B(HCACK.ok), L()));
      }
      if (rcmd === 'STOP') {
        queued = 0;
        stopping = true;
        log('host STOP');
        return conn.reply(m, L(B(HCACK.ok), L()));
      }
      return conn.reply(m, L(B(HCACK.invalidCommand), L()));
    } catch {
      return conn.error(m, 7);
    }
  }
  conn.error(m, 5);
}

async function playOne(conn: HsmsConnection, dataId: { n: number }) {
  const seed = randomSeed();
  const pilot = PILOTS[seed % PILOTS.length];
  const events: RunEvent[] = [];
  // The run is simulated up front with a fake clock, then reported at a
  // watchable pace with real timestamps shifted to now.
  simulateRun(randomUUID(), seed, makeRng(seed), pilot, (e) => events.push(e), tag, 0);
  const shift = Date.now();
  let alarmed = false;
  for (const e of events) {
    if (stopping) return;
    const at = shift + e.at;
    const r = await conn.request(6, 11, eventReport(dataId.n++, { ...e, at }));
    const ack = r.body?.f === 'B' ? r.body.v[0] : -1;
    if (ack !== 0) log(`S6F12 ACKC6 ${ack} for ${e.type}`);
    if (e.type === 'MATCH_ENDED' && e.hpAfter <= 2 && e.hpAfter > 0 && !alarmed) {
      alarmed = true;
      await conn.request(5, 1, alarmReport('HP_CRITICAL', true));
    }
    if (e.type === 'RUN_ENDED') {
      if (alarmed) await conn.request(5, 1, alarmReport('HP_CRITICAL', false));
      log(`${e.outcome} on floor ${e.floor} (${pilot.personality})`);
    }
    await sleep(pace);
  }
}

async function main() {
  const dataId = { n: 1 };
  for (;;) {
    let conn: HsmsConnection;
    try {
      conn = await open();
    } catch (e) {
      log(`cannot reach ${host}:${port} (${(e as Error).message}); retrying`);
      await sleep(3000);
      continue;
    }
    log(`online with ${host}:${port}`);
    conn.on('message', (m: Message) => answerHost(conn, m));
    const closed = new Promise<void>((r) => conn.once('close', r));
    let up = true;
    void closed.then(() => (up = false));
    conn.on('error', () => {});
    while (up) {
      if (queued > 0) {
        queued--;
        try {
          await playOne(conn, dataId);
        } catch (e) {
          log(`run aborted: ${(e as Error).message}`);
        }
      } else {
        await Promise.race([sleep(2000), closed]);
        // Keep the link checked while idle (HSMS linktest).
        if (up) await conn.linktest().catch(() => {});
      }
    }
    log('link lost; reconnecting');
    await sleep(1000);
  }
}

void main();
