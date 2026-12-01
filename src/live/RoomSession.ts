import { applyPatch } from './protocol';
import type { Member, Patch, Pointer, RoomEvent, SharedBoard } from './protocol';
import { newId } from './id';

export interface RoomStatus { label: string; pending: boolean; connected: boolean }
type Actions = {
  onBoard(board: SharedBoard): void;
  onStatus(status: RoomStatus): void;
  onMembers(members: Member[]): void;
  onInvalid(): void;
};

export class RoomSession {
  readonly client = newId();
  self = '';
  members: Member[] = [];
  pointers = new Map<string, Pointer>();
  private listeners = new Set<() => void>();
  private canvasListeners = new Set<() => void>();
  subscribeCanvas = (fn: () => void) => { this.canvasListeners.add(fn); return () => { this.canvasListeners.delete(fn); }; };
  private confirmed?: SharedBoard;
  view?: SharedBoard;
  private revision = -1;
  private sequence = 0;
  private queue: { seq: number; patch: Patch }[] = [];
  private socket?: WebSocket;
  private sent = false;
  private online = false;
  private stopped = false;
  private failure = '';
  private retry?: number;
  private delay = 400;
  private cursorTimer?: number;
  private latestPointer: Pointer | null = null;
  private actions: Actions;
  readonly code: string;
  readonly name: string;

  constructor(code: string, name: string, actions: Actions) {
    this.code = code; this.name = name; this.actions = actions;
  }
  subscribePointers = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private notifyPointers() { for (const fn of this.listeners) fn(); }
  private status() {
    const pending = !!this.queue.length;
    const label = this.failure || (!this.online ? (pending ? 'Offline · changes waiting to sync' : this.confirmed ? 'Reconnecting…' : 'Connecting…') :
      pending ? 'Syncing changes…' : 'All changes synced');
    this.actions.onStatus({ label, pending, connected: this.online });
  }
  connect() {
    this.status();
    const url = new URL('/api/live', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(url);
    this.socket = ws;
    ws.onopen = () => ws.send(JSON.stringify({ type: 'join', code: this.code, client: this.client, name: this.name }));
    ws.onmessage = event => {
      if (this.stopped) return;
      const m: RoomEvent = JSON.parse(event.data);
      if (m.type === 'welcome') {
        this.self = m.self;
        this.confirmed = m.board;
        this.revision = m.revision;
        this.queue = this.queue.filter(change => change.seq > m.acknowledged);
        this.sent = false; this.online = true; this.delay = 400;
        this.refresh(true); this.flush(); this.status();
      } else if (m.type === 'accepted' && this.confirmed) {
        if (m.revision !== this.revision + 1) { ws.close(); return; }
        this.revision = m.revision;
        this.confirmed = applyPatch(this.confirmed, m.patch);
        if (m.client === this.client) {
          this.queue = this.queue.filter(change => change.seq > m.seq);
          this.sent = false;
        }
        this.refresh(!!(m.patch.elements || m.patch.files || m.patch.paper));
        this.flush(); this.status();
      } else if (m.type === 'roster') {
        this.members = m.members;
        for (const id of this.pointers.keys()) if (!m.members.some(p => p.id === id)) this.pointers.delete(id);
        this.actions.onMembers(m.members); this.notifyPointers();
      } else if (m.type === 'cursor') {
        if (m.pointer) this.pointers.set(m.id, m.pointer); else this.pointers.delete(m.id);
        this.notifyPointers();
      } else if (m.type === 'error') { this.failure = m.message; this.status(); }
    };
    ws.onclose = event => {
      if (this.stopped) return;
      this.online = false; this.sent = false;
      this.members = []; this.pointers.clear(); this.actions.onMembers([]); this.notifyPointers();
      if (event.code === 1008) {
        this.failure = 'Board unavailable · disconnected';
        this.status(); this.actions.onInvalid(); return;
      }
      this.status();
      this.retry = window.setTimeout(() => this.connect(), this.delay);
      this.delay = Math.min(this.delay * 2, 5000);
    };
  }
  private refresh(canvas: boolean) {
    if (!this.confirmed) return;
    this.view = this.queue.reduce((board, change) => applyPatch(board, change.patch), this.confirmed);
    this.actions.onBoard(this.view);
    if (canvas) for (const fn of this.canvasListeners) fn();
  }
  edit(patch: Patch) {
    if (!this.view || !Object.keys(patch).length) return;
    this.queue.push({ seq: ++this.sequence, patch });
    this.view = applyPatch(this.view, patch);
    this.flush(); this.status();
  }
  private flush() {
    if (this.failure || !this.online || this.sent || !this.queue.length || this.socket?.readyState !== WebSocket.OPEN) return;
    const message = JSON.stringify({ type: 'edit', ...this.queue[0] });
    if (new Blob([message]).size > 24 * 1024 * 1024) {
      this.failure = 'Change exceeds the 24 MB limit · unsynced';
      this.status(); return;
    }
    this.sent = true;
    this.socket.send(message);
  }
  pointer = (point: Pointer | null) => {
    this.latestPointer = point;
    if (!this.online || this.cursorTimer !== undefined) return;
    this.cursorTimer = window.setTimeout(() => {
      this.cursorTimer = undefined;
      if (this.online && this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ type: 'cursor', pointer: this.latestPointer }));
    }, 40);
  };
  close() {
    this.stopped = true;
    window.clearTimeout(this.retry); window.clearTimeout(this.cursorTimer);
    this.socket?.close();
  }
}
