// Rival stations and upgrade paths: the choices a station itself offers.
//
// A rival is another way to do a step: a waterjet instead of the CNC router, a master carver instead of the
// carving station, an AI vision fixture instead of the test fixture. It stands in the step's place on the line
// (the step keeps its id, so its machine's Mk, the upgrades that cut it, the aids that help it and the parts
// fitted to it all carry on) and changes what the step does: every rival gives something and costs something.
// Rivals unlock with finished runs, a few at a time. A plant owns the rivals it bought and picks which one stands
// in each step (or the standard station) for nothing, any week.
//
// Upgrade paths: every station has three levels to buy, and at each level one of two paths: speed or precision,
// a sensitive test or a forgiving one. A path can be changed later by paying for its level again.
//
// Prices are in classic-line dollars and scale with the tier of the station (TIER_PRICE), like stations.

import { STATION, TIER_PRICE, type Station, type StationId } from './content.ts';
import type { ModuleFx } from './modules.ts';

export type RivalId = string;

export interface Rival extends ModuleFx {
  id: RivalId;
  /** The step it can stand in. */
  of: StationId;
  name: string;
  icon: string;
  /** What it does, with the joke. */
  text: string;
  /** Finished runs before it can be bought (the step's product tier must be built too). */
  runs: number;
  price: number;
}

const rv = (id: string, of: StationId, name: string, icon: string, runs: number, price: number, text: string, fx: ModuleFx): Rival => {
  const scale = TIER_PRICE[STATION[of].tier];
  return { id, of, name, icon, runs, text, ...fx, price: price * scale, upkeep: fx.upkeep === undefined ? undefined : fx.upkeep * scale };
};

export const RIVALS: readonly Rival[] = [
  // ---- the classic line ----
  rv('waterjet', 'CNC', 'Waterjet cutter', '💦', 0, 700, 'Cuts with water at three times the speed of sound: no tool chatter, no dust, and a puddle that never dries.', { defects: 0.6, power: 1, upkeep: 8 }),
  rv('cnc_5axis', 'CNC', '5-axis gantry mill', '🛠️', 3, 1600, 'Mills the field, the pockets and the hinge bores in one clamping. Needs a programmer who speaks G-code fluently.', { defects: 0.7, lotSize: 1, power: 2, upkeep: 20 }),
  rv('kiln_solar', 'KILN', 'Solar kiln', '🌞', 4, 500, 'A greenhouse for lumber: free heat, and a forecast to check before every load.', { partsCost: 0.3, defects: 1.15 }),
  rv('rf_press', 'GLUE', 'Radio-frequency glue press', '📻', 5, 1100, 'Cures the glue line from the inside in two minutes. The radio in the break room no longer works.', { lotSize: 1, defects: 0.8, power: 3 }),
  rv('laser_engraver', 'CARVE', 'CO₂ laser engraver', '🔴', 1, 900, 'Burns the 24 points and the inlay pockets in. Precise, quick, and a little too perfect: buyers can tell.', { defects: 0.75, lotSize: 1, power: 2, marginMult: 0.98 }),
  rv('master_carver', 'CARVE', "Master carver's bench", '🧑‍🎨', 2, 600, 'One person, forty years, a set of gouges. Every board a little different, and sold for more.', { marginMult: 1.05, defects: 0.85, lotSize: -1, wageMult: 1.03 }),
  rv('robot_sander', 'SAND', 'Robotic sanding cell', '🤖', 1, 800, 'An arm follows every curve at the same pressure. It also follows the same path through a worn disc.', { staff: -1, defects: 0.9, wear: 1.2, upkeep: 5, power: 1 }),
  rv('pad_printer', 'PAINT', 'Pad printer', '🖨️', 0, 500, 'A silicone pad stamps the points in one go. Ink by the litre.', { lotSize: 1, defects: 0.8, partsCost: 1.4 }),
  rv('uv_line', 'FINISH', 'UV-cure finishing line', '☀️', 0, 900, 'Lacquer cured in seconds under UV lamps instead of overnight. Faster; a little yellow on the light woods.', { lotSize: 1, defects: 1.15, power: 2 }),
  rv('oil_wax', 'FINISH', 'Hand-rubbed oil and wax', '🕯️', 2, 300, 'Danish oil, beeswax and elbow grease. Cheap, warm, slow, and customers love the smell.', { partsCost: 0.6, marginMult: 1.03, defects: 1.15 }),
  rv('lathe_checkers', 'CHECKERS', 'Lathe-turned checkers', '🪀', 1, 700, 'Every checker turned from bar stock: no flash, no sink marks, more scrap on the floor.', { defects: 0.6, partsCost: 1.15 }),
  rv('casino_dice', 'DICE', 'Casino-grade dice line', '🎰', 3, 900, 'Sharp-edged, balanced to a hundredth of a gram, flush pips. Vegas would approve; accounting does not.', { defects: 0.5, marginMult: 1.02, partsCost: 1.4 }),
  rv('u_cell', 'ASSY', 'U-shaped assembly cell', '🧲', 0, 600, 'Benches in a U, so one person walks the whole build. Quicker, and every mistake is theirs.', { lotSize: 1, defects: 1.1 }),
  rv('ai_fixture', 'TEST', 'AI vision test fixture', '👁️', 1, 1200, 'A camera and a neural net replace the gauges. It sees everything, including problems that are not there.', { catch: 0.1, falseFails: 1.5, upkeep: 10 }),
  rv('auto_bagger', 'PACK', 'Automatic bagger', '🛍️', 2, 1000, 'Bags, seals and labels every set. Now and then it bags the instructions twice and the dice not at all.', { staff: -1, defects: 1.25 }),

  // ---- smart sets ----
  rv('chip_shooter', 'PNP', 'High-speed chip shooter', '🔫', 0, 1400, '80,000 parts an hour off a turret head. It fires the odd 0402 resistor across the room.', { lotSize: 1, defects: 1.15, power: 2 }),
  rv('vapor_oven', 'REFLOW', 'Vapour-phase oven', '☁️', 2, 1600, 'Boards bathed in boiling Galden: never too hot, never a cold joint. The fluid costs like perfume.', { defects: 0.6, partsCost: 1.2 }),
  rv('laser_solder', 'REFLOW', 'Selective laser soldering', '🔦', 5, 2000, 'A laser solders each joint on its own. Perfect joints, one at a time.', { defects: 0.6, upkeep: 10, power: 2 }),
  rv('jet_dispense', 'PASTE', 'Jet paste dispenser', '💧', 1, 1200, 'No stencil: paste shot dot by dot. Every dot right, every dot billed.', { defects: 0.7, partsCost: 1.15 }),
  rv('ai_aoi', 'AOI', 'Deep-learning AOI station', '🧠', 2, 1500, 'Trained on a million joints. Catches more and flags more, especially when the light changes.', { catch: 0.1, falseFails: 1.4 }),
  rv('bed_nails', 'ICT', 'Bed-of-nails fixture', '📌', 1, 1100, 'A custom fixture with a pin on every test pad: solid contact, and pins to replace every month.', { falseFails: 0.7, catch: 0.08, upkeep: 6 }),
  rv('gang_prog', 'FLASH', 'Gang programmer', '🧷', 0, 800, 'Flashes twelve boards at once. If one image is bad, twelve boards are.', { lotSize: 1, defects: 1.15 }),
  rv('ble_module', 'BLE', 'Pre-certified BLE module', '📦', 3, 900, 'A radio someone else already certified. Fewer RF surprises, more on the bill of materials.', { defects: 0.5, partsCost: 1.25 }),

  // ---- tracked sets ----
  rv('pouch_cells', 'BATT', 'Pouch-cell pack line', '🔋', 0, 1200, 'Flat pouch cells instead of cylinders: cheaper and slimmer, and they swell if anyone looks at them wrong.', { partsCost: 0.85, defects: 1.15 }),
  rv('solid_state', 'BATT', 'Solid-state cells', '🧱', 6, 3000, 'No liquid to leak or burn. Priced like a prototype, because it is one.', { defects: 0.5, partsCost: 1.5 }),
  rv('gnss_sip', 'GNSSMOD', 'GNSS system-in-package', '🛰️', 2, 1500, 'Receiver, LNA and filter in one tiny package. Fewer joints to get wrong, a dearer part.', { defects: 0.6, partsCost: 1.3 }),
  rv('esim_remote', 'SIM', 'Remote eSIM provisioning', '📲', 1, 1000, 'Profiles pushed over the air at the end of the line: no SIM trays. A carrier server outage stops the step.', { lotSize: 1, defects: 1.1, upkeep: 15 }),
  rv('ci_firmware', 'TRKFW', 'CI/CD firmware pipeline', '🔁', 3, 1400, 'Every firmware image built, tested and signed by the pipeline. Fewer bad images; the build farm bills by the hour.', { defects: 0.6, upkeep: 20 }),
  rv('reverb', 'OTA', 'Reverberation chamber', '🌀', 4, 2500, 'A stirred metal room tests the antenna in all directions at once. Faster than an anechoic chamber, less exact.', { lotSize: 1, catch: -0.05 }),

  // ---- mil-spec sets ----
  rv('swiss_lathe', 'MACH', 'Swiss-type lathe', '⌚', 0, 2000, 'Built for watch parts: the case comes out to the micron. The machinist wants a watchmaker\u2019s pay.', { defects: 0.7, upkeep: 25 }),
  rv('die_cast', 'MACH', 'Die-cast case', '🫗', 3, 2500, 'Pour the case instead of milling it. Cheap and quick; porosity now and then.', { partsCost: 0.7, lotSize: 1, defects: 1.2 }),
  rv('peo_coat', 'ANOD', 'Plasma electrolytic oxidation', '⚡', 2, 2200, 'Sparks grow a ceramic skin on the aluminium: harder than anodising, hungrier for power.', { defects: 0.6, power: 3 }),
  rv('vacuum_pot', 'POT', 'Vacuum potting', '🫙', 1, 1800, 'Pots under vacuum: no bubbles round the parts, and a slower cycle.', { defects: 0.5, upkeep: 15 }),
  rv('fip_gasket', 'GASKET', 'Form-in-place gasket robot', '🤖', 4, 1600, 'A robot draws the gasket on the case in one bead. Quicker, and the nozzle needs care.', { staff: -1, defects: 0.85, upkeep: 15 }),
  rv('mass_spec', 'HELIUM', 'Mass-spectrometer leak detector', '🧪', 3, 3000, 'Finds a leak of a helium atom a second. It also finds the helium balloon from the office party.', { catch: 0.1, upkeep: 40 }),

  // ---- autonomous sets ----
  rv('corexy', 'GANTRY', 'CoreXY belt gantry', '🧵', 0, 1500, 'Two belts, one carriage, like a 3D printer: quick and cheap, and the belts stretch.', { lotSize: 1, defects: 1.15, wear: 1.15 }),
  rv('linear_motor', 'GANTRY', 'Linear-motor stage', '🚄', 4, 4000, 'No belts, no screws: magnets push the carriage to the micron. And they draw power like a tram.', { defects: 0.5, power: 3, upkeep: 60 }),
  rv('halbach', 'MAGNET', 'Halbach-array magnets', '🧲', 2, 2400, 'Magnets arranged so all the field is on one side: stronger pull, more magnets per checker.', { defects: 0.6, partsCost: 1.3 }),
  rv('event_cam', 'CAM', 'Neuromorphic event camera', '👀', 3, 2200, 'Sees only what moves, a million times a second: reads the dice mid-roll. A dear sensor.', { defects: 0.6, partsCost: 1.2 }),
  rv('fpga_npu', 'NPU', 'FPGA instead of the NPU', '🧩', 5, 2600, 'Reprogrammable silicon: a bug in the AI is fixed with a bitstream, not a recall. Warmer, dearer.', { defects: 0.8, power: 2, partsCost: 1.1 }),
];

export const RIVAL: Record<RivalId, Rival> = Object.fromEntries(RIVALS.map((x) => [x.id, x]));
export const RIVALS_OF: Record<StationId, Rival[]> = {};
for (const x of RIVALS) (RIVALS_OF[x.of] ??= []).push(x);

// ---- upgrade paths --------------------------------------------------------------------

export interface TunePath {
  key: 'a' | 'b';
  name: string;
  icon: string;
  text: string;
  fx: ModuleFx;
}

export interface TuneLevel {
  level: number;
  a: TunePath;
  b: TunePath;
  /** Classic dollars, before the station's tier. */
  price: number;
}

const P = (key: 'a' | 'b', name: string, icon: string, text: string, fx: ModuleFx): TunePath => ({ key, name, icon, text, fx });

const PROCESS: readonly Omit<TuneLevel, 'price'>[] = [
  { level: 1, a: P('a', 'Speed', '⏩', 'Faster feeds and shorter cycles: one more set a week (faster stations add 2 at most).', { lotSize: 1, defects: 1.25 }), b: P('b', 'Precision', '🎯', 'Slower feeds, tighter tolerances, checked twice.', { defects: 0.7, upkeep: 5 }) },
  { level: 2, a: P('a', 'Automate', '🤖', 'A loader and a recipe instead of hands: one operator fewer needed (pays on a short-handed line).', { staff: -1, upkeep: 4, power: 1 }), b: P('b', 'Lean', '♻️', 'Less waste per set; the tooling runs longer between changes.', { partsCost: 0.7, wear: 1.2 }) },
  { level: 3, a: P('a', 'Overdrive', '🔥', 'Everything at the top of its range: one more set a week.', { lotSize: 1, wear: 1.35 }), b: P('b', 'Craft', '🪵', 'The best people on it, and the time to do it well.', { defects: 0.75, marginMult: 1.01, upkeep: 8 }) },
];
const TEST: readonly Omit<TuneLevel, 'price'>[] = [
  { level: 1, a: P('a', 'Sensitive', '🔬', 'Tighter limits: catches more, fails more good sets.', { catch: 0.08, falseFails: 1.4 }), b: P('b', 'Forgiving', '🤝', 'Looser limits: half the good sets failed, a few more faults through.', { falseFails: 0.5, catch: -0.03 }) },
  { level: 2, a: P('a', 'Fast lane', '⏩', 'Shorter test time: one more set a week (faster stations add 2 at most).', { lotSize: 1, catch: -0.06 }), b: P('b', 'Deep scan', '🧠', 'Longer test time, more measured.', { catch: 0.08, upkeep: 6 }) },
  { level: 3, a: P('a', 'Auto-retest', '🔁', 'A failed set is tested again before anyone looks.', { falseFails: 0.5, upkeep: 6 }), b: P('b', 'Broad sweep', '🧹', 'Every limit tested on every set.', { catch: 0.05, falseFails: 1.15 }) },
];
const AID: readonly Omit<TuneLevel, 'price'>[] = [
  { level: 1, a: P('a', 'Stronger', '💪', 'Its help reaches further: 30% more.', { aidMult: 1.3, upkeep: 6 }), b: P('b', 'Leaner', '🍃', 'Cheaper consumables; a little less help.', { partsMult: 0.99, aidMult: 0.85 }) },
  { level: 2, a: P('a', 'Ramp guard', '🛡️', 'Watches the drift too: defects climb slower.', { rampMult: 0.97, upkeep: 10 }), b: P('b', 'Quiet', '🤫', 'Runs only when it is needed: less power, less help.', { power: -1, aidMult: 0.9 }) },
  { level: 3, a: P('a', 'Full coverage', '🌐', 'Its help 40% stronger again; a bigger bill.', { aidMult: 1.4, upkeep: 20 }), b: P('b', 'Self-cleaning', '🧽', 'Maintains itself: the whole line drifts slower, its help a little weaker.', { rampMult: 0.98, aidMult: 0.95 }) },
];
const BASE_PRICE = { process: 150, test: 200, aid: 150 } as const;
/** Faster stations (rivals and upgrade paths) add this many sets a week at most: the line runs at its slowest step's pace. */
export const TAKT_CAP = 2;
const LEVEL_PRICE = [1, 2.5, 6] as const;

/** A station's upgrade levels, each with two paths. */
export function treeFor(st: Station): TuneLevel[] {
  const t = st.kind === 'test' ? TEST : st.kind === 'aid' ? AID : PROCESS;
  // Upkeep scales with the station's tier, like its price.
  const scale = (p: TunePath): TunePath => (p.fx.upkeep ? { ...p, fx: { ...p.fx, upkeep: p.fx.upkeep * TIER_PRICE[st.tier] } } : p);
  return t.map((l, i) => ({ ...l, a: scale(l.a), b: scale(l.b), price: Math.round((BASE_PRICE[st.kind] * LEVEL_PRICE[i] * TIER_PRICE[st.tier]) / 10) * 10 }));
}

/** The effects of the paths chosen for a station (`tune` = one letter per level bought, 'ab' = level 1 a, level 2 b). */
export function tuneFx(st: Station, tune: string | undefined): ModuleFx[] {
  if (!tune) return [];
  const tree = treeFor(st);
  return [...tune].slice(0, tree.length).map((c, i) => (c === 'a' ? tree[i].a.fx : tree[i].b.fx));
}

/** Every valid tune purchase id of a station: `${station}:${level}${path}`. */
export const tuneIds = (st: Station): string[] => treeFor(st).flatMap((l) => [`${st.id}:${l.level}a`, `${st.id}:${l.level}b`]);
/** Every tune a plant can have on a station, as reported to the MES: '', 'a', 'b', 'aa', 'ab', ... */
export const TUNES: readonly string[] = ['', 'a', 'b', 'aa', 'ab', 'ba', 'bb', 'aaa', 'aab', 'aba', 'abb', 'baa', 'bab', 'bba', 'bbb'];

/** Parses a tune purchase id. */
export function parseTune(id: string): { station: StationId; level: number; path: 'a' | 'b' } | null {
  const m = /^([A-Z0-9_]+):([1-3])([ab])$/.exec(id);
  if (!m || !STATION[m[1]]) return null;
  return { station: m[1], level: Number(m[2]), path: m[3] as 'a' | 'b' };
}
