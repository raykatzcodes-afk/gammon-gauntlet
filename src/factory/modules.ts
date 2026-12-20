// Parts: the modifiers that go on the line. A station part is fitted to one station
// and changes that station (its defects, its catch, its false fails, how fast it wears,
// what its parts cost); a plant part goes in the plant row at the end of the belt and
// acts on the whole line (the software stack, power, clean air, schedulers). Nothing
// here only gets better: every part helps one thing and costs another, so the player
// chooses which trades to make, where, and can move them any week.
//
// Sockets: a station has one, a test station two, a machine one per Mk tier; the plant
// row has PLANT_SOCKETS. How many parts the line can carry in all is its fitting
// capacity (`slots`): START_SLOTS to begin with, up to MAX_SLOTS, bought one at a time.
//
// Every copy of a part comes with a trait (TRAITS: refurbished, overclocked, calibrated...)
// that shifts its price and its numbers, and parts that belong together give a combo
// (COMBOS): a metrology part on the test right after a patterned step closes the loop,
// an ERP on an MES on a SECS/GEM host is the full stack, and so on.
//
// The catalogue borrows from a semiconductor fab, where the real versions live: the ERP
// decides WHAT to make and why (orders, inventory, cost), the MES tracks HOW it is being
// made right now (lots, routes, yield, holds), and the equipment talks to the MES in
// SECS/GEM. In the game that stack is a rule: an MES works only with a SECS/GEM host in
// the plant row, an ERP only with an MES, BI dashboards only with one of them to read.
//
// Prices and upkeep are in classic-line dollars, scaled by the tier they unlock at
// (TIER_PRICE), like stations. No UI here: src/ui/FloorPlan.tsx draws them.

import { TIER_PRICE, type Area, type DefectClass, type EventId, type Kaizen, type StationId } from './content.ts';

export type ModuleId = string;

export type ModuleCategory = 'tool' | 'litho' | 'etch' | 'metro' | 'test' | 'amhs' | 'quality' | 'software' | 'fab' | 'scifi';

export const CATEGORIES: readonly { id: ModuleCategory; name: string; icon: string; blurb: string }[] = [
  { id: 'tool', name: 'Tooling & fixtures', icon: '🔧', blurb: 'Bits, jigs, clamps and guns for the board shop, assembly and packing.' },
  { id: 'litho', name: 'Patterning', icon: '🔆', blurb: 'Litho, lasers and printers: how the points, inlays, paste and parts are put down.' },
  { id: 'etch', name: 'Etch & finish', icon: '⚗️', blurb: 'Etch, deposition, coating, plating and polish: what goes on the surface and what comes off.' },
  { id: 'metro', name: 'Metrology', icon: '📏', blurb: 'Fitted to a test station: it measures more, so the test catches classes it missed.' },
  { id: 'test', name: 'Test & probe', icon: '🧪', blurb: 'Fitted to a test station: it catches more, or fails fewer good sets, rarely both.' },
  { id: 'amhs', name: 'Automation', icon: '🚚', blurb: 'Robots on a station take a person off it; conveyors and hoists in the plant row move the work.' },
  { id: 'quality', name: 'Quality systems', icon: '🛡️', blurb: 'Poka-yoke, andon, SPC, audits and certificates: defects climb slower, paperwork climbs faster.' },
  { id: 'software', name: 'ERP · MES · SECS/GEM', icon: '💾', blurb: 'Plant row. ERP says what and why, MES says how, SECS/GEM talks to the tools.' },
  { id: 'fab', name: 'Facilities', icon: '🏭', blurb: 'Plant row. Power, clean air, water and gas: the building the line stands in.' },
  { id: 'scifi', name: 'Experimental', icon: '🛸', blurb: 'From the lab down the hall. Huge gains, stranger costs.' },
];
export const CATEGORY: Record<ModuleCategory, (typeof CATEGORIES)[number]> = Object.fromEntries(CATEGORIES.map((c) => [c.id, c])) as Record<ModuleCategory, (typeof CATEGORIES)[number]>;

/** The layers of the software stack: one of each at most, and each needs the one under it. */
export type ModuleGroup = 'erp' | 'mes' | 'host' | 'bi';
export const GROUP_LABEL: Record<ModuleGroup, string> = { erp: 'an ERP', mes: 'an MES', host: 'a SECS/GEM host', bi: 'a BI tool' };

/** Where a station part can go: a kind of station, in these areas or these stations (none listed = any of that kind). */
export interface Fits {
  kind: 'process' | 'test';
  areas?: Area[];
  stations?: StationId[];
}

/** What a part does. The first block acts on the station it is fitted to; the rest on the whole line. */
export interface ModuleFx extends Pick<Kaizen, 'cut' | 'detect' | 'classDetect' | 'rework' | 'marginMult' | 'returnMult' | 'lotSize' | 'shutdown'> {
  /** Factor on this station's defect rate (a process step). */
  defects?: number;
  /** Factor on how many good sets this test fails. */
  falseFails?: number;
  /** Added to this test's catch chance, for every class it tests. */
  catch?: number;
  /** Added to this test's catch chance for these classes: it can teach a test a class it did not test before. */
  catchClasses?: { classes: DefectClass[]; add: number };
  /** Factor on how fast this station's defects climb week on week (its wear). */
  wear?: number;
  /** Factor on the parts used at this station, per set. */
  partsCost?: number;
  // ---- the whole line ----
  /** Factor on the sets made a week. */
  lotMult?: number;
  /** Factor on the parts used for each set, at every station. */
  partsMult?: number;
  /** Factor on everyone's wages. */
  wageMult?: number;
  /** Operators the line needs, more or fewer. */
  staff?: number;
  /** Factor on how fast every defect rate climbs week on week. */
  rampMult?: number;
  /** Power it draws (positive) or supplies (negative), in ⚡. */
  power?: number;
  /** What it costs a week to run (classic dollars; scaled by its tier). */
  upkeep?: number;
  /** Events that cannot start while it works. */
  shield?: EventId[];
  /** Factor on the beerbots' weekly chance of a tipsy week or a hangover day. */
  beerRisk?: number;
  /** An aid station's help, as a power: 1.3 = its cut on the stations it helps is 30% deeper (upgrade paths only). */
  aidMult?: number;
}

export interface LineModule extends ModuleFx {
  id: ModuleId;
  name: string;
  icon: string;
  cat: ModuleCategory;
  /** What it is, with the joke. */
  text: string;
  /** On one station, or in the plant row. */
  scope: 'station' | 'plant';
  /** Station parts: where they fit. */
  fits?: Fits;
  /** When it becomes available: the plant's best product tier and finished runs. */
  unlock: { tier: number; runs: number };
  /** What a copy costs (scaled by its tier; its trait moves it). */
  price: number;
  /** Its layer of the software stack: one of each at most in the plant row. */
  group?: ModuleGroup;
  /** It only works with a part of this layer in the plant row too; without one only its costs apply. */
  needs?: ModuleGroup;
}

/** Fitting capacity: the line starts able to carry this many parts and can be given up to MAX_SLOTS. */
export const START_SLOTS = 3;
export const MAX_SLOTS = 25;
/** The next one costs this (classic dollars), and each after it SLOT_GROWTH times more. */
export const SLOT_BASE = 400;
export const SLOT_GROWTH = 1.4;
export const slotCost = (have: number) => Math.round((SLOT_BASE * SLOT_GROWTH ** Math.max(0, have - START_SLOTS)) / 10) * 10;
/** Sockets in the plant row. */
export const PLANT_SOCKETS = 8;
/** Where plant parts sit (in an owned part's `at`). */
export const PLANT_ROW = 'PLANT';

/** Power the plant has before any part supplies more, in ⚡. */
export const BASE_POWER = 6;
/** For every ⚡ drawn past the supply: sets a week and defects (a brownout). */
export const BROWNOUT = { lot: 0.94, defects: 1.08 } as const;

/** When parts unlock: a ladder of (best product tier, runs finished). */
const L = [
  { tier: 0, runs: 0 }, { tier: 0, runs: 1 }, { tier: 0, runs: 3 }, { tier: 1, runs: 0 }, { tier: 1, runs: 5 },
  { tier: 2, runs: 0 }, { tier: 2, runs: 7 }, { tier: 3, runs: 0 }, { tier: 4, runs: 0 }, { tier: 4, runs: 10 },
] as const;

const AREAS: readonly string[] = ['FAB', 'WOOD', 'PCBA', 'SMART', 'TRACK', 'CASE', 'MECHA', 'ASSY', 'SEAL', 'ENV', 'FINAL', 'PACK'];
const split = (on: string[]) => ({ areas: on.filter((x) => AREAS.includes(x)) as Area[], stations: on.filter((x) => !AREAS.includes(x)) as StationId[] });
/** Fits process steps (in these areas or stations; none = any). */
const P = (...on: string[]): Fits => ({ kind: 'process', ...split(on) });
/** Fits test stations (in these areas or stations; none = any). */
const T = (...on: string[]): Fits => ({ kind: 'test', ...split(on) });
/** A plant-wide cut on defects: of areas or stations by name, 'ALL' process steps, or 'TESTS' (good sets failed). */
const cut = (mult: number, ...on: string[]): NonNullable<Kaizen['cut']>[number] => ({
  mult,
  ...split(on.filter((x) => x !== 'ALL' && x !== 'TESTS')),
  all: on.includes('ALL'),
  tests: on.includes('TESTS'),
});
const cls = (add: number, ...classes: DefectClass[]) => ({ classes, add });

type Extra = ModuleFx & Partial<Pick<LineModule, 'group' | 'needs'>>;
const make = (scope: 'station' | 'plant', id: string, name: string, icon: string, cat: ModuleCategory, level: number, price: number, text: string, fits: Fits | undefined, fx: Extra): LineModule => {
  const scale = TIER_PRICE[L[level].tier];
  return { id, name, icon, cat, text, scope, fits, unlock: { ...L[level] }, ...fx, price: price * scale, upkeep: fx.upkeep === undefined ? undefined : fx.upkeep * scale };
};
/** A station part. */
const s = (id: string, name: string, icon: string, cat: ModuleCategory, level: number, price: number, fits: Fits, text: string, fx: Extra) => make('station', id, name, icon, cat, level, price, text, fits, fx);
/** A plant part. */
const pl = (id: string, name: string, icon: string, cat: ModuleCategory, level: number, price: number, text: string, fx: Extra) => make('plant', id, name, icon, cat, level, price, text, undefined, fx);

export const MODULES: readonly LineModule[] = [
  // ---- tooling & fixtures: the board shop, assembly and packing ----
  s('carbide_bits', 'Carbide router bits', '🔩', 'tool', 0, 120, P('CNC', 'CARVE'), 'Stay sharp ten times longer than steel. Cost about ten times more, too.', { defects: 0.7, partsCost: 1.25 }),
  s('diamond_bits', 'Diamond-coated bits', '💎', 'tool', 2, 600, P('CNC', 'CARVE', 'MACH'), 'Cut walnut like butter and aluminium like walnut. Need a chiller and a careful owner.', { defects: 0.5, wear: 0.8, upkeep: 10 }),
  s('vacuum_table', 'Vacuum hold-down table', '🫙', 'tool', 0, 300, P('CNC', 'CARVE'), 'Sucks the blank flat to the bed: no clamps in the way, a pump that never stops.', { defects: 0.75, power: 1 }),
  s('spiral_cutter', 'Spiral planer head', '🌀', 'tool', 1, 250, P('SOURCE', 'BILLET', 'SLAB'), 'A helix of little carbide knives: no tear-out, and every knife to turn by hand.', { defects: 0.7, partsCost: 1.15 }),
  s('kiln_probe', 'Kiln moisture probes', '🌡️', 'tool', 0, 150, P('KILN'), 'Pins in the stack say when it is dry, not the calendar. The calendar was quicker.', { defects: 0.6, lotMult: 0.97 }),
  s('dehumid_kiln', 'Dehumidifying kiln coils', '🧊', 'tool', 1, 400, P('KILN'), 'Pulls the water out cold: no case-hardening, a power bill like a freezer aisle.', { defects: 0.7, wear: 0.85, power: 2 }),
  s('glue_spreader', 'Roller glue spreader', '🧈', 'tool', 0, 180, P('GLUE', 'LAYUP'), 'An even film every time. A generous one: the glue bill doubles.', { defects: 0.7, partsCost: 1.3 }),
  s('pipe_clamps', 'A wall of pipe clamps', '🗜️', 'tool', 0, 90, P('GLUE', 'LAYUP'), 'Thirty clamps and patience. The patience is the bottleneck.', { defects: 0.8, lotMult: 0.98 }),
  s('inlay_jig', 'Inlay router jig', '📐', 'tool', 0, 220, P('CARVE'), 'Every point pocket in the same place. Every board waits its turn in the jig.', { defects: 0.6, lotMult: 0.97 }),
  s('hvlp_gun', 'HVLP spray gun', '🔫', 'tool', 0, 160, P('PAINT', 'FINISH'), 'High volume, low pressure: less overspray, a tip that clogs if you look away.', { defects: 0.8, partsCost: 0.9, wear: 1.2 }),
  s('airless_sprayer', 'Airless sprayer', '💨', 'tool', 1, 350, P('FINISH', 'CONF'), 'A coat in one pass. Runs in the corners in two.', { lotMult: 1.04, defects: 1.15 }),
  s('random_orbit', 'Random-orbit sanders', '🌪️', 'tool', 0, 130, P('SAND'), 'No swirl marks. A disc an hour.', { defects: 0.7, partsCost: 1.2 }),
  s('wide_belt', 'Wide-belt sander', '🎞️', 'tool', 2, 900, P('SAND'), 'The whole board in one pass, flat as glass. Sands through the inlay if the platen drifts.', { lotMult: 1.04, defects: 0.85, power: 2, wear: 1.2 }),
  s('steel_moulds', 'Hardened checker moulds', '🥏', 'tool', 1, 500, P('CHECKERS', 'MOULD'), 'Tool steel instead of aluminium: crisp edges for a hundred thousand shots, and a regrind every quarter.', { defects: 0.65, upkeep: 6 }),
  s('dice_tumbler', 'Dice tumbler', '🎲', 'tool', 0, 140, P('DICE'), 'Rounds every edge alike, so no die favours a six. It takes the afternoon.', { defects: 0.7, lotMult: 0.98 }),
  s('pip_fixture', 'Pip drilling fixture', '⚀', 'tool', 1, 320, P('DICE'), 'Twenty-one pips, every depth the same. The fixture pins wear out fast.', { defects: 0.6, wear: 1.25 }),
  s('torque_drivers', 'Torque-limiting drivers', '🪛', 'tool', 0, 110, P('FASTEN', 'TORQUE', 'ASSY'), 'Clicks at the right torque. Clicking takes longer than stripping.', { defects: 0.7, lotMult: 0.98 }),
  s('felt_press', 'Die-cut felt press', '🟩', 'tool', 0, 200, P('FELT'), 'Every lining cut to the same outline. The die eats a strip of felt with every cut.', { defects: 0.6, partsCost: 1.15 }),
  s('nest_fixture', 'Nest fixture with pins', '🪺', 'tool', 0, 160, P('ASSY', 'GANTRY'), 'The board can only go in one way round. Loading it the one way takes a moment.', { defects: 0.65, lotMult: 0.97 }),
  s('shadow_board', 'Shadow board', '🧰', 'tool', 0, 60, P('ASSY', 'FASTEN', 'PACK', 'KIT'), 'Every tool has its outline on the wall. Someone has to chase the missing ones.', { defects: 0.85, upkeep: 2 }),
  s('box_erector', 'Box erector', '📦', 'tool', 1, 450, P('PACK'), 'Folds a carton every four seconds. Folds a sleeve into it now and then.', { lotMult: 1.04, defects: 1.2, power: 1 }),
  s('shrink_tunnel', 'Shrink-wrap tunnel', '🎁', 'tool', 0, 250, P('PACK'), 'Sealed tight against the damp. Film and heat on every box.', { defects: 0.75, power: 1, partsCost: 1.1 }),

  // ---- patterning ----
  s('stencil_mask', 'Stencil masks', '🎭', 'litho', 0, 250, P('PAINT'), 'Painting the points through a stencil instead of freehand. Clean edges, slow hands.', { defects: 0.6, lotMult: 0.97 }),
  s('laser_marker', 'Fibre laser marker', '🔦', 'litho', 0, 450, P('PAINT', 'CARVE'), 'Burns the points in. Never smudges; fills the room with the smell of toast.', { defects: 0.65, power: 2, upkeep: 8 }),
  s('inkjet_points', 'UV inkjet point printer', '🖨️', 'litho', 1, 900, P('PAINT'), 'Prints all 24 points in one pass. The ink costs more than the walnut.', { lotMult: 1.04, defects: 0.8, partsCost: 1.3 }),
  s('contact_aligner', 'Contact aligner', '🖐️', 'litho', 1, 700, P('CARVE', 'PAINT'), 'Presses the mask right onto the board, as fabs did in 1975. Accurate; the masks wear out.', { defects: 0.6, partsCost: 1.2 }),
  s('stepper_i_line', 'i-line stepper (365 nm)', '🔵', 'litho', 1, 1200, P('PAINT', 'CARVE', 'PASTE'), 'Steps the pattern across the board one field at a time. More precise, fewer boards an hour.', { defects: 0.5, lotMult: 0.95, power: 2 }),
  s('opc_software', 'Optical proximity correction', '🧮', 'litho', 2, 1600, P('PAINT', 'CARVE', 'PASTE'), 'Pre-distorts the artwork so it prints straight. Needs a compute farm that bills by the hour.', { defects: 0.75, upkeep: 25 }),
  s('pellicle', 'Mask pellicles', '🫧', 'litho', 0, 300, P('PAINT', 'FINISH', 'PASTE'), 'A thin film over the mask keeps dust out of focus. Every mask costs a little more.', { defects: 0.8, partsCost: 1.1 }),
  s('jet_printer', 'Solder-paste jet printer', '💧', 'litho', 3, 1400, P('PASTE'), 'Shoots paste dot by dot, no stencil. Every dot right; every dot billed.', { defects: 0.6, partsCost: 1.15, power: 1 }),
  s('krf_scanner', 'KrF scanner (248 nm)', '🟣', 'litho', 3, 2600, P('PASTE', 'PNP', 'CARVE'), 'Deep-UV scanning: patterning defects way down, and a lens that wants a service contract.', { defects: 0.45, upkeep: 40, power: 3 }),
  s('argon_immersion', 'ArF immersion litho', '🌊', 'litho', 3, 3000, P('PNP', 'PASTE'), 'A drop of ultrapure water under the lens: finer lines, and watermarks if anyone sneezes.', { defects: 0.45, power: 3, upkeep: 60, wear: 1.2 }),
  s('double_patterning', 'Double patterning (LELE)', '✌️', 'litho', 4, 3500, P('PASTE', 'PNP', 'REFLOW'), 'Litho, etch, litho, etch: half the pitch, twice the passes.', { defects: 0.4, lotMult: 0.93, upkeep: 30 }),
  s('nanoimprint', 'Nanoimprint stamp', '🧇', 'litho', 5, 3800, P('PASTE', 'LEDBAR', 'PAINT'), 'Stamps the pattern like a waffle iron. Cheap and fast; the stamp collects particles.', { lotMult: 1.05, partsCost: 0.85, defects: 1.25 }),
  s('maskless_ebeam', 'Maskless e-beam writer', '⚡', 'litho', 6, 5000, P('PASTE', 'BLE', 'GNSSMOD'), 'Draws every board directly with electrons. No masks to buy, all the time in the world.', { defects: 0.65, partsCost: 0.75, lotMult: 0.92, power: 2 }),
  s('euv_scanner', 'EUV scanner (13.5 nm)', '☀️', 'litho', 7, 9000, P('PNP', 'PASTE', 'LEDBAR', 'MACH'), 'Tin droplets zapped into plasma 50,000 times a second, in a machine the size of a bus. Defects melt away; so does the power budget.', { defects: 0.3, power: 6, upkeep: 300 }),
  s('high_na_euv', 'High-NA EUV', '🌞', 'litho', 8, 12000, P('GANTRY', 'HALL', 'MAGNET', 'PNP'), 'The next one up: anamorphic optics, half the field, and a delivery that takes seven 747s.', { defects: 0.25, power: 8, upkeep: 600, lotMult: 0.96 }),

  // ---- etch, deposition & finish ----
  s('wet_bench', 'Wet bench', '🛁', 'etch', 0, 220, P('SAND', 'GLUE', 'ANOD'), 'Tanks of acid and rinse. Cheap and thorough; the acid eats the tanks too.', { defects: 0.7, wear: 1.3 }),
  s('cmp_polisher', 'CMP polisher', '🪩', 'etch', 0, 380, P('SAND', 'FINISH', 'MACH'), 'Chemical-mechanical polishing: flat to a few nanometres, and it eats pads.', { defects: 0.6, partsCost: 1.15, upkeep: 6 }),
  s('uv_cure', 'UV cure tunnel', '🟪', 'etch', 0, 300, P('FINISH', 'PAINT', 'CONF'), 'Cures the lacquer in seconds instead of overnight. Yellows the light woods a little.', { lotMult: 1.05, defects: 1.12, power: 1 }),
  s('french_polish', 'French polish by hand', '🖌️', 'etch', 1, 200, P('FINISH'), 'Shellac, a rubber and forty coats. Sets sell for more; there are fewer of them.', { marginMult: 1.04, lotMult: 0.95 }),
  s('plasma_etch', 'Plasma etcher', '🌩️', 'etch', 1, 800, P('CNC', 'CARVE', 'MACH'), 'Etches away exactly what the mask leaves bare. Exactly, mostly.', { defects: 0.65, power: 2, upkeep: 10 }),
  s('pvd_sputter', 'PVD sputter coater', '🌀', 'etch', 1, 1100, P('FASTEN', 'ANOD'), 'Sprays atoms of metal onto the hardware: no more tarnish, a lot more electricity.', { defects: 0.6, marginMult: 1.02, power: 2 }),
  s('electroplating', 'Electroplating line', '🪙', 'etch', 2, 1500, P('FASTEN', 'LATCH'), 'Copper, nickel and a little gold on the hardware. Customers love it; the waste-water inspector does not.', { marginMult: 1.05, defects: 1.15, upkeep: 20 }),
  s('rta_anneal', 'Rapid thermal anneal', '♨️', 'etch', 3, 1800, P('REFLOW', 'THT'), 'Heats to 1,000 °C and back in seconds. Stress gone; the oven ages fast.', { defects: 0.6, power: 2, wear: 1.15 }),
  s('selective_wave', 'Selective solder fountain', '⛲', 'etch', 3, 1300, P('THT'), 'A little wave of solder for each through-hole pin, one at a time.', { defects: 0.6, lotMult: 0.97 }),
  s('cvd_furnace', 'CVD furnace', '🔥', 'etch', 3, 2200, P('CONF', 'FINISH', 'LEDBAR'), 'Grows a coating from gas, molecule by molecule. Slow, even, and hot.', { defects: 0.55, lotMult: 0.96, power: 3 }),
  s('vapor_phase', 'Vapour-phase reflow', '☁️', 'etch', 4, 2200, P('REFLOW'), 'Boards bathed in boiling Galden: never too hot, never a cold joint. The fluid is priced like perfume.', { defects: 0.5, partsCost: 1.2, power: 2 }),
  s('powder_coat', 'Powder coat booth', '🎨', 'etch', 5, 2400, P('ANOD', 'BATT'), 'Electrostatic powder on the trackers: tough as nails, thick as paint.', { defects: 0.6, lotMult: 0.97 }),
  s('ion_implant', 'Ion implanter', '🎯', 'etch', 7, 4200, P('MACH', 'ANOD'), 'Fires ions into the case at a million volts. Hard as sapphire; the beamline needs constant care.', { defects: 0.55, power: 4, wear: 1.2 }),
  s('conformal_robot', 'Robot conformal sprayer', '🤖', 'etch', 7, 2500, P('CONF', 'POT'), 'Sprays only where the program says. Nobody standing there; somebody writing the program.', { defects: 0.5, staff: -1, upkeep: 30 }),
  s('ald_reactor', 'ALD reactor', '🧬', 'etch', 7, 6000, P('GASKET', 'CONF', 'POT', 'VENT'), 'One atomic layer at a time: pinhole-free seals and the patience of a glacier.', { defects: 0.35, lotMult: 0.93, upkeep: 120 }),
  s('atomic_polish', 'Atomic layer etch', '🔬', 'etch', 8, 9000, P('GANTRY', 'MACH', 'FINISH'), 'Removes one layer of atoms per cycle. Unbelievable finish; unbelievable cycle time.', { defects: 0.35, lotMult: 0.92, upkeep: 400 }),

  // ---- metrology: on a test, it measures more ----
  s('calipers', 'Digital calipers on every bench', '📏', 'metro', 0, 150, T('CMM', 'TEST', 'VISION', 'WEIGH', 'HINGE'), 'Measure twice, cut once. Some good boards measure out of tolerance on the second try.', { catchClasses: cls(0.12, 'DIM'), falseFails: 1.15 }),
  s('colorimeter', 'Spectro colorimeter', '🎨', 'metro', 0, 260, T('VISION', 'TEST'), 'Reads the colour of every point to a number. Reading takes a moment per point.', { catchClasses: cls(0.12, 'FINISH'), lotMult: 0.98 }),
  s('cmm_arm', 'Portable CMM arm', '🦾', 'metro', 0, 420, T('CMM', 'TEST', 'HINGE'), 'Touch-probes the board flat and square. The operator carries it from board to board.', { catchClasses: cls(0.12, 'DIM', 'MECH'), lotMult: 0.98 }),
  s('ellipsometer', 'Spectroscopic ellipsometer', '🌈', 'metro', 1, 900, T('VISION', 'SALT', 'TEST'), 'Reads coating thickness from how light bounces. The light bill bounces too.', { catchClasses: cls(0.15, 'FINISH', 'COAT'), power: 1, upkeep: 8 }),
  s('vision_counter', 'Vision piece counter', '🧿', 'metro', 1, 600, T('WEIGH', 'TEST', 'LABELV'), 'Counts the 30 checkers and 5 dice in every box, every time. Counts a shadow now and then.', { catchClasses: cls(0.2, 'COUNT'), falseFails: 1.15 }),
  s('moisture_net', 'Wireless moisture sensors', '📡', 'metro', 1, 500, T('MOIST', 'TEST'), 'Tags in the lumber stack report how wet each board is. Batteries not included (every month).', { catchClasses: cls(0.15, 'WOOD'), upkeep: 6 }),
  s('laser_scanner3d', '3D laser line scanner', '📸', 'metro', 1, 1100, T('VISION', 'CMM', 'TEST'), 'A million points a second off the board\'s surface. A server to keep them on.', { catchClasses: cls(0.14, 'DIM', 'FINISH'), power: 1, upkeep: 10 }),
  s('cd_sem', 'CD-SEM', '🔭', 'metro', 3, 2400, T('SPI', 'AOI', 'CMM', 'XRAY'), 'Critical-dimension scanning electron microscope: sees the joints at 100,000x. Takes boards out of the line to look.', { catchClasses: cls(0.15, 'DIM', 'SOLDER'), lotMult: 0.97, upkeep: 30 }),
  s('overlay_metrology', 'Overlay metrology', '🎯', 'metro', 3, 1400, T('AOI', 'CMM', 'SPI'), 'Checks every layer lines up with the one under it. Strict about it.', { catchClasses: cls(0.12, 'DIM', 'COMP'), falseFails: 1.2 }),
  s('aoi_ai', 'Deep-learning AOI', '👁️', 'metro', 3, 2000, T('AOI', 'VISION', 'SPI'), 'A neural net looks at every joint. Brilliant, until the lighting changes.', { catchClasses: cls(0.18, 'SOLDER', 'COMP', 'FINISH'), falseFails: 1.35, power: 1 }),
  s('thermal_cam', 'Thermal camera', '🌡️', 'metro', 3, 1200, T('BURNIN', 'FCT', 'CURRENT', 'THERM'), 'A hot spot on a powered board is a fault before it fails. So is a warm thumbprint.', { catchClasses: cls(0.12, 'ELEC', 'BATT'), falseFails: 1.15 }),
  s('xray_ct', 'X-ray CT', '☢️', 'metro', 4, 3200, T('XRAY', 'BATTEST', 'ICT', 'GASKTEST'), 'Sees inside the potting without opening it. Lead shielding and a licence included.', { catchClasses: cls(0.2, 'SOLDER', 'BATT', 'SEAL'), upkeep: 50, power: 2 }),
  s('acoustic_mic', 'Acoustic emission microscope', '🔊', 'metro', 7, 4000, T('ACOUST', 'SHOCKT', 'VIBE', 'PRESS'), 'Listens to the case for cracks you cannot see. Also hears the forklifts.', { catchClasses: cls(0.2, 'SHOCK', 'SEAL'), falseFails: 1.25 }),
  s('quantum_magnet', 'SQUID magnetometer', '🧲', 'metro', 8, 8000, T('MAGTEST', 'HALLTEST', 'SELFPLAY'), 'Superconducting loops that feel every checker\'s field. Cooled with liquid helium, which costs more than gold some weeks.', { catchClasses: cls(0.25, 'MAGNET', 'SENSOR'), upkeep: 250, power: 2 }),

  // ---- test & probe: on a test, it catches more or fails fewer good sets ----
  s('golden_sample', 'Golden-sample library', '🥇', 'test', 0, 200, T(), 'A perfect set kept in a cabinet to calibrate against. Somebody has to keep it perfect.', { falseFails: 0.65, upkeep: 3 }),
  s('guard_band', 'Tight guard-banding', '📏', 'test', 0, 150, T(), 'Test limits pulled in: anything near the edge fails. Fewer escapes, more good sets binned.', { catch: 0.08, falseFails: 1.6 }),
  s('loose_limits', 'Relaxed test limits', '🫠', 'test', 0, 100, T(), 'The limits moved out "temporarily" in 2019. Good sets pass, so do some bad ones.', { falseFails: 0.4, catch: -0.08 }),
  s('pogo_fixture', 'Gold pogo-pin fixture', '📌', 'test', 0, 180, T('ICT', 'FCT', 'CURRENT', 'TEST', 'HINGE'), 'Gold-plated spring pins make contact every time. Every pin needs replacing every 50,000.', { falseFails: 0.7, upkeep: 4 }),
  s('drop_tower', 'Instrumented drop tower', '🪂', 'test', 1, 700, T('DROP', 'SHOCKT'), 'Drops the box from exactly the height a courier does, and records the g. Slowly.', { catchClasses: cls(0.15, 'SHOCK', 'PACK'), lotMult: 0.98 }),
  s('probe_card', 'Wafer prober + probe card', '📍', 'test', 3, 900, T('ICT', 'FPROBE', 'BSCAN'), 'Needles touch every pad before the board is cut. Probe cards wear and cost.', { catch: 0.08, upkeep: 12 }),
  s('ate_tester', 'Automatic test equipment', '🖲️', 'test', 3, 1500, T('ICT', 'FCT', 'FINALQA'), 'A tester the size of a fridge runs 2,000 vectors a second. The fridge draws power like one too.', { catch: 0.1, power: 3, upkeep: 20 }),
  s('flying_probe', 'Flying probe tester', '🪰', 'test', 3, 1100, T('ICT', 'FPROBE'), 'Four needles fly over the board: no fixture to make, not very quick.', { catchClasses: cls(0.12, 'SOLDER', 'ELEC'), lotMult: 0.96 }),
  s('boundary_scan', 'JTAG boundary scan', '🧷', 'test', 3, 700, T('BSCAN', 'ICT', 'FCT'), 'Tests the pins through the chips themselves. Fails the odd good board on a bad pogo pin.', { catchClasses: cls(0.12, 'SOLDER', 'FW'), falseFails: 1.2 }),
  s('rf_chamber', 'Shielded RF chamber', '📶', 'test', 3, 2600, T('RFTEST', 'BTTEST', 'LTETEST', 'OTA', 'RANGE'), 'A quiet room for radios. Every set queues for the one door.', { catch: 0.12, lotMult: 0.96 }),
  s('spectrum_analyzer', 'Real-time spectrum analyser', '〰️', 'test', 3, 1800, T('RFTEST', 'BTTEST', 'LTETEST', 'RANGE'), 'Sees every spur and splatter as it happens. Calibrated once a year, at a price.', { catchClasses: cls(0.12, 'RF', 'BT'), upkeep: 15 }),
  s('burn_in_oven', 'Burn-in ovens', '🍞', 'test', 4, 1300, T('BURNIN', 'THERM'), 'Bakes the weak parts to death before a customer does. Slow, and the bakery bill.', { catchClasses: cls(0.15, 'COMP', 'BATT', 'ELEC'), lotMult: 0.95, power: 2 }),
  s('parallel_test', 'Multi-site parallel test', '🔀', 'test', 4, 2800, T(), 'Tests eight sets at once on one head. Faster; a bad site fails all eight.', { lotMult: 1.05, falseFails: 1.25 }),
  s('gnss_sim', 'Multi-constellation GNSS simulator', '🛰️', 'test', 5, 4000, T('GNSSTEST', 'OTA', 'RANGE'), 'GPS, Galileo, GLONASS and BeiDou from a box on the bench. Licences per constellation.', { catchClasses: cls(0.18, 'GNSS'), upkeep: 40 }),
  s('adaptive_test', 'Adaptive test flow', '🧠', 'test', 6, 3600, T(), 'Skips tests a lot keeps passing and adds them back when it drifts. Needs the MES history.', { lotMult: 1.04, catch: 0.04, needs: 'mes', upkeep: 20 }),
  s('leak_decay', 'Pressure-decay leak tester', '🎈', 'test', 7, 2200, T('PRESS', 'GASKTEST', 'IPTEST'), 'Pressurises the case and watches the gauge fall. A warm room looks like a leak.', { catch: 0.1, falseFails: 1.15 }),
  s('hass_chamber', 'HASS screening', '🌪️', 'test', 7, 3000, T('VIBE', 'SHOCKT', 'HALT', 'ALT'), 'Highly accelerated stress screening: shake and bake every unit. Some good ones crack.', { catchClasses: cls(0.2, 'SHOCK', 'SEAL', 'BATT'), falseFails: 1.3, power: 2 }),
  s('ai_self_play', 'AI self-play arena', '🤖', 'test', 8, 7000, T('SELFPLAY', 'AITEST'), 'The autonomous boards play each other a thousand games before shipping. Server bill attached.', { catchClasses: cls(0.25, 'AI', 'MOTION'), upkeep: 300, power: 3 }),

  // ---- automation: robots on stations, transport in the plant row ----
  s('pick_to_light', 'Pick-to-light rack', '💡', 'amhs', 0, 260, P('FASTEN', 'KIT', 'ASSY', 'FOAM'), 'The bin to pick from lights up. Kitting errors vanish; the lights flicker on a brownout.', { defects: 0.5, power: 1 }),
  s('tray_feeder', 'Vibratory tray feeder', '📳', 'amhs', 0, 200, P('CHECKERS', 'DICE', 'ASSY'), 'Shakes the pieces into line for the next step. Loud. Very loud.', { lotMult: 1.03, wageMult: 1.02 }),
  s('cobot_cell', 'Cobot work cell', '🦾', 'amhs', 1, 1200, P(), 'A collaborative arm takes the station; the operator teaches it. It never drops a board, it never hurries.', { staff: -1, lotMult: 0.98, upkeep: 12 }),
  s('screw_feeder', 'Auto screw feeder', '🔩', 'amhs', 1, 400, P('FASTEN', 'TORQUE', 'ASSY', 'LATCH'), 'Presents a screw to the driver, every time. Sometimes the wrong screw, every time.', { lotMult: 1.03, defects: 1.1 }),
  s('palletiser', 'Robot palletiser', '🏗️', 'amhs', 1, 900, P('PACK'), 'Stacks the boxes for the truck. Crushes the odd corner.', { staff: -1, defects: 1.2, power: 1 }),
  s('gantry_loader', 'Gantry machine loader', '🏗️', 'amhs', 2, 1400, P('CNC', 'MACH', 'CARVE'), 'Loads the machine all night. Loads it hard: the spindle wears faster.', { staff: -1, wear: 1.2, power: 1 }),
  s('tape_feeder', 'Smart tape feeders', '🎞️', 'amhs', 3, 1100, P('PNP', 'KIT'), 'Feeders that know their reel: no wrong part on the board. Smart feeders, smart prices.', { defects: 0.65, partsCost: 1.06 }),
  s('efem', 'Equipment front-end module', '🚪', 'amhs', 3, 2000, P('PASTE', 'PNP', 'REFLOW', 'KIT', 'LEDBAR'), 'A robot in a clean box loads the tool. Nobody touches the boards; somebody maintains the robot.', { defects: 0.8, staff: -1, upkeep: 25 }),
  pl('roller_conveyor', 'Powered roller conveyor', '🛤️', 'amhs', 0, 300, 'No more carrying boards. Some fall off the corners.', { lotMult: 1.04, cut: [cut(1.05, 'ALL')], power: 1 }),
  pl('kanban_cards', 'Kanban cards', '🗂️', 'amhs', 0, 120, 'Pull, not push: parts arrive when used. When a card is lost, so is a morning.', { partsMult: 0.95, lotMult: 0.98 }),
  pl('agv_milk_run', 'AGV milk run', '🥛', 'amhs', 1, 800, 'A tugger does the rounds every twenty minutes with whatever each station needs. Like the milkman, it never waits.', { lotMult: 1.04, upkeep: 15 }),
  pl('foup_stocker', 'FOUP stocker', '🗄️', 'amhs', 2, 1600, 'Front-opening pods keep half-made sets sealed in a tower between steps. Clean; the tower is slow.', { cut: [cut(0.85, 'ALL')], lotMult: 0.96, power: 1 }),
  pl('amr_fleet', 'AMR fleet', '🛺', 'amhs', 2, 2000, 'Autonomous mobile robots map the floor and bring the work. They stop dead for any bag on the floor.', { lotMult: 1.06, staff: -1, upkeep: 30, power: 1 }),
  pl('oht_rail', 'Overhead hoist transport', '🚡', 'amhs', 4, 3600, 'Pods zip along a track on the ceiling, as in every 300 mm fab. A hoist down stops the bay.', { lotMult: 1.1, staff: -1, power: 3, upkeep: 40 }),
  pl('lights_out_cell', 'Lights-out cell', '🌑', 'amhs', 5, 4500, 'Runs all night in the dark. Nobody sees the fault either.', { lotMult: 1.12, staff: -2, rampMult: 1.08, power: 3 }),
  pl('dark_factory_ai', 'Dark-factory dispatcher', '🕹️', 'amhs', 7, 7000, 'An AI decides what runs next on every tool. Usually right; confidently so.', { lotMult: 1.1, cut: [cut(1.1, 'ALL')], needs: 'mes', upkeep: 80 }),
  pl('swarm_loader', 'Micro-robot swarm loaders', '🐜', 'amhs', 8, 9000, 'A thousand ant-sized robots carry the pieces. Losing count is a feature.', { lotMult: 1.15, staff: -2, classDetect: cls(-0.1, 'COUNT'), upkeep: 200, power: 2 }),

  // ---- quality systems ----
  s('poka_yoke', 'Poka-yoke pins', '📍', 'quality', 0, 100, P(), 'The part only fits the right way round. Making it fit takes a second longer.', { defects: 0.8, lotMult: 0.99 }),
  s('andon_cord', 'Andon cord', '🚨', 'quality', 0, 80, P(), 'Anyone can stop the line when something looks wrong. Someone always does.', { defects: 0.75, lotMult: 0.97 }),
  s('operator_cert', 'Certified-operator badge', '🎖️', 'quality', 0, 200, P(), 'Only trained hands on this station. Trained hands want a raise.', { defects: 0.8, wageMult: 1.02 }),
  s('first_article', 'First-article inspection', '🔎', 'quality', 1, 150, P(), 'The first set of every week is measured end to end before the rest run. The rest wait.', { defects: 0.85, wear: 0.9, lotMult: 0.98 }),
  s('barcode_interlock', 'Barcode interlock', '🏷️', 'quality', 1, 300, P('KIT', 'PACK', 'FASTEN', 'ASSY', 'SIM'), 'Scan the part, scan the set: the wrong one will not go in. The scanner beeps all day.', { defects: 0.55, lotMult: 0.98, power: 1 }),
  s('layered_audit', 'Layered process audit', '📋', 'quality', 1, 220, T(), 'A supervisor, a manager and a director each check the test once a week. They also check you.', { falseFails: 0.8, catch: 0.03, upkeep: 5 }),
  pl('zero_defect', 'ZERO DEFECTS banner', '🎌', 'quality', 0, 40, 'A banner over the line in capital letters. Morale goes up; the price of a set does not.', { rampMult: 0.98, marginMult: 0.99 }),
  pl('kaizen_board', 'Kaizen suggestion board', '📌', 'quality', 0, 60, 'Every idea gets a sticky note and an answer by Friday. The pizza for the best idea is on the company.', { rampMult: 0.96, upkeep: 4 }),
  pl('five_s', 'Five-S floor tape', '🟨', 'quality', 0, 90, 'Sort, set, shine, standardise, sustain: a yellow outline round everything, even the bin.', { cut: [cut(0.95, 'ALL')], lotMult: 0.99 }),
  pl('spc_charts', 'SPC charts on the wall', '📈', 'quality', 0, 180, 'Western Electric rules on a whiteboard: drift spotted before it becomes scrap. Someone has to keep plotting.', { rampMult: 0.93, wageMult: 1.02 }),
  pl('fmea', 'FMEA workshop', '🧯', 'quality', 1, 400, 'A week in a meeting room scoring everything that could go wrong. Then it goes wrong less.', { cut: [cut(0.93, 'ALL')], lotMult: 0.98 }),
  pl('control_plan', 'Control plan', '🗺️', 'quality', 1, 350, 'What is checked, how often, by whom, and what happens when it fails, on one page per station.', { shutdown: 1, rampMult: 0.97, upkeep: 6 }),
  pl('iso9001', 'ISO 9001 certificate', '📜', 'quality', 1, 900, 'Say what you do, do what you say, prove it to an auditor once a year. Customers trust it; the binders fill a room.', { returnMult: 0.9, marginMult: 1.02, lotMult: 0.97, upkeep: 20 }),
  pl('six_sigma', 'Six Sigma black belt', '🥋', 'quality', 2, 1200, 'Defects per million, measured to the decimal. The belt is paid accordingly.', { rampMult: 0.88, wageMult: 1.04 }),
  pl('eight_d', '8D problem solving', '🎱', 'quality', 2, 600, 'Eight disciplines from containment to root cause: more sets saved at rework, more forms filled in.', { rework: 0.08, wageMult: 1.02 }),
  pl('copq', 'Cost-of-quality ledger', '🧾', 'quality', 2, 500, 'Every scrap and return priced in the ERP, line by line. Suddenly everyone cares about returns.', { returnMult: 0.9, upkeep: 10, needs: 'erp' }),
  pl('mrb', 'Material review board', '⚖️', 'quality', 3, 900, 'Engineering, quality and production decide what to do with every failed set. Weekly. In person.', { rework: 0.1, lotMult: 0.97 }),
  pl('ppap', 'PPAP binders', '📚', 'quality', 5, 2000, 'Production part approval: eighteen elements per part, every one signed. Nothing changes without a new one.', { cut: [cut(0.9, 'ALL')], lotMult: 0.96, upkeep: 20 }),
  pl('iatf', 'IATF 16949 audit', '🏅', 'quality', 7, 5000, 'The automotive one. Returns fall off a cliff; so does the time anyone has for anything else.', { returnMult: 0.8, rampMult: 0.9, lotMult: 0.95, upkeep: 80 }),

  // ---- software: ERP, MES, SECS/GEM, BI (plant row) ----
  pl('excel_host', 'Spreadsheet "host"', '📊', 'software', 0, 80, 'Lot numbers typed into a shared workbook. Counts as a host, technically. Somebody always has it open.', { group: 'host', cut: [cut(1.08, 'ALL')] }),
  pl('secs_gem_host', 'SECS/GEM host (HSMS)', '🔌', 'software', 0, 500, 'Talks to the tools over HSMS: S1F13 to say hello, S6F11 when a lot is done, S2F41 to start one. Every MES needs one under it.', { group: 'host', shutdown: 1, upkeep: 5 }),
  pl('gem300_host', 'GEM300 host (E40/E87/E90/E94)', '🧾', 'software', 4, 3000, 'The 300 mm extras: process jobs, carriers, substrate tracking, control jobs. Strict about everything.', { group: 'host', shutdown: 2, cut: [cut(0.85, 'ALL')], lotMult: 0.97, upkeep: 30 }),
  pl('s1f1_heartbeat', 'S1F1 heartbeat', '💓', 'software', 0, 60, '"Are you there?" to every tool, every minute. A tool that stops answering is caught at once; the network is never quiet.', { shutdown: 1, lotMult: 0.99, needs: 'host' }),
  pl('t3_tuning', 'T3 and T7 timeouts tuned', '⏱️', 'software', 0, 120, 'Reply timeout T3 at 45 s instead of 10: no more "no reply" alarms, but a hung tool is noticed later.', { shutdown: 1, rampMult: 1.04 }),
  pl('local_lockout', 'Online-Local lockout', '🔐', 'software', 0, 90, 'Tools held in Online-Local: operators can run them, the host cannot start them. Safe, and slow.', { rampMult: 0.96, lotMult: 0.97, needs: 'host' }),
  pl('remote_control', 'Online-Remote control state', '📡', 'software', 1, 400, 'Tools in Online-Remote take S2F41 START from the host, so nobody walks to the panel. Nobody can stop them by hand either.', { lotMult: 1.05, shutdown: -1, needs: 'host' }),
  pl('homegrown_mes', 'Home-grown MES', '🏚️', 'software', 0, 600, 'One developer, no documents, works perfectly as long as he never takes a holiday. Tracks lots, routes and holds.', { group: 'mes', needs: 'host', rework: 0.08, rampMult: 0.95, shutdown: 1, upkeep: 15 }),
  pl('sapling_erp', 'SAPling ERP', '🌱', 'software', 1, 1500, 'Says WHAT to make and WHY: orders, inventory, cost, purchasing. Work orders go down to the MES, costs come back up. The consultants stay for a year.', { group: 'erp', needs: 'mes', partsMult: 0.9, marginMult: 1.04, upkeep: 50 }),
  pl('mrp_run', 'Nightly MRP run', '🌙', 'software', 1, 300, 'The ERP plans every part for the week overnight. The plan arrives at 6 am; usually.', { partsMult: 0.95, lotMult: 0.98, needs: 'erp' }),
  pl('power_bye', 'Power BI-ish dashboards', '📉', 'software', 1, 800, 'Reads the MES and ERP databases and turns them into yield, scrap and downtime for managers. Managers then hold meetings about them.', { group: 'bi', needs: 'mes', rampMult: 0.92, lotMult: 0.98, upkeep: 10 }),
  pl('blazor_screens', 'Blazor operator screens', '🖥️', 'software', 2, 900, 'Internal web pages in C# instead of JavaScript: every station shows its work instruction and recipe. The operators stop guessing.', { cut: [cut(0.85, 'ALL')], needs: 'mes', upkeep: 10, power: 1 }),
  pl('recipe_server', 'Recipe management (S7F)', '📜', 'software', 2, 1100, 'Process programs downloaded to the tools with S7F3, never typed by hand. Nobody can tweak a recipe at 3 am either.', { cut: [cut(0.8, 'ALL')], lotMult: 0.97, needs: 'host' }),
  pl('e10_states', 'E10 equipment states', '🚦', 'software', 2, 600, 'Productive, standby, engineering, down: every minute of every tool counted. Every minute argued about.', { rampMult: 0.95, upkeep: 8, needs: 'mes' }),
  pl('fdc_sensors', 'Fault detection & classification', '📟', 'software', 2, 1300, 'Sensor traces from every tool, flagged the moment they wander. Needs the MES to say which lot was in.', { rampMult: 0.88, upkeep: 15, needs: 'mes' }),
  pl('dynamix_erp', 'Dynamix 366 ERP', '📅', 'software', 2, 2500, 'The one with an extra day in the subscription. Ties finished goods to cost in real time.', { group: 'erp', needs: 'mes', partsMult: 0.92, marginMult: 1.06, upkeep: 70, wageMult: 1.02 }),
  pl('crit_mes', 'Critical-Manufacturing-grade MES', '🛰️', 'software', 3, 4000, 'A full MES: lot tracking, route enforcement, holds, genealogy. Says exactly HOW every set is being made, right now.', { group: 'mes', needs: 'host', rework: 0.12, rampMult: 0.88, shutdown: 2, upkeep: 60, power: 1 }),
  pl('e84_handoff', 'E84 parallel I/O hand-off', '🤝', 'software', 3, 900, 'The handshake between a carrier and a load port: nobody lowers a pod onto a port that is not ready. A missed handshake stops the port.', { lotMult: 1.03, shutdown: -1, needs: 'host' }),
  pl('spc_server', 'Online SPC server', '📡', 'software', 3, 1200, 'Control charts for every measurement, plotted as it happens. It flags a few good sets on the way.', { rampMult: 0.9, cut: [cut(1.1, 'TESTS')], needs: 'mes' }),
  pl('edi_link', 'EDI link to customers', '🔗', 'software', 3, 800, 'Orders and returns flow straight into the ERP: complaints are sorted out before they become returns.', { returnMult: 0.92, upkeep: 10, needs: 'erp' }),
  pl('oracle_erp', 'Oracle-at-Delphi ERP', '🏛️', 'software', 4, 5000, 'Predicts demand from smoke and entrails. Purchasing has never been cheaper; the licence audit has never been scarier.', { group: 'erp', needs: 'mes', partsMult: 0.85, returnMult: 0.9, upkeep: 160 }),
  pl('middleware', 'Integration middleware', '🧵', 'software', 4, 1500, 'An enterprise service bus between everything. Everything now waits for the bus.', { lotMult: 1.03, upkeep: 20, needs: 'mes' }),
  pl('camstar_mes', 'Camstar-style MES', '⭐', 'software', 5, 6000, 'The enterprise MES: electronic batch records, every signature captured. Every signature required, too.', { group: 'mes', needs: 'host', rework: 0.15, rampMult: 0.85, shutdown: 3, lotMult: 0.95, upkeep: 120 }),
  pl('apc_r2r', 'APC run-to-run control', '🔁', 'software', 5, 3500, 'Advanced process control nudges each tool\'s recipe from the last lot\'s measurements.', { rampMult: 0.85, cut: [cut(0.9, 'ALL')], needs: 'mes', upkeep: 40 }),
  pl('yield_mgmt', 'Yield management system', '🎰', 'software', 6, 4000, 'Wafer maps, bin maps, Pareto charts and a data lake to put them in.', { rework: 0.1, classDetect: cls(0.08, 'SOLDER', 'COMP', 'ELEC'), needs: 'mes', upkeep: 60 }),
  pl('digital_twin', 'Digital twin', '🪞', 'software', 6, 3000, 'The whole line simulated alongside the real one. Both need feeding.', { rampMult: 0.88, upkeep: 50, power: 2, needs: 'mes' }),

  // ---- facilities (plant row) ----
  pl('diesel_genset', 'Diesel generator', '⛽', 'fab', 0, 350, 'Four more ⚡ and a smell the finishing room complains about.', { power: -4, cut: [cut(1.1, 'FINISH')], upkeep: 15 }),
  pl('esd_grid', 'ESD grounding grid', '⚡', 'fab', 1, 700, 'Every bench, chair and person grounded. Fleece is banned. People are cold.', { shield: ['esd_outbreak'], cut: [cut(0.85, 'PCBA')], wageMult: 1.03 }),
  pl('firewall', 'OT network firewall', '🧱', 'fab', 1, 800, 'Splits the tools\' network from the office one. No hack gets in; neither do the updates, quickly.', { shield: ['ai_hack', 'friday_deploy'], rampMult: 1.03 }),
  pl('ups_bank', 'UPS battery bank', '🔋', 'fab', 1, 900, 'Rides through the cloud outages and the dips. Takes power to stay charged.', { shield: ['cloud_outage', 'breakdown'], power: 1 }),
  pl('solar_roof', 'Solar roof', '🔆', 'fab', 1, 1200, 'Three ⚡ while the sun shines, and someone up a ladder hosing the pigeons off the panels every week.', { power: -3, upkeep: 12 }),
  pl('hepa_room', 'ISO 7 cleanroom', '🌬️', 'fab', 1, 1500, 'Filtered air and bunny suits: dust defects fall, suiting up slows everyone.', { cut: [cut(0.7, 'FINISH', 'PCBA', 'PAINT')], lotMult: 0.96, power: 2, upkeep: 20 }),
  pl('compressed_air', 'Oil-free compressed air', '🫁', 'fab', 1, 600, 'Air with nothing in it for every gun and gripper. The compressors run all day.', { cut: [cut(0.95, 'ALL')], power: 2 }),
  pl('chiller_loop', 'Process chiller loop', '❄️', 'fab', 2, 1400, 'Holds every tool at 21.0 °C. The compressors are the loudest thing in the building.', { rampMult: 0.92, power: 2 }),
  pl('scrubber', 'Exhaust scrubber', '🌫️', 'fab', 2, 1000, 'Cleans the fumes before the neighbours notice. The consultants find nothing to report.', { shield: ['consultants'], cut: [cut(0.9, 'FINISH')], upkeep: 15 }),
  pl('heat_recovery', 'Heat recovery loop', '♻️', 'fab', 2, 900, 'The ovens\' waste heat warms the building and spins a turbine: two ⚡, and a warmer, slightly worse finishing room.', { power: -2, rampMult: 1.02 }),
  pl('wind_turbine', 'Wind turbine', '🌬️', 'fab', 2, 1600, 'Four ⚡ on a windy week. A crane and a technician twice a year.', { power: -4, upkeep: 25 }),
  pl('substation', 'Plant substation', '🏗️', 'fab', 3, 4000, 'A real grid connection: eight ⚡ and a demand charge every week.', { power: -8, upkeep: 60 }),
  pl('upw_plant', 'Ultrapure water plant', '🚰', 'fab', 3, 2200, 'Water so pure it dissolves the pipes, a little. Rinses leave nothing behind.', { cut: [cut(0.7, 'PCBA', 'CASE')], power: 2, upkeep: 25 }),
  pl('n2_generator', 'Nitrogen generator', '🧪', 'fab', 3, 1400, 'Makes its own nitrogen from air: reflow without oxide, no tanker to wait for.', { cut: [cut(0.8, 'REFLOW', 'THT')], partsMult: 0.97, power: 2 }),
  pl('raised_floor', 'Raised access floor', '⬛', 'fab', 3, 1200, 'Every cable and pipe under the tiles. Every move means lifting the tiles.', { cut: [cut(0.95, 'ALL')], lotMult: 0.98 }),
  pl('bulk_gas', 'Bulk gas yard', '🛢️', 'fab', 4, 2600, 'Nitrogen by the tanker, not the bottle: cheaper per set, and a big tank to inspect.', { partsMult: 0.93, upkeep: 30, shield: ['part_shortage'] }),
  pl('grid_battery', 'Grid battery', '🔋', 'fab', 4, 2500, 'Three ⚡ stored off-peak, and the cloud outage rides through it.', { power: -3, upkeep: 30, shield: ['cloud_outage'] }),
  pl('iso3_room', 'ISO 3 mini-environment', '🧑‍🚀', 'fab', 5, 4500, 'Fewer particles than outer space, in a box round the tools. A box that needs constant air.', { cut: [cut(0.5, 'PCBA', 'SMART', 'TRACK', 'MECHA')], power: 4, upkeep: 90 }),
  pl('vibration_slab', 'Isolated waffle slab', '🧇', 'fab', 6, 5000, 'A concrete floor on its own foundations, so a truck outside never blurs a measurement. Nothing on it can ever be moved quickly again.', { classDetect: cls(0.08, 'DIM', 'MOTION', 'SENSOR'), cut: [cut(0.85, 'MECHA')], lotMult: 0.98 }),

  // ---- experimental ----
  s('time_kiln', 'Time-dilation kiln', '⏳', 'scifi', 7, 7000, P('KILN', 'GLUE'), 'A month of drying in a second, inside a bubble of slow time. Operators come out a little older.', { defects: 0.25, lotMult: 1.05, wageMult: 1.1 }),
  s('graphene_bits', 'Graphene router bits', '🕸️', 'scifi', 7, 5000, P('CNC', 'CARVE', 'MACH'), 'One atom thick and never dull. Grown in a lab, priced like a lab.', { defects: 0.3, partsCost: 1.5 }),
  s('self_heal_lacquer', 'Self-healing lacquer', '🩹', 'scifi', 7, 4000, P('FINISH', 'CONF'), 'Scratches close by themselves overnight. Costs as much as the board.', { defects: 0.4, partsCost: 1.45 }),
  s('nanite_polish', 'Nanite polishing swarm', '🦠', 'scifi', 8, 11000, P('FINISH', 'SAND', 'MACH'), 'Microscopic robots polish every surface to a mirror. Some get packed and shipped with the set.', { defects: 0.3, returnMult: 1.05, upkeep: 150 }),
  s('antigrav_jig', 'Anti-gravity assembly jig', '🪐', 'scifi', 8, 9000, P('ASSY', 'GANTRY', 'MAGNET'), 'Holds every piece exactly where it goes, in mid-air. The checkers drift off sometimes.', { defects: 0.4, classDetect: cls(-0.1, 'COUNT'), power: 4 }),
  s('tachyon_probe', 'Tachyon inspection probe', '🌀', 'scifi', 9, 20000, T(), 'Detects the fault before it happens. Occasionally fails a set for something it will do next year.', { catch: 0.2, falseFails: 1.8, power: 4 }),
  s('precog_inspector', 'Precognitive inspector', '🔮', 'scifi', 9, 15000, T(), 'Knew the set was bad before it was made. Charges for the overtime she will work next week.', { catch: 0.12, wageMult: 1.05 }),
  pl('cryo_sleep', 'Cryo-sleep shift pods', '🧊', 'scifi', 6, 6000, 'The night shift sleeps between sets. Rested, cheap, and sluggish for the first hour.', { wageMult: 0.85, lotMult: 0.95, power: 3 }),
  pl('holo_instructions', 'Holographic work instructions', '🪄', 'scifi', 6, 3500, 'Every step floats over the bench in 3D. The projector farm hums.', { cut: [cut(0.85, 'ALL')], power: 3 }),
  pl('llm_shift_lead', 'LLM shift lead', '💬', 'scifi', 5, 2500, 'Plans the week in seconds and explains it beautifully. Confidently wrong about one step in ten.', { lotMult: 1.05, cut: [cut(1.08, 'ALL')] }),
  pl('quantum_scheduler', 'Quantum annealing scheduler', '⚛️', 'scifi', 7, 9000, 'Finds the best order to run every set by trying all of them at once. Needs to be colder than space.', { lotMult: 1.2, power: 5, upkeep: 200 }),
  pl('hive_mind', 'Operator hive mind', '🐝', 'scifi', 7, 8000, 'Every operator knows what every other one learned. Also everything they had for lunch.', { rework: 0.2, rampMult: 0.85, wageMult: 1.12 }),
  pl('fusion_reactor', 'Desktop fusion reactor', '🌟', 'scifi', 8, 15000, 'Twenty ⚡ from a teacup of seawater. Insurance is less impressed.', { power: -20, upkeep: 400, returnMult: 1.1 }),
  pl('positronic_foreman', 'Positronic foreman', '🧑‍🔧', 'scifi', 8, 10000, 'An android line lead who follows three laws and the work instructions. It notices you did not.', { cut: [cut(0.75, 'ALL')], staff: -2, wageMult: 1.08, upkeep: 100 }),
  pl('pocket_buffer', 'Pocket-dimension buffer', '🕳️', 'scifi', 8, 9000, 'Work in progress waits in a space folded behind the stores. Sets come back from it very slightly different.', { lotMult: 1.12, returnMult: 1.06 }),
  pl('replicator', 'Matter replicator', '🍵', 'scifi', 9, 25000, 'Parts made from the energy grid instead of bought. Tea, Earl Grey, hot, also available.', { partsMult: 0.5, power: 10, cut: [cut(1.15, 'ALL')] }),
  pl('warp_conveyor', 'Warp-field conveyor', '🌌', 'scifi', 9, 18000, 'Moves sets between stations without crossing the space between. Arrival orientation not guaranteed.', { lotMult: 1.3, cut: [cut(1.25, 'ASSY', 'PACK')], power: 8 }),
  pl('dyson_ppa', 'Dyson swarm power deal', '🌞', 'scifi', 9, 30000, 'A power purchase agreement with a star. Forty ⚡; the paperwork travels at light speed.', { power: -40, upkeep: 800 }),
  pl('probability_drive', 'Improbability drive', '🫖', 'scifi', 9, 22000, 'Makes the unlikely likely: the shutdown limit goes up, and so does everything else that is unlikely.', { shutdown: 5, cut: [cut(1.2, 'ALL')], returnMult: 0.8 }),

  // ---- for the beerbots: what changes the odds of a tipsy week or a hangover day ----
  pl('hydration_station', 'Electrolyte hydration station', '🚰', 'fab', 0, 100, 'A cooler of salty blue drink beside every keg. The beer catches up with the crew half as often.', { beerRisk: 0.5, upkeep: 3 }),
  pl('breathalyser', 'Breathalyser turnstile', '🌬️', 'quality', 1, 250, 'Blow before you clock in. The hangover day never gets past the door; the tipsy ones learn to hold their breath. A queue every morning.', { shield: ['hangover'], beerRisk: 0.85, lotMult: 0.98 }),
  pl('pub_quiz', 'Friday pub-quiz league', '🍺', 'quality', 1, 120, 'Teams by station, a trophy made of scrap. The crew learns every machine by heart, and stays for one more round.', { rampMult: 0.93, beerRisk: 1.5 }),
  pl('hangover_nanobots', 'Hangover nanobots', '🦠', 'scifi', 7, 6000, 'A swarm in the water cooler that breaks down what the beerbots poured before it reaches anyone. They also break down the coffee.', { beerRisk: 0.2, upkeep: 60, lotMult: 0.99 }),
];

export const MODULE: Record<ModuleId, LineModule> = Object.fromEntries(MODULES.map((x) => [x.id, x]));

// ---- traits: every copy of a part comes with one ----------------------------------------

export type TraitId = 'standard' | 'refurbished' | 'overclocked' | 'calibrated' | 'prototype' | 'bargain' | 'gold' | 'energy' | 'beta' | 'haunted';

export interface Trait {
  id: TraitId;
  name: string;
  icon: string;
  text: string;
  /** Factor on the price of the copy. */
  price: number;
  /** Factor on how strong its good effects are (1 = as listed). */
  scale: number;
  /** What the trait adds on top, wherever the part sits. */
  fx: ModuleFx;
  /** How often it comes up, out of the weights' sum. */
  weight: number;
}

export const TRAITS: readonly Trait[] = [
  { id: 'standard', name: 'Standard', icon: '▫️', text: 'As in the catalogue.', price: 1, scale: 1, fx: {}, weight: 40 },
  { id: 'refurbished', name: 'Refurbished', icon: '♻️', text: 'Half price; its station wears 30% faster.', price: 0.55, scale: 1, fx: { wear: 1.3 }, weight: 10 },
  { id: 'overclocked', name: 'Overclocked', icon: '🏎️', text: '+3% sets a week, and it draws one more ⚡.', price: 1.1, scale: 1, fx: { lotMult: 1.03, power: 1 }, weight: 8 },
  { id: 'calibrated', name: 'Calibrated', icon: '🎯', text: 'Its gains 20% stronger; the calibration contract is $8 a week.', price: 1.15, scale: 1.2, fx: { upkeep: 8 }, weight: 8 },
  { id: 'prototype', name: 'Prototype', icon: '🧪', text: 'Its gains 35% stronger; defects climb 2% faster all over.', price: 0.9, scale: 1.35, fx: { rampMult: 1.02 }, weight: 6 },
  { id: 'bargain', name: 'Bargain bin', icon: '🏷️', text: 'Half price; its gains 30% weaker.', price: 0.5, scale: 0.7, fx: {}, weight: 10 },
  { id: 'gold', name: 'Gold-plated', icon: '✨', text: 'Sets sell for 1% more; 40% dearer and $10 a week to polish.', price: 1.4, scale: 1, fx: { marginMult: 1.01, upkeep: 10 }, weight: 5 },
  { id: 'energy', name: 'Energy Star', icon: '🌿', text: 'Draws one ⚡ less; 1% fewer sets.', price: 1.05, scale: 1, fx: { power: -1, lotMult: 0.99 }, weight: 6 },
  { id: 'beta', name: 'Firmware v0.9', icon: '🐛', text: 'Its gains 10% stronger; returns 2% dearer while the bugs are found.', price: 0.8, scale: 1.1, fx: { returnMult: 1.02 }, weight: 5 },
  { id: 'haunted', name: 'Haunted', icon: '👻', text: 'A third off; nobody will work next to it alone (wages +3%).', price: 0.66, scale: 1.05, fx: { wageMult: 1.03 }, weight: 2 },
];
export const TRAIT: Record<TraitId, Trait> = Object.fromEntries(TRAITS.map((t) => [t.id, t])) as Record<TraitId, Trait>;

/** A small, stable hash of a string (FNV-1a). */
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * The trait the next copy of a part comes with. Fixed by the part, how many copies the plant has had and the runs it
 * has finished, so the shop can say exactly what you will get, and a new run (or another copy) offers another.
 */
export function traitFor(id: ModuleId, copies: number, runs: number): TraitId {
  const total = TRAITS.reduce((sum, t) => sum + t.weight, 0);
  let roll = hash(`${id}:${copies}:${runs}`) % total;
  for (const t of TRAITS) {
    if (roll < t.weight) return t.id;
    roll -= t.weight;
  }
  return 'standard';
}

/** What a copy of a part costs with its trait (rounded to $10). */
export const copyPrice = (x: LineModule, trait: TraitId) => Math.max(10, Math.round((x.price * TRAIT[trait].price) / 10) * 10);

/** Makes a factor's good side stronger (or weaker) by `k`: 0.6 → 0.6^k when below 1 is good. */
const scaleGood = (v: number | undefined, k: number, goodBelow: boolean) =>
  v === undefined ? undefined : goodBelow ? (v < 1 ? v ** k : v) : v > 1 ? v ** k : v;
const scaleAdd = (v: number | undefined, k: number) => (v === undefined ? undefined : v > 0 ? v * k : v);

/** A part's effects with its trait applied: the good side scaled, the trait's own effects added. */
export function withTrait(x: ModuleFx, trait: TraitId = 'standard'): ModuleFx {
  const t = TRAIT[trait];
  if (!t || (t.scale === 1 && Object.keys(t.fx).length === 0)) return x;
  const k = t.scale;
  const mul = (a: number | undefined, b: number | undefined) => (a === undefined && b === undefined ? undefined : (a ?? 1) * (b ?? 1));
  const add = (a: number | undefined, b: number | undefined) => (a === undefined && b === undefined ? undefined : (a ?? 0) + (b ?? 0));
  return {
    ...x,
    defects: scaleGood(x.defects, k, true),
    falseFails: scaleGood(x.falseFails, k, true),
    catch: scaleAdd(x.catch, k),
    catchClasses: x.catchClasses && { classes: x.catchClasses.classes, add: scaleAdd(x.catchClasses.add, k)! },
    partsCost: scaleGood(x.partsCost, k, true),
    partsMult: scaleGood(x.partsMult, k, true),
    lotMult: mul(scaleGood(x.lotMult, k, false), t.fx.lotMult),
    rampMult: mul(scaleGood(x.rampMult, k, true), t.fx.rampMult),
    marginMult: mul(scaleGood(x.marginMult, k, false), t.fx.marginMult),
    returnMult: mul(scaleGood(x.returnMult, k, true), t.fx.returnMult),
    wageMult: mul(scaleGood(x.wageMult, k, true), t.fx.wageMult),
    wear: mul(scaleGood(x.wear, k, true), t.fx.wear),
    rework: scaleAdd(x.rework, k),
    detect: scaleAdd(x.detect, k),
    cut: x.cut?.map((c) => ({ ...c, mult: c.mult < 1 ? c.mult ** k : c.mult })),
    // A supply of power is a gain too; the trait's own ⚡ go on top (never below zero for a part that drew some).
    power:
      x.power !== undefined && x.power < 0
        ? Math.round(x.power * k) + (t.fx.power ?? 0)
        : t.fx.power === undefined
          ? x.power
          : Math.max(0, (x.power ?? 0) + t.fx.power),
    upkeep: add(x.upkeep, t.fx.upkeep),
  };
}

/** Whether a station part can go on this station. */
export function fitsStation(x: LineModule, st: { id: StationId; area: Area; kind: string }): boolean {
  if (x.scope !== 'station' || !x.fits || st.kind !== x.fits.kind) return false;
  const any = !x.fits.areas?.length && !x.fits.stations?.length;
  return any || !!x.fits.areas?.includes(st.area) || !!x.fits.stations?.includes(st.id);
}

// ---- combos: parts that belong together -------------------------------------------------

/** A working part where it sits, as the combos see it. */
export interface ComboPart {
  uid: string;
  module: LineModule;
  trait: TraitId;
  at: string;
}

export interface ComboHit {
  id: string;
  name: string;
  icon: string;
  text: string;
  /** The parts that make it. */
  uids: string[];
  /** Line-wide effects. */
  fx: ModuleFx;
  /** Effects on single stations. */
  local: { station: StationId; defects?: number; falseFails?: number; catch?: number }[];
}

export interface ComboDef {
  id: string;
  name: string;
  icon: string;
  /** What it takes and what it gives, for the list of combos. */
  text: string;
}

export const COMBOS: readonly ComboDef[] = [
  { id: 'matched_set', name: 'Matched set', icon: '🧩', text: 'Two parts of one category on one station share a fixture: that station another −10% defects (on a test: −10% false fails and +3% catch).' },
  { id: 'closed_loop', name: 'Closed loop', icon: '🔁', text: 'A metrology part on the test right after a step with a patterning, etch or tooling part feeds its readings back: that step −15% defects.' },
  { id: 'cross_check', name: 'Cross-check', icon: '✔️', text: 'Two test stations side by side, each with a test or metrology part, confirm each other\'s fails: −15% false fails at both.' },
  { id: 'bucket_brigade', name: 'Bucket brigade', icon: '🪣', text: 'Automation parts on three stations in a row hand the work along: +4% sets a week.' },
  { id: 'full_stack', name: 'Full stack', icon: '🥞', text: 'A SECS/GEM host, an MES and an ERP all working: work orders go down, finished goods and costs come up. Sets sell for 3% more, parts cost 3% less.' },
  { id: 'bi_on_erp', name: 'Managers read it', icon: '📊', text: 'A BI tool reading an ERP and an MES: the dashboards finally show money. Defects climb 5% slower.' },
  { id: 'recipe_apc', name: 'Recipes that learn', icon: '📜', text: 'Recipe management with APC run-to-run: every recipe nudged from the last lot. All defects −5%.' },
  { id: 'e84_transport', name: 'E84 handshake', icon: '🤝', text: 'E84 hand-off with an overhead hoist or AMR fleet: the carrier and the port agree before anything moves. +3% sets a week.' },
  { id: 'clean_patterning', name: 'Clean patterning', icon: '🫧', text: 'A cleanroom in the plant row and patterning parts on the line: those steps another −10% defects.' },
  { id: 'green_grid', name: 'Green grid', icon: '🌿', text: 'Solar or wind with a battery (UPS or grid): the battery keeps what the sun and wind make. Two more ⚡.' },
  { id: 'lean_line', name: 'Lean line', icon: '🏮', text: 'Kanban cards with an andon cord or poka-yoke pins on the line: parts −3%, defects climb 3% slower.' },
  { id: 'quality_culture', name: 'Quality culture', icon: '🛡️', text: 'Three quality-system parts working: defects climb 5% slower everywhere.' },
  { id: 'calibration_lab', name: 'Calibration lab', icon: '🎯', text: 'Three calibrated copies share one calibration lab: every test catches +2%.' },
  { id: 'resonance', name: 'Resonance cascade', icon: '💥', text: 'Two experimental parts working feed each other: +8% sets a week, and returns 5% dearer.' },
];
const COMBO_DEF: Record<string, ComboDef> = Object.fromEntries(COMBOS.map((c) => [c.id, c]));

const TOOLED: readonly ModuleCategory[] = ['litho', 'etch', 'tool'];

/**
 * The combos the working parts make. `route` is the line in order; `parts` only the working ones.
 * A pure function of where the parts are, so the inspector can show a combo before it is made.
 */
export function combosOf(parts: readonly ComboPart[], route: readonly { id: StationId; kind: string }[]): ComboHit[] {
  const out: ComboHit[] = [];
  const hit = (id: string, uids: string[], fx: ModuleFx, local: ComboHit['local'] = []) => {
    const d = COMBO_DEF[id];
    out.push({ id, name: d.name, icon: d.icon, text: d.text, uids, fx, local });
  };
  const at = new Map<string, ComboPart[]>();
  for (const p of parts) at.set(p.at, [...(at.get(p.at) ?? []), p]);
  const has = (id: string) => parts.find((p) => p.module.id === id);
  const kindOf = new Map(route.map((st) => [st.id, st.kind]));

  // Matched set: per station and category.
  for (const [station, list] of at) {
    if (station === PLANT_ROW) continue;
    const byCat = new Map<ModuleCategory, ComboPart[]>();
    for (const p of list) byCat.set(p.module.cat, [...(byCat.get(p.module.cat) ?? []), p]);
    for (const same of byCat.values()) {
      if (same.length < 2) continue;
      const test = kindOf.get(station) === 'test';
      hit('matched_set', same.map((p) => p.uid), {}, [test ? { station, falseFails: 0.9, catch: 0.03 } : { station, defects: 0.9 }]);
    }
  }
  // Closed loop and cross-check: along the route.
  const testy = (l: ComboPart[]) => l.find((p) => p.module.cat === 'test' || p.module.cat === 'metro');
  for (let i = 1; i < route.length; i++) {
    const prev = route[i - 1], here = route[i];
    const mine = at.get(here.id) ?? [];
    const before = at.get(prev.id) ?? [];
    const metro = mine.find((p) => p.module.cat === 'metro');
    const tooled = before.find((p) => TOOLED.includes(p.module.cat));
    if (here.kind === 'test' && prev.kind === 'process' && metro && tooled) hit('closed_loop', [metro.uid, tooled.uid], {}, [{ station: prev.id, defects: 0.85 }]);
    if (here.kind === 'test' && prev.kind === 'test' && testy(mine) && testy(before)) {
      hit('cross_check', [testy(before)!.uid, testy(mine)!.uid], {}, [{ station: prev.id, falseFails: 0.85 }, { station: here.id, falseFails: 0.85 }]);
    }
  }
  // Bucket brigade: automation on three stations in a row (once).
  for (let i = 2; i < route.length; i++) {
    const three = [route[i - 2], route[i - 1], route[i]].map((st) => (at.get(st.id) ?? []).find((p) => p.module.cat === 'amhs'));
    if (three.every(Boolean)) {
      hit('bucket_brigade', three.map((p) => p!.uid), { lotMult: 1.04 });
      break;
    }
  }
  // The software stack.
  const layer = (g: ModuleGroup) => parts.find((p) => p.module.group === g);
  const host = layer('host'), mes = layer('mes'), erp = layer('erp'), bi = layer('bi');
  if (host && mes && erp) hit('full_stack', [host.uid, mes.uid, erp.uid], { marginMult: 1.03, partsMult: 0.97 });
  if (bi && erp && mes) hit('bi_on_erp', [bi.uid, erp.uid], { rampMult: 0.95 });
  const recipe = has('recipe_server'), apc = has('apc_r2r');
  if (recipe && apc) hit('recipe_apc', [recipe.uid, apc.uid], { cut: [{ all: true, mult: 0.95 }] });
  const e84 = has('e84_handoff'), mover = has('oht_rail') ?? has('amr_fleet');
  if (e84 && mover) hit('e84_transport', [e84.uid, mover.uid], { lotMult: 1.03 });
  // The building.
  const clean = has('hepa_room') ?? has('iso3_room');
  const litho = parts.filter((p) => p.module.cat === 'litho' && p.at !== PLANT_ROW);
  if (clean && litho.length) hit('clean_patterning', [clean.uid, ...litho.map((p) => p.uid)], {}, litho.map((p) => ({ station: p.at as StationId, defects: 0.9 })));
  const sun = has('solar_roof') ?? has('wind_turbine'), store = has('ups_bank') ?? has('grid_battery');
  if (sun && store) hit('green_grid', [sun.uid, store.uid], { power: -2 });
  // Ways of working.
  const kanban = has('kanban_cards'), pull = has('andon_cord') ?? has('poka_yoke');
  if (kanban && pull) hit('lean_line', [kanban.uid, pull.uid], { partsMult: 0.97, rampMult: 0.97 });
  const quality = parts.filter((p) => p.module.cat === 'quality');
  if (quality.length >= 3) hit('quality_culture', quality.map((p) => p.uid), { rampMult: 0.95 });
  const calibrated = parts.filter((p) => p.trait === 'calibrated');
  if (calibrated.length >= 3) hit('calibration_lab', calibrated.map((p) => p.uid), { detect: 0.02 });
  const lab = parts.filter((p) => p.module.cat === 'scifi');
  if (lab.length >= 2) hit('resonance', lab.map((p) => p.uid), { lotMult: 1.08, returnMult: 1.05 });
  return out;
}
