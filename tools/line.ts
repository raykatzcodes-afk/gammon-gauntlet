// A headless production line: the "equipment" of this factory. It runs the
// same simulation as the browser and reports to the MES host over HSMS, the
// way fab equipment reports to a factory host.
//
//   S1F13 establish communications, then for each run:
//   S6F11 event reports (RUN_STARTED, LOT_COMPLETED, KAIZEN_PICKED, RUN_ENDED)
//   S5F1  alarms: QUALITY_WARNING while the failure rate is over the warning
//         limit, QUALITY_HOLD when the line shuts down (cleared at the next start)
//   Answers S1F1 (are you there) and S2F41 (host command START / STOP).
//
// Between runs it spends its capital like a player would (progress.ts
// nextPurchase): tests for the defect classes it barely catches, then the next
// product once it can afford it, then the cheapest upgrade or station. So a
// line that runs for a while gets better and moves up to smarter products.
//
//   HOST       MES host, default localhost
//   HSMS_PORT  default 5000
//   DEVICE_ID  HSMS session id 1-65534, becomes the equipment id (LINE-NN); default random
//   RUNS       runs before idling, default 5 (0 = wait for a START, forever = never idle)
//   PACE_MS    pause between lots so the dashboard moves, default 600

import { connect } from 'node:net';
import { randomUUID } from 'node:crypto';
import { HsmsConnection, type Message } from '../server/secs/hsms.ts';
import { A, B, L } from '../server/secs/secs2.ts';
import { alarmReport, establishComms, eventReport, HCACK, MDLN, parseHostCommand, SOFTREV } from '../server/secs/gem.ts';
import { FactoryRun } from '../src/factory/sim.ts';
import { makeRng, randomSeed } from '../src/factory/rng.ts';
import { applyPurchase, carryOver, describe, NEW_FACTORY, nextPurchase, type Owned } from '../src/factory/progress.ts';
import { reviewRun } from '../src/factory/review.ts';
import { PRODUCT } from '../src/factory/content.ts';
import { randomDeviceId } from './device.ts';
import type { RunEvent } from '../src/telemetry/events.ts';
import { runReviewed } from '../src/telemetry/detail.ts';

const host = process.env.HOST ?? 'localhost';
const port = Number(process.env.HSMS_PORT ?? 5000);
const device = Number(process.env.DEVICE_ID ?? randomDeviceId());
const pace = Number(process.env.PACE_MS ?? 600);
let queued = process.env.RUNS === 'forever' ? Infinity : Number(process.env.RUNS ?? 5);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tag = `LINE-${String(device).padStart(2, '0')}`;
const log = (s: string) => console.log(`[${tag}] ${s}`);

let owned: Owned = NEW_FACTORY;
let bank = 0;
let stopping = false;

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
  if (commack !== 0) throw new Error(`host refused S1F13 (COMMACK ${commack}): is another line already online as ${tag}? Give this one a different DEVICE_ID`);
  return conn;
}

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

async function send(conn: HsmsConnection, dataId: { n: number }, e: RunEvent) {
  const r = await conn.request(6, 11, eventReport(dataId.n++, e));
  const ack = r.body?.f === 'B' ? r.body.v[0] : -1;
  if (ack !== 0) log(`S6F12 ACKC6 ${ack} for ${e.type}`);
}

async function runOnce(conn: HsmsConnection, dataId: { n: number }) {
  const seed = randomSeed();
  const run = new FactoryRun({ runId: randomUUID(), seed, plant: owned.plant, rng: makeRng(seed), source: 'tool', toolId: tag });
  await conn.request(5, 1, alarmReport('QUALITY_HOLD', false));
  await send(conn, dataId, run.start(Date.now()));
  let warning = false;
  while (!run.over) {
    if (stopping) {
      const e = run.stop(Date.now());
      if (e) await send(conn, dataId, e);
      break;
    }
    const started = Date.now();
    run.setMaterial(run.bestMaterial());
    if (run.lotsDone === 0) for (const id of Object.values(run.bestSpec())) run.setOption(id);
    await sleep(pace);
    const { lot, events } = run.nextLot(Date.now(), Date.now() - started);
    for (const e of events) await send(conn, dataId, e);
    if (lot.warning !== warning) {
      warning = lot.warning;
      await conn.request(5, 1, alarmReport('QUALITY_WARNING', warning));
    }
    if (run.kaizenDue()) await send(conn, dataId, run.pickKaizen(run.offer()[0], Date.now()));
  }
  if (warning) await conn.request(5, 1, alarmReport('QUALITY_WARNING', false));
  if (run.over === 'QUALITY_HOLD') await conn.request(5, 1, alarmReport('QUALITY_HOLD', true));
  // The run's earnings, its performance bonus, and what a shutdown takes away (staff, stock in house).
  const review = reviewRun(run);
  await send(conn, dataId, runReviewed(run.runId, review, Date.now()));
  bank += run.capital + review.payout;
  owned = carryOver(owned);
  log(`run review: grade ${review.grade} (${review.score}/100), bonus $${review.payout}`);
  log(`${PRODUCT[run.plant.product].name}: ${run.over} after ${run.lotsDone} lots, ${run.shipped} sets shipped, $${run.capital} earned`);
  for (;;) {
    const p = nextPurchase(owned, bank);
    if (!p) break;
    owned = applyPurchase(owned, p);
    bank -= p.cost;
    await send(conn, dataId, { type: 'PURCHASE', runId: run.runId, lotNo: run.lotsDone, kind: p.kind, id: p.id, cost: p.cost, bank: Math.max(0, Math.round(bank)), midRun: false, at: Date.now() });
    log(`bought ${describe(p, owned)} for $${p.cost}`);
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
        stopping = false;
        try {
          await runOnce(conn, dataId);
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
