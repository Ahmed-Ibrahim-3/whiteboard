import { useCallback, useEffect, useRef, useState } from 'react';
import { CanvasStudio } from './canvas/CanvasStudio';
import type { CanvasDocument, CanvasElementInfo, CanvasHandle, CanvasSelection } from './canvas/types';
import { createBoard, emptyMetadata, loadBoard, saveBoard } from './boards/storage';
import type { Board, ResearchMetadata } from './boards/storage';
import { RoomSession } from './live/RoomSession';
import type { RoomStatus } from './live/RoomSession';
import type { ChatMessage, Member } from './live/protocol';
import { CollaborationPanel } from './live/CollaborationPanel';
import { ShareDialog, inviteCode, inviteLink } from './live/ShareDialog';
import './live/sharing.css';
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
  const [panel, setPanel] = useState<'research' | 'chat' | null>(() => window.matchMedia('(min-width: 900px)').matches ? 'research' : null);
  const [inviting, setInviting] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [lastRead, setLastRead] = useState(0);
  useEffect(() => {
    if (panel === 'chat') setLastRead(messages.at(-1)?.id ?? 0);
  }, [panel, messages]);
  const [selection, setSelection] = useState<CanvasSelection | null>(null);
  const [elements, setElements] = useState<readonly CanvasElementInfo[]>([]);
  const [linkCode, setLinkCode] = useState(() => location.hash.startsWith('#board=') ? inviteCode(location.hash) : '');
  const [dialog, setDialog] = useState<'join' | 'share' | null>(linkCode ? 'join' : null);
  const [shareError, setShareError] = useState('');
  const [busy, setBusy] = useState(false);
  const [displayName, setDisplayName] = useState(() => {
    try { return localStorage.getItem('research-board.display-name') ?? ''; } catch { return ''; }
  });
  const [room, setRoom] = useState<RoomSession>();
  const attempt = useRef<RoomSession>();
  const creation = useRef<AbortController>();
  const [sharedInitial, setSharedInitial] = useState<CanvasDocument | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [status, setStatus] = useState<RoomStatus>({ label: '', pending: false, connected: false });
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
  const openResearch = useCallback(() => setPanel('research'), []);

  const save = useCallback(() => {
    if (room) return;
    try {
      setBoard(saveBoard(board, window.localStorage));
      setDirty(false);
      setError(null);
    } catch { setError('Could not save in this browser. Storage may be full or unavailable. Your changes are still on the canvas.'); }
  }, [board, room]);

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (room ? status.pending : dirty) event.preventDefault();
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
  }, [dirty, ready, save, room, status.pending]);

  useEffect(() => () => { attempt.current?.close(); creation.current?.abort(); }, []);

  useEffect(() => {
    function openInvitation() {
      if (room || !location.hash.startsWith('#board=')) return;
      creation.current?.abort();
      attempt.current?.close();
      attempt.current = undefined;
      setBusy(false);
      setLinkCode(inviteCode(location.hash)); setDialog('join'); setShareError('');
    }
    window.addEventListener('hashchange', openInvitation);
    return () => window.removeEventListener('hashchange', openInvitation);
  }, [room]);

  function closeDialog() {
    if (!room) {
      creation.current?.abort();
      attempt.current?.close();
      attempt.current = undefined;
      if (location.hash.startsWith('#board=')) history.replaceState(null, '', location.pathname + location.search);
    }
    setDialog(null); setBusy(false); setShareError('');
  }
  async function enterRoom(name: string, code?: string) {
    setBusy(true); setShareError('');
    const creating = !code;
    const controller = new AbortController();
    creation.current = controller;
    try {
      if (dirty) {
        try { saveBoard(board, localStorage); setDirty(false); }
        catch {
          if (!creating) throw new Error('Your private changes could not be saved in this browser. Save them before joining another board.');
        }
      }
      if (!code) {
        const response = await fetch('/api/rooms', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(board), signal: controller.signal });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error ?? 'Could not share this board.');
        code = result.code as string;
      }
      if (controller.signal.aborted) return;
      const sharedCode = code;
      let joined = false;
      const session = new RoomSession(code, name, {
        onBoard(next) {
          if (!joined) {
            joined = true;
            setSharedInitial(JSON.stringify(next.scene)); setRoom(session); setDirty(false); setError(null);
            setSelection(null); setElements([]); setReady(false); setBusy(false);
            setDisplayName(name);
            try { localStorage.setItem('research-board.display-name', name); } catch { /* Session still has a name. */ }
            history.replaceState(null, '', inviteLink(sharedCode));
            setDialog(null); setPanel('chat'); setInviting(creating);
          }
          setBoard(current => ({ ...current, title: next.title, research: next.research }));
        },
        onMembers: setMembers,
        onChat: setMessages,
        onStatus(next) {
          setStatus(next);
          if (!joined && attempt.current === session && next.label === 'Connecting…')
            setShareError('Waiting for the sharing service…');
        },
        onInvalid() { setShareError('Board not found. Check the invitation code.'); setBusy(false); },
      });
      attempt.current?.close(); attempt.current = session; session.connect();
    } catch (cause) {
      if (!controller.signal.aborted) {
        setBusy(false);
        setShareError(cause instanceof Error ? cause.message : 'Could not connect to this board.');
      }
    }
  }

  const unread = messages.filter(m => m.id > lastRead && m.author !== room?.client).length;
  const researchCount = getResearchEntries(elements, board.research).length;
  function updateMetadata(patch: Partial<ResearchMetadata>) {
    if (!selection) return;
    setBoard(current => ({ ...current, research: { ...current.research,
      [selection.id]: { ...(current.research[selection.id] ?? emptyMetadata), ...patch },
    } }));
    if (room) room.edit({ research: [{ id: selection.id, set: patch }] }); else setDirty(true);
  }

  return <div className="app">
    <header className="app-header">
      <div className="brand" aria-label="Whiteboard"><span className="brand-symbol" aria-hidden="true">✳</span><span>Research<br /><b>Board</b></span></div>
      <div className="board-heading">
        <label className="sr-only" htmlFor="board-title">Board title</label>
        <input id="board-title" value={board.title} maxLength={120} onChange={event => {
          const title = event.target.value;
          setBoard(current => ({ ...current, title }));
          if (room) room.edit({ title }); else setDirty(true);
        }} />
        <span className="save-state" role="status"><span className={(room ? !status.connected || status.pending : dirty || error) ? 'status-dot unsaved' : 'status-dot'} />
          {room ? status.label : error ? 'Save needs attention' : dirty ? 'Unsaved changes' : board.updatedAt ? 'Saved in this browser' : 'Local board · not saved yet'}
        </span>
      </div>
      <div className="header-actions">
        <button className="secondary research-toggle" aria-expanded={panel === 'research'} onClick={() => setPanel(value => value === 'research' ? null : 'research')}>Research{researchCount > 0 && <span className="research-count">{researchCount}</span>}</button>
        {room && <button className="secondary research-toggle" aria-expanded={panel === 'chat'} aria-controls="collaboration-panel"
          onClick={() => setPanel(current => current === 'chat' ? null : 'chat')}>Chat{unread > 0 && <span className="research-count" aria-label={unread + (unread === 1 ? ' unread message' : ' unread messages')}>{unread}</span>}</button>}
        <button className={room ? 'primary' : 'secondary'} disabled={!ready} onClick={() => {
          if (room) { setPanel('chat'); setInviting(true); }
          else { setShareError(''); setDialog('share'); }
        }}>Share</button>
        {!room && <button className="primary" disabled={!ready} onClick={save}>Save board</button>}
      </div>
    </header>
    {error && <div className="error-banner" role="alert">{error}</div>}
    <main className="workspace">
      <section className="canvas-area" aria-label="Research canvas">
        <div className="canvas-editor">
          <CanvasStudio key={room?.code ?? 'local'} room={room} ref={canvas} initialDocument={room ? sharedInitial : initial.board.canvas} onChange={handleChange}
            onSelectionChange={handleSelection} onReady={handleReady} research={board.research}
            selectedElementId={selection?.id} onElementsChange={setElements} onResearchOpen={openResearch} />
        </div>
      </section>
      {panel === 'research' && <ResearchPanel selection={selection} elements={elements} research={board.research} onChange={updateMetadata}
        onSelect={id => canvas.current?.selectElement(id, { scrollTo: true })} onEditText={id => canvas.current?.editElementText(id)}
        onClose={() => setPanel(null)} />}
      {room && <CollaborationPanel room={room} members={members} messages={messages} status={status} open={panel === 'chat'}
        inviting={inviting} onInvite={() => setInviting(value => !value)} onClose={() => setPanel(null)}
        onLeave={() => { if (status.pending) return; history.replaceState(null, '', location.pathname + location.search); location.reload(); }}
        jump={(x, y) => {
          canvas.current?.centerOnPoint(x, y);
          if (window.matchMedia('(max-width: 640px)').matches) setPanel(null);
        }}/>}
    </main>
    {dialog && <ShareDialog key={linkCode} mode={dialog} initialCode={linkCode} initialName={displayName}
      error={shareError} busy={busy} onClose={closeDialog}
      onMode={mode => { setShareError(''); setDialog(mode); }} onSubmit={enterRoom}/>}
  </div>;
}
