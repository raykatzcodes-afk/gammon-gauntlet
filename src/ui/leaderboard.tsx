// The counter of weeks played and the leaderboard, as the game shows them, and
// the name a player gives for it. All of it comes from GET /api/leaderboard:
// the MES everyone reports to, or in the demo build the MES in this browser.

import { useEffect, useState } from 'react';
import { PRODUCT, type ProductId } from '../factory/content.ts';
import { cleanPlayer, PLAYER_MAX } from '../telemetry/events.ts';

// Mirrors server/mes/store.ts (the API contract).
export interface Board {
  scope: 'server' | 'browser';
  weeksPlayed: number;
  weeksByLines: number;
  runsPlayed: number;
  players: number;
  setsShipped: number;
  top: { rank: number; runId: string; player: string; source: 'web' | 'tool'; toolId: string | null; product: string; shipped: number; lots: number; capital: number; endedAt: number }[];
}

const KEY = 'gammon-gauntlet-player';
const REFRESH_MS = 8000;

/** The name this browser's player gave, '' when none. */
export function loadPlayer(): string {
  try {
    return cleanPlayer(localStorage.getItem(KEY) ?? '');
  } catch {
    return '';
  }
}
function storePlayer(name: string): void {
  try {
    localStorage.setItem(KEY, name);
  } catch {
    // No storage: the name lasts until the tab is closed.
  }
}

/** The leaderboard, asked for again every few seconds while `active`. Null until the first answer, and when no MES answers. */
export function useBoard(active = true): Board | null {
  const [board, setBoard] = useState<Board | null>(null);
  useEffect(() => {
    if (!active) return;
    let stop = false;
    const load = async () => {
      try {
        const res = await fetch('/api/leaderboard');
        if (!res.ok) throw new Error(String(res.status));
        const b = (await res.json()) as Board;
        if (!stop && Array.isArray(b.top)) setBoard(b);
      } catch {
        // No MES (plain `npm run dev`), or one from before the leaderboard: nothing to show.
      }
    };
    void load();
    const t = setInterval(load, REFRESH_MS);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [active]);
  return board;
}

const count = (n: number) => n.toLocaleString('en-US');

/** What the counter says, in words. */
export function countText(b: Pick<Board, 'scope' | 'weeksPlayed' | 'players'>): string {
  const weeks = `${count(b.weeksPlayed)} ${b.weeksPlayed === 1 ? 'week' : 'weeks'} played`;
  if (b.scope === 'browser') return `${weeks} in this browser`;
  return b.players > 0 ? `${weeks} by everyone · ${count(b.players)} ${b.players === 1 ? 'player' : 'players'} named` : `${weeks} by everyone`;
}

/** The header's counter: every week anyone has played. */
export function GlobalCount() {
  const board = useBoard();
  if (!board) return null;
  return (
    <span className="global-count" title={`${count(board.runsPlayed)} runs started · ${count(board.setsShipped)} sets shipped · the production lines ran ${count(board.weeksByLines)} more weeks`}>
      <span aria-hidden>{board.scope === 'browser' ? '🏭' : '🌍'}</span> {countText(board)}
    </span>
  );
}

/** Who a row belongs to, as the table shows it. */
export const whoOf = (r: Board['top'][number]): string => r.player || (r.source === 'tool' ? (r.toolId ?? 'Production line') : 'Anonymous');

/** The name field. What is typed is kept as typed while typing, and cleaned (letters, digits, spaces, . _ -; 20 at most) when stored. */
export function PlayerName() {
  const [name, setName] = useState(loadPlayer);
  return (
    <label className="player-name">
      <span>Your name on the leaderboard</span>
      <input
        value={name}
        maxLength={PLAYER_MAX}
        placeholder="Anonymous"
        autoComplete="nickname"
        spellCheck={false}
        onChange={(e) => {
          setName(e.target.value);
          storePlayer(cleanPlayer(e.target.value));
        }}
        onBlur={() => setName(cleanPlayer(name))}
      />
    </label>
  );
}

export function BoardTable() {
  const board = useBoard();
  const me = loadPlayer();
  if (!board) return <p className="muted">No MES is answering, so there is no leaderboard to show. (The demo, Docker and `npm run server` all have one.)</p>;
  return (
    <div className="board">
      <h3>
        {board.scope === 'browser' ? '🏭 Leaderboard of this browser' : '🌍 Global leaderboard'} <span className="muted small">· {countText(board)}</span>
      </h3>
      {board.scope === 'browser' && <p className="muted small">The demo keeps its record in your browser: you are up against its three production lines and whoever else played here.</p>}
      {board.top.length === 0 ? (
        <p className="muted">No finished runs yet. Yours could be the first.</p>
      ) : (
        <table className="scores">
          <thead>
            <tr>
              <th>#</th>
              <th>Who</th>
              <th>Product</th>
              <th className="num">Sets shipped</th>
              <th className="num">Weeks</th>
              <th className="num">Earned</th>
            </tr>
          </thead>
          <tbody>
            {board.top.map((r) => {
              const mine = me !== '' && r.source === 'web' && r.player === me;
              const p = PRODUCT[r.product as ProductId];
              return (
                <tr key={r.runId} className={mine ? 'mine' : ''}>
                  <td>{r.rank}</td>
                  <td>
                    {whoOf(r)}
                    {mine && <span className="you"> (you)</span>}
                    {r.source === 'tool' && <span className="muted small"> · line</span>}
                  </td>
                  <td title={p?.name ?? r.product}>{p?.icon ?? r.product}</td>
                  <td className="num">{count(r.shipped)}</td>
                  <td className="num">{r.lots}</td>
                  <td className="num">${count(r.capital)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
