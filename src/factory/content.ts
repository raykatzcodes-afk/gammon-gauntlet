// What the factory is made of: the products it can build, the stations on the
// line, the defects each one can cause, what each test station can catch, the
// permanent upgrades bought between runs and the kaizen cards offered during a
// run. Pure data; the rules that use it are in sim.ts.
//
// The line is a catalogue of stations in process order. A run builds one
// product; its route is every station of that product's tier or lower that
// either comes with the product (no price) or has been bought (has a price).
// Higher tiers add build steps, and every build step can cause defects of a
// class (SOLDER, RF, SEAL...). Only a test station that covers a class can
// catch it: a class with no test on the route goes straight to customers.

// ---- products ----------------------------------------------------------------

import type { ModuleFx } from './modules.ts';

export type ProductId = 'classic' | 'smart' | 'tracker' | 'milspec' | 'autonomous';

export interface Product {
  id: ProductId;
  tier: number;
  name: string;
  icon: string;
  blurb: string;
  /** Profit per set shipped. */
  margin: number;
  /** Warranty cost of a defective set a customer sends back. */
  returnCost: number;
  /** One-off cost to tool the line up for it (0 = you start with it). */
  unlockCost: number;
}

export const PRODUCTS: readonly Product[] = [
  {
    id: 'classic', tier: 0, name: 'Classic hardwood set', icon: '🎲', margin: 25, returnCost: 40, unlockCost: 0,
    blurb: 'Walnut board, inlaid points, 30 checkers, dice, cube and cups.',
  },
  {
    id: 'smart', tier: 1, name: 'Smart LED set', icon: '💡', margin: 60, returnCost: 100, unlockCost: 15000,
    blurb: 'A PCBA under the board lights legal moves on 24 LED points and talks Bluetooth to an app.',
  },
  {
    id: 'tracker', tier: 2, name: 'Tracked travel set', icon: '📡', margin: 120, returnCost: 220, unlockCost: 200000,
    blurb: 'Adds a GNSS + LTE-M tracker, battery pack and eSIM: find your set anywhere, geofence alerts.',
  },
  {
    id: 'milspec', tier: 3, name: 'Mil-spec sealed set', icon: '🛡️', margin: 240, returnCost: 480, unlockCost: 1200000,
    blurb: 'Machined, hard-anodised IP67 case, potted electronics, encrypted tracker. Survives a drop from a Humvee.',
  },
  {
    id: 'autonomous', tier: 4, name: 'Autonomous magnetic set', icon: '🧲', margin: 450, returnCost: 900, unlockCost: 5000000,
    blurb: 'Magnetic checkers moved by an XY gantry under the board, Hall sensors, a dice camera and an AI opponent.',
  },
];

export const PRODUCT: Record<ProductId, Product> = Object.fromEntries(PRODUCTS.map((p) => [p.id, p])) as Record<ProductId, Product>;
export const PRODUCT_IDS = PRODUCTS.map((p) => p.id);

// ---- defect classes: what kind of fault, and so which tests can see it -------

export type DefectClass =
  | 'WOOD' | 'DIM' | 'FINISH' | 'MECH' | 'COUNT' | 'PACK'
  | 'SOLDER' | 'COMP' | 'ELEC' | 'FW' | 'LED' | 'BT' | 'RF'
  | 'GNSS' | 'NET' | 'BATT'
  | 'COAT' | 'SEAL' | 'SHOCK' | 'SEC'
  | 'MAGNET' | 'MOTION' | 'SENSOR' | 'AI'
  | 'CHIP';

export const CLASS_LABEL: Record<DefectClass, string> = {
  WOOD: 'Board stock', DIM: 'Dimensions', FINISH: 'Finish', MECH: 'Mechanical', COUNT: 'Piece count', PACK: 'Packing & label',
  SOLDER: 'Solder joints', COMP: 'Components', ELEC: 'Electrical', FW: 'Firmware', LED: 'LEDs', BT: 'Bluetooth', RF: 'RF',
  GNSS: 'GNSS', NET: 'Cellular', BATT: 'Battery',
  COAT: 'Coatings', SEAL: 'Sealing (IP67)', SHOCK: 'Shock & vibration', SEC: 'Crypto keys',
  MAGNET: 'Magnets', MOTION: 'Gantry motion', SENSOR: 'Sensors', AI: 'AI',
  CHIP: 'Silicon (own chips)',
};

/** Faults inside the electronics: once they are potted, rework rarely saves the set. */
export const POTTED_CLASSES: readonly DefectClass[] = ['SOLDER', 'COMP', 'ELEC', 'LED', 'BT', 'RF', 'GNSS', 'BATT'];

// ---- stations ----------------------------------------------------------------

export type StationId = string;

export type Area = 'FAB' | 'WOOD' | 'PCBA' | 'SMART' | 'TRACK' | 'CASE' | 'MECHA' | 'ASSY' | 'SEAL' | 'ENV' | 'FINAL' | 'PACK';

export const AREA_LABEL: Record<Area, string> = {
  FAB: 'Wafer fab', WOOD: 'Board shop', PCBA: 'SMT / PCBA', SMART: 'Smart board', TRACK: 'Tracker', CASE: 'Rugged case', MECHA: 'Mechatronics',
  ASSY: 'Assembly', SEAL: 'Sealing', ENV: 'Environmental lab', FINAL: 'Final test', PACK: 'Pack & ship',
};

/** A measured value a test station shows for each set, with its limits. */
export interface Reading {
  name: string;
  unit: string;
  lo: number | null;
  hi: number | null;
  /** Typical value and spread of a good unit. */
  nom: number;
  sd: number;
  /** Decimal places shown. */
  dp: number;
}

export interface Station {
  id: StationId;
  name: string;
  icon: string;
  area: Area;
  /** Lowest product tier whose route includes it. */
  tier: number;
  /** process: builds the set and may add a defect. test: may catch defects (and false-fail good sets). aid: makes other stations better. */
  kind: 'process' | 'test' | 'aid';
  /** What happens to a set here. */
  does: string;
  /** Install cost; absent = the station comes with its product. */
  price?: number;
  /** process: chance of a defect on lot 1, before upgrades. test: chance of failing a good set. aid: 0. */
  baseDefect: number;
  /** Defect codes this station can record. A test station's only code is its false fail. */
  defects: { code: string; label: string; cls?: DefectClass }[];
  /** test: chance of catching a defect, by class. */
  covers?: Partial<Record<DefectClass, number>>;
  /** test: the values it measures. */
  readings?: Reading[];
  /** aid: the stations it helps, and the factor on their defect rates. */
  aids?: { stations: StationId[]; mult: number };
  /** Electronics are sealed in from here on (see POTTED_CLASSES). */
  seals?: boolean;
  /** Parts and consumables used here, in dollars per set started (the board stock itself is the material's cost). */
  cost?: number;
  /** What the parts are, for the cost breakdown. */
  parts?: string;
  /** Only on the route when the board is made of one of these (absent = every material). */
  materials?: readonly MaterialId[];
  /** What it does for the whole line while it is on it (a process step you buy: a dearer set, fewer returns, cuts elsewhere). */
  fx?: ModuleFx;
  /** For sale only once this station is bought (the wafer fab opens one step at a time). */
  after?: StationId;
}

type Defs = [code: string, label: string, cls: DefectClass][];

/**
 * Station prices below are in classic-line dollars; equipment for a higher
 * tier costs this many times more, in step with what that tier earns.
 */
export const TIER_PRICE = [1, 3, 10, 30, 150] as const;

const proc = (id: string, name: string, icon: string, area: Area, tier: number, baseDefect: number, does: string, defs: Defs, extra: Partial<Station> = {}): Station => ({
  id, name, icon, area, tier, kind: 'process', does, baseDefect, defects: defs.map(([code, label, cls]) => ({ code, label, cls })), ...extra,
  // A process step you buy (one that does not come with the product) is priced like any station.
  price: extra.price === undefined ? undefined : extra.price * TIER_PRICE[tier],
});

const r = (name: string, unit: string, lo: number | null, hi: number | null, nom: number, sd: number, dp = 1): Reading => ({ name, unit, lo, hi, nom, sd, dp });

const test = (
  id: string, name: string, icon: string, area: Area, tier: number, price: number | undefined, does: string,
  covers: Partial<Record<DefectClass, number>>, readings: Reading[], falseFail = 0.005,
): Station => ({
  id, name, icon, area, tier, kind: 'test', does, price: price === undefined ? undefined : price * TIER_PRICE[tier], baseDefect: falseFail, covers, readings,
  defects: [{ code: id === 'TEST' ? 'FIXTURE_FALSE_FAIL' : `FALSE_FAIL_${id}`, label: id === 'TEST' ? 'Fixture false fail' : `${name}: false fail` }],
});

const aid = (id: string, name: string, icon: string, area: Area, tier: number, price: number, does: string, stations: StationId[], mult: number): Station => ({
  id, name, icon, area, tier, kind: 'aid', does, price: price * TIER_PRICE[tier], baseDefect: 0, defects: [], aids: { stations, mult },
});

/** A wafer-fab step: optional, opens once the step before it is bought, and makes chips for pick and place. */
const fab = (id: string, name: string, icon: string, after: string | undefined, price: number, baseDefect: number, does: string, defs: Defs, cost: number, parts: string): Station =>
  // Before the fab is whole, each step sells its spare output (poly to solar makers, test wafers, foundry time): +1% a set.
  proc(id, name, icon, 'FAB', 1, baseDefect, does, defs, { price, cost, parts, after, fx: { marginMult: 1.01 } });

/** Every station, in process order. */
export const STATIONS: readonly Station[] = [
  // Wafer fab: an optional branch that opens with the first circuit board (the smart LED set). Sand in, chips out to
  // pick and place. Each step opens the next; with the whole chain on the line the plant has its own silicon (OWN_SILICON).
  // The eight stages of making a chip, in order: wafer manufacturing, oxidation, photolithography, etching, deposition
  // and ion implantation, metal wiring, electrical die sorting, packaging. (The fab's price in all is unchanged since
  // it had 13 stations: the steps it gained on 2026-12-20 took their share from their neighbours.)
  // 1. Wafer manufacturing: sand melted to pure silicon, pulled into an ingot, sliced thin, polished.
  fab('POLYSI', 'Sand to polysilicon', '🏖️', undefined, 900, 0.0015,
    'Melts quartz sand in an arc furnace into liquid silicon, then purifies it to 99.9999999% (nine nines) polysilicon', [
      ['METAL_CONTAM', 'Metal contamination in the poly', 'CHIP']], 0.3, 'quartz sand, trichlorosilane'),
  fab('INGOT', 'Czochralski crystal puller', '🔮', 'POLYSI', 1500, 0.0015,
    'Dips a seed crystal into molten silicon at 1,414 °C and pulls a single-crystal ingot out over two days, turning slowly. A wider ingot means bigger wafers and more chips from each', [
      ['DISLOCATION', 'Dislocated ingot', 'CHIP']], 0.3, 'crucible, argon'),
  fab('WAFER', 'Wafer saw & polish', '💿', 'INGOT', 1200, 0.002,
    'A diamond wire saw slices the ingot into thin wafers about 1 mm thick; lapping and CMP polish away the saw marks until the surface is mirror-flat', [
      ['WAFER_BOW', 'Bowed wafer', 'CHIP'], ['EDGE_CHIP', 'Chipped wafer edge', 'CHIP']], 0.2, 'diamond wire, slurry'),
  // 2. Oxidation.
  fab('OXIDE', 'Oxidation furnace', '🌋', 'WAFER', 1000, 0.0012,
    'Heat: oxygen or water vapour at 1,000 °C grows an even oxide film (SiO₂) that protects the surface and stops current leaking between circuits', [
      ['THIN_OXIDE', 'Oxide too thin', 'CHIP']], 0.15, 'furnace energy, oxygen, steam'),
  // 3. Photolithography: the design on a glass photomask, printed through light onto photoresist, developed, inspected.
  fab('MASK', 'Photomask shop', '🎞️', 'OXIDE', 900, 0.001,
    'Writes the computer-designed circuit pattern onto a glass photomask with an electron beam: the negative every wafer is printed from', [
      ['MASK_DEFECT', 'Defect written into the photomask', 'CHIP']], 0.15, 'quartz mask blanks, pellicles'),
  fab('RESIST', 'Photoresist coat track', '🌀', 'MASK', 800, 0.0012,
    'Spins a light-sensitive photoresist layer onto the wafer at 3,000 rpm and soft-bakes it', [
      ['RESIST_STRIATION', 'Streaky resist', 'CHIP']], 0.25, 'photoresist'),
  fab('EXPOSE', 'Lithography scanner', '🔦', 'RESIST', 4300, 0.002,
    'Exposes the wafer surface, like printing a photo from film: deep-UV light through the photomask prints the circuit pattern into the resist, die by die', [
      ['OVERLAY', 'Overlay error', 'CHIP'], ['DEFOCUS', 'Out-of-focus pattern', 'CHIP']], 0.3, 'laser gas, lens upkeep'),
  fab('DEVELOP', 'Develop & hard bake', '🧴', 'EXPOSE', 500, 0.0012,
    'Develops the exposed resist away, leaving the pattern standing, then hard-bakes it', [
      ['RESIST_SCUM', 'Resist scum left in the pattern', 'CHIP']], 0.15, 'developer'),
  { ...test('ADI', 'After-develop inspection', '🧐', 'FAB', 1, 600, 'Inspects the developed pattern before it is etched in for good: line width and overlay on every wafer, and a bad one goes back to be re-coated',
    { CHIP: 0.35 }, [r('Line width', 'nm', 86, 94, 90, 1.4, 1), r('Overlay', 'nm', null, 6, 2.4, 1.1, 1)], 0.003), after: 'DEVELOP' },
  // 4. Etching: dry (gas and plasma), then wet (liquid chemicals).
  fab('ETCH', 'Plasma etcher (dry etch)', '⚡', 'ADI', 1700, 0.002,
    'Dry etching: a gas plasma cuts the pattern straight down into the oxide wherever the resist is gone, so only the circuit pattern remains', [
      ['UNDER_ETCH', 'Under-etched trench', 'CHIP'], ['MICROLOADING', 'Uneven etch across the wafer', 'CHIP']], 0.25, 'etch gases'),
  fab('WETETCH', 'Wet etch & strip bench', '🫧', 'ETCH', 600, 0.0012,
    'Wet etching: baths of liquid chemicals dissolve what the plasma left, strip the used resist and rinse the wafer clean for the next layer', [
      ['UNDERCUT', 'Undercut pattern edge', 'CHIP']], 0.15, 'acids, solvents, ultra-pure water'),
  // 5. Deposition and ion implantation (lithography and etching repeat for every layer).
  fab('DEPO', 'Deposition furnace (CVD)', '🌡️', 'WETETCH', 1600, 0.0012,
    'Heat again: chemical vapour deposition coats the patterned wafer with ultra-thin insulating films, a few atoms at a time, layer after layer', [
      ['FILM_PARTICLE', 'Particle in the film', 'CHIP']], 0.2, 'silane, nitride precursors'),
  fab('IMPLANT', 'Ion implanter', '🎯', 'DEPO', 2800, 0.0015,
    'Fires impurities (boron and phosphorus ions) into the silicon to make it conduct where the transistors need it, then anneals the damage out', [
      ['DOSE_OFF', 'Dopant dose off target', 'CHIP']], 0.25, 'dopant gases'),
  // 6. Metal wiring.
  fab('METAL', 'Metal wiring', '🧶', 'IMPLANT', 1900, 0.0015,
    'Deposits thin layers of aluminium, titanium and tungsten along the circuit pattern: the paths the electrical signals take between billions of transistors', [
      ['VIA_OPEN', 'Open via between layers', 'CHIP'], ['ELECTROMIGRATION', 'Thin wire that will fail in the field', 'CHIP']], 0.3, 'aluminium, titanium, tungsten targets'),
  // 7. Electrical die sorting.
  { ...test('EDS', 'Electrical die sorting', '🔬', 'FAB', 1, 1500, 'A prober touches every chip on the wafer, sorts out the defective ones and measures the yield: the share of chips that work',
    { CHIP: 0.8 }, [r('Die yield', '%', 85, null, 93, 2.5, 0), r('Leakage', 'nA', null, 50, 18, 8, 0)], 0.004), after: 'METAL' },
  // 8. Packaging: diced, placed on a substrate, wire-bonded, moulded and labelled, final-tested.
  fab('DIESAW', 'Dicing saw', '🔪', 'EDS', 500, 0.0012,
    'A diamond blade cuts the finished wafer along its scribe lines into individual chips', [
      ['DIE_CRACK', 'Cracked die', 'CHIP']], 0.1, 'dicing blades, tape'),
  fab('ATTACH', 'Die attach', '📍', 'DIESAW', 400, 0.001,
    'Picks each good chip off the tape and places it on its substrate (a small PCB or lead frame) in a dot of epoxy', [
      ['DIE_TILT', 'Tilted die', 'CHIP']], 0.15, 'substrates, die-attach epoxy'),
  fab('BOND', 'Wire bonder', '🪡', 'ATTACH', 600, 0.0015,
    'Stitches each chip to its substrate with gold wire thinner than a hair, a dozen bonds a second', [
      ['WIRE_LIFT', 'Lifted bond wire', 'CHIP']], 0.2, 'gold wire'),
  fab('PACKAGE', 'Moulding & marking', '🧩', 'BOND', 500, 0.0012,
    'Moulds black epoxy round the chip and its wires, then laser-marks the part number and lot code on top: the label', [
      ['MOULD_VOID', 'Void in the moulding', 'CHIP']], 0.15, 'mould compound'),
  { ...test('FT', 'Final test', '✅', 'FAB', 1, 600, 'Tests every packaged chip hot and cold on a handler before it goes to pick and place: the last gate of the fab',
    { CHIP: 0.6 }, [r('Speed', 'MHz', 96, null, 104, 3, 0), r('Idle current', 'µA', null, 20, 9, 3, 1)], 0.003), after: 'PACKAGE' },
  { ...aid('FABCLEAN', 'ISO 3 fab cleanroom', '🧑‍🔬', 'FAB', 1, 2500, 'Bunny suits, air showers and laminar flow round the lithography bay: a speck of dust kills a die',
    ['MASK', 'RESIST', 'EXPOSE', 'DEVELOP', 'ETCH', 'WETETCH', 'DEPO', 'METAL'], 0.6), after: 'RESIST' },
  // Board shop: the classic set's wooden board.
  proc('SOURCE', 'Board stock', '🪵', 'WOOD', 0, 0.012, 'Receive and inspect the board stock: walnut boards, resin, billet or stone', [
    ['WARPED_STOCK', 'Warped stock', 'WOOD'], ['CRACKED_BLANK', 'Cracked blank', 'WOOD']]),
  test('MOIST', 'Moisture meter', '💧', 'WOOD', 0, 500, 'Pin-meter every blank: kiln-dried stock only', { WOOD: 0.55 },
    [r('Moisture', '%', 6, 9, 7.5, 0.5)], 0.003),
  // The stock becomes a board blank a different way for each material.
  test('GRADE', 'Lumber grading camera', '🪵', 'WOOD', 0, 600, 'A camera grades every board for knots, checks and sapwood before it is cut', { WOOD: 0.5 },
    [r('Knots', '', null, 3, 0.8, 0.7, 0), r('Grade', '', 2, null, 2.6, 0.3)], 0.006),
  aid('ACCLIM', 'Acclimatisation store', '🌡️', 'WOOD', 0, 700, 'Boards rest a week at shop humidity before anyone cuts them', ['KILN', 'GLUE', 'CNC'], 0.75),
  proc('KILN', 'Kiln drying', '🔥', 'WOOD', 0, 0.004, 'Dry the walnut to 7% moisture', [['CASE_HARDEN', 'Case-hardened board', 'WOOD']],
    { cost: 0.4, parts: 'kiln energy', materials: ['wood', 'bamboo', 'mahogany'] }),
  proc('GLUE', 'Panel glue-up', '🪢', 'WOOD', 0, 0.005, 'Edge-glue and clamp the board panels', [['GLUE_LINE', 'Open glue line', 'WOOD']],
    { cost: 0.3, parts: 'PVA glue', materials: ['wood', 'bamboo', 'mahogany'] }),
  proc('RESIN', 'Polymer compounding', '🧪', 'WOOD', 0, 0.007, 'Melt-blend ABS pellets with pigment and UV stabiliser', [
    ['RESIN_CONTAM', 'Contaminated resin', 'WOOD'], ['COLOUR_OFF', 'Colour off-shade', 'FINISH']], { cost: 0.8, parts: 'pigment, UV stabiliser', materials: ['plastic'] }),
  proc('MOULD', 'Injection moulding', '🏭', 'WOOD', 0, 0.008, 'Mould the board halves in a 2-cavity tool', [
    ['SHORT_SHOT', 'Short shot', 'DIM'], ['SINK_MARK', 'Sink marks', 'FINISH']], { cost: 0.6, parts: 'press time, tool wear', materials: ['plastic'] }),
  proc('BILLET', 'Billet saw', '🪚', 'WOOD', 0, 0.006, 'Saw the 6061 billet into case plates and stress-relieve them', [
    ['POROSITY', 'Billet porosity', 'WOOD'], ['PLATE_BOW', 'Bowed plate', 'DIM']], { cost: 1, parts: 'saw blades, furnace', materials: ['metal'] }),
  proc('SLAB', 'Stone slabbing', '🪨', 'WOOD', 0, 0.01, 'Wire-saw the malachite and onyx, then lap the slabs flat', [
    ['FISSURE', 'Hidden fissure', 'WOOD'], ['SLAB_CHIP', 'Chipped slab', 'FINISH']], { cost: 6, parts: 'diamond wire, lapping grit', materials: ['gemstone'] }),
  proc('LAYUP', 'Prepreg layup', '🧵', 'WOOD', 0, 0.012, 'Lay up the carbon prepreg plies and cure them under vacuum', [
    ['DELAMINATION', 'Delaminated plies', 'WOOD'], ['RESIN_STARVED', 'Dry, resin-starved patch', 'FINISH']], { cost: 5, parts: 'vacuum bags, release film, cure energy', materials: ['carbon'] }),
  proc('PLANE', 'Planer & jointer', '🪓', 'WOOD', 0, 0.004, 'Face, joint and thickness every panel before it reaches the router: the router no longer fights a bowed board', [
    ['SNIPE', 'Planer snipe', 'DIM']], { price: 900, cost: 0.2, parts: 'planer knives', fx: { cut: [{ stations: ['CNC', 'CARVE'], mult: 0.7 }] } }),
  aid('DUST', 'Dust extraction', '🌪️', 'WOOD', 0, 800, 'Ducted extraction at every machine: no dust in the finish, no cough in the shop', ['CNC', 'CARVE', 'SAND', 'FINISH'], 0.82),
  proc('CNC', 'CNC routing', '⚙️', 'WOOD', 0, 0.02, 'Mill the board panels, the playing field and the hinge pockets', [
    ['OUT_OF_TOLERANCE', 'Out of tolerance', 'DIM'], ['TOOL_CHATTER', 'Tool chatter', 'FINISH']], { cost: 0.3, parts: 'cutters' }),
  test('CMM', 'Coordinate measuring machine', '📐', 'WOOD', 0, 1200, 'Probe flatness, pocket depth and hinge bores', { DIM: 0.75 },
    [r('Flatness', 'mm', null, 0.3, 0.12, 0.05, 2), r('Pocket depth', 'mm', 5.9, 6.1, 6, 0.03, 2)], 0.004),
  proc('CARVE', 'Carving', '🪚', 'WOOD', 0, 0.024, 'Carve the 24 points and set the contrasting inlay', [
    ['INLAY_GAP', 'Inlay gap', 'FINISH'], ['TEAR_OUT', 'Tear-out', 'WOOD']], { cost: 0.9, parts: 'inlay veneer' }),
  test('INLAYV', 'Laser inlay gauge', '📏', 'WOOD', 0, 900, 'A laser profile scans every inlay line for gaps and lifts', { FINISH: 0.35, DIM: 0.35 },
    [r('Inlay gap', 'mm', null, 0.15, 0.05, 0.03, 2)], 0.005),
  proc('SAND', 'Sanding', '🧽', 'WOOD', 0, 0.004, 'Sand to 320 grit and tack off the dust', [['SAND_THROUGH', 'Sanded through the veneer', 'FINISH']],
    { cost: 0.3, parts: 'abrasives', materials: ['wood', 'bamboo', 'mahogany', 'metal', 'gemstone', 'carbon'] }),
  proc('PAINT', 'Point painting', '🖌️', 'WOOD', 0, 0.006, 'Mask and spray the 24 points in two colours', [
    ['PAINT_BLEED', 'Paint bled under the mask', 'FINISH'], ['WRONG_COLOUR', 'Points in the wrong colour', 'FINISH']], { cost: 0.8, parts: 'paint, masking film' }),
  aid('CLEANRM', 'Clean spray room', '🌬️', 'WOOD', 0, 900, 'Filtered, positive-pressure booth for finishing', ['FINISH', 'PAINT'], 0.6),
  aid('CURE', 'Climate cure room', '🌡️', 'WOOD', 0, 1000, 'Lacquer cures at 21 °C and 45% humidity, whatever the weather does', ['FINISH', 'PAINT'], 0.7),
  proc('FINISH', 'Finishing', '🎨', 'WOOD', 0, 0.016, 'Stain and lacquer the board (anodise or polish for metal and stone)', [
    ['FINISH_RUN', 'Lacquer run', 'FINISH'], ['DUST_NIB', 'Dust in finish', 'FINISH']], { cost: 1.2, parts: 'stain, lacquer' }),
  proc('PATINA', 'Hand patina & burnish', '🧴', 'WOOD', 0, 0.006, 'A finisher rubs in a patina and burnishes the edges by hand: an heirloom look buyers pay for', [
    ['PATINA_BLOTCH', 'Blotchy patina', 'FINISH']], { price: 1400, cost: 0.8, parts: 'patina, wax, cloths', fx: { marginMult: 1.04, lotMult: 0.98 } }),
  proc('BRAND', 'Hot-stamp branding', '🔥', 'WOOD', 0, 0.004, 'A heated brass die stamps the maker\u2019s mark inside the lid', [
    ['BRAND_SMEAR', 'Smeared brand', 'FINISH']], { price: 1100, cost: 0.2, parts: 'die heat', fx: { marginMult: 1.02 } }),
  test('VISION', 'Finish vision system', '📷', 'WOOD', 0, 1500, 'Line-scan camera grades the lacquer and the inlay', { FINISH: 0.7, WOOD: 0.3 },
    [r('Gloss', 'GU', 80, null, 88, 2.5, 0), r('Blemishes', '', null, 2, 0.4, 0.5, 0)], 0.006),

  // The pieces and the hardware, made or bought in alongside the board.
  test('GLOSS', 'Gloss & adhesion check', '✨', 'WOOD', 0, 700, 'Gloss meter on every board, cross-hatch tape test on a sample', { FINISH: 0.45 },
    [r('Gloss', 'GU', 80, null, 88, 3, 0), r('Adhesion', 'class', null, 1, 0.3, 0.4, 0)], 0.004),
  proc('CHECKERS', 'Checker moulding', '⚪', 'WOOD', 0, 0.006, 'Mould and polish the 30 checkers in two colours', [
    ['CHIPPED_CHECKER', 'Chipped checker', 'FINISH'], ['CHECKER_SHORT', 'Checker set short', 'COUNT']], { cost: 2.4, parts: '30 checkers' }),
  proc('DICE', 'Dice & cube', '🎲', 'WOOD', 0, 0.004, 'Tumble the 4 dice and the doubling cube, fill the pips', [
    ['LOADED_DIE', 'Unbalanced die', 'DIM'], ['PIP_MISS', 'Pip not filled', 'FINISH']], { cost: 0.9, parts: '4 dice, doubling cube' }),
  test('DICEBAL', 'Dice float test', '🧂', 'WOOD', 0, 600, 'Every die floats in salt water and is spun: a loaded die always shows the same face', { DIM: 0.35 },
    [r('Bias', '%', null, 2, 0.6, 0.5)], 0.003),
  proc('FASTEN', 'Hardware kitting', '🔩', 'WOOD', 0, 0.004, 'Kit the hinges, latch and 8 brass screws for each set', [
    ['WRONG_SCREW', 'Wrong screw in the kit', 'MECH'], ['LATCH_MISSING', 'Latch missing from the kit', 'COUNT']], { cost: 1.6, parts: 'hinges, latch, screws' }),
  proc('FELT', 'Felt & cups', '🟩', 'WOOD', 0, 0.004, 'Line the case with felt and make the 2 dice cups', [
    ['FELT_BUBBLE', 'Felt bubble', 'FINISH'], ['CUP_MISSING', 'Dice cup missing', 'COUNT']], { cost: 0.7, parts: 'felt, leather cups' }),

  // SMT / PCBA: the electronics under the smart board.
  aid('ESD', 'ESD-safe floor', '🧤', 'PCBA', 1, 1800, 'Conductive floor, ionisers and wrist-strap checkers', ['KIT', 'PASTE', 'PNP', 'REFLOW', 'THT', 'DEPANEL', 'FLASH'], 0.8),
  aid('DRYBOX', 'MSL dry cabinets', '🗄️', 'PCBA', 1, 1000, 'Moisture-sensitive parts stored at <5% RH', ['KIT', 'REFLOW'], 0.7),
  proc('KIT', 'Kitting', '🧾', 'PCBA', 1, 0.003, 'Kit reels and trays for the build, verify part numbers', [
    ['WRONG_REEL', 'Wrong reel loaded', 'COMP'], ['MSL_EXPOSED', 'Moisture-exposed part', 'SOLDER']]),
  aid('STENCILC', 'Automatic stencil cleaner', '🧻', 'PCBA', 1, 1000, 'Wipes and vacuums the stencil every few prints: no clogged apertures', ['PASTE'], 0.7),
  proc('PASTE', 'Solder paste print', '🖨️', 'PCBA', 1, 0.006, 'Stencil-print lead-free paste onto the panel', [
    ['INSUFFICIENT_PASTE', 'Insufficient paste', 'SOLDER'], ['PASTE_BRIDGE', 'Paste bridge', 'SOLDER']], { cost: 0.3, parts: 'solder paste' }),
  test('SPI', '3D solder paste inspection', '🔍', 'PCBA', 1, 2500, 'Measure paste height and volume on every pad', { SOLDER: 0.55 },
    [r('Paste height', 'µm', 100, 160, 128, 8, 0), r('Volume', '%', 70, 130, 101, 7, 0)]),
  aid('BAKE', 'Board pre-bake oven', '🍞', 'PCBA', 1, 1200, 'Bakes the moisture out of boards and parts before they meet the reflow oven', ['PNP', 'REFLOW'], 0.8),
  proc('PNP', 'Pick and place', '🤖', 'PCBA', 1, 0.005, 'Place the MCU, the BLE radio and 24 LED drivers', [
    ['MISSING_PART', 'Missing part', 'COMP'], ['REVERSED_POLARITY', 'Reversed polarity', 'COMP']], { cost: 6, parts: 'MCU, BLE radio, LED drivers' }),
  aid('N2', 'Nitrogen reflow', '🫧', 'PCBA', 1, 3000, 'N₂ atmosphere in the oven: shinier, stronger joints', ['REFLOW'], 0.5),
  proc('REFLOW', 'Reflow oven', '🔥', 'PCBA', 1, 0.006, '10-zone convection reflow, 245 °C peak', [
    ['COLD_JOINT', 'Cold joint', 'SOLDER'], ['TOMBSTONE', 'Tombstoned part', 'SOLDER'], ['BGA_VOID', 'BGA voiding', 'SOLDER']], { cost: 0.2, parts: 'nitrogen' }),
  test('AOI', 'Automated optical inspection', '👁️', 'PCBA', 1, 3000, 'Camera checks every joint, part and polarity mark', { SOLDER: 0.65, COMP: 0.7 },
    [r('Joints flagged', '', null, 0, 0, 0, 0)], 0.008),
  test('XRAY', 'X-ray inspection', '☢️', 'PCBA', 1, 6000, 'Looks through the BGA for voids and bridges', { SOLDER: 0.6 },
    [r('BGA voiding', '%', null, 25, 9, 4, 0)]),
  proc('THT', 'Selective solder', '♨️', 'PCBA', 1, 0.003, 'Solder the USB-C, battery connector and buzzer', [
    ['DRY_JOINT', 'Dry joint', 'SOLDER'], ['SOLDER_BALL', 'Solder ball short', 'ELEC']], { cost: 1, parts: 'USB-C, connectors, buzzer' }),
  test('ROSE', 'Ionic cleanliness tester', '🧼', 'PCBA', 1, 1600, 'Washes a sample board and measures the flux left on it (ROSE)', { SOLDER: 0.25, ELEC: 0.3 },
    [r('Contamination', 'µg/cm²', null, 1.56, 0.7, 0.25, 2)], 0.004),
  proc('DEPANEL', 'Depanel router', '✂️', 'PCBA', 1, 0.002, 'Route the boards out of the panel', [['MLCC_CRACK', 'Cracked capacitor', 'ELEC']]),
  test('ICT', 'In-circuit test', '🛏️', 'PCBA', 1, 4000, 'Bed of nails: every net, resistor and capacitor', { ELEC: 0.7, COMP: 0.6, SOLDER: 0.3 },
    [r('Shorts', '', null, 0, 0, 0, 0), r('Opens', '', null, 0, 0, 0, 0)]),
  test('FPROBE', 'Flying probe', '🪡', 'PCBA', 1, 2000, 'Four probes check the nets without a fixture', { ELEC: 0.5, COMP: 0.4 },
    [r('Nets probed', '', 412, null, 412, 0, 0)]),
  test('BSCAN', 'Boundary scan', '🔗', 'PCBA', 1, 1500, 'JTAG chain test of the MCU and radio pins', { ELEC: 0.3, FW: 0.25 },
    [r('Chain length', 'bits', 1234, 1234, 1234, 0, 0)], 0.003),
  aid('FWSIGN', 'Firmware signing HSM', '🔏', 'PCBA', 1, 1600, 'Every image signed in a hardware security module: no unsigned build reaches a board', ['FLASH'], 0.6),
  proc('CONFORM', 'Conformal coating', '🛡️', 'PCBA', 1, 0.004, 'Spray a thin acrylic coat on the board: damp and dust in the field stop shorting it', [
    ['COAT_VOID', 'Coating void', 'COAT']], { price: 2200, cost: 0.5, parts: 'acrylic coating', fx: { returnMult: 0.93 } }),
  proc('FLASH', 'Flash & serialise', '💾', 'PCBA', 1, 0.0025, 'Program firmware, serial number and BLE keys', [
    ['BAD_IMAGE', 'Bad firmware image', 'FW'], ['DUP_SERIAL', 'Duplicate serial', 'FW']], { cost: 0.1, parts: 'licence' }),
  test('HIPOT', 'Hipot tester', '⚡', 'PCBA', 1, 1800, 'High voltage between every net and the case: a weak insulation gap arcs here, not in a living room', { ELEC: 0.5 },
    [r('Leakage', 'µA', null, 500, 120, 60, 0)], 0.004),
  test('FCT', 'Functional test', '🧪', 'PCBA', 1, undefined, 'Power rails, LEDs, buttons and the radio wake up', { ELEC: 0.5, FW: 0.5, COMP: 0.3, LED: 0.3 },
    [r('3V3 rail', 'V', 3.2, 3.4, 3.3, 0.02, 2), r('Boot', 'ms', null, 400, 210, 30, 0)]),
  test('BURNIN', 'Burn-in rack', '🌡️', 'PCBA', 1, 5000, '8 hours powered at 55 °C to shake out infant failures', { ELEC: 0.4, BATT: 0.35, LED: 0.25, SOLDER: 0.2 },
    [r('Resets', '', null, 0, 0, 0, 0), r('Board temp', '°C', null, 70, 58, 2, 0)], 0.003),
  test('CURRENT', 'Sleep-current test', '🔋', 'PCBA', 1, 1200, 'Measure deep-sleep current with a picoammeter', { ELEC: 0.3, BATT: 0.4, FW: 0.2 },
    [r('Sleep current', 'µA', null, 25, 11, 2.5)]),

  // Smart board: the electronics go into the board.
  proc('LEDBAR', 'LED light pipes', '💡', 'SMART', 1, 0.004, 'Fit light pipes under the 24 points and the bar', [
    ['LED_DEAD', 'Dead LED', 'LED'], ['PIPE_MISALIGN', 'Light pipe misaligned', 'LED']], { cost: 3, parts: '24 LEDs, light pipes' }),
  proc('LEDCAL', 'LED colour calibration', '🌈', 'SMART', 1, 0.004, 'Measure every LED with a spectrometer and store its correction: all 24 points the same white', [
    ['CAL_DRIFT', 'Calibration off', 'LED']], { price: 1500, cost: 0.3, parts: 'spectrometer time', fx: { marginMult: 1.03 } }),
  test('LEDTEST', 'LED spectrometer', '🌈', 'SMART', 1, 1500, 'Colour and brightness of every point', { LED: 0.8 },
    [r('Brightness', 'cd/m²', 180, 260, 220, 12, 0), r('Colour Δu′v′', '', null, 0.007, 0.003, 0.0012, 4)]),
  proc('HARNESS', 'Wire harness', '🔌', 'SMART', 1, 0.003, 'Route the harness, USB-C port and hinge flex cable', [
    ['MISWIRE', 'Miswired harness', 'ELEC'], ['PINCHED_CABLE', 'Pinched flex cable', 'ELEC']], { cost: 1.5, parts: 'harness, flex cable' }),
  proc('BLE', 'Bluetooth module', '📶', 'SMART', 1, 0.0035, 'Fit the antenna, tune the match, store pairing keys', [
    ['BT_FREQ_ERROR', 'Radio off frequency', 'RF'], ['PAIRING_FAIL', 'Will not pair', 'BT']], { cost: 2.5, parts: 'antenna, shield can' }),
  test('BTTEST', 'Bluetooth test', '📲', 'SMART', 1, 2000, 'Pair with a golden phone, read RSSI at 1 m', { BT: 0.8, RF: 0.25 },
    [r('Pairing', 's', null, 3, 1.2, 0.3), r('RSSI @1 m', 'dBm', -65, null, -52, 3, 0)]),
  test('RFTEST', 'RF test', '📻', 'SMART', 1, 4500, 'Conducted test: carrier frequency error, noise floor and TX power', { RF: 0.8, BT: 0.35 },
    [r('Freq error', 'kHz', -150, 150, 0, 35, 0), r('Noise floor', 'dBm', null, -90, -97, 2, 0), r('TX power', 'dBm', 0, 8, 4, 0.8)]),

  // Tracker.
  test('ANECH', 'Shielded RF box', '📦', 'SMART', 1, 2500, 'A small anechoic box: radio measured without the Wi-Fi of the whole building', { BT: 0.4, RF: 0.35 },
    [r('TX power', 'dBm', -2, 4, 1, 0.8)], 0.005),
  test('APPQA', 'App pairing robot', '📱', 'SMART', 1, 1400, 'A robot finger taps through pairing and a game on three phones', { BT: 0.45, FW: 0.35 },
    [r('Pair time', 's', null, 8, 3.5, 1.2)], 0.006),
  aid('IONBAR', 'Ionised air bars', '🌬️', 'TRACK', 2, 1500, 'Ionisers over the tracker benches: static never builds up', ['BATT', 'GNSSMOD', 'SIM'], 0.75),
  proc('BATT', 'Battery pack', '🔋', 'TRACK', 2, 0.004, 'Spot-weld the cells, fit the BMS and fuel gauge', [
    ['WEAK_WELD', 'Weak cell weld', 'BATT'], ['CELL_IMBALANCE', 'Cell imbalance', 'BATT']], { cost: 7, parts: 'cells, BMS' }),
  proc('GNSSMOD', 'GNSS + LTE module', '🛰️', 'TRACK', 2, 0.004, 'Fit the GNSS/LTE-M module and the patch antenna', [
    ['ANT_DETUNED', 'Antenna detuned', 'GNSS'], ['UFL_UNSEATED', 'U.FL not seated', 'RF']], { cost: 14, parts: 'GNSS/LTE-M module, patch antenna' }),
  proc('SIM', 'eSIM provisioning', '📇', 'TRACK', 2, 0.003, 'Download the eSIM profile, register on the network', [['PROVISION_FAIL', 'eSIM not provisioned', 'NET']], { cost: 1.5, parts: 'eSIM profile' }),
  proc('TRKFW', 'Tracker firmware', '🗺️', 'TRACK', 2, 0.0025, 'Load geofence and tamper-alert firmware', [['GEOFENCE_BUG', 'Geofence firmware bug', 'FW']]),
  test('CELLGR', 'Cell grading & matching', '🔋', 'TRACK', 2, 1600, 'Every cell sorted by capacity and resistance, packs built from matched cells', { BATT: 0.55 },
    [r('Capacity', 'mAh', 2400, null, 2550, 40, 0)], 0.004),
  proc('FORM', 'Battery formation', '🔄', 'TRACK', 2, 0.004, 'Charge and discharge every pack twice before it ships: weak packs die here, not in a customer\u2019s bag', [
    ['FORM_FAIL', 'Pack failed formation', 'BATT']], { price: 2000, cost: 0.6, parts: 'formation energy', fx: { returnMult: 0.95, lotMult: 0.99 } }),
  test('BATTEST', 'Battery test', '🪫', 'TRACK', 2, 3000, 'Charge, discharge and fuel-gauge accuracy', { BATT: 0.8 },
    [r('Capacity', 'mAh', 3200, null, 3420, 60, 0), r('Gauge error', '%', -3, 3, 0, 0.8)]),
  test('GNSSTEST', 'GNSS simulator', '🌐', 'TRACK', 2, 5000, 'Simulated sky: time to first fix and C/N0', { GNSS: 0.8 },
    [r('TTFF', 's', null, 35, 24, 4, 0), r('C/N0', 'dB-Hz', 38, null, 43, 1.5, 0)]),
  test('SKYSIM', 'Rooftop sky test', '🛰️', 'TRACK', 2, 2200, 'Real satellites, from a rack on the roof: catches what a simulator forgives', { GNSS: 0.45 },
    [r('Time to fix', 's', null, 45, 28, 7, 0)], 0.007),
  test('LTETEST', 'LTE-M attach test', '📦', 'TRACK', 2, 3500, 'Shielded box with a network emulator: attach and send a fix', { NET: 0.8, RF: 0.3 },
    [r('Attach', 's', null, 20, 8, 2.5, 0), r('RSRP', 'dBm', -110, null, -88, 4, 0)]),
  test('NETSIM', 'Network emulator', '📶', 'TRACK', 2, 2000, 'Plays back the worst cell coverage on record: a basement, a train, a ferry', { NET: 0.5 },
    [r('Attach time', 's', null, 30, 12, 5, 0)], 0.005),
  test('RANGE', 'Distance & relay test', '📏', 'TRACK', 2, 4000, 'Outdoor range: link at distance, then relay through two sets', { RF: 0.5, BT: 0.5, NET: 0.35, GNSS: 0.2 },
    [r('Range', 'm', 80, null, 112, 10, 0), r('Relay hops', '', 2, null, 2, 0, 0), r('Relay latency', 'ms', null, 250, 140, 25, 0)]),
  test('OTA', 'OTA anechoic chamber', '🔇', 'TRACK', 2, 9000, 'Radiated TRP and TIS in a shielded chamber', { RF: 0.85, GNSS: 0.5, BT: 0.4 },
    [r('TRP', 'dBm', 18, null, 21, 0.8), r('TIS', 'dBm', null, -100, -104, 1.2)]),
  test('TAMPER', 'Tamper & geofence test', '🚨', 'TRACK', 2, 2000, 'Open the case and leave the fence: both alerts must arrive', { FW: 0.6, NET: 0.3 },
    [r('Alert delay', 's', null, 30, 11, 4, 0)]),

  // Rugged case and protected electronics.
  proc('MACH', 'Case machining', '🏭', 'CASE', 3, 0.004, 'Machine the 6061 aluminium case halves', [
    ['CASE_BURR', 'Burr on sealing face', 'SEAL'], ['CASE_OOT', 'Case out of tolerance', 'DIM']], { cost: 18, parts: '6061 case stock' }),
  proc('DEBURR', 'Robotic deburring', '🤖', 'CASE', 3, 0.004, 'A robot brushes every machined edge: the anodise and the gasket sit on a clean edge', [
    ['EDGE_ROLL', 'Rolled edge', 'DIM']], { price: 3000, cost: 0.4, parts: 'brushes', fx: { cut: [{ stations: ['ANOD', 'GASKET'], mult: 0.75 }] } }),
  proc('ANOD', 'Hard anodise', '🧪', 'CASE', 3, 0.0025, 'MIL-A-8625 Type III hard anodise, 50 µm', [['THIN_ANODISE', 'Anodise too thin', 'COAT']], { cost: 4, parts: 'anodise bath' }),
  test('SALT', 'Salt fog chamber', '🧂', 'CASE', 3, 5000, 'MIL-STD-810H method 509, coupons from each batch', { COAT: 0.8 },
    [r('Coating', 'µm', 40, null, 51, 3, 0), r('Corrosion spots', '', null, 0, 0, 0, 0)]),
  aid('PLASMA', 'Plasma treatment', '⚡', 'CASE', 3, 2500, 'Plasma-clean surfaces so coatings and gaskets stick', ['CONF', 'POT', 'GASKET'], 0.6),
  proc('CONF', 'Conformal coating', '🖌️', 'CASE', 3, 0.0025, 'Spray conformal coat over the PCBA', [['COAT_SKIP', 'Coating skip', 'COAT']], { cost: 1.5, parts: 'conformal coat' }),
  aid('DRYN2', 'Dry nitrogen purge', '🫧', 'CASE', 3, 3000, 'Dry nitrogen over the case before it is closed: no damp sealed inside for the life of the set', ['POT', 'GASKET', 'VENT'], 0.75),
  proc('POT', 'Potting', '🫙', 'CASE', 3, 0.003, 'Pot the tracker and battery in epoxy (no rework after this)', [['POT_VOID', 'Void in potting', 'SHOCK']], { seals: true, cost: 3, parts: 'potting epoxy' }),
  proc('SECURE', 'Secure element', '🔐', 'CASE', 3, 0.002, 'Inject the tracker\'s crypto keys into the secure element', [['KEY_INJECT_FAIL', 'Key injection failed', 'SEC']], { cost: 2, parts: 'secure element' }),
  test('CRYPTEST', 'Crypto attestation', '🗝️', 'CASE', 3, 3000, 'Challenge the secure element and verify the certificate chain', { SEC: 0.9 },
    [r('Attest', 'ms', null, 500, 180, 40, 0)], 0.002),
  test('TEMPEST', 'TEMPEST emission scan', '🕵️', 'CASE', 3, 12000, 'Scan for compromising emanations from the electronics', { SEC: 0.3, RF: 0.5, ELEC: 0.2 },
    [r('Emission margin', 'dB', 6, null, 14, 2.5, 0)]),

  // Mechatronics: magnets, gantry, sensors and the AI.
  proc('MAGNET', 'Magnet insertion', '🧲', 'MECHA', 4, 0.005, 'Press N52 magnets into all 30 checkers', [
    ['MAG_POLARITY', 'Magnet upside down', 'MAGNET'], ['WEAK_MAGNET', 'Weak magnet', 'MAGNET']], { cost: 9, parts: '30 N52 magnets' }),
  test('MAGTEST', 'Magnet pull-force gauge', '🧷', 'MECHA', 4, 3000, 'Pull force and polarity of every checker', { MAGNET: 0.9 },
    [r('Pull force', 'N', 9, null, 11.5, 0.6), r('Polarity', '', 30, 30, 30, 0, 0)]),
  aid('TWIN', 'Digital twin', '🪞', 'MECHA', 4, 8000, 'A simulation of every gantry, fed from its encoders: it sees a bearing going before the bearing does', ['GANTRY', 'STEPPER', 'CALIB'], 0.7),
  proc('GANTRY', 'XY gantry', '🏗️', 'MECHA', 4, 0.005, 'Build the belt-driven XY gantry under the playfield', [
    ['BELT_SLACK', 'Belt slack', 'MOTION'], ['RAIL_MISALIGN', 'Rail misaligned', 'MOTION']], { cost: 22, parts: 'rails, belts, carriage' }),
  proc('STEPPER', 'Stepper drives', '🔄', 'MECHA', 4, 0.003, 'Fit the stepper motors and silent drivers', [['MOTOR_STALL', 'Motor stalls', 'MOTION']], { cost: 12, parts: '2 steppers, drivers' }),
  proc('HALL', 'Hall-sensor array', '🧭', 'MECHA', 4, 0.003, 'Hall sensors under all 24 points and the bar', [['DEAD_SENSOR', 'Dead Hall sensor', 'SENSOR']], { cost: 6, parts: '26 Hall sensors' }),
  test('HALLTEST', 'Hall-array map test', '🗺️', 'MECHA', 4, 2500, 'Sweep a magnet over the board and map every sensor', { SENSOR: 0.85 },
    [r('Sensors OK', '', 26, null, 26, 0, 0)]),
  proc('CAM', 'Dice camera', '🎥', 'MECHA', 4, 0.0025, 'Fit and focus the camera that reads the dice', [['CAM_FOCUS', 'Camera out of focus', 'SENSOR']], { cost: 7, parts: 'camera module' }),
  proc('NPU', 'AI module', '🧠', 'MECHA', 4, 0.0025, 'Fit the NPU and load the move-engine model', [['MODEL_MISMATCH', 'Wrong AI model build', 'AI']], { cost: 28, parts: 'NPU module' }),
  proc('CALIB', 'Gantry calibration', '🎯', 'MECHA', 4, 0.004, 'Home the gantry and teach the 26 checker positions', [['CALIB_DRIFT', 'Calibration drift', 'MOTION']]),
  test('HAPTIC', 'Haptic feel tester', '🫳', 'MECHA', 4, 6000, 'A robot hand drags every checker: too sticky or too loose and it fails', { MAGNET: 0.4, SENSOR: 0.3 },
    [r('Drag force', 'N', 0.6, 1.4, 1, 0.12, 2)], 0.005),
  test('GANTRYT', 'Gantry repeatability', '📍', 'MECHA', 4, 5000, '1,000 moves, measure where each checker lands', { MOTION: 0.8 },
    [r('Repeatability', 'mm', null, 0.5, 0.21, 0.06, 2), r('Missed moves', '', null, 0, 0, 0, 0)]),
  test('ACOUST', 'Acoustic test', '🔊', 'MECHA', 4, 2000, 'Gantry noise in a quiet room', { MOTION: 0.4 },
    [r('Noise', 'dBA', null, 30, 24, 2, 0)], 0.008),
  test('DICEVIS', 'Dice recognition test', '🎲', 'MECHA', 4, 3000, '600 rolls, the camera must read every one', { SENSOR: 0.5, AI: 0.3 },
    [r('Read rate', '%', 99.5, null, 99.9, 0.1)]),
  proc('AITRAIN', 'On-line model fine-tuning', '🧠', 'MECHA', 4, 0.008, 'Each set\u2019s AI is fine-tuned on its owner\u2019s first games: it plays like a rival, and now and then like a toddler', [
    ['AI_DRIFT', 'Model drifted', 'AI']], { price: 7000, cost: 2, parts: 'GPU time', fx: { marginMult: 1.04 } }),
  test('AITEST', 'AI move test', '♟️', 'MECHA', 4, 8000, '10,000 positions: legal moves only, and it must play well', { AI: 0.85 },
    [r('Illegal moves', '', null, 0, 0, 0, 0), r('Equity loss', 'mEMG', null, 35, 22, 4, 0)]),
  test('ENDURE', '1,000-game endurance rig', '♾️', 'MECHA', 4, 9000, 'Sets play each other for a thousand games on a rack: what wears out, wears out here', { MOTION: 0.4, MAGNET: 0.3, AI: 0.2 },
    [r('Games', '', 1000, null, 1000, 0, 0)], 0.004),
  test('SELFPLAY', 'Self-play endurance', '♾️', 'MECHA', 4, 12000, '200 games against itself, overnight', { MOTION: 0.4, MAGNET: 0.3, AI: 0.4, SENSOR: 0.3 },
    [r('Games', '', 200, null, 200, 0, 0), r('Faults', '', null, 0, 0, 0, 0)], 0.003),

  // Assembly.
  aid('POKAYOKE', 'Poka-yoke fixtures', '🧩', 'ASSY', 0, 600, 'Fixtures that only take a part the right way round: mistakes stop being possible', ['ASSY', 'FASTEN'], 0.65),
  proc('ASSY', 'Assembly', '🔧', 'ASSY', 0, 0.016, 'Fit hinges and latch; add 30 checkers, 4 dice, the cube and 2 cups', [
    ['MISSING_PIECE', 'Missing piece', 'COUNT'], ['HINGE_MISALIGN', 'Hinge misaligned', 'MECH']]),
  test('COUNTV', 'Kit vision check', '🔢', 'ASSY', 0, 900, 'A camera over the open box counts every checker, die and cup', { COUNT: 0.7 },
    [r('Pieces seen', '', 37, 37, 37, 0, 0)], 0.006),
  test('SCREWV', 'Smart screwdriver audit', '🪛', 'ASSY', 0, 700, 'Connected drivers log the torque and angle of every screw', { MECH: 0.45 },
    [r('Torque', 'N·m', 0.5, 0.8, 0.65, 0.05, 2)], 0.003),
  test('WEIGH', 'Checkweigher', '⚖️', 'ASSY', 0, 800, 'Weigh each set: a missing checker shows', { COUNT: 0.8 },
    [r('Weight', 'kg', 2.38, 2.46, 2.42, 0.01, 3)], 0.004),
  test('HINGE', 'Hinge cycle tester', '🚪', 'ASSY', 0, 1000, 'Open and close 50 times, measure the torque', { MECH: 0.6 },
    [r('Hinge torque', 'N·m', 0.4, 0.9, 0.65, 0.06, 2)], 0.004),

  // Sealing the rugged case.
  aid('ROBOGLUE', 'Robot dispenser', '🦾', 'SEAL', 3, 4000, '6-axis robot lays the gasket bead', ['GASKET'], 0.5),
  proc('GASKET', 'Gasket dispensing', '➰', 'SEAL', 3, 0.006, 'Dispense the form-in-place silicone gasket', [
    ['GASKET_GAP', 'Gap in gasket', 'SEAL'], ['BEAD_BREAK', 'Broken gasket bead', 'SEAL']], { cost: 1.2, parts: 'silicone' }),
  test('GASKTEST', 'Gasket compression test', '🗜️', 'SEAL', 3, 2500, 'Compression and set of the gasket bead', { SEAL: 0.5 },
    [r('Compression', '%', 20, 35, 27, 2.5, 0), r('Bead width', 'mm', 2.6, 3.4, 3, 0.12, 2)]),
  proc('VENT', 'Vent membrane', '🫁', 'SEAL', 3, 0.0025, 'Fit the ePTFE pressure-equalising vent', [['VENT_TORN', 'Torn vent membrane', 'SEAL']], { cost: 1.5, parts: 'ePTFE vent' }),
  aid('SMARTDRV', 'Smart torque drivers', '🪛', 'SEAL', 3, 1500, 'Drivers that log every screw and refuse a bad one', ['TORQUE'], 0.4),
  proc('TORQUE', 'Case closing', '🔧', 'SEAL', 3, 0.003, 'Torque 12 case screws with threadlocker', [
    ['UNDER_TORQUE', 'Screw under-torqued', 'SEAL'], ['STRIPPED_THREAD', 'Stripped thread', 'MECH']], { cost: 0.5, parts: '12 screws, threadlocker' }),
  proc('LASWELD', 'Laser seam welding', '🔆', 'SEAL', 3, 0.006, 'Weld the lid seam shut with a laser instead of trusting a gasket alone', [
    ['WELD_PORE', 'Pore in the weld', 'SEAL']], { price: 5000, cost: 1, parts: 'shield gas, optics', fx: { returnMult: 0.92 } }),
  proc('LATCH', 'Rugged latches', '🔒', 'SEAL', 3, 0.0025, 'Fit the latches, hinges and lanyard points', [['LATCH_LOOSE', 'Loose latch', 'SHOCK']], { cost: 5, parts: 'rugged latches, hinges' }),
  proc('FOAM', 'Foam inserts', '🧽', 'SEAL', 3, 0.002, 'Cut-and-pluck foam that holds every piece', [['FOAM_MISCUT', 'Foam miscut', 'COUNT']], { cost: 2.5, parts: 'foam' }),

  // Environmental lab.
  test('CTSCAN', 'Industrial CT scanner', '🩻', 'ENV', 3, 8000, 'A 3D X-ray of the whole sealed set: voids, cracks and a gasket out of its groove', { SEAL: 0.4, DIM: 0.4, SOLDER: 0.2 },
    [r('Voids', '%', null, 2, 0.6, 0.4)], 0.004),
  test('PRESS', 'Pressure chamber', '🎈', 'ENV', 3, 4000, 'Pressure-decay leak test at 300 mbar', { SEAL: 0.7 },
    [r('Test pressure', 'mbar', 290, 310, 300, 2, 0), r('Decay', 'mbar/min', null, 1, 0.35, 0.12, 2)]),
  test('HELIUM', 'Helium leak detector', '🎐', 'ENV', 3, 11000, 'Mass-spectrometer sniff for helium escaping the case', { SEAL: 0.9 },
    [r('Leak rate', 'mbar·l/s', null, 0.001, 0.0003, 0.0001, 4)], 0.003),
  test('IPTEST', 'IP67 test', '🌊', 'ENV', 3, 6000, 'Talc dust chamber, then 30 minutes under 1 m of water', { SEAL: 0.8 },
    [r('Ingress', 'mg', null, 0, 0, 0, 0), r('Dust', '', null, 0, 0, 0, 0)]),
  test('ALT', 'Altitude chamber', '🏔️', 'ENV', 3, 5500, 'Down to 572 mbar (4,600 m) and back', { SEAL: 0.4, SHOCK: 0.2 },
    [r('Case bulge', 'mm', null, 0.5, 0.18, 0.07, 2)]),
  test('THERM', 'Thermal cycling', '❄️', 'ENV', 3, 7000, '20 cycles from −40 °C to +70 °C', { ELEC: 0.4, SEAL: 0.3, SOLDER: 0.3, BATT: 0.2 },
    [r('Cycles', '', 20, null, 20, 0, 0), r('Faults', '', null, 0, 0, 0, 0)]),
  test('VIBE', 'Vibration table', '📳', 'ENV', 3, 6500, 'MIL-STD-810H method 514, vehicle profile', { SHOCK: 0.6, MECH: 0.4 },
    [r('Resonance', 'Hz', 120, null, 168, 9, 0), r('Loose parts', '', null, 0, 0, 0, 0)]),
  test('SHOCKT', 'Drop & shock', '💥', 'ENV', 3, 3500, '26 drops from 1.22 m onto steel', { SHOCK: 0.6, MECH: 0.3 },
    [r('Peak', 'g', null, 75, 52, 6, 0)], 0.007),
  test('EMC', 'EMC pre-compliance chamber', '📡', 'ENV', 3, 6000, 'Listens for what the set radiates and zaps it with what it will meet: a test lab visit without the bill', { RF: 0.3, ELEC: 0.3 },
    [r('Margin', 'dB', 3, null, 6, 1.5)], 0.005),
  test('HALT', 'HALT chamber', '🔥', 'ENV', 3, 15000, 'Highly accelerated life test: heat, cold and 6-axis shake at once', {
    ELEC: 0.3, SOLDER: 0.3, SHOCK: 0.35, MECH: 0.2, SEAL: 0.2, BATT: 0.2 },
    [r('Grms', 'g', 30, null, 30, 0, 0), r('Faults', '', null, 0, 0, 0, 0)], 0.004),

  // Final test.
  test('TEST', 'Test fixture', '🔬', 'FINAL', 0, undefined, 'Fixture checks flatness, hinge, piece count and finish', {
    WOOD: 0.6, DIM: 0.6, FINISH: 0.6, MECH: 0.6, COUNT: 0.6 },
    [r('Flatness', 'mm', null, 0.3, 0.12, 0.05, 2), r('Pieces', '', 37, 37, 37, 0, 0)], 0.01),
  test('FINALQA', 'Final QA audit', '✅', 'FINAL', 1, 6000, 'An inspector plays a full game with every feature on', {
    LED: 0.3, BT: 0.3, FW: 0.3, ELEC: 0.2, GNSS: 0.25, NET: 0.25, MOTION: 0.3, AI: 0.3, SENSOR: 0.25, MAGNET: 0.25 },
    [r('Checklist', '', 42, null, 42, 0, 0)], 0.004),

  // Pack and ship.
  test('AUDIT', 'Out-of-box audit', '🕵️', 'FINAL', 0, 1100, 'An auditor unboxes one set in ten like a customer would, with a checklist and a grudge', {
    WOOD: 0.25, DIM: 0.25, FINISH: 0.25, MECH: 0.25, COUNT: 0.25, PACK: 0.25 }, [r('Checklist', '', 20, null, 20, 0, 0)], 0.002),
  aid('LASER', 'Laser marking', '🔦', 'PACK', 0, 1200, 'Laser-mark serials and barcodes: no labels to peel or swap', ['PACK'], 0.6),
  aid('CARTON', 'Right-size cartoniser', '📐', 'PACK', 0, 900, 'Cuts a box to fit each set: no rattling, no crushed corners', ['PACK'], 0.75),
  proc('PACK', 'Pack & label', '📦', 'PACK', 0, 0.012, 'Box, label and scan each set for shipping', [
    ['LABEL_MISMATCH', 'Label mismatch', 'PACK'], ['BOX_DAMAGE', 'Box damage', 'PACK']], { cost: 0.9, parts: 'box, insert, label' }),
  proc('GIFT', 'Gift wrap & name plate', '🎁', 'PACK', 0, 0.008, 'Engrave a brass name plate, wrap the box, tie a ribbon: the set becomes a present', [
    ['WRONG_NAME', 'Name plate misspelt', 'PACK']], { price: 1200, cost: 1.5, parts: 'brass plate, paper, ribbon', fx: { marginMult: 1.05, lotMult: 0.98 } }),
  proc('SHRINK', 'Shrink-wrap tunnel', '🫧', 'PACK', 0, 0.003, 'Film over the box, through a heat tunnel: dust, damp and rough handling stay out', [
    ['FILM_TEAR', 'Torn film', 'PACK']], { price: 700, cost: 0.2, parts: 'film, tunnel heat', fx: { returnMult: 0.95 } }),
  test('LABELV', 'Label verifier', '🏷️', 'PACK', 0, 700, 'Grade the barcode and match it to the serial', { PACK: 0.6 },
    [r('Barcode grade', '', 3, null, 3.6, 0.2)], 0.003),
  test('DROP', 'Packaged drop test', '📉', 'PACK', 0, 1500, 'ISTA 3A drops on sampled boxes', { PACK: 0.4, SHOCK: 0.2 },
    [r('Drops', '', 17, null, 17, 0, 0)], 0.004),
  test('XRAYPK', 'Sealed-box X-ray', '🩻', 'PACK', 0, 1800, 'Looks through the sealed box: a missing die shows without opening anything', { COUNT: 0.5, PACK: 0.2 },
    [r('Pieces seen', '', 37, 37, 37, 0, 0)], 0.004),
];

export const STATION: Record<StationId, Station> = Object.fromEntries(STATIONS.map((s) => [s.id, s]));
export const STATION_IDS: readonly StationId[] = STATIONS.map((s) => s.id);

/** The fab's steps in process order: the eight stages of chip making (see the stations). */
export const FAB_CHAIN: readonly StationId[] = [
  'POLYSI', 'INGOT', 'WAFER', 'OXIDE', 'MASK', 'RESIST', 'EXPOSE', 'DEVELOP', 'ADI', 'ETCH', 'WETETCH', 'DEPO', 'IMPLANT', 'METAL', 'EDS', 'DIESAW', 'ATTACH', 'BOND', 'PACKAGE', 'FT',
];
/** The eight stages, each with its stations (the builder and the README show the fab by stage). */
export const FAB_STAGES: readonly { name: string; stations: readonly StationId[] }[] = [
  { name: 'Wafer manufacturing', stations: ['POLYSI', 'INGOT', 'WAFER'] },
  { name: 'Oxidation', stations: ['OXIDE'] },
  { name: 'Photolithography', stations: ['MASK', 'RESIST', 'EXPOSE', 'DEVELOP', 'ADI'] },
  { name: 'Etching', stations: ['ETCH', 'WETETCH'] },
  { name: 'Deposition & ion implantation', stations: ['DEPO', 'IMPLANT'] },
  { name: 'Metal wiring', stations: ['METAL'] },
  { name: 'Electrical die sorting (EDS)', stations: ['EDS'] },
  { name: 'Packaging', stations: ['DIESAW', 'ATTACH', 'BOND', 'PACKAGE', 'FT'] },
];
/** Where the fab's chips join the line. */
export const FAB_FEEDS: StationId = 'PNP';
/** Own silicon: what a complete wafer fab does for every set (chips at cost: parts −40%, and a set that sells as fabbed in-house: +60%). */
export const OWN_SILICON = { marginMult: 1.6, partsMult: 0.6 } as const;

/** Stations that can be bought (the rest come with their product). */
export const SHOP_STATIONS: readonly Station[] = STATIONS.filter((s) => s.price !== undefined);

/** Every defect code with its label, for the dashboard. */
export const DEFECT_LABEL: Record<string, string> = Object.fromEntries(STATIONS.flatMap((s) => s.defects.map((d) => [d.code, d.label])));

/**
 * The lowest product tier a station has work on. A process step: its own tier. A test: the lowest tier of a step
 * that makes a fault it catches. An aid: the lowest tier of a step it helps. A test or aid of a higher tier with
 * work on a lower product can stand on that product's line once the plant has finished enough runs (RUN_OPEN).
 */
export const USE_TIER: Record<StationId, number> = Object.fromEntries(
  STATIONS.map((s) => {
    if (s.kind === 'test') {
      const makers = STATIONS.filter((p) => p.kind === 'process' && p.defects.some((d) => d.cls && s.covers?.[d.cls] !== undefined));
      return [s.id, Math.min(s.tier, ...makers.map((p) => p.tier))];
    }
    if (s.kind === 'aid') return [s.id, Math.min(s.tier, ...(s.aids?.stations ?? []).map((x) => STATIONS.find((p) => p.id === x)?.tier ?? s.tier))];
    return [s.id, s.tier];
  }),
);
/** Finished runs before a test or aid of a higher tier opens on a lower product (by the station's tier). */
export const RUN_OPEN = [0, 3, 6, 10, 15] as const;

/** Whether a station can stand on a line building a product of this tier (bought or not). */
export const fitsTier = (s: Station, tier: number) => s.tier <= tier || (s.price !== undefined && USE_TIER[s.id] <= tier);

/** The stations a run of `product` goes through, given the stations bought. */
export function routeFor(product: ProductId, installed: readonly StationId[], material: MaterialId = 'wood'): Station[] {
  const tier = PRODUCT[product].tier;
  const has = new Set(installed);
  return STATIONS.filter(
    (s) => (s.price === undefined ? s.tier <= tier : has.has(s.id) && fitsTier(s, tier)) && (!s.materials || s.materials.includes(material)),
  );
}

/**
 * The seven-station classic line that clients from before products and routes
 * ran: a run start that names no route went down this one.
 */
export const LEGACY_ROUTE: readonly StationId[] = ['SOURCE', 'CNC', 'CARVE', 'FINISH', 'ASSY', 'TEST', 'PACK'];

/** Parts and consumables of a route, per set (before tariffs and deals). */
export const partsCost = (route: readonly Station[]) => route.reduce((sum, s) => sum + (s.cost ?? 0), 0);

/**
 * What a set sells for, before lean and the material's premium: the product's
 * margin plus the parts of its basic walnut build, so the parts are paid back
 * on every set shipped (and lost on every set scrapped).
 */
export const basePrice = (product: ProductId) => PRODUCT[product].margin + Math.round(partsCost(routeFor(product, [], 'wood')));

/** Line settings before any upgrade. */
export const BASE = {
  lotSize: 10,
  /** Share of sets caught at test that rework saves; the rest are scrapped. */
  reworkSuccess: 0.5,
  /** Rework success on a potted electronics fault, as a share of the normal rate. */
  pottedRework: 0.3,
  /** Added to rework success when a test catches a defect before the next build step (cheap to fix). */
  earlyCatch: 0.2,
  /** A good set a test failed by mistake passes its retest this often (no fault found). */
  retestPass: 0.85,
  /** Share of packing defects the pack station's own scan catches (and repacks). */
  packCheck: 0,
  /** Best catch chance any one test station can reach. */
  maxDetect: 0.95,
  /** From this week on the rework crew falls behind the worn-out line: each week it saves this share of what it saved the week before. */
  fatigueFrom: 30,
  fatigue: 0.97,
  /** Failure rate over the last LOOKBACK_LOTS lots that shuts the factory down. */
  shutdownPct: 20,
  /** Failure rate that raises the quality warning alarm. */
  warnPct: 12,
  /** How much demand and wear push defect rates up each lot (compounding). */
  ramp: 0.12,
} as const;

export const LOOKBACK_LOTS = 3;
/** An upgrade card (a kaizen, in the code and the MES) is offered after every this many weeks. */
export const KAIZEN_EVERY = 2;

// ---- permanent upgrades (bought with capital after a shutdown) -------------

export type UpgradeId =
  | 'sourcing' | 'cnc' | 'carving' | 'finishing' | 'assembly' | 'pieces' | 'firmware' | 'quality' | 'packaging' | 'lean'
  | 'electronics' | 'sealing' | 'mechatronics';

export interface Upgrade {
  id: UpgradeId;
  name: string;
  icon: string;
  /** What one level does, in plain words. */
  perLevel: string;
  baseCost: number;
  /** Lowest product tier it matters for (only shown from there). */
  tier: number;
  /** Factor per level on the defect rate of these stations / areas. */
  cut?: { stations?: StationId[]; areas?: Area[]; mult: number };
}

export const MAX_LEVEL = 5;

export const UPGRADES: readonly Upgrade[] = [
  { id: 'sourcing', name: 'Kiln-dried hardwood supplier', icon: '🪵', perLevel: 'Stock and blank-making defects −15%', baseCost: 300, tier: 0, cut: { stations: ['SOURCE', 'KILN', 'GLUE', 'RESIN', 'MOULD', 'BILLET', 'LAYUP', 'SLAB'], mult: 0.85 } },
  { id: 'cnc', name: 'Carbide tooling + tool-wear monitoring', icon: '⚙️', perLevel: 'CNC defects −18%', baseCost: 350, tier: 0, cut: { stations: ['CNC'], mult: 0.82 } },
  { id: 'carving', name: 'Carving & inlay automation', icon: '🪚', perLevel: 'Carving defects −18%', baseCost: 400, tier: 0, cut: { stations: ['CARVE'], mult: 0.82 } },
  { id: 'finishing', name: 'Spray booth + dust control', icon: '🎨', perLevel: 'Sanding, painting and finishing defects −18%', baseCost: 300, tier: 0, cut: { stations: ['FINISH', 'SAND', 'PAINT'], mult: 0.82 } },
  { id: 'assembly', name: 'Poka-yoke assembly jigs', icon: '🔩', perLevel: 'Assembly defects −18%', baseCost: 300, tier: 0, cut: { stations: ['ASSY'], mult: 0.82 } },
  { id: 'pieces', name: 'Piece shop process control', icon: '♟️', perLevel: 'Checker, dice, hardware and lining defects −18%', baseCost: 300, tier: 0, cut: { stations: ['CHECKERS', 'DICE', 'FASTEN', 'FELT'], mult: 0.82 } },
  { id: 'firmware', name: 'Test station firmware', icon: '🔬', perLevel: 'Every test station catches +6% more, false fails −30%', baseCost: 450, tier: 0 },
  { id: 'quality', name: 'Quality system (SPC, training)', icon: '📈', perLevel: 'Rework saves +8% more sets; defect rates climb 4% slower', baseCost: 500, tier: 0 },
  { id: 'packaging', name: 'Packaging & labelling automation', icon: '📦', perLevel: 'Packing defects −20%; label scan catches +15%', baseCost: 300, tier: 0, cut: { stations: ['PACK'], mult: 0.8 } },
  { id: 'lean', name: 'Lean line balancing', icon: '⏱️', perLevel: '+1 set per lot, +8% margin per set', baseCost: 600, tier: 0 },
  { id: 'electronics', name: 'Electronics process control', icon: '🔌', perLevel: 'SMT, smart-board and tracker defects −15%', baseCost: 3000, tier: 1, cut: { areas: ['PCBA', 'SMART', 'TRACK'], mult: 0.85 } },
  { id: 'sealing', name: 'Rugged build discipline', icon: '🛡️', perLevel: 'Case and sealing defects −15%', baseCost: 40000, tier: 3, cut: { areas: ['CASE', 'SEAL'], mult: 0.85 } },
  { id: 'mechatronics', name: 'Mechatronics engineering', icon: '🧲', perLevel: 'Magnet, gantry, sensor and AI defects −15%', baseCost: 300000, tier: 4, cut: { areas: ['MECHA'], mult: 0.85 } },
];

export const UPGRADE: Record<UpgradeId, Upgrade> = Object.fromEntries(UPGRADES.map((u) => [u.id, u])) as Record<UpgradeId, Upgrade>;

export type Levels = Partial<Record<UpgradeId, number>>;

/** Each level costs twice the one before. */
export const upgradeCost = (id: UpgradeId, level: number) => Math.round((UPGRADE[id].baseCost * 2 ** level) / 10) * 10;

// ---- kaizen cards (picked during a run, gone at shutdown) -------------------

export type KaizenId =
  | 'supplier_audit' | 'fresh_end_mills' | 'inlay_gauge' | 'humidity_control' | 'checker_scale'
  | 'firmware_hotfix' | 'label_lock' | 'rework_cell' | 'gemba_walk' | 'premium_walnut' | 'overtime' | 'andon_cord'
  | 'esd_audit' | 'stencil_wipe' | 'golden_unit' | 'firmware_freeze' | 'cell_binning' | 'antenna_jig'
  | 'gasket_lot' | 'cure_profile' | 'defence_contract' | 'magnet_sorter' | 'pinned_model'
  | 'rubber_duck' | 'no_meeting_friday' | 'blameless_pm' | 'ai_copilot' | 'off_and_on' | 'vibe_tests' | 'unboxing_deal' | 'black_belt'
  | 'prompt_engineer' | 'ticket_bankruptcy';

export interface Kaizen {
  id: KaizenId;
  name: string;
  icon: string;
  text: string;
  /** Only offered when the run's product is at least this tier. */
  tier?: number;
  /** Factors on defect rates: of these stations / areas / all process stations / test false fails. */
  cut?: { stations?: StationId[]; areas?: Area[]; all?: boolean; tests?: boolean; mult: number }[];
  /** Added to every test station's catch chance (only for the classes it covers). */
  detect?: number;
  /** Added to the catch chance for these classes only. */
  classDetect?: { classes: DefectClass[]; add: number };
  rework?: number;
  marginMult?: number;
  returnMult?: number;
  lotSize?: number;
  shutdown?: number;
}

export const KAIZENS: readonly Kaizen[] = [
  { id: 'supplier_audit', name: 'Supplier audit', icon: '📋', text: 'Sourcing defects halved', cut: [{ stations: ['SOURCE'], mult: 0.5 }] },
  { id: 'fresh_end_mills', name: 'Fresh end mills', icon: '⚙️', text: 'CNC defects halved', cut: [{ stations: ['CNC'], mult: 0.5 }] },
  { id: 'inlay_gauge', name: 'Inlay depth gauge', icon: '📏', text: 'Carving defects halved', cut: [{ stations: ['CARVE'], mult: 0.5 }] },
  { id: 'humidity_control', name: 'Humidity control', icon: '💧', text: 'Finishing defects halved', cut: [{ stations: ['FINISH'], mult: 0.5 }] },
  { id: 'checker_scale', name: 'Checker count scale', icon: '⚖️', text: 'Weighs each set: assembly defects −60%', cut: [{ stations: ['ASSY'], mult: 0.4 }] },
  { id: 'firmware_hotfix', name: 'Test firmware hotfix', icon: '💾', text: 'Every test station catches +10% more, false fails halved', detect: 0.1, cut: [{ tests: true, mult: 0.5 }] },
  { id: 'label_lock', name: 'Label template lock', icon: '🏷️', text: 'Packing defects −60%', cut: [{ stations: ['PACK'], mult: 0.4 }] },
  { id: 'rework_cell', name: 'Dedicated rework cell', icon: '🧰', text: 'Rework saves +15% more sets', rework: 0.15 },
  { id: 'gemba_walk', name: 'Daily gemba walk', icon: '🚶', text: 'All defects −10%', cut: [{ all: true, mult: 0.9 }] },
  { id: 'premium_walnut', name: 'Premium walnut line', icon: '💰', text: '+30% margin per set, but sourcing defects +20%', marginMult: 1.3, cut: [{ stations: ['SOURCE'], mult: 1.2 }] },
  { id: 'overtime', name: 'Overtime shift', icon: '🌙', text: '+3 sets per lot, but all defects +10%', lotSize: 3, cut: [{ all: true, mult: 1.1 }] },
  { id: 'andon_cord', name: 'Andon cord', icon: '🚨', text: 'Shutdown limit +3 points', shutdown: 3 },
  { id: 'rubber_duck', name: 'Rubber duck on every bench', icon: '🦆', text: 'Explain the fault to the duck first: rework saves +10% more sets, all defects −5%', rework: 0.1, cut: [{ all: true, mult: 0.95 }] },
  { id: 'no_meeting_friday', name: 'No-meeting Fridays', icon: '📵', text: 'This could have been an email: +1 set per week, all defects −3%', lotSize: 1, cut: [{ all: true, mult: 0.97 }] },
  { id: 'blameless_pm', name: 'Blameless post-mortems', icon: '🕊️', text: 'Nobody hides a fault any more: shutdown limit +2 points, all defects −5%', shutdown: 2, cut: [{ all: true, mult: 0.95 }] },
  { id: 'ai_copilot', name: 'AI copilot for operators', icon: '🤖', text: '+3 sets per week. It is confidently wrong now and then: all defects +15%', lotSize: 3, cut: [{ all: true, mult: 1.15 }] },
  { id: 'off_and_on', name: 'Turned it off and on again', icon: '🔌', text: 'The oldest fix in the book: tests fail 60% fewer good sets', cut: [{ tests: true, mult: 0.4 }] },
  { id: 'vibe_tests', name: 'Vibe-coded test scripts', icon: '🎧', text: 'Nobody read them, but they run: tests catch +12% more, and fail 50% more good sets', detect: 0.12, cut: [{ tests: true, mult: 1.5 }] },
  { id: 'unboxing_deal', name: 'Influencer unboxing deal', icon: '🤳', text: 'Smash that subscribe button: +15% margin per set, but returns cost 40% more', marginMult: 1.15, returnMult: 1.4 },
  { id: 'black_belt', name: 'Six Sigma black belt on loan', icon: '🥋', text: 'All defects −15%, but −1 set per week (there are a lot of meetings)', cut: [{ all: true, mult: 0.85 }], lotSize: -1 },
  { id: 'prompt_engineer', name: 'Prompt engineer hired', icon: '🪄', text: '"You are a careful inspector. Think step by step." Tests catch +8% more, rework saves +8% more sets', detect: 0.08, rework: 0.08 },
  { id: 'ticket_bankruptcy', name: 'Ticket bankruptcy declared', icon: '🗑️', text: 'All 4,000 open tickets closed as "won\'t fix": +2 sets per week, shutdown limit −2 points', lotSize: 2, shutdown: -2 },
  { id: 'esd_audit', name: 'ESD audit', icon: '🧤', text: 'SMT / PCBA defects −40%', tier: 1, cut: [{ areas: ['PCBA'], mult: 0.6 }] },
  { id: 'stencil_wipe', name: 'Stencil wipe every 5 prints', icon: '🧻', text: 'Solder paste defects −60%', tier: 1, cut: [{ stations: ['PASTE'], mult: 0.4 }] },
  { id: 'golden_unit', name: 'Golden-unit RF calibration', icon: '🥇', text: 'RF, Bluetooth and GNSS tests catch +15% more', tier: 1, classDetect: { classes: ['RF', 'BT', 'GNSS'], add: 0.15 } },
  { id: 'firmware_freeze', name: 'Firmware release freeze', icon: '🧊', text: 'Flashing and tracker firmware defects −60%', tier: 1, cut: [{ stations: ['FLASH', 'TRKFW'], mult: 0.4 }] },
  { id: 'cell_binning', name: 'Battery cell binning', icon: '🔋', text: 'Battery pack defects −60%', tier: 2, cut: [{ stations: ['BATT'], mult: 0.4 }] },
  { id: 'antenna_jig', name: 'Antenna placement jig', icon: '📐', text: 'GNSS module and Bluetooth defects −50%', tier: 2, cut: [{ stations: ['GNSSMOD', 'BLE'], mult: 0.5 }] },
  { id: 'gasket_lot', name: 'New gasket material lot', icon: '➰', text: 'Gasket and vent defects halved', tier: 3, cut: [{ stations: ['GASKET', 'VENT'], mult: 0.5 }] },
  { id: 'cure_profile', name: 'Cure-oven profile tuned', icon: '♨️', text: 'Potting and conformal coating defects halved', tier: 3, cut: [{ stations: ['POT', 'CONF', 'ANOD'], mult: 0.5 }] },
  { id: 'defence_contract', name: 'Defence contract', icon: '🎖️', text: '+25% margin per set, but returns cost 50% more', tier: 3, marginMult: 1.25, returnMult: 1.5 },
  { id: 'magnet_sorter', name: 'Magnet polarity sorter', icon: '🧲', text: 'Magnet defects −60%', tier: 4, cut: [{ stations: ['MAGNET'], mult: 0.4 }] },
  { id: 'pinned_model', name: 'Pinned AI model build', icon: '📌', text: 'AI module and calibration defects halved', tier: 4, cut: [{ stations: ['NPU', 'CALIB'], mult: 0.5 }] },
];

export const KAIZEN: Record<KaizenId, Kaizen> = Object.fromEntries(KAIZENS.map((k) => [k.id, k])) as Record<KaizenId, Kaizen>;

// ---- materials: what the board and case are made of, picked week by week ----

export type MaterialId = 'wood' | 'bamboo' | 'mahogany' | 'plastic' | 'metal' | 'carbon' | 'gemstone';
/** A workshop is the machine at a station: its id is the station's. */
export type WorkshopId = StationId;

export interface Material {
  id: MaterialId;
  name: string;
  icon: string;
  blurb: string;
  /** One-off cost to qualify the material (0 = you start with it). */
  unlockCost: number;
  /** Added to the sale price of each set shipped. */
  price: number;
  /** Material bought for each set started, shipped or not. */
  cost: number;
  /** Factor on sets made per week. */
  throughput: number;
  /** Factor on the board-shop stations' defect rates. */
  boardDefects: number;
  /** Workshop machines it needs, at least this Mk. */
  needs: { workshop: WorkshopId; mk: number }[];
}

export const MATERIALS: readonly Material[] = [
  {
    id: 'wood', name: 'Walnut', icon: '🪵', unlockCost: 0, price: 6, cost: 6, throughput: 1, boardDefects: 1, needs: [],
    blurb: 'The classic. Warps and cracks now and then.',
  },
  {
    id: 'bamboo', name: 'Laminated bamboo', icon: '🎍', unlockCost: 2500, price: -2, cost: 3, throughput: 1.15, boardDefects: 1.15, needs: [],
    blurb: 'Cheap and quick to machine, a little more scrap, sells for slightly less.',
  },
  {
    id: 'mahogany', name: 'Mahogany & maple', icon: '🌰', unlockCost: 15000, price: 20, cost: 14, throughput: 0.95, boardDefects: 1.1,
    needs: [{ workshop: 'KILN', mk: 2 }],
    blurb: 'A premium hardwood set. Needs slow, careful drying.',
  },
  {
    id: 'plastic', name: 'Moulded polymer', icon: '🧴', unlockCost: 6000, price: -4, cost: 2, throughput: 1.4, boardDefects: 0.7,
    needs: [{ workshop: 'MOULD', mk: 2 }],
    blurb: '40% more sets a week and fewer cracks, but each set sells for less.',
  },
  {
    id: 'metal', name: 'Anodised aluminium', icon: '🥈', unlockCost: 40000, price: 50, cost: 20, throughput: 0.8, boardDefects: 0.85,
    needs: [{ workshop: 'BILLET', mk: 2 }, { workshop: 'CNC', mk: 2 }, { workshop: 'FINISH', mk: 2 }],
    blurb: 'Sells well and machines cleanly, but slower to cut and finish.',
  },
  {
    id: 'carbon', name: 'Carbon fibre', icon: '🏁', unlockCost: 150000, price: 130, cost: 45, throughput: 0.7, boardDefects: 1.25,
    needs: [{ workshop: 'LAYUP', mk: 2 }, { workshop: 'CNC', mk: 2 }, { workshop: 'FINISH', mk: 2 }],
    blurb: 'Light, stiff and expensive. Slow to lay up and cure, and plies can delaminate.',
  },
  {
    id: 'gemstone', name: 'Malachite & onyx', icon: '💎', unlockCost: 300000, price: 220, cost: 90, throughput: 0.5, boardDefects: 1.6,
    needs: [{ workshop: 'SLAB', mk: 2 }, { workshop: 'CNC', mk: 3 }, { workshop: 'CARVE', mk: 3 }, { workshop: 'FINISH', mk: 2 }],
    blurb: 'A luxury set. Half the output, brittle, and every scrapped blank is $90 gone.',
  },
];

/**
 * Board materials and part options are stock in house: a shutdown clears them
 * out. One the plant has qualified before is restocked for this share of its price.
 */
export const RESTOCK = 0.25;

export const MATERIAL: Record<MaterialId, Material> = Object.fromEntries(MATERIALS.map((m) => [m.id, m])) as Record<MaterialId, Material>;
export const MATERIAL_IDS = MATERIALS.map((m) => m.id);

// ---- workshops: machines with Mk tiers, like a crafting bench you level up ----

export interface Workshop {
  /** The station this machine stands at. */
  id: WorkshopId;
  /** Lowest product tier whose line has the station. */
  tier: number;
  /** The improvement (upgrade levels) that belongs to this workshop; its level is capped by the Mk. */
  upgrade?: UpgradeId;
  tiers: { name: string; cost: number; text: string }[];
}

export const MAX_MK = 3;

type Tool = [name: string, text: string, cost?: number];
/** A machine ladder; Mk II and III prices are in classic dollars, scaled by the product tier like station prices. */
const ws = (id: WorkshopId, tier: number, upgrade: UpgradeId | undefined, ...tools: [Tool, Tool, Tool]): Workshop => ({
  id, tier, upgrade,
  tiers: tools.map(([name, text, cost = 0]) => ({ name, text, cost: cost * TIER_PRICE[tier] })),
});

export const WORKSHOPS: readonly Workshop[] = [
  ws('SOURCE', 0, undefined, ['Hand goods-in', 'Count and eyeball'], ['Barcoded goods-in', 'Every lot traced to its supplier', 4000], ['Automated store', 'Robot crane, first-in first-out', 250000]),
  ws('KILN', 0, undefined, ['Solar kiln', 'Slow and weather-dependent'], ['Dehumidifier kiln', 'Dries mahogany without checking', 6000], ['Vacuum kiln', 'Days, not weeks', 300000]),
  ws('MOULD', 0, undefined, ['Benchtop press', 'Prototype shots only'], ['120 t servo press', 'Production polymer boards', 5000], ['Two-shot hot-runner cell', 'Two colours in one shot', 400000]),
  ws('BILLET', 0, undefined, ['Band saw', 'Rough cuts'], ['CNC plate saw', 'Square aluminium plates', 8000], ['Waterjet', 'Cuts any plate cold', 350000]),
  ws('LAYUP', 0, undefined, ['Hand layup & oven', 'Samples only'], ['Vacuum-bag autoclave', 'Production carbon panels', 60000], ['Automated fibre placement', 'A robot lays every ply', 900000]),
  ws('SLAB', 0, undefined, ['Wet tile saw', 'Small offcuts only'], ['Diamond wire saw', 'Slabs malachite and onyx', 120000], ['CNC lapping line', 'Mirror-flat slabs', 700000]),
  ws('CNC', 0, 'cnc', ['Wood router', 'Cuts wood and bamboo'], ['Rigid gantry mill', 'Cuts aluminium and carbon too', 12000], ['5-axis diamond mill', 'Cuts stone and gem', 600000]),
  ws('CARVE', 0, 'carving', ['Carving bench', 'Hand-carved points'], ['Laser engraver', 'Engraves any surface', 15000], ['Diamond-wire inlay cell', 'Inlays stone and gem', 500000]),
  ws('SAND', 0, undefined, ['Orbital sanders', 'By hand'], ['Wide-belt sander', 'Flat every time', 5000], ['Robot sanding cell', 'Force-controlled, no sand-through', 280000]),
  ws('PAINT', 0, undefined, ['Masking & spray gun', 'Two colours by hand'], ['Screen-print table', 'Prints the points', 7000], ['UV flatbed printer', 'Any artwork, cured instantly', 380000]),
  ws('FINISH', 0, 'finishing', ['Spray booth', 'Stain and lacquer'], ['Anodise & polish line', 'Finishes metal, carbon and stone', 20000], ['Robotic finishing cell', 'Robot spraying, piano gloss', 900000]),
  ws('CHECKERS', 0, undefined, ['Hand lathe', 'Turned one at a time'], ['Injection press & tumbler', 'Resin and metal checkers', 8000], ['Multi-cavity cell', '30 checkers a shot, inlaid', 450000]),
  ws('DICE', 0, undefined, ['Tumbler', 'Rounded, hand-filled pips'], ['Precision CNC dice mill', 'Razor-edge casino dice', 6000], ['Laser-balanced dice cell', 'Every die weighed and trimmed', 320000]),
  ws('FASTEN', 0, undefined, ['Parts bins', 'Kits picked by hand'], ['Pick-to-light kitting', 'Stainless hardware, no wrong screws', 5000], ['Vision kitting robot', 'Titanium kits counted by camera', 300000]),
  ws('FELT', 0, undefined, ['Scissors & glue', 'Hand-cut lining'], ['Die cutter', 'Cuts microsuede cleanly', 4000], ['Laser cutter & laminator', 'Cuts and bonds leather', 260000]),
  ws('ASSY', 0, 'assembly', ['Assembly bench', 'By hand'], ['Powered assembly line', 'Conveyor and torque tools', 15000], ['Cobot assembly cell', 'Collaborative robots fit the hinges and count the pieces', 1200000]),
  ws('PACK', 0, 'packaging', ['Hand packing', 'Box and tape'], ['Auto bagger & labeller', 'Bags, boxes and labels', 10000], ['Robotic palletiser', 'Lights-out packing', 800000]),
  ws('PNP', 1, undefined, ['Manual placer', 'Tweezers and a vacuum pen'], ['Mid-speed SMT line', '20,000 parts an hour', 9000], ['Dual-lane high-speed line', 'Two boards at once', 250000]),
  ws('REFLOW', 1, undefined, ['5-zone oven', 'Air reflow'], ['10-zone nitrogen oven', 'Clean, shiny joints', 7000], ['Vapour-phase oven', 'No cold joints, no overheating', 200000]),
  ws('BATT', 2, undefined, ['Manual spot welder', 'One tab at a time'], ['Laser tab welder', 'Consistent welds', 6000], ['Automated pack line', 'Welds, tests and labels packs', 150000]),
  ws('MACH', 3, undefined, ['3-axis machining centre', 'Two set-ups a case'], ['5-axis machining centre', 'One set-up, tighter seals', 5000], ['Pallet-pool machining cell', 'Runs unattended', 90000]),
  ws('GASKET', 3, undefined, ['Hand dispensing gun', 'Bead by eye'], ['XYZ dispenser', 'Programmed bead', 3000], ['6-axis dispensing robot', 'Vision-checked bead', 60000]),
  ws('GANTRY', 4, undefined, ['Bench build', 'Squared by hand'], ['Jig-built gantry line', 'Laser-aligned rails', 2500], ['Robot gantry cell', 'Built and tested by robots', 40000]),
  ws('MAGNET', 4, undefined, ['Arbor press', 'One magnet at a time'], ['Servo press', 'Force-monitored insertion', 2000], ['Auto magnet feeder', 'Polarity checked on every checker', 30000]),
];

export const WORKSHOP: Record<WorkshopId, Workshop> = Object.fromEntries(WORKSHOPS.map((w) => [w.id, w]));
export type Mk = Partial<Record<WorkshopId, number>>;

/** Each Mk above I: this many more sets a week (automation), and the workshop's own defects fall. */
export const MK_THROUGHPUT = 0.01;
export const MK_DEFECTS = 0.92;
/** Improvement levels a workshop's Mk allows: Mk I 2, Mk II 4, Mk III 5. */
export const improvementCap = (mk: number) => Math.min(MAX_LEVEL, 2 * mk);
/** Upgrades tied to a workshop (their levels are capped by its Mk). */
export const WORKSHOP_OF: Partial<Record<UpgradeId, WorkshopId>> = Object.fromEntries(WORKSHOPS.filter((w) => w.upgrade).map((w) => [w.upgrade, w.id]));

// ---- the build spec: what each part of the set is made of ---------------------
// The board's material is one choice (MATERIALS); these are the others. Every
// slot belongs to the station that makes or kits that part, and its options
// change that station's part cost and defects, the set's price and the sets a
// week. The first option of each slot is the standard one every plant has.

export type SlotId = 'points' | 'finish' | 'checkers' | 'dice' | 'hardware' | 'lining';
export type OptionId = string;

export interface PartOption {
  id: OptionId;
  slot: SlotId;
  name: string;
  icon: string;
  blurb: string;
  /** One-off cost to qualify it (0 = standard). */
  unlockCost: number;
  /** Added to the price of each set shipped. */
  price: number;
  /** Cost of the part per set started (replaces the station's standard part cost). */
  cost: number;
  /** Factor on sets a week. */
  throughput: number;
  /** Factor on the slot station's defects. */
  defects: number;
  needs: { workshop: WorkshopId; mk: number }[];
}

export const SLOTS: readonly { id: SlotId; name: string; station: StationId }[] = [
  { id: 'points', name: 'Points', station: 'PAINT' },
  { id: 'finish', name: 'Finish', station: 'FINISH' },
  { id: 'checkers', name: 'Checkers', station: 'CHECKERS' },
  { id: 'dice', name: 'Dice & cube', station: 'DICE' },
  { id: 'hardware', name: 'Hardware', station: 'FASTEN' },
  { id: 'lining', name: 'Lining & cups', station: 'FELT' },
];

const opt = (
  slot: SlotId, id: string, name: string, icon: string, unlockCost: number, cost: number, price: number, throughput: number, defects: number,
  blurb: string, ...needs: [WorkshopId, number][]
): PartOption => ({ id, slot, name, icon, blurb, unlockCost, price, cost, throughput, defects, needs: needs.map(([workshop, mk]) => ({ workshop, mk })) });

export const OPTIONS: readonly PartOption[] = [
  opt('points', 'pt_spray', 'Sprayed paint', '🖌️', 0, 0.8, 0, 1, 1, 'Masked and sprayed in two colours.'),
  opt('points', 'pt_screen', 'Screen print', '🖨️', 3000, 0.4, -1, 1.08, 0.85, 'Fast and repeatable, looks a little flat.', ['PAINT', 2]),
  opt('points', 'pt_veneer', 'Veneer inlay', '🪵', 8000, 3, 9, 0.92, 1.3, 'Real inlaid points. Slow, and gaps show.', ['CARVE', 2]),
  opt('points', 'pt_uv', 'UV-printed art', '🌈', 60000, 1.1, 5, 1.1, 0.6, 'Any artwork, cured in seconds.', ['PAINT', 3]),
  opt('points', 'pt_stone', 'Stone inlay', '💠', 250000, 14, 40, 0.85, 1.5, 'Lapis and marble points set by hand.', ['CARVE', 3]),

  opt('finish', 'fin_lacquer', 'Nitro lacquer', '🎨', 0, 1.2, 0, 1, 1, 'The classic sprayed lacquer.'),
  opt('finish', 'fin_oil', 'Oil & wax', '🫙', 1000, 0.6, -1, 1.1, 0.8, 'Wipe on, wipe off. Quick and forgiving.'),
  opt('finish', 'fin_poly', '2K polyurethane', '🧪', 9000, 2, 4, 0.95, 0.7, 'Tough and even, but a longer cure.', ['FINISH', 2]),
  opt('finish', 'fin_cerakote', 'Ceramic coat', '🛡️', 45000, 4, 11, 0.95, 0.8, 'Scratch-proof ceramic. Suits metal and carbon.', ['FINISH', 2]),
  opt('finish', 'fin_piano', 'Piano-gloss polyester', '🎹', 200000, 6, 18, 0.82, 1.35, 'Mirror gloss. Every speck of dust shows.', ['FINISH', 3]),

  opt('checkers', 'ch_acrylic', 'Acrylic', '⚪', 0, 2.4, 0, 1, 1, 'Moulded acrylic, the standard.'),
  opt('checkers', 'ch_wood', 'Turned boxwood', '🟤', 1500, 4, 6, 0.94, 1.2, 'Turned on the lathe. Slower, some chip.'),
  opt('checkers', 'ch_urea', 'Tournament urea resin', '🔘', 7000, 3.5, 5, 1, 0.75, 'Dense, even and hard to chip.', ['CHECKERS', 2]),
  opt('checkers', 'ch_alu', 'Machined aluminium', '🥏', 30000, 9, 18, 0.9, 0.9, 'Anodised in two colours.', ['CHECKERS', 2]),
  opt('checkers', 'ch_pearl', 'Mother-of-pearl inlaid', '🦪', 220000, 24, 60, 0.82, 1.4, 'Each checker inlaid by hand.', ['CHECKERS', 3]),

  opt('dice', 'di_acrylic', 'Acrylic dice', '🎲', 0, 0.9, 0, 1, 1, 'Tumbled dice with painted pips.'),
  opt('dice', 'di_precision', 'Precision casino dice', '🎰', 5000, 3, 7, 1, 0.7, 'Razor edges, flush pips.', ['DICE', 2]),
  opt('dice', 'di_brass', 'Brass dice', '🟡', 12000, 5, 11, 0.96, 1, 'Heavy turned brass.', ['DICE', 2]),
  opt('dice', 'di_gem', 'Gemstone dice', '💎', 150000, 15, 38, 0.9, 1.5, 'Cut stone. Beautiful and brittle.', ['DICE', 3]),

  opt('hardware', 'hw_brass', 'Brass hardware', '🔩', 0, 1.6, 0, 1, 1, 'Brass hinges, latch and screws.'),
  opt('hardware', 'hw_steel', 'Zinc-plated steel', '⛓️', 600, 0.9, -2, 1, 1.2, 'Cheap, and it looks it.'),
  opt('hardware', 'hw_stainless', 'Stainless steel', '⚙️', 7000, 3, 5, 1, 0.8, 'Never tarnishes.', ['FASTEN', 2]),
  opt('hardware', 'hw_magnetic', 'Hidden magnetic latch', '🧲', 35000, 4.5, 10, 0.97, 0.9, 'No visible latch at all.', ['FASTEN', 2], ['CNC', 2]),
  opt('hardware', 'hw_titanium', 'Titanium hardware', '🚀', 180000, 10, 24, 1, 0.7, 'Light, strong and expensive.', ['FASTEN', 3]),

  opt('lining', 'ln_felt', 'Wool felt', '🟩', 0, 0.7, 0, 1, 1, 'Green felt and leatherette cups.'),
  opt('lining', 'ln_cork', 'Cork', '🟫', 1800, 1.2, 3, 1, 1.1, 'A quiet, fast playing surface.'),
  opt('lining', 'ln_suede', 'Microsuede', '🟪', 8000, 2, 5, 1, 0.9, 'Smooth and even.', ['FELT', 2]),
  opt('lining', 'ln_leather', 'Full-grain leather', '👜', 120000, 7, 18, 0.94, 1.2, 'Stitched leather field and cups.', ['FELT', 3]),
];

export const OPTION: Record<OptionId, PartOption> = Object.fromEntries(OPTIONS.map((o) => [o.id, o]));
/** Each slot's standard option. */
export const STANDARD: Record<SlotId, OptionId> = Object.fromEntries(SLOTS.map((sl) => [sl.id, OPTIONS.find((o) => o.slot === sl.id)!.id])) as Record<SlotId, OptionId>;
export type Spec = Partial<Record<SlotId, OptionId>>;

// ---- staff: the line needs people, but machines scale better than headcount ----

export const STAFF = {
  /** Workers a new factory has. */
  start: 4,
  /** Operators each station needs, by kind. */
  perProcess: 0.22,
  perTest: 0.12,
  perAid: 0.1,
  /** Each Mk above I across the workshops cuts the staff needed by this share. */
  mkSaving: 0.025,
  /** Wage per worker per week, times (1 + half the product tier): smarter products need skilled staff. */
  wage: 12,
  /** Hiring the n-th worker costs hireBase × hireGrowth^n. */
  hireBase: 150,
  hireGrowth: 1.12,
  /** Extra hands past what the line needs: +this × log2(workers / need), up to maxExtra × the need. */
  extraGain: 0.15,
  /** Hands past this many times the need add nothing, and the shop stops hiring. */
  maxExtra: 2,
} as const;

export const hireCost = (workers: number) => Math.round((STAFF.hireBase * STAFF.hireGrowth ** workers) / 10) * 10;

// ---- weekly events ----------------------------------------------------------

export type EventId =
  | 'part_shortage' | 'holiday' | 'tariff' | 'part_tariff' | 'supplier_out' | 'breakdown' | 'flu'
  | 'bulk_deal' | 'rush_order' | 'master_visit' | 'audit_pass'
  | 'trade_route' | 'esd_outbreak' | 'ai_hack' | 'chatbot_sop' | 'vision_drift' | 'cloud_outage' | 'friday_deploy' | 'gpu_rush'
  | 'consultants' | 'crypto_intern' | 'reply_all'
  | 'viral_clip' | 'ai_scheduler' | 'maintainer_fix' | 'trade_deal' | 'ted_talk'
  | 'tipsy_line' | 'hangover';

export interface WeekEventDef {
  id: EventId;
  name: string;
  icon: string;
  good: boolean;
  /** How many weeks it lasts. */
  weeks: number;
  /** Relative chance among events. */
  weight: number;
  /** Its target: a material the plant owns, a process station on the route, or a part bought for one (a station with a cost). */
  target?: 'material' | 'station' | 'part';
  lotMult?: number;
  /** Factor on the target material's (or part's) cost. */
  costMult?: number;
  /** The target material cannot be bought while it lasts. */
  blocksMaterial?: boolean;
  /** Factor on the target station's defects, or on every station's. */
  stationDefects?: number;
  allDefects?: number;
  workerMult?: number;
  marginMult?: number;
  returnMult?: number;
  /** Factor on the defects of process stations in these areas. */
  areaDefects?: { areas: readonly Area[]; stations?: readonly StationId[]; mult: number };
  /** Factor on how often test stations fail a good set. */
  testDefects?: number;
  /** Factor on the board stock and every part bought. */
  allCostMult?: number;
  /** Factor on the wages of operators and crew. */
  wagesMult?: number;
  /** Only happens to a line that has electronics on it, or test stations. */
  needs?: 'electronics' | 'tests';
  /** Brought on by the beerbots (their own roll each week, see beerChance), never by the usual draw. */
  beer?: boolean;
}

/** The areas where static, firmware and other gremlins of electronics live. */
export const ELECTRONICS_AREAS: readonly Area[] = ['PCBA', 'SMART', 'TRACK', 'MECHA'];

export const EVENTS: readonly WeekEventDef[] = [
  { id: 'part_shortage', name: 'Part shortage', icon: '📭', good: false, weeks: 1, weight: 3, target: 'part', lotMult: 0.6 },
  { id: 'holiday', name: 'Company holiday', icon: '🏖️', good: false, weeks: 1, weight: 2, lotMult: 0.5 },
  { id: 'tariff', name: 'Tariff', icon: '🧾', good: false, weeks: 4, weight: 2, target: 'material', costMult: 2 },
  { id: 'part_tariff', name: 'Tariff on parts', icon: '🧾', good: false, weeks: 4, weight: 2, target: 'part', costMult: 2.5 },
  { id: 'supplier_out', name: 'Supplier down', icon: '🚫', good: false, weeks: 3, weight: 2, target: 'material', blocksMaterial: true },
  { id: 'breakdown', name: 'Machine breakdown', icon: '🔧', good: false, weeks: 1, weight: 3, target: 'station', stationDefects: 3 },
  { id: 'flu', name: 'Flu going round', icon: '🤒', good: false, weeks: 2, weight: 2, workerMult: 0.7 },
  { id: 'bulk_deal', name: 'Bulk material deal', icon: '📦', good: true, weeks: 2, weight: 2, target: 'material', costMult: 0.5 },
  { id: 'rush_order', name: 'Rush order', icon: '⏩', good: true, weeks: 1, weight: 2, marginMult: 1.3 },
  { id: 'master_visit', name: 'Master craftsman visiting', icon: '🧓', good: true, weeks: 2, weight: 1, allDefects: 0.8 },
  { id: 'audit_pass', name: 'Customer audit passed', icon: '🏅', good: true, weeks: 2, weight: 1, returnMult: 0.5 },
  // The outside world.
  { id: 'trade_route', name: 'Trade route shut', icon: '🚢', good: false, weeks: 3, weight: 2, allCostMult: 1.4, lotMult: 0.85 },
  { id: 'gpu_rush', name: 'AI startup bought the lot', icon: '🦄', good: false, weeks: 2, weight: 2, target: 'part', costMult: 3 },
  { id: 'cloud_outage', name: 'Cloud outage', icon: '☁️', good: false, weeks: 1, weight: 2, lotMult: 0.75 },
  { id: 'trade_deal', name: 'Trade deal signed', icon: '🤝', good: true, weeks: 3, weight: 1, allCostMult: 0.8 },
  { id: 'viral_clip', name: 'Gone viral', icon: '📱', good: true, weeks: 2, weight: 2, marginMult: 1.2 },
  // The plant's own doing.
  { id: 'esd_outbreak', name: 'ESD outbreak', icon: '⚡', good: false, weeks: 2, weight: 3, areaDefects: { areas: ELECTRONICS_AREAS, stations: ['SAND', 'PAINT', 'FINISH'], mult: 1.8 } },
  { id: 'ai_hack', name: 'AI-powered hack', icon: '🕵️', good: false, weeks: 2, weight: 2, lotMult: 0.7 },
  { id: 'chatbot_sop', name: 'Chatbot rewrote the work instructions', icon: '📝', good: false, weeks: 1, weight: 2, allDefects: 1.35 },
  { id: 'vision_drift', name: 'Inspection AI hallucinating', icon: '👁️', good: false, weeks: 2, weight: 2, testDefects: 2, needs: 'tests' },
  { id: 'friday_deploy', name: 'Firmware pushed on a Friday', icon: '🧨', good: false, weeks: 1, weight: 2, target: 'station', stationDefects: 2.5, needs: 'electronics' },
  { id: 'consultants', name: 'Consultants on site', icon: '💼', good: false, weeks: 2, weight: 1, wagesMult: 1.25 },
  { id: 'crypto_intern', name: 'Intern mining crypto', icon: '⛏️', good: false, weeks: 1, weight: 1, allCostMult: 1.15, areaDefects: { areas: ELECTRONICS_AREAS, mult: 1.3 } },
  { id: 'reply_all', name: 'Reply-all storm', icon: '📧', good: false, weeks: 1, weight: 2, lotMult: 0.9 },
  { id: 'ai_scheduler', name: 'The AI scheduler works', icon: '🧠', good: true, weeks: 2, weight: 1, lotMult: 1.15 },
  { id: 'maintainer_fix', name: 'Open-source fix landed', icon: '🧑‍💻', good: true, weeks: 3, weight: 1, testDefects: 0.5, needs: 'tests' },
  { id: 'ted_talk', name: 'Plant manager gave a talk', icon: '🎤', good: true, weeks: 1, weight: 1, marginMult: 1.1, returnMult: 0.8 },
  // The beerbots' doing: too many rounds on the line.
  { id: 'tipsy_line', name: 'Tipsy line', icon: '🍻', good: false, weeks: 1, weight: 0, beer: true, allDefects: 1.5 },
  { id: 'hangover', name: 'Hangover day', icon: '🤕', good: false, weeks: 1, weight: 0, beer: true, lotMult: 0.8, workerMult: 0.8 },
];

export const EVENT: Record<EventId, WeekEventDef> = Object.fromEntries(EVENTS.map((e) => [e.id, e])) as Record<EventId, WeekEventDef>;
/** Chance that something happens in a given week. */
export const EVENT_CHANCE = 0.5;

/** What an event does, in plain words, for the weekly report. */
export function eventText(id: EventId, target?: string): string {
  const t = target ?? '';
  switch (id) {
    case 'part_shortage': return `A supplier shorted the ${t}: 40% fewer sets this week.`;
    case 'holiday': return 'Company holiday: the plant runs half a week (wages are still paid).';
    case 'tariff': return `New tariff on ${t}: it costs twice as much for 4 weeks.`;
    case 'part_tariff': return `New tariff on ${t}: 2.5 times the price for 4 weeks.`;
    case 'supplier_out': return `The ${t} supplier is down for 3 weeks: switch to another material.`;
    case 'breakdown': return `${t} broke down: three times its usual defects this week.`;
    case 'flu': return 'Flu going round: 30% of the staff are off for 2 weeks.';
    case 'bulk_deal': return `Bulk deal on ${t}: half price for 2 weeks.`;
    case 'rush_order': return 'Rush order from a big customer: +30% on every set shipped this week.';
    case 'master_visit': return 'A retired master craftsman is visiting: every station makes 20% fewer defects for 2 weeks.';
    case 'audit_pass': return 'A key customer passed your audit: returns cost half for 2 weeks.';
    case 'trade_route': return 'A container ship is wedged sideways in the canal again. Everything takes the long way round: stock and parts cost 40% more and 15% fewer sets for 3 weeks.';
    case 'gpu_rush': return `An AI startup bought the world's supply of ${t} to "train a foundation model for board games": three times the price for 2 weeks.`;
    case 'cloud_outage': return 'The cloud region that runs the label printer is down (the status page is green, as always): 25% fewer sets this week.';
    case 'trade_deal': return 'A trade deal was signed and the route is open: stock and parts cost 20% less for 3 weeks.';
    case 'viral_clip': return 'A streamer rage-quit a backgammon match on stream and the clip went viral: +20% on every set shipped for 2 weeks.';
    case 'esd_outbreak': return 'Someone wore a fleece and rubber clogs onto the electronics floor. Static is zapping chips and pulling dust onto wet lacquer: electronics and finishing stations make 80% more defects for 2 weeks.';
    case 'ai_hack': return 'An AI agent phished purchasing with a flawless impression of the CEO ("kindly buy gift cards"). IT unplugged everything: 30% fewer sets for 2 weeks.';
    case 'chatbot_sop': return 'The new AI assistant rewrote the work instructions, with full confidence. Step 4 is now "season the dice to taste": every station makes 35% more defects this week.';
    case 'vision_drift': return 'The inspection AI was retrained on stock photos and rejects any set that is not held by a smiling family: tests fail twice as many good sets for 2 weeks.';
    case 'friday_deploy': return `Someone pushed new firmware to ${t} at 4:55 pm on a Friday and went home: two and a half times its usual defects this week.`;
    case 'consultants': return 'Consultants are running an "AI transformation workshop": 60 slides, one of them useful. Wages cost 25% more for 2 weeks.';
    case 'crypto_intern': return 'The intern is mining crypto on the oven controllers. The power bill is up and the ovens are distracted: costs +15% and electronics defects +30% this week.';
    case 'reply_all': return 'Somebody replied-all to the whole company. Then everybody replied-all asking to be removed: 10% fewer sets this week.';
    case 'ai_scheduler': return 'The AI planning tool produced a schedule that works. Nobody knows why and nobody is touching it: 15% more sets for 2 weeks.';
    case 'maintainer_fix': return 'A lone unpaid maintainer fixed the bug in your test software at 3 am: tests fail half as many good sets for 3 weeks.';
    case 'ted_talk': return 'The plant manager gave a talk called "What backgammon taught me about B2B SaaS". Somehow it sold sets: +10% per set and returns cost 20% less this week.';
    case 'tipsy_line': return 'The beerbots poured one round too many: the line is merry and sloppy, every station makes 50% more defects this week.';
    case 'hangover': return 'Hangover day: a fifth of the crew rang in sick and the rest move slowly. A day lost: 20% fewer sets this week.';
  }
}

/** How often the shop has deals, and how deep. */
export const DEALS = { count: 3, pcts: [20, 30, 40, 50] } as const;

// ---- giga projects: big one-off investments, bought between runs only ------

export type GigaId =
  | 'sawmill' | 'resin_plant' | 'foundry' | 'second_shift' | 'warehouse' | 'academy'
  | 'clean_room' | 'flagship' | 'recall_insurance' | 'ai_quality' | 'lights_out';

export interface Giga {
  id: GigaId;
  name: string;
  icon: string;
  text: string;
  cost: number;
  /** Lowest product tier it is offered for. */
  tier: number;
  /** Factor on the cost of some parts (by station) or of a material's stock. */
  partCut?: { stations?: StationId[]; all?: boolean; mult: number };
  stockCut?: { material: MaterialId; mult: number };
  /** Factor on defects at some stations or areas. */
  defectCut?: { stations?: StationId[]; areas?: Area[]; mult: number };
  lotMult?: number;
  wageMult?: number;
  hireMult?: number;
  staffMult?: number;
  priceMult?: number;
  returnMult?: number;
  detect?: number;
  /** Factor on the chance that a part shortage happens. */
  shortageMult?: number;
}

export const GIGAS: readonly Giga[] = [
  { id: 'sawmill', name: 'Own sawmill & kilns', icon: '🌲', cost: 20000, tier: 0,
    text: 'Mill your own walnut: walnut stock −50%, kiln and glue-up defects −40%.',
    stockCut: { material: 'wood', mult: 0.5 }, defectCut: { stations: ['KILN', 'GLUE', 'SOURCE'], mult: 0.6 } },
  { id: 'second_shift', name: 'Second shift', icon: '🌗', cost: 30000, tier: 0,
    text: 'Run nights too: +20% sets a week, wages +40%.', lotMult: 1.2, wageMult: 1.4 },
  { id: 'foundry', name: 'Hardware foundry', icon: '🔥', cost: 45000, tier: 0,
    text: 'Cast your own hinges, latches and screws: hardware −60%, kitting defects −50%.',
    partCut: { stations: ['FASTEN', 'LATCH', 'TORQUE'], mult: 0.4 }, defectCut: { stations: ['FASTEN'], mult: 0.5 } },
  { id: 'resin_plant', name: 'In-house polymer plant', icon: '🛢️', cost: 60000, tier: 0,
    text: 'Compound your own resin: polymer stock and checkers −60%.',
    stockCut: { material: 'plastic', mult: 0.4 }, partCut: { stations: ['CHECKERS', 'RESIN'], mult: 0.4 } },
  { id: 'academy', name: 'Training academy', icon: '🎓', cost: 50000, tier: 0,
    text: 'Hiring costs half, and every process step makes 5% fewer defects.', hireMult: 0.5, defectCut: { areas: ['WOOD', 'PCBA', 'SMART', 'TRACK', 'CASE', 'MECHA', 'ASSY', 'SEAL', 'PACK'], mult: 0.95 } },
  { id: 'warehouse', name: 'Automated warehouse', icon: '🏬', cost: 120000, tier: 1,
    text: 'Every part −15%, and part shortages happen a third as often.', partCut: { all: true, mult: 0.85 }, shortageMult: 0.33 },
  { id: 'flagship', name: 'Flagship store', icon: '🏪', cost: 250000, tier: 1,
    text: 'Your own shop on the high street: every set sells for 15% more.', priceMult: 1.15 },
  { id: 'clean_room', name: 'ISO 7 clean room', icon: '🥼', cost: 300000, tier: 1,
    text: 'Electronics built in a clean room: SMT, smart-board and tracker defects −20%.', defectCut: { areas: ['PCBA', 'SMART', 'TRACK'], mult: 0.8 } },
  { id: 'recall_insurance', name: 'Recall insurance', icon: '☂️', cost: 400000, tier: 2,
    text: 'Returns cost 40% less.', returnMult: 0.6 },
  { id: 'ai_quality', name: 'AI quality cloud', icon: '☁️', cost: 1500000, tier: 2,
    text: 'Every test station shares what it learns: all tests catch +5% more.', detect: 0.05 },
  { id: 'lights_out', name: 'Lights-out factory', icon: '🌑', cost: 4000000, tier: 3,
    text: 'Robots run the night: +15% sets a week and the line needs 30% fewer people.', lotMult: 1.15, staffMult: 0.7 },
];

export const GIGA: Record<GigaId, Giga> = Object.fromEntries(GIGAS.map((g) => [g.id, g])) as Record<GigaId, Giga>;

// ---- staff classes: operators man the line; the others each bring a buff ------

export type RoleId = 'engineer' | 'manager' | 'technician' | 'inspector' | 'servicer' | 'hr' | 'shareholder';

/** Working days in a week: a servicer looks after one machine a day. */
export const WORK_DAYS = 5;
export const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;

export interface Role {
  id: RoleId;
  name: string;
  plural: string;
  icon: string;
  text: string;
  /** Wage per week on a classic line (scaled by product tier like operators' wages). */
  wage: number;
  hireBase: number;
  /** Most the plant has room for: one per this many stations on the line, and never more than max. */
  perStations: number;
  max: number;
  /** Lowest product tier the plant must have tooled for before they can be taken on (absent = any). */
  tier?: number;
  /** Stays when the plant shuts down (an owner, not an employee). */
  stays?: boolean;
}

export const ROLES: readonly Role[] = [
  { id: 'engineer', name: 'Process engineer', plural: 'Engineers', icon: '🧑‍🔬', wage: 20, hireBase: 400, perStations: 5, max: 12,
    text: 'Reliability: every process step makes 4% fewer defects per engineer.' },
  { id: 'manager', name: 'Line manager', plural: 'Managers', icon: '🧑‍💼', wage: 24, hireBase: 500, perStations: 8, max: 8,
    text: 'Throughput: more sets a week (+6% for the first, less for each one after). A manager needs 4 operators to manage.' },
  { id: 'technician', name: 'Rework technician', plural: 'Technicians', icon: '🧑‍🔧', wage: 16, hireBase: 300, perStations: 8, max: 6,
    text: 'Rework saves 3% more of the sets the tests catch, per technician.' },
  { id: 'inspector', name: 'Quality inspector', plural: 'Inspectors', icon: '🕵️', wage: 14, hireBase: 250, perStations: 8, max: 6,
    text: 'Every test station catches 1.5% more, per inspector.' },
  { id: 'servicer', name: 'Servicer', plural: 'Servicers', icon: '🧰', wage: 26, hireBase: 600, perStations: 30, max: 2,
    text: 'Walks the floor and looks after one machine a day, five a week, at no charge: repairs a breakdown first, otherwise services whichever machine is failing most (up to half its wear off; a machine is never serviced back to new).' },
  { id: 'hr', name: 'HR manager', plural: 'HR', icon: '🙅', wage: 18, hireBase: 900, perStations: 1000, max: 1,
    text: 'Keeps the company away from the roulette table: a company holiday pays everyone the $50 cash prize. No casino, and the line does not stop to ask.' },
  { id: 'shareholder', name: 'Shareholder', plural: 'Shareholders', icon: '🎩', wage: 0, hireBase: 250_000, perStations: 1, max: 20, tier: 2, stays: true,
    text: 'An owner, not an employee: unlocks Auto-restart (when a run ends the next one starts by itself, with the operators it needs hired and another shareholder bought if the bank covers it). Each one adds 5% to the run review\u2019s bonus. Shareholders stay when the plant shuts down.' },
];

/**
 * The boss: Auto-restart for a set number of runs, from the first product on (a shareholder's is without end, later
 * and dearer). Hired at a level; each level opens with a product tier and runs that many runs by itself. When the
 * runs are used up the boss retires, and one can be hired again. A higher level can be hired over a lower one.
 */
export interface BossLevel {
  level: number;
  name: string;
  /** Runs the boss restarts by itself. */
  runs: number;
  price: number;
  /** Product tier the plant must have tooled for. */
  tier: number;
}
export const BOSS_LEVELS: readonly BossLevel[] = [
  { level: 1, name: 'Shift boss', runs: 10, price: 1_500, tier: 0 },
  { level: 2, name: 'Plant boss', runs: 25, price: 12_000, tier: 1 },
  { level: 3, name: 'Site boss', runs: 100, price: 60_000, tier: 2 },
  { level: 4, name: 'Regional boss', runs: 500, price: 300_000, tier: 3 },
  { level: 5, name: 'Big boss', runs: 1000, price: 750_000, tier: 4 },
];
export const BOSS_ICON = '🕴️';
/** The boss a plant has: its level and the runs it has left to restart. */
export interface Boss {
  level: number;
  runs: number;
}

/** Each shareholder adds this share to the run review's bonus. */
export const SHAREHOLDER_BONUS = 0.05;
/** A company holiday's cash prize, for a plant that does not go to the casino (or whose HR manager says no). */
export const HOLIDAY_CASH = 50;

export const ROLE: Record<RoleId, Role> = Object.fromEntries(ROLES.map((r) => [r.id, r])) as Record<RoleId, Role>;
export type Crew = Partial<Record<RoleId, number>>;

export const CREW = {
  engineerDefects: 0.96,
  /** Managers: 1 + this × log2(1 + effective managers). */
  managerGain: 0.06,
  /** Operators one manager can run; managers beyond that add nothing. */
  managerSpan: 4,
  technicianRework: 0.03,
  inspectorDetect: 0.015,
} as const;

/** Most of a role a line of this many stations has room for. */
export const roleCap = (role: RoleId, stations: number) => Math.min(ROLE[role].max, Math.max(1, Math.ceil(stations / ROLE[role].perStations)));

// ---- robots: bought by the unit, a little upkeep every week, no wages ------------

export type RobotId =
  | 'roomba' | 'agv' | 'cobot' | 'drone' | 'mule' | 'tender'
  | 'segway' | 'blimp' | 'hexapod' | 'dog' | 'oht' | 'crane' | 'snake' | 'android' | 'beerbot';

export interface Robot {
  id: RobotId;
  name: string;
  icon: string;
  text: string;
  cost: number;
  /** Each one costs this many times the one before. */
  growth: number;
  /** Maintenance per robot per week. */
  upkeep: number;
  max: number;
  /** Lowest product tier it is sold for. */
  tier: number;
  /** What each one does, like a line module's effects (applied once per robot owned). */
  fx?: Pick<Kaizen, 'cut' | 'classDetect' | 'rework'> & { lotMult?: number; partsMult?: number; wageMult?: number; staff?: number; rampMult?: number; shield?: EventId[] };
}

/** Beerbots: a plant can run this many (HR: one). */
export const BEER_MAX = 10;
/** Beerbots that are just a beer with lunch: no risk up to here. */
export const BEER_SAFE = 2;
/** Each beerbot past BEER_SAFE adds this to the week's chance of a tipsy week or a hangover day (before the brew and parts). */
export const BEER_RISK = 0.06;
/** The week's chance never goes past this. */
export const BEER_CAP = 0.8;

/** What the beerbots pour: bought up a tier at a time. overtime: sets a week each beerbot adds; risk: factor on the chance. */
export const BREWS: readonly { tier: number; name: string; icon: string; overtime: number; wage: number; risk: number; price: number; text: string }[] = [
  { tier: 1, name: 'Questionable lager', icon: '🍺', overtime: 0.03, wage: 0.01, risk: 1, price: 0, text: 'Comes out of the keg the colour of weak tea. Nobody asks what is in it.' },
  { tier: 2, name: 'Garage IPA', icon: '🍻', overtime: 0.045, wage: 0.012, risk: 1.3, price: 2500, text: 'Hoppy, cloudy and 7%. The crew stays later and gets louder.' },
  { tier: 3, name: 'Mystery moonshine', icon: '🥃', overtime: 0.07, wage: 0.015, risk: 1.9, price: 8000, text: 'Distilled in the boiler room. Double shifts, double the hangovers.' },
  { tier: 4, name: 'Neuro-ale synthesiser', icon: '🧪', overtime: 0.06, wage: 0.015, risk: 0.45, price: 30000, text: 'Prints a drink that tastes like beer and wears off when the shift whistle blows. Mostly.' },
];

export const ROBOTS: readonly Robot[] = [
  { id: 'roomba', name: 'Floor-cleaning robot', icon: '🧹', cost: 350, growth: 1.5, upkeep: 2, max: 6, tier: 0,
    text: 'Vacuums the dust that ruins finishes: sanding, painting and finishing defects −5% each.' },
  { id: 'mule', name: 'Parts-delivery robot', icon: '🛒', cost: 1200, growth: 1.6, upkeep: 4, max: 5, tier: 0,
    text: 'Brings kits to the line, nothing dropped or lost: parts cost −2% each.' },
  { id: 'agv', name: 'AGV tugger', icon: '🚜', cost: 2500, growth: 1.7, upkeep: 8, max: 6, tier: 0,
    text: 'Moves work between stations: +3% sets a week each.' },
  { id: 'cobot', name: 'Cobot arm', icon: '🦾', cost: 4000, growth: 1.6, upkeep: 6, max: 10, tier: 0,
    text: 'Takes over a station: the line needs one operator fewer per cobot.' },
  { id: 'tender', name: 'Machine-tending robot', icon: '🤖', cost: 9000, growth: 1.8, upkeep: 10, max: 5, tier: 1,
    text: 'Loads and unloads the machines the same way every time: rework-proof handling, all process defects −3% each.' },
  { id: 'drone', name: 'Inspection drone', icon: '🛸', cost: 12000, growth: 1.8, upkeep: 7, max: 5, tier: 1,
    text: 'Flies the line with a camera: every test station catches 1% more each.' },
  // The second fleet: each one does its own job on the floor, and has its own way of moving there.
  { id: 'segway', name: 'Balancing courier', icon: '🛞', cost: 1500, growth: 1.6, upkeep: 4, max: 5, tier: 0,
    text: 'Self-balancing on one wheel, it rushes kits from stores to the stations: parts cost −1.5% each.', fx: { partsMult: 0.985 } },
  { id: 'blimp', name: 'Watch blimp', icon: '🎈', cost: 900, growth: 1.7, upkeep: 3, max: 3, tier: 0,
    text: 'Floats over the line with a camera on the network racks: no crypto-mining intern, and defects climb 1% slower each.', fx: { rampMult: 0.99, shield: ['crypto_intern'] } },
  { id: 'hexapod', name: 'Hexapod inspector', icon: '🕷️', cost: 6000, growth: 1.7, upkeep: 8, max: 4, tier: 1,
    text: 'Six legs, a probe and a camera: it circles each machine looking for trouble. Dimension and solder tests catch 3% more each.', fx: { classDetect: { classes: ['DIM', 'SOLDER'], add: 0.03 } } },
  { id: 'dog', name: 'Robot dog patrol', icon: '🐕', cost: 7000, growth: 1.7, upkeep: 7, max: 4, tier: 1,
    text: 'Trots round the machines listening for bad bearings: defects climb 1.5% slower each, and it wags.', fx: { rampMult: 0.985 } },
  { id: 'oht', name: 'Overhead hoist pod', icon: '🚡', cost: 9000, growth: 1.7, upkeep: 9, max: 6, tier: 2,
    text: 'Rides a rail on the ceiling and lowers the work into each tool, as in a 300 mm fab: +2.5% sets a week each.', fx: { lotMult: 1.025 } },
  { id: 'crane', name: 'Gantry crane', icon: '🏗️', cost: 15000, growth: 1.8, upkeep: 12, max: 3, tier: 2,
    text: 'Straddles the line and lifts the heavy cases into place: assembly and packing defects −4% each, +1% sets a week.', fx: { cut: [{ stations: ['ASSY', 'PACK'], mult: 0.96 }], lotMult: 1.01 } },
  { id: 'snake', name: 'Snake-arm robot', icon: '🐍', cost: 30000, growth: 1.8, upkeep: 15, max: 4, tier: 3,
    text: 'Twelve joints that curl round corners into the sealed cases: case and sealing defects −5% each.', fx: { cut: [{ areas: ['CASE', 'SEAL'], mult: 0.95 }] } },
  { id: 'android', name: 'Android line hand', icon: '🦿', cost: 40000, growth: 1.9, upkeep: 20, max: 6, tier: 3,
    text: 'Walks to any station and works it like an operator: the line needs one operator fewer each. It charges overnight on the wage budget: wages +1% each.', fx: { staff: -1, wageMult: 1.01 } },
  // No fx: what it does depends on the brew, how many there are, and HR (sim.ts beerOf).
  { id: 'beerbot', name: 'Beerbot', icon: '🍺', cost: 450, growth: 1.3, upkeep: 3, max: BEER_MAX, tier: 0,
    text: 'A floor-cleaning robot with a keg strapped on, doing laps of the line with something it calls beer. Each one keeps the crew on after the shift: overtime, more sets a week, overtime pay. Past two, the line gets merry: each week a chance of a tipsy week (more defects) or a hangover day (a day lost). HR allows one.' },
];


export const ROBOT: Record<RobotId, Robot> = Object.fromEntries(ROBOTS.map((r) => [r.id, r])) as Record<RobotId, Robot>;
export type Fleet = Partial<Record<RobotId, number>>;
export const robotCost = (id: RobotId, owned: number) => Math.round((ROBOT[id].cost * ROBOT[id].growth ** owned) / 10) * 10;
export const roleHireCost = (id: RoleId, have: number) => Math.round((ROLE[id].hireBase * STAFF.hireGrowth ** have) / 10) * 10;

/** Maintenance prices, in classic-line dollars (scaled by the station's tier like equipment). */
export const SERVICE = {
  /** A service costs this for every week of wear the station carries; it takes half the wear off. */
  perWeek: 15,
  /** Calling the repair crew to end a breakdown. */
  repair: 120,
  /**
   * A serviced machine is never as good as new: service cannot take a station's wear below this share of the
   * weeks the run has lasted. Without it, enough servicing kept a well-equipped plant running for ever (F-008).
   */
  floor: 0.5,
} as const;
