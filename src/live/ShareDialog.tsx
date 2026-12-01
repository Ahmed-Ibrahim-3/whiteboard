import { useEffect, useRef, useState } from 'react';
import { codePattern, formatCode, palette } from './protocol';
import type { Member } from './protocol';

export function inviteCode(value: string) {
  const text = value.trim();
  const hash = text.includes('#board=') ? text.split('#board=').pop() ?? '' : text;
  return hash.replace(/[\s-]/g, '').toUpperCase();
}
export function inviteLink(code: string) {
  const url = new URL(location.href);
  url.hash = 'board=' + formatCode(code);
  return url.toString();
}
interface Props {
  mode: 'share' | 'join';
  code?: string;
  initialCode: string;
  initialName: string;
  busy: boolean;
  pending: boolean;
  onLeave(): void;
  error: string;
  members: Member[];
  self?: string;
  onMode(mode: 'share' | 'join'): void;
  onClose(): void;
  onSubmit(name: string, code?: string): void;
}
export function ShareDialog(props: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(props.initialName);
  const [entry, setEntry] = useState(props.initialCode);
  const [feedback, setFeedback] = useState('');
  const shared = !!props.code;
  const join = props.mode === 'join' && !shared;
  useEffect(() => { modal.current?.showModal(); }, []);
  async function copy(id: string) {
    const input = document.getElementById(id) as HTMLInputElement;
    input.select();
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(input.value);
      else if (!document.execCommand('copy')) throw new Error();
      setFeedback(id === 'invite-link' ? 'Link copied' : 'Code copied');
    } catch { setFeedback('Press Ctrl+C or ⌘C to copy the selected text.'); }
  }
  return <dialog className="share-dialog" ref={modal} onCancel={props.onClose} aria-labelledby="share-title">
    <div className="panel-heading"><h2 id="share-title">{join ? 'Join a board' : 'Share board'}</h2>
      <button type="button" className="close-button" aria-label="Close sharing" onClick={props.onClose}>×</button></div>
    {shared ? <>
      <p>Anyone with the link or code can edit this board.</p>
      {(['link','code'] as const).map(kind => <div className="invite-field" key={kind}>
        <label htmlFor={'invite-' + kind}>{kind === 'link' ? 'Invite link' : 'Share code'}</label>
        <div><input id={'invite-' + kind} readOnly value={kind === 'link' ? inviteLink(props.code!) : formatCode(props.code!)} />
          <button className="secondary" onClick={() => void copy('invite-' + kind)}>Copy {kind}</button></div>
      </div>)}
      {feedback && <p role="status">{feedback}</p>}
      <h3>On this board · {props.members.length}</h3>
      <ul>{props.members.map(p => <li key={p.id}><span className="member-dot" style={{ background: palette[p.color] }}/>{p.name}{p.id === props.self && ' (you)'}</li>)}</ul>
      <button className="quiet leave-room" disabled={props.pending} onClick={props.onLeave}>Return to private board</button>
    </> : <form onSubmit={e => { e.preventDefault(); props.onSubmit(name.trim(), join ? inviteCode(entry) : undefined); }}>
      {!join && <p>Create an invitation that lets others edit this board with you.</p>}
      <label htmlFor="display-name">Your display name</label>
      <input id="display-name" autoFocus autoComplete="nickname" required maxLength={32} value={name} onChange={e => setName(e.target.value)} disabled={props.busy}/>
      {join && <><label htmlFor="join-code">Board code or invite link</label>
        <input id="join-code" required value={entry} placeholder="XXXX-XXXX-XXXX" onChange={e => setEntry(e.target.value)} disabled={props.busy}/></>}
      {props.error && <p role="alert">{props.error}</p>}
      <div className="share-actions"><button type="button" className="quiet" disabled={props.busy} onClick={() => props.onMode(join ? 'share' : 'join')}>{join ? 'Share this board' : 'Join with a code'}</button>
        <button className="primary" disabled={props.busy || !name.trim() || (join && !codePattern.test(inviteCode(entry)))}>{props.busy ? 'Connecting…' : join ? 'Join board' : 'Create invitation'}</button></div>
    </form>}
  </dialog>;
}
