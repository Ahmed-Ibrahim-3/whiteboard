import { describe, expect, it } from 'vitest';
import { applyPatch, sceneDiff } from './protocol';
import type { Scene, SharedBoard } from './protocol';

const shape = { id: 'a', type: 'rectangle', x: 0, strokeColor: 'green', index: 'a0', version: 1 };
const scene: Scene = { elements: [shape], files: {}, appState: {} };
const original: SharedBoard = { title: 'Field notes', scene, research: {} };

describe('shared canvas updates', () => {
  it('merges independent fields and lets the last accepted edit win an overlap', () => {
    const move = sceneDiff(scene, { ...scene, elements: [{ ...shape, x: 8, version: 2 }] });
    const restyle = sceneDiff(scene, { ...scene, elements: [{ ...shape, strokeColor: 'blue', version: 2 }] });
    const laterMove = sceneDiff(scene, { ...scene, elements: [{ ...shape, x: 20, version: 2 }] });
    const merged = [move, restyle, laterMove].reduce(applyPatch, original);
    expect(merged.scene.elements[0]).toMatchObject({ id: 'a', x: 20, strokeColor: 'blue', version: 4 });
    expect(original.scene.elements[0]).toEqual(shape);
  });
  it('keeps deleted elements removed on stale edits and supports explicit restoration', () => {
    const empty = { ...scene, elements: [] };
    const deleted = applyPatch(original, sceneDiff(scene, empty));
    const stale = applyPatch(deleted, { elements: [{ id: 'a', set: { x: 20 } }] });
    expect(stale.scene.elements).toEqual([]);
    expect(applyPatch(stale, sceneDiff(empty, scene)).scene.elements).toEqual([shape]);
  });
  it('preserves independent metadata fields and sends each image file only once', () => {
    const board = applyPatch(applyPatch(original, { research: [{ id: 'a', set: { kind: 'claim' } }] }),
      { research: [{ id: 'a', set: { source: 'Interview A' } }] });
    expect(board.research.a).toEqual({ kind: 'claim', source: 'Interview A', notes: '' });
    const image = { ...scene, files: { image1: { dataURL: 'data:image/png;base64,a' } } };
    expect(sceneDiff(scene, image)).toEqual({ files: image.files });
    expect(sceneDiff(image, image)).toEqual({});
  });
});
