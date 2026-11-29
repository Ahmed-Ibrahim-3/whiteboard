import type { ReactNode } from 'react';
import type { ResearchMetadata } from '../boards/storage';

type Name = ResearchMetadata['kind'] | 'link' | 'notes' | 'check' | 'edit';
const paths: Record<Name, ReactNode> = {
  '': <path d="M5 4h14v17l-7-4-7 4V4Z" />,
  source: <><path d="M4 4h7l1 2 1-2h7v16h-7l-1 1-1-1H4V4Z M12 6v15" /></>,
  observation: <><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></>,
  claim: <><path d="M4 4h16v12H9l-5 4V4Z M8 10l3 3 5-5" /></>,
  question: <><circle cx="12" cy="12" r="9" /><path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 5 M12 17h.01" /></>,
  link: <><path d="m10 8 3-3a4 4 0 0 1 6 6l-3 3 M14 16l-3 3a4 4 0 0 1-6-6l3-3 M8 16l8-8" /></>,
  notes: <><path d="M5 3h14v18H5V3Z M9 8h6 M9 12h6 M9 16h4" /></>,
  check: <path d="m5 12 4 4L19 6" />,
  edit: <path d="m4 16-1 5 5-1L21 7l-4-4L4 16Z M14 6l4 4 M4 16l4 4" />,
};
export function ResearchIcon({ name }: { name: Name }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}
