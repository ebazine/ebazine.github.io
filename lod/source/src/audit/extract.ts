// Finds what Lod asks about in the text of an audit report or management letter.
// Every answer comes with its page and the words it rests on. What is not found stays empty; nothing is guessed.
import { ML_CATEGORIES } from '../engine/defaults';
import { documentLines, type Item, type Line, type Page } from './lines';

export interface Found { value: string; page: number; quote: string; sure: boolean }
export interface Note { text: string; category: string; priority: string; response: string; status: string; page: number; quote: string; /** From an earlier year, in a follow-up section. */ earlier: boolean }
export type FigureId = 'currentAssets' | 'currentLiabilities' | 'totalIncome' | 'annualSpend' | 'result';
export interface Figure { id: FigureId; year: number; value: number; page: number; quote: string; sure: boolean }
export interface AuditRead {
  fy: Found | null; period: Found | null; opinion: Found | null; firm: Found | null; signer: Found | null; standard: Found | null; date: Found | null; letter: Found | null; response: Found | null;
  notes: Note[]; figures: Figure[]; project: boolean; scanned: number; pages: number; words: number; english: boolean; mentions: (name: string) => boolean;
}

const cut = (s: string, n: number) => { s = s.replace(/\s+/g, ' ').trim(); if (s.length <= n) return s; const c = s.slice(0, n), stop = Math.max(c.lastIndexOf('. '), c.lastIndexOf('; ')); return stop > n * 0.5 ? c.slice(0, stop + 1) : c.slice(0, c.lastIndexOf(' ')) + '…'; };
const found = (value: string, page: number, quote: string, sure = true): Found => ({ value, page, quote: cut(quote, 220), sure });

/** The text as one string, with a way back from a position to its page. */
function flow(lines: Line[]) {
  let text = ''; const at: [number, Line][] = [];
  for (const l of lines) { at.push([text.length, l]); const t = l.text.replace(/\t/g, ' '); text += /[a-z]-$/.test(t) ? t.slice(0, -1) : t + ' '; }
  const line = (i: number) => { let a = 0, b = at.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (at[m][0] <= i) a = m; else b = m - 1; } return at[a][1]; };
  const around = (i: number, n: number) => { const s = Math.max(text.lastIndexOf('. ', i) + 2, i - 90, 0), e = text.indexOf('. ', i + n); return text.slice(s === 1 ? 0 : s, e < 0 || e > i + 260 ? i + Math.max(n, 160) : e + 1); };
  return { text, line, around };
}
type Flow = ReturnType<typeof flow>;

// ── Dates and years ───────────────────────────────────────────────────
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'], MON = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const DATE = `(?:\\d{1,2} ?(?:st|nd|rd|th)?(?: day of)?,? ${MON},? ?\\d{4}|${MON} \\d{1,2}(?:st|nd|rd|th)?,? ?\\d{4}|\\d{1,2}[./-]\\d{1,2}[./-]\\d{4}|\\d{4}-\\d{2}-\\d{2})`;
export function parseDate(s: string): string {
  const t = s.toLowerCase(); let y = 0, m = 0, d = 0, r;
  if ((r = /(\d{4})-(\d\d)-(\d\d)/.exec(t))) [y, m, d] = [+r[1], +r[2], +r[3]];
  else if ((r = /(\d{1,2})[./-](\d{1,2})[./-](\d{4})/.exec(t))) { [d, m, y] = [+r[1], +r[2], +r[3]]; if (m > 12) [d, m] = [m, d]; }
  else { const mm = MONTHS.findIndex(x => new RegExp(`\\b${x.slice(0, 3)}`).test(t)); r = /(\d{4})\s*$/.exec(t); const dd = /\b(\d{1,2})\b|(\d{1,2}) ?(?:st|nd|rd|th)/.exec(t); if (mm < 0 || !r || !dd) return ''; [y, m, d] = [+r[1], mm + 1, +(dd[1] ?? dd[2])]; }
  if (y < 1990 || y > 2099 || m < 1 || m > 12 || d < 1 || d > 31) return '';
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
const nice = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${MONTHS[m - 1].replace(/^./, x => x.toUpperCase())} ${y}`; };

function years(f: Flow): { fy: Found | null; period: Found | null; end: string } {
  const votes = new Map<string, { n: number; i: number; len: number }>(); let k = 0;
  const vote = (iso: string, i: number, len: number, w: number) => { if (!iso) return; const v = votes.get(iso); if (v) v.n += w; else votes.set(iso, { n: w, i, len }); };
  for (const m of f.text.matchAll(new RegExp(`\\b(?:year|period|months)(?: then)? (?:ended|ending)(?: on| at)? (?:the )?(${DATE})`, 'gi'))) vote(parseDate(m[1]), m.index, m[0].length, k++ < 2 ? 4 : 1);
  if (!votes.size) for (const m of f.text.matchAll(new RegExp(`\\bas (?:at|of) (${DATE})`, 'gi'))) vote(parseDate(m[1]), m.index, m[0].length, 1);
  const ranges = [...f.text.matchAll(new RegExp(`(?:from |period(?: of)?:? |between )?(${DATE}) (?:to|until|through|and|[-–—]) (${DATE})`, 'gi'))].map(m => ({ a: parseDate(m[1]), b: parseDate(m[2]), m })).filter(r => { const d = Date.parse(r.b) - Date.parse(r.a); return d > 80 * 864e5 && d < 800 * 864e5; });
  if (!votes.size) for (const r of ranges) vote(r.b, r.m.index, r.m[0].length, 1);
  const best = [...votes].sort((a, b) => b[1].n - a[1].n || a[1].i - b[1].i)[0];
  if (!best) { const m = /\b(?:FY|fiscal year|financial year)\s*(\d{4})(?:\s*[/-]\s*(\d{2,4}))?/i.exec(f.text); if (!m) return { fy: null, period: null, end: '' }; const y = m[2] ? m[2].length === 2 ? m[1].slice(0, 2) + m[2] : m[2] : m[1]; return { fy: found(y, f.line(m.index).page, f.around(m.index, m[0].length), false), period: null, end: '' }; }
  const [end, v] = best, close = [...votes].some(([e, x]) => e.slice(0, 4) !== end.slice(0, 4) && x.n * 1.5 > v.n), page = f.line(v.i).page, quote = f.around(v.i, v.len), range = ranges.find(r => r.b === end);
  return { fy: found(end.slice(0, 4), page, quote, !close), period: range ? found(`${nice(range.a)} – ${nice(range.b)}`, f.line(range.m.index).page, f.around(range.m.index, range.m[0].length)) : found(`Ended ${nice(end)}`, page, quote, !close), end };
}

// ── Opinion ───────────────────────────────────────────────────────────
const FAIR = '(?:gives? a true and fair view|(?:is|are) presented fairly|presents? fairly|(?:is|are|have been|has been) prepared,? in all material respects|fairly presents?)';
function opinion(lines: Line[], f: Flow): Found | null {
  const hit = (v: string, re: RegExp): { v: string; i: number; n: number } | null => { const m = re.exec(f.text); return m && { v, i: m.index, n: m[0].length }; };
  // Reports also mention the opinion of an earlier auditor. Those sentences do not count.
  const live = (h: { i: number; n: number } | null) => h && !/(predecessor|another auditor|other auditors?|previous(ly)?|prior year|preceding)/i.test(f.around(h.i, h.n)) ? h : null;
  const head = (v: string, re: RegExp) => { const l = lines.find(x => re.test(x.text.replace(/^[\d.)\s]+/, '').replace(/[\s.:\t\d]+$/, ''))); return l ? { v, l } : null; };
  const bad = [
    { v: 'Disclaimer', h: head('Disclaimer', /^(basis for )?disclaimer of opinion$/i), t: live(hit('Disclaimer', /\bwe (?:do not|are unable to|were unable to|cannot) express an? (?:audit )?opinion on (?:the|these|this)(?! effectiveness)/i)) },
    { v: 'Adverse', h: head('Adverse', /^(basis for )?adverse opinion$/i), t: live(hit('Adverse', /\bdo(?:es)? not (?:give a true and fair view|present fairly)/i)) },
    { v: 'Qualified', h: head('Qualified', /^(basis for (the )?)?qualified (audit )?opinion$/i), t: live(hit('Qualified', /\bin our opinion,? except for\b|\bexcept for the (?:possible )?effects? of the matters?/i)) },
  ].filter(x => x.h || x.t);
  const clean = live(hit('Unmodified', new RegExp(`\\bin our opinion,?(?! except)(?:(?!except for).){0,420}?${FAIR}`, 'i')));
  const x = bad[0];
  if (x) { const at = x.t ? { page: f.line(x.t.i).page, q: f.around(x.t.i, x.t.n) } : { page: x.h!.l.page, q: x.h!.l.text }; return found(x.v, at.page, at.q, bad.length === 1 && !!x.h && !!x.t && !(clean && !/not (?:give|present)/i.test(f.text.slice(clean.i, clean.i + clean.n)))); }
  if (clean) return found('Unmodified', f.line(clean.i).page, f.text.slice(clean.i, clean.i + clean.n + 40));
  const u = head('Unmodified', /^(unmodified|unqualified) (audit )?opinion$/i); return u ? found('Unmodified', u.l.page, u.l.text, false) : null;
}

// ── Who and how ───────────────────────────────────────────────────────
const BIG = /\b(PricewaterhouseCoopers|PwC|KPMG|Deloitte(?: (?:&|and) Touche)?|Ernst (?:&|and) Young|EY|BDO|Grant Thornton|RSM|Forvis Mazars|Mazars|Baker Tilly|PKF|Nexia|HLB|UHY|Kreston|Russell Bedford|Crowe|Office of the Auditor[- ]General)\b/;
const TRADE = /(certified public accountants?|chartered accountants?|registered (?:public )?auditors?|certified accountants|public accountants)/i, FIRM = /^[A-Z][\w&.,'()\- ]{2,60}?(?:& Co(?:mpany)?\.?|LLP|L\.L\.P\.?|Associates|& Partners|Auditors|Audit (?:Partners|Services|Firm)|Consult(?:ing|ants)?)(?: (?:Ltd\.?|Limited|LLP|PLC|Rwanda|Kenya|Uganda|Tanzania|Burundi))*\.?$/;
const NOTFIRM = /^(the|to|we|our|report|independent|statement|note|in|as|for|and|external|internal|summary|appointment)\b/i;
function firm(lines: Line[]): Found | null {
  const score = new Map<string, { n: number; l: Line; name: string }>();
  const add = (name: string, l: Line, n: number) => { name = name.replace(TRADE, '').replace(/^(prepared by|audited by|for and on behalf of|signed (by|for)|auditors?:?|name of (the )?(audit )?firm:?|for:?)\s*/i, '').replace(/[\s,;:|(\-–]+$/, '').replace(/^[\s,;:|\-–]+/, '').trim(); name = name.replace(/, ?(Kigali|Nairobi|Kampala|Bujumbura|Dar es Salaam|Goma|Bukavu|Stockholm|Rwanda|Kenya|Uganda|Burundi|Tanzania)$/, ''); if (name.length < 2 || name.length > 60 || NOTFIRM.test(name) || !/^[A-Z]/.test(name)) return; const k = name.toLowerCase().replace(/[^a-z]/g, ''), v = score.get(k); if (v) v.n += n; else score.set(k, { n, l, name }); };
  lines.forEach((l, i) => l.text.split('\t').forEach(s => {
    s = s.trim(); if (s.length > 110) { return; }
    if (TRADE.test(s) && !/institute|standards|member of/i.test(s)) { const rest = s.replace(TRADE, '').replace(/[()\s,.-]/g, ''); if (rest.length > 2) { if (s.length < 80) add(s, l, 5); } else for (const o of [i - 1, i - 2]) { const u = lines[o]?.text.split('\t')[0] ?? ''; if (lines[o]?.page === l.page && (FIRM.test(u) || BIG.test(u) || (o === i - 1 && /^[A-Z][\w&.,' -]{2,45}$/.test(u) && !/^(CPA|FCCA|Mr|Ms|Mrs|Dr)\b/.test(u) && !/partner|certificate|date/i.test(u)))) { add(u, l, 5); break; } } }
    else if (BIG.test(s) && s.length < 60) add(s, l, 5); else if (FIRM.test(s) && !/partner organi[sz]ation|implementing/i.test(s)) add(s, l, 2);
  }));
  const best = [...score.values()].sort((a, b) => b.n - a.n)[0]; if (!best) return null;
  const rival = [...score.values()].some(x => x !== best && x.n >= best.n * 0.8); return found(best.name, best.l.page, best.l.text, best.n >= 5 && !rival);
}
const NAME = /(?:\b(?:CPA|FCPA|FCCA|ACCA|CA|Mr|Mrs|Ms|Dr)\.?\s+)*\b([A-Z][A-Za-z'’-]+(?:\s+(?:[A-Z]\.?|[A-Z][A-Za-z'’-]+)){1,3})\b/, ROLE = /\b((engagement|managing|audit|signing|assurance) partner|partner|engagement leader|practi[cs]ing (certificate|licen[cs]e)|(membership|registration|licen[cs]e|PC) ?(no\b|number)|statutory auditor)/i, OTHER = /\b(chair(person|man|woman)?|director|treasurer|secretary|president|coordinator|finance manager|board member|country representative)\b/i;
const NOTNAME = /\b(partner|auditors?|accountants?|public|report|opinion|kigali|nairobi|kampala|street|avenue|road|limited|ltd|llp|associates|date|signature|certificate|number|behalf|company|international|standards?|rwanda|statements?|independent|january|february|march|april|may|june|july|august|september|october|november|december|management|response|financial|project|box|the|our|and|co)\b/i;
function signer(lines: Line[], firmName: string): Found | null {
  const clean = (s: string) => { const m = NAME.exec(s.replace(/^(name|signed by|engagement partner|partner|signature)\s*:?\s*/i, '')); return m && !NOTNAME.test(m[1]) && !(firmName && firmName.toLowerCase().includes(m[1].toLowerCase())) ? m[1] : ''; };
  for (let i = 0; i < lines.length; i++) { const l = lines[i]; if (!ROLE.test(l.text) || l.text.length > 120 || (OTHER.test(l.text) && !/partner/i.test(l.text)) || /implementing|partner organi|partners\b/i.test(l.text)) continue;
    const near = /engagement|signing|practi|licen|membership|registration|statutory/i.test(l.text) || lines.slice(Math.max(0, i - 6), i + 7).some(x => x.page === l.page && (TRADE.test(x.text) || BIG.test(x.text) || (!!firmName && x.text.includes(firmName)))); if (!near) continue;
    const own = clean(l.text.replace(ROLE, ' | ').split('|').sort((a, b) => b.length - a.length)[0] ?? ''); if (own) return found(own, l.page, l.text);
    for (const o of [i - 1, i + 1, i - 2, i - 3]) { const x = lines[o]; if (!x || x.page !== l.page || x.text.length > 60 || OTHER.test(x.text)) continue; const n = clean(x.text); if (n) return found(n, l.page, `${x.text} / ${l.text}`, Math.abs(o - i) === 1); } }
  return null;
}
function standard(f: Flow): Found | null {
  const list: [string, RegExp][] = [['ISA 800', /(?:\bISAs?|International Standards? on Auditing)(?:\s*\(ISAs?\))?\s*(?:No\.? ?)?800/i], ['ISA 805', /(?:\bISAs?|International Standards? on Auditing)(?:\s*\(ISAs?\))?\s*(?:No\.? ?)?(?:800\s*(?:\/|and|&|,|or)\s*)?805/i], ['ISRS 4400', /(?:\bISRS|International Standards? on Related Services)(?:\s*\(ISRS\))?\s*(?:No\.? ?)?4400/i], ['ISSAI', /\bISSAIs?\b|International Standards of Supreme Audit Institutions/i], ['ISRE 2400', /\bISRE\)?\s*2400/i], ['ISAE 3000', /\bISAE\)?\s*3000/i]];
  const hit = list.map(([n, re]) => ({ n, m: re.exec(f.text) })).filter(x => x.m); const isa = /International Standards? on Auditing|\bISAs\b/i.exec(f.text);
  if (isa && !hit.some(x => x.n.startsWith('ISA 8') || x.n === 'ISSAI')) hit.unshift({ n: 'ISA', m: isa });
  if (!hit.length) return null; const m = hit[0].m!; return found(hit.map(x => x.n).join(' + '), f.line(m.index).page, f.around(m.index, m[0].length));
}
function reportDate(all: Line[], end: string, signed: number): Found | null {
  // Directors sign and date their own statement. The page the auditor signed comes first.
  const lines = [...all.filter(l => l.page === signed), ...all.filter(l => l.page !== signed)];
  if (!end) return null; const lo = Date.parse(end) + 10 * 864e5, hi = Date.parse(end) + 730 * 864e5, re = new RegExp(DATE, 'gi');
  for (const pass of [0, 1, 2]) for (const l of lines) { if (pass < 1 && l.page !== signed) continue; if (l.text.length > 70 || (pass === 1 && !/\bdated?\b/i.test(l.text)) || /due|plann|expected|deadline|target|by /i.test(l.text)) continue; for (const m of l.text.matchAll(re)) { const d = parseDate(m[0]), t = Date.parse(d); if (d && t > lo && t < hi) return found(d, l.page, l.text, pass < 2); } }
  return null;
}

// ── Observations ──────────────────────────────────────────────────────
type Part = 'finding' | 'criteria' | 'cause' | 'effect' | 'rec' | 'resp' | 'priority' | 'status';
const LABEL: [Part, string][] = [
  ['finding', "(?:audit |our |detailed |factual )?(?:observations?|findings?|conditions?|issues?|weakness(?:es)?|exceptions?)(?: noted| identified| description| made)?|description(?: of (?:the )?(?:finding|issue|observation|weakness))?|what we found"], ['criteria', 'criteria|requirements?|standard'], ['cause', '(?:root )?causes?'],
  ['effect', '(?:potential |possible |associated )?(?:risks?|implications?|effects?|impacts?|consequences?)(?: ?(?:/|and) ?(?:risks?|implications?|effects?|impacts?|consequences?))?(?: involved)?'], ['rec', "(?:audit(?:or'?s?'?)? |our |proposed )?recommend(?:ations?|ed actions?)"],
  ['resp', "(?:management(?:'?s)?|client(?:'?s)?|auditee(?:'?s)?|partner(?:'?s)?|project(?:'?s)?|organi[sz]ation(?:'?s)?)(?: team)?(?: ?'s)? (?:responses?|comments?|repl(?:y|ies)|feedback|actions?(?: plan)?)|agreed actions?|responses?"],
  ['priority', '(?:priority|risk)(?: ?(?:rating|level|ranking|classification))?|rating|significance|severity|grading|ranking|classification'], ['status', '(?:current |implementation |present )?status(?: (?:as at|to date|of implementation|in \\d{4}).{0,25})?|(?:current )?(?:year )?follow[- ]?up(?: status)?|auditor\'?s? (?:follow[- ]?up|conclusion)'],
];
const LEVEL = /\b(critical|very high|high|significant|major|medium|moderate|low|minor)\b/i;
const level = (s: string) => { const m = LEVEL.exec(s)?.[1].toLowerCase(); return !m ? '' : /critical|high|significant|major/.test(m) ? 'High' : /medium|moderate/.test(m) ? 'Medium' : 'Low'; };
const LABELS = LABEL.map(([k, r]) => [k, new RegExp(`^(?:[(]?[a-z\\d][.)] ?|[\\d.]+\\s+)?(?:${r})\\s*(?:(?:no\\.? ?)?\\d+(?:\\.\\d+)*)?\\s*(?:$|[:–—\\t]|-\\s)\\s*(.*)$`, 'i')] as const);
function label(t: string): { part: Part; rest: string } | null {
  if (/^(high|medium|low|critical|moderate) (priority|risk)$/i.test(t)) return { part: 'priority', rest: t };
  for (const [part, re] of LABELS) { const m = re.exec(t); if (!m) continue; const rest = m[1].trim(); if (part === 'effect' && /^risks?/i.test(t) && rest.length < 14 && level(rest)) return { part: 'priority', rest }; return { part, rest }; }
  return null;
}
const HEAD = /^(?:(?:audit )?(?:finding|observation|issue|point|matter)s?\s*(?:no\.?\s*|#\s*)?\d+(?:\.\d+)*\s*[:.)–-]*\s*|\d{1,2}(?:\.\d{1,2}){0,3}[.)]?\s+|[A-Z][.)]\s+|[(]?[ivx]{1,4}[).]\s+)(\S.{4,150})$/i;
const TOC = /\.{4,}|…{2,}|\t\s*\d{1,3}$/, PRIOR = /(follow[- ]?up|status|implementation|progress).{0,40}\b(prior|previous|last|preceding)\b|\b(prior|previous|last|preceding) (year|period|audit)s?'?s?'? .{0,30}(findings?|recommendations?|observations?|issues?|matters|points|audit)/i, CURRENT = /\b(current (year|period|audit)|findings|observations|weaknesses|matters (arising|identified))\b/i;

interface Raw { title: string; page: number; part: Partial<Record<Part, string[]>>; earlier: boolean }
function prose(lines: Line[]): Raw[] {
  const out: Raw[] = []; let cur = null as Raw | null, field = null as Part | null, earlier = false;
  let title = null as { text: string; page: number; body: string[]; cutAt: number | null; strong: boolean } | null;
  for (const l of lines) {
    const t = l.text.trim(), numbered = /^(?:audit )?(?:finding|observation|issue|weakness)s?\s*(?:no\.?\s*|#\s*)?\d+(?:\.\d+)*\s*[:.)–-]*\s*\S.{4,150}$/i.test(t), lab = numbered ? null : label(t), prior = t.length < 120 && !TOC.test(t) && PRIOR.test(t) && !/[.;]$/.test(t);
    if (prior) { earlier = true; cur = null; field = null; title = null; continue; }
    if (lab) {
      const again = !!cur?.part[lab.part], opens = !cur || again || (!!title && (title.strong || ['finding', 'priority', 'criteria'].includes(lab.part)));
      if (opens) {
        if (!title && !['finding'].includes(lab.part)) { if (!cur) continue; if (again) { cur.part[lab.part]!.push(lab.rest); field = lab.part; continue; } }
        if (title && cur && field && title.cutAt !== null) cur.part[field]!.length = title.cutAt;
        cur = { title: title?.text ?? '', page: title?.page ?? l.page, part: {}, earlier }; if (title && lab.part !== 'finding' && title.body.length) cur.part.finding = title.body; out.push(cur); 
      }
      title = null; field = lab.part; (cur!.part[field] ??= []).push(lab.rest); continue;
    }
    const h = HEAD.exec(t);
    if (h && !TOC.test(t) && /[a-z]/i.test(h[1]) && !(/[.;]$/.test(h[1]) && h[1].length > 90)) {
      if (CURRENT.test(h[1]) && h[1].length < 80 && !cur?.part.finding) earlier = false;
      title = { text: h[1], page: l.page, body: [], cutAt: cur && field ? cur.part[field]!.length : null, strong: numbered };
    } else if (CURRENT.test(t) && t.length < 70 && /current|for the (year|period)/i.test(t)) { earlier = false; }
    else if (title) { if (!title.body.length && /^[a-z(]/.test(t) && title.text.length + t.length < 170) title.text += ' ' + t; else title.body.push(t); }
    if (cur && field) cur.part[field]!.push(t);
  }
  return out.filter(o => (o.part.finding?.join('').trim() || o.title) && (o.part.rec || o.part.resp || o.part.effect || o.part.status));
}

/** A label in a narrow left column may break: "Management | We agree…" and "response" below it. */
function rejoin(lines: Line[]): Line[] {
  const out: Line[] = [];
  for (const l of lines) { const p = out.at(-1), m = /^(responses?|comments?|reply|actions?)(?:\t(.*))?$/i.exec(l.text), a = p && /^((?:management|client|auditee|partner|auditor)(?:'?s'?)?)\t(.*)$/i.exec(p.text); if (p && m && a && p.page === l.page) out[out.length - 1] = { ...p, text: `${a[1]} ${m[1]}\t${a[2]} ${m[2] ?? ''}`.trim() }; else out.push(l); }
  return out;
}

/** The second line of a table header: close by, short, and without numbers. */
const wraps = (head: Line, l: Line) => l.y - head.y < 1.8 * head.h && l.items.every(i => i.s.length < 20 && !/\d/.test(i.s)) && l.items.length <= head.items.length;

/** Observations set out as a table: the header names the columns, white space separates them. */
function tables(lines: Line[]): { rows: Raw[]; used: Set<Line> } {
  const rows: Raw[] = [], used = new Set<Line>(); let earlier = false;
  type Col = { part: Part | 'ref' | ''; x: number; end: number };
  const header = (l: Line, below?: Line): Col[] | null => {
    const cells: { s: string; x: number; end: number }[] = [];
    for (const i of l.items) { const c = cells.at(-1); if (c && i.x - c.end < 0.9 * l.h) { c.s += ' ' + i.s; c.end = i.x + i.w; } else cells.push({ s: i.s, x: i.x, end: i.x + i.w }); }
    if (cells.length < 3) return null;
    if (below && wraps(l, below)) for (const i of below.items) { const c = cells.find(c => i.x < c.end + 8 && i.x + i.w > c.x - 8); if (c && i.s.length < 20) c.s += ' ' + i.s; }
    const cols = cells.map((c): Col => { const s = c.s.replace(/\s+/g, ' ').trim(); return { part: /^(no\.?|ref\.?|s\/?n|#|item|nr\.?|sn)( no\.?)?$/i.test(s) ? 'ref' : label(s)?.part ?? (/^(area|title|subject|topic)/i.test(s) ? '' : /recommend/i.test(s) ? 'rec' : /finding|observation|issue|weakness/i.test(s) ? 'finding' : /response|comment|action/i.test(s) ? 'resp' : /status/i.test(s) ? 'status' : /priority|rating|rank/i.test(s) ? 'priority' : ''), x: c.x, end: c.end }; });
    const named = new Set(cols.map(c => c.part).filter(p => p && p !== 'ref')); return named.size >= 2 && (named.has('finding') || named.has('rec')) && l.text.length < 160 ? cols : null;
  };
  let cols: Col[] | null = null, page = 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], h = header(l, lines[i + 1]);
    if (!h) { if (PRIOR.test(l.text) && l.text.length < 120 && !TOC.test(l.text)) { earlier = true; cols = null; } else if (!cols && l.text.length < 90 && CURRENT.test(l.text) && !PRIOR.test(l.text)) earlier = false; if (!cols) continue; }
    if (h) { cols = h; page = l.page; used.add(l); }
    // The body: up to the next header, a page without one, or a line that starts a new section.
    const start = h ? i + 1 : i, body: Line[] = []; let j = start;
    for (; j < lines.length && lines[j].page === (h ? page : l.page) && !header(lines[j], lines[j + 1]); j++) { const b = lines[j]; if (body.length && b.items.length && (PRIOR.test(b.text) || /^\d+(\.\d+)*\.?\s+[A-Z].*(findings|observations|conclusion|appendix)/i.test(b.text)) && b.text.length < 110 && b.h > body[0].h * 1.08) break; body.push(b); }
    if (!body.length) { cols = null; continue; }
    const items = body.flatMap(b => b.items), edges: number[] = [];
    for (let k = 1; k < cols!.length; k++) { const a = (cols![k - 1].x + cols![k - 1].end) / 2, b = (cols![k].x + cols![k].end) / 2; let best = 0, at = cols![k].x - 2; for (let x = a; x < b; x += 1) { let w = 0; while (x + w < b + 40 && !items.some(it => it.x < x + w + 1 && it.x + it.w > x + w)) w++; if (w > best) { best = w; at = x + w / 2; } x += w; } edges.push(at); }
    const ref = cols!.findIndex(c => c.part === 'ref'), wide = body.map((b, n) => n ? b.y - body[n - 1].y : 0), usual = [...wide].filter(x => x > 0).sort((a, b) => a - b)[Math.floor(wide.length * 0.4)] ?? 12;
    if (!h && !(ref >= 0 && body.some(b => b.items.some(it => /^\d+(\.\d+)*\.?$/.test(it.s.trim()) && it.x < edges[0])))) { cols = null; continue; }
    let row = null as Raw | null;
    body.forEach((b, n) => {
      const cell: string[] = cols!.map(() => ''); b.items.forEach((it: Item) => { const c = edges.filter(e => it.x + it.w / 2 > e).length; cell[c] += (cell[c] ? ' ' : '') + it.s.trim(); });
      if (n === 0 && h && wraps(l, b)) { used.add(b); return; }
      if (!row || (ref >= 0 ? /^[A-Z]?\d+(\.\d+)*\.?$/.test(cell[ref]) : wide[n] > usual * 1.6)) { row = { title: '', page: b.page, part: {}, earlier }; rows.push(row); }
      cell.forEach((c, k) => { if (!c) return; const p = cols![k].part; if (p === 'ref') return; if (p === '') row!.title += (row!.title ? ' ' : '') + c; else (row!.part[p] ??= []).push(c); }); used.add(b);
    });
    i = j - 1; if (lines[j]?.page === page) cols = null; else page = lines[j]?.page ?? 0;
  }
  return { rows: rows.filter(r => (r.part.finding ?? r.part.rec ?? []).join(' ').length > 12), used };
}

const WORDS: [string, RegExp][] = [
  [ML_CATEGORIES[0], /\badvances?\b|unretired|imprest|liquidat|unaccounted/gi], [ML_CATEGORIES[1], /authori[sz]|approv|signator|segregation|dual control|delegation/gi], [ML_CATEGORIES[2], /support(?:ing)? doc|unsupported|\breceipts?\b|\bvouchers?\b|without (?:adequate )?(?:support|documentation)|missing documents|invoices?/gi],
  [ML_CATEGORIES[3], /procure|quotations?|tender|supplier|\bbids?\b|bidding|purchas|vendor/gi], [ML_CATEGORIES[4], /reconcil/gi], [ML_CATEGORIES[5], /payroll|time ?sheets?|salar|staff cost|personnel files?|leave records?|employment contract/gi], [ML_CATEGORIES[6], /fixed assets?|asset register|inventor|\bstock\b|equipment|vehicles?|\btagg|fuel|logbook/gi],
  [ML_CATEGORIES[7], /\btax|\bVAT\b|PAYE|withholding|social security|RSSB|statutory (?:deduction|return)|pension contribution/gi], [ML_CATEGORIES[8], /over-?spen|budget (?:line|overrun|variance|control|monitoring|(?:was |were |is )?exceeded)|realloc|exceed(?:ed|ing)? (?:the )?(?:approved )?budget|under-?spen/gi], [ML_CATEGORIES[9], /misstat|misclass|wrongly (?:posted|recorded|coded)|financial report(?:ing|s)?|\bledger|late report|accounting (?:error|software|polic)|posting|exchange rate/gi],
  [ML_CATEGORIES[10], /sub-?(?:grant|recipient|partner)|implementing partners?|downstream|third part(?:y|ies)|forwarded/gi], [ML_CATEGORIES[11], /\bboard\b|governance|policy manual|conflicts? of interest|risk register|internal audit|\bminutes\b|manual/gi]];
export function category(title: string, body = ''): string {
  let best = '', top = 0; for (const [c, re] of WORDS) { const n = (title.match(re)?.length ?? 0) * 3 + Math.min(3, body.match(re)?.length ?? 0); if (n > top) { top = n; best = c; } } return best || (title || body ? 'Other' : '');
}
const statusOf = (s: string) => !s ? 'Open' : /not (?:yet )?(?:been )?(?:implemented|resolved|addressed|done|closed)|outstanding|unresolved|no action|\bopen\b|repeat|persist/i.test(s) ? 'Open' : /partial|partly|in progress|on-?going|under way/i.test(s) ? 'In progress' : /implemented|resolved|closed|addressed|complete|done/i.test(s) ? 'Implemented – to verify' : 'Open';
function toNote(r: Raw): Note {
  const g = (p: Part) => (r.part[p] ?? []).filter(Boolean).join(' ').replace(/([a-z])- ([a-z])/g, '$1$2').replace(/\s+/g, ' ').trim(), body = g('finding'), title = r.title.replace(/\t/g, ' ').replace(/[\s:.–-]+$/, '').trim(), pr = level(g('priority'));
  const t2 = title.replace(/\s*[([–-]*\s*(?:priority|risk)?\s*:?\s*(?:high|medium|low)(?: (?:priority|risk))?[)\]]?$/i, '');
  return { text: t2 ? cut(body && t2.length < 60 ? `${t2}. ${cut(body, 200)}` : t2, 280) : cut(body || g('rec'), 240), category: category(title, `${body} ${g('rec')}`), priority: pr || (t2 !== title ? level(title) : ''), response: cut(g('resp'), 400), status: statusOf(g('status')), page: r.page, quote: cut(body || title || g('rec'), 220), earlier: r.earlier };
}

/** Matters the auditor raises in the opinion itself. */
function matters(lines: Line[]): Note[] {
  const out: Note[] = [], HEADS: [RegExp, string][] = [[/^basis for (?:the )?(qualified|adverse|disclaimer of)( audit)? opinion$/i, 'Basis for the modified opinion'], [/^material uncertainty.{0,30}going concern$/i, 'Material uncertainty about going concern'], [/^emphasis of matters?( ?[-–] ?.*)?$/i, 'Emphasis of matter']];
  lines.forEach((l, i) => { const t = l.text.replace(/^[\d.)\s]+/, '').replace(/[\s:]+$/, ''), h = HEADS.find(([re]) => re.test(t)); if (!h || TOC.test(l.text) || out.some(o => o.text.startsWith(h[1]))) return; const body: string[] = [];
    for (let k = i + 1; k < Math.min(lines.length, i + 16); k++) { const x = lines[k].text; if (/^(opinion|key audit matters|other (information|matter)|responsibilit|management'?s? responsib|auditor'?s? responsib|basis for|emphasis|qualified|material uncert|restriction)/i.test(x) && x.length < 90) break; if (/^(we (have )?conducted our audit|our audit (was|is)|we believe)/i.test(x) || (x.length < 70 && (TRADE.test(x) || BIG.test(x)))) break; body.push(x.replace(/\t/g, ' ')); }
    const b = body.join(' '); if (b.length > 30) out.push({ text: cut(`${h[1]}: ${b}`, 340), category: h[1].startsWith('Basis') ? category('', b) : 'Other', priority: '', response: '', status: 'Open', page: l.page, quote: cut(b, 220), earlier: false }); });
  return out;
}

// ── Figures ───────────────────────────────────────────────────────────
const ROWS: [FigureId, RegExp][] = [['currentAssets', /^total current assets?$/i], ['currentLiabilities', /^total current liabilities$/i], ['totalIncome', /^total (?:income|revenues?|receipts|incoming resources|income and grants)$/i], ['annualSpend', /^total (?:expenditures?|expenses|payments|costs|operating expenses)$/i], ['result', /^(?:net |total )?\(?(?:operating )?(?:surplus|deficit|excess)\)?(?: ?\/ ?\(?(?:deficit|surplus|shortfall)\)?)?(?: for the (?:year|period)| of income over expenditure)?(?: before tax)?$/i]];
const NUM = /\(?-?\s?(?:\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d{1,3}(?:'\d{3})+|\d{1,3}(?: \d{3})+(?:[.,]\d{1,2})?|\d+(?:\.\d{1,2})?)\s?\)?|(?<=\s)[-–](?=\s|$)/g;
function amount(s: string): number | null { const t = s.trim(); if (/^[-–]$/.test(t)) return 0; const neg = /^\(|^-/.test(t); let d = t.replace(/[()\s'-]/g, ''); d = /[.,]\d{1,2}$/.test(d) ? d.replace(/[.,](?=.*[.,])/g, '').replace(',', '.') : d.replace(/[.,]/g, ''); const n = Number(d); return Number.isFinite(n) ? neg ? -n : n : null; }
function figures(lines: Line[], fy: number, scans: Set<number>): Figure[] {
  const out: Figure[] = []; if (!fy) return out;
  lines.forEach((l, i) => {
    const m = /^([A-Za-z(][^\d\t]*?)\s*(?=[\t(\d-]*\(?-?\d)/.exec(l.text.replace(/\b(USD|RWF|FRW|EUR|SEK|KES|UGX|TZS)\b/g, '')); if (!m) return; const name = m[1].replace(/[\s:(-]+$/, '').replace(/\(deficit$/i, '(deficit)').trim(), row = ROWS.find(([, re]) => re.test(name)); if (!row) return;
    const rest = l.text.replace(/\b(USD|RWF|FRW|EUR|SEK|KES|UGX|TZS)\b/g, '').slice(m[1].length), nums = rest.split('\t').flatMap(s => s.match(NUM) ?? []).map(amount).filter((n): n is number => n !== null);
    if (nums.length > 1 && Number.isInteger(nums[0]) && Math.abs(nums[0]) < 60 && nums.slice(1).some(n => Math.abs(n) > 1000)) nums.shift(); if (!nums.length) return;
    // Which column is this year's? The nearest line above that names both years decides.
    let first = true, known = false; for (let k = i - 1; k >= 0 && lines[k].page === l.page; k--) { const ys = (lines[k].text.match(/\b20\d\d\b/g) ?? []).map(Number); if (ys.length === 2 && ys.includes(fy) && ys.includes(fy - 1) && lines[k].text.length < 90) { first = ys[0] === fy; known = true; break; } }
    const top = lines.filter(x => x.page === l.page && x.y <= l.y), k = top.some(x => /(?:'000|\bin thousands|000s)\b/i.test(x.text)) ? 1000 : top.some(x => /\bin millions\b/i.test(x.text)) ? 1e6 : 1, sure = !scans.has(l.page) && nums.length <= 2 && (known || nums.length === 1);
    const put = (year: number, v: number, ok: boolean) => { const old = out.find(f => f.id === row[0] && f.year === year); if (!old) out.push({ id: row[0], year, value: (row[0] === 'result' ? v : Math.abs(v)) * k, page: l.page, quote: l.text.replace(/\t/g, '   ') + (k > 1 ? ` (in ${k === 1000 ? 'thousands' : 'millions'})` : ''), sure: ok }); else if (old.value !== (row[0] === 'result' ? v : Math.abs(v)) * k) old.sure = false; };
    put(fy, first ? nums[0] : nums[1] ?? nums[0], sure); if (row[0] === 'result' && nums.length === 2) put(fy - 1, first ? nums[1] : nums[0], sure);
  });
  return out;
}

export function extract(pages: Page[]): AuditRead {
  const lines = rejoin(documentLines(pages)), f = flow(lines), y = years(f), st = standard(f), fi = firm(lines), sg = signer(lines, fi?.value ?? ''), tab = tables(lines);
  const raw = [...tab.rows, ...prose(lines.filter(l => !tab.used.has(l)))].sort((a, b) => a.page - b.page), notes = [...matters(lines), ...raw.map(toNote)].filter((n, i, a) => n.text.length > 8 && a.findIndex(x => x.text === n.text) === i);
  const lh = lines.find(l => l.page <= 3 && l.text.length < 110 && !TOC.test(l.text) && /management letter|letter to (?:the )?management|report to (?:the )?management|^management report\b|internal control (?:memorandum|letter|report)/i.test(l.text)), lm = /\b(?:separate|issued an?|in (?:our|the|a)) management letter/i.exec(f.text);
  const letter = lh && raw.length ? found('yes', lh.page, lh.text) : lm ? found('yes', f.line(lm.index).page, f.around(lm.index, lm[0].length), false) : lh ? found('yes', lh.page, lh.text, false) : null, answered = raw.map(toNote).find(n => n.response);
  const low = f.text.toLowerCase().replace(/[^a-z0-9]+/g, ' ');
  return { ...{ fy: y.fy, period: y.period }, opinion: opinion(lines, f), firm: fi, signer: sg, standard: st, date: reportDate(lines, y.end, sg?.page ?? fi?.page ?? 0), letter, response: letter && answered ? found('yes', answered.page, answered.response) : null, notes, figures: figures(lines, Number(y.fy?.value ?? 0), new Set(pages.filter(p => p.scanned).map(p => p.n))),
    project: /ISA 80|4400/.test(st?.value ?? '') || /special purpose|project (?:financial|fund) (?:statements?|report)|fund accountability statement/i.test(f.text), scanned: pages.filter(p => p.scanned).length, pages: pages.length, words: f.text.split(/\s+/).length,
    english: (low.match(/\b(the|and|of|with)\b/g)?.length ?? 0) > (low.match(/\b(les|des|et|la|och|att|na|ya|kwa)\b/g)?.length ?? 0),
    mentions: name => { const n = name.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); return !n || ` ${low} `.includes(` ${n} `); } };
}
