import type { ResearchMetadata } from '../boards/storage';
import { ResearchIcon } from './ResearchIcon';
import { researchTypeLabel } from './model';

export function ResearchTypeTag({ kind }: { kind: ResearchMetadata['kind'] }) {
  return <span className="research-type-tag" data-kind={kind || 'untyped'}><ResearchIcon name={kind} />{researchTypeLabel(kind)}</span>;
}
