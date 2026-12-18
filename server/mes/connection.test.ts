// How DATABASE_URL becomes a mysql2 pool, checked without a database. MySQL 8
// logs users in with caching_sha2_password, which on a fresh server needs TLS
// (or the server's RSA key): the ssl option in the URL must reach mysql2.

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import mysql from 'mysql2/promise';
import { poolOptions } from './mariaDbStore.ts';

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
