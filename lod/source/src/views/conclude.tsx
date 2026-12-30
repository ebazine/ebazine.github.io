import { useState } from 'react';
import type { ViewProps } from '../App';
import { CONCLUSION_LABEL, contextResult } from '../engine/assess';
import { decisionRecorded, dueOf, exceptionDone, findingActions, findingOpen, followUpIntensity, outputs, overdueDays, summary, today, VERDICT } from '../engine/decide';
import { ACTION_STATUS, ACTION_TYPES, CLOSED, DISBURSEMENT_QUESTIONS, engType } from '../engine/defaults';
import { CONTROL, DOMAIN, DOMAINS } from '../engine/library';
import { disbursement, DISB_LABEL } from '../engine/modules';
import { fingerprint, uid } from '../engine/newCase';
import type { Action, Case, Finding, Risk } from '../engine/types';
import { updateCase } from '../store';
import { Area, Btn, Check, EditBtn, Field, fmtN, nextId, Num, Panel, Pill, Seg, Select, Text } from '../ui/kit';
import { toneOf, Verdict } from './Overview';

// ── Exceptions ────────────────────────────────────────────────────────
export function Exceptions({ c, ev, up, go }: ViewProps) {
  const [show, setShow] = useState('open');
  const list = ev.exceptions.filter(e => show === 'all' || !exceptionDone(c, e));
  return <>
    <h1>Exceptions</h1>
    <p className="lead">Every red flag from the specialist modules lands here. Each needs a decision before the assessment can be finalised, so nothing found on one sheet is lost on the way to the conclusion.</p>
    <Seg aria="Show" value={show} allowClear={false} onChange={v => setShow(String(v))} options={[{ value: 'open', label: `Without decision (${ev.exceptions.filter(e => !exceptionDone(c, e)).length})` }, { value: 'all', label: `All (${ev.exceptions.length})` }]} />
    <div style={{ height: 12 }} />
    {!list.length ? <div className="panel empty">{show === 'open' ? 'Every exception has a decision.' : 'No exceptions raised.'}</div> :
      <div className="tablewrap"><table><thead><tr><th>Source</th><th>Exception</th><th style={{ width: 210 }}>Decision</th><th>Finding or explanation</th></tr></thead><tbody>
        {list.map(e => { const d = c.exceptions[e.id] ?? { disposition: '', note: '', findingId: '' }; const set = (p: Partial<typeof d>) => up(x => { x.exceptions[e.id] = { ...d, ...p }; });
          return <tr key={e.id}><td className="nowrap"><button className="btn small" onClick={() => go(e.view)}>{e.source}</button></td>
            <td>{e.weight === 'high' && <Pill tone="warn">Significant</Pill>} {e.text}</td>
            <td><Select aria="Decision" value={d.disposition} bad={!exceptionDone(c, e)} onChange={v => set({ disposition: v })} options={[{ value: 'rating', label: 'Reflected in a rating' }, { value: 'finding', label: 'Finding raised' }, { value: 'accepted', label: 'Accepted — explained' }, { value: 'not', label: 'Not an exception — explained' }]} /></td>
            <td>{d.disposition === 'finding' ? <div className="row" style={{ flexWrap: 'nowrap' }}><Select aria="Finding" value={d.findingId} onChange={v => set({ findingId: v })} options={c.findings.map(f => ({ value: f.id, label: `${f.id} ${f.title}` }))} />
              <EditBtn small onClick={() => { const id = nextId('F-', c.findings.map(f => f.id)); up(x => { x.findings.push({ id, controls: [], title: e.text.slice(0, 90), criteria: '', condition: e.text, cause: '', consequence: '', amount: null, severity: '', decision: { text: '', by: '', date: '' } }); x.exceptions[e.id] = { ...d, findingId: id }; }, `Finding ${id} raised from exception`); }}>New</EditBtn></div>
              : <Text aria="Explanation" value={d.note} bad={(d.disposition === 'accepted' || d.disposition === 'not') && !d.note.trim()} onChange={v => set({ note: v })} />}</td></tr>; })}
      </tbody></table></div>}
  </>;
}

// ── Findings and actions ──────────────────────────────────────────────
const blankAction = (findingId: string, id: string): Action => ({ id, findingId, type: '', text: '', owner: '', donorOfficer: '', originalDue: '', revisedDue: '', extensionReason: '', status: 'Open', implementationEvidence: '', verificationProcedure: '', verifier: '', verificationDate: '', closureNote: '', residualExposure: '', acceptanceAuthority: '' });
export function Findings({ c, up, sub }: ViewProps) {
  const ccy = c.contribution.currency || '';
  const sevTone = (s: string) => s === 'Critical' ? 'bad' : s === 'High' ? 'warn' : 'neutral';
  return <>
    <div className="spread"><h1>Findings and actions</h1>
      <EditBtn kind="primary" onClick={() => { const id = nextId('F-', c.findings.map(f => f.id)); up(x => { x.findings.push({ id, controls: [], title: '', criteria: '', condition: '', cause: '', consequence: '', amount: null, severity: '', decision: { text: '', by: '', date: '' } }); }, `Finding ${id} added`); }}>Add a finding</EditBtn></div>
    <p className="lead">One finding in five parts — criteria, condition, cause, consequence and recommendation — can lead to several actions, each with an owner, a deadline and verified closure. A partner's statement that something is done is not closure: verify it.</p>
    <div className="notice">Record facts, not identities. Do not name whistleblowers or survivors. A suspicion of corruption is reported to the donor's investigation function without delay — add a "Reporting obligation" action.</div>
    {!c.findings.length && <div className="panel empty">No findings yet. Raise them from a control, an exception, or here.</div>}
    {c.findings.map((f, i) => <FindingCard key={f.id} f={f} i={i} c={c} up={up} open={sub === f.id} ccy={ccy} tone={sevTone(f.severity)} />)}
  </>;
}
function FindingCard({ f, i, c, up, open, ccy, tone }: { f: Finding; i: number; c: Case; up: ViewProps['up']; open: boolean; ccy: string; tone: 'bad' | 'warn' | 'neutral' }) {
  const [exp, setExp] = useState(open || !f.title);
  const s = (k: keyof Finding) => (v: unknown) => up(x => { (x.findings[i] as unknown as Record<string, unknown>)[k] = v; });
  const acts = findingActions(c, f);
  const st = findingOpen(c, f);
  return <section className="panel" id={f.id}>
    <div className="spread" style={{ cursor: 'pointer' }} onClick={() => setExp(!exp)}>
      <div className="row"><span className="mono soft">{f.id}</span><b>{f.title || 'Untitled finding'}</b>{f.severity && <Pill tone={tone}>{f.severity}</Pill>}<Pill tone={st ? 'info' : 'good'}>{st ? `${acts.filter(a => !CLOSED(a.status)).length} open action(s)` : 'Closed'}</Pill>
        {f.amount ? <span className="small">{fmtN(f.amount)} {ccy}</span> : null}{acts.some(a => overdueDays(a) > 0) && <Pill tone="bad">Overdue</Pill>}</div>
      <button className="btn small" aria-expanded={exp}>{exp ? 'Collapse' : 'Open'}</button>
    </div>
    {exp && <div style={{ marginTop: 12 }}>
      <div className="grid3">
        <Field label="Title" wide><Text value={f.title} onChange={s('title')} /></Field>
        <Field label="Severity"><Select value={f.severity} onChange={s('severity')} options={['Critical', 'High', 'Medium', 'Low']} bad={!f.severity} /></Field>
        <Field label={`Amount concerned (${ccy})`} hint="Counted once in the exposure total"><Num value={f.amount} onChange={s('amount')} /></Field>
        <Field label="Controls"><Text value={f.controls.join(', ')} placeholder="e.g. P.02, O.07" onChange={v => s('controls')(v.split(/[,\s]+/).filter(Boolean).map(x => x.toUpperCase()))} /></Field>
      </div>
      {f.controls.some(id => !CONTROL[id]) && <p className="small" style={{ color: 'var(--bad)' }}>Unknown control ID: {f.controls.filter(id => !CONTROL[id]).join(', ')}</p>}
      <div className="grid2" style={{ marginTop: 10 }}>
        <Field label="Criteria — the rule, policy or clause"><Area value={f.criteria} onChange={s('criteria')} /></Field>
        <Field label="Condition — what you found, with document and location"><Area value={f.condition} onChange={s('condition')} bad={!f.condition.trim()} /></Field>
        <Field label="Cause"><Area value={f.cause} onChange={s('cause')} /></Field>
        <Field label="Consequence — quantified (amount and share of ceiling)"><Area value={f.consequence} onChange={s('consequence')} /></Field>
      </div>
      {f.severity === 'Critical' && <div className="panel" style={{ background: 'var(--bad-bg)', marginTop: 12 }}>
        <b>Critical finding.</b> It blocks any positive recommendation until all its actions are verified closed, or a management decision is recorded here.
        <div className="grid3" style={{ marginTop: 8 }}><Field label="Management decision" wide><Area rows={2} value={f.decision.text} onChange={v => up(x => { x.findings[i].decision.text = v; })} /></Field>
          <Field label="Decided by"><Text value={f.decision.by} onChange={v => up(x => { x.findings[i].decision.by = v; })} /></Field><Field label="Date"><Text type="date" value={f.decision.date} onChange={v => up(x => { x.findings[i].decision.date = v; }, decisionRecorded({ ...f, decision: { ...f.decision, date: v } }) ? `Management decision recorded on ${f.id}` : undefined)} /></Field></div>
      </div>}
      <h3>Actions</h3>
      {acts.map(a => <ActionRow key={a.id} a={a} c={c} up={up} />)}
      <div className="row"><EditBtn onClick={() => { const id = nextId('A-', c.actions.map(a => a.id)); up(x => { x.actions.push(blankAction(f.id, id)); }); }}>Add an action</EditBtn>
        <EditBtn kind="danger" small onClick={() => { if (confirm(`Delete ${f.id} and its actions?`)) up(x => { x.findings = x.findings.filter(y => y.id !== f.id); x.actions = x.actions.filter(y => y.findingId !== f.id); }, `Finding ${f.id} deleted`); }}>Delete finding</EditBtn></div>
    </div>}
  </section>;
}
function ActionRow({ a, c, up }: { a: Action; c: Case; up: ViewProps['up'] }) {
  const i = c.actions.findIndex(x => x.id === a.id);
  const s = (k: keyof Action) => (v: unknown) => up(x => { (x.actions[i] as unknown as Record<string, unknown>)[k] = v; });
  const closing = a.status === 'Closed – verified', accepting = a.status === 'Closed – risk accepted';
  const od = overdueDays(a);
  return <div className="panel" style={{ background: 'var(--well)' }}>
    <div className="grid3">
      <Field label={`${a.id} — type`}><Select value={a.type} bad={!a.type} onChange={s('type')} options={ACTION_TYPES.map(t => ({ value: t.id, label: t.label }))} /></Field>
      <Field label="Status"><Select value={a.status} blank={null} onChange={v => up(x => { x.actions[i].status = v; }, `${a.id} status: ${v}`)} options={ACTION_STATUS} /></Field>
      <Field label="Owner (partner or person)"><Text value={a.owner} bad={!a.owner.trim()} onChange={s('owner')} /></Field>
      <Field label="Action" wide><Area rows={2} value={a.text} bad={!a.text.trim()} onChange={s('text')} /></Field>
      <Field label="Responsible at the donor"><Text value={a.donorOfficer} onChange={s('donorOfficer')} /></Field>
      <Field label="Original deadline"><Text type="date" value={a.originalDue} bad={!a.originalDue} onChange={s('originalDue')} /></Field>
      <Field label="Revised deadline" hint={od ? `${od} days overdue` : undefined}><Text type="date" value={a.revisedDue} onChange={s('revisedDue')} /></Field>
      {a.revisedDue && <Field label="Reason for extension" wide><Text value={a.extensionReason} bad={!a.extensionReason.trim()} onChange={s('extensionReason')} /></Field>}
      {(a.status === 'Implemented – to verify' || closing || accepting) && <>
        <Field label="Implementation evidence" wide><Text value={a.implementationEvidence} bad={!a.implementationEvidence.trim()} onChange={s('implementationEvidence')} /></Field>
        <Field label="Verification procedure"><Text value={a.verificationProcedure} onChange={s('verificationProcedure')} /></Field>
        <Field label="Verified by"><Text value={a.verifier} bad={closing && !a.verifier.trim()} onChange={s('verifier')} /></Field>
        <Field label="Verification date"><Text type="date" value={a.verificationDate} bad={closing && !a.verificationDate} onChange={s('verificationDate')} /></Field></>}
      {accepting && <><Field label="Remaining exposure"><Text value={a.residualExposure} onChange={s('residualExposure')} /></Field><Field label="Risk accepted by"><Text value={a.acceptanceAuthority} bad={!a.acceptanceAuthority.trim()} onChange={s('acceptanceAuthority')} /></Field></>}
      {(closing || accepting) && <Field label="Closure justification" wide><Text value={a.closureNote} onChange={s('closureNote')} /></Field>}
    </div>
    <div style={{ marginTop: 6 }}><EditBtn small kind="danger" onClick={() => up(x => { x.actions.splice(i, 1); })}>Remove action</EditBtn></div>
  </div>;
}

// ── Risk register ─────────────────────────────────────────────────────
export function Risks({ c, up }: ViewProps) {
  const m = c.method;
  const level = (r: Risk) => r.likelihood && r.consequence ? m.riskMatrix[r.likelihood - 1][r.consequence - 1] : '';
  const lt = (l: string) => l === 'Very high' ? 'bad' : l === 'High' ? 'warn' : l === 'Low' ? 'good' : 'neutral';
  return <>
    <div className="spread"><h1>Risk register</h1><EditBtn kind="primary" onClick={() => up(x => { x.risks.push({ id: nextId('R-', x.risks.map(r => r.id)), domain: '', source: '', name: '', description: '', likelihood: null, consequence: null, response: '', measure: '', owner: '', when: '', status: 'Active' }); })}>Add a risk</EditBtn></div>
    <p className="lead">The donor's own register. A risk is a future uncertainty, not a current weakness. Value it at the current situation, never after planned measures. Register only what the donor itself monitors or mitigates — never import the partner's matrix — and file corruption risks under the domain where they belong.</p>
    {c.risks.map((r, i) => { const s = (k: keyof Risk) => (v: unknown) => up(x => { (x.risks[i] as unknown as Record<string, unknown>)[k] = v; }); const l = level(r); return <section key={r.id} className="panel">
      <div className="spread"><div className="row"><span className="mono soft">{r.id}</span><b>{r.name || 'New risk'}</b>{l && <Pill tone={lt(l)}>{l}</Pill>}</div><EditBtn small kind="danger" onClick={() => up(x => { x.risks.splice(i, 1); })}>Remove</EditBtn></div>
      <div className="grid3" style={{ marginTop: 10 }}>
        <Field label="Risk name — one sentence stating the uncertainty" wide><Text value={r.name} bad={!r.name.trim()} onChange={s('name')} /></Field>
        <Field label="Domain"><Select value={r.domain} onChange={s('domain')} options={DOMAINS.map(d => ({ value: d.code, label: `${d.code} · ${d.name}` }))} /></Field>
        <Field label="Description: cause → event → consequence" wide><Area rows={2} value={r.description} bad={!r.description.trim()} onChange={s('description')} /></Field>
        <Field label="Source (finding, control)"><Text value={r.source} onChange={s('source')} /></Field>
        <Field label="Likelihood"><Select value={r.likelihood ? String(r.likelihood) : ''} bad={!r.likelihood} onChange={v => s('likelihood')(v ? Number(v) : null)} options={m.likelihoodLabels.map((t, k) => ({ value: String(k + 1), label: `${k + 1} — ${t}` }))} /></Field>
        <Field label="Consequence"><Select value={r.consequence ? String(r.consequence) : ''} bad={!r.consequence} onChange={v => s('consequence')(v ? Number(v) : null)} options={m.consequenceLabels.map((t, k) => ({ value: String(k + 1), label: `${k + 1} — ${t}` }))} /></Field>
        <Field label="Response"><Select value={r.response} bad={!r.response} onChange={s('response')} options={['Accept and monitor', 'Mitigate – agreement', 'Mitigate – dialogue', 'Mitigate – other']} /></Field>
        <Field label="Measure — who at the donor does what" wide><Area rows={2} value={r.measure} bad={!r.measure.trim()} onChange={s('measure')} /></Field>
        <Field label="Responsible at the donor"><Text value={r.owner} bad={!r.owner.trim()} onChange={s('owner')} /></Field>
        <Field label="When or how often"><Text value={r.when} bad={!r.when.trim()} onChange={s('when')} /></Field>
        <Field label="Status or next review"><Text value={r.status} onChange={s('status')} /></Field>
      </div></section>; })}
    {!c.risks.length && <Panel><Check checked={c.noDonorRisks.confirmed} onChange={v => up(x => { x.noDonorRisks.confirmed = v; })} label="The donor needs no risk response of its own for this contribution" />
      {c.noDonorRisks.confirmed && <Field label="Why"><Area value={c.noDonorRisks.reason} bad={!c.noDonorRisks.reason.trim()} onChange={v => up(x => { x.noDonorRisks.reason = v; })} /></Field>}</Panel>}
    <Panel title="Matrix in use"><table style={{ maxWidth: 620 }}><thead><tr><th></th>{m.consequenceLabels.map((t, k) => <th key={k}>{k + 1} {t}</th>)}</tr></thead><tbody>
      {m.likelihoodLabels.map((t, k) => <tr key={k}><th>{k + 1} {t}</th>{m.riskMatrix[k].map((v, j) => <td key={j}><Pill tone={lt(v)}>{v}</Pill></td>)}</tr>)}</tbody></table>
      <p className="small faint" style={{ marginTop: 8 }}>Match these labels to your organisation's risk scale; change them under Methodology.</p></Panel>
  </>;
}

// ── Disbursement readiness ────────────────────────────────────────────
export function Disbursement({ c, up }: ViewProps) {
  return <>
    <div className="spread"><h1>Disbursement readiness</h1><EditBtn kind="primary" onClick={() => up(x => { x.tranches.push({ id: uid('t'), label: `Disbursement ${x.tranches.length + 1}`, amount: null, date: '', answers: {}, note: '' }); })}>Add a disbursement</EditBtn></div>
    <p className="lead">A partner can have adequate capacity and still not be ready for the next tranche. The recommendation follows the answers; the decision stays with whoever holds the delegation.</p>
    {c.tranches.map((t, i) => { const d = disbursement(t); return <Panel key={t.id} title={t.label} right={<Pill tone={d.code === 'proceed' ? 'good' : d.code === 'conditions' ? 'warn' : d.code === 'pending' ? 'neutral' : 'bad'}>{DISB_LABEL[d.code]}</Pill>}>
      <div className="grid3"><Field label="Label"><Text value={t.label} onChange={v => up(x => { x.tranches[i].label = v; })} /></Field><Field label="Amount"><Num value={t.amount} onChange={v => up(x => { x.tranches[i].amount = v; })} /></Field><Field label="Planned date"><Text type="date" value={t.date} onChange={v => up(x => { x.tranches[i].date = v; })} /></Field></div>
      <table style={{ marginTop: 10 }}><tbody>{DISBURSEMENT_QUESTIONS.map(q => { const a = t.answers[q.id] ?? { a: '', note: '' }; return <tr key={q.id}><td>{q.text}{q.critical && <span className="tag" style={{ marginLeft: 6 }}>key</span>}</td>
        <td><Seg aria={q.text} value={a.a} onChange={v => up(x => { x.tranches[i].answers[q.id] = { ...a, a: (v ?? '') as string }; })} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'na', label: 'N/A' }]} /></td>
        <td><Text aria="Note" value={a.note} onChange={v => up(x => { x.tranches[i].answers[q.id] = { ...a, note: v }; })} /></td></tr>; })}</tbody></table>
      {d.reasons.length > 0 && <p className="small" style={{ marginTop: 8 }}><b>Because:</b> {d.reasons.join('; ')}</p>}
      <Field label="Note to the decision-maker"><Area rows={2} value={t.note} onChange={v => up(x => { x.tranches[i].note = v; })} /></Field>
    </Panel>; })}
    {!c.tranches.length && <div className="panel empty">No disbursement assessed yet.</div>}
  </>;
}

// ── Conclusions ───────────────────────────────────────────────────────
export function Conclusions({ c, ev, up, go }: ViewProps) {
  const sm = summary(c, ev);
  const fu = followUpIntensity(c, ev.overall);
  const [busy, setBusy] = useState(false);
  const appraisal = engType(c.engagement.type)?.appraisal;
  const finalise = async () => { setBusy(true); const hash = await fingerprint({ ...c, status: 'final' }); updateCase(c.id, x => { x.status = 'final'; x.finalised = { date: today(), by: x.engagement.controller, hash }; }, `Finalised; fingerprint ${hash.slice(0, 16)}`); setBusy(false); };
  return <>
    <h1>Conclusions</h1>
    <Verdict ev={ev} />
    <Panel title="Readiness — before a positive recommendation">
      <ul className="checks">{ev.checks.map(x => <li key={x.id}><span className={x.ok ? 'ok' : 'no'}>{x.ok ? '✓' : '✕'}</span><span>{x.label}{!x.ok && <div className="small soft">{x.detail}</div>}</span>{!x.ok && <button className="btn small" onClick={() => go(x.view)}>Go</button>}</li>)}</ul>
      <p className="small faint" style={{ marginTop: 8 }}>A negative conclusion or an escalation is possible at any stage; only a positive recommendation waits for these checks.</p>
    </Panel>
    <Panel title="Domain conclusions" right={<span>Overall: <Pill tone={toneOf(ev.overall)}>{CONCLUSION_LABEL[ev.overall]}</Pill></span>}>
      <div className="tablewrap"><table><thead><tr><th>Domain</th><th>Done</th><th className="num">Avg (info)</th><th>Computed</th><th>Why</th><th>Override</th></tr></thead><tbody>
        {ev.domains.filter(d => d.inScope).map(d => { const o = c.overrides[d.code] ?? { conclusion: '', reason: '', approver: '', date: '' }; const so = (p: Partial<typeof o>, log?: string) => up(x => { x.overrides[d.code] = { ...o, ...p }; }, log);
          return <tr key={d.code}><td><b>{DOMAIN[d.code].name}</b></td><td className="nowrap">{d.addressed}/{d.inScope}</td><td className="num">{d.average?.toFixed(2) ?? '–'}</td>
            <td><Pill tone={toneOf(d.computed)}>{CONCLUSION_LABEL[d.computed]}</Pill>{d.overridden && <div style={{ marginTop: 4 }}><Pill tone={toneOf(d.conclusion)}>Override: {CONCLUSION_LABEL[d.conclusion]}</Pill></div>}</td>
            <td className="small">{d.reasons.join('; ') || '—'}</td>
            <td style={{ minWidth: 230 }}><Select aria="Override" value={o.conclusion} blank="No override" onChange={v => so({ conclusion: v }, v ? `Override on ${d.code} proposed: ${v}` : `Override on ${d.code} removed`)} options={(['adequate', 'conditions', 'cannotAssess', 'inadequate'] as const).map(k => ({ value: k, label: CONCLUSION_LABEL[k] }))} />
              {o.conclusion && <div style={{ display: 'grid', gap: 4, marginTop: 4 }}><Text aria="Reason" placeholder="Reason (compensating controls, judgement)" value={o.reason} bad={!o.reason.trim()} onChange={v => so({ reason: v })} />
                <div className="row" style={{ flexWrap: 'nowrap' }}><Text aria="Approved by" placeholder="Approved by" value={o.approver} bad={!o.approver.trim()} onChange={v => so({ approver: v })} /><Text type="date" aria="Date" value={o.date} bad={!o.date} onChange={v => so({ date: v })} /></div></div>}</td></tr>; })}
      </tbody></table></div>
    </Panel>
    {fu && <Panel title="Follow-up intensity"><p>{fu}</p></Panel>}
    {appraisal && <Panel title="Follow-up plan — what, how, who" right={<EditBtn small onClick={() => up(x => { x.followUp.push({ what: '', how: '', who: '', when: '' }); })}>Add a line</EditBtn>}>
      <table><thead><tr><th>What</th><th>How (source and timing)</th><th>Who</th><th>When</th><th></th></tr></thead><tbody>{c.followUp.map((f, i) => { const s = (k: keyof typeof f) => (v: string) => up(x => { x.followUp[i][k] = v; }); return <tr key={i}>
        <td><Text aria="What" value={f.what} onChange={s('what')} /></td><td><Text aria="How" value={f.how} onChange={s('how')} /></td><td><Text aria="Who" value={f.who} onChange={s('who')} /></td><td><Text aria="When" value={f.when} onChange={s('when')} /></td><td><EditBtn small onClick={() => up(x => { x.followUp.splice(i, 1); })}>×</EditBtn></td></tr>; })}</tbody></table>
      {!c.followUp.length && <p className="soft">Add the conditions precedent, the annual audit, special conditions, register measures and dialogue issues, with who follows each up.</p>}
    </Panel>}
    <Panel title="Draft decision-memo summary" right={<span className="small faint">Edit before use.</span>}>
      <p>{sm.en}</p><Btn small onClick={() => navigator.clipboard?.writeText(sm.en)}>Copy</Btn>
    </Panel>
    <Panel title="Review and finalisation">
      <div className="grid3">
        <Field label="Quality reviewer"><Text value={c.qa.reviewer} onChange={v => up(x => { x.qa.reviewer = v; })} /></Field>
        <Field label="Review date"><Text type="date" value={c.qa.date} onChange={v => up(x => { x.qa.date = v; })} /></Field>
        <Field label="Signed off"><Check checked={c.qa.signed} onChange={v => up(x => { x.qa.signed = v; if (v) x.status = 'reviewed'; }, v ? `Quality review signed by ${c.qa.reviewer || 'reviewer'}` : 'Quality sign-off withdrawn')} label="The reviewer has checked consistency, evidence and conclusions" /></Field>
        <Field label="Reviewer's comments" wide><Area value={c.qa.comment} onChange={v => up(x => { x.qa.comment = v; })} /></Field>
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        {c.status === 'draft' && <EditBtn onClick={() => up(x => { x.status = 'review'; }, 'Submitted for review')}>Submit for review</EditBtn>}
        {c.status !== 'final' ? <Btn kind="primary" disabled={busy || !ev.checks.every(x => x.ok) && !['NOT_RECOMMENDED', 'REJECT_GATE', 'UNSATISFACTORY', 'ESCALATE'].includes(ev.verdict)} onClick={finalise}
          title="Locks the case and records a fingerprint. A negative conclusion can be finalised at any time; a positive one only when every check passes.">Finalise and lock</Btn>
          : <><Pill tone="good">Final {c.finalised?.date} · fingerprint {c.finalised?.hash.slice(0, 16)}…</Pill>
            <Btn onClick={async () => { const h = await fingerprint({ ...c, status: 'final' }); alert(h === c.finalised?.hash ? 'Fingerprint matches: the case is unchanged since it was finalised.' : 'Fingerprint does NOT match: the case has changed since it was finalised.'); }}>Verify fingerprint</Btn>
            <Btn onClick={() => { const why = prompt('Why reopen this case? The reason goes into the audit trail.'); if (why?.trim()) updateCase(c.id, x => { x.status = 'draft'; x.finalised = null; }, `Reopened: ${why.trim()}`); }}>Reopen</Btn></>}
      </div>
      <p className="small faint" style={{ marginTop: 8 }}>Verdict now: {VERDICT[ev.verdict].text}. The fingerprint (SHA-256) lets anyone confirm later that the finalised case has not been altered.</p>
    </Panel>
  </>;
}

// ── Outputs ───────────────────────────────────────────────────────────
export function Outputs({ c, ev }: ViewProps) {
  const o = outputs(c, ev);
  const copy = (rows: string[]) => navigator.clipboard?.writeText(rows.join('\n'));
  const block = (title: string, type: string, hint: string) => { const list = o.byType[type] ?? []; const rows = list.map((a, k) => `${k + 1}. ${a.text}${dueOf(a) ? ` (by ${dueOf(a)})` : ''} [${a.findingId}]`);
    return <Panel key={type} title={`${title} (${list.length})`} right={list.length ? <Btn small onClick={() => copy(rows)}>Copy</Btn> : undefined}>
      <p className="small faint">{hint}</p>{!list.length ? <p className="soft">None.</p> : <ol>{list.map(a => <li key={a.id}>{a.text} <span className="small soft">— {a.owner}{dueOf(a) ? `, by ${dueOf(a)}` : ''} · {a.findingId} · {a.status}</span></li>)}</ol>}</Panel>; };
  const irl = [...o.irl.map(r => `${r.id} ${r.title}: ${r.request}`), ...(o.byType.info ?? []).map(a => `${a.findingId}: ${a.text}`)];
  return <>
    <h1>Outputs</h1>
    <p className="lead">Lists built from findings, actions and ratings. Copy them into your grant management system, the agreement, the annual review agenda, the letter to the partner or a review ToR. Nothing is cut off: every item appears.</p>
    {block('Conditions precedent', 'cp', 'Met before decision or agreement; record them in your grant management system')}
    {block('Special conditions in the agreement', 'sc', 'Regulated during implementation; record them in your grant management system')}
    {block('Dialogue issues', 'dialogue', 'For the annual review agenda')}
    <Panel title={`Information Request List (${irl.length})`} right={irl.length ? <Btn small onClick={() => copy(irl.map((x, k) => `${k + 1}. ${x}`))}>Copy</Btn> : undefined}>
      <p className="small faint">Every control marked "not provided", plus requests from findings. Usable as sent.</p>
      {!irl.length ? <p className="soft">None.</p> : <ol>{irl.map((x, k) => <li key={k}>{x}</li>)}</ol>}</Panel>
    {block('Internal control review — scope items', 'icr', 'For the ToR of a commissioned review')}
    <Panel title={`Candidate review scope — floor and critical controls at 2 or below (${o.icrCandidates.length})`}>{!o.icrCandidates.length ? <p className="soft">None.</p> : <ul>{o.icrCandidates.map(x => <li key={x.id}>{x.id} {x.title} — rated {x.effective}</li>)}</ul>}</Panel>
    {block('Management-letter points to the partner', 'ml', 'Partner actions verified at the next follow-up')}
    {block('Financial reviews and recoveries', 'financial', 'Eligibility of costs; possible repayment')}
    {block('Reporting obligations', 'report', "Suspicions reported to the donor's investigation function")}
    {block('Risk register responses', 'risk', 'Measures that belong in the register')}
  </>;
}
