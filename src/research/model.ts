import type { ResearchMetadata } from '../boards/storage';
import type { CanvasElementInfo } from '../canvas/types';

export function getResearchStatus(metadata?: ResearchMetadata) {
  const kind = metadata?.kind ?? '';
  const hasSource = !!metadata?.source.trim();
  const hasNotes = !!metadata?.notes.trim();
  return { kind, hasSource, hasNotes, hasResearch: !!kind || hasSource || hasNotes };
}

export function researchTypeLabel(kind: ResearchMetadata['kind']) {
  return kind ? kind[0].toUpperCase() + kind.slice(1) : 'Research';
}

export function researchStatusLabel(metadata?: ResearchMetadata) {
  const status = getResearchStatus(metadata);
  return [status.kind ? researchTypeLabel(status.kind) : null,
    status.hasSource ? 'Source added' : null, status.hasNotes ? 'Notes added' : null,
  ].filter(Boolean).join(' · ') || 'No research added';
}

export function getResearchEntries(elements: readonly CanvasElementInfo[], research: Readonly<Record<string, ResearchMetadata>>) {
  return elements.flatMap(element => {
    const metadata = research[element.id];
    return getResearchStatus(metadata).hasResearch ? [{ element, metadata }] : [];
  });
}

export function sourceUrl(source: string): string | null {
  try {
    const url = new URL(source.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch { return null; }
}
