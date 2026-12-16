// MES on MariaDB (or MySQL 8). Every write is idempotent so tools can resend
// after a timeout: INSERT IGNORE on natural keys, upserts for equipment.

import mysql, { type Pool, type RowDataPacket } from 'mysql2/promise';
import type { RunEvent } from '../../src/telemetry/events.ts';
import { migrate } from '../db/migrate.ts';
import {
  controlChart,
  pareto,
  pct,
  RECENT_LOTS,
  SPC_WINDOW,
  type Dashboard,
  type LotRow,
  type Store,
} from './store.ts';

const time = (ms: number) => new Date(ms);
const num = (v: unknown) => Number(v ?? 0);

export class MariaDbStore implements Store {
  private readonly pool: Pool;

  private constructor(pool: Pool) {
    this.pool = pool;
  }

  static async connect(url: string): Promise<MariaDbStore> {
    const pool = mysql.createPool({
      uri: url,
      connectionLimit: 8,
      multipleStatements: true, // for migration files
      timezone: 'Z',
      dateStrings: false,
    });
    await migrate(pool);
    return new MariaDbStore(pool);
  }

  private async ensureLot(runId: string, at: number) {
    await this.pool.execute(`INSERT IGNORE INTO lots (run_id, source, started_at) VALUES (?, 'web', ?)`, [runId, time(at)]);
  }

  async record(e: RunEvent): Promise<void> {
    switch (e.type) {
      case 'RUN_STARTED':
        await this.pool.execute(
          `INSERT IGNORE INTO lots (run_id, source, tool_id, seed, started_at) VALUES (?, ?, ?, ?, ?)`,
          [e.runId, e.source, e.toolId ?? null, e.seed, time(e.at)],
        );
        return;
      case 'MATCH_ENDED': {
        await this.ensureLot(e.runId, e.at);
        // The attempt number is worked out in the same statement, so two
        // results for one floor can never get the same number.
        await this.pool.execute(
          `INSERT IGNORE INTO step_results
             (run_id, floor, attempt, opponent, result, points, loss_code, win_kind, turns, pips_left,
              hits_for, hits_against, duration_ms, hp_after, ended_at)
           SELECT ?, ?, COALESCE(MAX(attempt), 0) + 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
           FROM step_results WHERE run_id = ? AND floor = ?`,
          [
            e.runId, e.floor, e.opponent, e.result, e.points, e.lossCode, e.winKind, e.turns, e.pipsLeft,
            e.hitsFor, e.hitsAgainst, e.durationMs, e.hpAfter, time(e.at), e.runId, e.floor,
          ],
        );
        const reached = e.result === 'PASS' ? Math.min(9, e.floor + 1) : e.floor;
        await this.pool.execute(`UPDATE lots SET floor_reached = GREATEST(floor_reached, ?) WHERE run_id = ?`, [reached, e.runId]);
        return;
      }
      case 'RELIC_PICKED':
        await this.ensureLot(e.runId, e.at);
        await this.pool.execute(`INSERT IGNORE INTO lot_relics (run_id, relic, floor, picked_at) VALUES (?, ?, ?, ?)`, [
          e.runId, e.relic, e.floor, time(e.at),
        ]);
        return;
      case 'RUN_ENDED':
        await this.ensureLot(e.runId, e.at);
        await this.pool.execute(
          `UPDATE lots SET status = ?, floor_reached = ?, chips = ?, ended_at = ? WHERE run_id = ? AND status = 'ACTIVE'`,
          [e.outcome, e.floor, e.chips, time(e.at), e.runId],
        );
        return;
    }
  }

  async toolOnline(toolId: string, mdln: string, softrev: string, at: number) {
    await this.pool.execute(
      `INSERT INTO equipment (tool_id, mdln, softrev, comm_state, last_seen) VALUES (?, ?, ?, 'ONLINE', ?)
       ON DUPLICATE KEY UPDATE mdln = VALUES(mdln), softrev = VALUES(softrev), comm_state = 'ONLINE', last_seen = VALUES(last_seen)`,
      [toolId, mdln, softrev, time(at)],
    );
  }

  async toolOffline(toolId: string, at: number) {
    await this.pool.execute(`UPDATE equipment SET comm_state = 'OFFLINE', last_seen = ? WHERE tool_id = ?`, [time(at), toolId]);
  }

  async alarm(toolId: string, alid: number, text: string, set: boolean, at: number) {
    if (set) {
      await this.pool.execute(
        `INSERT INTO alarms (tool_id, alid, altx, set_at)
         SELECT ?, ?, ?, ? FROM DUAL
         WHERE NOT EXISTS (SELECT 1 FROM alarms WHERE tool_id = ? AND alid = ? AND cleared_at IS NULL)`,
        [toolId, alid, text.slice(0, 80), time(at), toolId, alid],
      );
    } else {
      await this.pool.execute(`UPDATE alarms SET cleared_at = ? WHERE tool_id = ? AND alid = ? AND cleared_at IS NULL`, [
        time(at), toolId, alid,
      ]);
    }
  }

  private async rows(sql: string, params: unknown[] = []): Promise<RowDataPacket[]> {
    const [rows] = await this.pool.query<RowDataPacket[]>(sql, params);
    return rows;
  }

  async dashboard(): Promise<Dashboard> {
    const [k] = await this.rows(
      `SELECT COUNT(*) AS started,
              SUM(status = 'ACTIVE') AS active,
              SUM(status = 'CLEARED') AS cleared,
              SUM(status = 'SCRAPPED') AS scrapped,
              AVG(floor_reached) AS avg_floor
       FROM lots`,
    );
    const [fpy] = await this.rows(`SELECT first_attempts, first_passes FROM v_first_pass_yield`);
    const [m] = await this.rows(`SELECT COUNT(*) AS n FROM step_results`);
    const steps = await this.rows(`SELECT * FROM v_step_yield ORDER BY floor`);
    const losses = await this.rows(`SELECT loss_code, failures FROM v_loss_pareto`);
    const spc = await this.rows(
      `SELECT turns, result FROM (SELECT turns, result, ended_at, id FROM step_results ORDER BY ended_at DESC, id DESC LIMIT ?) t
       ORDER BY ended_at, id`,
      [SPC_WINDOW],
    );
    const relics = await this.rows(`SELECT * FROM v_relic_clear_rate ORDER BY clear_rate_pct DESC, lots DESC`);
    const tools = await this.rows(
      `SELECT e.tool_id, e.mdln, e.softrev, e.comm_state, e.last_seen,
              (SELECT COUNT(*) FROM lots l WHERE l.tool_id = e.tool_id) AS lots,
              (SELECT GROUP_CONCAT(a.altx SEPARATOR '\n') FROM alarms a WHERE a.tool_id = e.tool_id AND a.cleared_at IS NULL) AS alarms
       FROM equipment e ORDER BY e.tool_id`,
    );
    const recent = await this.rows(
      `SELECT run_id, source, tool_id, status, floor_reached, chips, started_at FROM lots ORDER BY started_at DESC LIMIT ?`,
      [RECENT_LOTS],
    );

    const cleared = num(k.cleared);
    const scrapped = num(k.scrapped);
    return {
      kpis: {
        lotsStarted: num(k.started),
        lotsActive: num(k.active),
        lotsCleared: cleared,
        lotsScrapped: scrapped,
        lineYieldPct: pct(cleared, cleared + scrapped),
        firstPassYieldPct: pct(num(fpy?.first_passes), num(fpy?.first_attempts)),
        avgFloorReached: Math.round(num(k.avg_floor) * 10) / 10,
        matches: num(m.n),
      },
      stepYield: steps.map((r) => ({
        floor: num(r.floor), opponent: String(r.opponent), attempts: num(r.attempts), passes: num(r.passes), yieldPct: num(r.yield_pct),
      })),
      lossPareto: pareto(new Map(losses.map((r) => [String(r.loss_code), num(r.failures)]))),
      spc: controlChart(spc.map((r) => ({ turns: num(r.turns), result: r.result === 'PASS' ? 'PASS' : 'FAIL' }))),
      relics: relics.map((r) => ({ relic: String(r.relic), lots: num(r.lots), cleared: num(r.cleared), clearRatePct: num(r.clear_rate_pct) })),
      equipment: tools.map((t) => ({
        toolId: String(t.tool_id),
        mdln: String(t.mdln),
        softrev: String(t.softrev),
        state: t.comm_state === 'ONLINE' ? 'ONLINE' : 'OFFLINE',
        lastSeen: new Date(t.last_seen).getTime(),
        lots: num(t.lots),
        activeAlarms: t.alarms ? String(t.alarms).split('\n') : [],
      })),
      recentLots: recent.map(
        (r): LotRow => ({
          runId: String(r.run_id),
          source: r.source === 'tool' ? 'tool' : 'web',
          toolId: r.tool_id ? String(r.tool_id) : null,
          status: r.status,
          floor: num(r.floor_reached),
          chips: num(r.chips),
          startedAt: new Date(r.started_at).getTime(),
        }),
      ),
    };
  }

  async close() {
    await this.pool.end();
  }
}
