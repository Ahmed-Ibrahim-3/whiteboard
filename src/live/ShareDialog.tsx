import { useEffect, useRef, useState } from 'react';
import { codePattern, formatCode } from './protocol';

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
  initialCode: string;
  initialName: string;
  busy: boolean;
  error: string;
  onMode(mode: 'share' | 'join'): void;
  onClose(): void;
  onSubmit(name: string, code?: string): void;
}
export function ShareDialog(props: Props) {
  const modal = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState(props.initialName);
  const [entry, setEntry] = useState(props.initialCode);
  const join = props.mode === 'join';
  useEffect(() => { modal.current?.showModal(); }, []);
  return <dialog className="share-dialog" ref={modal} onCancel={props.onClose} aria-labelledby="share-title">
    <div className="panel-heading"><h2 id="share-title">{join ? 'Join a board' : 'Share board'}</h2>
      <button type="button" className="close-button" aria-label="Close sharing" onClick={props.onClose}>×</button></div>
    <form onSubmit={e => { e.preventDefault(); props.onSubmit(name.trim(), join ? inviteCode(entry) : undefined); }}>
      {!join && <p>Create an invitation that lets others edit this board with you.</p>}
      <label htmlFor="display-name">Your display name</label>
      <input id="display-name" autoFocus autoComplete="nickname" required maxLength={32} value={name} onChange={e => setName(e.target.value)} disabled={props.busy}/>
      {join && <><label htmlFor="join-code">Board code or invite link</label>
        <input id="join-code" required value={entry} placeholder="XXXX-XXXX-XXXX" onChange={e => setEntry(e.target.value)} disabled={props.busy}/></>}
      {props.error && <p role="alert">{props.error}</p>}
      <div className="share-actions"><button type="button" className="quiet" disabled={props.busy} onClick={() => props.onMode(join ? 'share' : 'join')}>{join ? 'Share this board' : 'Join with a code'}</button>
        <button className="primary" disabled={props.busy || !name.trim() || (join && !codePattern.test(inviteCode(entry)))}>{props.busy ? 'Connecting…' : join ? 'Join board' : 'Create invitation'}</button></div>
    </form>
  </dialog>;
}
