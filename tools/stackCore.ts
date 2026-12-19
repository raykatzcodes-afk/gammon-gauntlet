// A stack for each run: the whole factory in Docker Compose (docker-compose.yml)
// under its own project name, with its own ports, volumes and shared folder, so
// several runs (soak tests, a failover drill, a play session) sit side by side
// and none can touch another's data. This file is the arithmetic; tools/stack.ts
// runs Docker with it.

export interface StackPorts {
  /** The game and dashboard (frontend). */
  web: number;
  /** The MES API (backend). */
  api: number;
  /** HSMS, where lines connect (backend). */
  hsms: number;
  /** The database nodes db-1 .. db-4, in order. */
  db: [number, number, number, number];
  /** The analytics node. */
  analytics: number;
}

export interface Stack {
  /** The run's name as given, made safe. */
  name: string;
  /** The Docker Compose project: containers are <project>-db-1-1, volumes <project>_db-1. */
  project: string;
  /** 0 = the default ports of docker-compose.yml. */
  slot: number;
  ports: StackPorts;
  /** The shared folder on the host (logs/ and backups/ inside), relative to the repo. */
  shared: string;
}

export const DEFAULT_STACK = 'default';
/** The first port of slot 1; each slot takes PORT_STEP ports from there. */
export const PORT_BASE = 18000;
export const PORT_STEP = 20;
export const MAX_SLOT = 200;

/** A run name as a Compose project can carry it: lower case letters, digits and dashes, 32 at most. */
export function stackName(run: string): string {
  const name = run.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32).replace(/-+$/, '');
  if (!name) throw new Error(`"${run}" is not a usable stack name (use letters, digits and dashes)`);
  return name;
}

export const projectOf = (name: string) => (name === DEFAULT_STACK ? 'gammon-gauntlet' : `gg-${name}`);

/** The host ports of a slot. Slot 0 is what docker-compose.yml publishes by default. */
export function portsFor(slot: number): StackPorts {
  if (!Number.isInteger(slot) || slot < 0 || slot > MAX_SLOT) throw new Error(`slot ${slot} is out of range (0-${MAX_SLOT})`);
  if (slot === 0) return { web: 8080, api: 8081, hsms: 5000, db: [3311, 3312, 3313, 3314], analytics: 3315 };
  const base = PORT_BASE + (slot - 1) * PORT_STEP;
  return { web: base, api: base + 1, hsms: base + 2, db: [base + 11, base + 12, base + 13, base + 14], analytics: base + 15 };
}

export const allPorts = (p: StackPorts): number[] => [p.web, p.api, p.hsms, ...p.db, p.analytics];

export function stackFor(run: string, slot: number): Stack {
  const name = stackName(run);
  return { name, project: projectOf(name), slot, ports: portsFor(slot), shared: `./shared/${name}` };
}

/** The first slot whose ports are all free and that no other stack has taken. The default stack is always slot 0. */
export function chooseSlot(name: string, taken: readonly number[], portFree: (port: number) => boolean): number {
  if (name === DEFAULT_STACK) return 0;
  for (let slot = 1; slot <= MAX_SLOT; slot++) {
    if (taken.includes(slot)) continue;
    if (allPorts(portsFor(slot)).every(portFree)) return slot;
  }
  throw new Error('no free port range for another stack: take some down first (npm run stack -- list)');
}

/** The environment docker-compose.yml reads (its ${GG_...} variables). */
export function stackEnv(s: Stack): Record<string, string> {
  return {
    GG_STACK: s.name,
    GG_SHARED: s.shared,
    GG_WEB_PORT: String(s.ports.web),
    GG_API_PORT: String(s.ports.api),
    GG_HSMS_PORT: String(s.ports.hsms),
    GG_DB1_PORT: String(s.ports.db[0]),
    GG_DB2_PORT: String(s.ports.db[1]),
    GG_DB3_PORT: String(s.ports.db[2]),
    GG_DB4_PORT: String(s.ports.db[3]),
    GG_ANALYTICS_PORT: String(s.ports.analytics),
  };
}

export interface UpOptions {
  /** Headless lines to start (default 2, as docker-compose.yml says). */
  lines?: number;
  /** Leave the analytics node and its loader out (they are the heaviest part). */
  analytics?: boolean;
  /** Build the images first. */
  build?: boolean;
}

/** `docker compose ...` arguments for a stack. */
export const composeArgs = (s: Stack, ...rest: string[]) => ['compose', '-p', s.project, '-f', 'docker-compose.yml', ...rest];

export function upArgs(s: Stack, o: UpOptions = {}): string[] {
  const args = composeArgs(s, 'up', '-d');
  if (o.build) args.push('--build');
  if (o.lines !== undefined) args.push('--scale', `line=${o.lines}`);
  if (o.analytics === false) args.push('--scale', 'db-analytics=0', '--scale', 'db-analytics-loader=0');
  return args;
}

/** The container of a service in a stack (the first, when there are several). */
export const containerOf = (s: Stack, service: string) => `${s.project}-${service}-1`;

/** What to tell someone who just started a stack. */
export function describeStack(s: Stack): string[] {
  return [
    `stack ${s.name} (project ${s.project})`,
    `  game       http://localhost:${s.ports.web}`,
    `  dashboard  http://localhost:${s.ports.web}/#mes`,
    `  API        http://localhost:${s.ports.api}/api/health`,
    `  HSMS       localhost:${s.ports.hsms}`,
    `  databases  localhost:${s.ports.db.join(', ')} (db-1 .. db-4), ${s.ports.analytics} (analytics)`,
    `  shared     ${s.shared}/logs, ${s.shared}/backups`,
  ];
}

/**
 * The folders of a stack's shared folder, parents first. They are made before Docker starts: a bind-mount folder
 * that is missing is made by Docker itself, and on Linux that makes it root's, where the user who started the
 * stack can then neither write nor clean up (finding F-021).
 */
export const sharedFolders = (s: Stack): string[] => [s.shared, `${s.shared}/logs`, `${s.shared}/backups`];

/** The images built from this checkout (the database images are built from docker/db and change rarely). */
export const APP_IMAGES = ['gammon-gauntlet:local', 'gammon-gauntlet-web:local'] as const;
/** What goes into them: a change here means the images no longer show the code. */
export const APP_SOURCES = ['src', 'server', 'tools', 'public', 'index.html', 'package.json', 'package-lock.json', 'vite.config.ts', 'Dockerfile', 'docker/frontend'] as const;

/**
 * The images that do not hold the code as it is now: never built, or built before the source last changed.
 * `docker compose up` starts whatever image is there and says nothing, so a stack went on serving the game
 * of two hours earlier (finding F-024). Times are in ms.
 */
export function staleImages(builtAt: Readonly<Record<string, number | undefined>>, sourceChangedAt: number): string[] {
  return Object.keys(builtAt).filter((image) => {
    const at = builtAt[image];
    return at === undefined || at < sourceChangedAt;
  });
}
