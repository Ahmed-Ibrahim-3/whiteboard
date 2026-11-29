import type { CanvasElementBounds } from '../canvas/types';

export const MARKER_HEIGHT = 28;
export function markerWidth(hasSource: boolean, hasNotes: boolean) {
  return 118 + (hasSource ? 25 : 0) + (hasNotes ? 25 : 0);
}

export function markerPosition(bounds: CanvasElementBounds, viewport: { width: number; height: number }, width: number) {
  if (viewport.width <= 0 || viewport.height <= 0 || bounds.x + bounds.width < 0 || bounds.y + bounds.height < 0 ||
    bounds.x > viewport.width || bounds.y > viewport.height) return null;

  const maxX = Math.max(8, viewport.width - width - 8);
  const minX = Math.min(108, maxX);
  const x = Math.max(minX, Math.min(bounds.x, maxX));
  const preferredY = bounds.y - MARKER_HEIGHT - 8;
  const y = Math.max(8, Math.min(preferredY >= 8 ? preferredY : bounds.y + bounds.height + 8, viewport.height - MARKER_HEIGHT - 8));
  return { x, y };
}
