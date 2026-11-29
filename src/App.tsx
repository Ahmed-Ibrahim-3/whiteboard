import { useCallback, useEffect, useRef, useState } from 'react';
import { CanvasStudio } from './canvas/CanvasStudio';
import type { CanvasDocument, CanvasElementInfo, CanvasHandle, CanvasSelection } from './canvas/types';
import { createBoard, emptyMetadata, loadBoard, saveBoard } from './boards/storage';
import type { Board, ResearchMetadata } from './boards/storage';
import { ResearchPanel } from './research/ResearchPanel';
import { getResearchEntries } from './research/model';

function readInitialBoard(): { board: Board; error: string | null } {
  try { return { board: loadBoard(window.localStorage) ?? createBoard(), error: null }; }
  catch { return { board: createBoard(), error: 'The saved board could not be opened. Your previous saved data has not been changed. Saving will replace it.' }; }
}

export function App() {
  const [initial] = useState(readInitialBoard);
  const [board, setBoard] = useState(initial.board);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState(initial.error);
  const [ready, setReady] = useState(false);
  const [panelOpen, setPanelOpen] = useState(() => window.matchMedia('(min-width: 900px)').matches);
  const [selection, setSelection] = useState<CanvasSelection | null>(null);
  const [elements, setElements] = useState<readonly CanvasElementInfo[]>([]);
  const canvas = useRef<CanvasHandle>(null);
  const lastDocument = useRef<CanvasDocument | null>(null);
  const hasInitialChange = useRef(false);

  const handleChange = useCallback((document: CanvasDocument) => {
    if (lastDocument.current === document) return;
    lastDocument.current = document;
    setBoard(current => ({ ...current, canvas: document }));
    if (hasInitialChange.current) setDirty(true);
    hasInitialChange.current = true;
  }, []);

  const handleSelection = useCallback((next: CanvasSelection | null) => {
    setSelection(current => current?.id === next?.id ? current : next);
  }, []);
  const handleReady = useCallback(() => setReady(true), []);
  const openResearch = useCallback(() => setPanelOpen(true), []);

  const save = useCallback(() => {
    try {
      setBoard(saveBoard(board, window.localStorage));
      setDirty(false);
      setError(null);
    } catch { setError('Could not save in this browser. Storage may be full or unavailable. Your changes are still on the canvas.'); }
  }, [board]);

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (dirty) event.preventDefault();
    };
    const keyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        if (ready) save();
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('keydown', keyDown);
    return () => {
      window.removeEventListener('beforeunload', beforeUnload);
      window.removeEventListener('keydown', keyDown);
    };
  }, [dirty, ready, save]);

  const researchCount = getResearchEntries(elements, board.research).length;
  function updateMetadata(patch: Partial<ResearchMetadata>) {
    if (!selection) return;
    setBoard(current => ({ ...current, research: { ...current.research,
      [selection.id]: { ...(current.research[selection.id] ?? emptyMetadata), ...patch },
    } }));
    setDirty(true);
  }

  return <div className="app">
    <header className="app-header">
      <div className="brand" aria-label="Whiteboard"><span className="brand-symbol" aria-hidden="true">✳</span><span>Research<br /><b>Board</b></span></div>
      <div className="board-heading">
        <label className="sr-only" htmlFor="board-title">Board title</label>
        <input id="board-title" value={board.title} maxLength={120} onChange={event => {
          setBoard(current => ({ ...current, title: event.target.value })); setDirty(true);
        }} />
        <span className="save-state" role="status"><span className={dirty || error ? 'status-dot unsaved' : 'status-dot'} />
          {error ? 'Save needs attention' : dirty ? 'Unsaved changes' : board.updatedAt ? 'Saved in this browser' : 'Local board · not saved yet'}
        </span>
      </div>
      <div className="header-actions">
        <button className="secondary research-toggle" aria-expanded={panelOpen} onClick={() => setPanelOpen(value => !value)}>Research{researchCount > 0 && <span className="research-count">{researchCount}</span>}</button>
        <button className="primary" disabled={!ready} onClick={save}>Save board</button>
      </div>
    </header>
    {error && <div className="error-banner" role="alert">{error}</div>}
    <main className="workspace">
      <section className="canvas-area" aria-label="Research canvas">
        <div className="canvas-editor">
          <CanvasStudio ref={canvas} initialDocument={initial.board.canvas} onChange={handleChange}
            onSelectionChange={handleSelection} onReady={handleReady} research={board.research}
            selectedElementId={selection?.id} onElementsChange={setElements} onResearchOpen={openResearch} />
        </div>
      </section>
      {panelOpen && <ResearchPanel selection={selection} elements={elements} research={board.research} onChange={updateMetadata}
        onSelect={id => canvas.current?.selectElement(id, { scrollTo: true })} onEditText={id => canvas.current?.editElementText(id)}
        onClose={() => setPanelOpen(false)} />}
    </main>
  </div>;
}
