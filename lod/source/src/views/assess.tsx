import { useState } from 'react';
import type { ViewProps } from '../App';
import { contextResult } from '../engine/assess';
import { COST_TYPES, ELIGIBILITY, engType, FIN_INPUTS, ML_CATEGORIES, MUSTS, PAYROLL_TESTS, PROC_ATTRS, PROC_INDICATORS, RECURRENCE, TXN_ATTRS, ACTION_STATUS } from '../engine/defaults';
import { BEAST } from '../engine/library';
import { auditAlerts, corruptionMap, COVERAGE_LABEL, deliveryCheck, finIndicators, forwardingTree, sampleNumbers, testingStats, type Coverage } from '../engine/modules';
import { uid } from '../engine/newCase';
import type { Case, Recipient, Txn } from '../engine/types';
import { Area, Btn, EditBtn, Field, fmtN, Num, Panel, pct, Pill, Rate, Seg, Select, Text } from '../ui/kit';
import { BeastImg } from './Controls';

const YN = [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }];
const yn = (v: string, set: (v: string) => void, aria: string) => <Seg aria={aria} value={v} onChange={x => set((x ?? '') as string)} options={YN} />;

// ── Forwarding ────────────────────────────────────────────────────────
export function Forwarding({ c, up }: ViewProps) {
  const t = forwardingTree(c);
  const ccy = c.contribution.currency || '';
  const order: typeof t.nodes = [];
  const walk = (pid: string) => t.nodes.filter(n => n.r.parentId === pid).forEach(n => { order.push(n); if (!n.cycle) walk(n.r.id); });
  walk(''); t.nodes.filter(n => !order.includes(n)).forEach(n => order.push(n));
  const set = (i: number, f: keyof Recipient) => (v: unknown) => up(x => { (x.forwarding[i] as unknown as Record<string, unknown>)[f] = v; });
  const blank = (parentId: string): Recipient => ({ id: uid('fw'), parentId, name: '', legalForm: '', country: '', relationship: '', sameEntity: '', commonStructure: '', procurementPayment: '', planned: null, transferred: null, liquidated: null, fee: null, conditions: '', dueDiligence: '', ddDate: '', screened: '', audit: '', auditReceived: '', risk: '', openFindings: '', nextMonitoring: '' });
  const [open, setOpen] = useState<string | null>(null);
  return <>
    <h1>Forwarding of funds</h1>
    <p className="lead">Model the whole funding chain. A flow is <b>not</b> forwarding when it stays inside one legal entity, inside a demonstrated common structure of control and responsibility, or is a payment for procurement, an invoice or to an individual. Everything else is forwarding and needs the donor's approval and conditions.</p>
    {t.mismatch && <div className="notice bad">{t.mismatch}. Correct the engagement setting or the classification.</div>}
    <div className="tiles">
      <div className="tile"><span className="v">{t.count}</span><span className="l">Recipients forwarding</span></div>
      <div className="tile"><span className="v">{fmtN(t.firstPlanned)}</span><span className="l">Forwarded by the partner (first step), {ccy}</span><span className="small faint">{pct(t.firstShare)} of the ceiling</span></div>
      <div className="tile"><span className="v">{fmtN(t.onwardPlanned)}</span><span className="l">Passed on further down, {ccy}</span><span className="small faint">already inside the first-step amount</span></div>
      <div className="tile"><span className="v">{fmtN(t.reachesImplementers)}</span><span className="l">Reaches the last implementer, {ccy}</span></div>
      <div className={'tile ' + (t.maxStep > 1 ? 'warn' : '')}><span className="v">{t.maxStep}</span><span className="l">Steps (more than 1 needs justification)</span></div>
      <div className={'tile ' + (t.outstanding ? 'warn' : '')}><span className="v">{fmtN(t.outstanding)}</span><span className="l">Transferred, not yet accounted for</span></div>
    </div>
    <div className="tablewrap"><table><thead><tr><th>Recipient</th><th>Class</th><th className="num">Planned</th><th className="num">Transferred</th><th className="num">Accounted for</th><th>Conditions</th><th>Due diligence</th><th>Screened</th><th></th></tr></thead><tbody>
      {order.map(n => { const i = c.forwarding.indexOf(n.r); const r = n.r; return [<tr key={r.id}>
        <td style={{ minWidth: 260 }}><div className="row" style={{ flexWrap: 'nowrap', gap: 4, paddingLeft: (n.level - 1) * 22 }}>{n.level > 1 && <span className="tree-indent" aria-hidden>└</span>}<Text aria="Recipient" value={r.name} onChange={set(i, 'name')} /></div></td>
        <td className="nowrap">{n.cls === 'forwarding' ? <Pill tone="warn">Forwarding</Pill> : n.cls === 'not' ? <Pill tone="neutral">Not forwarding</Pill> : <Pill tone="info">Classify — open More</Pill>}</td>
        <td style={{ width: 110 }}><Num aria="Planned" value={r.planned} onChange={set(i, 'planned')} /></td><td style={{ width: 110 }}><Num aria="Transferred" value={r.transferred} onChange={set(i, 'transferred')} /></td><td style={{ width: 110 }}><Num aria="Accounted for" value={r.liquidated} onChange={set(i, 'liquidated')} /></td>
        <td>{n.cls === 'forwarding' && yn(r.conditions, set(i, 'conditions'), "Donor's conditions in agreement")}</td><td>{n.cls === 'forwarding' && yn(r.dueDiligence, set(i, 'dueDiligence'), 'Due diligence')}</td><td>{yn(r.screened, set(i, 'screened'), 'Sanctions screened')}</td>
        <td className="nowrap"><Btn small onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? 'Less' : 'More'}</Btn></td></tr>,
      open === r.id && <tr key={r.id + 'x'}><td colSpan={9} style={{ background: 'var(--well)' }}><div className="grid3" style={{ marginBottom: 12 }}>
        <Field label="Stays inside the same legal entity?">{yn(r.sameEntity, set(i, 'sameEntity'), 'Same legal entity')}</Field>
        <Field label="Inside a demonstrated common structure?">{yn(r.commonStructure, set(i, 'commonStructure'), 'Common structure')}</Field>
        <Field label="Procurement, an invoice or a payment to an individual?">{yn(r.procurementPayment, set(i, 'procurementPayment'), 'Procurement, invoice or individual')}</Field></div><div className="grid3">
        <Field label="Parent (who passes the money)"><Select value={r.parentId} blank="The agreement partner" onChange={set(i, 'parentId')} options={c.forwarding.filter(x => x.id !== r.id).map(x => ({ value: x.id, label: x.name || x.id }))} /></Field>
        <Field label="Legal form"><Text value={r.legalForm} onChange={set(i, 'legalForm')} /></Field><Field label="Country and area"><Text value={r.country} onChange={set(i, 'country')} /></Field>
        <Field label="Relationship"><Text value={r.relationship} onChange={set(i, 'relationship')} /></Field><Field label="Management fee retained"><Num value={r.fee} onChange={set(i, 'fee')} /></Field>
        <Field label="Due diligence date"><Text type="date" value={r.ddDate} onChange={set(i, 'ddDate')} /></Field><Field label="Audit arrangement"><Text value={r.audit} onChange={set(i, 'audit')} /></Field>
        <Field label="Audit received and reviewed"><Text value={r.auditReceived} onChange={set(i, 'auditReceived')} /></Field><Field label="Risk classification"><Select value={r.risk} onChange={set(i, 'risk')} options={['Low', 'Medium', 'High', 'Very high']} /></Field>
        <Field label="Open findings"><Text value={r.openFindings} onChange={set(i, 'openFindings')} /></Field><Field label="Next monitoring"><Text type="date" value={r.nextMonitoring} onChange={set(i, 'nextMonitoring')} /></Field>
        <div className="row" style={{ alignSelf: 'end' }}><EditBtn small onClick={() => { const b = blank(r.id); up(x => { x.forwarding.push(b); }); setOpen(b.id); }}>Add a recipient below</EditBtn><EditBtn small kind="danger" onClick={() => up(x => { x.forwarding = x.forwarding.filter(y => y.id !== r.id).map(y => y.parentId === r.id ? { ...y, parentId: r.parentId } : y); })}>Remove</EditBtn></div>
      </div></td></tr>]; })}
    </tbody></table>{!c.forwarding.length && <div className="empty">No downstream recipients recorded.</div>}</div>
    <div style={{ marginTop: 10 }}><EditBtn kind="primary" onClick={() => { const b = blank(''); up(x => { x.forwarding.push(b); }); setOpen(b.id); }}>Add a recipient of the partner</EditBtn></div>
    <p className="small faint" style={{ marginTop: 10 }}>The first-step amount is what the agreement partner forwards; onward transfers sit inside it and are not added again. Missing conditions, due diligence, screening and audit arrangements appear in Exceptions.</p>
  </>;
}

// ── Audits ────────────────────────────────────────────────────────────
export function Audits({ c, up }: ViewProps) {
  const alerts = Object.fromEntries(auditAlerts(c).map(a => [a.o.id, a]));
  const ys = (i: number, f: string) => (v: unknown) => up(x => { (x.audits.years[i] as unknown as Record<string, unknown>)[f] = v; });
  const os = (i: number, f: string) => (v: unknown) => up(x => { (x.audits.observations[i] as unknown as Record<string, unknown>)[f] = v; });
  return <>
    <h1>Audits and management letters</h1>
    <p className="lead">Read the two most recent audits together with their management letters. When an observation falls in the same category as one the year before, Lod raises an alert — you decide whether it is truly recurring.</p>
    <Panel title="Audit history">
      <div className="tablewrap"><table><thead><tr><th>Year</th><th>Firm</th><th>Signing auditor</th><th>Years signed</th><th>Standard</th><th>Opinion</th><th>Letter</th><th>Response</th><th>Received</th><th>Due</th><th></th></tr></thead><tbody>
        {c.audits.years.map((y, i) => <tr key={y.id}>
          <td style={{ width: 90 }}><Num aria="Year" value={y.fy} onChange={ys(i, 'fy')} /></td><td><Text aria="Firm" value={y.firm} onChange={ys(i, 'firm')} /></td><td><Text aria="Signer" value={y.signer} onChange={ys(i, 'signer')} /></td>
          <td style={{ width: 80 }}><Num aria="Years signed" value={y.yearsSigned} onChange={ys(i, 'yearsSigned')} />{(y.yearsSigned ?? 0) > 7 && <Pill tone="warn">Rotate</Pill>}</td>
          <td><Text aria="Standard" value={y.standard} onChange={ys(i, 'standard')} /></td>
          <td><Select aria="Opinion" value={y.opinion} onChange={ys(i, 'opinion')} options={['Unmodified', 'Qualified', 'Adverse', 'Disclaimer', 'Not yet issued']} bad={['Qualified', 'Adverse', 'Disclaimer'].includes(y.opinion)} /></td>
          <td>{yn(y.letter, ys(i, 'letter'), 'Management letter')}</td><td>{yn(y.response, ys(i, 'response'), 'Management response')}</td>
          <td><Text type="date" aria="Received" value={y.received} onChange={ys(i, 'received')} /></td><td><Text type="date" aria="Due" value={y.due} onChange={ys(i, 'due')} /></td>
          <td><EditBtn small onClick={() => up(x => { x.audits.years.splice(i, 1); })}>Remove</EditBtn></td></tr>)}
      </tbody></table></div>
      <div style={{ marginTop: 10 }}><EditBtn onClick={() => up(x => { x.audits.years.push({ id: uid('y'), fy: null, period: '', firm: '', signer: '', yearsSigned: null, standard: '', opinion: '', letter: '', response: '', received: '', due: '' }); })}>Add an audit</EditBtn></div>
    </Panel>
    <Panel title="Management-letter observations">
      <div className="tablewrap"><table><thead><tr><th>Year</th><th>Category</th><th>Observation</th><th>Priority</th><th>Management response</th><th>Status</th><th>Recurrence</th><th></th></tr></thead><tbody>
        {c.audits.observations.map((o, i) => { const a = alerts[o.id]; return <tr key={o.id}>
          <td style={{ width: 90 }}><Num aria="Year" value={o.fy} onChange={os(i, 'fy')} /></td><td style={{ minWidth: 180 }}><Select aria="Category" value={o.category} onChange={os(i, 'category')} options={ML_CATEGORIES} /></td>
          <td style={{ minWidth: 220 }}><Area aria="Observation" rows={2} value={o.text} onChange={os(i, 'text')} /></td><td><Select aria="Priority" value={o.priority} onChange={os(i, 'priority')} options={['High', 'Medium', 'Low']} /></td>
          <td style={{ minWidth: 180 }}><Area aria="Response" rows={2} value={o.response} onChange={os(i, 'response')} /></td><td><Select aria="Status" value={o.status} onChange={os(i, 'status')} options={ACTION_STATUS} /></td>
          <td style={{ minWidth: 190 }}>{a?.alert ? <><Pill tone={a.confirmed ? 'bad' : o.recurrence ? 'neutral' : 'warn'}>{a.confirmed ? 'Recurring' : o.recurrence ? 'Not recurring' : 'Same category as last year'}</Pill>
            <Select aria="Recurrence" value={o.recurrence} onChange={os(i, 'recurrence')} options={RECURRENCE.map(r => ({ value: r.id, label: r.label }))} blank="Classify…" bad={!o.recurrence} /></> : <span className="faint small">—</span>}</td>
          <td><EditBtn small onClick={() => up(x => { x.audits.observations.splice(i, 1); })}>Remove</EditBtn></td></tr>; })}
      </tbody></table></div>
      <div style={{ marginTop: 10 }}><EditBtn onClick={() => up(x => { x.audits.observations.push({ id: uid('o'), fy: x.audits.years[x.audits.years.length - 1]?.fy ?? null, category: '', text: '', priority: '', response: '', status: 'Open', recurrence: '' }); })}>Add an observation</EditBtn></div>
      <p className="small faint" style={{ marginTop: 8 }}>"Same finding", "same underlying cause" and "previous recommendation ineffective" count as recurring — the red flag behind floor control A.04.</p>
    </Panel>
  </>;
}

// ── Budget screen ─────────────────────────────────────────────────────
export function Budget({ c, up }: ViewProps) {
  const ceil = c.contribution.ceiling ?? 0, ccy = c.contribution.currency || '';
  const tot = COST_TYPES.reduce((a, k) => a + (c.budget.costs[k] ?? 0), 0);
  const risk = ELIGIBILITY.reduce((a, e) => a + (c.budget.items[e.id]?.found === 'yes' ? c.budget.items[e.id]?.amount ?? 0 : 0), 0);
  const appraisal = engType(c.engagement.type)?.appraisal;
  return <>
    <h1>Budget screen</h1>
    <p className="lead">The controller's eligibility screen. The full line-by-line recomputation belongs to the appraisal budget audit.</p>
    {!appraisal && <div className="notice info">Items found here raise exceptions only in appraisals. In follow-up, record ineligible expenditure as findings with an amount.</div>}
    <Panel title="Eligibility" right={<span>At risk: <b>{fmtN(risk)} {ccy}</b>{ceil ? ` · ${(risk / ceil * 100).toFixed(1)}% of ceiling` : ''}</span>}>
      <table><thead><tr><th>Item</th><th>Found?</th><th className="num">Amount</th><th>Budget line</th><th>Action before agreement</th></tr></thead><tbody>
        {ELIGIBILITY.map(e => { const it = c.budget.items[e.id] ?? { found: '', amount: null, ref: '', action: '' }; const s = (f: string) => (v: unknown) => up(x => { x.budget.items[e.id] = { ...it, [f]: v }; });
          return <tr key={e.id}><td>{e.label}</td><td><Seg aria={e.label} value={it.found} onChange={v => s('found')(v ?? '')} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]} /></td>
            <td style={{ width: 130 }}><Num aria="Amount" value={it.amount} onChange={s('amount')} /></td><td><Text aria="Budget line" value={it.ref} onChange={s('ref')} /></td><td><Text aria="Action" value={it.action} onChange={s('action')} /></td></tr>; })}
      </tbody></table>
    </Panel>
    <div className="grid2">
      <Panel title="Cost structure" right={<span className="small">Total {fmtN(tot)}{ceil ? ` · difference to ceiling ${fmtN(tot - ceil)}` : ''}</span>}>
        <table><tbody>{COST_TYPES.map(k => <tr key={k}><td>{k}</td><td style={{ width: 150 }}><Num aria={k} value={c.budget.costs[k] ?? null} onChange={v => up(x => { x.budget.costs[k] = v; })} /></td><td className="num" style={{ width: 70 }}>{tot && c.budget.costs[k] ? pct((c.budget.costs[k] ?? 0) / tot) : ''}</td></tr>)}</tbody></table>
      </Panel>
      <Panel title="Lines that must be present">
        <table><tbody>{MUSTS.map(m => <tr key={m.id}><td>{m.label}</td><td><Seg aria={m.label} value={c.budget.musts[m.id] ?? ''} onChange={v => up(x => { x.budget.musts[m.id] = (v ?? '') as string; })} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'na', label: 'N/A' }]} /></td></tr>)}</tbody></table>
      </Panel>
    </div>
  </>;
}

// ── Financial health ──────────────────────────────────────────────────
export function Finance({ c, up }: ViewProps) {
  const inds = finIndicators(c);
  return <>
    <h1>Financial health</h1>
    <p className="lead">A partner can have reserves on paper and still run out of cash. Enter figures from the latest accounts and forecasts. The limits are yours: set them under Methodology for the partner type and funding model.</p>
    <div className="grid2">
      <Panel title="Figures">
        <table><tbody>{FIN_INPUTS.map(f => <tr key={f.id}><td>{f.label}</td><td style={{ width: 170 }}><Num aria={f.label} value={c.finHealth[f.id] ?? null} onChange={v => up(x => { x.finHealth[f.id] = v; })} /></td></tr>)}</tbody></table>
      </Panel>
      <Panel title="Indicators">
        <table><thead><tr><th>Indicator</th><th className="num">Value</th><th>Level</th></tr></thead><tbody>
          {inds.map(i => <tr key={i.id}><td>{i.label}<div className="small faint">{i.help} · watch {i.thresholds.watch ?? '–'}, concern {i.thresholds.concern ?? '–'}</div></td>
            <td className="num nowrap">{i.value === null ? '–' : `${i.value.toFixed(i.unit === 'years' ? 0 : 1)}${i.unit === '%' ? '%' : i.unit === 'x' ? '×' : ' ' + i.unit}`}</td>
            <td>{i.level === 'na' ? <Pill tone="neutral">No data</Pill> : i.level === 'concern' ? <Pill tone="bad">Concern</Pill> : i.level === 'watch' ? <Pill tone="warn">Watch</Pill> : <Pill tone="good">Within limits</Pill>}</td></tr>)}
        </tbody></table>
      </Panel>
    </div>
  </>;
}

// ── Delivery check ────────────────────────────────────────────────────
export function Delivery({ c, up }: ViewProps) {
  const d = deliveryCheck(c);
  const s = (f: keyof Case['delivery']) => (v: unknown) => up(x => { (x.delivery as Record<string, unknown>)[f] = v; });
  return <>
    <h1>Delivery check</h1>
    <p className="lead">Accurate accounts can still hide a delivery problem. Compare the budget used with what was delivered and the time that has passed. A gap above {c.method.deliveryGap} points is an exception and calls for a joint look with the programme officer.</p>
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
export function CorruptionMap({ c, ev, up, go }: ViewProps) {
  const map = corruptionMap(c, ev.states);
  const S = Object.fromEntries(ev.states.map(s => [s.ctrl.id, s]));
  return <>
    <h1>Corruption map</h1>
    <p className="lead">The most likely corrupt acts, mapped to where they happen in the partner's processes. Coverage is set by the weakest linked control, and is "strong" only when every linked control is rated 4 or 5. Risks that need a donor response go in the register under the domain where they belong.</p>
    {map.map(l => { const note = c.corruption[l.id] ?? { comment: '', response: '' }; return <Panel key={l.id} title={<>{l.locus} <span className="small soft" style={{ fontFamily: 'var(--body)', fontWeight: 400 }}>· {l.act} · fraud triangle: {l.tri}</span></>} right={<Pill tone={covTone[l.cov]}>{COVERAGE_LABEL[l.cov]}</Pill>}>
      <div className="grid2">
        <div><div className="row" style={{ marginBottom: 8 }}>{l.controls.map(id => <button key={id} className="btn small" onClick={() => go('controls', id)} title={S[id]?.ctrl.title}>{id} <Rate v={S[id]?.effective} /></button>)}</div>
          <Field label="Controller comment"><Area rows={2} value={note.comment} onChange={v => up(x => { x.corruption[l.id] = { ...note, comment: v }; })} /></Field></div>
        <div className="beasts">{l.beasts.map(id => { const b = BEAST[id]; return b && <a key={id} className="beast" style={{ ['--c' as string]: b.colour }} href="https://ebazine.github.io/bestiary/" target="_blank" rel="noreferrer"><BeastImg file={b.portrait} /><div><b>{b.name}</b><span className="m">{b.method}</span><div style={{ marginTop: 4 }}>{b.observation}</div></div></a>; })}</div>
      </div>
    </Panel>; })}
  </>;
}

// ── Testing ───────────────────────────────────────────────────────────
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
    <p className="lead">Transactions, procurement files, cash and assets. A transaction counts as tested only when all six attributes have an answer.</p>
    <Seg aria="Testing section" value={tab} allowClear={false} onChange={v => setTab(String(v))} options={[{ value: 'sample', label: 'Population and sample' }, { value: 'txn', label: `Transactions (${st.complete}/${st.entered})` }, { value: 'proc', label: `Procurement files (${st.procComplete}/${st.proc})` }, { value: 'payroll', label: 'Payroll analytics' }, { value: 'cash', label: 'Cash count' }, { value: 'assets', label: 'Assets' }]} />
    <div style={{ height: 14 }} />
    {tab === 'sample' && <>
      <Panel title="Population">
        <div className="grid3">
          <Field label="Transactions in the population"><Num value={pop.count} onChange={ps('count')} /></Field>
          <Field label={`Value of the population (${ccy})`}><Num value={pop.value} onChange={ps('value')} /></Field>
          <Field label="Materiality per item"><Num value={pop.materiality} onChange={ps('materiality')} /></Field>
          <Field label="Period from"><Text type="date" value={pop.from} onChange={ps('from')} /></Field><Field label="to"><Text type="date" value={pop.to} onChange={ps('to')} /></Field>
          <Field label="Source (ledger extract, file name)"><Text value={pop.source} onChange={ps('source')} /></Field>
          <Field label="Population reconciled to the financial report?"><Seg aria="Population complete" value={pop.complete} onChange={v => ps('complete')(v ?? '')} options={YN} /></Field>
          <Field label="Selection method" wide hint="Combine all items above materiality, a risk-based selection and a random component."><Area rows={2} value={pop.method} onChange={ps('method')} /></Field>
        </div>
      </Panel>
      <Panel title="Sample">
        <p>Suggested size at <b>{level.toLowerCase()}</b> context risk: <b>{need}</b> transactions (set under Methodology). Tested so far: <b>{st.complete}</b>; coverage of the population value: <b>{pct(st.coverage)}</b>.</p>
        <div className="row"><Field label="Seed for the random part"><Text value={pop.seed} onChange={ps('seed')} placeholder="e.g. date and initials" /></Field>
          {pop.count ? <p style={{ marginTop: 18 }} className="small">Random item numbers: <span className="mono">{sampleNumbers(pop.count, Math.ceil(need / 3), pop.seed).join(', ')}</span></p> : null}</div>
        <p className="small faint">Exception rates from judgemental or risk-based samples describe the items tested; they cannot be projected onto the whole population.</p>
      </Panel>
    </>}
    {tab === 'txn' && <>
      <div className="tiles">
        <div className="tile"><span className="v">{st.complete}</span><span className="l">Tested completely</span></div>
        <div className={'tile ' + (st.incomplete ? 'warn' : '')}><span className="v">{st.incomplete}</span><span className="l">With unanswered attributes</span></div>
        <div className={'tile ' + (st.exceptions ? 'bad' : '')}><span className="v">{pct(st.rate)}</span><span className="l">Exception rate ({st.exceptions})</span></div>
        <div className="tile"><span className="v">{fmtN(st.questioned)}</span><span className="l">Amount questioned, {ccy}</span></div>
      </div>
      <div className="tablewrap"><table><thead><tr><th>Voucher</th><th>Date</th><th>Payee</th><th>Line</th><th className="num">Amount</th>{TXN_ATTRS.map((a, i) => <th key={i} title={a}>A{i + 1}</th>)}<th className="num">Questioned</th><th></th></tr></thead><tbody>
        {c.testing.txns.map((t, i) => { const s = (f: keyof Txn) => (v: unknown) => up(x => { (x.testing.txns[i] as unknown as Record<string, unknown>)[f] = v; }); return <tr key={t.id}>
          <td><Text aria="Voucher" value={t.voucher} onChange={s('voucher')} /></td><td><Text type="date" aria="Date" value={t.date} onChange={s('date')} /></td><td><Text aria="Payee" value={t.payee} onChange={s('payee')} /></td><td><Text aria="Line" value={t.line} onChange={s('line')} /></td>
          <td style={{ width: 110 }}><Num aria="Amount" value={t.amount} onChange={s('amount')} /></td>
          {TXN_ATTRS.map((a, k) => <td key={k}><Select aria={a} value={t.attrs[k] ?? ''} blank="?" bad={!t.attrs[k]} options={[{ value: 'pass', label: 'Pass' }, { value: 'fail', label: 'Fail' }, { value: 'na', label: 'N/A' }]} onChange={v => up(x => { const at = [...(x.testing.txns[i].attrs ?? [])]; at[k] = v; for (let j = 0; j < 6; j++) at[j] = at[j] ?? ''; x.testing.txns[i].attrs = at; })} /></td>)}
          <td style={{ width: 110 }}><Num aria="Questioned" value={t.questioned} onChange={s('questioned')} /></td><td><EditBtn small onClick={() => up(x => { x.testing.txns.splice(i, 1); })}>×</EditBtn></td></tr>; })}
      </tbody></table></div>
      <div className="row" style={{ marginTop: 10 }}><EditBtn kind="primary" onClick={() => up(x => { x.testing.txns.push({ id: uid('t'), voucher: '', date: '', payee: '', line: '', amount: null, basis: '', attrs: ['', '', '', '', '', ''], questioned: null, findingId: '' }); })}>Add a transaction</EditBtn>
        <span className="small soft">{TXN_ATTRS.map((a, i) => `A${i + 1} ${a}`).join(' · ')}</span></div>
    </>}
    {tab === 'proc' && <>
      {c.testing.proc.map((p, i) => { const s = (f: string) => (v: unknown) => up(x => { (x.testing.proc[i] as unknown as Record<string, unknown>)[f] = v; }); return <Panel key={p.id} title={p.ref || 'New procurement file'} right={<EditBtn small onClick={() => up(x => { x.testing.proc.splice(i, 1); })}>Remove</EditBtn>}>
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
      <table><thead><tr><th>Location</th><th>Date</th><th>Custodian</th><th>Counted by</th><th className="num">Book balance</th><th className="num">Cash counted</th><th className="num">Unreimbursed vouchers</th><th>Result</th><th></th></tr></thead><tbody>
        {c.testing.cash.map((k, i) => { const s = (f: string) => (v: unknown) => up(x => { (x.testing.cash[i] as unknown as Record<string, unknown>)[f] = v; }); const r = st.cash.find(y => y.x.id === k.id); return <tr key={k.id}>
          <td><Text aria="Location" value={k.location} onChange={s('location')} /></td><td><Text type="date" aria="Date" value={k.date} onChange={s('date')} /></td><td><Text aria="Custodian" value={k.custodian} onChange={s('custodian')} /></td><td><Text aria="Counted by" value={k.counter} onChange={s('counter')} /></td>
          <td><Num aria="Book" value={k.book} onChange={s('book')} /></td><td><Num aria="Cash" value={k.cash} onChange={s('cash')} /></td><td><Num aria="Vouchers" value={k.vouchers} onChange={s('vouchers')} /></td>
          <td>{r ? <Pill tone={r.flag === 'OK' ? 'good' : 'bad'}>{r.flag} {fmtN(r.diff)}</Pill> : '–'}</td><td><EditBtn small onClick={() => up(x => { x.testing.cash.splice(i, 1); })}>×</EditBtn></td></tr>; })}
      </tbody></table>
      <div style={{ marginTop: 10 }}><EditBtn onClick={() => up(x => { x.testing.cash.push({ id: uid('k'), location: '', date: '', custodian: '', counter: '', book: null, cash: null, vouchers: null }); })}>Add a count</EditBtn></div>
      <p className="small faint" style={{ marginTop: 8 }}>A difference above 1% of the book balance is High; above 5% Critical. The custodian is present but does not handle the cash.</p>
    </Panel>}
    {tab === 'assets' && <Panel title="Assets — register to floor and floor to register">
      <table><thead><tr><th>Tag</th><th>Description</th><th>Location in register</th><th>Found at</th><th>Donor-funded?</th><th>Match?</th><th>Note</th><th></th></tr></thead><tbody>
        {c.testing.assets.map((a, i) => { const s = (f: string) => (v: unknown) => up(x => { (x.testing.assets[i] as unknown as Record<string, unknown>)[f] = v; }); return <tr key={a.id}>
          <td><Text aria="Tag" value={a.tag} onChange={s('tag')} /></td><td><Text aria="Description" value={a.description} onChange={s('description')} /></td><td><Text aria="Register location" value={a.registerLocation} onChange={s('registerLocation')} /></td><td><Text aria="Found at" value={a.foundLocation} onChange={s('foundLocation')} /></td>
          <td>{yn(a.donor, s('donor'), 'Donor-funded')}</td><td>{yn(a.match, s('match'), 'Match')}</td><td><Text aria="Note" value={a.note} onChange={s('note')} /></td><td><EditBtn small onClick={() => up(x => { x.testing.assets.splice(i, 1); })}>×</EditBtn></td></tr>; })}
      </tbody></table>
      <div style={{ marginTop: 10 }}><EditBtn onClick={() => up(x => { x.testing.assets.push({ id: uid('as'), tag: '', description: '', registerLocation: '', foundLocation: '', donor: '', match: '', note: '' }); })}>Add an asset</EditBtn></div>
    </Panel>}
  </>;
}
