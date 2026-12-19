// Line modules: the tools that go into the line's tool slots. Unlike machines and
// improvements (which only ever get better), every module is a trade: it helps one
// thing and costs another (upkeep, power, defects somewhere else, good sets failed,
// staff, margin). The line has a few slots to start with and can be given up to
// MAX_SLOTS, so the player chooses which trades to make, and can swap them any week.
//
// The catalogue borrows from a semiconductor fab, where the real versions of these
// live: the ERP decides WHAT to make and why (orders, inventory, cost), the MES
// tracks HOW it is being made right now (lots, routes, yield, holds), and the
// equipment talks to the MES in SECS/GEM. In the game that stack is a rule: an MES
// only pays off with a SECS/GEM host in a slot, an ERP only with an MES, and BI
// dashboards only with one of the two to read.
//
// Prices and upkeep are in classic-line dollars, scaled by the tier they unlock at
// (TIER_PRICE), like stations. No UI here: src/ui/Modules.tsx draws them.

import { TIER_PRICE, type Area, type DefectClass, type EventId, type Kaizen, type StationId } from './content.ts';

export type ModuleId = string;

export type ModuleCategory = 'litho' | 'etch' | 'metro' | 'test' | 'amhs' | 'software' | 'fab' | 'scifi';

export const CATEGORIES: readonly { id: ModuleCategory; name: string; icon: string; blurb: string }[] = [
  { id: 'litho', name: 'Patterning', icon: '🔆', blurb: 'Litho, lasers and printers: how the points, inlays and cuts are drawn.' },
  { id: 'etch', name: 'Etch & finish', icon: '⚗️', blurb: 'Etch, deposition, coating and polish: what goes on the surface and what comes off.' },
  { id: 'metro', name: 'Metrology', icon: '📏', blurb: 'Measuring and inspecting in the line: faults found sooner.' },
  { id: 'test', name: 'Test & probe', icon: '🧪', blurb: 'Testers, probers and burn-in: the tests catch more (and sometimes fail good sets).' },
  { id: 'amhs', name: 'Automation', icon: '🚚', blurb: 'Material handling and robots: more sets a week, fewer hands, more power.' },
  { id: 'software', name: 'ERP · MES · SECS/GEM', icon: '💾', blurb: 'The factory\'s software stack: ERP says what and why, MES says how, SECS/GEM talks to the tools.' },
  { id: 'fab', name: 'Facilities', icon: '🏭', blurb: 'Power, clean air, water and gas: the plant the line stands in.' },
  { id: 'scifi', name: 'Experimental', icon: '🛸', blurb: 'From the lab down the hall. Huge gains, stranger costs.' },
];
export const CATEGORY: Record<ModuleCategory, (typeof CATEGORIES)[number]> = Object.fromEntries(CATEGORIES.map((c) => [c.id, c])) as Record<ModuleCategory, (typeof CATEGORIES)[number]>;

/** The layers of the software stack: one of each at most, and each needs the one under it. */
export type ModuleGroup = 'erp' | 'mes' | 'host' | 'bi';
export const GROUP_LABEL: Record<ModuleGroup, string> = { erp: 'an ERP', mes: 'an MES', host: 'a SECS/GEM host', bi: 'a BI tool' };

/** What a module does while it is in a slot. The first fields work as an upgrade card's do. */
export interface ModuleFx extends Pick<Kaizen, 'cut' | 'detect' | 'classDetect' | 'rework' | 'marginMult' | 'returnMult' | 'lotSize' | 'shutdown'> {
  /** Factor on the sets made a week. */
  lotMult?: number;
  /** Factor on the parts used for each set. */
  partsMult?: number;
  /** Factor on everyone's wages. */
  wageMult?: number;
  /** Operators the line needs, more or fewer. */
  staff?: number;
  /** Factor on how fast defect rates climb week on week. */
  rampMult?: number;
  /** Power it draws (positive) or supplies (negative), in ⚡. */
  power?: number;
  /** What it costs a week to run (classic dollars; scaled by its tier). */
  upkeep?: number;
  /** Events that cannot start while it is in a slot. */
  shield?: EventId[];
}

export interface LineModule extends ModuleFx {
  id: ModuleId;
  name: string;
  icon: string;
  cat: ModuleCategory;
  /** What it is, with the joke. */
  text: string;
  /** When it becomes available: the plant's best product tier and finished runs. */
  unlock: { tier: number; runs: number };
  /** What it costs to buy, once (scaled by its tier). */
  price: number;
  /** Its layer of the software stack: one of each at most in the slots. */
  group?: ModuleGroup;
  /** It only works with a module of this layer in a slot too; without one only its costs apply. */
  needs?: ModuleGroup;
}

/** Tool slots: the line starts with this many and can be given up to MAX_SLOTS. */
export const START_SLOTS = 3;
export const MAX_SLOTS = 25;
/** The next slot costs this (classic dollars), and each after it SLOT_GROWTH times more. */
export const SLOT_BASE = 400;
export const SLOT_GROWTH = 1.45;
export const slotCost = (have: number) => Math.round((SLOT_BASE * SLOT_GROWTH ** Math.max(0, have - START_SLOTS)) / 10) * 10;

/** Power the plant has before any module supplies more, in ⚡. */
export const BASE_POWER = 6;
/** For every ⚡ drawn past the supply: sets a week and defects (a brownout). */
export const BROWNOUT = { lot: 0.94, defects: 1.08 } as const;

/** When modules unlock: a ladder of (best product tier, runs finished). */
const L = [
  { tier: 0, runs: 0 }, { tier: 0, runs: 1 }, { tier: 0, runs: 3 }, { tier: 1, runs: 0 }, { tier: 1, runs: 5 },
  { tier: 2, runs: 0 }, { tier: 2, runs: 7 }, { tier: 3, runs: 0 }, { tier: 4, runs: 0 }, { tier: 4, runs: 10 },
] as const;

const AREAS: readonly string[] = ['WOOD', 'PCBA', 'SMART', 'TRACK', 'CASE', 'MECHA', 'ASSY', 'SEAL', 'ENV', 'FINAL', 'PACK'];
/** A cut on defects: of stations or areas by name, 'ALL' process steps, or 'TESTS' (good sets failed). */
const cut = (mult: number, ...on: string[]): NonNullable<Kaizen['cut']>[number] => ({
  mult,
  stations: on.filter((x) => !AREAS.includes(x) && x !== 'ALL' && x !== 'TESTS') as StationId[],
  areas: on.filter((x) => AREAS.includes(x)) as Area[],
  all: on.includes('ALL'),
  tests: on.includes('TESTS'),
});
const cls = (add: number, ...classes: DefectClass[]) => ({ classes, add });

const m = (id: string, name: string, icon: string, cat: ModuleCategory, level: number, price: number, text: string, fx: ModuleFx & Partial<LineModule>): LineModule => {
  const scale = TIER_PRICE[L[level].tier];
  return { id, name, icon, cat, text, unlock: { ...L[level] }, ...fx, price: price * scale, upkeep: fx.upkeep === undefined ? undefined : fx.upkeep * scale };
};

export const MODULES: readonly LineModule[] = [
  // ---- patterning & litho ----
  m('stencil_mask', 'Stencil masks', '🎭', 'litho', 0, 250, 'Painting the points through a stencil instead of freehand. Clean edges, slow hands.', { cut: [cut(0.6, 'PAINT')], lotMult: 0.96 }),
  m('laser_marker', 'Fibre laser marker', '🔦', 'litho', 0, 450, 'Burns the points in. Never smudges; does fill the room with the smell of toast.', { cut: [cut(0.7, 'PAINT', 'CARVE')], power: 2, upkeep: 8 }),
  m('contact_aligner', 'Contact aligner', '🖐️', 'litho', 1, 700, 'Presses the mask right onto the board, as fabs did in 1975. Accurate; the masks wear out.', { cut: [cut(0.65, 'CARVE')], partsMult: 1.04 }),
  m('stepper_i_line', 'i-line stepper (365 nm)', '🔵', 'litho', 1, 1200, 'Steps the pattern across the board one field at a time. More precise, fewer boards an hour.', { cut: [cut(0.55, 'PAINT', 'CARVE')], lotMult: 0.92, power: 2 }),
  m('krf_scanner', 'KrF scanner (248 nm)', '🟣', 'litho', 2, 2600, 'Deep-UV scanning: patterning defects way down, and a lens that wants a service contract.', { cut: [cut(0.5, 'PAINT', 'CARVE', 'CNC')], upkeep: 40, power: 3 }),
  m('opc_software', 'Optical proximity correction', '🧮', 'litho', 2, 1600, 'Pre-distorts the artwork so it prints straight. Needs a compute farm that bills by the hour.', { cut: [cut(0.75, 'PAINT', 'CARVE')], upkeep: 25, power: 1 }),
  m('pellicle', 'Mask pellicles', '🫧', 'litho', 0, 300, 'A thin film over the mask keeps dust out of focus. Every mask costs a little more.', { cut: [cut(0.8, 'PAINT', 'FINISH')], partsMult: 1.03 }),
  m('argon_immersion', 'ArF immersion litho', '💧', 'litho', 3, 3000, 'A drop of ultrapure water under the lens: finer lines, and watermarks if anyone sneezes.', { cut: [cut(0.5, 'PNP', 'PASTE')], power: 3, upkeep: 60, rampMult: 1.03 }),
  m('double_patterning', 'Double patterning (LELE)', '✌️', 'litho', 4, 3500, 'Litho, etch, litho, etch: half the pitch, twice the passes.', { cut: [cut(0.45, 'PASTE', 'PNP', 'REFLOW')], lotMult: 0.88, upkeep: 30 }),
  m('euv_scanner', 'EUV scanner (13.5 nm)', '☀️', 'litho', 7, 9000, 'Tin droplets zapped into plasma 50,000 times a second, in a machine the size of a bus. Defects melt away; so does the power budget.', { cut: [cut(0.35, 'PCBA'), cut(0.6, 'CASE')], power: 6, upkeep: 300 }),
  m('high_na_euv', 'High-NA EUV', '🌞', 'litho', 8, 12000, 'The next one up: anamorphic optics, half the field, and a delivery that takes seven 747s.', { cut: [cut(0.3, 'MECHA'), cut(0.5, 'PCBA')], power: 8, upkeep: 600, lotMult: 0.93 }),
  m('maskless_ebeam', 'Maskless e-beam writer', '⚡', 'litho', 6, 5000, 'Draws every board directly with electrons. No masks to buy, all the time in the world.', { partsMult: 0.9, cut: [cut(0.7, 'SMART', 'TRACK')], lotMult: 0.85, power: 2 }),
  m('nanoimprint', 'Nanoimprint stamp', '🖨️', 'litho', 5, 3800, 'Stamps the pattern like a waffle iron. Cheap and fast; the stamp collects particles.', { lotMult: 1.08, partsMult: 0.95, cut: [cut(1.25, 'PCBA')] }),

  // ---- etch, deposition & finish ----
  m('plasma_etch', 'Plasma etcher', '🌩️', 'etch', 1, 800, 'Etches away exactly what the mask leaves bare. Exactly, mostly.', { cut: [cut(0.65, 'CNC', 'CARVE')], power: 2, upkeep: 10 }),
  m('wet_bench', 'Wet bench', '🛁', 'etch', 0, 220, 'Tanks of acid and rinse. Cheap; the drag-out ruins the occasional finish.', { cut: [cut(0.7, 'SAND', 'GLUE'), cut(1.15, 'FINISH')], partsMult: 0.97 }),
  m('pvd_sputter', 'PVD sputter coater', '🌀', 'etch', 1, 1100, 'Sprays atoms of metal onto the hardware: no more tarnish, a lot more electricity.', { cut: [cut(0.6, 'FASTEN')], marginMult: 1.04, power: 2 }),
  m('cvd_furnace', 'CVD furnace', '🔥', 'etch', 3, 2200, 'Grows a coating from gas, molecule by molecule. Slow, even, and hot.', { cut: [cut(0.55, 'CONF', 'FINISH')], lotMult: 0.94, power: 3 }),
  m('ald_reactor', 'ALD reactor', '🧬', 'etch', 7, 6000, 'One atomic layer at a time: pinhole-free seals and the patience of a glacier.', { cut: [cut(0.4, 'SEAL', 'CONF', 'POT')], lotMult: 0.9, upkeep: 120 }),
  m('cmp_polisher', 'CMP polisher', '🪩', 'etch', 0, 380, 'Chemical-mechanical polishing: flat to a few nanometres, and it eats pads.', { cut: [cut(0.6, 'SAND', 'FINISH')], partsMult: 1.05, upkeep: 6 }),
  m('electroplating', 'Electroplating line', '🔋', 'etch', 2, 1500, 'Copper, nickel and a little gold on the hardware. Customers love it; the waste-water inspector does not.', { marginMult: 1.08, cut: [cut(1.15, 'FASTEN')], upkeep: 20 }),
  m('ion_implant', 'Ion implanter', '🎯', 'etch', 4, 4200, 'Fires dopant ions into the boards at a million volts. Hardens surfaces; occasionally the electronics.', { cut: [cut(0.6, 'CASE'), cut(1.2, 'SMART')], power: 4 }),
  m('rta_anneal', 'Rapid thermal anneal', '♨️', 'etch', 3, 1800, 'Heats to 1,000 °C and back in seconds. Stress gone; so is a share of the LEDs.', { cut: [cut(0.6, 'REFLOW', 'THT'), cut(1.2, 'LEDBAR')], power: 2 }),
  m('uv_cure', 'UV cure tunnel', '🟪', 'etch', 0, 300, 'Cures the lacquer in seconds instead of overnight. Yellows the light woods a little.', { lotMult: 1.06, cut: [cut(1.12, 'FINISH')], power: 1 }),
  m('powder_coat', 'Powder coat booth', '🎨', 'etch', 5, 2400, 'Electrostatic powder on the trackers: tough as nails, thick as paint.', { cut: [cut(0.6, 'ANOD', 'BATT')], lotMult: 0.96 }),
  m('atomic_polish', 'Atomic layer etch', '🔬', 'etch', 8, 9000, 'Removes one layer of atoms per cycle. Unbelievable finish; unbelievable cycle time.', { cut: [cut(0.4, 'MECHA', 'FINISH')], lotMult: 0.86, upkeep: 400 }),

  // ---- metrology & inspection ----
  m('calipers', 'Digital calipers on every bench', '📐', 'metro', 0, 150, 'Measure twice, cut once. The measuring takes a while.', { classDetect: cls(0.08, 'DIM'), lotMult: 0.98 }),
  m('cd_sem', 'CD-SEM', '🔭', 'metro', 3, 2400, 'Critical-dimension scanning electron microscope: sees the points at 100,000x. Takes boards out of the line to look.', { classDetect: cls(0.15, 'DIM', 'SOLDER'), lotMult: 0.95, upkeep: 30 }),
  m('ellipsometer', 'Spectroscopic ellipsometer', '🌈', 'metro', 1, 900, 'Reads coating thickness from how light bounces. The light bill bounces too.', { classDetect: cls(0.12, 'FINISH', 'COAT'), power: 1, upkeep: 8 }),
  m('overlay_metrology', 'Overlay metrology', '🎯', 'metro', 2, 1400, 'Checks every layer lines up with the one under it.', { classDetect: cls(0.12, 'DIM', 'COMP'), cut: [cut(1.2, 'TESTS')] }),
  m('aoi_ai', 'Deep-learning AOI', '👁️', 'metro', 3, 2000, 'A neural net looks at every joint. Brilliant, until the lighting changes.', { classDetect: cls(0.18, 'SOLDER', 'COMP'), cut: [cut(1.35, 'TESTS')], power: 1 }),
  m('xray_ct', 'X-ray CT', '☢️', 'metro', 4, 3200, 'Sees inside the potting without opening it. Lead shielding and a licence included.', { classDetect: cls(0.2, 'SOLDER', 'BATT', 'SEAL'), upkeep: 50, power: 2 }),
  m('cmm_arm', 'Portable CMM arm', '🦾', 'metro', 0, 420, 'Touch-probes the board flat and square. The operator has to carry it around.', { classDetect: cls(0.1, 'DIM', 'MECH'), staff: 1 }),
  m('spc_charts', 'SPC charts on the wall', '📈', 'metro', 0, 180, 'Western Electric rules on a whiteboard: drift spotted before it becomes scrap. Someone has to keep plotting.', { rampMult: 0.93, wageMult: 1.02 }),
  m('fdc_sensors', 'Fault detection & classification', '📟', 'metro', 2, 1300, 'Sensor traces from every tool, flagged the moment they wander. Needs the MES to say which lot was in.', { rampMult: 0.88, upkeep: 15, needs: 'mes' }),
  m('vision_counter', 'Vision piece counter', '🧿', 'metro', 1, 600, 'Counts the 30 checkers and 5 dice in every box, every time.', { classDetect: cls(0.2, 'COUNT'), power: 1 }),
  m('moisture_net', 'Wireless moisture sensors', '🌡️', 'metro', 1, 500, 'Tags in the lumber stack report how wet each board is. Batteries not included (every month).', { classDetect: cls(0.15, 'WOOD'), upkeep: 6 }),
  m('acoustic_mic', 'Acoustic emission microscope', '🔊', 'metro', 6, 4000, 'Listens to the case for cracks you cannot see. Also hears the forklifts.', { classDetect: cls(0.2, 'SHOCK', 'SEAL'), cut: [cut(1.25, 'TESTS')] }),
  m('quantum_magnet', 'SQUID magnetometer', '🧲', 'metro', 8, 8000, 'Superconducting loops that feel every checker\'s field. Cooled with liquid helium, which costs more than gold some weeks.', { classDetect: cls(0.25, 'MAGNET', 'SENSOR'), upkeep: 250, power: 2 }),

  // ---- test & probe ----
  m('probe_card', 'Wafer prober + probe card', '📍', 'test', 1, 900, 'Needles touch every pad before the board is cut. Probe cards wear and cost.', { classDetect: cls(0.15, 'ELEC', 'COMP'), partsMult: 1.04 }),
  m('ate_tester', 'Automatic test equipment', '🖲️', 'test', 1, 1500, 'A tester the size of a fridge runs 2,000 vectors a second. The fridge draws power like one too.', { detect: 0.08, power: 3, upkeep: 20 }),
  m('flying_probe', 'Flying probe tester', '🪰', 'test', 1, 1100, 'Four needles fly over the board: no fixture to make, not very quick.', { classDetect: cls(0.12, 'SOLDER', 'ELEC'), lotMult: 0.95 }),
  m('burn_in_oven', 'Burn-in ovens', '🍞', 'test', 2, 1300, 'Bakes the weak parts to death before a customer does. Slow, and the bakery bill.', { classDetect: cls(0.18, 'COMP', 'BATT', 'ELEC'), lotMult: 0.94, power: 2 }),
  m('boundary_scan', 'JTAG boundary scan', '🧷', 'test', 1, 700, 'Tests the pins through the chips themselves. Fails the odd good board on a bad pogo pin.', { classDetect: cls(0.12, 'SOLDER'), cut: [cut(1.2, 'TESTS')] }),
  m('rf_chamber', 'Shielded RF chamber', '📶', 'test', 3, 2600, 'A quiet room for radios. Every set queues for the one door.', { classDetect: cls(0.2, 'RF', 'BT', 'GNSS', 'NET'), lotMult: 0.95 }),
  m('golden_sample', 'Golden-sample library', '🥇', 'test', 0, 200, 'A perfect set kept in a cabinet to calibrate against. Somebody did borrow it once.', { cut: [cut(0.7, 'TESTS')], upkeep: 3 }),
  m('guard_band', 'Tight guard-banding', '📏', 'test', 0, 150, 'Test limits pulled in: anything near the edge fails. Fewer escapes, more good sets binned.', { detect: 0.06, cut: [cut(1.6, 'TESTS')] }),
  m('loose_limits', 'Relaxed test limits', '🫠', 'test', 0, 100, 'The limits moved out "temporarily" in 2019. Good sets pass, so do some bad ones.', { detect: -0.06, cut: [cut(0.4, 'TESTS')] }),
  m('hass_chamber', 'HASS screening', '🌪️', 'test', 5, 3000, 'Highly accelerated stress screening: shake and bake every unit. Some good ones crack.', { classDetect: cls(0.22, 'SHOCK', 'SEAL', 'BATT'), cut: [cut(1.3, 'TESTS')], power: 2 }),
  m('parallel_test', 'Multi-site parallel test', '🔀', 'test', 4, 2800, 'Tests eight sets at once on one head. Faster; a bad site fails all eight.', { lotMult: 1.08, cut: [cut(1.25, 'TESTS')] }),
  m('adaptive_test', 'Adaptive test flow', '🧠', 'test', 6, 3600, 'Skips tests a lot keeps passing and adds them back when it drifts. Saves time; needs the MES history.', { lotMult: 1.06, detect: 0.04, needs: 'mes', upkeep: 20 }),
  m('ai_self_play', 'AI self-play arena', '🤖', 'test', 8, 7000, 'The autonomous boards play each other a thousand games before shipping. Server bill attached.', { classDetect: cls(0.25, 'AI', 'MOTION'), upkeep: 300, power: 3 }),

  // ---- automation & material handling ----
  m('roller_conveyor', 'Powered roller conveyor', '🛤️', 'amhs', 0, 300, 'No more carrying boards. Some fall off the corners.', { lotMult: 1.05, cut: [cut(1.08, 'ALL')], power: 1 }),
  m('kanban_cards', 'Kanban cards', '🗂️', 'amhs', 0, 120, 'Pull, not push: parts arrive when used. When a card is lost, so is a morning.', { partsMult: 0.95, lotMult: 0.98 }),
  m('foup_stocker', 'FOUP stocker', '🗄️', 'amhs', 2, 1600, 'Front-opening pods keep half-made sets sealed in a tower between steps. Clean; the tower is slow.', { cut: [cut(0.8, 'ALL')], lotMult: 0.96, power: 1 }),
  m('oht_rail', 'Overhead hoist transport', '🚡', 'amhs', 4, 3600, 'Pods zip along a track on the ceiling, as in every 300 mm fab. A hoist down stops the bay.', { lotMult: 1.12, staff: -1, power: 3, upkeep: 40 }),
  m('efem', 'Equipment front-end module', '🚪', 'amhs', 3, 2000, 'A robot in a clean box loads every tool. Nobody touches the boards; somebody maintains the robot.', { cut: [cut(0.8, 'PCBA', 'SMART')], staff: -1, upkeep: 25 }),
  m('pick_to_light', 'Pick-to-light racks', '💡', 'amhs', 0, 260, 'The bin to pick from lights up. Kitting errors vanish; the lights flicker on a brownout.', { cut: [cut(0.5, 'FASTEN')], power: 1 }),
  m('cobot_cell', 'Cobot work cell', '🦾', 'amhs', 1, 1200, 'A collaborative arm takes a station; the operator teaches it. It never drops a board, it never hurries.', { staff: -1, lotMult: 0.97, upkeep: 12 }),
  m('amr_fleet', 'AMR fleet', '🛺', 'amhs', 2, 2000, 'Autonomous mobile robots map the floor and bring the work. They stop dead for any bag on the floor.', { lotMult: 1.08, staff: -1, upkeep: 30, power: 1 }),
  m('lights_out_cell', 'Lights-out cell', '🌑', 'amhs', 5, 4500, 'Runs all night in the dark. Nobody sees the fault either.', { lotMult: 1.15, staff: -2, rampMult: 1.08, power: 3 }),
  m('dark_factory_ai', 'Dark-factory dispatcher', '🕹️', 'amhs', 7, 7000, 'An AI decides what runs next on every tool. Usually right; confidently so.', { lotMult: 1.12, cut: [cut(1.1, 'ALL')], needs: 'mes', upkeep: 80 }),
  m('tray_feeder', 'Vibratory tray feeders', '📳', 'amhs', 0, 200, 'Shakes the checkers into line for the press. Loud. Very loud.', { lotMult: 1.04, wageMult: 1.03 }),
  m('palletiser', 'Robot palletiser', '🏗️', 'amhs', 1, 900, 'Stacks the boxes for the truck. Crushes the odd corner.', { staff: -1, cut: [cut(1.2, 'PACK')], power: 1 }),
  m('swarm_loader', 'Micro-robot swarm loaders', '🐜', 'amhs', 8, 9000, 'A thousand ant-sized robots carry the pieces. Losing count is a feature.', { lotMult: 1.18, staff: -2, classDetect: cls(-0.1, 'COUNT'), upkeep: 200, power: 2 }),

  // ---- software: ERP, MES, SECS/GEM, BI ----
  m('secs_gem_host', 'SECS/GEM host (HSMS)', '🔌', 'software', 0, 500, 'Talks to the tools over HSMS: S1F13 to say hello, S6F11 when a lot is done, S2F41 to start one. Every MES needs one under it.', { group: 'host', shutdown: 1, upkeep: 5 }),
  m('gem300_host', 'GEM300 host (E40/E87/E90/E94)', '🧾', 'software', 4, 3000, 'The 300 mm extras: process jobs, carriers, substrate tracking, control jobs. Strict about everything.', { group: 'host', shutdown: 2, cut: [cut(0.85, 'ALL')], lotMult: 0.97, upkeep: 30 }),
  m('excel_host', 'Spreadsheet "host"', '📊', 'software', 0, 80, 'Lot numbers typed into a shared workbook. Counts as a host, technically. Somebody always has it open.', { group: 'host', cut: [cut(1.08, 'ALL')] }),
  m('homegrown_mes', 'Home-grown MES', '🏚️', 'software', 0, 600, 'One developer, no documents, works perfectly as long as he never takes a holiday. Tracks lots, routes and holds.', { group: 'mes', needs: 'host', rework: 0.08, rampMult: 0.95, shutdown: 1, upkeep: 15 }),
  m('crit_mes', 'Critical-Manufacturing-grade MES', '🛰️', 'software', 3, 4000, 'A full MES: lot tracking, route enforcement, holds, genealogy. Says exactly HOW every set is being made, right now.', { group: 'mes', needs: 'host', rework: 0.12, rampMult: 0.88, shutdown: 2, upkeep: 60, power: 1 }),
  m('camstar_mes', 'Camstar-style MES', '⭐', 'software', 5, 6000, 'The enterprise MES: electronic batch records, every signature captured. Every signature required, too.', { group: 'mes', needs: 'host', rework: 0.15, rampMult: 0.85, shutdown: 3, lotMult: 0.95, upkeep: 120 }),
  m('sapling_erp', 'SAPling ERP', '🌱', 'software', 1, 1500, 'Says WHAT to make and WHY: orders, inventory, cost, purchasing. Work orders go down to the MES, costs come back up. The consultants stay for a year.', { group: 'erp', needs: 'mes', partsMult: 0.9, marginMult: 1.04, upkeep: 50 }),
  m('oracle_erp', 'Oracle-at-Delphi ERP', '🏛️', 'software', 4, 5000, 'Predicts demand from smoke and entrails. Purchasing has never been cheaper; the licence audit has never been scarier.', { group: 'erp', needs: 'mes', partsMult: 0.85, returnMult: 0.9, upkeep: 160 }),
  m('dynamix_erp', 'Dynamix 366 ERP', '📅', 'software', 2, 2500, 'The one with an extra day in the subscription. Ties finished goods to cost in real time.', { group: 'erp', needs: 'mes', partsMult: 0.92, marginMult: 1.06, upkeep: 70, wageMult: 1.02 }),
  m('power_bye', 'Power BI-ish dashboards', '📉', 'software', 1, 800, 'Reads the MES and ERP databases and turns them into yield, scrap and downtime for managers. Managers then hold meetings about them.', { group: 'bi', needs: 'mes', rampMult: 0.92, lotMult: 0.98, upkeep: 10 }),
  m('blazor_screens', 'Blazor operator screens', '🖥️', 'software', 2, 900, 'Internal web pages in C# instead of JavaScript: every station shows its work instruction and recipe. The operators stop guessing.', { cut: [cut(0.85, 'ALL')], needs: 'mes', upkeep: 10, power: 1 }),
  m('recipe_server', 'Recipe management (S7F)', '📜', 'software', 2, 1100, 'Process programs downloaded to the tools with S7F3, never typed by hand. Nobody can tweak a recipe at 3 am either.', { cut: [cut(0.8, 'ALL')], lotMult: 0.97, needs: 'host' }),
  m('apc_r2r', 'APC run-to-run control', '🔁', 'software', 5, 3500, 'Advanced process control nudges each tool\'s recipe from the last lot\'s measurements.', { rampMult: 0.85, cut: [cut(0.9, 'ALL')], needs: 'mes', upkeep: 40 }),
  m('remote_control', 'Online-Remote control state', '📡', 'software', 1, 400, 'Tools in Online-Remote take S2F41 START from the host, so nobody walks to the panel. In Online-Local they would ignore it; in Remote they cannot be stopped by hand either.', { lotMult: 1.05, shutdown: -1, needs: 'host' }),
  m('t3_tuning', 'T3 and T7 timeouts tuned', '⏱️', 'software', 0, 120, 'Reply timeout T3 at 45 s instead of 10: no more "no reply" alarms, but a hung tool is noticed later.', { shutdown: 1, rampMult: 1.04 }),
  m('yield_mgmt', 'Yield management system', '🎰', 'software', 6, 4000, 'Wafer maps, bin maps, Pareto charts and a data lake to put them in.', { rework: 0.1, classDetect: cls(0.08, 'SOLDER', 'COMP', 'ELEC'), needs: 'mes', upkeep: 60 }),

  // ---- facilities & utilities ----
  m('diesel_genset', 'Diesel generator', '⛽', 'fab', 0, 350, 'Four more ⚡ and a smell the finishing room complains about.', { power: -4, cut: [cut(1.1, 'FINISH')], upkeep: 15 }),
  m('solar_roof', 'Solar roof', '🔆', 'fab', 1, 1200, 'Three ⚡ while the sun shines, and someone up a ladder hosing the pigeons off the panels every week.', { power: -3, upkeep: 12 }),
  m('substation', 'Plant substation', '🏗️', 'fab', 3, 4000, 'A real grid connection: eight ⚡ and a demand charge every week.', { power: -8, upkeep: 60 }),
  m('ups_bank', 'UPS battery bank', '🔋', 'fab', 1, 900, 'Rides through the cloud outages and the dips. Takes power to stay charged.', { shield: ['cloud_outage', 'breakdown'], power: 1 }),
  m('hepa_room', 'ISO 7 cleanroom', '🌬️', 'fab', 1, 1500, 'Filtered air and bunny suits: dust defects fall, suiting up slows everyone.', { cut: [cut(0.7, 'FINISH', 'PCBA', 'PAINT')], lotMult: 0.96, power: 2, upkeep: 20 }),
  m('iso3_room', 'ISO 3 mini-environment', '🧑‍🚀', 'fab', 5, 4500, 'Fewer particles than outer space, in a box round the tools. A box that needs constant air.', { cut: [cut(0.5, 'PCBA', 'SMART', 'TRACK', 'MECHA')], power: 4, upkeep: 90 }),
  m('upw_plant', 'Ultrapure water plant', '🚰', 'fab', 3, 2200, 'Water so pure it dissolves the pipes, a little. Rinses leave nothing behind.', { cut: [cut(0.7, 'PCBA', 'CASE')], power: 2, upkeep: 25 }),
  m('esd_grid', 'ESD grounding grid', '⚡', 'fab', 1, 700, 'Every bench, chair and person grounded. Fleece is banned. People are cold.', { shield: ['esd_outbreak'], cut: [cut(0.85, 'PCBA')], wageMult: 1.03 }),
  m('firewall', 'OT network firewall', '🧱', 'fab', 1, 800, 'Splits the tools\' network from the office one. No hack gets in; neither do the updates, quickly.', { shield: ['ai_hack', 'friday_deploy'], rampMult: 1.03 }),
  m('chiller_loop', 'Process chiller loop', '❄️', 'fab', 2, 1400, 'Holds every tool at 21.0 °C. The compressors are the loudest thing in the building.', { rampMult: 0.92, power: 2 }),
  m('scrubber', 'Exhaust scrubber', '🌫️', 'fab', 2, 1000, 'Cleans the fumes before the neighbours notice. Plating and etch run without a permit scare.', { shield: ['consultants'], cut: [cut(0.9, 'FINISH')], upkeep: 15 }),
  m('bulk_gas', 'Bulk gas yard', '🧪', 'fab', 4, 2600, 'Nitrogen by the tanker, not the bottle: cheaper per set, and a big tank to inspect.', { partsMult: 0.93, upkeep: 30, shield: ['part_shortage'] }),
  m('vibration_slab', 'Isolated waffle slab', '🧇', 'fab', 6, 5000, 'A concrete floor on its own foundations, so a truck outside never blurs a measurement. Nothing on it can ever be moved quickly again.', { classDetect: cls(0.08, 'DIM', 'MOTION', 'SENSOR'), cut: [cut(0.85, 'MECHA')], lotMult: 0.98 }),

  // ---- experimental ----
  m('quantum_scheduler', 'Quantum annealing scheduler', '⚛️', 'scifi', 7, 9000, 'Finds the best order to run every set by trying all of them at once. Needs to be colder than space.', { lotMult: 1.2, power: 5, upkeep: 200 }),
  m('fusion_reactor', 'Desktop fusion reactor', '🌟', 'scifi', 8, 15000, 'Twenty ⚡ from a teacup of seawater. Insurance is less impressed.', { power: -20, upkeep: 400, returnMult: 1.1 }),
  m('nanite_polish', 'Nanite polishing swarm', '🦠', 'scifi', 8, 11000, 'Microscopic robots polish every surface to a mirror. Some get packed and shipped with the set.', { cut: [cut(0.3, 'FINISH', 'SAND', 'CASE')], classDetect: cls(-0.08, 'PACK'), upkeep: 150 }),
  m('tachyon_probe', 'Tachyon inspection probe', '🌀', 'scifi', 9, 20000, 'Detects the fault before it happens. Occasionally fails a set for something it will do next year.', { detect: 0.15, cut: [cut(1.8, 'TESTS')], power: 4 }),
  m('time_kiln', 'Time-dilation kiln', '⏳', 'scifi', 7, 7000, 'A month of drying in a second, inside a bubble of slow time. Operators come out a little older.', { cut: [cut(0.3, 'KILN', 'GLUE')], lotMult: 1.05, wageMult: 1.1 }),
  m('replicator', 'Matter replicator', '🍵', 'scifi', 9, 25000, 'Parts made from the energy grid instead of bought. Tea, Earl Grey, hot, also available.', { partsMult: 0.5, power: 10, cut: [cut(1.15, 'ALL')] }),
  m('positronic_foreman', 'Positronic foreman', '🧑‍🔧', 'scifi', 8, 10000, 'An android line lead who follows three laws and the work instructions. It notices you did not.', { cut: [cut(0.75, 'ALL')], staff: -2, wageMult: 1.08, upkeep: 100 }),
  m('warp_conveyor', 'Warp-field conveyor', '🌌', 'scifi', 9, 18000, 'Moves sets between stations without crossing the space between. Arrival orientation not guaranteed.', { lotMult: 1.3, cut: [cut(1.25, 'ASSY', 'PACK')], power: 8 }),
  m('dyson_ppa', 'Dyson swarm power deal', '☀️', 'scifi', 9, 30000, 'A power purchase agreement with a star. Forty ⚡; the paperwork travels at light speed.', { power: -40, upkeep: 800 }),
  m('hive_mind', 'Operator hive mind', '🐝', 'scifi', 7, 8000, 'Every operator knows what every other one learned. Also everything they had for lunch.', { rework: 0.2, rampMult: 0.85, wageMult: 1.12 }),
  m('cryo_sleep', 'Cryo-sleep shift pods', '🧊', 'scifi', 6, 6000, 'The night shift sleeps between sets. Rested, cheap, and sluggish for the first hour.', { wageMult: 0.85, lotMult: 0.95, power: 3 }),
  m('probability_drive', 'Improbability drive', '🫖', 'scifi', 9, 22000, 'Makes the unlikely likely: the shutdown limit goes up, and so does everything else that is unlikely.', { shutdown: 5, cut: [cut(1.2, 'ALL')], returnMult: 0.8 }),
  m('antigrav_jig', 'Anti-gravity assembly jig', '🪐', 'scifi', 8, 9000, 'Holds every piece exactly where it goes, in mid-air. The checkers drift off sometimes.', { cut: [cut(0.4, 'ASSY', 'GANTRY', 'MAGNET')], classDetect: cls(-0.1, 'COUNT'), power: 4 }),
];

export const MODULE: Record<ModuleId, LineModule> = Object.fromEntries(MODULES.map((x) => [x.id, x]));
