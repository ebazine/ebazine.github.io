import { useContext, useMemo, useState } from 'react';
import type { ViewProps } from '../App';
import { PAYROLL_TESTS } from '../engine/defaults';
import { testingStats } from '../engine/modules';
import { uid } from '../engine/newCase';
import { adopt, blankItem, chainOf, gapOf, hasProblem, held, inPractice, isDone, leftOf, nameOf, problemShort, problemText, questions, spotItems, spotLimit, spotStats, suggested } from '../engine/spot';
import { SIGNS, SPOT, SPOT_AREAS, SPOT_GROUPS } from '../engine/spotAreas';
import type { Case, SpotAnswer, SpotItem } from '../engine/types';
import { choose, COL_LABEL, COLS, flag, guess, LedgerError, openLedger, readRows, type Col, type Map_, type Sheet } from '../spot/ledger';
import { Area, Btn, Check, EditBtn, Empty, Field, Fold, fmtN, More, Num, Panel, pct, Pill, Seg, Select, Text, Locked } from '../ui/kit';
import { WordBtn } from './Plan';

const YN = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }];
const yn = (v: string, set: (v: string) => void, aria: string) => <Seg aria={aria} value={v} onChange={x => set((x ?? '') as string)} options={YN} />;
const ANSWERS: { value: SpotAnswer; label: string; title: string }[] = [{ value: 'ok', label: 'Yes', title: 'You saw that it is in order' }, { value: 'bad', label: 'No', title: 'You saw that it is not in order' }, { value: 'none', label: 'Not shown', title: 'The partner could not show it' }, { value: 'na', label: 'Not relevant', title: 'It does not apply to this item' }];
const Link = ({ to = '', children }: { to?: string; children: string }) => <a href={`https://ebazine.github.io/crookbook/${to}`} target="_blank" rel="noreferrer">{children} ↗</a>;
/** Lod looks for a few signs in a list. Crookbook tests the books themselves. */
const Crookbook = () => <Panel title="Go deeper with Crookbook">
  <p>Does the partner keep its books in QuickBooks? Lod looks for a few warning signs in a list of costs. <b>Crookbook</b> reads the books themselves and runs 110 tests, for example for double invoices, suppliers linked to staff, split purchases, and entries that were changed or deleted. It also compares the books with the bank statement and the donor report.</p>
  <p>Crookbook is a separate program for Windows. Take what it finds back here: add each payment as an item, and go and look at the real thing.</p>
  <p className="row"><Link>Open Crookbook</Link><Link to="#tests">See the 110 tests</Link><Link to="guide.html">Guide</Link></p>
</Panel>;
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

export function SpotCheck(p: ViewProps) {
  const { c, go, sub } = p, items = spotItems(c), s = spotStats(c);
  const it = sub ? items.find(x => x.id === sub) : undefined;
  if (it) return <Item key={it.id} {...p} it={it} items={items} />;
  if (sub && SPOT[sub]) return <AreaPage {...p} items={items.filter(x => x.area === sub)} />;
  const tab = sub === 'pick' || sub === 'counts' || sub === 'shows' ? sub : sub === 'items' || items.length ? 'items' : 'pick';
  return <>
    <h1>Spot check</h1>
    <p className="lead">Follow the money to the real thing: the invoice, the goods, the person, the workshop. Pick a payment, go and look, and write down what you saw.</p>
    <Seg aria="Part of the spot check" value={tab} allowClear={false} onChange={v => go('testing', String(v))} options={[{ value: 'pick', label: '1. Choose' }, { value: 'items', label: `2. Check (${s.complete}/${s.entered})` }, { value: 'counts', label: '3. Cash, assets and payroll' }, { value: 'shows', label: '4. What it shows' }]} />
    <div style={{ height: 18 }} />
    {tab === 'pick' ? <Choose {...p} /> : tab === 'items' ? <Items {...p} items={items} /> : tab === 'counts' ? <Counts {...p} /> : <Shows {...p} />}
  </>;
}

// ── 1. Choose ─────────────────────────────────────────────────────────
function Choose({ c, up, go }: ViewProps) {
  const pop = c.testing.population, s = spotStats(c), ccy = c.contribution.currency || '', locked = useContext(Locked);
  const ps = (f: keyof typeof pop) => (v: unknown) => up(x => { (x.testing.population as Record<string, unknown>)[f] = v; });
  const [file, setFile] = useState<{ name: string; sheets: Sheet[] } | null>(null), [at, setAt] = useState(0), [map, setMap] = useState<Map_>({}), [head, setHead] = useState(0), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const [limit, setLimit] = useState<number | null>(null), [off, setOff] = useState<number[]>([]), [count, setCount] = useState<number | null>(null);
  const use = (sheets: Sheet[], i: number) => { const g = guess(sheets[i].rows); setAt(i); setHead(Math.max(0, g.head)); setMap(g.map); setOff([]); };
  const open = async (f: File) => { setErr(''); setBusy(true); setFile(null);
    try { const sheets = await openLedger(f.name, await f.arrayBuffer()), score = sheets.map(x => Object.keys(guess(x.rows).map).length); setFile({ name: f.name, sheets }); use(sheets, score.indexOf(Math.max(...score))); }
    catch (e) { setErr(e instanceof LedgerError ? e.message : 'Lod could not read this file. Save it as CSV and try again.'); }
    setBusy(false); };
  const from = pop.from || c.engagement.periodFrom, to = pop.to || c.engagement.periodTo;
  const ledger = useMemo(() => file && (map.amount !== undefined || map.debit !== undefined) ? readRows(file.sheets[at], head, map) : null, [file, at, head, map]);
  const seed = pop.seed || c.engagement.date, need = count ?? c.method.sampleSizes[s.level ?? 'Medium'] ?? 25;
  const picks = useMemo(() => { if (!ledger) return []; flag(ledger.rows, { limit, from, to }); return choose(ledger.rows, { need, large: pop.materiality, seed }); }, [ledger, limit, from, to, need, pop.materiality, seed]);
  const has = new Set(spotItems(c).map(x => `${x.ref}|${x.date}|${x.amount}`)), fresh = picks.filter(x => !off.includes(x.row.n) && !has.has(`${x.row.ref}|${x.row.date}|${x.row.amount}`));
  const signs = ledger ? Object.entries(ledger.rows.flatMap(r => r.flags).reduce((a, f) => ({ ...a, [f]: (a[f] ?? 0) + 1 }), {} as Record<string, number>)).sort((a, b) => b[1] - a[1]) : [];
  const add = () => { if (!ledger || !file) return; up(x => { const l = adopt(x);
    for (const { row: r, basis } of fresh) l.push(blankItem(uid('s-'), r.area, { ref: r.ref || `Row ${r.n}`, date: r.date, who: r.who, what: r.what, line: r.line, amount: r.amount, basis }));
    const q = x.testing.population; q.count = ledger.rows.length; q.value = Math.round(ledger.value * 100) / 100; q.source = `${file.name}${file.sheets.length > 1 ? `, sheet ${file.sheets[at].name}` : ''}`; q.seed = seed; q.from ||= from; q.to ||= to;
    q.method = [pop.materiality ? `All payments of ${fmtN(pop.materiality)} or more.` : '', `Payments with most warning signs, up to a third of ${need}.`, 'One from each kind of spending, and the rest at random.'].filter(Boolean).join(' ');
  }, `${fresh.length} payments picked from ${file.name}`); setFile(null); go('testing', 'items'); };
  return <>
    <Panel title="Pick from the ledger">
      <p>Ask the partner for the list of costs for the period, in Excel or CSV and straight from the accounting system. Lod looks for warning signs and suggests what to check. The file is read here in your browser and is not stored. Only the payments you pick are kept.</p>
      {!locked && <input className="file" type="file" aria-label="Ledger file" accept=".xlsx,.xlsm,.csv,.txt,.tsv" onChange={e => { const f = e.target.files?.[0]; if (f) open(f); e.target.value = ''; }} />}
      {busy && <p role="status">Reading the file…</p>}{err && <div className="notice bad gap" role="alert">{err}</div>}
      {file && <div className="gap">
        <h3>{file.name}</h3>
        <div className="grid4">
          {file.sheets.length > 1 && <Field label="Sheet"><Select value={String(at)} blank={null} onChange={v => use(file.sheets, Number(v))} options={file.sheets.map((x, i) => ({ value: String(i), label: x.name }))} /></Field>}
          <Field label="Row with the headings"><Num value={head + 1} onChange={v => setHead(Math.max(0, (v ?? 1) - 1))} /></Field>
          {COLS.map(k => <Field key={k} label={COL_LABEL[k]}><Select value={map[k] === undefined ? '' : String(map[k])} blank="Not in the file" bad={k === 'amount' && map.amount === undefined && map.debit === undefined} onChange={v => setMap(m => { const n = { ...m }; if (v === '') delete n[k]; else n[k as Col] = Number(v); return n; })}
            options={Array.from({ length: Math.max(...file.sheets[at].rows.slice(0, 60).map(r => r.length)) }, (_, i) => ({ value: String(i), label: `${i + 1}. ${String(file.sheets[at].rows[head]?.[i] ?? 'no heading').slice(0, 40)}` }))} /></Field>)}
        </div>
        {!ledger ? <div className="notice gap">Say which column holds the amount.</div> : !ledger.rows.length ? <div className="notice bad gap">No payments were found with these columns. Check the row with the headings, the date and the amount.</div> : <>
          <div className="tiles gap"><div className="tile"><span className="v">{fmtN(ledger.rows.length)}</span><span className="l">Payments</span></div><div className="tile"><span className="v">{fmtN(ledger.value)}</span><span className="l">Total {ccy}</span></div>
            <div className="tile"><span className="v">{fmtN(ledger.credits.n)}</span><span className="l">Corrections and refunds, {fmtN(ledger.credits.value)}</span></div><div className="tile"><span className="v">{fmtN(ledger.skipped)}</span><span className="l">Rows left out: totals, headings, no date or amount</span></div></div>
          <p><b>Compare the total with the financial report before you go on.</b> If they differ, something is missing from the list, or it holds more than the costs.{ledger.flipped && ' Costs are written with a minus sign in this file, so Lod turned the signs around.'}{ledger.unsureDates && ' Dates such as 03/04 can be read in two ways. Lod reads the day first.'}</p>
          <div className="grid4">
            <Field label="Always check amounts from" hint="Every payment this large"><Num value={pop.materiality} onChange={ps('materiality')} /></Field><Field label="Limit for quotes" hint="Finds purchases just below it, or split"><Num value={limit} onChange={setLimit} /></Field>
            <Field label="How many to check" hint={s.level ? `Suggested for ${s.level.toLowerCase()} context risk` : 'Suggested when the context risk is not set'}><Num value={need} onChange={v => setCount(v === null ? null : Math.max(1, Math.min(500, Math.round(v))))} /></Field><Field label="Text for the random draw" hint="The same text gives the same draw"><Text value={pop.seed} placeholder={c.engagement.date} onChange={ps('seed')} /></Field>
          </div>
          {signs.length > 0 && <More label={`Warning signs in the whole list (${signs.length} kinds)`}><ul>{signs.map(([f, n]) => <li key={f}>{f}: {fmtN(n)}</li>)}</ul><p className="small soft">They say where to look first. They do not show that something is wrong. For QuickBooks files, <Link>Crookbook</Link> tests the books much further.</p></More>}
          <h3>Suggested ({picks.length})</h3>
          {picks.length > need && <p className="small">There are more large payments than the number you asked for. All of them are included.</p>}
          <div className="tablewrap picks"><table><thead><tr><th></th><th>Payment</th><th className="num">Amount</th><th>Kind</th><th>Why</th></tr></thead><tbody>{picks.map(({ row: r, basis }) => <tr key={r.n}>
            <td><input type="checkbox" aria-label={`Pick row ${r.n}`} checked={!off.includes(r.n)} onChange={e => setOff(o => e.target.checked ? o.filter(x => x !== r.n) : [...o, r.n])} /></td>
            <td>{[r.who, r.what].filter(Boolean).join(', ') || '–'}<small>{[r.date, r.ref, r.line].filter(Boolean).join(' · ')}</small></td><td className="num">{fmtN(r.amount)}</td><td>{SPOT[r.area].title}</td><td>{basis}</td></tr>)}</tbody></table></div>
          <div className="row gap"><EditBtn kind="primary" disabled={!fresh.length} onClick={add}>{`Add ${many(fresh.length, 'payment')} to check`}</EditBtn><Btn onClick={() => setFile(null)}>Close the file</Btn>{picks.length - off.length > fresh.length && <span className="small soft">{picks.length - off.length - fresh.length} already in your list</span>}</div>
        </>}
      </div>}
    </Panel>
    <Crookbook />
    <Panel title="What you pick from">
      <p className="soft">Filled in from the ledger, or by hand if you only have it on paper. The report shows it.</p>
      <div className="grid3">
        <Field label="Number of payments in the period"><Num value={pop.count} onChange={ps('count')} /></Field><Field label={`Total value${ccy && ` (${ccy})`}`}><Num value={pop.value} onChange={ps('value')} /></Field><Field label="Source" hint="File name or ledger extract"><Text value={pop.source} onChange={ps('source')} /></Field>
        <Field label="Period from"><Text type="date" value={pop.from} onChange={ps('from')} /></Field><Field label="to"><Text type="date" value={pop.to} onChange={ps('to')} /></Field>
        <Field label="Does the total match the financial report?"><Seg aria="Does the total match the financial report" value={pop.complete} onChange={v => ps('complete')(v ?? '')} options={YN} /></Field>
        <Field label="How did you choose?" wide><Area rows={2} value={pop.method} onChange={ps('method')} /></Field>
      </div>
    </Panel>
    <div className="row"><Btn onClick={() => go('testing', 'items')}>Pick by hand instead</Btn></div>
  </>;
}

// ── 2. Check ──────────────────────────────────────────────────────────
const Line = ({ it, go, area }: { it: SpotItem; go: ViewProps['go']; area?: boolean }) => { const left = leftOf(it); return <li><button onClick={() => go('testing', it.id)}><span>{nameOf(it)}<small>{[area && SPOT[it.area].title, it.date, it.amount !== null && fmtN(it.amount), it.basis].filter(Boolean).join(' · ')}</small></span>
  {hasProblem(it) ? <Pill tone="bad">{problemShort(it).replace(/^./, x => x.toUpperCase())}</Pill> : null}{left.length ? <span className="soft small nowrap">{Object.keys(it.checks).length ? left[0].replace(/^./, x => x.toUpperCase()) : 'Not started'}</span> : !hasProblem(it) && <Pill tone="good">In order</Pill>}</button></li>; };
const newItem = (up: ViewProps['up'], go: ViewProps['go'], area: string, p: Partial<SpotItem> = {}) => { const id = uid('s-'); up(x => { adopt(x).push(blankItem(id, area, p)); }); go('testing', id); };

function Items({ c, go, items }: ViewProps & { items: SpotItem[] }) {
  const [open, setOpen] = useState(false), s = spotStats(c), list = items.filter(x => !open || !isDone(x)), next = items.find(x => !isDone(x));
  return <>
    {items.length > 0 && <Panel title="Your items" right={<WordBtn kind="spot" c={c} label="Working papers (Word)" />}>
      <div className="row toolbar"><span><b>{s.complete}</b> of {s.entered} finished</span>{s.incomplete > 0 && s.complete > 0 && <Check checked={open} onChange={setOpen} label="Only those not finished" />}{next && <Btn kind="primary" onClick={() => go('testing', next.id)}>Check the next one</Btn>}</div>
      <ul className="lines">{list.map(x => <Line key={x.id} it={x} go={go} area />)}</ul>
    </Panel>}
    <h2>Add an item</h2><p className="soft">Choose what you want to look at. A good spot check covers several kinds, not only invoices.</p>
    {SPOT_GROUPS.map(g => <section key={g}><h3>{g}</h3><div className="topics two">{SPOT_AREAS.filter(a => a.group === g).map(a => { const x = s.areas.find(y => y.area === a)!; return <button key={a.id} className="topic" onClick={() => go('testing', a.id)}><b>{a.title}</b><span className="soft">{x.picked ? `${x.done} of ${x.picked} finished${x.problems ? `, ${x.problems} with problems` : ''}` : 'Not looked at'}</span></button>; })}</div></section>)}
  </>;
}
function AreaPage({ up, go, sub, items }: ViewProps & { items: SpotItem[] }) {
  const a = SPOT[sub!];
  return <>
    <div className="crumb"><button className="link" onClick={() => go('testing', 'items')}>← All items</button><span className="soft">{a.group}</span></div>
    <h1>{a.title}</h1>
    <Panel title="What to pick"><p>{a.pick}</p>{a.count && <p>Then compare two figures: <b>{lower(a.count.a)}</b>, and <b>{lower(a.count.b)}</b>.</p>}
      <EditBtn kind="primary" onClick={() => newItem(up, go, a.id)}>{`Add a ${a.one}`.replace(/ a ([aeio])/, ' an $1')}</EditBtn></Panel>
    {items.length > 0 ? <Panel title={`Picked (${items.length})`}><ul className="lines">{items.map(x => <Line key={x.id} it={x} go={go} />)}</ul></Panel> : null}
    <Panel title="What you will check"><ol className="looks">{a.qs.map(q => <li key={q.key}><b>{q.q}</b><span className="soft">{q.look}</span></li>)}</ol></Panel>
  </>;
}
const lower = (s: string) => s.replace(/^[A-Z](?=[a-z])/, x => x.toLowerCase());

function Item({ c, up, go, it, items }: ViewProps & { it: SpotItem; items: SpotItem[] }) {
  const a = SPOT[it.area], ccy = c.contribution.currency || '', set = (p: Partial<SpotItem>) => up(x => { const y = adopt(x).find(z => z.id === it.id); if (y) Object.assign(y, p); });
  const qs = questions(it), left = leftOf(it), bad = hasProblem(it), g = gapOf(it), sug = suggested(it), chain = chainOf(items, it), signs = a.signs ?? SIGNS;
  const others = items.filter(x => x.id !== it.id && !isDone(x)), next = others.find(x => items.indexOf(x) > items.indexOf(it)) ?? others[0], over = it.questioned !== null && it.amount !== null && it.questioned > it.amount;
  const flagged = c.exceptions[it.id]?.disposition;
  const follow = (area: string) => newItem(up, go, area, { from: it.id, ref: it.ref, date: it.date, who: it.who, what: it.what, line: it.line, amount: SPOT[area].money ? it.amount : null, basis: `Followed from ${a.title.toLowerCase()}` });
  return <>
    <div className="crumb"><button className="link" onClick={() => go('testing', 'items')}>← All items</button><span className="soft">{a.title}, {items.indexOf(it) + 1} of {items.length}</span></div>
    <h1>{nameOf(it)}</h1>
    {it.basis && <p className="soft">Picked because: {lower(it.basis)}</p>}
    <Panel title="The item">
      <div className="grid3">
        <Field label="Voucher or reference"><Text value={it.ref} onChange={v => set({ ref: v })} /></Field><Field label="Date"><Text type="date" value={it.date} onChange={v => set({ date: v })} /></Field><Field label={`Amount${ccy && ` (${ccy})`}`}><Num value={it.amount} onChange={v => set({ amount: v })} /></Field>
        <Field label={a.who}><Text value={it.who} onChange={v => set({ who: v })} /></Field><Field label={a.what}><Text value={it.what} onChange={v => set({ what: v })} /></Field><Field label="Budget line"><Text value={it.line} onChange={v => set({ line: v })} /></Field>
        {!it.old && <Field label="Kind of item"><Select value={it.area} blank={null} onChange={v => { if (!Object.keys(it.checks).length || confirm('The answers to the checks belong to the kind you chose first, and will be removed. Change the kind?')) set({ area: v, checks: {}, signs: [], a: null, b: null }); }} options={SPOT_AREAS.map(x => ({ value: x.id, label: x.title }))} /></Field>}
      </div>
    </Panel>
    {a.count && <Panel title="Two figures to compare">
      <div className="grid3"><Field label={a.count.a}><Num value={it.a} onChange={v => set({ a: v })} /></Field><Field label={a.count.b}><Num value={it.b} onChange={v => set({ b: v })} /></Field>
        <div className="field"><span>Difference</span><p style={{ margin: '8px 0 0' }}>{g === null ? <span className="soft">Fill in both figures</span> : g ? <Pill tone="bad">{fmtN(g, g % 1 ? 2 : 0)}</Pill> : <Pill tone="good">They agree</Pill>}</p></div></div>
    </Panel>}
    <h2>Look at the real thing</h2>
    <ol className="deepq spotq">{qs.map(q => <li key={q.key}><h3>{q.q}</h3><p className="soft">{q.look}</p><Seg aria={q.q} value={it.checks[q.key] ?? ''} options={ANSWERS} onChange={v => up(x => { const y = adopt(x).find(z => z.id === it.id); if (!y) return; if (v) y.checks[q.key] = v as SpotAnswer; else delete y.checks[q.key]; })} /></li>)}</ol>
    <Panel title="What you saw">
      <div className="stack">
        <Field label="Note" hint="Facts: what you looked at, where, and what you saw. Do not name anyone who told you something in confidence."><Area value={it.note} rows={3} bad={!it.old && bad && !it.note.trim()} onChange={v => set({ note: v })} /></Field>
        <div className="grid2"><Field label="Where the proof is" hint="Such as binder 4, voucher 118, page 2, or photo 12"><Text value={it.place} onChange={v => set({ place: v })} /></Field>
          <Field label={`Amount you question${ccy && ` (${ccy})`}`} hint={over ? 'This is more than the amount of the item.' : 'What the project should perhaps not have paid'}><Num value={it.questioned} onChange={v => set({ questioned: v })} /></Field></div>
        {sug !== null && it.questioned !== sug && <p className="small" style={{ margin: 0 }}>The difference stands for about <b>{fmtN(sug, sug % 1 ? 2 : 0)}</b>. <EditBtn small onClick={() => set({ questioned: sug })}>Use this amount</EditBtn></p>}
      </div>
      <h3>Warning signs</h3>
      <div className="grid2 signs">{signs.map(x => <Check key={x} checked={it.signs.includes(x)} onChange={v => set({ signs: v ? [...it.signs, x] : it.signs.filter(y => y !== x) })} label={x} />)}</div>
      {it.signs.length > 0 && <p className="small soft gap">A sign is not proof. If you suspect corruption, do not confront anyone. Report it to the donor’s investigation function first.</p>}
    </Panel>
    <Panel title="Follow the same spending further">
      <p className="soft">One payment often needs more than one look: the invoice, how the supplier was chosen, and the goods themselves. The amount is counted once.</p>
      {chain.length > 1 && <ul className="lines">{chain.filter(x => x.id !== it.id).map(x => <Line key={x.id} it={x} go={go} area />)}</ul>}
      <div className="row">{a.next.filter(n => !chain.some(x => x.area === n)).map(n => <EditBtn key={n} onClick={() => follow(n)}>{SPOT[n].title}</EditBtn>)}</div>
    </Panel>
    {bad && <div className="notice"><b>This is a red flag now.</b> {flagged ? 'You have decided what it means.' : 'Say what it means under Decide what to do. You can turn it into a finding there.'} <button className="link" onClick={() => go('exceptions')}>Go to red flags</button></div>}
    <div className="row onward"><span className="soft">{left.length ? `Not finished: ${left.join(', ')}` : 'Finished'}</span>{next ? <Btn kind="primary" onClick={() => go('testing', next.id)}>Next item →</Btn> : <Btn kind="primary" onClick={() => go('testing', 'shows')}>See what it shows →</Btn>}
      <EditBtn kind="danger" onClick={() => { up(x => { x.testing.items = adopt(x).filter(y => y.id !== it.id).map(y => y.from === it.id ? { ...y, from: it.from } : y); delete x.exceptions[it.id]; }, `Spot check item removed: ${nameOf(it)}`, 'Item removed'); go('testing', 'items'); }}>Remove</EditBtn></div>
  </>;
}

// ── 3. Cash, assets and payroll ───────────────────────────────────────
function Counts({ c, up }: ViewProps) {
  const st = testingStats(c);
  return <>
    <p className="soft">Counts and tests of whole lists, next to the single items.</p>
    <Panel title="Count the cash, without warning">
      <div className="scroll"><table><thead><tr><th>Place</th><th>Date</th><th>Who keeps it</th><th>Counted by</th><th className="num">In the cash book</th><th className="num">Counted</th><th className="num">Receipts not yet booked</th><th>Result</th><th></th></tr></thead><tbody>
        {c.testing.cash.map((k, i) => { const s = (f: string) => (v: unknown) => up(x => { (x.testing.cash[i] as unknown as Record<string, unknown>)[f] = v; }); const r = st.cash.find(y => y.x.id === k.id); return <tr key={k.id}>
          <td><Text aria="Place" value={k.location} onChange={s('location')} /></td><td><Text type="date" aria="Date" value={k.date} onChange={s('date')} /></td><td><Text aria="Who keeps it" value={k.custodian} onChange={s('custodian')} /></td><td><Text aria="Counted by" value={k.counter} onChange={s('counter')} /></td>
          <td><Num aria="In the cash book" value={k.book} onChange={s('book')} /></td><td><Num aria="Counted" value={k.cash} onChange={s('cash')} /></td><td><Num aria="Receipts not yet booked" value={k.vouchers} onChange={s('vouchers')} /></td>
          <td>{r ? <Pill tone={r.flag === 'OK' ? 'good' : 'bad'}>{r.flag} {fmtN(r.diff)}</Pill> : '–'}</td><td><EditBtn small onClick={() => up(x => { x.testing.cash.splice(i, 1); }, undefined, 'Cash count removed')}>Remove</EditBtn></td></tr>; })}
      </tbody></table></div>
      <div className="gap"><EditBtn onClick={() => up(x => { x.testing.cash.push({ id: uid('k'), location: '', date: '', custodian: '', counter: '', book: null, cash: null, vouchers: null }); })}>Add a count</EditBtn></div>
      <p className="small soft gap">A difference above 1% of the cash book is high, and above 5% critical. The person who keeps the cash is there, counts it in front of you and signs the result.</p>
    </Panel>
    <Panel title="Assets, from the register to the thing and back">
      <p className="soft">Find five from the register, and look up five that you see. Use “Goods, equipment and works” for things you follow from an invoice.</p>
      <div className="scroll"><table><thead><tr><th>Tag</th><th>What it is</th><th>Place in the register</th><th>Found at</th><th>Paid by the donor?</th><th>Match?</th><th>Note</th><th></th></tr></thead><tbody>
        {c.testing.assets.map((a, i) => { const s = (f: string) => (v: unknown) => up(x => { (x.testing.assets[i] as unknown as Record<string, unknown>)[f] = v; }); return <tr key={a.id}>
          <td><Text aria="Tag" value={a.tag} onChange={s('tag')} /></td><td><Text aria="What it is" value={a.description} onChange={s('description')} /></td><td><Text aria="Place in the register" value={a.registerLocation} onChange={s('registerLocation')} /></td><td><Text aria="Found at" value={a.foundLocation} onChange={s('foundLocation')} /></td>
          <td>{yn(a.donor, s('donor'), 'Paid by the donor')}</td><td>{yn(a.match, s('match'), 'Match')}</td><td><Text aria="Note" value={a.note} onChange={s('note')} /></td><td><EditBtn small onClick={() => up(x => { x.testing.assets.splice(i, 1); }, undefined, 'Asset removed')}>Remove</EditBtn></td></tr>; })}
      </tbody></table></div>
      <div className="gap"><EditBtn onClick={() => up(x => { x.testing.assets.push({ id: uid('as'), tag: '', description: '', registerLocation: '', foundLocation: '', donor: '', match: '', note: '' }); })}>Add an asset</EditBtn></div>
    </Panel>
    <Panel title="Tests of the whole payroll">
      <p className="soft">Run these on the full payroll and the staff list, in Excel. Single people are checked under “Salaries and staff”.</p>
      <div className="scroll"><table><tbody>{PAYROLL_TESTS.map((p, i) => { const v = c.testing.payroll[i] ?? { done: '', result: '' }; return <tr key={i}><td>{p}</td>
        <td><Seg aria={p} value={v.done} onChange={x => up(y => { y.testing.payroll[i] = { ...v, done: (x ?? '') as string }; })} options={[{ value: 'clean', label: 'Nothing found' }, { value: 'exception', label: 'Something found' }, { value: 'notdone', label: 'Not done' }]} /></td>
        <td><Text aria={`Result: ${p}`} value={v.result} onChange={x => up(y => { y.testing.payroll[i] = { ...v, result: x }; })} /></td></tr>; })}</tbody></table></div>
    </Panel>
  </>;
}

// ── 4. What it shows ──────────────────────────────────────────────────
/** By area: shared with the report. */
export function SpotTable({ c, go }: { c: Case; go?: ViewProps['go'] }) {
  const s = spotStats(c);
  return <table><thead><tr><th>Area</th><th className="num">Checked</th><th className="num">With problems</th><th className="num">Amount checked</th><th className="num">Questioned</th></tr></thead><tbody>
    {s.areas.filter(a => a.picked).map(a => <tr key={a.area.id}><td>{go ? <button className="link" onClick={() => go('testing', a.area.id)}>{a.area.title}</button> : a.area.title}</td><td className="num">{a.done} of {a.picked}</td><td className="num">{a.problems}</td><td className="num">{a.area.money ? fmtN(a.value) : '–'}</td><td className="num">{fmtN(a.questioned)}</td></tr>)}</tbody></table>;
}
export function SpotProblems({ c, go }: { c: Case; go?: ViewProps['go'] }) {
  const l = spotStats(c).items.filter(hasProblem); if (!l.length) return <p>No problems in the items.</p>;
  return <table><thead><tr><th>Item</th><th>What was seen</th><th className="num">Questioned</th></tr></thead><tbody>{l.map(x => <tr key={x.id}><td>{go ? <button className="link" onClick={() => go('testing', x.id)}>{nameOf(x)}</button> : nameOf(x)}<br /><span className="soft small">{SPOT[x.area].title}{x.place && ` · ${x.place}`}</span></td><td>{problemText(x)}</td><td className="num">{x.questioned ? fmtN(x.questioned) : '–'}</td></tr>)}</tbody></table>;
}
function Shows({ c, go }: ViewProps) {
  const s = spotStats(c), ccy = c.contribution.currency || '', pr = inPractice(c), [all, setAll] = useState(false), not = s.areas.filter(a => !a.picked), weak = pr.filter(p => p.bad + p.none), shown = all ? pr : weak;
  if (!s.entered) return <Empty title="Nothing checked yet">Choose items first. The results appear here as you work.</Empty>;
  return <>
    <div className="tiles">
      <div className="tile"><span className="v">{s.tested} of {s.need}</span><span className="l">Payments checked, of the number suggested</span></div>
      <div className="tile"><span className="v">{fmtN(s.value)}</span><span className="l">{ccy} checked{s.coverage !== null && `, ${pct(s.coverage)} of the spending`}</span></div>
      <div className="tile"><span className="v">{s.problems}</span><span className="l">With problems{s.rate !== null && `, ${pct(s.rate)} of those finished`}</span></div>
      <div className="tile"><span className="v">{fmtN(s.questioned)}</span><span className="l">{ccy} questioned{s.share !== null && `, ${pct(s.share, 1)} of what was checked`}</span></div>
    </div>
    <Panel title="By area"><div className="scroll"><SpotTable c={c} go={go} /></div>
      {not.length > 0 && <p className="small soft gap"><b>Not looked at:</b> {not.map(a => a.area.title.toLowerCase()).join('; ')}. The report says so.</p>}
      <p className="small soft">You picked some items because they were large or looked risky, so the share of errors cannot be carried over to all spending.{c.engagement.type === 'spot' && ` From ${spotLimit(c)}% questioned, the result is unsatisfactory. You can change this under Method settings.`}</p></Panel>
    <Panel title="Problems"><div className="scroll"><SpotProblems c={c} go={go} /></div></Panel>
    <Panel title="Do the rules work in practice?" right={weak.length < pr.length ? <Check checked={all} onChange={setAll} label="Show all" /> : undefined}>
      <p className="soft">Each check also shows if one of the partner’s controls was followed. This is what actually happened in the items, whatever the manuals say.</p>
      {!shown.length ? <p>Every control held in the items you have checked.</p> : <ul className="lines">{shown.map(p => <li key={p.id}><button onClick={() => go(c.engagement.type === 'spot' ? 'testing' : 'controls', c.engagement.type === 'spot' ? p.items[0]?.it.id ?? 'items' : p.id)}><span>{p.title}<small>{held(p).replace(/^./, x => x.toUpperCase())}{p.none ? `, not shown in ${p.none}` : ''}{p.clash ? `. You rated how it works in practice as ${p.oe}: look again` : ''}</small></span>{p.bad + p.none ? <Pill tone={p.clash ? 'bad' : 'warn'}>{p.clash ? 'Does not fit the rating' : `${p.bad + p.none} not followed`}</Pill> : <Pill tone="good">Followed</Pill>}</button></li>)}</ul>}
    </Panel>
  </>;
}
