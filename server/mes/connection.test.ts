// How DATABASE_URL becomes a mysql2 pool, checked without a database. MySQL 8
// logs users in with caching_sha2_password, which on a fresh server needs TLS
// (or the server's RSA key): the ssl option in the URL must reach mysql2.

import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import mysql from 'mysql2/promise';
import { nodeUrls, poolOptions } from './mariaDbStore.ts';

/** The connection config mysql2 actually uses (no connection is opened). */
async function effective(url: string, env: { DATABASE_CA?: string } = {}) {
  const pool = mysql.createPool(poolOptions(url, env));
  try {
    return (pool as unknown as { pool: { config: { connectionConfig: Record<string, unknown> } } }).pool.config.connectionConfig;
  } finally {
    await pool.end();
  }
}

describe('database connection options', () => {
  it('pass TLS settings from the URL through (URL-encoded, as CI uses them)', async () => {
    const c = await effective('mysql://mes:ci@db:3306/mes?ssl=%7B%22rejectUnauthorized%22%3Afalse%7D');
    expect(c.ssl).toEqual({ rejectUnauthorized: false });
    expect(c).toMatchObject({ host: 'db', port: 3306, user: 'mes', database: 'mes' });
  });

  it('pass TLS settings through in the form the README shows', async () => {
    const c = await effective('mysql://mes:ci@db:3306/mes?ssl={"rejectUnauthorized":false}');
    expect(c.ssl).toEqual({ rejectUnauthorized: false });
  });

  it('give every node of a cluster the same account, database and options', () => {
    expect(nodeUrls('mysql://mes:pw@db-1:3306/mes', ['db-1', 'db-2', 'db-3:3307'])).toEqual([
      { name: 'db-1', url: 'mysql://mes:pw@db-1:3306/mes' },
      { name: 'db-2', url: 'mysql://mes:pw@db-2:3306/mes' },
      { name: 'db-3', url: 'mysql://mes:pw@db-3:3307/mes' },
    ]);
    // The options after ? reach every node exactly as written (the TLS form above).
    expect(nodeUrls('mysql://mes:ci@db/mes?ssl={"rejectUnauthorized":false}', ['a', 'b'])[1].url).toBe('mysql://mes:ci@b/mes?ssl={"rejectUnauthorized":false}');
    expect(() => nodeUrls('not a url', ['a'])).toThrow(/not a URL/);
  });

  it('fail fast on a node that is gone, so the router can look for the new primary', async () => {
    const c = await effective('mysql://mes:ci@db/mes');
    expect(c.connectTimeout).toBe(5000);
  });

  it('F-019: test files that fill the throwaway database take turns', () => {
    // store.test.ts and routes.test.ts both emptied and filled the TEST_DATABASE_URL database, and vitest runs
    // files side by side: on a fast machine each saw the other's rows ("expected 34 to be 24"). Every file that
    // opens the store on that database must go through openTestStore, which holds the database until it closes.
    const dir = import.meta.dirname;
    const direct = readdirSync(dir)
      .filter((f) => f.endsWith('.test.ts'))
      .filter((f) => /TEST_DATABASE_URL/.test(readFileSync(join(dir, f), 'utf8')) && /MariaDbStore\.connect\(/.test(readFileSync(join(dir, f), 'utf8')));
    expect(direct).toEqual([]);
  });

  it('keep the settings the store depends on', async () => {
    const c = await effective('mysql://mes:ci@db/mes');
    expect(c.multipleStatements).toBe(true); // migration files hold many statements
    expect(c.timezone).toBe('Z'); // DATETIME columns are UTC
    expect(c.ssl).toBeFalsy(); // plain connections stay plain unless asked
  });

  describe('verified TLS with DATABASE_CA', () => {
    // A real PEM is not needed to check the wiring: mysql2 only parses it on connect.
    const dir = mkdtempSync(join(tmpdir(), 'gg-ca-'));
    const caPath = join(dir, 'ca.pem');
    const pem = '-----BEGIN CERTIFICATE-----\nMIIBfake\n-----END CERTIFICATE-----\n';
    writeFileSync(caPath, pem);

    it('loads the CA and verifies the server', async () => {
      const c = await effective('mysql://mes:ci@db:3306/mes', { DATABASE_CA: caPath });
      expect(c.ssl).toEqual({ ca: pem, rejectUnauthorized: true });
    });

    it("overrides rejectUnauthorized:false left in the URL, so verification can't be switched off by accident", async () => {
      const c = await effective('mysql://mes:ci@db:3306/mes?ssl={"rejectUnauthorized":false}', { DATABASE_CA: caPath });
      expect(c.ssl).toMatchObject({ rejectUnauthorized: true });
    });

    it('fails at start-up with the path when the file is missing or not a certificate', () => {
      expect(() => poolOptions('mysql://db/mes', { DATABASE_CA: join(dir, 'missing.pem') })).toThrow(/DATABASE_CA: can't read .*missing\.pem/);
      const notPem = join(dir, 'key.txt');
      writeFileSync(notPem, 'hello');
      expect(() => poolOptions('mysql://db/mes', { DATABASE_CA: notPem })).toThrow(/not a PEM certificate/);
    });
  });
});
