// Draws the board as SVG. White's home board is bottom right; white moves
// counterclockwise from point 24 (top right) to point 1 (bottom right).

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { Board, Player } from '../engine/board.ts';

/** A place on the board a player can click: a point index, the bar, or the bear-off tray. */
export type Spot = number | 'bar' | 'off';

export interface DieFace {
  value: number;
  used: boolean;
}

/**
 * What the dice area offers the current player:
 * roll (with an optional double), tap the dice to finish the turn, or nothing.
 */
export type DicePrompt = 'roll' | 'confirm' | null;

interface Props {
  board: Board;
  turn: Player;
  dice: DieFace[];
  /** True while the dice are tumbling after a roll. */
  rolling: boolean;
  prompt: DicePrompt;
  canDouble: boolean;
  cube: { value: number; owner: Player | null };
  /** Spots holding a checker that can move right now. */
  movable: Set<Spot>;
  selected: Spot | null;
  /** Where the selected checker can go, with how many moves each takes. */
  targets: Map<Spot, number>;
  onSpotClick: (spot: Spot) => void;
  onSpotDoubleClick: (spot: Spot) => void;
  /** A checker on `spot` has been picked up by dragging. */
  onDragStart: (spot: Spot) => void;
  /** A dragged checker was let go over `to` (null when off the board). */
  onDrop: (from: Spot, to: Spot | null) => void;
  onRoll: () => void;
  onDouble: () => void;
  onConfirm: () => void;
}

const PW = 60; // point width
const BAR = 60;
const PAD = 24; // frame thickness
const TRAY = 70;
const H = 640;
const PH = 262; // point height
const R = 26; // checker radius
const LEFT = PAD;
const RIGHT = PAD + 6 * PW + BAR;
const BAR_X = PAD + 6 * PW;
const TRAY_X = RIGHT + 6 * PW + PAD / 2;
const W = TRAY_X + TRAY + PAD / 2;
const TOP = PAD;
const BOTTOM = H - PAD;
const MID = H / 2;
const SLAB = 12; // height of a borne-off checker

const isTop = (i: number) => i >= 12;

function pointX(i: number): number {
  if (i < 6) return RIGHT + (5 - i) * PW;
  if (i < 12) return LEFT + (11 - i) * PW;
  if (i < 18) return LEFT + (i - 12) * PW;
  return RIGHT + (i - 18) * PW;
}

/** Y of the k-th checker on a stack, squeezed together when there are more than five. */
function stackY(top: boolean, k: number, count: number): number {
  const step = count > 5 ? (PH - 2 * R) / (count - 1) : 2 * R;
  return top ? TOP + R + k * step : BOTTOM - R - k * step;
}

const checkerFill = (p: Player) => (p === 'white' ? 'var(--checker-white)' : 'var(--checker-black)');
const checkerEdge = (p: Player) => (p === 'white' ? 'var(--checker-white-edge)' : 'var(--checker-black-edge)');

function Checker({
  x,
  y,
  player,
  ring,
  label,
}: {
  x: number;
  y: number;
  player: Player;
  ring?: 'selected' | 'movable';
  label?: string;
}) {
  return (
    <g>
      <circle cx={x} cy={y} r={R - 1} fill={checkerFill(player)} stroke={checkerEdge(player)} strokeWidth={2} />
      <circle cx={x} cy={y} r={R - 9} fill="none" stroke={checkerEdge(player)} strokeWidth={1.5} opacity={0.5} />
      {ring && (
        <circle
          cx={x}
          cy={y}
          r={R + 1}
          fill="none"
          stroke="var(--highlight)"
          strokeWidth={ring === 'selected' ? 4 : 2}
          strokeDasharray={ring === 'movable' ? '5 4' : undefined}
        />
      )}
      {label && (
        <text x={x} y={y + 6} textAnchor="middle" className="checker-label" fill={checkerEdge(player)}>
          {label}
        </text>
      )}
    </g>
  );
}

const PIPS: Record<number, [number, number][]> = {
  1: [[0, 0]],
  2: [[-1, -1], [1, 1]],
  3: [[-1, -1], [0, 0], [1, 1]],
  4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
  5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
  6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
};

function Die({
  x,
  y,
  size,
  face,
  player,
  tumbling,
}: {
  x: number;
  y: number;
  size: number;
  face: DieFace;
  player: Player;
  tumbling: boolean;
}) {
  const pipColor = player === 'white' ? 'var(--checker-black)' : 'var(--checker-white)';
  return (
    <g opacity={face.used ? 0.3 : 1} className={tumbling ? 'die-tumble' : undefined}>
      <rect
        x={x}
        y={y}
        width={size}
        height={size}
        rx={size * 0.18}
        fill={checkerFill(player)}
        stroke={player === 'white' ? 'var(--checker-white-edge)' : 'var(--die-black-edge)'}
        strokeWidth={2}
      />
      {PIPS[face.value].map(([dx, dy], i) => (
        <circle key={i} cx={x + size / 2 + dx * size * 0.27} cy={y + size / 2 + dy * size * 0.27} r={size * 0.09} fill={pipColor} />
      ))}
    </g>
  );
}

const SCRAMBLE_MS = 140;

/** The dice row. While rolling it shows random faces so the dice look like they are tumbling. */
function DiceRow({
  faces,
  cx,
  player,
  rolling,
  confirm,
  onConfirm,
}: {
  faces: DieFace[];
  cx: number;
  player: Player;
  rolling: boolean;
  confirm: boolean;
  onConfirm: () => void;
}) {
  const [scramble, setScramble] = useState<number[] | null>(null);
  const count = faces.length;
  useEffect(() => {
    if (!rolling) return;
    const id = setInterval(
      () => setScramble(Array.from({ length: count }, () => 1 + Math.floor(Math.random() * 6))),
      SCRAMBLE_MS,
    );
    return () => clearInterval(id);
  }, [rolling, count]);

  const shown = rolling && scramble ? scramble.map((value) => ({ value, used: false })) : faces;
  const size = shown.length > 2 ? 40 : 48;
  const gap = 10;
  const width = shown.length * size + (shown.length - 1) * gap;
  const left = cx - width / 2;

  return (
    <g
      className={confirm ? 'dice-confirm' : undefined}
      pointerEvents={confirm ? undefined : 'none'}
      onClick={confirm ? onConfirm : undefined}
    >
      {confirm && (
        <rect
          className="confirm-ring"
          x={left - 8}
          y={MID - size / 2 - 8}
          width={width + 16}
          height={size + 16}
          rx={12}
          fill="var(--highlight)"
          fillOpacity={0.12}
          stroke="var(--highlight)"
          strokeWidth={2.5}
        />
      )}
      {shown.map((face, k) => (
        <Die
          key={k}
          x={left + k * (size + gap)}
          y={MID - size / 2}
          size={size}
          face={face}
          player={player}
          tumbling={rolling}
        />
      ))}
    </g>
  );
}

function BoardButton({
  x,
  width,
  label,
  primary,
  onClick,
}: {
  x: number;
  width: number;
  label: string;
  primary?: boolean;
  onClick: () => void;
}) {
  const h = 46;
  return (
    <g className={`board-button${primary ? ' primary' : ''}`} onClick={onClick} role="button" aria-label={label}>
      <rect x={x} y={MID - h / 2} width={width} height={h} rx={10} />
      <text x={x + width / 2} y={MID + 6} textAnchor="middle">
        {label}
      </text>
    </g>
  );
}

/** Which spot is under a point in board coordinates. Inverse of pointX. */
function spotAt(x: number, y: number): Spot | null {
  if (y < 0 || y > H) return null;
  if (x >= TRAY_X && x <= TRAY_X + TRAY) return 'off';
  if (x >= BAR_X && x < BAR_X + BAR) return 'bar';
  const top = y < MID;
  if (x >= LEFT && x < LEFT + 6 * PW) {
    const col = Math.floor((x - LEFT) / PW);
    return top ? 12 + col : 11 - col;
  }
  if (x >= RIGHT && x < RIGHT + 6 * PW) {
    const col = Math.floor((x - RIGHT) / PW);
    return top ? 18 + col : 5 - col;
  }
  return null;
}

/** How far (in board units) the pointer must travel before a press becomes a drag. */
const DRAG_START = 8;
const DOUBLE_TAP_MS = 350;

interface Press {
  spot: Spot;
  x: number;
  y: number;
  pointerId: number;
  dragging: boolean;
}

export function BoardView({
  board,
  turn,
  dice,
  rolling,
  prompt,
  canDouble,
  cube,
  movable,
  selected,
  targets,
  onSpotClick,
  onSpotDoubleClick,
  onDragStart,
  onDrop,
  onRoll,
  onDouble,
  onConfirm,
}: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const press = useRef<Press | null>(null);
  const lastTap = useRef<{ spot: Spot; time: number } | null>(null);
  const [drag, setDrag] = useState<{ from: Spot; x: number; y: number } | null>(null);

  const toBoard = (e: ReactPointerEvent) =>
    new DOMPoint(e.clientX, e.clientY).matrixTransform(svgRef.current!.getScreenCTM()!.inverse());

  const onPointerDown = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    if ((e.target as Element).closest('.board-button, .dice-confirm')) return;
    const p = toBoard(e);
    const spot = spotAt(p.x, p.y);
    if (spot !== null) press.current = { spot, x: p.x, y: p.y, pointerId: e.pointerId, dragging: false };
  };

  const onPointerMove = (e: ReactPointerEvent) => {
    const pr = press.current;
    if (!pr || pr.pointerId !== e.pointerId) return;
    const p = toBoard(e);
    if (!pr.dragging) {
      if (Math.hypot(p.x - pr.x, p.y - pr.y) < DRAG_START) return;
      if (!movable.has(pr.spot)) {
        press.current = null;
        return;
      }
      pr.dragging = true;
      svgRef.current!.setPointerCapture(e.pointerId);
      onDragStart(pr.spot);
    }
    setDrag({ from: pr.spot, x: p.x, y: p.y });
  };

  const onPointerUp = (e: ReactPointerEvent) => {
    const pr = press.current;
    if (!pr || pr.pointerId !== e.pointerId) return;
    press.current = null;
    const p = toBoard(e);
    const spot = spotAt(p.x, p.y);
    if (pr.dragging) {
      setDrag(null);
      onDrop(pr.spot, spot);
      return;
    }
    if (spot === null) return;

    // A second tap on a checker that the first tap picked up sends it as far as it can go.
    const now = performance.now();
    const last = lastTap.current;
    if (last && last.spot === spot && now - last.time < DOUBLE_TAP_MS) {
      lastTap.current = null;
      onSpotDoubleClick(spot);
      return;
    }
    lastTap.current = movable.has(spot) && !targets.has(spot) ? { spot, time: now } : null;
    onSpotClick(spot);
  };

  const onPointerCancel = () => {
    press.current = null;
    setDrag(null);
  };

  const hover = drag ? spotAt(drag.x, drag.y) : null;
  const lifted = drag?.from ?? null;

  const ringFor = (spot: Spot): 'selected' | 'movable' | undefined =>
    selected === spot ? 'selected' : movable.has(spot) ? 'movable' : undefined;

  const points = board.points.map((n, i) => {
    const x = pointX(i);
    const top = isTop(i);
    const tipY = top ? TOP + PH : BOTTOM - PH;
    const baseY = top ? TOP : BOTTOM;
    const player: Player = n > 0 ? 'white' : 'black';
    const count = Math.abs(n) - (lifted === i ? 1 : 0);
    const steps = targets.get(i);
    // Just inside the tip, clear of the dice in the middle of the board.
    const dotY = top ? TOP + PH - 14 : BOTTOM - PH + 14;
    return (
      <g key={i} className="spot">
        <rect x={x} y={top ? TOP : MID} width={PW} height={MID - TOP} fill="transparent" />
        <polygon
          points={`${x},${baseY} ${x + PW},${baseY} ${x + PW / 2},${tipY}`}
          fill={i % 2 === 0 ? 'var(--point-a)' : 'var(--point-b)'}
        />
        {steps !== undefined && (
          <rect
            x={x + 2}
            y={top ? TOP : BOTTOM - PH - 8}
            width={PW - 4}
            height={PH + 8}
            rx={8}
            fill="var(--highlight)"
            opacity={hover === i ? 0.45 : steps === 1 ? 0.22 : 0.13}
          />
        )}
        {Array.from({ length: count }, (_, k) => (
          <Checker
            key={k}
            x={x + PW / 2}
            y={stackY(top, k, count)}
            player={player}
            ring={k === count - 1 && lifted !== i ? ringFor(i) : undefined}
            label={k === count - 1 && count > 5 ? String(count) : undefined}
          />
        ))}
        {/* A solid dot is one die away; a ring means the move uses several dice. */}
        {steps !== undefined && (
          <circle
            cx={x + PW / 2}
            cy={dotY}
            r={6}
            className="target-dot"
            fill={steps === 1 ? 'var(--highlight)' : 'none'}
            stroke="var(--highlight)"
            strokeWidth={2.5}
          />
        )}
        <text x={x + PW / 2} y={top ? TOP - 8 : BOTTOM + 17} textAnchor="middle" className="point-number">
          {i + 1}
        </text>
      </g>
    );
  });

  // Checkers on the bar sit near the middle: white above, black below.
  const barStack = (player: Player) => {
    const count = board.bar[player] - (lifted === 'bar' && player === turn ? 1 : 0);
    const shown = Math.min(count, 4);
    return Array.from({ length: shown }, (_, k) => (
      <Checker
        key={`${player}${k}`}
        x={BAR_X + BAR / 2}
        y={player === 'white' ? MID - 44 - R - k * 2 * R : MID + 44 + R + k * 2 * R}
        player={player}
        ring={player === turn && k === shown - 1 && lifted !== 'bar' ? ringFor('bar') : undefined}
        label={k === shown - 1 && count > shown ? String(count) : undefined}
      />
    ));
  };

  // Borne-off checkers stack as slabs: white from the bottom, black from the top.
  const offStack = (player: Player) =>
    Array.from({ length: board.off[player] }, (_, k) => (
      <rect
        key={`${player}${k}`}
        x={TRAY_X + 8}
        y={player === 'white' ? BOTTOM - 4 - (k + 1) * SLAB : TOP + 4 + k * SLAB}
        width={TRAY - 16}
        height={SLAB - 2}
        rx={3}
        fill={checkerFill(player)}
        stroke={checkerEdge(player)}
      />
    ));

  const cubeY = cube.owner === null ? MID - 22 : cube.owner === 'white' ? MID + 50 : MID - 94;
  const offTarget = targets.has('off');
  // Each player rolls on their own side: white on the right, black on the left.
  const sideX = turn === 'white' ? RIGHT : LEFT;
  const sideCx = sideX + 3 * PW;

  return (
    <svg
      ref={svgRef}
      className={`board${drag ? ' dragging' : ''}`}
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label="Backgammon board"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    >
      <rect x={0} y={0} width={W} height={H} rx={14} fill="var(--frame)" />
      <rect x={LEFT} y={TOP} width={6 * PW} height={BOTTOM - TOP} fill="var(--felt)" />
      <rect x={RIGHT} y={TOP} width={6 * PW} height={BOTTOM - TOP} fill="var(--felt)" />
      {points}

      <g className="spot">
        <rect x={BAR_X} y={TOP} width={BAR} height={BOTTOM - TOP} fill="var(--frame-dark)" />
        {barStack('white')}
        {barStack('black')}
      </g>

      <g className="spot">
        <rect x={TRAY_X} y={TOP} width={TRAY} height={BOTTOM - TOP} rx={6} fill="var(--frame-dark)" />
        {offTarget && (
          <rect
            className="off-target"
            x={TRAY_X}
            y={turn === 'white' ? MID : TOP}
            width={TRAY}
            height={MID - TOP}
            rx={6}
            fill="var(--highlight)"
            opacity={hover === 'off' ? 0.5 : 0.3}
          />
        )}
        {offStack('white')}
        {offStack('black')}
      </g>

      <g pointerEvents="none">
        <rect x={TRAY_X + 13} y={cubeY} width={44} height={44} rx={7} fill="var(--cube)" stroke="var(--cube-edge)" strokeWidth={2} />
        <text x={TRAY_X + 35} y={cubeY + 29} textAnchor="middle" className="cube-label">
          {cube.value === 1 ? 64 : cube.value}
        </text>
      </g>

      {prompt === 'roll' ? (
        canDouble ? (
          <>
            <BoardButton x={sideCx - 140} width={150} label="Roll" primary onClick={onRoll} />
            <BoardButton x={sideCx + 20} width={120} label={`Double ×${cube.value * 2}`} onClick={onDouble} />
          </>
        ) : (
          <BoardButton x={sideCx - 80} width={160} label="Roll" primary onClick={onRoll} />
        )
      ) : (
        <DiceRow
          faces={dice}
          cx={sideCx}
          player={turn}
          rolling={rolling}
          confirm={prompt === 'confirm'}
          onConfirm={onConfirm}
        />
      )}

      {drag && (
        <g pointerEvents="none">
          <Checker x={drag.x} y={drag.y} player={turn} ring="selected" />
        </g>
      )}
    </svg>
  );
}
