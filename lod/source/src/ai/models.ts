// Which model to suggest for which task. The suggestion is a kind of model, not a version: Lod takes the newest one that the person's own account offers.
import type { ServiceId } from './services';
import type { AiSettings } from './settings';

export type AiTask = 'project' | 'manuals' | 'interviews' | 'ledger';
/** From the strongest and most expensive to the smallest. A service without such a model has null. */
type Kind = { name: string; re: RegExp } | null;
const claude = (k: string) => new RegExp(`^claude-${k}-(\\d+)(?:-(\\d{1,2}))?(?:-\\d{8})?$`), gpt = (k: string) => new RegExp(`^gpt-(\\d+)(?:\\.(\\d+))?-${k}$`), gemini = (k: string) => new RegExp(`^gemini-(\\d+)(?:\\.(\\d+))?-${k}$`);
const LADDER: Record<ServiceId, [Kind, Kind, Kind, Kind]> = {
  claude: [{ name: 'Claude Fable', re: claude('fable') }, { name: 'Claude Opus', re: claude('opus') }, { name: 'Claude Sonnet', re: claude('sonnet') }, { name: 'Claude Haiku', re: claude('haiku') }],
  openai: [{ name: 'GPT Astra', re: gpt('astra') }, { name: 'GPT Sol', re: gpt('sol') }, { name: 'GPT Terra', re: gpt('terra') }, { name: 'GPT Luna', re: gpt('luna') }],
  gemini: [{ name: 'Gemini Carbon', re: gemini('carbon') }, { name: 'Gemini Neon', re: gemini('neon') }, { name: 'Gemini Flash', re: gemini('flash') }, { name: 'Gemini Flash-Lite', re: gemini('flash-lite') }],
  mistral: [null, { name: 'Mistral Large', re: /^mistral-large-latest$/ }, null, { name: 'Mistral Small', re: /^mistral-small-latest$/ }],
};
/** Reading manuals means finding and quoting, in many requests, and Lod checks every quote. The ledger is one request, but it takes reasoning that Lod cannot check. */
export const TASKS: Record<AiTask, { name: string; rung: number; why: string; up: string; down: string }> = {
  project: { name: 'reading project documents', rung: 1, why: 'An agreement must be read exactly: who is bound, by what and with which exceptions. There are few requests, so a strong model costs little more.', up: 'For long agreements, or when several documents differ.', down: 'For a short project document or a first look. Read the drafts against the agreement.' },
  manuals: { name: 'reading manuals', rung: 2, why: 'Finding and quoting rules does not need the largest model, and Lod checks each quote. There are many requests, so the price matters.', up: 'For long or unclear manuals, or when the drafts miss things.', down: 'For a first look, or short and clear documents. Read the drafts more closely.' },
  interviews: { name: 'reading interview notes', rung: 1, why: 'People contradict each other and mix what they do with what they think should happen. Notes are short, so a strong model costs little more.', up: 'For long or contradictory notes, or when much is at stake.', down: 'For short and clear notes. Read the drafts more closely.' },
  ledger: { name: 'finding patterns in the ledger', rung: 1, why: 'Weighing payments against each other takes careful reasoning, and Lod cannot check that reasoning. It is one request, so a strong model costs little more in all.', up: 'For a large or difficult ledger, or when much is at stake.', down: 'For a short ledger or a first look. Expect it to miss more.' },
};

export interface Option { id: string; role: 'up' | 'best' | 'down'; title: string; text: string }
const newest = (k: Kind, list: string[]) => { if (!k) return undefined; const v = (id: string) => { const m = k.re.exec(id)!; return Number(m[1] ?? 0) * 1000 + Number(m[2] ?? 0); }; return list.filter(id => k.re.test(id)).sort((a, b) => v(b) - v(a) || a.length - b.length)[0]; };
const rungs = (service: ServiceId, task: AiTask, has: (k: Kind) => string | undefined) => { const l = LADDER[service].map((k, i) => ({ i, id: has(k) })).filter((x): x is { i: number; id: string } => !!x.id), t = TASKS[task].rung;
  // The right kind, or else the nearest stronger one, or else the strongest there is.
  const at = l.some(x => x.i <= t) ? l.reduce((b, x, k) => x.i <= t ? k : b, 0) : 0; return { best: l[at]?.id, up: l[at - 1]?.id, down: l[at + 1]?.id }; };
/** The suggested model first, then a stronger and a cheaper one if the account has them. */
export function suggest(service: ServiceId, task: AiTask, list: string[]): Option[] {
  const r = rungs(service, task, k => newest(k, list)), t = TASKS[task];
  return ([['best', r.best, 'Suggested', t.why], ['up', r.up, 'Stronger, costs more', t.up], ['down', r.down, 'Cheaper', t.down]] as const).flatMap(([role, id, title, text]) => id ? [{ id, role, title, text }] : []);
}
/** The kind Lod would suggest, before it knows what the account offers. */
export const kindFor = (service: ServiceId, task: AiTask) => rungs(service, task, k => k?.name).best ?? '';
/** The person's own choice for this task, or the suggestion. */
export const modelFor = (ai: AiSettings, task: AiTask): string => ai.picked[task] || suggest(ai.service, task, ai.list)[0]?.id || ai.list[0] || '';

const DATED = /-(\d{8}|\d{4}-\d\d-\d\d)$/;
export function label(id: string): string {
  const s = id.replace(DATED, '').replace(/-latest$/, '').replace(/(\d)-(\d{1,2})(?=$|-)/g, '$1.$2'), date = DATED.exec(id)?.[1];
  return s.split('-').map(w => w === 'gpt' ? 'GPT' : w === 'lite' ? 'Lite' : w.replace(/^[a-z]/, x => x.toUpperCase())).join(' ').replace(/^GPT (\d)/, 'GPT-$1').replace('Flash Lite', 'Flash-Lite') + (date ? ` (${date})` : '');
}
/** What a person should know about where the text ends up with this model. */
export const storage = (id: string) => /^claude-(fable|mythos)-5|^claude-opus-5-6/.test(id) ? 'Anthropic keeps what you send to this model for 30 days. Check that the partner and your employer accept that.' : '';
