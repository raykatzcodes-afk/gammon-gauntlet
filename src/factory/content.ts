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
    id: 'tracker', tier: 2, name: 'Tracked travel set', icon: '📡', margin: 120, returnCost: 220, unlockCost: 120000,
    blurb: 'Adds a GNSS + LTE-M tracker, battery pack and eSIM: find your set anywhere, geofence alerts.',
  },
  {
    id: 'milspec', tier: 3, name: 'Mil-spec sealed set', icon: '🛡️', margin: 240, returnCost: 480, unlockCost: 600000,
    blurb: 'Machined, hard-anodised IP67 case, potted electronics, encrypted tracker. Survives a drop from a Humvee.',
  },
  {
    id: 'autonomous', tier: 4, name: 'Autonomous magnetic set', icon: '🧲', margin: 450, returnCost: 900, unlockCost: 2500000,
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
  | 'MAGNET' | 'MOTION' | 'SENSOR' | 'AI';

export const CLASS_LABEL: Record<DefectClass, string> = {
  WOOD: 'Wood stock', DIM: 'Dimensions', FINISH: 'Finish', MECH: 'Mechanical', COUNT: 'Piece count', PACK: 'Packing & label',
  SOLDER: 'Solder joints', COMP: 'Components', ELEC: 'Electrical', FW: 'Firmware', LED: 'LEDs', BT: 'Bluetooth', RF: 'RF',
  GNSS: 'GNSS', NET: 'Cellular', BATT: 'Battery',
  COAT: 'Coatings', SEAL: 'Sealing (IP67)', SHOCK: 'Shock & vibration', SEC: 'Crypto keys',
  MAGNET: 'Magnets', MOTION: 'Gantry motion', SENSOR: 'Sensors', AI: 'AI',
};

/** Faults inside the electronics: once they are potted, rework rarely saves the set. */
export const POTTED_CLASSES: readonly DefectClass[] = ['SOLDER', 'COMP', 'ELEC', 'LED', 'BT', 'RF', 'GNSS', 'BATT'];

// ---- stations ----------------------------------------------------------------

export type StationId = string;

export type Area = 'WOOD' | 'PCBA' | 'SMART' | 'TRACK' | 'CASE' | 'MECHA' | 'ASSY' | 'SEAL' | 'ENV' | 'FINAL' | 'PACK';

export const AREA_LABEL: Record<Area, string> = {
  WOOD: 'Board shop', PCBA: 'SMT / PCBA', SMART: 'Smart board', TRACK: 'Tracker', CASE: 'Rugged case', MECHA: 'Mechatronics',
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
}

type Defs = [code: string, label: string, cls: DefectClass][];

/**
 * Station prices below are in classic-line dollars; equipment for a higher
 * tier costs this many times more, in step with what that tier earns.
 */
export const TIER_PRICE = [1, 3, 10, 30, 80] as const;

const proc = (id: string, name: string, icon: string, area: Area, tier: number, baseDefect: number, does: string, defs: Defs, extra: Partial<Station> = {}): Station => ({
  id, name, icon, area, tier, kind: 'process', does, baseDefect, defects: defs.map(([code, label, cls]) => ({ code, label, cls })), ...extra,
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

/** Every station, in process order. */
export const STATIONS: readonly Station[] = [
  // Board shop: the classic set's wooden board.
  proc('SOURCE', 'Sourcing', '🪵', 'WOOD', 0, 0.02, 'Receive hardwood blanks, checkers, dice and hinges', [
    ['WARPED_STOCK', 'Warped stock', 'WOOD'], ['CRACKED_BLANK', 'Cracked blank', 'WOOD']]),
  test('MOIST', 'Moisture meter', '💧', 'WOOD', 0, 500, 'Pin-meter every blank: kiln-dried stock only', { WOOD: 0.55 },
    [r('Moisture', '%', 6, 9, 7.5, 0.5)], 0.003),
  proc('CNC', 'CNC routing', '⚙️', 'WOOD', 0, 0.025, 'Mill the board panels, the playing field and the hinge pockets', [
    ['OUT_OF_TOLERANCE', 'Out of tolerance', 'DIM'], ['TOOL_CHATTER', 'Tool chatter', 'FINISH']]),
  test('CMM', 'Coordinate measuring machine', '📐', 'WOOD', 0, 1200, 'Probe flatness, pocket depth and hinge bores', { DIM: 0.75 },
    [r('Flatness', 'mm', null, 0.3, 0.12, 0.05, 2), r('Pocket depth', 'mm', 5.9, 6.1, 6, 0.03, 2)], 0.004),
  proc('CARVE', 'Carving', '🪚', 'WOOD', 0, 0.03, 'Carve the 24 points and set the contrasting inlay', [
    ['INLAY_GAP', 'Inlay gap', 'FINISH'], ['TEAR_OUT', 'Tear-out', 'WOOD']]),
  aid('CLEANRM', 'Clean spray room', '🌬️', 'WOOD', 0, 900, 'Filtered, positive-pressure booth for finishing', ['FINISH'], 0.6),
  proc('FINISH', 'Finishing', '🎨', 'WOOD', 0, 0.02, 'Sand, stain and lacquer the board', [
    ['FINISH_RUN', 'Lacquer run', 'FINISH'], ['DUST_NIB', 'Dust in finish', 'FINISH']]),
  test('VISION', 'Finish vision system', '📷', 'WOOD', 0, 1500, 'Line-scan camera grades the lacquer and the inlay', { FINISH: 0.7, WOOD: 0.3 },
    [r('Gloss', 'GU', 80, null, 88, 2.5, 0), r('Blemishes', '', null, 2, 0.4, 0.5, 0)], 0.006),

  // SMT / PCBA: the electronics under the smart board.
  aid('ESD', 'ESD-safe floor', '🧤', 'PCBA', 1, 1800, 'Conductive floor, ionisers and wrist-strap checkers', ['KIT', 'PASTE', 'PNP', 'REFLOW', 'THT', 'DEPANEL', 'FLASH'], 0.8),
  aid('DRYBOX', 'MSL dry cabinets', '🗄️', 'PCBA', 1, 1000, 'Moisture-sensitive parts stored at <5% RH', ['KIT', 'REFLOW'], 0.7),
  proc('KIT', 'Kitting', '🧾', 'PCBA', 1, 0.003, 'Kit reels and trays for the build, verify part numbers', [
    ['WRONG_REEL', 'Wrong reel loaded', 'COMP'], ['MSL_EXPOSED', 'Moisture-exposed part', 'SOLDER']]),
  proc('PASTE', 'Solder paste print', '🖨️', 'PCBA', 1, 0.006, 'Stencil-print lead-free paste onto the panel', [
    ['INSUFFICIENT_PASTE', 'Insufficient paste', 'SOLDER'], ['PASTE_BRIDGE', 'Paste bridge', 'SOLDER']]),
  test('SPI', '3D solder paste inspection', '🔍', 'PCBA', 1, 2500, 'Measure paste height and volume on every pad', { SOLDER: 0.55 },
    [r('Paste height', 'µm', 100, 160, 128, 8, 0), r('Volume', '%', 70, 130, 101, 7, 0)]),
  proc('PNP', 'Pick and place', '🤖', 'PCBA', 1, 0.005, 'Place the MCU, the BLE radio and 24 LED drivers', [
    ['MISSING_PART', 'Missing part', 'COMP'], ['REVERSED_POLARITY', 'Reversed polarity', 'COMP']]),
  aid('N2', 'Nitrogen reflow', '🫧', 'PCBA', 1, 3000, 'N₂ atmosphere in the oven: shinier, stronger joints', ['REFLOW'], 0.5),
  proc('REFLOW', 'Reflow oven', '🔥', 'PCBA', 1, 0.006, '10-zone convection reflow, 245 °C peak', [
    ['COLD_JOINT', 'Cold joint', 'SOLDER'], ['TOMBSTONE', 'Tombstoned part', 'SOLDER'], ['BGA_VOID', 'BGA voiding', 'SOLDER']]),
  test('AOI', 'Automated optical inspection', '👁️', 'PCBA', 1, 3000, 'Camera checks every joint, part and polarity mark', { SOLDER: 0.65, COMP: 0.7 },
    [r('Joints flagged', '', null, 0, 0, 0, 0)], 0.008),
  test('XRAY', 'X-ray inspection', '☢️', 'PCBA', 1, 6000, 'Looks through the BGA for voids and bridges', { SOLDER: 0.6 },
    [r('BGA voiding', '%', null, 25, 9, 4, 0)]),
  proc('THT', 'Selective solder', '♨️', 'PCBA', 1, 0.003, 'Solder the USB-C, battery connector and buzzer', [
    ['DRY_JOINT', 'Dry joint', 'SOLDER'], ['SOLDER_BALL', 'Solder ball short', 'ELEC']]),
  proc('DEPANEL', 'Depanel router', '✂️', 'PCBA', 1, 0.002, 'Route the boards out of the panel', [['MLCC_CRACK', 'Cracked capacitor', 'ELEC']]),
  test('ICT', 'In-circuit test', '🛏️', 'PCBA', 1, 4000, 'Bed of nails: every net, resistor and capacitor', { ELEC: 0.7, COMP: 0.6, SOLDER: 0.3 },
    [r('Shorts', '', null, 0, 0, 0, 0), r('Opens', '', null, 0, 0, 0, 0)]),
  test('FPROBE', 'Flying probe', '🪡', 'PCBA', 1, 2000, 'Four probes check the nets without a fixture', { ELEC: 0.5, COMP: 0.4 },
    [r('Nets probed', '', 412, null, 412, 0, 0)]),
  test('BSCAN', 'Boundary scan', '🔗', 'PCBA', 1, 1500, 'JTAG chain test of the MCU and radio pins', { ELEC: 0.3, FW: 0.25 },
    [r('Chain length', 'bits', 1234, 1234, 1234, 0, 0)], 0.003),
  proc('FLASH', 'Flash & serialise', '💾', 'PCBA', 1, 0.0025, 'Program firmware, serial number and BLE keys', [
    ['BAD_IMAGE', 'Bad firmware image', 'FW'], ['DUP_SERIAL', 'Duplicate serial', 'FW']]),
  test('FCT', 'Functional test', '🧪', 'PCBA', 1, undefined, 'Power rails, LEDs, buttons and the radio wake up', { ELEC: 0.5, FW: 0.5, COMP: 0.3, LED: 0.3 },
    [r('3V3 rail', 'V', 3.2, 3.4, 3.3, 0.02, 2), r('Boot', 'ms', null, 400, 210, 30, 0)]),
  test('BURNIN', 'Burn-in rack', '🌡️', 'PCBA', 1, 5000, '8 hours powered at 55 °C to shake out infant failures', { ELEC: 0.4, BATT: 0.35, LED: 0.25, SOLDER: 0.2 },
    [r('Resets', '', null, 0, 0, 0, 0), r('Board temp', '°C', null, 70, 58, 2, 0)], 0.003),
  test('CURRENT', 'Sleep-current test', '🔋', 'PCBA', 1, 1200, 'Measure deep-sleep current with a picoammeter', { ELEC: 0.3, BATT: 0.4, FW: 0.2 },
    [r('Sleep current', 'µA', null, 25, 11, 2.5)]),

  // Smart board: the electronics go into the board.
  proc('LEDBAR', 'LED light pipes', '💡', 'SMART', 1, 0.004, 'Fit light pipes under the 24 points and the bar', [
    ['LED_DEAD', 'Dead LED', 'LED'], ['PIPE_MISALIGN', 'Light pipe misaligned', 'LED']]),
  test('LEDTEST', 'LED spectrometer', '🌈', 'SMART', 1, 1500, 'Colour and brightness of every point', { LED: 0.8 },
    [r('Brightness', 'cd/m²', 180, 260, 220, 12, 0), r('Colour Δu′v′', '', null, 0.007, 0.003, 0.0012, 4)]),
  proc('HARNESS', 'Wire harness', '🔌', 'SMART', 1, 0.003, 'Route the harness, USB-C port and hinge flex cable', [
    ['MISWIRE', 'Miswired harness', 'ELEC'], ['PINCHED_CABLE', 'Pinched flex cable', 'ELEC']]),
  proc('BLE', 'Bluetooth module', '📶', 'SMART', 1, 0.0035, 'Fit the antenna, tune the match, store pairing keys', [
    ['BT_FREQ_ERROR', 'Radio off frequency', 'RF'], ['PAIRING_FAIL', 'Will not pair', 'BT']]),
  test('BTTEST', 'Bluetooth test', '📲', 'SMART', 1, 2000, 'Pair with a golden phone, read RSSI at 1 m', { BT: 0.8, RF: 0.25 },
    [r('Pairing', 's', null, 3, 1.2, 0.3), r('RSSI @1 m', 'dBm', -65, null, -52, 3, 0)]),
  test('RFTEST', 'RF test', '📻', 'SMART', 1, 4500, 'Conducted test: carrier frequency error, noise floor and TX power', { RF: 0.8, BT: 0.35 },
    [r('Freq error', 'kHz', -150, 150, 0, 35, 0), r('Noise floor', 'dBm', null, -90, -97, 2, 0), r('TX power', 'dBm', 0, 8, 4, 0.8)]),

  // Tracker.
  proc('BATT', 'Battery pack', '🔋', 'TRACK', 2, 0.004, 'Spot-weld the cells, fit the BMS and fuel gauge', [
    ['WEAK_WELD', 'Weak cell weld', 'BATT'], ['CELL_IMBALANCE', 'Cell imbalance', 'BATT']]),
  proc('GNSSMOD', 'GNSS + LTE module', '🛰️', 'TRACK', 2, 0.004, 'Fit the GNSS/LTE-M module and the patch antenna', [
    ['ANT_DETUNED', 'Antenna detuned', 'GNSS'], ['UFL_UNSEATED', 'U.FL not seated', 'RF']]),
  proc('SIM', 'eSIM provisioning', '📇', 'TRACK', 2, 0.003, 'Download the eSIM profile, register on the network', [['PROVISION_FAIL', 'eSIM not provisioned', 'NET']]),
  proc('TRKFW', 'Tracker firmware', '🗺️', 'TRACK', 2, 0.0025, 'Load geofence and tamper-alert firmware', [['GEOFENCE_BUG', 'Geofence firmware bug', 'FW']]),
  test('BATTEST', 'Battery test', '🪫', 'TRACK', 2, 3000, 'Charge, discharge and fuel-gauge accuracy', { BATT: 0.8 },
    [r('Capacity', 'mAh', 3200, null, 3420, 60, 0), r('Gauge error', '%', -3, 3, 0, 0.8)]),
  test('GNSSTEST', 'GNSS simulator', '🌐', 'TRACK', 2, 5000, 'Simulated sky: time to first fix and C/N0', { GNSS: 0.8 },
    [r('TTFF', 's', null, 35, 24, 4, 0), r('C/N0', 'dB-Hz', 38, null, 43, 1.5, 0)]),
  test('LTETEST', 'LTE-M attach test', '📦', 'TRACK', 2, 3500, 'Shielded box with a network emulator: attach and send a fix', { NET: 0.8, RF: 0.3 },
    [r('Attach', 's', null, 20, 8, 2.5, 0), r('RSRP', 'dBm', -110, null, -88, 4, 0)]),
  test('RANGE', 'Distance & relay test', '📏', 'TRACK', 2, 4000, 'Outdoor range: link at distance, then relay through two sets', { RF: 0.5, BT: 0.5, NET: 0.35, GNSS: 0.2 },
    [r('Range', 'm', 80, null, 112, 10, 0), r('Relay hops', '', 2, null, 2, 0, 0), r('Relay latency', 'ms', null, 250, 140, 25, 0)]),
  test('OTA', 'OTA anechoic chamber', '🔇', 'TRACK', 2, 9000, 'Radiated TRP and TIS in a shielded chamber', { RF: 0.85, GNSS: 0.5, BT: 0.4 },
    [r('TRP', 'dBm', 18, null, 21, 0.8), r('TIS', 'dBm', null, -100, -104, 1.2)]),
  test('TAMPER', 'Tamper & geofence test', '🚨', 'TRACK', 2, 2000, 'Open the case and leave the fence: both alerts must arrive', { FW: 0.6, NET: 0.3 },
    [r('Alert delay', 's', null, 30, 11, 4, 0)]),

  // Rugged case and protected electronics.
  proc('MACH', 'Case machining', '🏭', 'CASE', 3, 0.004, 'Machine the 6061 aluminium case halves', [
    ['CASE_BURR', 'Burr on sealing face', 'SEAL'], ['CASE_OOT', 'Case out of tolerance', 'DIM']]),
  proc('ANOD', 'Hard anodise', '🧪', 'CASE', 3, 0.0025, 'MIL-A-8625 Type III hard anodise, 50 µm', [['THIN_ANODISE', 'Anodise too thin', 'COAT']]),
  test('SALT', 'Salt fog chamber', '🧂', 'CASE', 3, 5000, 'MIL-STD-810H method 509, coupons from each batch', { COAT: 0.8 },
    [r('Coating', 'µm', 40, null, 51, 3, 0), r('Corrosion spots', '', null, 0, 0, 0, 0)]),
  aid('PLASMA', 'Plasma treatment', '⚡', 'CASE', 3, 2500, 'Plasma-clean surfaces so coatings and gaskets stick', ['CONF', 'POT', 'GASKET'], 0.6),
  proc('CONF', 'Conformal coating', '🖌️', 'CASE', 3, 0.0025, 'Spray conformal coat over the PCBA', [['COAT_SKIP', 'Coating skip', 'COAT']]),
  proc('POT', 'Potting', '🫙', 'CASE', 3, 0.003, 'Pot the tracker and battery in epoxy (no rework after this)', [['POT_VOID', 'Void in potting', 'SHOCK']], { seals: true }),
  proc('SECURE', 'Secure element', '🔐', 'CASE', 3, 0.002, 'Inject the tracker\'s crypto keys into the secure element', [['KEY_INJECT_FAIL', 'Key injection failed', 'SEC']]),
  test('CRYPTEST', 'Crypto attestation', '🗝️', 'CASE', 3, 3000, 'Challenge the secure element and verify the certificate chain', { SEC: 0.9 },
    [r('Attest', 'ms', null, 500, 180, 40, 0)], 0.002),
  test('TEMPEST', 'TEMPEST emission scan', '🕵️', 'CASE', 3, 12000, 'Scan for compromising emanations from the electronics', { SEC: 0.3, RF: 0.5, ELEC: 0.2 },
    [r('Emission margin', 'dB', 6, null, 14, 2.5, 0)]),

  // Mechatronics: magnets, gantry, sensors and the AI.
  proc('MAGNET', 'Magnet insertion', '🧲', 'MECHA', 4, 0.005, 'Press N52 magnets into all 30 checkers', [
    ['MAG_POLARITY', 'Magnet upside down', 'MAGNET'], ['WEAK_MAGNET', 'Weak magnet', 'MAGNET']]),
  test('MAGTEST', 'Magnet pull-force gauge', '🧷', 'MECHA', 4, 3000, 'Pull force and polarity of every checker', { MAGNET: 0.9 },
    [r('Pull force', 'N', 9, null, 11.5, 0.6), r('Polarity', '', 30, 30, 30, 0, 0)]),
  proc('GANTRY', 'XY gantry', '🏗️', 'MECHA', 4, 0.005, 'Build the belt-driven XY gantry under the playfield', [
    ['BELT_SLACK', 'Belt slack', 'MOTION'], ['RAIL_MISALIGN', 'Rail misaligned', 'MOTION']]),
  proc('STEPPER', 'Stepper drives', '🔄', 'MECHA', 4, 0.003, 'Fit the stepper motors and silent drivers', [['MOTOR_STALL', 'Motor stalls', 'MOTION']]),
  proc('HALL', 'Hall-sensor array', '🧭', 'MECHA', 4, 0.003, 'Hall sensors under all 24 points and the bar', [['DEAD_SENSOR', 'Dead Hall sensor', 'SENSOR']]),
  test('HALLTEST', 'Hall-array map test', '🗺️', 'MECHA', 4, 2500, 'Sweep a magnet over the board and map every sensor', { SENSOR: 0.85 },
    [r('Sensors OK', '', 26, null, 26, 0, 0)]),
  proc('CAM', 'Dice camera', '🎥', 'MECHA', 4, 0.0025, 'Fit and focus the camera that reads the dice', [['CAM_FOCUS', 'Camera out of focus', 'SENSOR']]),
  proc('NPU', 'AI module', '🧠', 'MECHA', 4, 0.0025, 'Fit the NPU and load the move-engine model', [['MODEL_MISMATCH', 'Wrong AI model build', 'AI']]),
  proc('CALIB', 'Gantry calibration', '🎯', 'MECHA', 4, 0.004, 'Home the gantry and teach the 26 checker positions', [['CALIB_DRIFT', 'Calibration drift', 'MOTION']]),
  test('GANTRYT', 'Gantry repeatability', '📍', 'MECHA', 4, 5000, '1,000 moves, measure where each checker lands', { MOTION: 0.8 },
    [r('Repeatability', 'mm', null, 0.5, 0.21, 0.06, 2), r('Missed moves', '', null, 0, 0, 0, 0)]),
  test('ACOUST', 'Acoustic test', '🔊', 'MECHA', 4, 2000, 'Gantry noise in a quiet room', { MOTION: 0.4 },
    [r('Noise', 'dBA', null, 30, 24, 2, 0)], 0.008),
  test('DICEVIS', 'Dice recognition test', '🎲', 'MECHA', 4, 3000, '600 rolls, the camera must read every one', { SENSOR: 0.5, AI: 0.3 },
    [r('Read rate', '%', 99.5, null, 99.9, 0.1)]),
  test('AITEST', 'AI move test', '♟️', 'MECHA', 4, 8000, '10,000 positions: legal moves only, and it must play well', { AI: 0.85 },
    [r('Illegal moves', '', null, 0, 0, 0, 0), r('Equity loss', 'mEMG', null, 35, 22, 4, 0)]),
  test('SELFPLAY', 'Self-play endurance', '♾️', 'MECHA', 4, 12000, '200 games against itself, overnight', { MOTION: 0.4, MAGNET: 0.3, AI: 0.4, SENSOR: 0.3 },
    [r('Games', '', 200, null, 200, 0, 0), r('Faults', '', null, 0, 0, 0, 0)], 0.003),

  // Assembly.
  proc('ASSY', 'Assembly', '🔩', 'ASSY', 0, 0.02, 'Fit hinges and latch; add 30 checkers, 4 dice, the cube and 2 cups', [
    ['MISSING_PIECE', 'Missing piece', 'COUNT'], ['HINGE_MISALIGN', 'Hinge misaligned', 'MECH']]),
  test('WEIGH', 'Checkweigher', '⚖️', 'ASSY', 0, 800, 'Weigh each set: a missing checker shows', { COUNT: 0.8 },
    [r('Weight', 'kg', 2.38, 2.46, 2.42, 0.01, 3)], 0.004),
  test('HINGE', 'Hinge cycle tester', '🚪', 'ASSY', 0, 1000, 'Open and close 50 times, measure the torque', { MECH: 0.6 },
    [r('Hinge torque', 'N·m', 0.4, 0.9, 0.65, 0.06, 2)], 0.004),

  // Sealing the rugged case.
  aid('ROBOGLUE', 'Robot dispenser', '🦾', 'SEAL', 3, 4000, '6-axis robot lays the gasket bead', ['GASKET'], 0.5),
  proc('GASKET', 'Gasket dispensing', '➰', 'SEAL', 3, 0.006, 'Dispense the form-in-place silicone gasket', [
    ['GASKET_GAP', 'Gap in gasket', 'SEAL'], ['BEAD_BREAK', 'Broken gasket bead', 'SEAL']]),
  test('GASKTEST', 'Gasket compression test', '🗜️', 'SEAL', 3, 2500, 'Compression and set of the gasket bead', { SEAL: 0.5 },
    [r('Compression', '%', 20, 35, 27, 2.5, 0), r('Bead width', 'mm', 2.6, 3.4, 3, 0.12, 2)]),
  proc('VENT', 'Vent membrane', '🫁', 'SEAL', 3, 0.0025, 'Fit the ePTFE pressure-equalising vent', [['VENT_TORN', 'Torn vent membrane', 'SEAL']]),
  aid('SMARTDRV', 'Smart torque drivers', '🪛', 'SEAL', 3, 1500, 'Drivers that log every screw and refuse a bad one', ['TORQUE'], 0.4),
  proc('TORQUE', 'Case closing', '🔧', 'SEAL', 3, 0.003, 'Torque 12 case screws with threadlocker', [
    ['UNDER_TORQUE', 'Screw under-torqued', 'SEAL'], ['STRIPPED_THREAD', 'Stripped thread', 'MECH']]),
  proc('LATCH', 'Rugged latches', '🔒', 'SEAL', 3, 0.0025, 'Fit the latches, hinges and lanyard points', [['LATCH_LOOSE', 'Loose latch', 'SHOCK']]),
  proc('FOAM', 'Foam inserts', '🧽', 'SEAL', 3, 0.002, 'Cut-and-pluck foam that holds every piece', [['FOAM_MISCUT', 'Foam miscut', 'COUNT']]),

  // Environmental lab.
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
  aid('LASER', 'Laser marking', '🔦', 'PACK', 0, 1200, 'Laser-mark serials and barcodes: no labels to peel or swap', ['PACK'], 0.6),
  proc('PACK', 'Pack & label', '📦', 'PACK', 0, 0.015, 'Box, label and scan each set for shipping', [
    ['LABEL_MISMATCH', 'Label mismatch', 'PACK'], ['BOX_DAMAGE', 'Box damage', 'PACK']]),
  test('LABELV', 'Label verifier', '🏷️', 'PACK', 0, 700, 'Grade the barcode and match it to the serial', { PACK: 0.6 },
    [r('Barcode grade', '', 3, null, 3.6, 0.2)], 0.003),
  test('DROP', 'Packaged drop test', '📉', 'PACK', 0, 1500, 'ISTA 3A drops on sampled boxes', { PACK: 0.4, SHOCK: 0.2 },
    [r('Drops', '', 17, null, 17, 0, 0)], 0.004),
];

export const STATION: Record<StationId, Station> = Object.fromEntries(STATIONS.map((s) => [s.id, s]));
export const STATION_IDS: readonly StationId[] = STATIONS.map((s) => s.id);

/** Stations that can be bought (the rest come with their product). */
export const SHOP_STATIONS: readonly Station[] = STATIONS.filter((s) => s.price !== undefined);

/** Every defect code with its label, for the dashboard. */
export const DEFECT_LABEL: Record<string, string> = Object.fromEntries(STATIONS.flatMap((s) => s.defects.map((d) => [d.code, d.label])));

/** The stations a run of `product` goes through, given the stations bought. */
export function routeFor(product: ProductId, installed: readonly StationId[]): Station[] {
  const tier = PRODUCT[product].tier;
  return STATIONS.filter((s) => s.tier <= tier && (s.price === undefined || installed.includes(s.id)));
}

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
  /** Failure rate over the last LOOKBACK_LOTS lots that shuts the factory down. */
  shutdownPct: 20,
  /** Failure rate that raises the quality warning alarm. */
  warnPct: 12,
  /** How much demand and wear push defect rates up each lot (compounding). */
  ramp: 0.12,
} as const;

export const LOOKBACK_LOTS = 3;
/** A kaizen card is offered after every this many lots. */
export const KAIZEN_EVERY = 3;

// ---- permanent upgrades (bought with capital after a shutdown) -------------

export type UpgradeId =
  | 'sourcing' | 'cnc' | 'carving' | 'finishing' | 'assembly' | 'firmware' | 'quality' | 'packaging' | 'lean'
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
  { id: 'sourcing', name: 'Kiln-dried hardwood supplier', icon: '🪵', perLevel: 'Sourcing defects −15%', baseCost: 300, tier: 0, cut: { stations: ['SOURCE'], mult: 0.85 } },
  { id: 'cnc', name: 'Carbide tooling + tool-wear monitoring', icon: '⚙️', perLevel: 'CNC defects −18%', baseCost: 350, tier: 0, cut: { stations: ['CNC'], mult: 0.82 } },
  { id: 'carving', name: 'Carving & inlay automation', icon: '🪚', perLevel: 'Carving defects −18%', baseCost: 400, tier: 0, cut: { stations: ['CARVE'], mult: 0.82 } },
  { id: 'finishing', name: 'Spray booth + dust control', icon: '🎨', perLevel: 'Finishing defects −18%', baseCost: 300, tier: 0, cut: { stations: ['FINISH'], mult: 0.82 } },
  { id: 'assembly', name: 'Poka-yoke assembly jigs', icon: '🔩', perLevel: 'Assembly defects −18%', baseCost: 300, tier: 0, cut: { stations: ['ASSY'], mult: 0.82 } },
  { id: 'firmware', name: 'Test station firmware', icon: '🔬', perLevel: 'Every test station catches +6% more, false fails −30%', baseCost: 450, tier: 0 },
  { id: 'quality', name: 'Quality system (SPC, training)', icon: '📈', perLevel: 'Rework saves +8% more sets; defect rates climb 4% slower', baseCost: 500, tier: 0 },
  { id: 'packaging', name: 'Packaging & labelling automation', icon: '📦', perLevel: 'Packing defects −20%; label scan catches +15%', baseCost: 300, tier: 0, cut: { stations: ['PACK'], mult: 0.8 } },
  { id: 'lean', name: 'Lean line balancing', icon: '⏱️', perLevel: '+1 set per lot, +8% margin per set', baseCost: 600, tier: 0 },
  { id: 'electronics', name: 'Electronics process control', icon: '🔌', perLevel: 'SMT, smart-board and tracker defects −15%', baseCost: 3000, tier: 1, cut: { areas: ['PCBA', 'SMART', 'TRACK'], mult: 0.85 } },
  { id: 'sealing', name: 'Rugged build discipline', icon: '🛡️', perLevel: 'Case and sealing defects −15%', baseCost: 40000, tier: 3, cut: { areas: ['CASE', 'SEAL'], mult: 0.85 } },
  { id: 'mechatronics', name: 'Mechatronics engineering', icon: '🧲', perLevel: 'Magnet, gantry, sensor and AI defects −15%', baseCost: 150000, tier: 4, cut: { areas: ['MECHA'], mult: 0.85 } },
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
  | 'gasket_lot' | 'cure_profile' | 'defence_contract' | 'magnet_sorter' | 'pinned_model';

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
