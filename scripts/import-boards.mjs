import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';

const source = process.argv[2];
if (!source || !process.env.DATABASE_URL) throw new Error('Supply a SQLite backup path and DATABASE_URL.');
const sqlite = new DatabaseSync(source, { readOnly: true });
const db = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });
try {
  await db.connect();
  await db.query('BEGIN');
  let copied = 0, skipped = 0;
  // The target service creates the table. A retry preserves newer destination edits.
  for (const row of sqlite.prepare('SELECT room_key, document FROM shared_boards').iterate()) {
    const result = await db.query('INSERT INTO shared_boards (room_key, document) VALUES ($1,$2) ON CONFLICT (room_key) DO NOTHING',
      [row.room_key, row.document]);
    if (result.rowCount) copied++; else skipped++;
  }
  await db.query('COMMIT');
  console.log(`Imported ${copied} boards. Skipped ${skipped} existing boards.`);
} finally {
  sqlite.close();
  await db.end();
}
