// Test helper: the database tests share one throwaway database (TEST_DATABASE_URL)
// and each starts by emptying its tables. Vitest runs test files in parallel, so
// two files wiping and filling the same tables at once read each other's rows
// (finding F-018). Each such file takes this lock for its whole run, so they
// take turns. The lock is held by a dedicated connection and ends with it.

import mysql from 'mysql2/promise';

const LOCK = 'gammon-gauntlet-test-db';

export async function lockTestDatabase(url: string, timeoutSeconds = 300): Promise<() => Promise<void>> {
  const conn = await mysql.createConnection({ uri: url });
  const [rows] = await conn.query<mysql.RowDataPacket[]>('SELECT GET_LOCK(?, ?) AS got', [LOCK, timeoutSeconds]);
  if (rows[0]?.got !== 1) {
    await conn.end();
    throw new Error(`another test file held the test database for over ${timeoutSeconds} s`);
  }
  return async () => {
    await conn.query('SELECT RELEASE_LOCK(?)', [LOCK]);
    await conn.end();
  };
}
