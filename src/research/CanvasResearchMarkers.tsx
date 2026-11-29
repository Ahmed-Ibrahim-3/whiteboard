import type { ResearchMetadata } from '../boards/storage';
import type { CanvasScene } from '../canvas/types';
import { getResearchStatus, researchStatusLabel } from './model';
import { MARKER_HEIGHT, markerPosition, markerWidth } from './markerPosition';
import { ResearchIcon } from './ResearchIcon';
import { ResearchTypeTag } from './ResearchTypeTag';
import './research.css';

interface Props {
  scene: CanvasScene;
  research: Readonly<Record<string, ResearchMetadata>>;
  selectedId?: string;
  interactive: boolean;
  onSelect(id: string): void;
}

export function CanvasResearchMarkers({ scene, research, selectedId, interactive, onSelect }: Props) {
  return <div className="research-marker-layer" aria-label="Canvas research indicators">
    {scene.elements.map(element => {
      const metadata = research[element.id];
      const status = getResearchStatus(metadata);
      if (!status.hasResearch) return null;
      const width = markerWidth(status.hasSource, status.hasNotes);
      const position = markerPosition(element, scene, width);
      if (!position) return null;
      const enabled = interactive && !scene.isEditing;
      const description = `${researchStatusLabel(metadata)} · ${element.label}`;
      return <button key={element.id} className="research-marker" data-kind={status.kind || 'untyped'}
        style={{ left: position.x, top: position.y, width, height: MARKER_HEIGHT, pointerEvents: enabled ? 'auto' : 'none' }}
        aria-label={`Open research: ${description}`} title={description} aria-pressed={selectedId === element.id}
        aria-disabled={!enabled} tabIndex={enabled ? 0 : -1}
        onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
        onClick={() => { if (enabled) onSelect(element.id); }}>
        <ResearchTypeTag kind={status.kind} />
        {status.hasSource && <span className="marker-detail" title="Source added"><ResearchIcon name="link" /></span>}
        {status.hasNotes && <span className="marker-detail" title="Notes added"><ResearchIcon name="notes" /></span>}
      </button>;
    })}
  </div>;
}
