// The choice of AI service and the person's own key. Both stay out of the assessment, the saved file, the log and the reports.
import type { ServiceId } from './services';

export interface AiSettings { service: ServiceId; key: string; model: string; keep: boolean }
const KEY = 'lod-ai';
const parse = (s: string | null): AiSettings | null => { try { const v = JSON.parse(s ?? 'null'); return v && typeof v.key === 'string' && v.key && typeof v.service === 'string' ? { service: v.service, key: v.key, model: String(v.model ?? ''), keep: !!v.keep } : null; } catch { return null; } };
export function loadAi(): AiSettings | null { try { return parse(sessionStorage.getItem(KEY)) ?? parse(localStorage.getItem(KEY)); } catch { return null; } }
/** Without "keep", the key is gone when the tab closes. */
export function saveAi(s: AiSettings | null) {
  try { sessionStorage.removeItem(KEY); localStorage.removeItem(KEY); if (s) (s.keep ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(s)); } catch { /* the key then lasts until the page is left */ }
}
