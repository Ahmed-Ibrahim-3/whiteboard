// Run against the isolated deployment from deploy/compose.check.yaml.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { createBoard } from '../src/boards/storage.ts';

const [phase, stateFile] = process.argv.slice(2);
assert.ok(['exercise', 'reopen'].includes(phase) && stateFile, 'Expected exercise|reopen and a temporary file');
const origin = 'https://localhost:18443';
const count = 16;
const sockets = new Set();
const deadline = setTimeout(() => { console.error('Timed out waiting for the release check'); process.exit(1); }, 45000);

async function join(code, client) {
  const ws = new WebSocket('wss://localhost:18443/api/live', { origin });
  const events = [];
  let notify;
  sockets.add(ws);
  ws.on('message', raw => { events.push(JSON.parse(raw.toString())); notify?.(); });
  await once(ws, 'open');
  ws.send(JSON.stringify({ type: 'join', code, client, name: 'Participant ' + client.slice(-4) }));
  async function next(type, matches = () => true) {
    for (;;) {
      const i = events.findIndex(m => m.type === type && matches(m));
      if (i >= 0) return events.splice(i, 1)[0];
      await new Promise(resolve => { notify = resolve; });
    }
  }
  return { client, welcome: await next('welcome'), next, ws, send: message => ws.send(JSON.stringify(message)) };
}

try {
  const health = await fetch(origin + '/healthz', { signal: AbortSignal.timeout(8000) });
  assert.equal(health.status, 200);
  assert.equal((await health.json()).ready, true);
  if (phase === 'exercise') {
    const home = await fetch(origin);
    assert.equal(home.status, 200);
    const html = await home.text();
    const bundle = html.match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
    assert.ok(bundle, 'Missing built app bundle');
    const asset = await fetch(origin + bundle, { method: 'HEAD' });
    assert.equal(asset.status, 200);
    assert.match(asset.headers.get('cache-control'), /immutable/);
    const response = await fetch(origin + '/api/rooms', { method: 'POST', headers: { origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(createBoard()) });
    assert.equal(response.status, 201);
    const { code } = await response.json();
    const peers = await Promise.all(Array.from({ length: count }, () => join(code, randomBytes(16).toString('hex'))));
    await peers[0].next('roster', m => m.members.length === count);
    for (const [i, peer] of peers.entries()) {
      peer.send({ type: 'edit', seq: 1, patch: { research: [{ id: 'note-' + i, set: { notes: 'Finding ' + i } }] } });
    }
    await Promise.all(peers.map(async peer => {
      for (let revision = 1; revision <= count; revision++) assert.equal((await peer.next('accepted')).revision, revision);
    }));
    const host = peers[0];
    host.send({ type: 'chat', seq: 1, text: 'Ready to review' });
    await Promise.all(peers.map(async peer => assert.equal((await peer.next('chat')).message.text, 'Ready to review')));
    host.send({ type: 'cursor', pointer: { x: 11, y: 19, tool: 'pointer' } });
    assert.equal((await peers[1].next('cursor')).pointer.y, 19);
    await writeFile(stateFile, JSON.stringify({ code, client: host.client }), { mode: 0o600 });
    console.log('16 clients received ordered edits and chat over WSS. Presence and cursor updates passed.');
  } else {
    const { code, client } = JSON.parse(await readFile(stateFile, 'utf8'));
    const { welcome } = await join(code, client);
    assert.equal(welcome.revision, count);
    assert.equal(welcome.acknowledged, 1);
    assert.equal(welcome.chatAcknowledged, 1);
    assert.equal(welcome.chat.at(-1).text, 'Ready to review');
    for (let i = 0; i < count; i++) assert.equal(welcome.board.research['note-' + i].notes, 'Finding ' + i);
    console.log('The original invitation restored all edits, chat, and acknowledgments after the app restarted.');
  }
} finally {
  for (const ws of sockets) ws.terminate();
  clearTimeout(deadline);
}
