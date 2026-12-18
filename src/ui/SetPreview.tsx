// A drawing of the set the line is building right now: an open backgammon
// board whose frame, field, points, checkers, dice and hardware follow the
// build spec, with the product's extras (LEDs, tracker, rugged corners, magnets).
// Plain SVG, so it is sharp at any size.

import { MATERIAL, OPTION, PRODUCT, STANDARD, type MaterialId, type ProductId, type SlotId, type Spec } from '../factory/content.ts';

const FRAME: Record<MaterialId, [fill: string, edge: string]> = {
  wood: ['#8a5a2b', '#5e3a17'], bamboo: ['#d8c27a', '#a8914d'], mahogany: ['#6b2e1e', '#421a10'], plastic: ['#e9e4d8', '#b9b2a2'],
  metal: ['#b9c2cc', '#7f8a96'], carbon: ['#2a2d33', '#101216'], gemstone: ['#1f8f6a', '#0e5a41'],
};
const FIELD: Record<string, string> = { ln_felt: '#2f6b3f', ln_cork: '#b08a5a', ln_suede: '#5b4a8a', ln_leather: '#6b3a22' };
const POINTS: Record<string, [string, string]> = {
  pt_spray: ['#b3261e', '#f2e8d5'], pt_screen: ['#1f4e79', '#f2e8d5'], pt_veneer: ['#3b2414', '#e6c79a'], pt_uv: ['#d94f8a', '#35b6b0'], pt_stone: ['#1f4fa3', '#e8e8e8'],
};
const CHECKERS: Record<string, [string, string]> = {
  ch_acrylic: ['#f4f0e6', '#22201c'], ch_wood: ['#c79a5b', '#4a2e18'], ch_urea: ['#fbfbf5', '#8a1f1f'], ch_alu: ['#c9d2da', '#2b4a8a'], ch_pearl: ['#f3ede2', '#1c1c2a'],
};
const DICE: Record<string, string> = { di_acrylic: '#fbfbf5', di_precision: '#d2343f', di_brass: '#c9a23a', di_gem: '#2fb37a' };
const HARDWARE: Record<string, string | null> = { hw_brass: '#c9a23a', hw_steel: '#9aa3ab', hw_stainless: '#d5dbe0', hw_magnetic: null, hw_titanium: '#7d8794' };
const GLOSS: Record<string, number> = { fin_lacquer: 0.14, fin_oil: 0.04, fin_poly: 0.2, fin_cerakote: 0.02, fin_piano: 0.38 };

/** The starting position: point number to [checkers, colour index]. Points 1-12 run right to left along the bottom, 13-24 left to right along the top. */
const START: Record<number, [number, 0 | 1]> = { 24: [2, 0], 13: [5, 0], 8: [3, 0], 6: [5, 0], 1: [2, 1], 12: [5, 1], 17: [3, 1], 19: [5, 1] };

export function SetPreview({ product, material, spec, width = 260 }: { product: ProductId; material: MaterialId; spec: Spec; width?: number }) {
  const pick = (slot: SlotId) => spec[slot] ?? STANDARD[slot];
  const [frame, edge] = FRAME[material];
  const field = FIELD[pick('lining')] ?? FIELD.ln_felt;
  const points = POINTS[pick('points')] ?? POINTS.pt_spray;
  const checkers = CHECKERS[pick('checkers')] ?? CHECKERS.ch_acrylic;
  const dice = DICE[pick('dice')] ?? DICE.di_acrylic;
  const hardware = HARDWARE[pick('hardware')];
  const gloss = GLOSS[pick('finish')] ?? 0.14;
  const tier = PRODUCT[product].tier;
  // Geometry: a 300 x 200 board, two halves of six points with a bar between.
  const W = 300, H = 200, B = 12, BAR = 16;
  const halfW = (W - 2 * B - BAR) / 2;
  const pw = halfW / 6;
  const ph = 72;
  const x = (n: number) => {
    // Column 0-11 from the left; the bar sits after column 5.
    const col = n <= 12 ? 12 - n : n - 13;
    return B + col * pw + (col >= 6 ? BAR : 0);
  };
  const top = (n: number) => n >= 13;
  const label =
    `${PRODUCT[product].name} in ${MATERIAL[material].name}: ` +
    (['points', 'finish', 'checkers', 'dice', 'hardware', 'lining'] as const).map((s) => OPTION[pick(s)]?.name).join(', ');
  return (
    <svg className="set-preview" viewBox={`0 0 ${W} ${H}`} width={width} role="img" aria-label={label}>
      <title>{label}</title>
      <defs>
        <linearGradient id="sp-gloss" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity={gloss * 1.6} />
          <stop offset="0.45" stopColor="#fff" stopOpacity={gloss * 0.2} />
          <stop offset="1" stopColor="#fff" stopOpacity={0} />
        </linearGradient>
        <pattern id="sp-weave" width="6" height="6" patternUnits="userSpaceOnUse">
          <path d="M0 6 L6 0 M-1 1 L1 -1 M5 7 L7 5" stroke="#fff" strokeOpacity="0.09" strokeWidth="1.5" />
        </pattern>
      </defs>
      {/* Frame */}
      <rect x="1" y="1" width={W - 2} height={H - 2} rx={tier >= 3 ? 16 : 7} fill={frame} stroke={edge} strokeWidth="2" />
      {material === 'carbon' && <rect x="1" y="1" width={W - 2} height={H - 2} rx="7" fill="url(#sp-weave)" />}
      {/* Rugged corner bumpers on the mil-spec case */}
      {tier >= 3 &&
        [[0, 0], [W - 26, 0], [0, H - 26], [W - 26, H - 26]].map(([cx, cy], i) => <rect key={i} x={cx + 1} y={cy + 1} width="24" height="24" rx="8" fill="#23272e" opacity="0.9" />)}
      {/* Playing field: two halves */}
      {[B, B + halfW + BAR].map((fx) => (
        <rect key={fx} x={fx} y={B} width={halfW} height={H - 2 * B} fill={field} stroke={edge} strokeWidth="1" />
      ))}
      {/* The 24 points */}
      {Array.from({ length: 24 }, (_, i) => i + 1).map((n) => {
        const px = x(n);
        const base = top(n) ? B : H - B;
        const tip = top(n) ? B + ph : H - B - ph;
        return <path key={n} d={`M${px + 1} ${base} L${px + pw / 2} ${tip} L${px + pw - 1} ${base} Z`} fill={points[n % 2]} stroke="#000" strokeOpacity="0.18" strokeWidth="0.5" />;
      })}
      {/* Smart board: an LED at the tip of every point */}
      {tier >= 1 &&
        Array.from({ length: 24 }, (_, i) => i + 1).map((n) => (
          <circle key={n} cx={x(n) + pw / 2} cy={top(n) ? B + ph + 4 : H - B - ph - 4} r="1.6" fill={tier >= 4 ? '#7ee0ff' : '#ffd95e'} />
        ))}
      {/* Checkers in the starting position */}
      {Object.entries(START).flatMap(([p, [count, colour]]) => {
        const n = Number(p);
        const r = pw / 2 - 1.5;
        return Array.from({ length: count }, (_, k) => {
          const cy = top(n) ? B + r + 1 + k * (r * 1.55) : H - B - r - 1 - k * (r * 1.55);
          return (
            <g key={`${p}-${k}`}>
              <circle cx={x(n) + pw / 2} cy={cy} r={r} fill={checkers[colour]} stroke="#000" strokeOpacity="0.45" strokeWidth="0.8" />
              <circle cx={x(n) + pw / 2} cy={cy} r={r * 0.55} fill="none" stroke={pick('checkers') === 'ch_pearl' ? '#9fd6e6' : '#000'} strokeOpacity={pick('checkers') === 'ch_pearl' ? 0.9 : 0.15} strokeWidth="1" />
              {/* Autonomous sets: a magnet in every checker */}
              {tier >= 4 && <circle cx={x(n) + pw / 2} cy={cy} r="1.6" fill="#ff5d5d" />}
            </g>
          );
        });
      })}
      {/* Bar, hinges and latch */}
      <rect x={B + halfW} y={B} width={BAR} height={H - 2 * B} fill={frame} stroke={edge} strokeWidth="1" />
      {hardware && (
        <>
          <rect x={B + halfW + 3} y={B + 18} width={BAR - 6} height="16" rx="2" fill={hardware} stroke="#000" strokeOpacity="0.35" strokeWidth="0.6" />
          <rect x={B + halfW + 3} y={H - B - 34} width={BAR - 6} height="16" rx="2" fill={hardware} stroke="#000" strokeOpacity="0.35" strokeWidth="0.6" />
          <rect x={W - 9} y={H / 2 - 9} width="7" height="18" rx="2" fill={hardware} stroke="#000" strokeOpacity="0.35" strokeWidth="0.6" />
        </>
      )}
      {/* Dice */}
      {[0, 1].map((i) => (
        <g key={i} transform={`translate(${B + halfW + BAR + halfW / 2 - 16 + i * 19} ${H / 2 - 7}) rotate(${i ? 12 : -8} 7 7)`}>
          <rect width="14" height="14" rx="3" fill={dice} stroke="#000" strokeOpacity="0.4" strokeWidth="0.7" />
          {(i ? [[4, 4], [10, 10], [7, 7]] : [[4, 4], [10, 10], [4, 10], [10, 4]]).map(([dx, dy], k) => (
            <circle key={k} cx={dx} cy={dy} r="1.3" fill={pick('dice') === 'di_acrylic' ? '#22201c' : '#fff'} />
          ))}
        </g>
      ))}
      {/* Tracker: a GNSS pin and antenna trace */}
      {tier >= 2 && (
        <g transform={`translate(${B + halfW / 2 - 6} ${H / 2 - 8})`}>
          <path d="M6 0 C2 0 0 3 0 6 C0 10 6 16 6 16 C6 16 12 10 12 6 C12 3 10 0 6 0 Z" fill="#35b6b0" stroke="#0e3f3c" strokeWidth="0.8" />
          <circle cx="6" cy="6" r="2.2" fill="#fff" />
        </g>
      )}
      {/* The finish: a sheen across the whole board */}
      <rect x="1" y="1" width={W - 2} height={H - 2} rx={tier >= 3 ? 16 : 7} fill="url(#sp-gloss)" pointerEvents="none" />
    </svg>
  );
}
