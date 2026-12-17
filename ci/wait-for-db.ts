// Waits until the database in the given URL (or $DATABASE_URL) accepts a
// login and a query. CI database services open their port before the image's
// init scripts have created the user, so "port open" is not enough.
//
//   node ci/wait-for-db.ts "mysql://mes:ci@db:3306/mes"

import mysql from 'mysql2/promise';

const url = process.argv[2] ?? process.env.DATABASE_URL;
if (!url) throw new Error('usage: node ci/wait-for-db.ts <mysql url>');
const limit = Date.now() + Number(process.env.DB_WAIT_MS ?? 120_000);

for (let attempt = 1; ; attempt++) {
  try {
    const conn = await mysql.createConnection({ uri: url, connectTimeout: 5000 });
    const [[row]] = (await conn.query('SELECT VERSION() AS v, @@sql_mode AS m')) as unknown as [[{ v: string; m: string }]];
    await conn.end();
    console.log(`database ready after ${attempt} attempt(s): ${row.v}`);
    console.log(`sql_mode: ${row.m}`);
    break;
  } catch (e) {
    if (Date.now() > limit) throw e;
    if (attempt % 5 === 1) console.log(`waiting for the database (${(e as Error).message})`);
    await new Promise((r) => setTimeout(r, 2000));
  }
}
