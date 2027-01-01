// Sorts the controls into groups for the overview of all controls. Reads only; it decides nothing.
import type { CtrlState } from './assess';

export type Group = 'weak' | 'fair' | 'good' | 'none' | 'todo' | 'na';
export const isKey = (s: CtrlState) => s.ctrl.tier !== 'standard';
/** Controls that belong to this assessment, or that have been answered in it. */
export const live = (s: CtrlState) => s.inScope || s.status === 'na' || s.issues.length > 0;
/** Every control is in exactly one group. */
export function boardGroup(s: CtrlState): Group {
  if (s.status === 'rated') { const v = s.effective as number; return s.short ? 'weak' : v <= 3 ? 'fair' : 'good'; }
  return s.status === 'notprovided' || s.status === 'scope' ? 'none' : s.status === 'unaddressed' ? 'todo' : 'na';
}
/** Begun, but something is missing. */
export const needsWork = (s: CtrlState) => s.issues.length > 0;
