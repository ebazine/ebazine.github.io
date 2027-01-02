// The choice of AI service and the person's own key. Both stay out of the assessment, the saved file, the log and the reports.
import type { AiTask } from './models';
import { SERVICES, type ServiceId } from './services';

export interface AiSettings { service: ServiceId; key: string; keep: boolean; /** The models the account offers. */ list: string[]; /** Chosen by the person, for each task. Otherwise Lod's suggestion is used. */ picked: Partial<Record<AiTask, string>> }
const KEY = 'lod-ai';
const parse = (s: string | null): AiSettings | null => { try {
  const v = JSON.parse(s ?? 'null'); if (!v || typeof v.key !== 'string' || !v.key || !SERVICES.some(x => x.id === v.service)) return null;
  const str = (x: unknown) => typeof x === 'string' && x ? x : undefined;
  // Before version 2.14 there was one model for everything, and it was saved with the key.
  return { service: v.service, key: v.key, keep: !!v.keep, list: Array.isArray(v.list) ? v.list.filter((x: unknown) => typeof x === 'string') : [], picked: { project: str(v.picked?.project), manuals: str(v.picked?.manuals ?? v.model), interviews: str(v.picked?.interviews ?? v.model), ledger: str(v.picked?.ledger ?? v.model) } };
} catch { return null; } };
export function loadAi(): AiSettings | null { try { return parse(sessionStorage.getItem(KEY)) ?? parse(localStorage.getItem(KEY)); } catch { return null; } }
/** Without "keep", the key is gone when the tab closes. */
export function saveAi(s: AiSettings | null) {
  try { sessionStorage.removeItem(KEY); localStorage.removeItem(KEY); if (s) (s.keep ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(s)); } catch { /* the key then lasts until the page is left */ }
}
