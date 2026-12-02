import type { CodeBlock } from './codeBlock';

/** Opaque editor document. Only CanvasAdapter interprets its contents. */
export type CanvasDocument = string;

export interface CanvasSelection {
  id: string;
  type: string;
}

export interface CanvasElementInfo {
  id: string;
  type: string;
  label: string;
  canEditText: boolean;
}

export interface CanvasElementBounds extends CanvasElementInfo {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CanvasScene {
  viewport: { x: number; y: number; zoom: number };
  elements: readonly CanvasElementBounds[];
  width: number;
  height: number;
  isEditing: boolean;
}

export type CanvasTool = 'selection' | 'hand' | 'pen' | 'highlighter' | 'eraser' |
  'rectangle' | 'ellipse' | 'diamond' | 'line' | 'arrow' | 'text' | 'image' | 'frame' | 'laser' | 'fill';

export type LayerMove = 'forward' | 'backward' | 'front' | 'back';

export interface CanvasStyle {
  strokeColor: string;
  backgroundColor: string;
  strokeWidth: number;
  opacity: number;
  roughness: number;
  strokeStyle: 'solid' | 'dashed' | 'dotted';
  fillStyle: 'solid' | 'hachure' | 'cross-hatch';
}

export interface CanvasView {
  tool: CanvasTool;
  style: CanvasStyle;
  zoom: number;
  selectedCount: number;
  hasElements: boolean;
  grid: boolean;
  snap: boolean;
  background: string;
  strokeTarget: 'freehand' | 'outline' | 'none';
}

export const defaultCanvasView: CanvasView = {
  tool: 'selection',
  style: { strokeColor: '#304d43', backgroundColor: 'transparent', strokeWidth: 2, opacity: 100, roughness: 0, strokeStyle: 'solid', fillStyle: 'solid' },
  zoom: 1, selectedCount: 0, hasElements: false, grid: false, snap: false, background: '#f7f6f2', strokeTarget: 'outline',
};

export interface CanvasHandle {
  readCodeBlock(id: string): CodeBlock | null;
  saveCodeBlock(block: CodeBlock, id?: string): boolean;
  moveLayer(direction: LayerMove): void;
  editElementText(id: string): void;
  selectElement(id: string, options?: { scrollTo?: boolean }): void;
  addTextCard(): void;
  fitToContent(): void;
  centerOnPoint(x: number, y: number): void;
  setTool(tool: CanvasTool): void;
  setStyle(style: Partial<CanvasStyle>): void;
  setZoom(zoom: number): void;
  setCanvasOptions(options: Partial<Pick<CanvasView, 'grid' | 'snap' | 'background'>>): void;
  exportImage(): void;
  downloadDrawing(): void;
  search(): void;
  clear(): void;
}
