// The database cluster's own running log: one JSON object per line, like the
// MES's game log (server/runLog.ts), in <dir>/<src>-YYYY-MM-DD.jsonl (UTC day).
// Each writer has its own file, so containers never append to the same one:
//   db-failover-*.jsonl   the failover controller (who is primary, every promotion and rejoin)
//   db-router-*.jsonl     the MES's router (which node it writes to and reads from, how long it waited)
//   db-analytics-*.jsonl  the analytics loader
//   db-backup-*.jsonl     the backup jobs (docker/db/backup.sh writes the same shape)

import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

export interface DbLogEntry {
  /** ISO time the entry was made. */
  t: string;
  src: string;
  kind: string;
  [field: string]: unknown;
}

export interface DbLogOptions {
  /** Who is writing, e.g. db-failover: also the file's name. */
  src: string;
  /** Folder for the file; leave out to keep the entries in memory only. */
  dir?: string;
  now?: () => number;
  /** Appends one line to a file; defaults to the file system. */
  append?: (file: string, line: string) => void;
  /** Also print each entry here, e.g. console.log (so `docker logs` shows it). */
  echo?: (s: string) => void;
}

export class DbLog {
  readonly src: string;
  readonly now: () => number;
  /** Everything added since the start (bounded), for tests and for the last lines of a report. */
  readonly entries: DbLogEntry[] = [];
  private dir?: string;
  private append: (file: string, line: string) => void;
  private echo?: (s: string) => void;

  constructor(o: DbLogOptions) {
    this.src = o.src;
    this.dir = o.dir;
    this.now = o.now ?? Date.now;
    this.echo = o.echo;
    this.append = o.append ?? ((file, line) => {
      mkdirSync(this.dir!, { recursive: true });
      appendFileSync(file, line);
    });
  }

  add(kind: string, fields: Record<string, unknown> = {}): DbLogEntry {
    const e: DbLogEntry = { t: new Date(this.now()).toISOString(), src: this.src, kind, ...fields };
    this.entries.push(e);
    if (this.entries.length > 2000) this.entries.splice(0, 1000);
    this.echo?.(`[${this.src}] ${kind} ${JSON.stringify(fields)}`);
    if (this.dir) {
      try {
        this.append(join(this.dir, `${this.src}-${e.t.slice(0, 10)}.jsonl`), JSON.stringify(e) + '\n');
      } catch (err) {
        // A full or read-only disk must not stop a failover.
        this.echo?.(`[${this.src}] log write failed: ${(err as Error).message}`);
      }
    }
    return e;
  }

  /** The kinds logged so far, in order (what the tests read). */
  kinds(): string[] {
    return this.entries.map((e) => e.kind);
  }
}
