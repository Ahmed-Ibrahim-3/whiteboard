# Cloudflare hosting

The Worker serves the built React app and routes each shared board to a SQLite-backed Durable Object. Guests use the existing Share and Chat panels. The Cloudflare version can run with Workers Free. Cloudflare One Zero Trust is a separate product. Free usage has limits and operations can fail when a quota is exhausted. [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) · [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/)

## Local checks

Use Node.js 24 and run `npm ci` from the repository root.

```sh
npm test
npm run build
npm run check:cloudflare
npm run test:cloudflare
npx wrangler deploy --dry-run
```

The integration tests use temporary local storage. They cover access checks, two-room isolation, edits, chat, cursors after room hibernation, reconnect receipts, a near-24 MiB board and a SQLite backup import. To include the PostgreSQL import test, set `CF_TEST_POSTGRES_URL` to a **disposable local test database**. The test creates and removes its own fixture schema. CI runs both import tests on every change. Dry-run packages the Worker locally.

To open the app after building, run `npm run dev:cloudflare`. To pick up frontend changes, rebuild the app. Local emulation verifies behaviour. A hosted trial with Wi-Fi and mobile data is still needed to measure network latency and actual Cloudflare resource use, particularly when joining an image-heavy board.

## Board storage and access

- Static files are served directly. The Worker handles `/api/rooms`, `/api/live` and `/healthz`. The health endpoint reports that the Worker is reachable. Creating a board and opening its invitation also exercises storage.
- The invitation code is the edit credential. Links carry it in their fragment. During a WebSocket upgrade, the client offers the code in a protocol header so the Worker can select the room before accepting the connection. Only `board-v1` is returned. The room verifies the invitation again before sending a snapshot. Treat invitation links, handshake headers and join messages as private.
- Each board uses the same SHA-256 invitation hash as the Node server. Each accepted edit updates only the affected records, advances the revision and saves the author's acknowledgement in one transaction. Concurrent changes to the same property follow server acceptance order. A reconnect fetches the current board, chat and receipts before replaying pending changes.
- A board may contain up to 24 MiB, including embedded image data. The store splits large records into smaller SQLite values. Images use the existing board format. Chat keeps the latest 100 messages. Live cursor positions and names stay attached to open WebSockets while a room hibernates. [WebSocket hibernation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)
- Board creation has an approximate per-IP limit of 30 per minute in each Cloudflare location. Confirm the configured rate-limit namespace ID is available in the target account before deploying. [Rate limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)

## Rehearse an import

Use a backup copy of the Node service's SQLite database or a read-only PostgreSQL source. For SQLite, take a consistent backup including any committed WAL data. The importer copies one room at a time. A rerun skips every room already present, even if someone has since edited it. It preserves existing codes, revisions, chat and receipts. The 24 MiB board limit applies. A full import request, including receipts and chat, may be up to 32 MiB.

1. Set `BOARD_IMPORT_TOKEN` to a random secret in a local, Git-ignored `.dev.vars` file and restart Wrangler. Keep this file private. Without the secret the import route returns 404.
2. Set the same token in the importer's shell. By default the importer targets the local emulator at http://127.0.0.1:8787. Set `BOARD_IMPORT_ORIGIN` if the emulator uses another port.
3. For SQLite, run `node scripts/import-cloudflare.mjs /path/to/backup.sqlite`. For PostgreSQL, set `BOARD_SOURCE_POSTGRES_URL` to the backup connection string and run `node scripts/import-cloudflare.mjs` without a path.
4. Use an existing code to open the copy, inspect its contents and chat, and reopen it after restarting Wrangler. Links to an older hostname still open that host. On a new hostname, join with the original code or copy a fresh link from the new host.
5. Remove the temporary token from the file and shell and restart Wrangler to close the import route.

For a future migration of an active installation, pause writes on the old service before taking the final backup. A retry skips imported rooms, so a rehearsal belongs in separate storage from the eventual destination.
