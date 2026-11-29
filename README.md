# Research board

A collaborative research canvas. Built with React, TypeScript, and the open-source Excalidraw editor.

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

Saving is explicit. The header shows unsaved changes and storage failures, and the browser warns before leaving with unsaved work. A single board is kept per browser origin; switching browser, hostname, or port uses different storage. This is a local prototype with no accounts or shared access. Images are stored as part of the local document and can exhaust browser storage. Multiple tabs do not synchronise and the last successful save wins. Clearing browser data removes the board.

## Research feedback

Object names follow the text on the canvas. Empty shapes appear as **Untitled rectangle**, **Untitled ellipse**, etc. Click the name or pencil in the Research panel to open the shape's canvas text editor; press Escape to finish. Renaming uses the editor's normal wrapping and undo/redo, and retains the object's research metadata. The research type icon is shown inside its dropdown; source and notes status remain beside their fields.

- Assigning a research type adds a coloured label and a distinct type icon beside the object. Adding a source or notes adds link/document icons; those indicators also work without a research type. Whitespace-only fields count as empty.
- Badges follow moving, resizing, rotating, panning, and zooming objects. They stay readable at a fixed screen size and remain visible with the Research panel closed. In Select mode, click a badge to open that object's research details. Drawing tools pass through badges.
- The panel shows whether each field has been added. **Annotated objects** lists live annotated objects and can filter them by research type. Click an entry to select and centre its object. Deleted objects are excluded; canvas Undo restores their indicators and research metadata.
- HTTP/HTTPS source URLs have an **Open source** link. Other references remain plain text.
- Indicators reflect the current board; use **Save board** to persist changes. Existing board files need no migration. Canvas badges are app-owned overlays and are omitted from drawing/image exports along with research metadata.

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

`npm test` runs persistence tests. `npm run build` runs TypeScript checks and creates the production bundle. The workspace redesign was also checked in the browser for card text editing, shape creation, connectors, selection styling and undo/redo, highlighter/pen defaults, save/reload, saved grid/snapping preferences, search, export dialog access, and mobile controls.


---

- [Excalidraw SDK installation](https://plus.excalidraw.com/docs/sdk/excalidraw/installation)
- [Excalidraw imperative API](https://plus.excalidraw.com/docs/sdk/excalidraw/api/props/excalidraw-api)
- [Excalidraw serialization utilities](https://plus.excalidraw.com/docs/sdk/excalidraw/api/utils)
- [Excalidraw source and MIT license](https://github.com/excalidraw/excalidraw)

