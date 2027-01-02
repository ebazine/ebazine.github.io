import JSZip from 'jszip';
import { demoCase } from '../src/engine/demo';
import { evaluate, exceptions, outputs } from '../src/engine/decide';
import { CONTROL } from '../src/engine/library';
import { fingerprint, newCase, normalise } from '../src/engine/newCase';
import { adopt, blankItem, gapOf, inPractice, isDone, leftOf, spotItems, spotStats, suggested } from '../src/engine/spot';
import { SPOT, SPOT_AREAS, SPOT_GROUPS } from '../src/engine/spotAreas';
import { nextStep, steps } from '../src/engine/steps';
import type { Case, SpotAnswer } from '../src/engine/types';
import { alike, areaOf, choose, flag, guess, openLedger, readCsv, readRows, toDate, toNumber, type Row } from '../src/spot/ledger';
import { reportDocx, spotDocx } from '../src/word/make';

const all = (area: string, no: Record<string, SpotAnswer> = {}) => Object.fromEntries(SPOT[area].qs.map(q => [q.key, no[q.key] ?? 'ok'])) as Record<string, SpotAnswer>;
const item = (id: string, area = 'pay', p = {}) => blankItem(id, area, { ref: id, amount: 100, checks: all(area), ...p });
const buf = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;
function spot(n = 25): Case {
  const c = newCase({ type: 'spot', partner: 'P', controller: 'C' }); Object.assign(c.engagement, { periodFrom: '2026-01-01', periodTo: '2026-06-30' }); c.engagement.modules.forwarding = 'no';
  Object.assign(c.testing.population, { count: 400, value: 100000, source: 'GL.xlsx', complete: 'yes' }); c.testing.items = Array.from({ length: n }, (_, i) => item(`i${i}`)); return c;
}
const ledger = async (csv: string) => { const [s] = await openLedger('a.csv', buf(csv)), g = guess(s.rows); return readRows(s, g.head, g.map); };

describe('the areas', () => {
  it('have checks with guidance, real controls and real next steps', () => {
    expect(SPOT_AREAS.length).toBe(19); expect(new Set(SPOT_AREAS.map(a => a.id)).size).toBe(19);
    for (const a of SPOT_AREAS) { expect(SPOT_GROUPS).toContain(a.group); expect(a.qs.length).toBeGreaterThan(4); expect(a.qs.length).toBeLessThan(10); expect(new Set(a.qs.map(q => q.key)).size).toBe(a.qs.length); for (const n of a.next) expect(SPOT[n]).toBeTruthy();
      for (const q of a.qs) { expect(q.look.length).toBeGreaterThan(20); expect(q.ctl.length).toBeGreaterThan(0); for (const id of q.ctl) { expect(CONTROL[id], id).toBeTruthy(); if (!['D.03', 'D.04'].includes(id)) expect(CONTROL[id].stages, id).toContain('F'); } } }
  });
});
describe('an item', () => {
  it('is finished when every check is answered, and problems are described', () => {
    expect(isDone(item('a'))).toBe(true); expect(leftOf(item('a', 'pay', { checks: {} }))[0]).toBe('8 checks left');
    const x = item('a', 'pay', { checks: all('pay', { invoice: 'none' }) }); expect(leftOf(x)).toEqual(['write what you saw']); expect(isDone({ ...x, note: 'No invoice.' })).toBe(true);
  });
  it('compares two figures, and only where the difference is a problem', () => {
    const g = item('a', 'goods', { a: 10, b: 7, amount: 5000 }); expect(gapOf(g)).toBe(3); expect(suggested(g)).toBe(1500);
    expect(gapOf({ ...g, b: 12 })).toBe(0); expect(suggested({ ...g, b: 12 })).toBeNull(); expect(suggested(item('a', 'staff', { a: 900, b: 750 }))).toBe(150);
    expect(gapOf(item('a', 'bank', { a: 100, b: 130 }))).toBe(-30); expect(suggested(item('a', 'bank', { a: 130, b: 100 }))).toBeNull(); expect(gapOf(item('a', 'goods', { a: 3 }))).toBeNull();
  });
});
describe('the totals', () => {
  it('count the same spending once, whatever it is followed to', () => {
    const c = spot(1); c.testing.items!.push(item('g', 'goods', { from: 'i0', questioned: 80, note: 'x' }), item('p', 'proc', { from: 'g', questioned: 70, note: 'x' }), item('r', 'results', { amount: 999 }));
    const s = spotStats(c); expect(s.value).toBe(100); expect(s.questioned).toBe(100); expect(s.share).toBe(1); expect(s.tested).toBe(1); expect(s.coverage).toBe(0.001);
  });
  it('survive items that point at each other', () => { const c = spot(0); c.testing.items = [item('a', 'pay', { from: 'b' }), item('b', 'pay', { from: 'a' })]; expect(spotStats(c).entered).toBe(2); });
  it('show the controls in practice, and where a rating does not fit', () => {
    const c = spot(3); c.testing.items![0].checks.approved = 'bad'; c.ratings['F.04'] = { oe: 5 } as never; const p = inPractice(c).find(x => x.id === 'F.04')!;
    expect([p.tested, p.ok, p.bad, p.clash]).toEqual([6, 5, 1, true]);
  });
});
describe('a review of the type spot check', () => {
  it('asks for no control ratings', () => { const c = spot(), ev = evaluate(c); expect(ev.states.some(s => s.inScope)).toBe(false); expect(steps(c, ev).map(s => s.id)).toEqual(['setup', 'checks', 'resolve', 'conclude']); expect(outputs(c, ev).irl).toEqual([]); });
  it('is satisfactory when all is in order', () => { const ev = evaluate(spot()); expect(ev.checks.filter(x => !x.ok)).toEqual([]); expect(ev.verdict).toBe('SATISFACTORY'); });
  it('is not ready with too few items or an unknown ledger', () => {
    expect(evaluate(spot(0)).verdict).toBe('NOT_STARTED'); const c = spot(24); expect(evaluate(c).verdict).toBe('INCOMPLETE'); expect(nextStep(c, evaluate(c)).view).toBe('testing');
    const d = spot(); d.testing.population.complete = ''; expect(evaluate(d).verdict).toBe('INCOMPLETE'); d.testing.population.count = 25; d.testing.population.complete = 'yes'; expect(evaluate(d).verdict).toBe('SATISFACTORY');
  });
  it('turns a problem into a red flag that must be decided, and then into the result', () => {
    const c = spot(); Object.assign(c.testing.items![3], { questioned: 100, note: 'Paid twice.', checks: all('pay', { once: 'bad' }) }); let ev = evaluate(c); expect(ev.verdict).toBe('INCOMPLETE');
    const e = ev.exceptions.find(x => x.id === 'i3')!; expect(e.sub).toBe('i3'); expect(e.amount).toBe(100); expect(e.controls).toEqual(['F.21', 'F.09']); expect(e.condition).toContain('Paid twice.');
    c.exceptions.i3 = { disposition: 'accepted', note: 'Repaid', findingId: '' }; ev = evaluate(c); expect(ev.verdict).toBe('SATISFACTORY_ACTIONS');
    c.testing.items![4].questioned = 100; c.testing.items![4].note = 'x'; c.exceptions.i4 = c.exceptions.i3; expect(evaluate(c).verdict).toBe('UNSATISFACTORY'); c.method.spotLimit = 10; expect(evaluate(c).verdict).toBe('SATISFACTORY_ACTIONS');
  });
  it('a finished review keeps its fingerprint when it is opened again', async () => { const c = newCase({ type: 'followup' }); expect(JSON.stringify(c)).not.toMatch(/"items":\[|spotLimit/); expect(await fingerprint(normalise(JSON.parse(JSON.stringify(c))))).toBe(await fingerprint(c)); });
});
describe('tests from earlier versions', () => {
  it('are shown as items, keep their decisions and move over at the first change', () => {
    const c = newCase({ type: 'followup' }); c.testing.txns = [{ id: 't1', voucher: 'V1', date: '', payee: 'X', line: '', amount: 10, basis: '', attrs: ['pass', 'fail', 'na', 'pass', 'pass', 'pass'], questioned: null, findingId: '' }];
    c.testing.proc = [{ id: 'p1', ref: 'PR1', method: 'Open tender', value: 20, attrs: ['pass', '', '', '', '', '', ''], indicators: [], note: '' }];
    const before = spotItems(c); expect(before.map(x => x.id)).toEqual(['txn:t1', 'proc:p1']); expect(before[0].checks.invoice).toBe('bad'); expect(isDone(before[0])).toBe(true); expect(exceptions(c).map(x => x.id)).toContain('txn:t1');
    adopt(c); expect(c.testing.txns).toEqual([]); expect(spotItems(c)).toEqual(before); adopt(c); expect(spotItems(c).length).toBe(2);
  });
});
describe('the ledger', () => {
  it('reads numbers and dates as they are written in different countries', () => {
    expect([toNumber('1,234.50'), toNumber('(1,200)'), toNumber('RWF 12 500'), toNumber('1.234,50', ','), toNumber('12-'), toNumber('abc'), toNumber('')]).toEqual([1234.5, -1200, 12500, 1234.5, -12, null, null]);
    expect([toDate('2026-03-04'), toDate('04/03/2026'), toDate('03/04/2026', 'mdy'), toDate('4 Mar 2026'), toDate('Mar 4, 2026'), toDate(46085), toDate('31/02/2026'), toDate('x')]).toEqual(['2026-03-04', '2026-03-04', '2026-03-04', '2026-03-04', '2026-03-04', '2026-03-04', '', '']);
  });
  it('finds the headings, leaves out totals and takes the account from the line above', async () => {
    const l = await ledger('Partner X;;;;\nLedger 2026;;;;\nDate;Voucher No;Payee;Description;Amount\n5100 Travel;;;;\n13/01/2026;PV1;Jane;Per diem;1.250,50\n14/01/2026;PV2;Hotel;"Workshop; hall";2.000\nTotal 5100 Travel;;;;3.250,50\n;;;Total;3.250,50\n20/01/2026;PV3;Hotel;Refund;-100\n');
    expect(l.rows.map(r => [r.ref, r.amount, r.date, r.line, r.area])).toEqual([['PV1', 1250.5, '2026-01-13', '5100 Travel', 'travel'], ['PV2', 2000, '2026-01-14', '5100 Travel', 'events']]);
    expect(l.value).toBe(3250.5); expect(l.credits).toEqual({ n: 1, value: 100 }); expect(l.skipped).toBe(3); expect(l.unsureDates).toBe(false);
  });
  it('reads debit and credit, tab and quotes, and turns costs written with a minus', async () => {
    const l = await ledger('Date\tRef\tMemo\tDebit\tCredit\n2026-01-02\t1\t"a ""b"""\t100\t\n2026-01-03\t2\tc\t\t40\n'); expect(l.rows[0]).toMatchObject({ what: 'a "b"', amount: 100 }); expect(l.credits.value).toBe(40);
    const m = await ledger('Date,Payee,Amount\n2026-01-02,A,-5\n2026-01-03,B,-6\n'); expect(m.flipped).toBe(true); expect(m.value).toBe(11);
    expect(readCsv('a,b\n"x\ny",2')).toEqual([['a', 'b'], ['x\ny', '2']]);
  });
  it('reads an Excel file with shared text, empty cells, dates and several sheets', async () => {
    const z = new JSZip(); z.file('xl/workbook.xml', '<workbook><sheets><sheet name="Notes &amp; more" sheetId="1" r:id="rId1"/><sheet name="GL" sheetId="2" r:id="rId2"/></sheets></workbook>');
    z.file('xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Target="/xl/worksheets/sheet2.xml" Id="rId2"/></Relationships>');
    z.file('xl/sharedStrings.xml', '<sst><si><t>Date</t></si><si><r><t>Pay</t></r><r><t>ee</t></r></si><si><t>Amount</t></si><si><t xml:space="preserve">Caf&#233; &amp; Co</t></si></sst>');
    z.file('xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Hello</t></is></c></row></sheetData></worksheet>');
    z.file('xl/worksheets/sheet2.xml', '<worksheet><sheetData><row r="2"><c r="A2" t="s"><v>0</v></c><c r="B2" s="1"/><c r="C2" t="s"><v>1</v></c><c r="D2" t="s"><v>2</v></c></row><row r="3"><c r="A3" s="2"><v>46085</v></c><c r="C3" t="s"><v>3</v></c><c r="D3"><f>1+1</f><v>1250.5</v></c></row></sheetData></worksheet>');
    const s = await openLedger('a.xlsx', await z.generateAsync({ type: 'arraybuffer' })); expect(s.map(x => x.name)).toEqual(['Notes & more', 'GL']); const g = guess(s[1].rows), l = readRows(s[1], g.head, g.map);
    expect(l.rows[0]).toMatchObject({ n: 3, who: 'Café & Co', amount: 1250.5, date: '2026-03-04' });
  });
  it('says what to do with files it cannot read', async () => { for (const [b, w] of [[[0x25, 0x50, 0x44, 0x46], /PDF/], [[0xd0, 0xcf, 0x11], /older Excel/], [[], /empty/], [[0x50, 0x4b, 1, 2], /damaged/]] as [number[], RegExp][]) await expect(openLedger('x', new Uint8Array(b).buffer)).rejects.toThrow(w); });
  const row = (n: number, p: Partial<Row> = {}): Row => ({ n, ref: `R${n}`, date: '2026-03-04', who: `S${n}`, what: 'paper', line: '', amount: 100 + n, area: 'pay', flags: [], weight: 0, ...p });
  it('sees warning signs', () => {
    const r = [row(1, { who: 'A Ltd', amount: 480 }), row(2, { who: 'a  ltd.', amount: 480, date: '2026-03-10' }), row(3, { who: 'B', amount: 480, date: '2026-06-01' }), row(4, { date: '2025-12-01' }), row(5, { date: '2026-03-07' }), row(6, { amount: 50000 }), row(7, { who: 'A Ltd', amount: 480, date: '2026-05-04' })];
    flag(r, { limit: 500, from: '2026-01-01', to: '2026-12-31' }); const f = (i: number) => r[i].flags.join('|');
    expect(f(0)).toMatch(/Same payee.*Several payments.*Just below/); expect(f(1)).toMatch(/Same payee/); expect(f(2)).toBe('Just below the limit for quotes'); expect(f(3)).toBe('Outside the period'); expect(f(4)).toBe('Paid on a weekend'); expect(f(5)).toBe('Round amount'); expect(f(6)).toBe('Just below the limit for quotes'); r[6].area = 'staff'; flag(r, { limit: 500 }); expect(f(6)).toBe('');
  });
  it('sees signs that only show when payments are compared', () => {
    const row = (n: number, who: string, amount: number, p: Partial<Row> = {}): Row => ({ n, ref: `V${n}`, date: `2026-0${1 + n % 6}-${10 + n % 15}`, who, what: 'Hall hire', line: '', amount, area: 'pay', flags: [], weight: 0, ...p });
    const l = [...Array.from({ length: 60 }, (_, i) => row(i + 1, `Shop ${i % 6}`, 100 + i * 3)), row(70, 'Kivu Hotel Ltd', 500), row(71, 'Kivu Hotell', 510), row(72, 'Once Ltd', 9000), row(73, 'Shop 1', 5000), row(74, 'Alpha', 731.4, { date: '2026-03-10' }), row(75, 'Beta', 731.4, { date: '2026-03-12' }), row(76, 'Gamma', 731.4, { date: '2026-03-20' }), row(77, 'Delta', 90, { ref: 'V3' }), row(78, 'Omega', 60, { what: 'Appreciation to officials' })];
    flag(l, { limit: null, from: '2026-01-01', to: '2026-06-30' }); const of = (n: number) => l.find(r => r.n === n)!.flags.join();
    for (const n of [70, 71]) expect(of(n)).toMatch(/almost the same/); expect(of(72)).toMatch(/used once/); expect(of(73)).toMatch(/Ten times/); for (const n of [74, 75, 76]) expect(of(n)).toMatch(/uneven amount/); expect(of(77)).toMatch(/number used again/); expect(of(3)).toMatch(/number used again/); expect(of(78)).toMatch(/favours/);
    expect(l.filter(r => r.n < 61 && r.n !== 3 && /almost|once|Ten|uneven|again|favours/.test(r.flags.join()))).toEqual([]);
  });
  it('tells spellings of one name from different names', () => {
    for (const [a, b] of [['Kivu Hotel Ltd', 'Kivu Hotell'], ['Mugisha Jean', 'Jean Mugisha'], ['ABC Suppliers Ltd', 'ABC Supplier']]) expect(alike(a, b), a).toBe(true);
    for (const [a, b] of [['Shop 1', 'Shop 2'], ['Kivu Hotel', 'KIVU HOTEL'], ['Jean', 'Joan'], ['Hotel Kigali', 'Hotel Huye'], ['Station 10001', 'Station 10002']]) expect(alike(a, b), a).toBe(false);
  });
  it('picks all large ones, covers each kind, and gives the same sample again', () => {
    const r = Array.from({ length: 300 }, (_, i) => row(i + 1, { area: ['pay', 'travel', 'goods', 'staff'][i < 290 ? 0 : i % 4] })); r[5].amount = 9000; r[7].what = 'Sundry, cash'; flag(r, {});
    const a = choose(r, { need: 20, large: 5000, seed: 'x' }); expect(a.length).toBe(20); expect(new Set(a.map(p => p.row)).size).toBe(20); expect(a.find(p => p.row.n === 6)!.basis).toBe('Large amount'); expect(a.find(p => p.row.n === 8)!.basis).toMatch(/^Warning sign: paid in cash; vague/);
    expect(new Set(a.map(p => p.row.area)).size).toBe(4); expect(choose(r, { need: 20, large: 5000, seed: 'x' })).toEqual(a); expect(choose(r, { need: 20, large: 5000, seed: 'y' })).not.toEqual(a); expect(choose(r.slice(0, 3), { need: 20, seed: 'x' }).length).toBe(3);
  });
  it('sorts spending into kinds', () => { for (const [t, k] of [['Net salaries March', 'staff'], ['PAYE March', 'tax'], ['Diesel for RAB 123', 'fuel'], ['Per diem Huye', 'travel'], ['Laptop', 'goods'], ['Office rent', 'shared'], ['Sub-grant to coop', 'forward'], ['Bloom', 'pay']]) expect(areaOf(t), t).toBe(k); });
});
describe('the papers', () => {
  const text = async (b: Uint8Array) => (await (await JSZip.loadAsync(b)).file('word/document.xml')!.async('string')).replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '');
  it('have one page for each kind when blank, and one for each item with a case', async () => {
    const t = await text(await spotDocx()); for (const a of SPOT_AREAS) expect(t).toContain(a.title.replace('&', '&amp;')); const d = demoCase(), x = await text(await spotDocx(d)); expect(x).toContain('PV-2025-203'); expect(x).toContain('☒'); expect(x).toContain('(difference 5)');
  });
  it('the report has the results, and no control ratings for a spot check', async () => {
    const c = spot(); Object.assign(c.testing.items![0], { questioned: 50, note: 'Half was missing.' }); const t = await text(await reportDocx(c)); expect(t).toContain('What the spot check showed'); expect(t).toContain('Half was missing.'); expect(t).not.toContain('Annex C'); expect(t).not.toContain('Internal control: '); expect(t).toContain('did not look at');
    const d = await text(await reportDocx(demoCase())); expect(d).toContain('Annex C'); expect(d).toContain('The hotel charged meals for 40 people');
  });
});
