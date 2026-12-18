// Static checks on the SQL migrations, no database needed:
//   - no MariaDB/MySQL reserved word is used as an unquoted identifier (a lots
//     column named `escaped` once broke the schema on MariaDB)
//   - the v_* views expose exactly the columns of the reporting contract, and
//     every column the MES store reads from them (v_high_scores once lacked
//     `status`, which the dashboard's high scores read)

import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPORTING_VIEWS } from './reportingViews.ts';
import { splitStatements } from './migrate.ts';

const DIR = join(import.meta.dirname, 'migrations');
const STORE = readFileSync(join(import.meta.dirname, '..', 'mes', 'mariaDbStore.ts'), 'utf8');
const migrations = readdirSync(DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .map((f) => ({ file: f, sql: readFileSync(join(DIR, f), 'utf8') }));

/** Without comments and string literals; backticked identifiers become `_` (quoted is fine). */
const code = (sql: string) =>
  sql
    .replace(/--[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/'(?:[^'\\]|\\.|'')*'/g, "''")
    .replace(/`[^`]*`/g, '_');

// Reserved words of MySQL 8.0/8.4 and MariaDB 10.6-11.x (keywords marked reserved
// in either manual). Non-reserved keywords such as STATUS, SOURCE or DAY are fine.
const RESERVED = new Set(
  `ACCESSIBLE ADD ALL ALTER ANALYZE AND AS ASC ASENSITIVE BEFORE BETWEEN BIGINT BINARY BLOB BOTH BY CALL CASCADE
  CASE CHANGE CHAR CHARACTER CHECK COLLATE COLUMN CONDITION CONSTRAINT CONTINUE CONVERT CREATE CROSS CUBE CUME_DIST
  CURRENT_DATE CURRENT_ROLE CURRENT_TIME CURRENT_TIMESTAMP CURRENT_USER CURSOR DATABASE DATABASES DAY_HOUR
  DAY_MICROSECOND DAY_MINUTE DAY_SECOND DEC DECIMAL DECLARE DEFAULT DELAYED DELETE DELETE_DOMAIN_ID DENSE_RANK DESC
  DESCRIBE DETERMINISTIC DISTINCT DISTINCTROW DIV DO_DOMAIN_IDS DOUBLE DROP DUAL EACH ELSE ELSEIF EMPTY ENCLOSED
  ESCAPED EXCEPT EXISTS EXIT EXPLAIN FALSE FETCH FIRST_VALUE FLOAT FLOAT4 FLOAT8 FOR FORCE FOREIGN FROM FULLTEXT
  FUNCTION GENERAL GENERATED GET GRANT GROUP GROUPING GROUPS HAVING HIGH_PRIORITY HOUR_MICROSECOND HOUR_MINUTE
  HOUR_SECOND IF IGNORE IGNORE_DOMAIN_IDS IGNORE_SERVER_IDS IN INDEX INFILE INNER INOUT INSENSITIVE INSERT INT INT1
  INT2 INT3 INT4 INT8 INTEGER INTERSECT INTERVAL INTO IO_AFTER_GTIDS IO_BEFORE_GTIDS IS ITERATE JOIN JSON_TABLE KEY
  KEYS KILL LAG LAST_VALUE LATERAL LEAD LEADING LEAVE LEFT LIKE LIMIT LINEAR LINES LOAD LOCALTIME LOCALTIMESTAMP LOCK
  LONG LONGBLOB LONGTEXT LOOP LOW_PRIORITY MASTER_BIND MASTER_HEARTBEAT_PERIOD MASTER_SSL_VERIFY_SERVER_CERT MATCH
  MAXVALUE MEDIUMBLOB MEDIUMINT MEDIUMTEXT MIDDLEINT MINUTE_MICROSECOND MINUTE_SECOND MOD MODIFIES NATURAL NOT
  NO_WRITE_TO_BINLOG NTH_VALUE NTILE NULL NUMERIC OF OFFSET ON OPTIMIZE OPTIMIZER_COSTS OPTION OPTIONALLY OR ORDER OUT
  OUTER OUTFILE OVER PAGE_CHECKSUM PARSE_VCOL_EXPR PARTITION PERCENT_RANK POSITION PRECISION PRIMARY PROCEDURE PURGE
  RANGE RANK READ READS READ_WRITE REAL RECURSIVE REF_SYSTEM_ID REFERENCES REGEXP RELEASE RENAME REPEAT REPLACE
  REQUIRE RESIGNAL RESTRICT RETURN RETURNING REVOKE RIGHT RLIKE ROW ROW_NUMBER ROWS SCHEMA SCHEMAS
  SECOND_MICROSECOND SELECT SENSITIVE SEPARATOR SET SHOW SIGNAL SLOW SMALLINT SPATIAL SPECIFIC SQL SQL_BIG_RESULT
  SQL_CALC_FOUND_ROWS SQL_SMALL_RESULT SQLEXCEPTION SQLSTATE SQLWARNING SSL STARTING STATS_AUTO_RECALC
  STATS_PERSISTENT STATS_SAMPLE_PAGES STORED STRAIGHT_JOIN SYSTEM TABLE TERMINATED THEN TINYBLOB TINYINT TINYTEXT TO
  TRAILING TRIGGER TRUE UNDO UNION UNIQUE UNLOCK UNSIGNED UPDATE USAGE USE USING UTC_DATE UTC_TIME UTC_TIMESTAMP
  VALUES VARBINARY VARCHAR VARCHARACTER VARYING VIRTUAL WHEN WHERE WHILE WINDOW WITH WRITE XOR YEAR_MONTH ZEROFILL`
    .split(/\s+/)
    .filter(Boolean),
);

/** Splits on commas outside parentheses. */
function splitTopLevel(s: string): string[] {
  const items: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      items.push(cur);
      cur = '';
    } else cur += ch;
  }
  items.push(cur);
  return items.map((i) => i.trim()).filter(Boolean);
}

/** Identifiers a migration defines: tables, views, columns, keys, constraints, aliases. */
function definedIdentifiers(sql: string): string[] {
  const c = code(sql);
  const names: string[] = [];
  for (const m of c.matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?(?:TABLE|VIEW)\s+(?:IF\s+NOT\s+EXISTS\s+)?(\w+)/gi)) names.push(m[1]);
  for (const m of c.matchAll(/CREATE\s+TABLE[^(]*\(([\s\S]*?)\)\s*ENGINE/gi)) {
    for (const line of splitTopLevel(m[1])) {
      const first = /^(\w+)/.exec(line)?.[1];
      if (!first) continue;
      if (/^(PRIMARY|KEY|INDEX|UNIQUE|FULLTEXT|SPATIAL|FOREIGN|CHECK)$/i.test(first)) {
        const key = /^(?:UNIQUE\s+)?(?:KEY|INDEX)\s+(\w+)/i.exec(line)?.[1];
        if (key) names.push(key);
      } else if (/^CONSTRAINT$/i.test(first)) names.push(/^CONSTRAINT\s+(\w+)/i.exec(line)![1]);
      else names.push(first);
    }
  }
  // ALTER TABLE: the columns and keys it adds, renames or changes (plan item 19: these were not looked at before).
  for (const m of c.matchAll(/ALTER\s+TABLE\s+\w+([\s\S]*?)(?:;|$)/gi)) {
    for (const clause of splitTopLevel(m[1])) {
      const add = /^ADD\s+(?:COLUMN\s+)?(?:IF\s+NOT\s+EXISTS\s+)?(\w+)/i.exec(clause);
      if (add && !/^(PRIMARY|KEY|INDEX|UNIQUE|FULLTEXT|SPATIAL|FOREIGN|CONSTRAINT|CHECK|COLUMN)$/i.test(add[1])) names.push(add[1]);
      const key = /^ADD\s+(?:UNIQUE\s+)?(?:KEY|INDEX)\s+(\w+)/i.exec(clause)?.[1] ?? /^ADD\s+CONSTRAINT\s+(\w+)/i.exec(clause)?.[1];
      if (key) names.push(key);
      const renamed = /^CHANGE\s+(?:COLUMN\s+)?\w+\s+(\w+)/i.exec(clause)?.[1] ?? /^RENAME\s+COLUMN\s+\w+\s+TO\s+(\w+)/i.exec(clause)?.[1] ?? /^RENAME\s+(?:TO\s+)?(\w+)$/i.exec(clause)?.[1];
      if (renamed) names.push(renamed);
    }
  }
  for (const m of c.matchAll(/\bAS\s+(\w+)/gi)) if (!/^SELECT$/i.test(m[1])) names.push(m[1]);
  // Table aliases: FROM/JOIN <table> <alias>
  for (const m of c.matchAll(/\b(?:FROM|JOIN)\s+\w+\s+(\w+)/gi)) if (!/^(ON|WHERE|GROUP|ORDER|JOIN|CROSS|INNER|LEFT|RIGHT|LIMIT|AS|USING)$/i.test(m[1])) names.push(m[1]);
  return names;
}

/** Output columns of each CREATE VIEW: alias, or the column name of a plain reference. */
function viewColumns(sql: string): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const m of code(sql).matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?VIEW\s+(\w+)\s+AS\s+SELECT\s+([\s\S]*?)\bFROM\b/gi)) {
    out[m[1]] = splitTopLevel(m[2]).map((t) => {
      return (/\bAS\s+(\w+)$/i.exec(t)?.[1] ?? /(\w+)$/.exec(t)![1]).toLowerCase();
    });
  }
  return out;
}

/** Columns mariaDbStore.ts reads from each v_* view. */
function columnsTheStoreReads(): Map<string, Set<string>> {
  const reads = new Map<string, Set<string>>();
  const add = (view: string, cols: string[]) => {
    const s = reads.get(view) ?? new Set<string>();
    for (const c of cols) s.add(c);
    reads.set(view, s);
  };
  const runColumns = /const RUN_COLUMNS = '([^']+)'/.exec(STORE)?.[1];
  if (!runColumns) throw new Error('RUN_COLUMNS not found in mariaDbStore.ts');
  const src = STORE.replace(/\$\{RUN_COLUMNS\}/g, runColumns);
  const identifiers = (expr: string) => [...expr.matchAll(/\b([a-z_][a-z0-9_]*)\b(?!\s*\()/gi)].map((x) => x[1].toLowerCase());
  // Explicit column lists: SELECT a, b, SUM(c) AS c FROM v_x (no nested SELECT in between).
  for (const m of src.matchAll(/SELECT\s+((?:(?!SELECT)[^`])*?)\s+FROM\s+(v_\w+)([^`]*)/gi)) {
    if (m[1].trim() === '*') continue;
    const cols = m[1].split(',').flatMap((item) => identifiers(item.replace(/\bAS\s+\w+\s*$/i, '')));
    add(m[2], cols);
    add(m[2], identifiers(/ORDER BY ([\w\s,]+?)(?:LIMIT|\)|$)/i.exec(m[3])?.[1]?.replace(/\b(ASC|DESC)\b/gi, '') ?? ''));
  }
  // SELECT * FROM v_x: the fields read off the result rows, and the ORDER BY.
  for (const m of src.matchAll(/const (\[?)(\w+)\]? = await this\.rows\(`SELECT \* FROM (v_\w+)([^`]*)`/g)) {
    const [, destructured, name, view, rest] = m;
    add(view, identifiers(/ORDER BY (.+)$/i.exec(rest)?.[1]?.replace(/\b(ASC|DESC)\b/gi, '') ?? ''));
    const rowVar = destructured ? name : new RegExp(`${name}\\.map\\(\\((\\w+)\\)`).exec(src)?.[1];
    if (!rowVar) throw new Error(`cannot see how ${view} rows are read`);
    add(view, [...src.matchAll(new RegExp(`\\b${rowVar}\\??\\.(\\w+)`, 'g'))].map((x) => x[1]));
  }
  return reads;
}

describe('migration SQL', () => {
  it.each(migrations)('$file uses no reserved word as an unquoted identifier', ({ sql }) => {
    const bad = [...new Set(definedIdentifiers(sql).filter((n) => RESERVED.has(n.toUpperCase())))];
    expect(bad).toEqual([]);
  });

  it('finds the identifiers it should (the scanner itself works)', () => {
    const names = definedIdentifiers(`CREATE TABLE t (escaped INT NOT NULL, rank INT, KEY idx_a (rank), CONSTRAINT fk_x FOREIGN KEY (a) REFERENCES b (a)) ENGINE = InnoDB;
      CREATE OR REPLACE VIEW v AS SELECT x AS groups, \`order\` FROM t d;`);
    expect(names).toEqual(expect.arrayContaining(['t', 'escaped', 'rank', 'idx_a', 'fk_x', 'v', 'groups', 'd']));
    expect(names).not.toContain('order');
    expect(names.filter((n) => RESERVED.has(n.toUpperCase()))).toEqual(['escaped', 'rank', 'groups']);
  });

  it('reads the names an ALTER TABLE brings in (plan item 19)', () => {
    const names = definedIdentifiers(`ALTER TABLE runs ADD COLUMN product VARCHAR(16) NOT NULL DEFAULT 'classic' AFTER upgrade_levels;
      ALTER TABLE runs ADD KEY idx_runs_product (product);
      ALTER TABLE run_stations ADD COLUMN route_no SMALLINT UNSIGNED NOT NULL DEFAULT 1 AFTER run_id, DROP PRIMARY KEY, ADD PRIMARY KEY (run_id, route_no, station);
      ALTER TABLE lots ADD escaped INT, CHANGE COLUMN old_name window INT, RENAME COLUMN a TO rows;`);
    expect(names).toEqual(expect.arrayContaining(['product', 'idx_runs_product', 'route_no', 'escaped', 'window', 'rows']));
    expect(names).not.toContain('PRIMARY');
    expect(names.filter((n) => RESERVED.has(n.toUpperCase())).sort()).toEqual(['escaped', 'rows', 'window']);
  });

  const views = Object.assign({}, ...migrations.map((m) => viewColumns(m.sql))) as Record<string, string[]>;

  it('defines exactly the reporting views of the contract, with their columns in order', () => {
    expect(views).toEqual(REPORTING_VIEWS);
  });

  it('F-012: the newest reporting-views migration defines every view, so re-running it by hand restores them all', () => {
    const newest = migrations.filter((m) => /_reporting_views\.sql$/.test(m.file)).at(-1)!;
    expect(viewColumns(newest.sql)).toEqual(REPORTING_VIEWS);
    // And no later migration redefines a view outside such a file (that is how 003 and 004 left 002 stale).
    const later = migrations.filter((m) => m.file > newest.file).flatMap((m) => Object.keys(viewColumns(m.sql)));
    expect(later).toEqual([]);
  });

  it.each([...columnsTheStoreReads()])('%s has every column the MES store reads', (view, cols) => {
    expect(views[view], `${view} is not defined by any migration`).toBeDefined();
    expect([...cols].filter((c) => !views[view].includes(c))).toEqual([]);
  });

  it('sees the store read the high scores status (the column v_high_scores once lacked)', () => {
    expect(columnsTheStoreReads().get('v_high_scores')).toContain('status');
  });
});

describe('splitting a migration into statements', () => {
  it('splits at semicolons, but not inside strings, backticks or comments', () => {
    expect(
      splitStatements(`CREATE TABLE a (id INT);  -- first; not a split
        /* a block; comment */ INSERT INTO a VALUES ('x;y'), ("p;q"), ('it''s; fine');
        ALTER TABLE \`odd;name\` ADD c INT;
        # hash; comment
        SELECT 1`),
    ).toEqual([
      'CREATE TABLE a (id INT)',
      `INSERT INTO a VALUES ('x;y'), ("p;q"), ('it''s; fine')`,
      'ALTER TABLE `odd;name` ADD c INT',
      'SELECT 1',
    ]);
    expect(splitStatements('  ;; \n -- nothing\n')).toEqual([]);
  });

  it.each(migrations)('$file splits into statements that each start with a known verb', ({ sql }) => {
    const statements = splitStatements(sql);
    expect(statements.length).toBeGreaterThan(0);
    for (const st of statements) expect(st).toMatch(/^(CREATE|ALTER|INSERT|UPDATE|DROP|SET)\b/i);
  });
});
