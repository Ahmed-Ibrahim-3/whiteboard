import { applyPatch, chatHistoryLimit, compareElements } from '../src/live/protocol.ts';
import type { ChatMessage, Patch, SavedRoom, SharedBoard } from '../src/live/protocol.ts';
import { boardLimit, byteLength, TooLarge } from './format.ts';

type Kind = 'element' | 'file' | 'research';
type Header = { title: string; paper: string; revision: number; bytes: number; sorted: number };
type Receipt = { edits: number; messages: number };
const emptyBoard = (title: string, appState: SharedBoard['scene']['appState']): SharedBoard =>
  ({ title, scene: { elements: [], files: {}, appState }, research: {} });

// Each room has a separate SQLite database. Writes here run inside the caller's transaction.
export class RoomStorage {
  constructor(private sql: SqlStorage) {}

  private createTables() {
    this.sql.exec(`CREATE TABLE IF NOT EXISTS room(singleton INTEGER PRIMARY KEY CHECK(singleton=1), title TEXT, paper TEXT,
                revision INTEGER, bytes INTEGER, sorted INTEGER);
              CREATE TABLE IF NOT EXISTS items(kind TEXT, id TEXT, bytes INTEGER, PRIMARY KEY(kind,id));
              CREATE TABLE IF NOT EXISTS chunks(kind TEXT, id TEXT, part INTEGER, value TEXT, PRIMARY KEY(kind,id,part));
              CREATE TABLE IF NOT EXISTS receipts(client TEXT PRIMARY KEY, edits INTEGER DEFAULT 0, messages INTEGER DEFAULT 0);
              CREATE TABLE IF NOT EXISTS chat(id INTEGER PRIMARY KEY, value TEXT);`);
  }
  exists() {
    return this.sql.exec("SELECT 1 FROM sqlite_schema WHERE name='room' AND type='table'").toArray().length > 0;
  }
  header() { return this.sql.exec<Header>('SELECT title,paper,revision,bytes,sorted FROM room').one(); }

  private read(kind: Kind, id: string) {
    const chunks = this.sql.exec<{value: string}>('SELECT value FROM chunks WHERE kind=? AND id=? ORDER BY part', kind, id);
    const json = Array.from(chunks, row => row.value).join('');
    return json ? JSON.parse(json) : undefined;
  }

  // The running byte total includes a trailing comma for each nonempty collection.
  private write(kind: Kind, id: string, value: unknown): number {
    const old = this.sql.exec<{bytes: number}>('SELECT bytes FROM items WHERE kind=? AND id=?', kind, id).toArray()[0];
    if (old) this.sql.exec('DELETE FROM chunks WHERE kind=? AND id=?', kind, id);
    if (value === undefined) {
      if (old) this.sql.exec('DELETE FROM items WHERE kind=? AND id=?', kind, id);
      return -(old?.bytes ?? 0);
    }
    const json = JSON.stringify(value);
    const bytes = byteLength(json) + 1 + (kind === 'element' ? 0 : byteLength(JSON.stringify(id)) + 1);
    this.sql.exec('INSERT INTO items VALUES(?,?,?) ON CONFLICT(kind,id) DO UPDATE SET bytes=excluded.bytes', kind, id, bytes);
    // Bound each UTF-8 SQL value to at most 1 MiB. Never split a surrogate pair.
    let start = 0, part = 0;
    while (start < json.length) {
      let end = Math.min(start + 256 * 1024, json.length);
      if (end < json.length && /[\uD800-\uDBFF]/.test(json[end - 1])) end--;
      this.sql.exec('INSERT INTO chunks VALUES(?,?,?,?)', kind, id, part++, json.slice(start, end));
      start = end;
    }
    return bytes - (old?.bytes ?? 0);
  }

  private checkSize(bytes: number) {
    if (bytes > boardLimit && bytes - this.sql.exec('SELECT DISTINCT kind FROM items').toArray().length > boardLimit)
      throw new TooLarge();
  }

  initialize(room: SavedRoom) {
    this.createTables();
    const { board, revision } = room;
    let bytes = byteLength(JSON.stringify(emptyBoard(board.title, board.scene.appState)));
    for (const el of board.scene.elements) bytes += this.write('element', el.id, el);
    for (const [id, file] of Object.entries(board.scene.files)) bytes += this.write('file', id, file);
    for (const [id, data] of Object.entries(board.research)) bytes += this.write('research', id, data);
    this.checkSize(bytes);
    this.sql.exec('INSERT INTO room VALUES(1,?,?,?,?,0)', board.title, JSON.stringify(board.scene.appState), revision, bytes);
    for (const [id, seq] of Object.entries(room.receipts)) this.ack(id, 'edits', seq);
    for (const [id, seq] of Object.entries(room.chatReceipts ?? {})) this.ack(id, 'messages', seq);
    for (const message of room.chat ?? []) this.sql.exec('INSERT INTO chat VALUES(?,?)', message.id, JSON.stringify(message));
  }

  board(): SharedBoard {
    const header = this.header();
    const board = emptyBoard(header.title, JSON.parse(header.paper));
    const rows = this.sql.exec<{kind: Kind; id: string; part: number; value: string}>(`
      SELECT c.kind,c.id,c.part,c.value FROM items i JOIN chunks c ON c.kind=i.kind AND c.id=i.id
      ORDER BY i.rowid,c.part`);
    let parts: string[] = [], kind: Kind = 'element', id = '';
    function finish() {
      if (!parts.length) return;
      const value = JSON.parse(parts.join(''));
      if (kind === 'element') board.scene.elements.push(value);
      else if (kind === 'file') board.scene.files[id] = value;
      else board.research[id] = value;
      parts = [];
    }
    for (const row of rows) {
      if (row.part === 0) { finish(); kind = row.kind; id = row.id; }
      parts.push(row.value);
    }
    finish();
    if (header.sorted) board.scene.elements.sort(compareElements);
    return board;
  }

  edit(client: string, seq: number, patch: Patch) {
    const h = this.header();
    const partial = emptyBoard(h.title, JSON.parse(h.paper));
    const elementIds = new Set(patch.elements?.map(e => e.id));
    const researchIds = new Set(patch.research?.map(r => r.id));
    for (const id of elementIds) {
      const old = this.read('element', id);
      if (old) partial.scene.elements.push(old);
    }
    for (const id of researchIds) {
      const old = this.read('research', id);
      if (old) partial.research[id] = old;
    }
    const next = applyPatch(partial, patch);
    const elements = new Map(next.scene.elements.map(e => [e.id, e]));
    let bytes = h.bytes;
    for (const id of elementIds) bytes += this.write('element', id, elements.get(id));
    for (const id of researchIds) bytes += this.write('research', id, next.research[id]);
    for (const [id, file] of Object.entries(patch.files ?? {})) bytes += this.write('file', id, file);
    const paper = JSON.stringify(next.scene.appState);
    bytes += byteLength(paper) - byteLength(h.paper) + byteLength(JSON.stringify(next.title)) - byteLength(JSON.stringify(h.title));
    this.checkSize(bytes);
    const revision = h.revision + 1;
    this.sql.exec('UPDATE room SET title=?,paper=?,revision=?,bytes=?,sorted=?', next.title, paper, revision, bytes, elementIds.size ? 1 : h.sorted);
    this.ack(client, 'edits', seq);
    return revision;
  }

  receipt(client: string): Receipt {
    return this.sql.exec<Receipt>('SELECT edits,messages FROM receipts WHERE client=?', client).toArray()[0] ?? { edits: 0, messages: 0 };
  }
  private ack(client: string, column: keyof Receipt, seq: number) {
    this.sql.exec(`INSERT INTO receipts(client,${column}) VALUES(?,?) ON CONFLICT(client) DO UPDATE SET ${column}=excluded.${column}`, client, seq);
  }
  history(): ChatMessage[] {
    return Array.from(this.sql.exec<{value: string}>('SELECT value FROM chat ORDER BY id'), row => JSON.parse(row.value));
  }
  addChat(seq: number, input: Omit<ChatMessage, 'id'>): ChatMessage {
    const { last } = this.sql.exec<{last: number}>('SELECT COALESCE(MAX(id),0) AS last FROM chat').one();
    const message = { ...input, id: last + 1 };
    this.sql.exec('INSERT INTO chat VALUES(?,?)', message.id, JSON.stringify(message));
    this.sql.exec('DELETE FROM chat WHERE id<=?', message.id - chatHistoryLimit);
    this.ack(input.author, 'messages', seq);
    return message;
  }
}
