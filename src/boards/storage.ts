import { parseBoard } from './document.ts';
import type { Board } from './document.ts';
export * from './document.ts';

export const STORAGE_KEY = 'research-whiteboard.board.v1';

export function loadBoard(storage: Pick<Storage, 'getItem'>): Board | null {
  const raw = storage.getItem(STORAGE_KEY);
  return raw === null ? null : parseBoard(raw);
}

export function saveBoard(board: Board, storage: Pick<Storage, 'setItem'>): Board {
  const saved = { ...board, updatedAt: new Date().toISOString() };
  storage.setItem(STORAGE_KEY, JSON.stringify(saved));
  return saved;
}
