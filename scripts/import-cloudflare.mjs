// Read existing shared_boards snapshots one at a time. Never log keys, invites or board contents.
import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';

const file = process.argv[2];
const sourceUrl = process.env.BOARD_SOURCE_POSTGRES_URL;
const token = process.env.BOARD_IMPORT_TOKEN;
if (Boolean(file) === Boolean(sourceUrl) || !token) {
  throw new Error('Set BOARD_IMPORT_TOKEN and supply either a SQLite backup path or BOARD_SOURCE_POSTGRES_URL.');
}
const origin = new URL(process.env.BOARD_IMPORT_ORIGIN || 'http://127.0.0.1:8787');
if (origin.username || origin.password || (origin.protocol !== 'https:' &&
    !(origin.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)))) {
  throw new Error('Use a local address or an HTTPS origin for import.');
}

let copied = 0, skipped = 0;
async function copy(row) {
  if (!/^[a-f0-9]{64}$/.test(row.room_key)) throw new Error('Invalid room key in source.');
  const result = await fetch(new URL('/api/import/' + row.room_key, origin), {
    method: 'POST', redirect: 'error', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: row.document
  });
  if (result.status === 201) copied++;
  else if (result.status === 409) skipped++;
  else throw new Error('Import stopped at source row ' + (copied + skipped + 1) + ' (HTTP ' + result.status + ').');
}
if (file) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    for (const row of db.prepare('SELECT room_key, document FROM shared_boards ORDER BY room_key').iterate()) await copy(row);
  } finally { db.close(); }
} else {
  const db = new pg.Client({ connectionString: sourceUrl, connectionTimeoutMillis: 5000 });
  try {
    await db.connect();
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await db.query('DECLARE boards NO SCROLL CURSOR FOR SELECT room_key, document FROM shared_boards ORDER BY room_key');
    for (;;) {
      const { rows } = await db.query('FETCH NEXT FROM boards');
      if (!rows.length) break;
      await copy(rows[0]);
    }
    await db.query('COMMIT');
  } finally { await db.end(); }
}
console.log(`Imported ${copied} boards. Skipped ${skipped} existing boards.`);
