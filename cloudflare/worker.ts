import { codePattern } from '../src/live/protocol.ts';
import { roomKey } from './format.ts';
export { BoardRoom } from './room.ts';

type Settings = Env & { BOARD_IMPORT_TOKEN?: string };
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (path === '/healthz') return json({ ready: true });
    if (!path.startsWith('/api/')) return env.ASSETS.fetch(request);
    const origin = request.headers.get('Origin');
    if (origin && origin !== url.origin) return json({}, 403);

    if (path === '/api/rooms' && request.method === 'POST') {
      if (!request.headers.get('Content-Type')?.startsWith('application/json')) return json({}, 415);
      const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
      if (!(await env.CREATE_LIMIT.limit({ key: ip })).success) {
        return json({ error: 'Too many new boards. Try again in a minute.' }, 429);
      }
      const code = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => alphabet[b % alphabet.length]).join('');
      const room = env.ROOMS.getByName(await roomKey(code));
      const result = await room.fetch('https://room/create', { method: 'POST', body: request.body });
      return result.status === 201 ? json({ code }, 201) : result;
    }

    if (path === '/api/live' && request.method === 'GET') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return json({}, 426);
      const offers = request.headers.get('Sec-WebSocket-Protocol')?.split(',').map(p => p.trim()) ?? [];
      const code = offers.find(p => p.startsWith('invite.'))?.slice(7);
      if (!offers.includes('board-v1') || !code || !codePattern.test(code)) return json({}, 403);
      return env.ROOMS.getByName(await roomKey(code)).fetch('https://room/connect', {
        headers: { Upgrade: 'websocket', 'Sec-WebSocket-Protocol': 'board-v1' }
      });
    }

    const key = path.match(/^\/api\/import\/([0-9a-f]{64})$/)?.[1];
    if (key && request.method === 'POST' && env.BOARD_IMPORT_TOKEN) {
      const supplied = request.headers.get('Authorization') ?? '';
      const [actual, expected] = await Promise.all([supplied, 'Bearer ' + env.BOARD_IMPORT_TOKEN]
        .map(value => crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));
      if (!crypto.subtle.timingSafeEqual(actual, expected)) return json({}, 403);
      return env.ROOMS.getByName(key).fetch('https://room/import', { method: 'POST', body: request.body });
    }
    return json({}, 404);
  }
} satisfies ExportedHandler<Settings>;
