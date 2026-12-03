# Research board

A collaborative research canvas. Built with React, TypeScript, and the open-source Excalidraw editor.

## Try the Cloudflare version locally

Use Node.js 24. Run these commands from the project directory.

```sh
npm ci
npm run build
npm run dev:cloudflare
```

Open the local address printed by Wrangler, usually http://127.0.0.1:8787. Choose **Share**, create an invitation, and open the link in a private browser window. Give the second participant a different name. Draw a note, send a chat message, and try the cursor button beside their name. Stop and restart the same command, then reopen the invitation to recover the board and its chat. Local room data is saved under `.wrangler/state/`. A private board stays in the browser profile and origin where it was saved.

The preview runs entirely on your computer. A localhost invitation works in other browser sessions on that computer. Testing across networks requires a reachable deployment. [Cloudflare architecture, verification and import guide](cloudflare/README.md)

## Docker deployment for devices on different networks

Use the included Docker Compose deployment for a public HTTPS address, secure live collaboration, and durable PostgreSQL storage. The launch guide covers hosting, importing existing shared boards, and testing from Wi-Fi and mobile data. [Public deployment guide](deploy/README.md)

## Run locally

Use Node.js 24 (see `.nvmrc`) and npm:

```sh
npm ci
npm run dev
```

Open the Local URL Vite prints, normally http://127.0.0.1:5173. Dependencies are already installed in the initial checkout. `npm ci` also copies Excalidraw's fonts into the ignored `public/excalidraw/` directory, so fonts load locally.

## Try it out

1. Give the board a title in the header.
2. Draw using the left tool rail. Use Space + drag to pan.
3. Click **Note**, then double-click its text to edit (or select the card and press Enter). Press Escape to finish.
4. Select the card's shape. In **Research**, choose a type and add a source and notes.
5. Click **Save board** (or Cmd/Ctrl+S). Reload the page and select the same shape: its research context returns. Expand **Element details** to inspect the stable ID.

Private boards use explicit saves in browser storage. The header shows unsaved changes and storage failures. Open the same origin to reopen your private board.

## Share a board

1. Choose **Share**, enter your display name, and select **Create invitation**. The shared board starts with the current canvas, images, title, and research annotations.
2. Send **Copy link** or **Copy code** to a collaborator. They can open the link, or open the same whiteboard server and choose **Share → Join with a code**. Each person enters their own display name.
3. Draw or annotate in either session. Shared edits save automatically. Open **Chat** to message the board or see who is online. Press Enter to send and Shift+Enter to start a new line. Each board keeps its latest 100 messages for people who join or reconnect.
4. Click the cursor beside a participant to centre your view on their latest canvas position at your current zoom. The button becomes available after they point at the canvas.
5. **Share** opens the invitation link and code in the chat panel. **Return to private board** reopens your browser's local board.

For two browsers on the same computer, the default local URL works. For two devices on the same network, run `npm run dev -- --host 0.0.0.0` and open Vite's **Network** URL on the host device **before copying the invitation**. A localhost link points each recipient at their own computer. For a built local preview use `npm run build` followed by `npm run preview -- --host 0.0.0.0`. Internet sharing requires a reachable host serving the app and forwarding WebSocket upgrades for `/api/live`. Serve over HTTPS for internet use.

### Shared state and recovery

- The invitation is an edit credential. Anyone who has it can enter the room. Display names identify a session on the canvas. The server stores a hash of the invitation code. Room codes are included in the invitation URL fragment.
- Both hosting options use the same TypeScript board format and edit protocol. On Cloudflare, each board has its own room. On Docker, the Node service manages all open rooms. Each accepted edit has a board revision. The service serialises edits per board, persists them, then acknowledges the author and broadcasts to the room. Updates address stable element IDs and individual changed properties. Independent properties merge. For the same property, the most recently accepted edit wins. A stale modification cannot restore a deleted shape. Undo can explicitly restore it.
- Cursors and the online roster are transient. Zoom, pan, selection and text focus belong to each user. Incoming canvas updates wait until a local drawing or text interaction finishes. Images and code blocks travel with their file data.
- A disconnected tab queues its committed edits in memory. When it reconnects, it receives the latest snapshot and the last acknowledged edit number, then replays pending edits. Keep the tab open until **All changes synced** appears. Closing a tab with pending changes prompts before leaving.
- Shared boards survive server restarts. By default, Node 24 stores them in SQLite under `.whiteboard-data/`. Set `BOARD_DATA_DIR` to use a different persistent directory. Set `DATABASE_URL` in the server environment to use PostgreSQL instead. The database role needs permission to create the `shared_boards` table on first use. This version runs one collaboration service process and stores one snapshot per board with a 24 MB limit including embedded files.

## Research feedback

Object names follow the text on the canvas. Empty shapes appear as **Untitled rectangle**, **Untitled ellipse**, etc. Click the name or pencil in the Research panel to open the shape's canvas text editor; press Escape to finish. Renaming uses the editor's normal wrapping and undo/redo, and retains the object's research metadata. The research type icon is shown inside its dropdown; source and notes status remain beside their fields.

- Assigning a research type adds a coloured label and a distinct type icon beside the object. Adding a source or notes adds link/document icons; those indicators also work without a research type. Whitespace-only fields count as empty.
- Badges follow moving, resizing, rotating, panning, and zooming objects. They stay readable at a fixed screen size and remain visible with the Research panel closed. In Select mode, click a badge to open that object's research details. Drawing tools pass through badges.
- The panel shows whether each field has been added. **Annotated objects** lists live annotated objects and can filter them by research type. Click an entry to select and centre its object. Deleted objects are excluded; canvas Undo restores their indicators and research metadata.
- HTTP/HTTPS source URLs have an **Open source** link. Other references remain plain text.
- Indicators follow the current board. Shared annotations save automatically. Use **Save board** on a private board. Existing board files need no migration. Canvas badges are app-owned overlays and are omitted from drawing/image exports along with research metadata.

`src/research/` owns research status, badges, and the panel. The canvas adapter supplies editor-independent element summaries and viewport bounds; assigning research does not change drawing styles, element IDs, or the editor's undo history.

**Canvas settings** includes search, image exports, drawing downloads, paper colours, grid, and object snapping. Research metadata is app-owned and is **not** included in drawing/image exports. The Clear canvas action asks for confirmation and can be undone within the current session; research entries are retained for undo. Undo history itself is not restored after reload.

## Drawing workspace

The canvas has a tool rail, shape picker, Style panel, settings panel, zoom controls, and empty state. **Style** changes selected elements, or the defaults for your next mark. A card's bound label follows its ink and opacity. Choose Clean, Sketch, or Loose for the drawing feel.

The highlighter uses a broad translucent freehand stroke with its own defaults; switching back to the pen restores the pen's settings. It adds visual emphasis and does not change research metadata. 

Shortcuts: 
* V select, 
* H pan, 
* P pen, 
* J highlight, 
* E erase, 
* R rectangle, 
* O ellipse, 
* D diamond, 
* L line, 
* A connector, 
* T text.

 Arrow keys move focus along the tool rail. Standard copy/paste, grouping, delete, text editing, and undo/redo stay with the engine.

#

`src/canvas/CanvasStudio.tsx` owns the controls and depends only on app-facing types in `types.ts`. `CanvasAdapter.tsx` translates those actions into Excalidraw's public API, reports view/selection state, and serializes documents without regenerating element IDs. Paper, grid, and snapping survive save/reload; transient UI state is excluded. Older saved boards remain supported.

`editor-chrome.css` contains the scoped integration selectors for the pinned Excalidraw 0.18.1 package. It hides the stock desktop/mobile toolbars while preserving text editing, context menus, search, and export dialogs. Native undo/redo controls are retained and restyled because the public imperative API exposes history clearing, but no methods to execute undo/redo. Check these selectors and both desktop/mobile layouts when upgrading Excalidraw.

The panel name action selects its object through the public API, then routes the editor's Enter shortcut through the adapter's own editor root once selection commits. The pinned SDK has no imperative text-edit method. Check this text-edit entry point when upgrading the editor.

## Verification

`npm test` covers private board persistence, research, canvas behaviour, shared edit merging, invite access and recovery after a server restart. `npm run build` runs TypeScript checks and creates the production bundle. The workspace redesign was also checked in the browser for card text editing, shape creation, connectors, selection styling and undo/redo, highlighter/pen defaults, save/reload, saved grid/snapping preferences, search, export dialog access, and mobile controls.


---

- [Excalidraw SDK installation](https://plus.excalidraw.com/docs/sdk/excalidraw/installation)
- [Excalidraw imperative API](https://plus.excalidraw.com/docs/sdk/excalidraw/api/props/excalidraw-api)
- [Excalidraw serialization utilities](https://plus.excalidraw.com/docs/sdk/excalidraw/api/utils)
- [Excalidraw source and MIT license](https://github.com/excalidraw/excalidraw)

