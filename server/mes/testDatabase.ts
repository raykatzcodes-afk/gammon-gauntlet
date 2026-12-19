// The throwaway database of the store tests (TEST_DATABASE_URL), one test file at
// a time. vitest runs test files side by side, and every file that uses the
// database empties it first: without taking turns, each sees the other's rows
// (finding F-019). openTestStore holds a named lock on the database server from
// the moment it empties the tables until the store is closed, so the next file
// waits for this one. Always close the store.

import mysql, { type RowDataPacket } from 'mysql2/promise';
import { MariaDbStore, poolOptions } from './mariaDbStore.ts';
import { TABLE_NAMES } from './detailTables.ts';

/** Every table the store writes to, children first. */
const TABLES = ['lot_defects', 'run_kaizens', 'run_stations', 'lots', 'runs', 'equipment', 'alarms', 'run_results', 'run_events', ...TABLE_NAMES];
const WAIT_S = 120;

export async function openTestStore(url: string): Promise<MariaDbStore> {
  const turn = await mysql.createConnection({ uri: poolOptions(url).uri, connectTimeout: 5000 });
  try {
    const [[lock]] = await turn.query<RowDataPacket[]>(`SELECT GET_LOCK(CONCAT('gg-test:', DATABASE()), ?) AS ok`, [WAIT_S]);
    if (Number(lock?.ok) !== 1) throw new Error(`another test file held the test database for more than ${WAIT_S} s`);
    const store = await MariaDbStore.connect(url);
    await store.pool.query(`SET FOREIGN_KEY_CHECKS = 0; ${TABLES.map((t) => `TRUNCATE ${t};`).join(' ')} SET FOREIGN_KEY_CHECKS = 1;`);
    const close = store.close.bind(store);
    store.close = async () => {
      await close();
      // Ending the connection gives the lock up: the next file's turn.
      await turn.end();
    };
    return store;
  } catch (e) {
    turn.destroy();
    throw e;
  }
}
