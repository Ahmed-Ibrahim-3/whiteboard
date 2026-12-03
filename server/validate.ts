import { paperKeys } from '../src/live/protocol.ts';
import type { Patch } from '../src/live/protocol.ts';
import { researchKinds } from '../src/boards/document.ts';

const unsafe = new Set(['__proto__', 'constructor', 'prototype']);
const allowedShapeTypes = new Set(['rectangle','diamond','ellipse','text','arrow','line','freedraw','image','frame','magicframe','embeddable','iframe']);
export function record(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && Object.keys(v).every(k => !unsafe.has(k));
}
function id(v: unknown): v is string { return typeof v === 'string' && v.length > 0 && v.length <= 256 && !unsafe.has(v); }
function limited(v: unknown, n: number) { return typeof v === 'string' && v.length <= n; }
export function validPatch(v: unknown): v is Patch {
  if (!record(v) || !Object.keys(v).length || Object.keys(v).some(k => !['elements','files','paper','title','research'].includes(k))) return false;
  if ('title' in v && !limited(v.title, 120)) return false;
  if ('paper' in v && (!record(v.paper) || !Object.entries(v.paper).every(([k,val]) =>
    paperKeys.includes(k) && (k === 'viewBackgroundColor' ? limited(val, 64) :
      k.endsWith('Enabled') ? typeof val === 'boolean' : val === null || Number.isFinite(val))))) return false;
  if ('research' in v && (!Array.isArray(v.research) || !v.research.every(r => record(r) && id(r.id) && record(r.set) &&
    Object.entries(r.set).every(([k,val]) => k === 'kind' ? val === '' || researchKinds.some(kind => kind === val) :
      (k === 'source' || k === 'notes') && limited(val, 500000))))) return false;
  if ('files' in v && (!record(v.files) || !Object.entries(v.files).every(([key,f]) =>
    id(key) && record(f) && f.id === key && typeof f.dataURL === 'string' && /^data:image\/[\w.+-]+[;,]/.test(f.dataURL)))) return false;
  if ('elements' in v && (!Array.isArray(v.elements) || v.elements.length > 50000 || !v.elements.every(e => {
    if (!record(e) || !id(e.id)) return false;
    if (e.remove === true) return true;
    if (e.create) return record(e.create) && e.create.id === e.id && allowedShapeTypes.has(String(e.create.type)) &&
      ['x','y','width','height','version'].every(k => Number.isFinite((e.create as Record<string,unknown>)[k]));
    return record(e.set) && !('id' in e.set || 'type' in e.set) &&
      (e.unset === undefined || Array.isArray(e.unset) && e.unset.every(k => id(k) && !['id','type','version'].includes(k)));
  }))) return false;
  return true;
}
