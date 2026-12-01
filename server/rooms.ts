import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { applyPatch, codePattern, palette, sceneFrom } from '../src/live/protocol.ts';
import type { Member, RoomEvent } from '../src/live/protocol.ts';
import { parseBoard } from '../src/boards/storage.ts';
import { openStore } from './store.ts';
import type { RoomStore } from './store.ts';
import { record, validPatch } from './validate.ts';

const LIMIT = 24 * 1024 * 1024;
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const keyFor = (code: string) => createHash('sha256').update(code).digest('hex');
const sameOrigin = (req: IncomingMessage) => !req.headers.origin || URL.canParse(req.headers.origin) && new URL(req.headers.origin).host === req.headers.host;
const send = (socket: WebSocket, event: RoomEvent) => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(event)); };
function reply(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(body));
}

interface UpgradeServer {
  on(event: 'upgrade', listener: (req: IncomingMessage, socket: import('node:stream').Duplex, head: Buffer) => void): unknown;
  once(event: 'close', listener: () => void): unknown;
}
export function roomService(server: UpgradeServer, connectStore: () => Promise<RoomStore> = openStore) {
  let storage: Promise<RoomStore> | undefined;
  const store = () => storage ??= connectStore().catch(error => { storage = undefined; throw error; });
  const wss = new WebSocketServer({ noServer: true, maxPayload: LIMIT });
  const groups = new Map<string, Map<WebSocket, Member>>();
  const tails = new Map<string, Promise<void>>();
  function serial(key: string, work: () => Promise<void>) {
    const tail = (tails.get(key) ?? Promise.resolve()).then(work);
    const next = tail.catch(() => {});
    tails.set(key, next);
    void next.then(() => { if (tails.get(key) === next) tails.delete(key); });
    return tail;
  }
  function broadcast(key: string, event: RoomEvent, except?: WebSocket) {
    groups.get(key)?.forEach((_, socket) => { if (socket !== except) send(socket, event); });
  }
  const roster = (key: string) => broadcast(key, { type: 'roster', members: [...groups.get(key)?.values() ?? []] });
  server.on('upgrade', (req, socket, head) => {
    if (req.url?.split('?')[0] !== '/api/live') return;
    if (!sameOrigin(req)) { socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws));
  });
  wss.on('connection', socket => {
    const self = randomUUID();
    let key = '', client = '', joining = false;
    const deadline = setTimeout(() => socket.close(1008, 'Join a board first'), 10000);
    socket.on('error', () => socket.terminate());
    socket.on('close', () => {
      clearTimeout(deadline);
      const group = groups.get(key);
      group?.delete(socket);
      if (group?.size) roster(key); else groups.delete(key);
    });
    socket.on('message', async raw => {
      try {
        const m: unknown = JSON.parse(raw.toString());
        if (!record(m)) throw new Error();
        if (!key) {
          if (joining || m.type !== 'join' || typeof m.code !== 'string' || !codePattern.test(m.code) ||
            typeof m.name !== 'string' || !m.name.trim() || m.name.length > 32 ||
            typeof m.client !== 'string' || !/^[a-f0-9]{32}$/.test(m.client)) throw new Error();
          joining = true;
          const roomKey = keyFor(m.code), name = m.name.trim();
          client = m.client;
          await serial(roomKey, async () => {
            const room = await (await store()).get(roomKey);
            if (!room) { socket.close(1008, 'Board not found'); return; }
            if (socket.readyState !== WebSocket.OPEN) return;
            clearTimeout(deadline);
            key = roomKey;
            const group = groups.get(key) ?? new Map<WebSocket, Member>();
            const used = new Set([...group.values()].map(p => p.color));
            const color = palette.findIndex((_, i) => !used.has(i));
            group.set(socket, { id: self, name, color: color < 0 ? group.size % palette.length : color });
            groups.set(key, group);
            send(socket, { type: 'welcome', board: room.board, revision: room.revision, acknowledged: room.receipts[client] ?? 0, self });
            roster(key);
          });
        } else if (m.type === 'cursor') {
          const p = m.pointer;
          if (p !== null && !(record(p) && Number.isFinite(p.x) && Number.isFinite(p.y) && ['pointer','laser'].includes(String(p.tool)))) return;
          broadcast(key, { type: 'cursor', id: self, pointer: p as import('../src/live/protocol').Pointer | null }, socket);
        } else if (m.type === 'edit') {
          const { seq, patch } = m;
          if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 1 || !validPatch(patch)) {
            send(socket, { type: 'error', message: 'This change could not be synced.' }); return;
          }
          await serial(key, async () => {
            const db = await store();
            const room = await db.get(key);
            if (!room) throw new Error();
            const last = room.receipts[client] ?? 0;
            if (seq !== last + 1) {
              send(socket, { type: 'welcome', board: room.board, revision: room.revision, acknowledged: last, self }); return;
            }
            const board = applyPatch(room.board, patch);
            if (Buffer.byteLength(JSON.stringify(board)) > LIMIT) {
              send(socket, { type: 'error', message: 'Board storage limit reached. Your latest changes are unsynced.' }); return;
            }
            const revision = room.revision + 1;
            await db.save(key, { board, revision, receipts: { ...room.receipts, [client]: seq } });
            broadcast(key, { type: 'accepted', client, seq, patch, revision });
          });
        }
      } catch { socket.close(1011, 'Connection interrupted'); }
    });
  });
  const waiting = new WeakSet<WebSocket>();
  wss.on('connection', ws => ws.on('pong', () => waiting.delete(ws)));
  const timer = setInterval(() => wss.clients.forEach(ws => {
    if (waiting.has(ws)) ws.terminate(); else { waiting.add(ws); ws.ping(); }
  }), 20000);
  timer.unref();
  server.once('close', () => { clearInterval(timer); wss.close(); void storage?.then(db => db.close()); });

  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.url?.split('?')[0] !== '/api/rooms') { next(); return; }
    if (req.method !== 'POST' || !sameOrigin(req) || !req.headers['content-type']?.startsWith('application/json')) { reply(res, 403, {}); return; }
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > LIMIT) { reply(res, 413, { error: 'This board exceeds the 24 MB sharing limit.' }); return; }
        chunks.push(chunk);
      }
      const board = parseBoard(Buffer.concat(chunks).toString());
      const scene = sceneFrom(board.canvas);
      if (!validPatch({ title: board.title, elements: scene.elements.map(e => ({ id: e.id, create: e })), files: scene.files,
        paper: scene.appState, research: Object.entries(board.research).map(([id, set]) => ({ id, set })) })) throw new Error();
      const code = Array.from(randomBytes(12), b => alphabet[b % 32]).join('');
      try {
        await (await store()).create(keyFor(code), { board: { title: board.title, scene, research: board.research }, revision: 0, receipts: {} });
      } catch { reply(res, 503, { error: 'Board storage is unavailable. Try sharing again.' }); return; }
      reply(res, 201, { code });
    } catch { reply(res, 400, { error: 'This board could not be shared.' }); }
  };
}
