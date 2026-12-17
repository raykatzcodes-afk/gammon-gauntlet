// What the factory is made of: the stations on the line, the defects each one
// can cause, the permanent upgrades bought between runs and the kaizen cards
// offered during a run. Pure data; the rules that use it are in sim.ts.

export type StationId = 'SOURCE' | 'CNC' | 'CARVE' | 'FINISH' | 'ASSY' | 'TEST' | 'PACK';

export interface Station {
  id: StationId;
  name: string;
  icon: string;
  /** What happens to a backgammon set here. */
  does: string;
  /** Chance a set picks up a defect here on lot 1, before upgrades. */
  baseDefect: number;
  /** Defect codes this station can cause, as the MES records them. */
  defects: { code: string; label: string }[];
}

/** The line, in process order. Every set visits every station. */
export const STATIONS: readonly Station[] = [
  {
    id: 'SOURCE', name: 'Sourcing', icon: '🪵', does: 'Receive hardwood blanks, checkers, dice and hinges',
    baseDefect: 0.02,
    defects: [{ code: 'WARPED_STOCK', label: 'Warped stock' }, { code: 'CRACKED_BLANK', label: 'Cracked blank' }],
  },
  {
    id: 'CNC', name: 'CNC routing', icon: '⚙️', does: 'Mill the board panels, the playing field and the hinge pockets',
    baseDefect: 0.025,
    defects: [{ code: 'OUT_OF_TOLERANCE', label: 'Out of tolerance' }, { code: 'TOOL_CHATTER', label: 'Tool chatter' }],
  },
  {
    id: 'CARVE', name: 'Carving', icon: '🪚', does: 'Carve the 24 points and set the contrasting inlay',
    baseDefect: 0.03,
    defects: [{ code: 'INLAY_GAP', label: 'Inlay gap' }, { code: 'TEAR_OUT', label: 'Tear-out' }],
  },
  {
    id: 'FINISH', name: 'Finishing', icon: '🎨', does: 'Sand, stain and lacquer the board',
    baseDefect: 0.02,
    defects: [{ code: 'FINISH_RUN', label: 'Lacquer run' }, { code: 'DUST_NIB', label: 'Dust in finish' }],
  },
  {
    id: 'ASSY', name: 'Assembly', icon: '🔩', does: 'Fit hinges and latch; add 30 checkers, 4 dice, the cube and 2 cups',
    baseDefect: 0.02,
    defects: [{ code: 'MISSING_PIECE', label: 'Missing piece' }, { code: 'HINGE_MISALIGN', label: 'Hinge misaligned' }],
  },
  {
    id: 'TEST', name: 'Test fixture', icon: '🔬', does: 'Fixture checks flatness, hinge, piece count and finish',
    baseDefect: 0.01,
    defects: [{ code: 'FIXTURE_FALSE_FAIL', label: 'Fixture false fail' }],
  },
  {
    id: 'PACK', name: 'Pack & label', icon: '📦', does: 'Box, label and scan each set for shipping',
    baseDefect: 0.015,
    defects: [{ code: 'LABEL_MISMATCH', label: 'Label mismatch' }, { code: 'BOX_DAMAGE', label: 'Box damage' }],
  },
];

export const STATION: Record<StationId, Station> = Object.fromEntries(STATIONS.map((s) => [s.id, s])) as Record<StationId, Station>;

/** Every defect code with its label, for the dashboard. */
export const DEFECT_LABEL: Record<string, string> = Object.fromEntries(
  STATIONS.flatMap((s) => s.defects.map((d) => [d.code, d.label])),
);

/** Line settings before any upgrade. */
export const BASE = {
  lotSize: 10,
  /** Share of defective sets the test fixture catches. */
  detection: 0.6,
  /** Share of sets caught at test that rework saves; the rest are scrapped. */
  reworkSuccess: 0.5,
  /** Share of packing defects the pack station's scan catches (and repacks). */
  packCheck: 0,
  /** Profit per good set shipped. */
  margin: 25,
  /** Warranty cost of a defective set that reached a customer. */
  returnCost: 40,
  /** Failure rate over the last LOOKBACK_LOTS lots that shuts the factory down. */
  shutdownPct: 20,
  /** Failure rate that raises the quality warning alarm. */
  warnPct: 12,
  /** How much demand and wear push defect rates up each lot (compounding). */
  ramp: 0.1,
} as const;

export const LOOKBACK_LOTS = 3;
/** A kaizen card is offered after every this many lots. */
export const KAIZEN_EVERY = 3;

// ---- permanent upgrades (bought with capital after a shutdown) -------------

export type UpgradeId = 'sourcing' | 'cnc' | 'carving' | 'finishing' | 'assembly' | 'firmware' | 'quality' | 'packaging' | 'lean';

export interface Upgrade {
  id: UpgradeId;
  name: string;
  icon: string;
  /** What one level does, in plain words. */
  perLevel: string;
  baseCost: number;
}

export const MAX_LEVEL = 5;

export const UPGRADES: readonly Upgrade[] = [
  { id: 'sourcing', name: 'Kiln-dried hardwood supplier', icon: '🪵', perLevel: 'Sourcing defects −15%', baseCost: 300 },
  { id: 'cnc', name: 'Carbide tooling + tool-wear monitoring', icon: '⚙️', perLevel: 'CNC defects −18%', baseCost: 350 },
  { id: 'carving', name: 'Carving & inlay automation', icon: '🪚', perLevel: 'Carving defects −18%', baseCost: 400 },
  { id: 'finishing', name: 'Spray booth + dust control', icon: '🎨', perLevel: 'Finishing defects −18%', baseCost: 300 },
  { id: 'assembly', name: 'Poka-yoke assembly jigs', icon: '🔩', perLevel: 'Assembly defects −18%', baseCost: 300 },
  { id: 'firmware', name: 'Test fixture firmware', icon: '🔬', perLevel: 'Fixture catches +6% more defects, false fails −30%', baseCost: 450 },
  { id: 'quality', name: 'Quality system (SPC, training)', icon: '📈', perLevel: 'Rework saves +8% more sets; defect rates climb 7% slower', baseCost: 500 },
  { id: 'packaging', name: 'Packaging & labelling automation', icon: '📦', perLevel: 'Packing defects −20%; label scan catches +15%', baseCost: 300 },
  { id: 'lean', name: 'Lean line balancing', icon: '⏱️', perLevel: '+1 set per lot, +$2 margin per set', baseCost: 600 },
];

export const UPGRADE: Record<UpgradeId, Upgrade> = Object.fromEntries(UPGRADES.map((u) => [u.id, u])) as Record<UpgradeId, Upgrade>;

export type Levels = Partial<Record<UpgradeId, number>>;

/** Each level costs 60% more than the one before. */
export const upgradeCost = (id: UpgradeId, level: number) => Math.round((UPGRADE[id].baseCost * 1.6 ** level) / 10) * 10;

// ---- kaizen cards (picked during a run, gone at shutdown) -------------------

export type KaizenId =
  | 'supplier_audit' | 'fresh_end_mills' | 'inlay_gauge' | 'humidity_control' | 'checker_scale'
  | 'firmware_hotfix' | 'label_lock' | 'rework_cell' | 'gemba_walk' | 'premium_walnut' | 'overtime' | 'andon_cord';

export interface Kaizen {
  id: KaizenId;
  name: string;
  icon: string;
  text: string;
}

export const KAIZENS: readonly Kaizen[] = [
  { id: 'supplier_audit', name: 'Supplier audit', icon: '📋', text: 'Sourcing defects halved' },
  { id: 'fresh_end_mills', name: 'Fresh end mills', icon: '⚙️', text: 'CNC defects halved' },
  { id: 'inlay_gauge', name: 'Inlay depth gauge', icon: '📏', text: 'Carving defects halved' },
  { id: 'humidity_control', name: 'Humidity control', icon: '💧', text: 'Finishing defects halved' },
  { id: 'checker_scale', name: 'Checker count scale', icon: '⚖️', text: 'Weighs each set: assembly defects −60%' },
  { id: 'firmware_hotfix', name: 'Fixture firmware hotfix', icon: '💾', text: 'Fixture catches +10% more, false fails halved' },
  { id: 'label_lock', name: 'Label template lock', icon: '🏷️', text: 'Packing defects −60%' },
  { id: 'rework_cell', name: 'Dedicated rework cell', icon: '🧰', text: 'Rework saves +15% more sets' },
  { id: 'gemba_walk', name: 'Daily gemba walk', icon: '🚶', text: 'All defects −10%' },
  { id: 'premium_walnut', name: 'Premium walnut line', icon: '💰', text: '+$8 margin per set, but sourcing defects +20%' },
  { id: 'overtime', name: 'Overtime shift', icon: '🌙', text: '+3 sets per lot, but all defects +10%' },
  { id: 'andon_cord', name: 'Andon cord', icon: '🚨', text: 'Shutdown limit +3 points' },
];

export const KAIZEN: Record<KaizenId, Kaizen> = Object.fromEntries(KAIZENS.map((k) => [k.id, k])) as Record<KaizenId, Kaizen>;
