import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { WebSocket } from 'ws';
import { createTestHarness } from 'wrangler';
import { createBoard } from '../src/boards/document.ts';

const token = randomBytes(32).toString('hex');
const runtime = createTestHarness({ workers: [{ configPath: 'wrangler.jsonc', secrets: { BOARD_IMPORT_TOKEN: token } }] });
const key = code => createHash('sha256').update(code).digest('hex');
const sockets = new Set();
let origin;
before(async () => { origin = (await runtime.listen()).url.origin; });
after(async () => {
  for (const ws of sockets) ws.terminate();
  await runtime.close();
});

const post = (path, value, headers = {}) => fetch(origin + path, { method: 'POST',
  headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(value) });
async function create(input = createBoard()) {
  const res = await post('/api/rooms', input);
  assert.equal(res.status, 201);
  return (await res.json()).code;
}

async function connect(routeCode, name, client = randomBytes(16).toString('hex'), joinCode = routeCode) {
  const ws = new WebSocket(origin.replace('http', 'ws') + '/api/live', ['board-v1', 'invite.' + routeCode], { origin });
  sockets.add(ws);
  const backlog = [];
  let waiter;
  ws.on('message', raw => {
    const message = JSON.parse(raw);
    if (waiter?.match(message)) waiter.resolve(message);
    else backlog.push(message);
  });
  ws.on('close', () => sockets.delete(ws));
  const closed = once(ws, 'close');
  await once(ws, 'open');
  assert.equal(ws.protocol, 'board-v1');
  function next(type, predicate = () => true) {
    const match = message => message.type === type && predicate(message);
    const index = backlog.findIndex(match);
    if (index >= 0) return Promise.resolve(backlog.splice(index, 1)[0]);
    assert.equal(waiter, undefined);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { waiter = undefined; reject(new Error('Timed out waiting for ' + type)); }, 10000);
      waiter = { match, resolve(value) { clearTimeout(timer); waiter = undefined; resolve(value); } };
    });
  }
  const send = message => ws.send(JSON.stringify(message));
  send({ type: 'join', client, name, code: joinCode });
  return { ws, next, send, client, closed };
}
const shape = { id: 'note', type: 'rectangle', x: 0, y: 0, width: 10, height: 10, version: 1 };

test('built assets, API routing and invitation checks', async () => {
  const home = await (await fetch(origin)).text();
  assert.match(home, /id="root"/);
  const bundle = home.match(/src="(\/assets\/[^"]+\.js)"/)[1];
  assert.equal((await fetch(origin + bundle, { method: 'HEAD' })).status, 200);
  assert.deepEqual(await (await fetch(origin + '/healthz')).json(), { ready: true });
  assert.equal((await fetch(origin + '/api/missing')).status, 404);
  assert.equal((await post('/api/rooms', createBoard(), { origin: 'https://unrelated.invalid' })).status, 403);
  assert.equal((await post('/api/rooms', {})).status, 400);
  assert.equal((await post('/api/import/' + 'a'.repeat(64), {})).status, 403);
  const unknown = await connect('ZZZZZZZZZZZZ', 'Guest');
  assert.equal((await unknown.closed)[0], 1008);
  const mismatch = await connect(await create(), 'Guest', undefined, 'ZZZZZZZZZZZZ');
  assert.equal((await mismatch.closed)[0], 1008);
});

test('two editors retain ordered edits, chat and cursors across hibernation and reconnect', async () => {
  const code = await create();
  const a = await connect(code, 'Sam');
  const first = await a.next('welcome');
  const b = await connect(code, 'River');
  await b.next('welcome');
  const roster = await a.next('roster', m => m.members.length === 2);
  assert.notEqual(roster.members[0].color, roster.members[1].color);
  const edit = (peer, seq, patch) => peer.send({ type: 'edit', seq, patch });
  edit(a, 1, { elements: [{ id: shape.id, create: shape }] });
  for (const peer of [a, b]) assert.equal((await peer.next('accepted')).revision, 1);
  edit(b, 1, { elements: [{ id: shape.id, set: { x: 24, y: 75 } }] });
  assert.equal((await a.next('accepted')).revision, 2);
  edit(a, 2, { elements: [{ id: shape.id, set: { x: 30 } }], research: [{ id: shape.id, set: { kind: 'source', notes: 'Interview' } }] });
  assert.equal((await b.next('accepted', m => m.revision === 3)).client, a.client);
  const pointer = { x: 21, y: 45, tool: 'laser' };
  a.send({ type: 'cursor', pointer });
  assert.deepEqual((await b.next('cursor')).pointer, pointer);
  await runtime.getWorker().evictDurableObject('BoardRoom', { name: key(code), webSockets: 'hibernate' });
  b.send({ type: 'chat', seq: 1, text: 'Still connected' });
  assert.equal((await a.next('chat')).message.name, 'River');
  assert.equal((await b.next('chat')).message.id, 1);
  b.ws.close();
  await b.closed;
  await a.next('roster', m => m.members.length === 1 && m.members[0].lastPointer);
  const rejoined = await connect(code, 'River', b.client);
  const welcome = await rejoined.next('welcome');
  assert.equal(welcome.acknowledged, 1);
  assert.equal(welcome.chatAcknowledged, 1);
  assert.equal(welcome.board.research.note.notes, 'Interview');
  assert.deepEqual(welcome.board.scene.elements, [{ ...shape, x: 30, y: 75, version: 3 }]);
  assert.deepEqual((await rejoined.next('roster')).members.find(m => m.id === first.self).lastPointer, pointer);
  rejoined.send({ type: 'chat', seq: 1, text: 'Still connected' });
  assert.equal((await rejoined.next('welcome')).chat.length, 1);
  edit(rejoined, 1, { title: 'Duplicate' });
  assert.equal((await rejoined.next('welcome')).revision, 3);
  edit(rejoined, 2, { title: 'After reconnect' });
  assert.equal((await a.next('accepted', m => m.revision === 4)).patch.title, 'After reconnect');
  const other = await connect(await create(), 'Guest');
  const isolated = await other.next('welcome');
  assert.deepEqual(isolated.chat, []);
  assert.equal(isolated.board.title, 'Untitled');
  assert.equal((await other.next('roster')).members.length, 1);
});

test('a board just under 24 MiB reopens with its image and rejects an oversized edit atomically', async () => {
  const board = createBoard();
  const dataURL = 'data:image/png;base64,' + 'A'.repeat(24 * 1024 * 1024 - 2048);
  board.canvas = JSON.stringify({ elements: [shape], files: { picture: { id: 'picture', dataURL } } });
  const code = await create(board);
  const a = await connect(code, 'Artist');
  assert.equal((await a.next('welcome')).board.scene.files.picture.dataURL.length, dataURL.length);
  a.send({ type: 'edit', seq: 1, patch: { title: 'Large board', research: [{ id: shape.id, set: { notes: 'N'.repeat(4096) } }] } });
  assert.match((await a.next('error')).message, /limit/);
  a.send({ type: 'edit', seq: 1, patch: { title: 'Saved image' } });
  assert.equal((await a.next('accepted')).revision, 1);
  await runtime.getWorker().evictDurableObject('BoardRoom', { name: key(code), webSockets: 'close' });
  await a.closed;
  const b = await connect(code, 'Artist', a.client);
  const { board: saved, acknowledged } = await b.next('welcome');
  assert.equal(acknowledged, 1);
  assert.equal(saved.title, 'Saved image');
  assert.deepEqual(saved.research, {});
  assert.ok(saved.scene.files.picture.dataURL === dataURL);
});

test('read-only SQLite import preserves existing invitations and skips a room edited after import', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'board-import-'));
  try {
    const code = 'ABCDEFGH2345';
    const path = join(dir, 'fixture.sqlite');
    const client = 'a'.repeat(32);
    const board = { title: 'Existing room', scene: { elements: [shape], appState: {}, files: {} }, research: {} };
    const snapshot = { board, revision: 17, receipts: { [client]: 4 }, chatReceipts: { [client]: 1 },
      chat: [{ id: 7, author: client, name: 'Researcher', color: 0, text: 'Archived', sentAt: 1000 }] };
    const db = new DatabaseSync(path);
    db.exec('CREATE TABLE shared_boards(room_key TEXT PRIMARY KEY, document TEXT)');
    db.prepare('INSERT INTO shared_boards VALUES(?,?)').run(key(code), JSON.stringify(snapshot));
    db.close();
    const run = async () => (await promisify(execFile)(process.execPath, ['scripts/import-cloudflare.mjs', path], {
      env: { ...process.env, BOARD_SOURCE_POSTGRES_URL: '', BOARD_IMPORT_ORIGIN: origin, BOARD_IMPORT_TOKEN: token }
    })).stdout;
    assert.match(await run(), /Imported 1 boards/);
    const a = await connect(code, 'Researcher', client);
    const w = await a.next('welcome');
    assert.deepEqual(w.board, board);
    assert.equal(w.revision, 17);
    assert.equal(w.acknowledged, 4);
    assert.equal(w.chatAcknowledged, 1);
    assert.deepEqual(w.chat, snapshot.chat);
    a.send({ type: 'edit', seq: 5, patch: { title: 'Newer edit' } });
    await a.next('accepted');
    assert.match(await run(), /Skipped 1 existing/);
    const b = await connect(code, 'Reader');
    assert.equal((await b.next('welcome')).board.title, 'Newer edit');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('PostgreSQL backup import can be retried using the same invitation', {
  skip: !process.env.CF_TEST_POSTGRES_URL && 'Provide a disposable PostgreSQL database for this check'
}, async () => {
  const { Client } = (await import('pg')).default;
  const source = new URL(process.env.CF_TEST_POSTGRES_URL);
  const db = new Client({ connectionString: source.href });
  await db.connect();
  const schema = 'fixture_' + randomBytes(8).toString('hex');
  try {
    await db.query('CREATE SCHEMA ' + schema);
    await db.query('CREATE TABLE ' + schema + '.shared_boards(room_key text PRIMARY KEY, document text NOT NULL)');
    const code = 'ABCDEFGH3456';
    const board = { title: 'Postgres backup', scene: { elements: [], appState: {}, files: {} }, research: {} };
    await db.query('INSERT INTO ' + schema + '.shared_boards VALUES($1,$2)', [key(code), JSON.stringify({ board, revision: 5, receipts: {} })]);
    source.searchParams.set('options', '-c search_path=' + schema);
    const env = { ...process.env, BOARD_SOURCE_POSTGRES_URL: source.href, BOARD_IMPORT_ORIGIN: origin, BOARD_IMPORT_TOKEN: token };
    const run = async () => (await promisify(execFile)(process.execPath, ['scripts/import-cloudflare.mjs'], { env })).stdout;
    assert.match(await run(), /Imported 1 boards/);
    const peer = await connect(code, 'Reader');
    const welcome = await peer.next('welcome');
    assert.deepEqual(welcome.board, board);
    assert.equal(welcome.revision, 5);
    assert.match(await run(), /Skipped 1 existing/);
  } finally {
    try { await db.query('DROP SCHEMA ' + schema + ' CASCADE'); }
    finally { await db.end(); }
  }
});
