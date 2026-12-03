import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { roomService } from './server/rooms.ts';

export default defineConfig({
  plugins: [react(), {
    name: 'research-board-rooms',
    configureServer(server) { if (server.httpServer) server.middlewares.use(roomService(server.httpServer)); },
    configurePreviewServer(server) { server.middlewares.use(roomService(server.httpServer)); },
  }],
  server: { fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.dev.vars*', '**/.wrangler/**', '**/.whiteboard-data/**', '**/*.sqlite*'] } },
});
