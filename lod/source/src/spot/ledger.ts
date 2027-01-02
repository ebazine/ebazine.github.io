// Reads a list of payments from the partner's ledger (Excel or CSV), looks for warning signs, and picks a sample that can be repeated.
import { entity } from '../ai/word';
import { sampleNumbers } from '../engine/modules';
import { SPOT } from '../engine/spotAreas';

export type Cell = string | number | null;
export interface Sheet { name: string; rows: Cell[][]; base1904?: boolean }
export const COLS = ['amount', 'debit', 'credit', 'date', 'ref', 'who', 'what', 'line'] as const;
export type Col = typeof COLS[number];
export type Map_ = Partial<Record<Col, number>>;
export const COL_LABEL: Record<Col, string> = { amount: 'Amount', debit: 'Debit', credit: 'Credit', date: 'Date', ref: 'Voucher number', who: 'Paid to', what: 'Description', line: 'Account or budget line' };
// English, French and Swedish. The first word that fits wins, so the narrower ones come first.
const WORDS: Record<Col, RegExp> = {
  debit: /^(debits?|débit|debet|dr)\b/i, credit: /^(credits?|crédit|kredit|cr)\b/i,
  amount: /amount|montant|belopp|^(total|value|sum|cost|paid|expenditure)$/i, date: /date|datum|^day$/i,
  ref: /voucher|\bref|^(no|nr|num|number|n°|pv)\.?$|journal|receipt|cheque|check no|pi[eè]ce|verifikat|doc(ument)?\.? ?(no|nr|num)|transaction id/i,
  who: /payee|supplier|vendor|beneficiary|paid to|^name$|b[eé]n[eé]ficiaire|fournisseur|mottagare|leverant[oö]r|recipient/i,
  what: /descri|memo|narration|particulars|details|purpose|libell[eé]|text|beskrivning|explanation|item/i,
  line: /budget|account|line|code|activity|categor|compte|konto|rubrique/i,
};

// ── Files ─────────────────────────────────────────────────────────────
export class LedgerError extends Error {}
const MAX = 25_000_000, MAX_ROWS = 200_000;
export async function openLedger(name: string, buf: ArrayBuffer): Promise<Sheet[]> {
  const b = new Uint8Array(buf); if (!b.length) throw new LedgerError('The file is empty.');
  if (b.length > MAX) throw new LedgerError('The file is larger than 25 MB. Export only the period and the cost accounts.');
  if (b[0] === 0x50 && b[1] === 0x4b) return readXlsx(buf);
  if (b[0] === 0xd0 && b[1] === 0xcf) throw new LedgerError('This is an older Excel file (.xls), or one with a password. Open it in Excel and save it as .xlsx or CSV, without a password.');
  if (b[0] === 0x25 && b[1] === 0x50) throw new LedgerError('This is a PDF. Ask for the ledger in Excel or CSV, straight from the accounting system.');
  let text: string;
  if (b[0] === 0xff && b[1] === 0xfe) text = new TextDecoder('utf-16le').decode(b); else if (b[0] === 0xfe && b[1] === 0xff) text = new TextDecoder('utf-16be').decode(b);
  else try { text = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { text = new TextDecoder('windows-1252').decode(b); }
  if (text.includes('\0')) throw new LedgerError('Lod cannot read this kind of file. Use Excel (.xlsx) or CSV.');
  return [{ name, rows: readCsv(text.replace(/^\ufeff/, '')) }];
}
export function readCsv(text: string): Cell[][] {
  const sep0 = /^sep=(.)\r?\n/i.exec(text); if (sep0) text = text.slice(sep0[0].length);
  // The separator that splits the first lines most evenly.
  const head = text.split(/\r?\n/).filter(l => l.trim()).slice(0, 30).map(l => l.replace(/"[^"]*"/g, ''));
  const sep = sep0?.[1] ?? [';', '\t', ',', '|'].map(s => { const n = head.map(l => l.split(s).length - 1), top = Math.max(0, ...n); return { s, score: top ? n.filter(x => x === top).length * Math.min(top, 12) : 0 }; }).sort((a, b) => b.score - a.score)[0].s;
  const rows: Cell[][] = []; let row: string[] = [], cell = '', quoted = false;
  const end = () => { row.push(cell); cell = ''; }, line = () => { end(); rows.push(row.map(x => x.trim() || null)); row = []; if (rows.length > MAX_ROWS) throw new LedgerError('The file has more than 200,000 rows. Export only the period and the cost accounts.'); };
  for (let i = 0; i < text.length; i++) { const ch = text[i];
    if (quoted) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += ch; }
    else if (ch === '"' && !cell.trim()) { quoted = true; cell = ''; } else if (ch === sep) end(); else if (ch === '\n') line(); else if (ch !== '\r') cell += ch; }
  if (cell || row.length) line();
  return rows;
}
const attr = (s: string, a: string) => new RegExp(`(?:^|\\s)${a}="([^"]*)"`).exec(s)?.[1];
const texts = (s: string) => entity([...s.replace(/<(?:\w+:)?rPh[\s\S]*?<\/(?:\w+:)?rPh>/g, '').matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([^<]*)<\/(?:\w+:)?t>/g)].map(m => m[1]).join(''));
export async function readXlsx(buf: ArrayBuffer): Promise<Sheet[]> {
  const { default: JSZip } = await import('jszip'); let z; try { z = await JSZip.loadAsync(buf); } catch { throw new LedgerError('The file is damaged and cannot be opened.'); }
  const get = async (p: string) => { const f = z.file(p.replace(/^\//, '')); return f ? f.async('string') : ''; };
  const book = await get('xl/workbook.xml'); if (!book) throw new LedgerError('This is not an Excel file. Use Excel (.xlsx) or CSV.');
  const rels = new Map([...(await get('xl/_rels/workbook.xml.rels')).matchAll(/<(?:\w+:)?Relationship\s([^>]*?)\/?>/g)].map(m => [attr(m[1], 'Id'), attr(m[1], 'Target') ?? '']));
  const shared = [...(await get('xl/sharedStrings.xml')).matchAll(/<(?:\w+:)?si(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?si>/g)].map(m => texts(m[1]));
  const base1904 = /<(?:\w+:)?workbookPr[^>]*date1904="(?:1|true)"/.test(book), out: Sheet[] = [];
  for (const m of book.matchAll(/<(?:\w+:)?sheet\s([^>]*?)\/?>/g)) {
    const to = rels.get(attr(m[1], 'r:id') ?? attr(m[1], '\\w+:id')) ?? ''; const xml = to && await get(to.startsWith('/') ? to : `xl/${to}`); if (!xml) continue;
    const rows: Cell[][] = []; let at = 0;
    for (const r of xml.matchAll(/<(?:\w+:)?row(?:\s([^>]*?))?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
      at = Number(attr(r[1] ?? '', 'r') ?? at + 1); if (at > 1_048_576 || rows.length > MAX_ROWS) throw new LedgerError('The file has more than 200,000 rows. Export only the period and the cost accounts.');
      while (rows.length < at - 1 && rows.length < MAX_ROWS) rows.push([]); // Excel leaves out empty rows; the row numbers should match its own.
      const row: Cell[] = []; let col = -1;
      for (const x of (r[2] ?? '').matchAll(/<(?:\w+:)?c(?:\s([^>]*?))?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
        const ref = /^([A-Z]+)/.exec(attr(x[1] ?? '', 'r') ?? '')?.[1]; col = ref ? [...ref].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1 : col + 1; if (col > 500 || !x[2]) continue;
        const t = attr(x[1] ?? '', 't'), v = /<(?:\w+:)?v(?:\s[^>]*)?>([^<]*)<\/(?:\w+:)?v>/.exec(x[2])?.[1];
        row[col] = t === 's' ? shared[Number(v)]?.trim() || null : t === 'inlineStr' ? texts(x[2]).trim() || null : v === undefined || t === 'e' ? null : t === 'str' || t === 'd' ? entity(v).trim() || null : t === 'b' ? null : Number.isFinite(Number(v)) ? Number(v) : null;
      }
      rows.push(Array.from(row, x => x ?? null));
    }
    if (rows.some(r => r.some(x => x !== null))) out.push({ name: entity(attr(m[1], 'name') ?? 'Sheet'), rows, base1904 });
  }
  if (!out.length) throw new LedgerError('The file has no rows.');
  return out;
}

// ── Columns ───────────────────────────────────────────────────────────
export function guess(rows: Cell[][]): { head: number; map: Map_ } {
  let best = { head: -1, map: {} as Map_, score: 0 };
  rows.slice(0, 40).forEach((r, i) => { const map: Map_ = {};
    r.forEach((x, k) => { if (typeof x !== 'string' || x.length > 60) return; for (const c of Object.keys(WORDS) as Col[]) if (map[c] === undefined && WORDS[c].test(x.trim())) { map[c] = k; break; } });
    const n = Object.keys(map).length, score = n + (map.amount !== undefined || map.debit !== undefined ? 2 : 0) + (map.date !== undefined ? 1 : 0); if (n >= 2 && score > best.score) best = { head: i, map, score }; });
  if (best.map.amount !== undefined) { delete best.map.debit; delete best.map.credit; }
  return { head: best.head, map: best.map };
}
/** Which sign splits off the decimals in a column: decided for the whole column, since "1.234" alone can mean two things. */
function decimalOf(cells: Cell[]): '.' | ',' {
  let dot = 0, comma = 0;
  for (const x of cells) if (typeof x === 'string') { const m = /([.,])(\d+)\D*$/.exec(x); if (!m) continue; const other = m[1] === '.' ? ',' : '.', many = x.split(m[1]).length > 2;
    if (many) m[1] === '.' ? comma++ : dot++; else if (x.includes(other) || m[2].length !== 3) m[1] === '.' ? dot++ : comma++; }
  return comma > dot ? ',' : '.';
}
export function toNumber(x: Cell | undefined, dec: '.' | ',' = '.'): number | null {
  if (typeof x === 'number') return x; if (!x) return null;
  let s = x.replace(/[\s\u00a0\u202f'’]/g, '').replace(/^[A-Za-z$€£]{1,4}\.?|[A-Za-z$€£]{1,4}$/g, ''); const neg = /^\(.*\)$/.test(s) || /^[-−]|[-−]$/.test(s); s = s.replace(/[()\-−]/g, '').replace(/^[A-Za-z$€£]{1,4}/, '');
  s = s.split(dec === '.' ? ',' : '.').join('').replace(',', '.'); if (!/^\d*\.?\d+$|^\d+\.$/.test(s)) return null; return neg ? -Number(s) : Number(s);
}
const iso = (y: number, m: number, d: number) => { if (y < 100) y += 2000; const t = new Date(Date.UTC(y, m - 1, d)); return y > 1989 && y < 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : ''; };
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
type Order = 'dmy' | 'mdy';
function orderOf(cells: Cell[]): { order: Order; sure: boolean } { let d = 0, m = 0; for (const x of cells) if (typeof x === 'string') { const p = /^\s*(\d{1,2})[./-](\d{1,2})[./-]\d{2,4}/.exec(x); if (p) { if (Number(p[1]) > 12) d++; if (Number(p[2]) > 12) m++; } } return { order: m > d ? 'mdy' : 'dmy', sure: d > 0 || m > 0 || !cells.some(x => typeof x === 'string' && /^\s*\d{1,2}[./-]\d{1,2}[./-]\d{2,4}/.test(x)) }; }
export function toDate(x: Cell | undefined, order: Order = 'dmy', base1904 = false): string {
  if (typeof x === 'number') return x > 20000 && x < 73000 ? new Date(Math.round((Math.floor(x) - 25569 + (base1904 ? 1462 : 0)) * 86400000)).toISOString().slice(0, 10) : ''; if (!x) return '';
  let m = /^\s*(\d{4})[./-](\d{1,2})[./-](\d{1,2})/.exec(x); if (m) return iso(+m[1], +m[2], +m[3]);
  m = /^\s*(\d{1,2})[./-](\d{1,2})[./-](\d{4}|\d{2})\b/.exec(x); if (m) return order === 'dmy' ? iso(+m[3], +m[2], +m[1]) : iso(+m[3], +m[1], +m[2]);
  m = /^\s*(\d{1,2})[\s-]([A-Za-z]{3})[a-z]*\.?,?[\s-](\d{4}|\d{2})\b/.exec(x); if (m && MONTHS.includes(m[2].toLowerCase())) return iso(+m[3], MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]);
  m = /^\s*([A-Za-z]{3})[a-z]*\.?\s(\d{1,2}),?\s(\d{4})\b/.exec(x); return m && MONTHS.includes(m[1].toLowerCase()) ? iso(+m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2]) : '';
}

// ── Rows ──────────────────────────────────────────────────────────────
export interface Row { n: number; ref: string; date: string; who: string; what: string; line: string; amount: number; area: string; flags: string[]; weight: number }
export interface Ledger { rows: Row[]; value: number; credits: { n: number; value: number }; skipped: number; flipped: boolean; unsureDates: boolean }
const SUM = /^\s*(sub-?\s?total|grand total|total|opening|closing|balance|brought forward|carried forward|b\/f|c\/f|solde|summa|ing[aå]ende|utg[aå]ende)\b/i;
const str = (x: Cell | undefined) => x === null || x === undefined ? '' : String(x).trim();
export function readRows(sheet: Sheet, head: number, map: Map_): Ledger {
  const body = sheet.rows.slice(head + 1), col = (c: Col) => map[c] === undefined ? [] : body.map(r => r[map[c]!] ?? null), at = (r: Cell[], c: Col) => map[c] === undefined ? null : r[map[c]!] ?? null;
  const dec = decimalOf([...col('amount'), ...col('debit'), ...col('credit')]), { order, sure } = orderOf(col('date'));
  const out: Row[] = []; let skipped = 0, account = '';
  body.forEach((r, i) => {
    const filled = r.filter(x => x !== null); if (!filled.length) return;
    // Some systems write the account on a line of its own, above its payments.
    if (filled.length === 1 && typeof filled[0] === 'string') { if (!SUM.test(filled[0])) account = filled[0]; skipped++; return; }
    const amount = map.amount !== undefined ? toNumber(at(r, 'amount'), dec) : (() => { const d = toNumber(at(r, 'debit'), dec), k = toNumber(at(r, 'credit'), dec); return d === null && k === null ? null : (d ?? 0) - (k ?? 0); })();
    const date = toDate(at(r, 'date'), order, sheet.base1904), ref = str(at(r, 'ref')), who = str(at(r, 'who')), what = str(at(r, 'what')), line = str(at(r, 'line')) || account;
    if (!amount || map.date !== undefined && !date || !(ref || who || what || date) || r.some(x => typeof x === 'string' && SUM.test(x)) && (!date || !(ref || who))) { skipped++; return; }
    out.push({ n: head + i + 2, ref, date, who, what, line, amount, area: areaOf([what, line, who].join(' ')), flags: [], weight: 0 });
  });
  const minus = out.filter(x => x.amount < 0).length, flipped = minus > out.length / 2; if (flipped) for (const x of out) x.amount = -x.amount;
  const rows = out.filter(x => x.amount > 0), back = out.filter(x => x.amount < 0);
  return { rows, value: rows.reduce((a, x) => a + x.amount, 0), credits: { n: back.length, value: back.reduce((a, x) => a - x.amount, 0) }, skipped, flipped, unsureDates: !sure };
}
const KINDS: [string, RegExp][] = [
  ['tax', /\b(paye|rssb|rra|social security|pension|withholding|wht|vat|tax(es)?|tva|imp[oô]ts?)\b/i],
  ['staff', /\b(salar(y|ies)|wages?|payroll|staff cost|salaires?|l[oö]n|net pay|gratuity)\b/i],
  ['forward', /\b(sub-?\s?grant(s|ee|ees)?|onward|transfer to partner|implementing partner|disbursement to)\b/i],
  ['advance', /\b(advance|imprest|avance)s?\b/i],
  ['cashout', /\b(cash transfer|cash assistance|stipends?|momo|mobile money|bulk pay\w*)\b/i],
  ['events', /\b(workshops?|trainings?|seminars?|conference|atelier|formation|participants?|venue|catering|meeting|facilitation|refreshments?)\b/i],
  ['fuel', /\b(fuel|diesel|petrol|carburant|garage|tyres?|vehicle|car hire|car rental|spare parts?|moto)\b/i],
  ['travel', /\b(per\s?diem|travel|dsa|air ?tickets?|flights?|hotel|accommodation|lodging|mission|transport)\b/i],
  ['consult', /\b(consult(ant|ants|ancy|ing)|professional fees?|audit fees?|evaluation|expert|honorarium|legal fees?|translation)\b/i],
  ['stores', /\b(distribution|seeds?|kits?|food|relief|fertili[sz]ers?|hygiene|stock|inputs)\b/i],
  ['shared', /\b(rent|loyer|electricity|water|internet|insurance|security|cleaning|telephone|airtime|overheads?|utilities|bank (charges?|fees?))\b/i],
  ['goods', /\b(laptops?|computers?|equipment|furniture|printers?|generator|machines?|construction|building|works|rehabilitation|materials?|solar|pumps?|motorcycles?|phones?|suppl(y|ies)|stationery|printing)\b/i],
];
export const areaOf = (t: string) => KINDS.find(([, r]) => r.test(t))?.[0] ?? 'pay';

/** Not bought from a supplier, so the limit for quotes says nothing about them. */
const NO_QUOTES = ['staff', 'tax', 'forward', 'cashout', 'advance'];
const DAY = 86400000, norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const LEGAL = /\b(ltd|limited|llc|plc|inc|co|company|sarl|sa|gmbh|ab|group|enterprises?)\b/g;
/** Two names that differ by one letter, word order or legal form. */
export const alike = (a: string, b: string) => norm(a) !== norm(b) && nearly(cut(a), cut(b));
const cut = (s: string) => norm(s).replace(LEGAL, ' ').split(' ').filter(Boolean).sort();
function nearly(x: string[], y: string[]): boolean {
  if (x.length !== y.length || x.join('').length < 6) return false;
  const p = x.filter(w => !y.includes(w)), q = y.filter(w => !x.includes(w)); if (!p.length && !q.length) return true;
  if (p.length !== 1 || q.length !== 1 || Math.min(p[0].length, q[0].length) < 5 || /\d/.test(p[0] + q[0]) || Math.abs(p[0].length - q[0].length) > 1) return false;
  const [s, l] = p[0].length <= q[0].length ? [p[0], q[0]] : [q[0], p[0]]; let i = 0; while (i < s.length && s[i] === l[i]) i++;
  return s.slice(s.length === l.length ? i + 1 : i) === l.slice(i + 1);
}
/** Warning signs. They say where to look first, not that something is wrong. */
export function flag(rows: Row[], o: { limit?: number | null; from?: string; to?: string }): void {
  const by = new Map<string, Row[]>(), t = (r: Row) => Date.parse(r.date), set = (r: Row, s: string, w: number) => { if (!r.flags.includes(s)) { r.flags.push(s); r.weight += w; } };
  for (const r of rows) { r.flags = []; r.weight = 0; const k = norm(r.who); if (k) { const l = by.get(k); if (l) l.push(r); else by.set(k, [r]); } }
  for (const l of by.values()) { if (l.length < 2 || l.length > 5000) continue; const s = l.filter(r => r.date).sort((a, b) => t(a) - t(b));
    s.forEach((r, i) => {
      for (let k = i + 1; k < s.length && t(s[k]) - t(r) <= 14 * DAY; k++) if (s[k].amount === r.amount) { set(r, 'Same payee and amount within two weeks', 3); set(s[k], 'Same payee and amount within two weeks', 3); }
      if (o.limit && r.amount < o.limit && !NO_QUOTES.includes(r.area)) { const near = []; for (let k = i; k < s.length && t(s[k]) - t(r) <= 7 * DAY; k++) if (s[k].amount < o.limit && !NO_QUOTES.includes(s[k].area)) near.push(s[k]); if (near.length > 1 && near.reduce((a, x) => a + x.amount, 0) >= o.limit) for (const x of near) set(x, 'Several payments that together pass the limit for quotes', 3); }
    }); }
  // Signs that only show when payments are compared with each other.
  const sorted = rows.map(r => r.amount).sort((a, b) => b - a), top = rows.length >= 50 ? sorted[Math.floor(rows.length / 20)] : Infinity;
  for (const l of by.values()) { const s = [...l].sort((a, b) => b.amount - a.amount); if (['staff', 'tax', 'forward'].includes(s[0].area)) continue;
    if (s.length > 3 && s[0].amount >= 10 * s[1].amount) set(s[0], 'Ten times what this payee otherwise gets', 3);
    if (s.length === 1 && s[0].amount > top) set(s[0], 'Large amount to a payee used once', 2); }
  const same = new Map<number, Row[]>(); for (const r of rows) if (r.who && r.date && r.amount % 50 && !['staff', 'tax', 'travel', 'cashout'].includes(r.area)) { const l = same.get(r.amount); if (l) l.push(r); else same.set(r.amount, [r]); }
  for (const l of same.values()) { l.sort((a, b) => t(a) - t(b)); for (const r of l) { const near = l.filter(x => t(x) >= t(r) && t(x) - t(r) <= 60 * DAY); if (new Set(near.map(x => norm(x.who))).size > 2) for (const x of near) set(x, 'Same uneven amount to several payees', 3); } }
  const refs = new Map<string, Row[]>(); for (const r of rows) if (r.ref && r.date) { const l = refs.get(norm(r.ref)); if (l) l.push(r); else refs.set(norm(r.ref), [r]); }
  if (refs.size > rows.length / 2) for (const l of refs.values()) if (l.length < 20 && l.some(x => x.date !== l[0].date && norm(x.who) !== norm(l[0].who))) for (const x of l) set(x, 'Voucher number used again for another payee', 3);
  const names = [...by.keys()], cuts = names.map(cut); if (names.length <= 1500) names.forEach((a, i) => { for (let k = i + 1; k < names.length; k++) if (nearly(cuts[i], cuts[k])) for (const r of [...by.get(a)!, ...by.get(names[k])!]) set(r, 'Payee name almost the same as another', 2); });
  for (const r of rows) {
    if (/\b(speed money|facilitation (fee|payment)s?|commissions?|agent'?s? fees?|handling fees?|liaison|goodwill|gratification|gifts?|tips?|appreciation|police|officials?|ministers?|lobby\w*|campaign donation)\b/i.test(`${r.what} ${r.who}`)) set(r, 'Wording that can point to favours or officials', 2);
    if (o.to && r.date && r.date <= o.to && Date.parse(o.to) - t(r) < 14 * DAY) set(r, 'In the last two weeks of the period', 1);
    if (o.limit && !NO_QUOTES.includes(r.area) && r.amount < o.limit && r.amount >= o.limit * 0.9) set(r, 'Just below the limit for quotes', 3);
    if (r.date && (o.from && r.date < o.from || o.to && r.date > o.to)) set(r, 'Outside the period', 4);
    if (r.date && [0, 6].includes(new Date(r.date).getUTCDay())) set(r, 'Paid on a weekend', 1);
    if (/\bcash\b/i.test(`${r.who} ${r.what}`) && !/cash transfer/i.test(r.what)) set(r, 'Paid in cash', 2);
    if (/\b(misc\w*|various|sundr\w*|others?|donation|divers)\b/i.test(`${r.what} ${r.line}`)) set(r, 'Vague description', 2);
    if (!r.who && !r.what) set(r, 'No payee or description', 3);
    const digits = String(Math.round(r.amount)); if (r.amount % 1 === 0 && digits.length >= 5 && /^\d0+$/.test(digits)) set(r, 'Round amount', 1);
  }
}

export interface Pick { row: Row; basis: string; /** Another kind than the ledger suggests: a payment for goods that is to be checked as a purchase. */ area?: string }
export const RANDOM = 'Random';
/** All large payments, those with most warning signs, one from each kind of spending, and the rest at random. The same file, settings and text give the same sample. */
export function choose(rows: Row[], o: { need: number; large?: number | null; seed: string; /** How many of each kind, from the focus quiz. */ mix?: Record<string, number> }): Pick[] {
  const picks: Pick[] = [], used = new Set<Row>(), add = (row: Row, basis: string) => { if (!used.has(row)) { used.add(row); picks.push({ row, basis }); } };
  if (o.large) for (const r of rows) if (r.amount >= o.large) add(r, 'Large amount');
  const risky = rows.filter(r => r.weight > 1 && !used.has(r)).sort((a, b) => b.weight - a.weight || b.amount - a.amount || a.n - b.n);
  for (const r of risky.slice(0, Math.min(Math.ceil(o.need / 3), Math.max(0, o.need - picks.length)))) add(r, `Warning sign: ${r.flags.join('; ').toLowerCase()}`);
  const draw = (from: Row[], n: number, seed: string, basis: string) => { if (n > 0 && from.length) for (const i of sampleNumbers(from.length, n, seed)) add(from[i - 1], basis); };
  // The kinds in focus, the largest share first. What was picked above counts towards it.
  const mix = { ...o.mix }, buy = mix.proc ?? 0; delete mix.proc;
  for (const [kind, n] of Object.entries(mix).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))) draw(rows.filter(r => r.area === kind && !used.has(r)), Math.min(n - picks.filter(p => p.row.area === kind).length, o.need - picks.length), `${o.seed}/focus/${kind}`, `Random, from the focus on ${SPOT[kind].title.toLowerCase()}`);
  // A ledger shows what was bought, not how. The purchases to check are therefore payments for goods, or else other payments to a supplier.
  const asBuy = (kinds: string[]) => { for (const kind of kinds) { const own = picks.filter(p => p.row.area === kind && !p.area).sort((a, b) => b.row.amount - a.row.amount || a.row.n - b.row.n), spare = own.length - (mix[kind] ?? 0); for (const p of own.slice(0, Math.max(0, spare))) if (bought() < buy) p.area = 'proc'; } }, bought = () => picks.filter(p => p.area === 'proc').length;
  if (buy) { asBuy(['goods', 'stores']); for (const kinds of [['goods', 'stores'], ['pay']]) { const was = picks.length; draw(rows.filter(r => kinds.includes(r.area) && !used.has(r)), Math.min(buy - bought(), o.need - picks.length), `${o.seed}/focus/proc/${kinds[0]}`, 'Random, from the focus on purchases and contracts'); for (const p of picks.slice(was)) p.area = 'proc'; } }
  for (const kind of [...new Set(rows.map(r => r.area))].sort()) if (picks.length < o.need && !picks.some(p => p.row.area === kind)) draw(rows.filter(r => r.area === kind && !used.has(r)), 1, `${o.seed}/${kind}`, `Random, to cover ${SPOT[kind].title.toLowerCase()}`);
  draw(rows.filter(r => !used.has(r)), o.need - picks.length, o.seed, RANDOM);
  return picks.sort((a, b) => a.row.n - b.row.n);
}
