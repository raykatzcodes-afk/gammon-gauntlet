// Turns clicks, double-clicks and drags on the board into moves for the
// player whose turn it is. Shared by the game screen and the lessons.

import { useCallback, useMemo, useState } from 'react';
import type { Move } from '../engine/board.ts';
import { checkerPaths, diceToPlay } from '../engine/rules.ts';
import { currentMoves, playMove, type GameState } from '../engine/game.ts';
import type { DieFace, Spot } from './BoardView.tsx';

/** Marks which of the rolled dice have been used, without caring about play order. */
export function diceFaces(game: GameState): DieFace[] {
  if (!game.roll) return [];
  const left = [...game.dice];
  return diceToPlay(game.roll).map((value) => {
    const i = left.indexOf(value);
    if (i === -1) return { value, used: true };
    left.splice(i, 1);
    return { value, used: false };
  });
}

/**
 * `commit` receives the game after each move. Pass `enabled = false` to
 * ignore input, for example while the dice are still tumbling.
 */
export function useCheckerInput(game: GameState, commit: (next: GameState) => void, enabled = true) {
  // A selection only counts for the game state it was made in, so any
  // outside change (a roll, undo, new game) clears it automatically.
  const [selection, setSelection] = useState<{ spot: Spot; game: GameState } | null>(null);
  const selected = selection && selection.game === game ? selection.spot : null;
  const select = useCallback((spot: Spot | null) => setSelection(spot === null ? null : { spot, game }), [game]);

  const moves = useMemo(() => (enabled ? currentMoves(game) : []), [game, enabled]);
  const movable = useMemo(() => new Set<Spot>(moves.map((m) => m.from)), [moves]);
  const pathsFrom = useCallback(
    (spot: Spot): Map<Spot, Move[]> =>
      spot === 'off' || !movable.has(spot) ? new Map() : checkerPaths(game.board, game.turn, game.dice, spot),
    [game, movable],
  );
  const paths = useMemo(() => (selected === null ? new Map<Spot, Move[]>() : pathsFrom(selected)), [selected, pathsFrom]);
  const targets = useMemo(() => new Map<Spot, number>([...paths].map(([to, path]) => [to, path.length])), [paths]);

  /** Plays a run of moves by one checker, then keeps it picked up if it can still move. */
  const playPath = (path: Move[]) => {
    const next = path.reduce(playMove, game);
    commit(next);
    const end = path[path.length - 1].to;
    const canContinue = typeof end === 'number' && currentMoves(next).some((m) => m.from === end);
    setSelection(canContinue ? { spot: end, game: next } : null);
  };

  const onSpotClick = (spot: Spot) => {
    const path = paths.get(spot);
    if (path) playPath(path);
    else select(movable.has(spot) && spot !== selected ? spot : null);
  };

  /** Double-click sends a checker as far as it can go this turn, bearing off if possible. */
  const onSpotDoubleClick = (spot: Spot) => {
    const routes = [...pathsFrom(spot).values()];
    if (routes.length === 0) return;
    const far = routes.reduce((a, b) =>
      b.length > a.length || (b.length === a.length && b[b.length - 1].to === 'off') ? b : a,
    );
    playPath(far);
  };

  const onDrop = (from: Spot, to: Spot | null) => {
    const path = to === null ? undefined : pathsFrom(from).get(to);
    if (path) playPath(path);
    else select(from);
  };

  return {
    selected,
    movable,
    targets,
    clearSelection: () => select(null),
    boardHandlers: { onSpotClick, onSpotDoubleClick, onDragStart: select, onDrop },
  };
}
