// Puts what was read from a paper form into a case. Empty answers never erase anything.
import { emptyRating } from '../engine/assess';
import { answerOf, DEEP_AREA, deepOf } from '../engine/deep';
import type { Case, PartAnswer } from '../engine/types';

const nextDocId = (c: Case) => { let n = 1; const id = () => `D${String(n).padStart(2, '0')}`; while (c.evidence.some(d => d.id === id())) n++; return id(); };

export interface Answers { checks: Record<string, string[]>; texts: Record<string, string> }

export function parseNumber(s: string): number | null {
  let t = s.replace(/[\s'’]/g, '').replace(/^[A-Z]{3}|[A-Z]{3}$/gi, '');
  if (/^-?\d{1,3}([.,]\d{3})+$/.test(t)) t = t.replace(/[.,]/g, ''); else if (/^-?\d{1,3}(,\d{3})+\.\d+$/.test(t)) t = t.replace(/,/g, ''); else if (/^-?\d{1,3}(\.\d{3})+,\d+$/.test(t)) t = t.replace(/\./g, '').replace(',', '.'); else t = t.replace(',', '.');
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}
export const validDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
/** Why a typed value cannot be used, or ''. */
export const problem = (kind: string, s: string) => !s.trim() ? '' : kind === 'number' && parseNumber(s) === null ? 'Write a number.' : kind === 'date' && !validDate(s.trim()) ? 'Write the date as 2026-12-31.' : '';

/** Answers in the case today, in the same shape, so the person can see what a form would change. */
export function current(c: Case, id: string): string {
  const [k, a, f] = id.split(':'), r = c.ratings[a];
  switch (k) {
    case 'type': return c.engagement.type; case 'org': return c.partner.type; case 'support': return c.contribution.supportForm; case 'ground': return c.engagement.simplifiedGround; case 'fwd': return c.engagement.modules.forwarding;
    case 'g': return c.gate[a]?.status ?? ''; case 'x': return c.context.scores[a]?.unknown ? 'unknown' : String(c.context.scores[a]?.score ?? '');
    case 'c': return /^p\d$/.test(f) ? r?.parts?.[f] ?? '' : f === 'same' ? r?.asked?.same ?? '' : f === 'ev' ? r?.evidence ?? '' : f === 'd' ? String(r?.design ?? '') : f === 'o' ? String(r?.oe ?? '') : '';
    case 'd': return f === 'level' ? String(c.deep?.[a]?.level ?? '') : (q => q ? answerOf(c, DEEP_AREA[a], q).v : '')(DEEP_AREA[a]?.qs.find(q => q.key === f));
    case 'b': return c.budget.items[a]?.found ?? ''; case 'm': return c.budget.musts[a] ?? ''; default: return '';
  }
}

export function applyForm(c: Case, { checks, texts }: Answers): void {
  const one = (id: string) => checks[id]?.[0] ?? '', txt = (id: string) => (texts[id] ?? '').trim();
  const e = c.engagement, put = (o: object, key: string, v: unknown) => { if (v !== '' && v !== null && v !== undefined) (o as Record<string, unknown>)[key] = v; };
  put(e, 'type', one('type')); put(e, 'simplifiedGround', one('ground')); put(e, 'overlay', one('overlay')); put(e.modules, 'forwarding', one('fwd'));
  for (const m of checks.mod ?? []) (e.modules as Record<string, unknown>)[m] = true;
  put(e, 'controller', txt('controller')); if (validDate(txt('date'))) e.date = txt('date');
  put(c.partner, 'type', one('org')); put(c.contribution, 'supportForm', one('support'));
  for (const k of ['name', 'legalForm', 'country', 'ownership']) put(c.partner, k, txt(k));
  put(c.contribution, 'title', txt('title')); put(c.contribution, 'currency', txt('currency').toUpperCase());
  for (const k of ['ceiling', 'donorAnnual', 'partnerIncome']) put(c.contribution, k, parseNumber(txt(k)));

  // Documents: a number on the form becomes a line in the register. The same name is never listed twice.
  const ids: Record<string, string> = {};
  const doc = (n: string) => ids[n] ??= (() => {
    const title = txt(`doc:${n}`) || `Document ${n} on the paper form`, same = c.evidence.find(d => d.title.trim().toLowerCase() === title.toLowerCase());
    if (same) return same.id; const id = nextDocId(c);
    c.evidence.push({ id, title, type: '', date: '', source: 'Partner', received: '', classification: 'Normal', note: 'From the paper form' }); return id;
  })();
  for (const k of Object.keys(texts)) if (k.startsWith('doc:') && txt(k)) doc(k.slice(4));

  const ids2 = new Set([...Object.keys(checks), ...Object.keys(texts)].filter(k => /^[cgxbfd]:|^m:/.test(k)).map(k => k.split(':').slice(0, 2).join(':')));
  for (const key of ids2) {
    const [k, id] = key.split(':'), note = txt(`${key}:note`);
    if (k === 'g') { const g = c.gate[id] ??= { status: '', note: '' }; put(g, 'status', one(key)); put(g, 'note', note); }
    else if (k === 'x') { const x = c.context.scores[id] ??= { score: null, unknown: false, note: '' }, v = one(key); if (v) { x.unknown = v === 'unknown'; x.score = x.unknown ? null : Number(v); } put(x, 'note', note); }
    else if (k === 'b') { const b = c.budget.items[id] ??= { found: '', amount: null, ref: '', action: '' }; put(b, 'found', one(key)); put(b, 'amount', parseNumber(txt(`${key}:amount`))); put(b, 'ref', txt(`${key}:ref`)); }
    else if (k === 'm') put(c.budget.musts, id, one(key));
    else if (k === 'f') put(c.finHealth, id, parseNumber(txt(key)));
    else if (k === 'd') {
      const a = DEEP_AREA[id], lvl = one(`${key}:level`), sum = txt(`${key}:sum`), said = a?.qs.filter(q => one(`${key}:${q.key}`) || txt(`${key}:${q.key}:note`)) ?? []; if (!a || !(lvl || sum || said.length)) continue;
      const r = deepOf(c, id); if (lvl) r.level = Number(lvl); if (sum) r.note = sum;
      for (const q of said) { const x = r.a[q.key] ??= answerOf(c, a, q); put(x, 'v', one(`${key}:${q.key}`)); put(x, 'note', txt(`${key}:${q.key}:note`)); }
    }
    else if (k === 'c') {
      const ev = one(`${key}:ev`), d = one(`${key}:d`), o = one(`${key}:o`), docs = checks[`${key}:doc`] ?? [], obs = txt(`${key}:obs`), page = txt(`${key}:page`);
      const said = Object.keys(checks).filter(x => x.startsWith(`${key}:p`) && checks[x].length), num = ['of', 'n', 'bad'].map(x => parseNumber(txt(`${key}:${x}`))), what = txt(`${key}:what`), who = [txt(`${key}:a`), txt(`${key}:b`)], same = one(`${key}:same`);
      const more = said.length > 0 || num.some(x => x !== null) || !!what || who.some(Boolean) || !!same;
      if (!ev && !d && !o && !docs.length && !obs && !page && !more) continue;
      const r = c.ratings[id] ??= emptyRating(), now = ev || r.evidence;
      put(r, 'evidence', ev); if (d) r.design = Number(d); if (o) r.oe = o === 'nt' ? 'nt' : Number(o);
      if (obs) { if (now === 'na') r.naReason = obs; else if (now === 'scope') r.scopeReason = obs; else r.observation = obs; }
      for (const x of said) (r.parts ??= {})[x.split(':')[2]] = one(x) as PartAnswer;
      if (num.some(x => x !== null) || what) { const t = r.tested ??= { of: null, n: null, bad: null, what: '' }; put(t, 'of', num[0]); put(t, 'n', num[1]); put(t, 'bad', num[2]); put(t, 'what', what); }
      if (who.some(Boolean) || same) { const t = r.asked ??= { a: '', b: '', same: '' }; put(t, 'a', who[0]); put(t, 'b', who[1]); put(t, 'same', same); }
      const refs = docs.map(doc);
      for (const x of refs) { const old = r.refs.find(y => y.doc === x); if (!old) r.refs.push({ doc: x, location: page }); else if (page) old.location = page; }
      if (!refs.length && page && r.refs.length === 1) r.refs[0].location = page;
    }
  }
}
