import { describe, expect, it } from 'vitest';
import { getResearchEntries, getResearchStatus, researchStatusLabel, sourceUrl } from './model';
import type { ResearchMetadata } from '../boards/storage';
import { createBoard, parseBoard } from '../boards/storage';
import { markerPosition, markerWidth } from './markerPosition';

const empty: ResearchMetadata = { kind: '', source: '', notes: '' };

describe('research indicators', () => {
  it('only marks assigned metadata, ignoring empty and whitespace-only fields', () => {
    expect(getResearchStatus()).toEqual({ kind: '', hasSource: false, hasNotes: false, hasResearch: false });
    expect(getResearchStatus({ ...empty, source: '  ', notes: '\n ' }).hasResearch).toBe(false);
    expect(getResearchStatus({ ...empty, kind: 'question' }).hasResearch).toBe(true);
    expect(getResearchStatus({ ...empty, source: 'Interview 04' })).toMatchObject({ hasSource: true, hasNotes: false, hasResearch: true });
    expect(getResearchStatus({ ...empty, notes: 'A finding' })).toMatchObject({ hasSource: false, hasNotes: true, hasResearch: true });
  });

  it('retains source and notes indicators when only the type is removed', () => {
    const metadata: ResearchMetadata = { kind: 'observation', source: 'Interview 04', notes: 'Finding' };
    expect(researchStatusLabel(metadata)).toBe('Observation · Source added · Notes added');
    expect(researchStatusLabel({ ...metadata, kind: '' })).toBe('Source added · Notes added');
    expect(researchStatusLabel(empty)).toBe('No research added');
  });

  it('excludes deleted objects from the index and restores them when their IDs return', () => {
    const source = { id: 'a', type: 'rectangle', label: 'Interview', canEditText: true };
    const finding = { id: 'b', type: 'ellipse', label: 'Finding', canEditText: true };
    const research = { a: { ...empty, kind: 'source' as const }, b: { ...empty, notes: 'Finding' }, stale: { ...empty, source: 'Old reference' } };
    expect(getResearchEntries([source, finding], research).map(entry => entry.element.id)).toEqual(['a', 'b']);
    expect(getResearchEntries([source], research).map(entry => entry.element.id)).toEqual(['a']);
    expect(getResearchEntries([source, finding], research)).toHaveLength(2);
    expect(getResearchEntries([source], { a: empty })).toHaveLength(0);
  });

  it('reconstructs the same indicators from the existing saved board format', () => {
    const board = createBoard();
    board.research['card-1'] = { kind: 'claim', source: 'Report', notes: 'Finding' };
    const reopened = parseBoard(JSON.stringify(board));
    expect(getResearchStatus(reopened.research['card-1'])).toEqual({ kind: 'claim', hasSource: true, hasNotes: true, hasResearch: true });
  });

  it('only offers source links for HTTP and HTTPS URLs', () => {
    expect(sourceUrl(' https://example.com/report ')).toBe('https://example.com/report');
    expect(sourceUrl('http://example.com')).toBe('http://example.com/');
    for (const source of ['Interview 04', 'javascript:alert(1)', 'data:text/html,test', 'file:///private/report', '']) expect(sourceUrl(source)).toBeNull();
  });
});

describe('research badge placement', () => {
  const element = { id: 'card', type: 'rectangle', label: 'Finding', canEditText: true, x: 100, y: 100, width: 200, height: 100 };
  const viewport = { width: 800, height: 500 };

  it('tracks element positions without changing the badge size as the canvas zooms', () => {
    const width = markerWidth(true, true);
    expect(markerPosition(element, viewport, width)).toEqual({ x: 108, y: 64 });
    expect(markerPosition({ ...element, x: 200, y: 200, width: 400, height: 200 }, viewport, width)).toEqual({ x: 200, y: 164 });
    expect(width).toBe(168);
  });

  it('keeps badges visible at viewport edges and places top-edge badges below their objects', () => {
    expect(markerPosition({ ...element, x: 780 }, viewport, 168)?.x).toBe(624);
    expect(markerPosition({ ...element, y: 5 }, viewport, 168)?.y).toBe(113);
    expect(markerPosition({ ...element, x: -50 }, viewport, 168)?.x).toBe(108);
    expect(markerPosition({ ...element, x: 0 }, { width: 200, height: 500 }, 168)?.x).toBe(24);
  });

  it('hides indicators for off-screen objects or an uninitialised viewport', () => {
    expect(markerPosition({ ...element, x: -500 }, viewport, 168)).toBeNull();
    expect(markerPosition({ ...element, y: 600 }, viewport, 168)).toBeNull();
    expect(markerPosition(element, { width: 0, height: 0 }, 168)).toBeNull();
  });
});
