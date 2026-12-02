import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WebSocket } from 'ws';
import { afterEach, expect, it, vi } from 'vitest';
import { roomService } from './rooms.ts';
import { createBoard } from '../src/boards/storage.ts';
import type { RoomEvent } from '../src/live/protocol.ts';

const cleanup: (() => Promise<void>)[] = [];
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!();
  vi.unstubAllEnvs();
});
async function start() {
  const http = createServer();
  const middleware = roomService(http);
  http.on('request', (req, res) => void middleware(req, res, () => res.writeHead(404).end()));
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  const address = http.address();
  if (!address || typeof address === 'string') throw new Error('No listening port');
  const url = '127.0.0.1:' + address.port;
  const sockets = new Set<WebSocket>();
  async function stop() {
    if (!http.listening) return;
    const closed = once(http, 'close');
    for (const socket of sockets) socket.terminate();
    http.close();
    await closed;
  }
  cleanup.push(stop);
  async function connect(code: string, client: string) {
    const socket = new WebSocket('ws://' + url + '/api/live');
    sockets.add(socket);
    const messages: RoomEvent[] = [];
    socket.on('message', raw => messages.push(JSON.parse(raw.toString())));
    await once(socket, 'open');
    socket.send(JSON.stringify({ type: 'join', code, client, name: 'Guest' }));
    async function wait<T extends RoomEvent['type']>(type: T) {
      await vi.waitFor(() => expect(messages.some(m => m.type === type)).toBe(true));
      return messages.splice(messages.findIndex(m => m.type === type), 1)[0] as Extract<RoomEvent, { type: T }>;
    }
    return { socket, wait };
  }
  return { url, connect, stop };
}

async function useTestStorage() {
  const dir = await mkdtemp(join(tmpdir(), 'board-room-test-'));
  cleanup.push(() => rm(dir, { recursive: true, force: true }));
  vi.stubEnv('BOARD_DATA_DIR', dir);
  vi.stubEnv('DATABASE_URL', '');
}

async function createInvitation(url: string): Promise<string> {
  const response = await fetch('http://' + url + '/api/rooms', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(createBoard()) });
  expect(response.status).toBe(201);
  const { code } = await response.json();
  return code;
}

it('checks invitations, persists before broadcasting, and recovers a missed acknowledgment after restart', async () => {
  await useTestStorage();
  const service = await start();
  const code = await createInvitation(service.url);
  const bad = await service.connect('AAAAAAAAAAAA', 'c'.repeat(32));
  expect((await once(bad.socket, 'close'))[0]).toBe(1008);
  const owner = await service.connect(code, 'a'.repeat(32));
  expect((await owner.wait('welcome')).revision).toBe(0);
  const peer = await service.connect(code, 'b'.repeat(32));
  await peer.wait('welcome');
  const update = { type: 'edit', seq: 1, patch: { title: 'Accepted once' } };
  owner.socket.send(JSON.stringify(update));
  expect((await peer.wait('accepted')).revision).toBe(1);
  await service.stop();

  const restarted = await start();
  const returned = await restarted.connect(code, 'a'.repeat(32));
  expect(await returned.wait('welcome')).toMatchObject({ acknowledged: 1, revision: 1, board: { title: 'Accepted once' } });
  returned.socket.send(JSON.stringify(update));
  expect((await returned.wait('welcome')).revision).toBe(1);
  returned.socket.send(JSON.stringify({ type: 'edit', seq: 2, patch: { title: 'Continued' } }));
  expect((await returned.wait('accepted')).revision).toBe(2);
});

it('keeps chat scoped to its board and restores chat and cursor context for joining participants', async () => {
  await useTestStorage();
  const service = await start();
  const code = await createInvitation(service.url);
  const author = 'a'.repeat(32);
  const owner = await service.connect(code, author);
  await owner.wait('welcome');
  owner.socket.send(JSON.stringify({ type: 'cursor', pointer: { x: 123, y: -57, tool: 'pointer' } }));
  const sendChat = (seq: number, text: string) => owner.socket.send(JSON.stringify({ type: 'chat', seq, text, name: 'Different name' }));
  sendChat(1, '   ');
  await owner.wait('chat-rejected');
  sendChat(1, '  First finding  ');
  const { message } = await owner.wait('chat');
  expect(message).toMatchObject({ id: 1, author, name: 'Guest', text: 'First finding' });

  const peer = await service.connect(code, 'b'.repeat(32));
  expect((await peer.wait('welcome')).chat).toEqual([message]);
  expect((await peer.wait('roster')).members).toContainEqual(expect.objectContaining({
    lastPointer: { x: 123, y: -57, tool: 'pointer' }, pointerVisible: true,
  }));
  sendChat(2, 'Reply here');
  expect((await peer.wait('chat')).message.text).toBe('Reply here');
  owner.socket.send(JSON.stringify({ type: 'edit', seq: 1, patch: { title: 'Research' } }));
  await peer.wait('accepted');
  const other = await service.connect(await createInvitation(service.url), 'c'.repeat(32));
  expect((await other.wait('welcome')).chat).toEqual([]);

  await service.stop();
  const restarted = await start();
  const returned = await restarted.connect(code, author);
  const restored = await returned.wait('welcome');
  expect(restored.chat.map(m => m.text)).toEqual(['First finding', 'Reply here']);
  expect(restored).toMatchObject({ chatAcknowledged: 2, revision: 1 });
  returned.socket.send(JSON.stringify({ type: 'chat', seq: 2, text: 'Reply here' }));
  expect((await returned.wait('welcome')).chat).toHaveLength(2);
});
