import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { ChatMessage, SharedBoard } from '../src/live/protocol.ts';

export interface SavedRoom { board: SharedBoard; revision: number; receipts: Record<string, number>; chat?: ChatMessage[]; chatReceipts?: Record<string, number> }
export interface RoomStore {
  get(key: string): Promise<SavedRoom | undefined>;
  create(key: string, room: SavedRoom): Promise<void>;
  save(key: string, room: SavedRoom): Promise<void>;
  ready(): Promise<void>;
  close(): Promise<void>;
}
export async function openStore(): Promise<RoomStore> {
  const schema = 'CREATE TABLE IF NOT EXISTS shared_boards (room_key TEXT PRIMARY KEY, document TEXT NOT NULL)';
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool } = await import('pg');
    const pool = new Pool({ connectionString: url, connectionTimeoutMillis: 5000, statement_timeout: 15000 });
    pool.on('error', () => console.error('An idle PostgreSQL connection was lost.'));
    try { await pool.query(schema); }
    catch (error) { await pool.end(); throw error; }
    return {
      async get(key) { const { rows } = await pool.query('SELECT document FROM shared_boards WHERE room_key=$1', [key]); return rows[0] && JSON.parse(rows[0].document); },
      async create(key, room) { await pool.query('INSERT INTO shared_boards VALUES ($1,$2)', [key, JSON.stringify(room)]); },
      async save(key, room) { await pool.query('UPDATE shared_boards SET document=$2 WHERE room_key=$1', [key, JSON.stringify(room)]); },
      async ready() { await pool.query('SELECT room_key FROM shared_boards LIMIT 0'); },
      async close() { await pool.end(); },
    };
  }
  const { DatabaseSync } = await import('node:sqlite');
  const dir = process.env.BOARD_DATA_DIR ?? '.whiteboard-data';
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, 'rooms.sqlite'));
  db.exec(schema);
  return {
    async get(key) { const row = db.prepare('SELECT document FROM shared_boards WHERE room_key=?').get(key); return row && JSON.parse(String(row.document)); },
    async create(key, room) { db.prepare('INSERT INTO shared_boards VALUES (?,?)').run(key, JSON.stringify(room)); },
    async save(key, room) { db.prepare('UPDATE shared_boards SET document=? WHERE room_key=?').run(JSON.stringify(room), key); },
    async ready() { db.prepare('SELECT room_key FROM shared_boards LIMIT 0').all(); },
    async close() { db.close(); },
  };
}
