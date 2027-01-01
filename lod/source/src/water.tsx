// The watermark on reports and slides while the assessment is not finished. The choice is kept in this browser, not in the assessment.
import { useSyncExternalStore } from 'react';
import type { Case } from './engine/types';
import { Seg } from './ui/kit';

export type Water = 'none' | 'draft' | 'confidential' | 'both';
const KEY = 'lod-watermark', WORDS: Record<Water, string> = { none: '', draft: 'DRAFT', confidential: 'CONFIDENTIAL', both: 'DRAFT – CONFIDENTIAL' }, subs = new Set<() => void>();
const sound = (x: unknown): Water => typeof x === 'string' && Object.hasOwn(WORDS, x) ? x as Water : 'none';
const read = () => { try { return sound(localStorage.getItem(KEY)); } catch { return 'none'; } };
let now: Water = read();
globalThis.addEventListener?.('storage', e => { if (e.key === KEY || e.key === null) { now = read(); subs.forEach(f => f()); } });
const useWater = () => useSyncExternalStore(cb => { subs.add(cb); return () => subs.delete(cb); }, () => now);
function setWater(w: Water) { now = w; try { localStorage.setItem(KEY, w); } catch { /* lasts until the tab closes */ } subs.forEach(f => f()); }
/** The words across the page. None on a blank template, and none once the assessment is final. */
export const waterWords = (c: Pick<Case, 'status'> | undefined, w: Water) => c && c.status !== 'final' ? WORDS[w] : '';
export const useWaterWords = (c: Case | undefined) => waterWords(c, useWater());
export function WaterChoice({ c }: { c: Case }) {
  const w = useWater();
  if (c.status === 'final') return <p className="small soft noprint">The assessment is final, so its files have no watermark.</p>;
  return <div className="field noprint" style={{ marginBottom: 12 }}><span>Watermark until the assessment is final</span><Seg aria="Watermark" allowClear={false} value={w} onChange={v => setWater(v as Water)} options={[{ value: 'none', label: 'None' }, { value: 'draft', label: 'Draft' }, { value: 'confidential', label: 'Confidential' }, { value: 'both', label: 'Draft and confidential' }]} /></div>;
}
