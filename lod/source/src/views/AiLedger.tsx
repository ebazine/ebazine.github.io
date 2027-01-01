import { useEffect, useMemo, useRef, useState } from 'react';
import type { ViewProps } from '../App';
import { addPatterns, keyOf, LEDGER_SCHEMA, LEDGER_SYSTEM, LEDGER_TASK, pack, readPatterns, type Pattern } from '../ai/ledger';
import { label, modelFor } from '../ai/models';
import { AiError, ask, serviceOf } from '../ai/services';
import { loadAi, saveAi, type AiSettings } from '../ai/settings';
import { unsaved } from '../ai/unsaved';
import { BEAST } from '../engine/library';
import { spotItems } from '../engine/spot';
import { SPOT, SPOT_AREAS } from '../engine/spotAreas';
import { flag } from '../spot/ledger';
import { Area, Btn, Check, EditBtn, Empty, Field, fmtN, Fold, More, Num, Panel, Pill, Select } from '../ui/kit';
import { AiParts, Connect } from './AiHelp';
import { LedgerColumns, LedgerInput, useLedger } from './LedgerFile';

const many = (n: number, one: string, more = `${one}s`) => `${fmtN(n)} ${n === 1 ? one : more}`;
const STRENGTH = { clear: ['Several signs meet', 'bad'], some: ['One clear sign', 'warn'], faint: ['Faint sign', 'neutral'] } as const;
/** Ticked from the start in each pattern: the largest payments. */
const FIRST = 5;

export function AiLedger({ c, up, go }: ViewProps) {
  const [ai, setAi] = useState<AiSettings | null>(loadAi), L = useLedger(), { ledger } = L, pop = c.testing.population, ccy = c.contribution.currency || '';
  const [codes, setCodes] = useState(true), [numbers, setNumbers] = useState(true), [words, setWords] = useState(''), [about, setAbout] = useState(''), [limit, setLimit] = useState<number | null>(null), [ok, setOk] = useState(false);
  const [running, setRunning] = useState(false), [err, setErr] = useState(''), [sum, setSum] = useState(''), [added, setAdded] = useState(''), [found, setFound] = useState<Pattern[]>([]), [on, setOn] = useState<Record<string, boolean>>({}), [off, setOff] = useState<Record<string, boolean>>({});
  const stop = useRef<AbortController | null>(null); useEffect(() => () => stop.current?.abort(), []);
  const open = running || found.length > 0;
  useEffect(() => { unsaved.open = open; const f = (e: BeforeUnloadEvent) => { if (unsaved.open) e.preventDefault(); }; if (open) addEventListener('beforeunload', f); return () => { unsaved.open = false; removeEventListener('beforeunload', f); }; }, [open]);

  const from = pop.from || c.engagement.periodFrom, to = pop.to || c.engagement.periodTo, service = ai && serviceOf(ai.service), model = ai ? modelFor(ai, 'ledger') : '', fresh = () => { setOk(false); setAdded(''); };
  const sent = useMemo(() => { if (!ledger?.rows.length) return null; flag(ledger.rows, { limit, from, to });
    return pack(ledger.rows, { codes, numbers, words: [...words.split(/[\n,;]+/), c.partner.name, c.partner.acronym], about, limit, ccy, country: c.partner.country, period: from && to ? `${from} to ${to}` : '' }); }, [ledger, codes, numbers, words, about, limit, from, to, ccy, c.partner.name, c.partner.acronym, c.partner.country]);
  const has = useMemo(() => new Set(spotItems(c).map(keyOf)), [c]), inList = (r: Pattern['rows'][number]) => has.has(keyOf({ ...r, ref: r.ref || `Row ${r.n}` }));

  const run = async () => { if (!ai || !service || !sent || !ledger) return; const ctl = stop.current = new AbortController(); setRunning(true); setErr(''); setSum(''); setAdded('');
    try { const r = await ask(ai.service, ai.key, model, { system: LEDGER_SYSTEM, documents: sent.text, task: LEDGER_TASK, schema: LEDGER_SCHEMA }, ctl.signal);
      let x; try { x = readPatterns(r.text, sent, ledger.rows, limit); } catch { throw new AiError('The answer did not have the right form. Try again.'); }
      setFound(x.found); setOn({}); setOff(Object.fromEntries(x.found.flatMap(p => [...p.rows].sort((a, b) => b.amount - a.amount).slice(FIRST).map(y => [`${p.id}/${y.n}`, true]))));
      setSum(`${x.found.length ? `${service.name} saw ${many(x.found.length, 'pattern')}.` : `${service.name} saw no pattern worth a look. That does not show that all is well.`}${x.lost ? ` Lod left out ${many(x.lost, 'more', 'more')}, because ${x.lost === 1 ? 'it names' : 'they name'} no payment in the list.` : ''}${r.sent ? ` Used ${fmtN(r.sent)} tokens in and ${fmtN(r.received)} out.` : ''}`); }
    catch (e) { if (ctl.signal.aborted) setSum('Stopped.'); else setErr(e instanceof AiError ? e.message.replace('The documents are too long', 'The list is too long').replace('or use fewer documents', 'or export a shorter period').replace('for this topic', 'for this list').replace('Try fewer topics or another model', 'Try another model').replace('Try this topic again', 'Try again') : 'Something went wrong. Try again.'); }
    setRunning(false); };

  const rowsOf = (p: Pattern) => p.rows.filter(r => !off[`${p.id}/${r.n}`]), chosen = found.filter(p => on[p.id]).map(p => ({ p, rows: rowsOf(p) })).filter(x => x.rows.length), count = new Set(chosen.flatMap(x => x.rows.map(r => r.n))).size;
  const edit = (id: string, x: Partial<Pattern>) => setFound(l => l.map(p => p.id === id ? { ...p, ...x } : p));
  const add = () => { if (!ledger) return; const use = { service: service?.name ?? 'AI', model };
    up(x => { addPatterns(x, chosen, use, { name: L.source, count: ledger.rows.length, value: ledger.value }); }, `${many(count, 'payment')} added to the spot check from ${many(chosen.length, 'pattern')} suggested by AI (${use.service}, ${use.model})`, `${many(count, 'payment')} added`);
    setFound(l => l.filter(p => !chosen.some(y => y.p === p))); setOn({}); setAdded(`${many(count, 'payment')} added to the spot check, with what to look at.`); };

  if (c.status === 'final') return <><h1>AI help</h1><Empty title="This assessment is final">AI help cannot change it.</Empty></>;
  return <div className="ai">
    <h1>AI help</h1>
    <AiParts at="ledger" go={go} />
    <p className="lead">Optional. An AI service reads the list of payments, points out patterns, and says what to look at on the spot. You decide what to check.</p>
    <div className="notice"><b>Only AI help sends anything.</b> The list goes to the service you choose, under your own account with it. Your findings, answers and notes are not sent.</div>

    <Connect task="ledger" ai={ai} disabled={running} set={s => { saveAi(s); setAi(s); setOk(false); }} />

    <Panel title="2. Choose the ledger">
      <p className="soft">The list of costs for the period, in Excel or CSV. It is read here first and is not stored.</p>
      <LedgerInput l={L} disabled={running || found.length > 0} onOpen={fresh} />
      {found.length > 0 && <p className="small soft">Add or discard the patterns below before you choose another file.</p>}
      {L.file && !found.length && <div className="gap"><LedgerColumns l={L} ccy={ccy} onChange={fresh} /></div>}
      {ledger && pop.count !== null && pop.source && pop.count !== ledger.rows.length && <div className="notice gap">Your spot check was picked from {pop.source}, with {many(pop.count, 'payment')}. This file has {many(ledger.rows.length, 'payment')}. Check that it is the right one.</div>}
    </Panel>

    {sent && ledger && <Panel title="3. What the AI should know">
      <div className="grid2"><Field label="Limit for quotes" hint="Helps to find purchases just below it, or split"><Num value={limit} onChange={v => { setLimit(v); fresh(); }} /></Field></div>
      <Field label="About the project (optional)" hint="What it does, where, and when the large activities took place. Do not write about a suspicion, or anything told in confidence."><Area rows={3} value={about} onChange={v => { setAbout(v); fresh(); }} /></Field>
      <div className="stack gap">
        <Check checked={codes} onChange={v => { setCodes(v); fresh(); }} label={<span><b>Replace names of payees with codes.</b> Lod puts the names back in the answer.</span>} />
        <Check checked={numbers} onChange={v => { setNumbers(v); fresh(); }} label={<span>Hide e-mail addresses, phone numbers, account numbers and other long numbers</span>} />
        <Field label="More words to hide" hint="Such as names that stand only in the descriptions. One on each line, or with commas between them."><Area rows={2} value={words} onChange={v => { setWords(v); fresh(); }} /></Field>
        <Fold head={<><b>See what is sent</b><span className="small soft">{sent.rows.length < sent.total ? `${fmtN(sent.rows.length)} of ${fmtN(sent.total)} payments` : `All ${many(sent.total, 'payment')}`}, with totals by month, kind and payee</span></>}>
          <p className="small soft">This is exactly the text about the partner that is sent{sent.text.length > 60_000 ? `. The first part and the last are shown here, of ${fmtN(Math.round(sent.text.length / 1000))} thousand characters` : ''}. Read some descriptions: a name that only stands there may still be visible.</p><pre className="ai-text" tabIndex={0}>{sent.text.length > 60_000 ? `${sent.text.slice(0, 45_000)}\n\n[…]\n\n${sent.text.slice(-15_000)}` : sent.text}</pre></Fold>
      </div>
      {sent.rows.length < sent.total && <div className="notice gap">The list is too long to send whole. Lod sends the payments with warning signs first and then the largest. Totals cover the whole list. For a full look, export a shorter period.</div>}
    </Panel>}

    <Panel title="4. Send and wait">
      {!ai || !sent ? <p className="soft">{!ai ? 'Connect to a service first.' : 'Choose the ledger first.'}</p> : <>
        <p>{many(sent.rows.length, 'payment')} go to <b>{service!.company}</b> ({service!.host}), to be read by <b>{label(model)}</b>, in one request. That is about {fmtN(Math.ceil((sent.text.length + LEDGER_TASK.length + LEDGER_SYSTEM.length) / 3 / 1000) * 1000)} tokens, which {service!.company} charges to your account.</p>
        <Check checked={ok} onChange={setOk} label={<span>I may send this list to {service!.company}. The partner, my employer's rules and the data protection rules allow it.</span>} />
        <div className="row gap"><Btn kind="primary" disabled={!ok || !model || running || found.length > 0} onClick={run}>Send to {service!.name}</Btn>{running && <Btn onClick={() => stop.current?.abort()}>Stop</Btn>}</div></>}
      {running && <p className="gap" role="status">{label(model)} is reading the payments. This can take a few minutes.</p>}
      {err && <div className="notice bad gap" role="alert">{err}</div>}
      {sum && <p className="gap" role="status">{sum}</p>}
      {added && <div className="notice info gap" role="status">{added} <Btn small onClick={() => go('testing', 'items')}>Go to the spot check</Btn></div>}
    </Panel>

    {found.length > 0 && <section className="panel read"><h2>5. Choose what to look at</h2>
      <p className="soft">A pattern is a reason to look. It does not show that something is wrong, and it must not go into a report as a finding. AI also misses things, so keep the large and random payments in your spot check.</p>
      {found.map(p => { const b = BEAST[p.beast], [say, tone] = STRENGTH[p.strength]; return <div key={p.id} className={'pickline' + (on[p.id] ? '' : ' off')}><input type="checkbox" aria-label={`Look at: ${p.title}`} checked={!!on[p.id]} onChange={e => setOn(x => ({ ...x, [p.id]: e.target.checked }))} />
        <Fold head={<><b>{p.title}</b><span className="small"><Pill tone={tone}>{say}</Pill> <span className="soft">{many(p.rows.length, 'payment')}, {fmtN(p.rows.reduce((a, r) => a + r.amount, 0))} {ccy}. {p.why}</span></span></>}><div className="stack">
          {p.odd.length > 0 && <div className="notice">Lod did not find {p.odd.length === 1 ? 'this figure' : 'these figures'} in the list: {p.odd.join('; ')}. The AI may have worked {p.odd.length === 1 ? 'it' : 'them'} out, or be wrong. Check before you rely on it.</div>}
          <dl className="reply"><div><dt>What to look at</dt><dd>{p.look || '–'}</dd></div><div><dt>Papers to ask for</dt><dd>{p.papers || '–'}</dd></div><div><dt>Honest explanation</dt><dd>{p.honest || '–'}</dd></div>
            {b && <div><dt>In the Bestiary</dt><dd><a href="https://ebazine.github.io/bestiary/" target="_blank" rel="noreferrer">{b.name} ↗</a> <small>{b.method}. First test: {b.firstTest.replace(/^./, x => x.toLowerCase())}.</small></dd></div>}</dl>
          <div className="tablewrap picks"><table><thead><tr><th><span className="sr">Pick</span></th><th>Payment</th><th className="num">Amount</th><th>Signs Lod marked</th></tr></thead><tbody>{p.rows.map(r => <tr key={r.n}>
            <td><input type="checkbox" aria-label={`Pick row ${r.n}`} checked={!off[`${p.id}/${r.n}`]} onChange={e => setOff(x => ({ ...x, [`${p.id}/${r.n}`]: !e.target.checked }))} /></td>
            <td>{[r.who, r.what].filter(Boolean).join(', ') || '–'}<small>{[r.date, r.ref, r.line, `row ${r.n}`].filter(Boolean).join(' · ')}{inList(r) && '. Already in your spot check'}</small></td><td className="num">{fmtN(r.amount)}</td><td>{r.flags.join('; ') || '–'}</td></tr>)}</tbody></table></div>
          <div className="grid2"><Field label="Check them as" hint={SPOT[p.area].pick}><Select value={p.area} blank={null} onChange={v => edit(p.id, { area: v })} options={SPOT_AREAS.map(a => ({ value: a.id, label: a.title }))} /></Field></div>
        </div></Fold></div>; })}
      <div className="finish"><EditBtn kind="primary" disabled={!count || running} onClick={add}>Add {many(count, 'payment')} to the spot check</EditBtn><Btn disabled={running} onClick={() => { if (confirm('Discard all patterns that you have not added?')) { setFound([]); setOn({}); setSum(''); } }}>Discard the rest</Btn></div>
      <p className="small soft gap">If a pattern looks like corruption, do not confront anyone and do not tell the partner why you picked a payment. Report it to the donor's investigation function first.</p>
    </section>}
    <More label="What the AI is asked to look for"><p>It is told to work as a forensic accountant does: start from a theory, look for what supports it and what speaks against it, and compare payments with each other. It goes through the known types of fraud in billing, payroll, expenses, payments, goods, corruption and reporting, and compares what it sees with the {Object.keys(LEDGER_SCHEMA.properties.patterns.items.properties.beast.enum).length - 1} patterns of The Bestiary that can leave tracks in payments. For each pattern it must name the payments, give an honest explanation, and say what would settle the matter.</p></More>
  </div>;
}
