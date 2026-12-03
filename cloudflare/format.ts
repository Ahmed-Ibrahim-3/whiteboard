import { chatHistoryLimit, chatTextLimit, palette } from '../src/live/protocol.ts';
import type { SavedRoom, SharedBoard } from '../src/live/protocol.ts';
import { record, validPatch } from '../server/validate.ts';

export const boardLimit = 24 * 1024 * 1024;
export const clientId = /^[a-f0-9]{32}$/;
export const byteLength = (value: string) => new TextEncoder().encode(value).byteLength;
export const sequence = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export async function roomKey(code: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join('');
}

export class TooLarge extends Error {}

export async function readText(req: Request, limit: number) {
  if (Number(req.headers.get('Content-Length')) > limit) throw new TooLarge();
  const reader = req.body?.getReader();
  if (!reader) throw new Error('Missing body');
  let size = 0;
  const parts: string[] = [];
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new TooLarge();
    }
    parts.push(decoder.decode(value, { stream: true }));
  }
  parts.push(decoder.decode());
  return parts.join('');
}

export function validBoard(board: unknown): board is SharedBoard {
  if (!record(board) || !record(board.scene) || !record(board.research)) return false;
  const { elements, files, appState } = board.scene;
  return Array.isArray(elements) && elements.every(record) &&
    new Set(elements.map(e => e.id)).size === elements.length &&
    validPatch({ title: board.title, elements: elements.map(e => ({ id: e.id, create: e })), files,
      paper: appState, research: Object.entries(board.research).map(([id, set]) => ({ id, set })) });
}

function receipts(value: unknown) {
  return record(value) && Object.entries(value).every(([id, seq]) => clientId.test(id) && sequence(seq));
}

export function validImport(room: unknown): room is SavedRoom {
  if (!record(room) || !validBoard(room.board) || !sequence(room.revision) || !receipts(room.receipts) ||
    (room.chatReceipts !== undefined && !receipts(room.chatReceipts))) return false;
  if (room.chat === undefined) return true;
  let previous = 0;
  return Array.isArray(room.chat) && room.chat.length <= chatHistoryLimit && room.chat.every(m => {
    if (!record(m) || !sequence(m.id) || m.id <= previous || typeof m.author !== 'string' || !clientId.test(m.author) ||
      typeof m.name !== 'string' || !m.name.trim() || m.name.length > 32 || !sequence(m.color) || m.color >= palette.length ||
      typeof m.text !== 'string' || !m.text.trim() || m.text.length > chatTextLimit || !sequence(m.sentAt)) return false;
    previous = m.id;
    return true;
  });
}
