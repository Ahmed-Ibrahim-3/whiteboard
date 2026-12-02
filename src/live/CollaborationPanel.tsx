import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { CanvasIcon } from '../canvas/CanvasIcon';
import type { RoomSession, RoomStatus } from './RoomSession';
import { chatTextLimit, formatCode, palette } from './protocol';
import type { ChatMessage, Member } from './protocol';
import { inviteLink } from './ShareDialog';

function Invitation({ code, pending, onLeave }: { code: string; pending: boolean; onLeave(): void }) {
  const [feedback, setFeedback] = useState('');
  async function copy(id: string) {
    const input = document.getElementById(id) as HTMLInputElement;
    input.select();
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(input.value);
      else if (!document.execCommand('copy')) throw new Error();
      setFeedback(id === 'invite-link' ? 'Link copied' : 'Code copied');
    } catch { setFeedback('Press Ctrl+C or ⌘C to copy the selected text.'); }
  }
  return <div className="room-invite">
    <p>Anyone with the link or code can edit this board and read its chat.</p>
    {(['link','code'] as const).map(kind => <div className="invite-field" key={kind}>
      <label htmlFor={'invite-' + kind}>{kind === 'link' ? 'Invite link' : 'Share code'}</label>
      <div><input id={'invite-' + kind} readOnly value={kind === 'link' ? inviteLink(code) : formatCode(code)} />
        <button className="secondary" onClick={() => void copy('invite-' + kind)}>Copy {kind}</button></div>
    </div>)}
    {feedback && <p role="status">{feedback}</p>}
    <button className="quiet leave-room" disabled={pending} onClick={onLeave}>Return to private board</button>
  </div>;
}

function CursorButton({ room, member, jump }: { room: RoomSession; member: Member; jump(x: number, y: number): void }) {
  const available = useSyncExternalStore(room.subscribePointers, () => room.lastPointers.has(member.id));
  const label = `Go to ${member.name}'s cursor`;
  return <button type="button" className="cursor-jump" aria-label={label} disabled={!available}
    title={available ? label : `${member.name} hasn't pointed at the canvas yet`}
    onClick={() => { const p = room.lastPointers.get(member.id); if (p) jump(p.x, p.y); }}>
    <CanvasIcon name="selection" />
  </button>;
}

interface Props {
  room: RoomSession;
  members: Member[];
  messages: ChatMessage[];
  status: RoomStatus;
  open: boolean;
  inviting: boolean;
  onInvite(): void;
  onLeave(): void;
  onClose(): void;
  jump(x: number, y: number): void;
}
const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

export function CollaborationPanel({ room, members, messages, status, open, inviting, onInvite, onClose, onLeave, jump }: Props) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const log = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  useLayoutEffect(() => {
    if (open && atBottom.current && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages, open, inviting]);
  useEffect(() => {
    if (!open) atBottom.current = true;
  }, [open]);

  async function submit() {
    if (sending || !draft.trim() || !status.connected) return;
    setSending(true); setError('');
    const accepted = await room.sendChat(draft);
    setSending(false);
    if (!accepted) { setError('Message could not be sent. Try again.'); return; }
    setDraft('');
    atBottom.current = true;
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }
  return <aside id="collaboration-panel" className="collaboration-panel" aria-labelledby="board-chat-title" hidden={!open}>
    <div className="panel-heading"><h1 id="board-chat-title">Board chat</h1>
      <button className="close-button" aria-label="Close chat" onClick={onClose}>×</button></div>
    <div className="room-information">
      <button type="button" className="invite-toggle" onClick={onInvite} aria-expanded={inviting} aria-controls="invite-section">
        Invite people <span aria-hidden="true">{inviting ? '−' : '+'}</span></button>
      <div id="invite-section" hidden={!inviting}><Invitation code={room.code} pending={status.pending} onLeave={onLeave}/></div>
      <h2 className="room-section-title">People online <span>{members.length}</span></h2>
      <ul className="room-roster">{members.map(member => <li key={member.id}>
        <span className="member-dot" style={{ background: palette[member.color] }} />
        <span className="member-name">{member.name}{member.id === room.self && <small> (you)</small>}</span>
        {member.id !== room.self && <CursorButton room={room} member={member} jump={jump}/>}
      </li>)}</ul>
    </div>
    <h2 className="room-section-title message-heading">Messages</h2>
    <div className="chat-history" ref={log} role="log" aria-label="Chat messages" aria-live={open ? 'polite' : 'off'} tabIndex={0}
      onScroll={e => { const el = e.currentTarget; atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24; }}>
      {!messages.length && <p className="chat-empty">No messages yet.</p>}
      {messages.map(message => <article className={'chat-message' + (message.author === room.client ? ' own-message' : '')} key={message.id}>
        <div className="message-meta"><strong style={{ color: palette[message.color] }}>{message.name}</strong>
          <time dateTime={new Date(message.sentAt).toISOString()} title={new Date(message.sentAt).toLocaleString()}>{timeFormat.format(message.sentAt)}</time></div>
        <p>{message.text}</p>
      </article>)}
    </div>
    <form className="chat-compose" onSubmit={e => { e.preventDefault(); void submit(); }}>
      <label htmlFor="board-message" className="sr-only">Message the board</label>
      <textarea id="board-message" rows={2} maxLength={chatTextLimit} value={draft} readOnly={sending}
        placeholder="Message the board…" onChange={e => { setDraft(e.target.value); setError(''); }}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void submit(); }
        }}/>
      <div className="chat-compose-actions">
        <span role="status">{error || (!status.connected ? 'Waiting for connection…' : sending ? 'Sending…' : '')}</span>
        <button className="primary" disabled={sending || !status.connected || !draft.trim()}>Send</button>
      </div>
    </form>
  </aside>;
}
