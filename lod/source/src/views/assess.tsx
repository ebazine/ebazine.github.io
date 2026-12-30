import { useState } from 'react';
import type { ViewProps } from '../App';
import { contextResult } from '../engine/assess';
import { COST_TYPES, ELIGIBILITY, engType, FIN_INPUTS, ML_CATEGORIES, MUSTS, PAYROLL_TESTS, PROC_ATTRS, PROC_INDICATORS, RECURRENCE, TXN_ATTRS, ACTION_STATUS } from '../engine/defaults';
import { BEAST } from '../engine/library';
import { auditAlerts, corruptionMap, COVERAGE_LABEL, deliveryCheck, finIndicators, forwardingTree, sampleNumbers, testingStats, type Coverage } from '../engine/modules';
import { exceptionDone } from '../engine/decide';
import { uid } from '../engine/newCase';
import { tools } from '../engine/steps';
import type { Case, Recipient, Txn } from '../engine/types';
import { Area, EditBtn, Empty, Field, Fold, fmtN, More, Num, Panel, pct, Pill, Rate, Seg, Select, Text } from '../ui/kit';
import { BeastImg } from './Controls';
import { AuditUpload } from './AuditUpload';

const YN = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }];
const yn = (v: string, set: (v: string) => void, aria: string) => <Seg aria={aria} value={v} onChange={x => set((x ?? '') as string)} options={YN} />;

// ── Extra checks ──────────────────────────────────────────────────────
export function Checks({ c, ev, go }: ViewProps) {
  const list = tools(c), flags = (v: string) => ev.exceptions.filter(e => e.view === v && !exceptionDone(c, e)).length;
  const card = (t: (typeof list)[number]) => { const n = flags(t.view), miss = ev.checks.find(x => !x.ok && x.view === t.view); return <button key={t.view} className="topic" onClick={() => go(t.view)}><b>{t.label}</b><span className="soft">{t.about}</span>{miss ? <Pill tone="warn">{miss.label}: not done</Pill> : n > 0 && <Pill tone="warn">{n} red {n === 1 ? 'flag' : 'flags'} to decide on</Pill>}</button>; };
  const rest = list.filter(t => !t.fits);
  return <><h1>Extra checks</h1>
    <p className="lead">Closer looks at the places where money goes missing. Use the ones that fit. What they find turns up as red flags in the next step.</p>
    <div className="topics two">{list.filter(t => t.fits).map(card)}</div>
    {rest.length > 0 && <More label={`Less relevant here (${rest.length})`}><div className="topics two">{rest.map(card)}</div></More>}</>;
}

// ── Forwarding ────────────────────────────────────────────────────────
export function Forwarding({ c, up }: ViewProps) {
  const t = forwardingTree(c), ccy = c.contribution.currency || '';
  const order: typeof t.nodes = [];
  const walk = (pid: string) => t.nodes.filter(n => n.r.parentId === pid).forEach(n => { if (order.includes(n)) return; order.push(n); if (!n.cycle) walk(n.r.id); });
  walk(''); t.nodes.filter(n => !order.includes(n)).forEach(n => order.push(n));
  const set = (i: number, f: keyof Recipient) => (v: unknown) => up(x => { (x.forwarding[i] as unknown as Record<string, unknown>)[f] = v; });
  const blank = (parentId: string): Recipient => ({ id: uid('fw'), parentId, name: '', legalForm: '', country: '', relationship: '', sameEntity: '', commonStructure: '', procurementPayment: '', planned: null, transferred: null, liquidated: null, fee: null, conditions: '', dueDiligence: '', ddDate: '', screened: '', audit: '', auditReceived: '', risk: '', openFindings: '', nextMonitoring: '' });
  const add = (parent: string) => up(x => { x.forwarding.push(blank(parent)); });
  return <>
    <div className="spread"><h1>Forwarding of funds</h1><EditBtn kind="primary" onClick={() => add('')}>Add a recipient</EditBtn></div>
    <p className="lead">List everyone who receives money from the partner, and everyone they pass it on to. Three questions decide whether it counts as forwarding, which needs the donor's approval.</p>
    {t.mismatch && <div className="notice bad">{t.mismatch}. Correct one of them.</div>}
    {t.count > 0 && <div className="facts"><div className="fact"><span>Forwarded by the partner</span><b>{fmtN(t.firstPlanned)} {ccy} ({pct(t.firstShare)})</b></div>{t.onwardPlanned > 0 && <div className="fact"><span>Of that, passed on again</span><b>{fmtN(t.onwardPlanned)} {ccy}</b></div>}<div className="fact"><span>Reaches the last recipients</span><b>{fmtN(t.reachesImplementers)} {ccy}</b></div>
      <div className={'fact ' + (t.maxStep > 1 ? 'bad' : '')}><span>Steps{t.maxStep > 1 && ', needs a justification'}</span><b>{t.maxStep}</b></div>{t.outstanding > 0 && <div className="fact"><span>Paid out, not yet accounted for</span><b>{fmtN(t.outstanding)} {ccy}</b></div>}</div>}
    {!c.forwarding.length && <Empty title="No recipients yet">Add the first organisation that receives money from the partner.</Empty>}
    {order.map(n => { const r = n.r, i = c.forwarding.indexOf(r), kids = c.forwarding.some(x => x.parentId === r.id); return <div key={r.id} className="tree" style={{ ['--lv' as string]: n.level - 1 }}><Fold start={!r.name} head={<><b>{r.name || 'New recipient'}</b>{n.cls === 'forwarding' ? <Pill tone="info">Forwarding</Pill> : n.cls === 'not' ? <Pill tone="neutral">Not forwarding</Pill> : <Pill tone="warn">Answer the three questions</Pill>}{r.planned !== null && <span className="small soft">{fmtN(r.planned)} {ccy}</span>}
      {n.cls === 'forwarding' && [r.conditions, r.dueDiligence, r.screened].some(x => x !== 'yes') && <Pill tone="warn">Checks missing</Pill>}</>}>
      <div className="stack">
        <div className="grid2"><Field label="Name"><Text value={r.name} bad={!r.name.trim()} onChange={set(i, 'name')} /></Field><Field label={`Planned amount ${ccy && `(${ccy})`}`}><Num value={r.planned} onChange={set(i, 'planned')} /></Field></div>
        <div><h3>Does it count as forwarding?</h3><p className="small soft">One “yes” means it does not.</p>
          {([['sameEntity', 'Does the money stay inside the same legal entity?'], ['commonStructure', 'Is there a proven common structure of control and responsibility?'], ['procurementPayment', 'Is it a purchase, an invoice or a payment to an individual?']] as const).map(([f, q]) => <div key={f} className="qrow"><span>{q}</span>{yn(r[f], set(i, f), q)}</div>)}</div>
        <div><h3>Checks</h3>{n.cls === 'forwarding' && <><div className="qrow"><span>Are the donor's conditions in the agreement with them?</span>{yn(r.conditions, set(i, 'conditions'), "Donor's conditions in agreement")}</div><div className="qrow"><span>Did the partner check them before signing?</span>{yn(r.dueDiligence, set(i, 'dueDiligence'), 'Due diligence')}</div></>}
          <div className="qrow"><span>Were they screened against sanctions lists?</span>{yn(r.screened, set(i, 'screened'), 'Sanctions screened')}</div></div>
        <div className="grid2"><Field label="How is their use of the money audited?"><Text value={r.audit} onChange={set(i, 'audit')} /></Field><Field label="Who passes them the money?"><Select value={r.parentId} blank="The partner" onChange={set(i, 'parentId')} options={c.forwarding.filter(x => x.id !== r.id).map(x => ({ value: x.id, label: x.name || 'Unnamed recipient' }))} /></Field>
          <Field label="Paid out so far"><Num value={r.transferred} onChange={set(i, 'transferred')} /></Field><Field label="Accounted for so far"><Num value={r.liquidated} onChange={set(i, 'liquidated')} /></Field></div>
        <More label="More details"><div className="grid3">
          <Field label="Legal form"><Text value={r.legalForm} onChange={set(i, 'legalForm')} /></Field><Field label="Country and area"><Text value={r.country} onChange={set(i, 'country')} /></Field><Field label="Relationship"><Text value={r.relationship} onChange={set(i, 'relationship')} /></Field>
          <Field label="Fee kept"><Num value={r.fee} onChange={set(i, 'fee')} /></Field><Field label="Date of the check"><Text type="date" value={r.ddDate} onChange={set(i, 'ddDate')} /></Field><Field label="Audit received and read"><Text value={r.auditReceived} onChange={set(i, 'auditReceived')} /></Field>
          <Field label="Risk"><Select value={r.risk} onChange={set(i, 'risk')} options={['Low', 'Medium', 'High', 'Very high']} /></Field><Field label="Open findings"><Text value={r.openFindings} onChange={set(i, 'openFindings')} /></Field><Field label="Next visit"><Text type="date" value={r.nextMonitoring} onChange={set(i, 'nextMonitoring')} /></Field></div></More>
        <div className="spread"><EditBtn onClick={() => add(r.id)}>They pass money on: add a recipient</EditBtn><EditBtn small kind="danger" onClick={() => up(x => { x.forwarding = x.forwarding.filter(y => y.id !== r.id).map(y => y.parentId === r.id ? { ...y, parentId: r.parentId } : y); }, undefined, `${r.name || 'Recipient'} removed${kids ? '; those below moved up one step' : ''}`)}>Remove</EditBtn></div>
      </div></Fold></div>; })}
  </>;
}

// ── Audits ────────────────────────────────────────────────────────────
export function Audits({ c, up }: ViewProps) {
  const alerts = Object.fromEntries(auditAlerts(c).map(a => [a.o.id, a]));
  const ys = (i: number, f: string) => (v: unknown) => up(x => { (x.audits.years[i] as unknown as Record<string, unknown>)[f] = v; });
  const os = (i: number, f: string) => (v: unknown) => up(x => { (x.audits.observations[i] as unknown as Record<string, unknown>)[f] = v; });
  return <>
    <h1>Audits</h1>
    <p className="lead">Read the last two audits together with their management letters. Lod points out when the same kind of problem comes back. You decide whether it really is the same.</p>
    <AuditUpload key={c.id} c={c} up={up} />
    <div className="spread sec"><h2>Audit reports</h2><EditBtn onClick={() => up(x => { x.audits.years.push({ id: uid('y'), fy: null, period: '', firm: '', signer: '', yearsSigned: null, standard: '', opinion: '', letter: '', response: '', received: '', due: '' }); })}>Add an audit</EditBtn></div>
    {!c.audits.years.length && <Empty title="No audits yet">Upload a report above, or add one by hand. Start with the most recent year.</Empty>}
    {c.audits.years.map((y, i) => <Fold key={y.id} start={!y.fy} head={<><b>{y.fy ? `Audit ${y.fy}` : 'New audit'}</b>{y.opinion && <Pill tone={y.opinion === 'Unmodified' ? 'good' : y.opinion === 'Not yet issued' ? 'neutral' : 'bad'}>{y.opinion}</Pill>}{(y.yearsSigned ?? 0) > 7 && <Pill tone="warn">Same auditor for more than 7 years</Pill>}<span className="small soft">{y.firm}</span></>}>
      <div className="grid2"><Field label="Year"><Num value={y.fy} onChange={ys(i, 'fy')} /></Field><Field label="Auditor's opinion"><Select value={y.opinion} onChange={ys(i, 'opinion')} options={['Unmodified', 'Qualified', 'Adverse', 'Disclaimer', 'Not yet issued']} /></Field></div>
      <div className="qrow"><span>Is there a management letter?</span>{yn(y.letter, ys(i, 'letter'), 'Management letter')}</div><div className="qrow"><span>Did management respond to it?</span>{yn(y.response, ys(i, 'response'), 'Management response')}</div>
      <div className="grid3 gap"><Field label="Audit firm"><Text value={y.firm} onChange={ys(i, 'firm')} /></Field><Field label="Signing auditor"><Text value={y.signer} onChange={ys(i, 'signer')} /></Field><Field label="Years signed by this auditor"><Num value={y.yearsSigned} onChange={ys(i, 'yearsSigned')} /></Field>
        <Field label="Standard"><Text value={y.standard} onChange={ys(i, 'standard')} placeholder="ISA 800, ISRS 4400…" /></Field><Field label="Received"><Text type="date" value={y.received} onChange={ys(i, 'received')} /></Field><Field label="Was due"><Text type="date" value={y.due} onChange={ys(i, 'due')} /></Field></div>
      <div className="gap"><EditBtn small kind="danger" onClick={() => up(x => { x.audits.years.splice(i, 1); }, undefined, 'Audit removed')}>Remove</EditBtn></div></Fold>)}
    <div className="spread sec"><h2>What the management letters say</h2><EditBtn onClick={() => up(x => { x.audits.observations.push({ id: uid('o'), fy: x.audits.years[x.audits.years.length - 1]?.fy ?? null, category: '', text: '', priority: '', response: '', status: 'Open', recurrence: '' }); })}>Add an observation</EditBtn></div>
    {!c.audits.observations.length && <Empty title="No observations yet">Add each point from the management letters.</Empty>}
    {c.audits.observations.map((o, i) => { const a = alerts[o.id]; return <Fold key={o.id} start={!o.text || (a?.alert && !o.recurrence)} head={<><span className="soft">{o.fy ?? ''}</span><b>{o.text || 'New observation'}</b>{a?.alert && <Pill tone={a.confirmed ? 'bad' : o.recurrence ? 'neutral' : 'warn'}>{a.confirmed ? 'Comes back' : o.recurrence ? 'Not the same' : 'Same kind as last year'}</Pill>}<span className="small soft">{o.category}</span></>}>
      <div className="stack">
        {a?.alert && <Field label="The same kind of problem was noted the year before. Is it the same one?" hint="The first three answers count as coming back."><Select value={o.recurrence} onChange={os(i, 'recurrence')} options={RECURRENCE.map(r => ({ value: r.id, label: r.label }))} blank="Choose…" bad={!o.recurrence} /></Field>}
        <Field label="What did the auditor note?"><Area rows={2} value={o.text} onChange={os(i, 'text')} /></Field>
        <div className="grid2"><Field label="Year"><Num value={o.fy} onChange={os(i, 'fy')} /></Field><Field label="Kind of problem"><Select value={o.category} onChange={os(i, 'category')} options={ML_CATEGORIES} /></Field><Field label="Priority"><Select value={o.priority} onChange={os(i, 'priority')} options={['High', 'Medium', 'Low']} /></Field><Field label="Status"><Select value={o.status} onChange={os(i, 'status')} options={ACTION_STATUS} /></Field></div>
        <Field label="What did management answer?"><Area rows={2} value={o.response} onChange={os(i, 'response')} /></Field>
        <div><EditBtn small kind="danger" onClick={() => up(x => { x.audits.observations.splice(i, 1); }, undefined, 'Observation removed')}>Remove</EditBtn></div></div></Fold>; })}
  </>;
}

// ── Budget screen ─────────────────────────────────────────────────────
export function Budget({ c, up }: ViewProps) {
  const ceil = c.contribution.ceiling ?? 0, ccy = c.contribution.currency || '';
  const tot = COST_TYPES.reduce((a, k) => a + (c.budget.costs[k] ?? 0), 0);
  const risk = ELIGIBILITY.reduce((a, e) => a + (c.budget.items[e.id]?.found === 'yes' ? c.budget.items[e.id]?.amount ?? 0 : 0), 0);
  const appraisal = engType(c.engagement.type)?.appraisal;
  return <>
    <h1>Budget</h1>
    <p className="lead">A quick screen of what the budget contains and what it lacks. It does not replace going through the budget line by line.</p>
    {!appraisal && <div className="notice info">What you mark here becomes a red flag only in appraisals. In a follow-up, record costs that are not eligible as findings with an amount.</div>}
    <Panel title="Costs the donor usually does not fund" right={risk > 0 && <span><b>{fmtN(risk)} {ccy}</b> in question{ceil ? ` (${(risk / ceil * 100).toFixed(1)}%)` : ''}</span>}>
      <p className="soft">Is any of this in the budget?</p>
      {ELIGIBILITY.map(e => { const it = c.budget.items[e.id] ?? { found: '', amount: null, ref: '', action: '' }; const s = (f: string) => (v: unknown) => up(x => { x.budget.items[e.id] = { ...it, [f]: v }; });
        return <div key={e.id} className="qrow tall"><span>{e.label}</span>{yn(it.found, s('found'), e.label)}
          {it.found === 'yes' && <div className="qnote grid3"><Field label={`Amount ${ccy && `(${ccy})`}`}><Num value={it.amount} onChange={s('amount')} /></Field><Field label="Budget line"><Text value={it.ref} onChange={s('ref')} /></Field><Field label="What must change before signing?"><Text value={it.action} onChange={s('action')} /></Field></div>}</div>; })}
    </Panel>
    <Panel title="Lines that must be there">
      {MUSTS.map(m => <div key={m.id} className="qrow"><span>{m.label}</span><Seg aria={m.label} value={c.budget.musts[m.id] ?? ''} onChange={v => up(x => { x.budget.musts[m.id] = (v ?? '') as string; })} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'na', label: 'Does not apply' }]} /></div>)}
    </Panel>
    <More label={`Costs by type (optional)${tot ? `: ${fmtN(tot)} ${ccy}` : ''}`}>
      {COST_TYPES.map(k => <div key={k} className="qrow"><span>{k}{tot > 0 && c.budget.costs[k] ? <small>{pct((c.budget.costs[k] ?? 0) / tot)} of the budget</small> : null}</span><div style={{ width: 170 }}><Num aria={k} value={c.budget.costs[k] ?? null} onChange={v => up(x => { x.budget.costs[k] = v; })} /></div></div>)}
      <p className="gap"><b>Total {fmtN(tot)} {ccy}</b>{ceil ? `, ${tot === ceil ? 'equal to the ceiling' : `${fmtN(Math.abs(tot - ceil))} ${tot > ceil ? 'above' : 'below'} the ceiling`}` : ''}</p>
    </More>
  </>;
}

// ── Financial health ──────────────────────────────────────────────────
export function Finance({ c, up }: ViewProps) {
  const inds = finIndicators(c);
  return <>
    <h1>Financial health</h1>
    <p className="lead">A partner can look solid on paper and still run out of cash. Enter the figures you have from the latest accounts and forecasts. Each answer appears as soon as its figures are in.</p>
    <div className="one half">
      <Panel title="Figures">{FIN_INPUTS.map(f => <div key={f.id} className="qrow"><span>{f.label}</span><div style={{ width: 150 }}><Num aria={f.label} value={c.finHealth[f.id] ?? null} onChange={v => up(x => { x.finHealth[f.id] = v; })} /></div></div>)}</Panel>
      <Panel title="What they show">
        {!inds.some(i => i.level !== 'na') && <p className="soft">Nothing yet. Enter some figures.</p>}
        <ul className="lines">{inds.filter(i => i.level !== 'na').sort((a, b) => ['concern', 'watch', 'ok'].indexOf(a.level) - ['concern', 'watch', 'ok'].indexOf(b.level)).map(i => <li key={i.id}><div><span>{i.label}<small>{i.help}</small></span><span className="end"><b>{i.value!.toFixed(i.unit === 'years' ? 0 : 1)}{i.unit === '%' ? '%' : i.unit === 'x' ? '×' : ' ' + i.unit}</b>{i.level === 'concern' ? <Pill tone="bad">Concern</Pill> : i.level === 'watch' ? <Pill tone="warn">Watch</Pill> : <Pill tone="good">Fine</Pill>}</span></div></li>)}</ul>
        {inds.some(i => i.level === 'na') && <p className="small soft gap">Not enough figures for: {inds.filter(i => i.level === 'na').map(i => i.label.toLowerCase()).join(', ')}.</p>}
        <p className="small soft">You can adjust the limits under Method settings.</p>
      </Panel>
    </div>
  </>;
}

// ── Delivery check ────────────────────────────────────────────────────
export function Delivery({ c, up }: ViewProps) {
  const d = deliveryCheck(c);
  const s = (f: keyof Case['delivery']) => (v: unknown) => up(x => { (x.delivery as Record<string, unknown>)[f] = v; });
  return <>
    <h1>Delivery</h1>
    <p className="lead">The accounts can be right and the work still not done. Compare how much is spent with how much is delivered. A gap of {c.method.deliveryGap} points or more becomes a red flag to discuss with the programme officer.</p>
    <Panel>
      <div className="grid3">
        <Field label="Approved budget for the period"><Num value={c.delivery.budget} onChange={s('budget')} /></Field>
        <Field label="Budget used, %"><Num value={c.delivery.spent} onChange={s('spent')} /></Field>
        <Field label="Implementation period elapsed, %"><Num value={c.delivery.time} onChange={s('time')} /></Field>
        <Field label="Planned activities completed, %"><Num value={c.delivery.activities} onChange={s('activities')} /></Field>
        <Field label="Planned beneficiaries reached, %"><Num value={c.delivery.beneficiaries} onChange={s('beneficiaries')} /></Field>
        <Field label="Source and note"><Text value={c.delivery.note} onChange={s('note')} /></Field>
      </div>
      {d.ready && <div className={'notice ' + (d.flag ? 'bad' : 'info')} style={{ marginTop: 14 }}>{d.text}{d.timeGap !== null && ` Spending is ${Math.abs(Math.round(d.timeGap))} points ${d.timeGap >= 0 ? 'ahead of' : 'behind'} time.`}</div>}
      {d.ready && <div style={{ display: 'grid', gap: 8, marginTop: 10, maxWidth: 560 }}>{[['Budget used', c.delivery.spent], ['Time elapsed', c.delivery.time], ['Activities completed', c.delivery.activities], ['Beneficiaries reached', c.delivery.beneficiaries]].map(([l, v]) =>
        <div key={l as string} style={{ display: 'grid', gridTemplateColumns: '170px 1fr 50px', gap: 10, alignItems: 'center' }}><span className="small">{l}</span><div className="bar-meter" style={{ height: 14 }}><i style={{ width: `${Math.min(100, (v as number) ?? 0)}%`, background: l === 'Budget used' ? 'var(--brass)' : 'var(--soft)' }} /></div><span className="num small">{v ?? '–'}%</span></div>)}</div>}
      <p className="small faint" style={{ marginTop: 12 }}>Value for money in four parts: economy (inputs at a fair price), efficiency (inputs turned into outputs), effectiveness (outputs into outcomes) and equity (the intended groups benefit).</p>
    </Panel>
  </>;
}

// ── Corruption map ────────────────────────────────────────────────────
const covTone: Record<Coverage, 'good' | 'warn' | 'bad' | 'neutral' | 'info'> = { na: 'neutral', notAssessed: 'neutral', partial: 'info', weak: 'bad', adequate: 'warn', strong: 'good' };
const RANK: Coverage[] = ['weak', 'partial', 'notAssessed', 'adequate', 'strong'];
export function CorruptionMap({ c, ev, up, go }: ViewProps) {
  const map = corruptionMap(c, ev.states);
  const S = Object.fromEntries(ev.states.map(s => [s.ctrl.id, s]));
  return <>
    <h1>Corruption map</h1>
    <p className="lead">Where money is most often stolen, and how well this partner is protected there. Your ratings fill this in. The weakest control decides.</p>
    {map.filter(l => l.cov !== 'na').sort((a, b) => RANK.indexOf(a.cov) - RANK.indexOf(b.cov)).map(l => { const note = c.corruption[l.id] ?? { comment: '', response: '' }; return <Fold key={l.id} head={<><b>{l.locus}</b><Pill tone={covTone[l.cov]}>{COVERAGE_LABEL[l.cov]}</Pill><span className="small soft">{l.act}</span></>}>
      <div className="one half">
        <div><h3>Controls that protect it</h3><ul className="lines">{l.controls.filter(id => S[id]).map(id => <li key={id}><button onClick={() => go('controls', id)}><span>{S[id].ctrl.title}<small>{id}{!S[id].inScope && ' · not part of this assessment'}</small></span><Rate v={S[id].effective} /></button></li>)}</ul>
          <div className="gap"><Field label="Your comment"><Area rows={2} value={note.comment} onChange={v => up(x => { x.corruption[l.id] = { ...note, comment: v }; })} /></Field></div></div>
        <div><h3>How it is done</h3><div className="beasts">{l.beasts.map(id => { const b = BEAST[id]; return b && <a key={id} className="beast" style={{ ['--c' as string]: b.colour }} href="https://ebazine.github.io/bestiary/" target="_blank" rel="noreferrer"><BeastImg file={b.portrait} /><div><b>{b.name}</b><span className="m">{b.method}</span><div style={{ marginTop: 4 }}>{b.observation}</div></div></a>; })}</div></div>
      </div></Fold>; })}
  </>;
}

// ── Testing ───────────────────────────────────────────────────────────
const TXN_SHORT = ['Approved', 'Documents', 'Eligible', 'Period', 'Recorded', 'Taxes'];
export function Testing({ c, up }: ViewProps) {
  const [tab, setTab] = useState('sample');
  const st = testingStats(c);
  const level = contextResult(c).level ?? 'Medium';
  const need = c.method.sampleSizes[level] ?? 25;
  const pop = c.testing.population;
  const ps = (f: keyof typeof pop) => (v: unknown) => up(x => { (x.testing.population as Record<string, unknown>)[f] = v; });
  const ccy = c.contribution.currency || '';
  return <>
    <h1>Testing</h1>
    <p className="lead">Pick a sample, then record what you tested. A payment counts as tested when all six questions are answered.</p>
    <Seg aria="Testing section" value={tab} allowClear={false} onChange={v => setTab(String(v))} options={[{ value: 'sample', label: 'Sample' }, { value: 'txn', label: `Payments (${st.complete}/${st.entered})` }, { value: 'proc', label: `Procurement (${st.procComplete}/${st.proc})` }, { value: 'payroll', label: 'Payroll' }, { value: 'cash', label: 'Cash' }, { value: 'assets', label: 'Assets' }]} />
    <div style={{ height: 14 }} />
    {tab === 'sample' && <>
      <Panel title="What you pick from">
        <div className="grid3">
          <Field label="Number of payments in the period"><Num value={pop.count} onChange={ps('count')} /></Field>
          <Field label={`Total value ${ccy && `(${ccy})`}`}><Num value={pop.value} onChange={ps('value')} /></Field>
          <Field label="Always test amounts above"><Num value={pop.materiality} onChange={ps('materiality')} /></Field>
          <Field label="Period from"><Text type="date" value={pop.from} onChange={ps('from')} /></Field><Field label="to"><Text type="date" value={pop.to} onChange={ps('to')} /></Field>
          <Field label="Source" hint="Ledger extract or file name"><Text value={pop.source} onChange={ps('source')} /></Field>
          <Field label="Does it match the financial report?"><Seg aria="Population complete" value={pop.complete} onChange={v => ps('complete')(v ?? '')} options={YN} /></Field>
          <Field label="How did you choose?" wide hint="Take all large amounts, some that look risky, and some at random."><Area rows={2} value={pop.method} onChange={ps('method')} /></Field>
        </div>
      </Panel>
      <Panel title="Your sample">
        <p>Test about <b>{need}</b> payments, {contextResult(c).level ? `because the context risk is ${level.toLowerCase()}` : 'until the context risk is set'}. So far you have tested <b>{st.complete}</b>{st.coverage !== null && <>, or <b>{pct(st.coverage)}</b> of the total value</>}.</p>
        <div className="row"><Field label="Any text, to draw random numbers from"><Text value={pop.seed} onChange={ps('seed')} placeholder="e.g. date and initials" /></Field>
          {pop.count ? <p style={{ marginTop: 18 }} className="small">Test these numbers in the list: <span className="mono">{sampleNumbers(pop.count, Math.ceil(need / 3), pop.seed).join(', ')}</span></p> : null}</div>
        <p className="small faint">The same text always gives the same numbers, so someone else can repeat your selection. Errors in the items you chose yourself say nothing certain about the rest.</p>
      </Panel>
    </>}
    {tab === 'txn' && <>
      <div className="tiles">
        <div className="tile"><span className="v">{st.complete}</span><span className="l">Tested</span></div>
        <div className={'tile ' + (st.incomplete ? 'warn' : '')}><span className="v">{st.incomplete}</span><span className="l">Not finished</span></div>
        <div className={'tile ' + (st.exceptions ? 'bad' : '')}><span className="v">{pct(st.rate)}</span><span className="l">With errors ({st.exceptions})</span></div>
        <div className="tile"><span className="v">{fmtN(st.questioned)}</span><span className="l">Amount questioned, {ccy}</span></div>
      </div>
      <div className="tablewrap"><table><thead><tr><th>Voucher</th><th>Date</th><th>Payee</th><th>Line</th><th className="num">Amount</th>{TXN_ATTRS.map((a, i) => <th key={i} title={a}>{TXN_SHORT[i]}</th>)}<th className="num">Questioned</th><th></th></tr></thead><tbody>
        {c.testing.txns.map((t, i) => { const s = (f: keyof Txn) => (v: unknown) => up(x => { (x.testing.txns[i] as unknown as Record<string, unknown>)[f] = v; }); return <tr key={t.id}>
          <td><Text aria="Voucher" value={t.voucher} onChange={s('voucher')} /></td><td><Text type="date" aria="Date" value={t.date} onChange={s('date')} /></td><td><Text aria="Payee" value={t.payee} onChange={s('payee')} /></td><td><Text aria="Line" value={t.line} onChange={s('line')} /></td>
          <td style={{ width: 110 }}><Num aria="Amount" value={t.amount} onChange={s('amount')} /></td>
          {TXN_ATTRS.map((a, k) => <td key={k}><Select aria={a} value={t.attrs[k] ?? ''} blank="?" bad={!t.attrs[k]} options={[{ value: 'pass', label: 'Pass' }, { value: 'fail', label: 'Fail' }, { value: 'na', label: 'N/A' }]} onChange={v => up(x => { const at = [...(x.testing.txns[i].attrs ?? [])]; at[k] = v; for (let j = 0; j < 6; j++) at[j] = at[j] ?? ''; x.testing.txns[i].attrs = at; })} /></td>)}
          <td style={{ width: 110 }}><Num aria="Questioned" value={t.questioned} onChange={s('questioned')} /></td><td><EditBtn small onClick={() => up(x => { x.testing.txns.splice(i, 1); }, undefined, 'Payment removed')}>Remove</EditBtn></td></tr>; })}
      </tbody></table></div>
      <div className="row" style={{ marginTop: 10 }}><EditBtn kind="primary" onClick={() => up(x => { x.testing.txns.push({ id: uid('t'), voucher: '', date: '', payee: '', line: '', amount: null, basis: '', attrs: ['', '', '', '', '', ''], questioned: null, findingId: '' }); })}>Add a payment</EditBtn>
        </div>
      <More label="What the six columns mean"><dl className="src">{TXN_ATTRS.map((a, i) => <div key={a}><dt>{TXN_SHORT[i]}</dt><dd>{a}</dd></div>)}</dl></More>
    </>}
    {tab === 'proc' && <>
      {c.testing.proc.map((p, i) => { const s = (f: string) => (v: unknown) => up(x => { (x.testing.proc[i] as unknown as Record<string, unknown>)[f] = v; }); return <Panel key={p.id} title={p.ref || 'New procurement file'} right={<EditBtn small onClick={() => up(x => { x.testing.proc.splice(i, 1); }, undefined, 'Procurement file removed')}>Remove</EditBtn>}>
        <div className="grid3"><Field label="Reference"><Text value={p.ref} onChange={s('ref')} /></Field><Field label="Method"><Select value={p.method} onChange={s('method')} options={['Direct purchase', 'Request for quotations', 'Restricted tender', 'Open tender', 'Single source (justified)', 'Framework agreement']} /></Field><Field label="Value"><Num value={p.value} onChange={s('value')} /></Field></div>
        <table style={{ marginTop: 10 }}><tbody>{PROC_ATTRS.map((a, k) => <tr key={k}><td>{a}</td><td><Seg aria={a} value={p.attrs[k] ?? ''} onChange={v => up(x => { const at = [...x.testing.proc[i].attrs]; for (let j = 0; j < 7; j++) at[j] = at[j] ?? ''; at[k] = (v ?? '') as string; x.testing.proc[i].attrs = at; })} options={[{ value: 'pass', label: 'Pass' }, { value: 'fail', label: 'Fail' }, { value: 'na', label: 'N/A' }]} /></td></tr>)}</tbody></table>
        <h3>Fraud indicators seen</h3>
        <div className="grid2">{PROC_INDICATORS.map(ind => <label key={ind} className="row small" style={{ gap: 6 }}><input type="checkbox" checked={p.indicators.includes(ind)} disabled={c.status === 'final'} onChange={e => up(x => { const l = x.testing.proc[i].indicators; x.testing.proc[i].indicators = e.target.checked ? [...l, ind] : l.filter(y => y !== ind); })} />{ind}</label>)}</div>
        <Field label="Note"><Text value={p.note} onChange={s('note')} /></Field>
      </Panel>; })}
      <EditBtn kind="primary" onClick={() => up(x => { x.testing.proc.push({ id: uid('p'), ref: '', method: '', value: null, attrs: ['', '', '', '', '', '', ''], indicators: [], note: '' }); })}>Add a procurement file</EditBtn>
    </>}
    {tab === 'payroll' && <Panel title="Whole-population payroll tests">
      <p className="soft">Run these on the full payroll and HR export where the data allows (Crookbook does several for QuickBooks partners). Record what you did and found.</p>
      <table><tbody>{PAYROLL_TESTS.map((p, i) => { const v = c.testing.payroll[i] ?? { done: '', result: '' }; return <tr key={i}><td>{p}</td>
        <td><Seg aria={p} value={v.done} onChange={x => up(y => { y.testing.payroll[i] = { ...v, done: (x ?? '') as string }; })} options={[{ value: 'clean', label: 'No exceptions' }, { value: 'exception', label: 'Exceptions' }, { value: 'notdone', label: 'Not done' }]} /></td>
        <td><Text aria="Result" value={v.result} onChange={x => up(y => { y.testing.payroll[i] = { ...v, result: x }; })} /></td></tr>; })}</tbody></table>
    </Panel>}
    {tab === 'cash' && <Panel title="Unannounced cash counts">
      <div className="scroll"><table><thead><tr><th>Location</th><th>Date</th><th>Custodian</th><th>Counted by</th><th className="num">Book balance</th><th className="num">Cash counted</th><th className="num">Unreimbursed vouchers</th><th>Result</th><th></th></tr></thead><tbody>
        {c.testing.cash.map((k, i) => { const s = (f: string) => (v: unknown) => up(x => { (x.testing.cash[i] as unknown as Record<string, unknown>)[f] = v; }); const r = st.cash.find(y => y.x.id === k.id); return <tr key={k.id}>
          <td><Text aria="Location" value={k.location} onChange={s('location')} /></td><td><Text type="date" aria="Date" value={k.date} onChange={s('date')} /></td><td><Text aria="Custodian" value={k.custodian} onChange={s('custodian')} /></td><td><Text aria="Counted by" value={k.counter} onChange={s('counter')} /></td>
          <td><Num aria="Book" value={k.book} onChange={s('book')} /></td><td><Num aria="Cash" value={k.cash} onChange={s('cash')} /></td><td><Num aria="Vouchers" value={k.vouchers} onChange={s('vouchers')} /></td>
          <td>{r ? <Pill tone={r.flag === 'OK' ? 'good' : 'bad'}>{r.flag} {fmtN(r.diff)}</Pill> : '–'}</td><td><EditBtn small onClick={() => up(x => { x.testing.cash.splice(i, 1); }, undefined, 'Cash count removed')}>Remove</EditBtn></td></tr>; })}
      </tbody></table></div>
      <div style={{ marginTop: 10 }}><EditBtn onClick={() => up(x => { x.testing.cash.push({ id: uid('k'), location: '', date: '', custodian: '', counter: '', book: null, cash: null, vouchers: null }); })}>Add a count</EditBtn></div>
      <p className="small faint" style={{ marginTop: 8 }}>A difference above 1% of the book balance is High; above 5% Critical. The custodian is present but does not handle the cash.</p>
    </Panel>}
    {tab === 'assets' && <Panel title="Assets — register to floor and floor to register">
      <div className="scroll"><table><thead><tr><th>Tag</th><th>Description</th><th>Location in register</th><th>Found at</th><th>Donor-funded?</th><th>Match?</th><th>Note</th><th></th></tr></thead><tbody>
        {c.testing.assets.map((a, i) => { const s = (f: string) => (v: unknown) => up(x => { (x.testing.assets[i] as unknown as Record<string, unknown>)[f] = v; }); return <tr key={a.id}>
          <td><Text aria="Tag" value={a.tag} onChange={s('tag')} /></td><td><Text aria="Description" value={a.description} onChange={s('description')} /></td><td><Text aria="Register location" value={a.registerLocation} onChange={s('registerLocation')} /></td><td><Text aria="Found at" value={a.foundLocation} onChange={s('foundLocation')} /></td>
          <td>{yn(a.donor, s('donor'), 'Donor-funded')}</td><td>{yn(a.match, s('match'), 'Match')}</td><td><Text aria="Note" value={a.note} onChange={s('note')} /></td><td><EditBtn small onClick={() => up(x => { x.testing.assets.splice(i, 1); }, undefined, 'Asset removed')}>Remove</EditBtn></td></tr>; })}
      </tbody></table></div>
      <div style={{ marginTop: 10 }}><EditBtn onClick={() => up(x => { x.testing.assets.push({ id: uid('as'), tag: '', description: '', registerLocation: '', foundLocation: '', donor: '', match: '', note: '' }); })}>Add an asset</EditBtn></div>
    </Panel>}
  </>;
}
