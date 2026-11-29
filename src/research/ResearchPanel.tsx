import { useState } from 'react';
import { emptyMetadata, researchKinds } from '../boards/storage';
import type { ResearchMetadata } from '../boards/storage';
import type { CanvasElementInfo, CanvasSelection } from '../canvas/types';
import { getResearchEntries, getResearchStatus, researchStatusLabel, researchTypeLabel, sourceUrl } from './model';
import { ResearchIcon } from './ResearchIcon';
import { ResearchTypeTag } from './ResearchTypeTag';
import './research.css';

interface Props {
  selection: CanvasSelection | null;
  elements: readonly CanvasElementInfo[];
  research: Readonly<Record<string, ResearchMetadata>>;
  onChange(patch: Partial<ResearchMetadata>): void;
  onSelect(id: string): void;
  onEditText(id: string): void;
  onClose(): void;
}

export function ResearchPanel({ selection, elements, research, onChange, onSelect, onEditText, onClose }: Props) {
  const [filter, setFilter] = useState<ResearchMetadata['kind'] | 'all'>('all');
  const metadata = selection ? research[selection.id] ?? emptyMetadata : emptyMetadata;
  const status = getResearchStatus(metadata);
  const entries = getResearchEntries(elements, research);
  const visibleEntries = filter === 'all' ? entries : entries.filter(entry => entry.metadata.kind === filter);
  const selectedElement = elements.find(element => element.id === selection?.id);
  const url = sourceUrl(metadata.source);

  return <aside className="research-panel" aria-label="Element research">
    <div className="panel-heading"><h1>Research</h1><button className="close-button" aria-label="Close research panel" onClick={onClose}>×</button></div>
    <div className="research-panel-content">
    {selection ? <div className="metadata-form">
      <div className="research-selection"><h2>{selectedElement?.canEditText ?
        <button className="research-name-button" aria-label={`Edit text: ${selectedElement.label}`} title="Edit text on canvas"
          onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}
          onClick={() => onEditText(selection.id)}><span>{selectedElement.label}</span><ResearchIcon name="edit" /></button>
        : selectedElement?.label || 'Selected element'}</h2></div>
      <span className="sr-only" role="status" aria-label="Research status">{researchStatusLabel(metadata)}</span>
      <label htmlFor="research-kind">Research type</label>
      <div className="research-kind-control" data-kind={metadata.kind || 'untyped'}>
      <ResearchIcon name={metadata.kind} />
      <select id="research-kind" className="research-kind-select" data-kind={metadata.kind || 'untyped'} value={metadata.kind} onChange={event => onChange({ kind: event.target.value as ResearchMetadata['kind'] })}>
        <option value="">No type</option>{researchKinds.map(kind => <option key={kind} value={kind}>{researchTypeLabel(kind)}</option>)}
      </select>
      </div>
      <div className="research-field-label"><label htmlFor="research-source">Source</label><FieldStatus added={status.hasSource} /></div>
      <input id="research-source" placeholder="URL, interview, or reference" value={metadata.source} onChange={event => onChange({ source: event.target.value })} />
      {url && <a className="research-source-link" href={url} target="_blank" rel="noopener noreferrer"><ResearchIcon name="link" />Open source</a>}
      <div className="research-field-label"><label htmlFor="research-notes">Notes</label><FieldStatus added={status.hasNotes} /></div>
      <textarea id="research-notes" rows={5} placeholder="Add notes about this element" value={metadata.notes} onChange={event => onChange({ notes: event.target.value })} />
      <details className="element-details"><summary>Element details</summary><code>{selection.id}</code></details>
    </div> : <div className="research-panel-instruction"><p>Select an object or its research badge to edit its metadata.</p></div>}
    <section className="research-index" aria-label="Annotated objects">
      <div className="research-index-heading"><h2>Annotated objects</h2><span className="research-count">{entries.length}</span></div>
      {entries.length > 0 && <><label className="sr-only" htmlFor="research-filter">Filter annotated objects</label><select id="research-filter" value={filter} onChange={event => setFilter(event.target.value as typeof filter)}><option value="all">All types</option>{researchKinds.map(kind => <option key={kind} value={kind}>{researchTypeLabel(kind)}</option>)}<option value="">No type</option></select></>}
      {visibleEntries.length > 0 ? <ul className="research-entry-list">{visibleEntries.map(({ element, metadata: entryMetadata }) => {
        const entryStatus = getResearchStatus(entryMetadata);
        return <li key={element.id}><button className="research-entry" aria-label={`Select ${element.label}: ${researchStatusLabel(entryMetadata)}`}
          aria-pressed={selection?.id === element.id} onClick={() => onSelect(element.id)}
          onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') event.stopPropagation(); }}>
          <span className="research-entry-heading"><ResearchTypeTag kind={entryMetadata.kind} /><span className="research-entry-flags">
            {entryStatus.hasSource && <ResearchIcon name="link" />}{entryStatus.hasNotes && <ResearchIcon name="notes" />}
          </span></span>
          <span className="research-entry-title">{element.label}</span>
          <span className="research-entry-excerpt">{entryMetadata.notes.trim() || entryMetadata.source.trim()}</span>
        </button></li>;
      })}</ul> : <p className="research-index-empty">{entries.length ? 'No objects match this type.' : 'No objects have research metadata.'}</p>}
    </section>
    </div>
  </aside>;
}

function FieldStatus({ added }: { added: boolean }) {
  return <span className={`research-field-status ${added ? 'is-added' : ''}`}>{added && <ResearchIcon name="check" />}{added ? 'Added' : 'Not added'}</span>;
}
