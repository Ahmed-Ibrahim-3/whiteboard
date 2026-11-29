import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';

export function fillTarget(elements: readonly ExcalidrawElement[], point: { x: number; y: number }) {
  return [...elements].reverse().find(element => {
    if (element.locked || element.isDeleted || !element.width || !element.height) return false;
    const halfWidth = element.width / 2;
    const halfHeight = element.height / 2;
    const dx = point.x - element.x - halfWidth;
    const dy = point.y - element.y - halfHeight;
    const cos = Math.cos(element.angle);
    const sin = Math.sin(element.angle);
    const x = Math.abs((dx * cos + dy * sin) / halfWidth);
    const y = Math.abs((-dx * sin + dy * cos) / halfHeight);
    if (element.type === 'rectangle') return x <= 1 && y <= 1;
    if (element.type === 'ellipse') return x * x + y * y <= 1;
    return element.type === 'diamond' && x + y <= 1;
  });
}
