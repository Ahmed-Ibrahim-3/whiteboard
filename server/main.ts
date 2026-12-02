import { access } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import sirv from 'sirv';
import { roomService } from './rooms.ts';

const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be between 1 and 65535.');
const origin = process.env.PUBLIC_ORIGIN;
if (origin && (!URL.canParse(origin) || new URL(origin).origin !== origin || !/^https?:\/\//.test(origin))) {
  throw new Error('Set PUBLIC_ORIGIN to the external origin including its scheme and any port, without a path.');
}
if (!process.env.DATABASE_URL && !process.env.BOARD_DATA_DIR) {
  throw new Error('Set DATABASE_URL for PostgreSQL or BOARD_DATA_DIR to a persistent SQLite directory.');
}

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
await access(dist + 'index.html').catch(() => { throw new Error('Build the web app with npm run build before starting.'); });
const assets = sirv(dist, { etag: true, setHeaders(res, path) {
  res.setHeader('Cache-Control', path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
} });
const server = createServer();
const rooms = roomService(server, undefined, origin);
server.on('request', (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  void rooms(req, res, () => {
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }).end(); return; }
    assets(req, res, () => { res.writeHead(404).end(); });
  }).catch(() => {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
});
server.on('upgrade', (req, socket) => {
  if (req.url?.split('?')[0] !== '/api/live') socket.destroy();
});
server.listen(port, process.env.HOST ?? '0.0.0.0', () => console.log(`Whiteboard listening on port ${port}`));
function shutdown() {
  rooms.beginShutdown();
  server.close();
  setTimeout(() => process.exit(1), 20000).unref();
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
