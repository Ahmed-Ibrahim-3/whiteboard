import { isIP } from 'node:net';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { applyPatch, chatHistoryLimit, chatTextLimit, codePattern, palette, sceneFrom } from '../src/live/protocol.ts';
import type { Presence, Pointer, RoomEvent, SavedRoom } from '../src/live/protocol.ts';
import { parseBoard } from '../src/boards/storage.ts';
import { openStore } from './store.ts';
import type { RoomStore } from './store.ts';
import { record, validPatch } from './validate.ts';

const LIMIT = 24 * 1024 * 1024;
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const keyFor = (code: string) => createHash('sha256').update(code).digest('hex');
function sameOrigin(req: IncomingMessage, publicOrigin?: string) {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (publicOrigin) return origin === publicOrigin;
  return URL.canParse(origin) && new URL(origin).host === req.headers.host;
}
const send = (socket: WebSocket, event: RoomEvent) => { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(event)); };
function reply(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(body));
}

interface UpgradeServer {
  on(event: 'upgrade', listener: (req: IncomingMessage, socket: import('node:stream').Duplex, head: Buffer) => void): unknown;
  once(event: 'close', listener: () => void): unknown;
}
export function roomService(server: UpgradeServer, connectStore: () => Promise<RoomStore> = openStore, publicOrigin?: string) {
  let stopping = false;
  let storage: Promise<RoomStore> | undefined;
  const store = () => storage ??= connectStore().catch(error => { storage = undefined; throw error; });
  const wss = new WebSocketServer({ noServer: true, maxPayload: LIMIT });
  const groups = new Map<string, Map<WebSocket, Presence>>();
  let activeCreations = 0;
  const createRates = new Map<string, { count: number; until: number }>();
  const tails = new Map<string, Promise<void>>();
  function serial(key: string, work: () => Promise<void>) {
    const tail = (tails.get(key) ?? Promise.resolve()).then(work);
    const next = tail.catch(() => {});
    tails.set(key, next);
    void next.then(() => { if (tails.get(key) === next) tails.delete(key); });
    return tail;
  }
  function broadcast(key: string, event: RoomEvent, except?: WebSocket) {
    const payload = JSON.stringify(event);
    groups.get(key)?.forEach((_, socket) => {
      if (socket === except || socket.readyState !== WebSocket.OPEN) return;
      if (event.type === 'cursor' && socket.bufferedAmount > 128 * 1024) return;
      if (socket.bufferedAmount > LIMIT) { socket.terminate(); return; }
      socket.send(payload);
    });
  }
  const roster = (key: string) => broadcast(key, { type: 'roster', members: [...groups.get(key)?.values() ?? []] });
  server.on('upgrade', (req, socket, head) => {
    if (req.url?.split('?')[0] !== '/api/live') return;
    if (stopping || !sameOrigin(req, publicOrigin)) { socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws));
  });
  wss.on('connection', socket => {
    const self = randomUUID();
    let key = '', client = '', joining = false;
    const welcome = (room: SavedRoom) => send(socket, { type: 'welcome', board: room.board, revision: room.revision,
      acknowledged: room.receipts[client] ?? 0, self, chat: room.chat ?? [], chatAcknowledged: room.chatReceipts?.[client] ?? 0 });
    const deadline = setTimeout(() => socket.close(1008, 'Join a board first'), 10000);
    socket.on('error', () => socket.terminate());
    socket.on('close', () => {
      clearTimeout(deadline);
      const group = groups.get(key);
      group?.delete(socket);
      if (group?.size) roster(key); else groups.delete(key);
    });
    socket.on('message', async raw => {
      if (stopping) return;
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
            const group = groups.get(key) ?? new Map<WebSocket, Presence>();
            const used = new Set([...group.values()].map(p => p.color));
            const color = palette.findIndex((_, i) => !used.has(i));
            group.set(socket, { id: self, name, color: color < 0 ? group.size % palette.length : color });
            groups.set(key, group);
            welcome(room);
            roster(key);
          });
        } else if (m.type === 'cursor') {
          const p = m.pointer;
          if (p !== null && !(record(p) && Number.isFinite(p.x) && Number.isFinite(p.y) && ['pointer','laser'].includes(String(p.tool)))) return;
          const member = groups.get(key)?.get(socket);
          if (!member) return;
          const pointer: Pointer | null = p && { x: p.x as number, y: p.y as number, tool: p.tool as Pointer['tool'] };
          if (pointer) member.lastPointer = pointer;
          member.pointerVisible = !!pointer;
          broadcast(key, { type: 'cursor', id: self, pointer }, socket);
        } else if (m.type === 'chat') {
          const { text, seq } = m;
          const author = groups.get(key)?.get(socket);
          if (!author || typeof text !== 'string' || !text.trim() || text.length > chatTextLimit ||
            typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 1) {
            send(socket, { type: 'chat-rejected' }); return;
          }
          await serial(key, async () => {
            const db = await store();
            const room = await db.get(key);
            if (!room) throw new Error();
            const last = room.chatReceipts?.[client] ?? 0;
            if (seq !== last + 1) { welcome(room); return; }
            const history = room.chat ?? [];
            const message = { id: (history.at(-1)?.id ?? 0) + 1, author: client, name: author.name,
              color: author.color, text: text.trim(), sentAt: Date.now() };
            await db.save(key, { ...room, chat: [...history, message].slice(-chatHistoryLimit),
              chatReceipts: { ...room.chatReceipts, [client]: seq } });
            broadcast(key, { type: 'chat', message, seq });
          });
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
              welcome(room); return;
            }
            const board = applyPatch(room.board, patch);
            if (Buffer.byteLength(JSON.stringify(board)) > LIMIT) {
              send(socket, { type: 'error', message: 'Board storage limit reached. Your latest changes are unsynced.' }); return;
            }
            const revision = room.revision + 1;
            await db.save(key, { ...room, board, revision, receipts: { ...room.receipts, [client]: seq } });
            broadcast(key, { type: 'accepted', client, seq, patch, revision });
          });
        }
      } catch { socket.close(1011, 'Connection interrupted'); }
    });
  });
  const waiting = new WeakSet<WebSocket>();
  wss.on('connection', ws => ws.on('pong', () => waiting.delete(ws)));
  const timer = setInterval(() => {
    for (const [ip, rate] of createRates) if (rate.until <= Date.now()) createRates.delete(ip);
    wss.clients.forEach(ws => {
      if (waiting.has(ws)) ws.terminate(); else { waiting.add(ws); ws.ping(); }
    });
  }, 20000);
  timer.unref();
  function beginShutdown() {
    stopping = true;
    clearInterval(timer);
    for (const socket of wss.clients) socket.close(1012, 'Server restarting');
  }
  server.once('close', () => {
    beginShutdown();
    wss.close();
    void Promise.all(tails.values()).then(async () => (await storage)?.close());
  });

  async function handle(req: IncomingMessage, res: ServerResponse, next: () => void) {
    if (req.url?.split('?')[0] === '/healthz') {
      try {
        if (stopping) { reply(res, 503, { ready: false }); return; }
        await (await store()).ready();
        reply(res, 200, { ready: true });
      } catch { reply(res, 503, { ready: false }); }
      return;
    }
    if (req.url?.split('?')[0] !== '/api/rooms') { next(); return; }
    if (stopping) { reply(res, 503, {}); return; }
    if (req.method !== 'POST' || !sameOrigin(req, publicOrigin) || !req.headers['content-type']?.startsWith('application/json')) { reply(res, 403, {}); return; }
    if (activeCreations >= 4) {
      res.setHeader('Retry-After', '5'); reply(res, 503, { error: 'Board creation is busy. Try again shortly.' }); return;
    }
    if (publicOrigin) {
      const forwarded = req.headers['x-real-ip'];
      const ip = process.env.TRUST_PROXY === '1' && typeof forwarded === 'string' && isIP(forwarded)
        ? forwarded : req.socket.remoteAddress ?? 'unknown';
      const now = Date.now();
      let rate = createRates.get(ip);
      if (!rate || rate.until <= now) { rate = { count: 0, until: now + 60000 }; createRates.set(ip, rate); }
      if (++rate.count > 30) {
        res.setHeader('Retry-After', String(Math.ceil((rate.until - now) / 1000)));
        reply(res, 429, { error: 'Too many new boards. Try again in a minute.' }); return;
      }
    }
    activeCreations++;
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
    finally { activeCreations--; }
  }
  return Object.assign(handle, { beginShutdown });
}
