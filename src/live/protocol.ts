import type { Board, ResearchMetadata } from '../boards/document.ts';
import { emptyMetadata } from '../boards/document.ts';

export type Fields = Record<string, unknown>;
type Shape = Fields & { id: string; type: string; version?: number; index?: string };
export interface Scene { elements: Shape[]; files: Record<string, Fields>; appState: Fields }
export interface SharedBoard { title: string; scene: Scene; research: Board['research'] }
export interface SavedRoom {
  board: SharedBoard;
  revision: number;
  receipts: Record<string, number>;
  chat?: ChatMessage[];
  chatReceipts?: Record<string, number>;
}
export interface ElementChange { id: string; create?: Shape; set?: Fields; unset?: string[]; remove?: true }
export interface Patch {
  elements?: ElementChange[];
  files?: Scene['files'];
  paper?: Fields;
  research?: { id: string; set: Partial<ResearchMetadata> }[];
  title?: string;
}
export interface Pointer { x: number; y: number; tool: 'pointer' | 'laser' }
export interface Member { id: string; name: string; color: number }
export interface Presence extends Member { lastPointer?: Pointer; pointerVisible?: boolean }
export interface ChatMessage {
  id: number;
  author: string;
  name: string;
  color: number;
  text: string;
  sentAt: number;
}
export const chatHistoryLimit = 100;
export const chatTextLimit = 2000;
export type RoomEvent =
  | { type: 'welcome'; board: SharedBoard; revision: number; acknowledged: number; self: string; chat: ChatMessage[]; chatAcknowledged: number }
  | { type: 'accepted'; patch: Patch; revision: number; client: string; seq: number }
  | { type: 'roster'; members: Presence[] }
  | { type: 'chat'; message: ChatMessage; seq: number }
  | { type: 'chat-rejected' }
  | { type: 'cursor'; id: string; pointer: Pointer | null }
  | { type: 'error'; message: string };

export const palette = ['#256858', '#87476c', '#435b97', '#9b522f', '#68529b', '#536b30', '#20677b', '#934351'];
export const codePattern = /^[A-Z2-9]{12}$/;
export function formatCode(code: string) { return code.match(/.{1,4}/g)?.join('-') ?? code; }
export const paperKeys = ['viewBackgroundColor', 'gridSize', 'gridStep', 'gridModeEnabled', 'objectsSnapModeEnabled'];

export function sceneFrom(document: string | null): Scene {
  const scene = document ? JSON.parse(document) : {};
  return { elements: scene.elements ?? [], files: scene.files ?? {},
    appState: Object.fromEntries(paperKeys.filter(k => scene.appState?.[k] !== undefined).map(k => [k, scene.appState[k]])) };
}

export function sceneDiff(before: Scene, after: Scene): Patch {
  const previous = new Map(before.elements.map(e => [e.id, e]));
  const elements: ElementChange[] = [];
  for (const e of after.elements) {
    const old = previous.get(e.id);
    previous.delete(e.id);
    if (!old) { elements.push({ id: e.id, create: e }); continue; }
    const set = Object.fromEntries(Object.entries(e).filter(([k, v]) => JSON.stringify(old[k]) !== JSON.stringify(v)));
    const unset = Object.keys(old).filter(k => !Object.hasOwn(e, k));
    if (Object.keys(set).length || unset.length) elements.push({ id: e.id, set, unset });
  }
  for (const id of previous.keys()) elements.push({ id, remove: true });
  const files = Object.fromEntries(Object.entries(after.files).filter(([id]) => !Object.hasOwn(before.files, id)));
  const paper = Object.fromEntries(Object.entries(after.appState).filter(([k, v]) => before.appState[k] !== v));
  return { ...(elements.length && { elements }), ...(Object.keys(files).length && { files }), ...(Object.keys(paper).length && { paper }) };
}

export function compareElements(a: Pick<Shape, 'index' | 'id'>, b: Pick<Shape, 'index' | 'id'>) {
  const left = a.index ?? '', right = b.index ?? '';
  return left < right ? -1 : left > right ? 1 : a.id.localeCompare(b.id, 'en');
}

export function applyPatch(board: SharedBoard, patch: Patch): SharedBoard {
  let scene = board.scene;
  if (patch.elements?.length) {
    const map = new Map(scene.elements.map(e => [e.id, e]));
    for (const change of patch.elements) {
      const old = map.get(change.id);
      if (change.remove) map.delete(change.id);
      else if (change.create) map.set(change.id, change.create);
      else if (old) {
        const next = { ...old, ...change.set, version: Math.max((old.version ?? 0) + 1, Number(change.set?.version) || 0) };
        for (const k of change.unset ?? []) delete (next as Fields)[k];
        map.set(change.id, next);
      }
    }
    const elements = [...map.values()].sort(compareElements);
    scene = { ...scene, elements };
  }
  if (patch.files) scene = { ...scene, files: { ...scene.files, ...patch.files } };
  if (patch.paper) scene = { ...scene, appState: { ...scene.appState, ...patch.paper } };
  let research = board.research;
  if (patch.research) {
    research = { ...research };
    for (const { id, set } of patch.research) research[id] = { ...emptyMetadata, ...research[id], ...set };
  }
  return { title: patch.title ?? board.title, scene, research };
}
