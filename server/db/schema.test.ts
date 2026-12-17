// Static checks on the SQL migrations, no database needed:
//   - no MariaDB/MySQL reserved word is used as an unquoted identifier (a lots
//     column named `escaped` once broke the schema on MariaDB)

import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(import.meta.dirname, 'migrations');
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
  for (const m of c.matchAll(/\bAS\s+(\w+)/gi)) if (!/^SELECT$/i.test(m[1])) names.push(m[1]);
  // Table aliases: FROM/JOIN <table> <alias>
  for (const m of c.matchAll(/\b(?:FROM|JOIN)\s+\w+\s+(\w+)/gi)) if (!/^(ON|WHERE|GROUP|ORDER|JOIN|CROSS|INNER|LEFT|RIGHT|LIMIT|AS|USING)$/i.test(m[1])) names.push(m[1]);
  return names;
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
});
