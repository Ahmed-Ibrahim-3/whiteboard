import { DurableObject } from 'cloudflare:workers';
import { parseBoard } from '../src/boards/document.ts';
import { chatTextLimit, codePattern, palette, sceneFrom } from '../src/live/protocol.ts';
import type { Pointer, Presence, RoomEvent, SavedRoom } from '../src/live/protocol.ts';
import { record, validPatch } from '../server/validate.ts';
import { boardLimit, byteLength, clientId, readText, roomKey, sequence, TooLarge, validBoard, validImport } from './format.ts';
import { RoomStorage } from './storage.ts';

type Session = { client: string; member: Presence };
const session = (ws: WebSocket): Session | null => ws.deserializeAttachment();
const response = (message: string, status: number) => Response.json({ error: message }, { status, headers: { 'Cache-Control': 'no-store' } });
const send = (ws: WebSocket, event: RoomEvent) => ws.send(JSON.stringify(event));

export class BoardRoom extends DurableObject<Env> {
  private db = new RoomStorage(this.ctx.storage.sql);

  async fetch(request: Request) {
    const path = new URL(request.url).pathname;
    if (path === '/connect' && request.headers.get('Upgrade') === 'websocket') {
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server);
      if (!this.db.exists()) server.close(1008, 'Board not found');
      return new Response(null, { status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': 'board-v1' } });
    }
    if (request.method !== 'POST' || !['/create', '/import'].includes(path)) return response('Unknown route', 404);
    if (this.db.exists()) return response('Room already exists', 409);
    let room: SavedRoom;
    try {
      if (path === '/import') {
        const data: unknown = JSON.parse(await readText(request, 32 * 1024 * 1024));
        if (!validImport(data)) throw new Error();
        room = data;
      } else {
        const input = parseBoard(await readText(request, boardLimit));
        const board = { title: input.title, research: input.research, scene: sceneFrom(input.canvas) };
        if (!validBoard(board)) throw new Error();
        room = { board, revision: 0, receipts: {} };
      }
    } catch (error) {
      return error instanceof TooLarge ? response('This board exceeds the sharing limit.', 413) : response('Invalid board document', 400);
    }
    // Another request can finish its upload while this one is reading the body.
    if (this.db.exists()) return response('Room already exists', 409);
    try {
      this.ctx.storage.transactionSync(() => this.db.initialize(room));
      return new Response(null, { status: 201 });
    } catch (error) {
      return error instanceof TooLarge ? response('This board exceeds the 24 MB sharing limit.', 413) : response('Board storage is unavailable.', 503);
    }
  }

  private peers() {
    return this.ctx.getWebSockets().filter(ws => ws.readyState === WebSocket.OPEN && session(ws));
  }
  private roster(departed?: WebSocket) {
    const sockets = this.peers().filter(ws => ws !== departed);
    this.broadcast({ type: 'roster', members: sockets.map(ws => session(ws)!.member) }, sockets);
  }
  private broadcast(event: RoomEvent, sockets = this.peers(), except?: WebSocket) {
    const payload = JSON.stringify(event);
    for (const ws of sockets) {
      if (ws === except) continue;
      try { ws.send(payload); }
      catch { ws.close(1011, 'Reconnect to sync'); }
    }
  }
  private welcome(ws: WebSocket, joined: Session) {
    const receipt = this.db.receipt(joined.client);
    send(ws, { type: 'welcome', board: this.db.board(), revision: this.db.header().revision,
      acknowledged: receipt.edits, self: joined.member.id, chat: this.db.history(), chatAcknowledged: receipt.messages });
  }
  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    if (typeof raw !== 'string' || (raw.length > boardLimit / 3 && byteLength(raw) > boardLimit)) {
      ws.close(1009, 'Message too large or unsupported'); return;
    }
    try {
      const m: unknown = JSON.parse(raw);
      if (!record(m)) { ws.close(1008, 'Invalid message'); return; }
      const joined = session(ws);
      if (!joined) {
        if (m.type !== 'join' || typeof m.code !== 'string' || !codePattern.test(m.code) || typeof m.name !== 'string' ||
            !m.name.trim() || m.name.length > 32 || typeof m.client !== 'string' || !clientId.test(m.client) ||
            !(this.ctx.id.equals(this.env.ROOMS.idFromName(await roomKey(m.code)))) || !this.db.exists()) {
          ws.close(1008, 'Invalid invitation'); return;
        }
        if (session(ws) || ws.readyState !== WebSocket.OPEN) return;
        const peers = this.peers();
        const used = new Set(peers.map(other => session(other)!.member.color));
        const free = palette.findIndex((_, index) => !used.has(index));
        const member = { id: crypto.randomUUID(), name: m.name.trim(), color: free < 0 ? peers.length % palette.length : free };
        ws.serializeAttachment({ client: m.client, member });
        this.welcome(ws, { client: m.client, member });
        this.roster();
      } else if (m.type === 'cursor') {
        const p = m.pointer;
        if (p !== null && !(record(p) && Number.isFinite(p.x) && Number.isFinite(p.y) && ['pointer','laser'].includes(String(p.tool)))) return;
        const pointer: Pointer | null = p && { x: p.x as number, y: p.y as number, tool: p.tool as Pointer['tool'] };
        if (pointer) joined.member.lastPointer = pointer;
        joined.member.pointerVisible = !!pointer;
        ws.serializeAttachment(joined);
        this.broadcast({ type: 'cursor', id: joined.member.id, pointer }, this.peers(), ws);
      } else if (m.type === 'edit') {
        const { patch, seq } = m;
        if (!sequence(seq) || seq < 1 || !validPatch(patch)) {
          send(ws, { type: 'error', message: 'This change could not be synced.' }); return;
        }
        if (seq !== this.db.receipt(joined.client).edits + 1) { this.welcome(ws, joined); return; }
        const revision = this.ctx.storage.transactionSync(() => this.db.edit(joined.client, seq, patch));
        this.broadcast({ type: 'accepted', patch, seq, revision, client: joined.client });
      } else if (m.type === 'chat') {
        const { text, seq } = m;
        if (!sequence(seq) || seq < 1 || typeof text !== 'string' || !text.trim() || text.length > chatTextLimit) {
          send(ws, { type: 'chat-rejected' }); return;
        }
        if (seq !== this.db.receipt(joined.client).messages + 1) { this.welcome(ws, joined); return; }
        const message = this.ctx.storage.transactionSync(() => this.db.addChat(seq, {
          author: joined.client, name: joined.member.name, color: joined.member.color, sentAt: Date.now(), text: text.trim()
        }));
        this.broadcast({ type: 'chat', message, seq });
      }
    } catch (error) {
      if (error instanceof TooLarge) send(ws, { type: 'error', message: 'Board storage limit reached. Your latest changes are unsynced.' });
      else ws.close(1011, 'Connection interrupted');
    }
  }

  webSocketClose(ws: WebSocket, code: number, reason: string) {
    if (session(ws)) this.roster(ws);
    if (ws.readyState !== WebSocket.CLOSED) {
      if (code === 1005 || code === 1006) ws.close(1000);
      else ws.close(code, reason);
    }
  }
  webSocketError(ws: WebSocket) {
    if (session(ws)) this.roster(ws);
    if (ws.readyState !== WebSocket.CLOSED) ws.close(1011, 'Connection interrupted');
  }
}
