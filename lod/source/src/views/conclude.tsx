import { useState } from 'react';
import type { ViewProps } from '../App';
import { CONCLUSION_LABEL } from '../engine/assess';
import { closedLoosely, decisionRecorded, dueOf, exceptionDone, findingActions, findingOpen, followUpIntensity, outputs, overdueDays, summary, today } from '../engine/decide';
import { ACTION_STATUS, ACTION_TYPES, CLOSED, DISBURSEMENT_QUESTIONS, engType } from '../engine/defaults';
import { CONTROL, DOMAIN, DOMAINS } from '../engine/library';
import { disbursement, DISB_LABEL } from '../engine/modules';
import { partnerPlan, PRIORITIES, priorityOf, suggestedDue } from '../engine/plan';
import { fingerprint, uid } from '../engine/newCase';
import type { Action, Case, Finding, Risk } from '../engine/types';
import { updateCase } from '../store';
import { Area, Btn, Check, Choice, EditBtn, Empty, Field, Fold, fmtN, More, nextId, Note, Num, Panel, Pill, Scroll, Seg, Select, Text } from '../ui/kit';
import { Reason, toneOf, Verdict } from './Overview';
import { SpotTable } from './SpotCheck';

export const blankFinding = (id: string, p: Partial<Finding> = {}): Finding => ({ id, controls: [], title: '', criteria: '', condition: '', cause: '', consequence: '', amount: null, severity: '', decision: { text: '', by: '', date: '' }, ...p });

// ── Red flags ─────────────────────────────────────────────────────────
export function Exceptions({ c, ev, up, go }: ViewProps) {
  const [all, setAll] = useState(false);
  // A flag decided on this visit stays in view, so its explanation can still be written.
  const [kept, setKept] = useState<string[]>([]);
  const open = ev.exceptions.filter(e => !exceptionDone(c, e)), list = ev.exceptions.filter(e => all || kept.includes(e.id) || !exceptionDone(c, e));
  return <>
    <h1>Red flags</h1>
    <p className="lead">Lod collects every warning sign from your answers here. Say what each one means, so that nothing gets lost on the way to the conclusion.</p>
    <div className="row toolbar"><span>{open.length ? <b>{open.length} to decide on</b> : ev.exceptions.length ? <b>All {ev.exceptions.length} decided</b> : null}</span>{ev.exceptions.length > open.length && <Check checked={all} onChange={setAll} label={`Show decided ones (${ev.exceptions.length - open.length})`} />}</div>
    {!list.length && <Empty title={ev.exceptions.length ? 'Every red flag has a decision' : 'No red flags so far'}>{!ev.exceptions.length && 'They appear here when an answer or a test points to a problem.'}</Empty>}
    {list.map(e => { const d = c.exceptions[e.id] ?? { disposition: '', note: '', findingId: '' }; const set = (p: Partial<typeof d>) => { setKept(k => k.includes(e.id) ? k : [...k, e.id]); up(x => { x.exceptions[e.id] = { ...d, ...p }; }); };
      const make = () => { const id = nextId('F-', c.findings.map(f => f.id)); setKept(k => [...k, e.id]); up(x => { x.findings.push(blankFinding(id, { title: e.text.slice(0, 90), condition: e.condition ?? e.text, amount: e.amount ?? null, controls: e.controls ?? [] })); x.exceptions[e.id] = { ...d, disposition: 'finding', findingId: id }; }, `Finding ${id} raised from red flag`); };
      const explain = d.disposition === 'accepted' || d.disposition === 'not';
      return <section key={e.id} className="panel flag">
        <div className="spread"><h2>{e.text}</h2>{exceptionDone(c, e) ? <Pill tone="good">Decided</Pill> : e.weight === 'high' && <Pill tone="warn">Significant</Pill>}</div>
        <p className="small soft">From <button className="link" onClick={() => go(e.view, e.sub)}>{e.source.toLowerCase()}</button></p>
        <Choice aria={`Decision: ${e.text}`} cols={4} value={d.disposition} onChange={v => set({ disposition: v ?? '' })} options={[{ value: 'finding', label: 'It is a finding', text: 'Something must be done' }, { value: 'rating', label: 'Already counted', text: 'A rating reflects it' }, { value: 'accepted', label: 'We accept it', text: 'Explain why' }, { value: 'not', label: 'Not a problem', text: 'Explain why' }]} />
        {d.disposition === 'finding' && <div className="row gap"><Select aria="Finding" value={d.findingId} bad={!exceptionDone(c, e)} blank="Choose a finding…" onChange={v => set({ findingId: v })} options={c.findings.map(f => ({ value: f.id, label: `${f.id} ${f.title}` }))} />
          {!d.findingId ? <EditBtn onClick={make}>Create a new finding</EditBtn> : <Btn onClick={() => go('findings', d.findingId)}>Open it</Btn>}</div>}
        {d.disposition && d.disposition !== 'finding' && <div className="gap"><Text aria="Explanation" value={d.note} placeholder={explain ? 'Why?' : 'Which rating? (optional)'} bad={explain && !d.note.trim()} onChange={v => set({ note: v })} /></div>}
      </section>; })}
  </>;
}

// ── Findings and actions ──────────────────────────────────────────────
export const blankAction = (findingId: string, id: string): Action => ({ id, findingId, type: '', text: '', owner: '', donorOfficer: '', originalDue: '', revisedDue: '', extensionReason: '', status: 'Open', implementationEvidence: '', verificationProcedure: '', verifier: '', verificationDate: '', closureNote: '', residualExposure: '', acceptanceAuthority: '' });
const sevTone = (s: string) => s === 'Critical' ? 'bad' as const : s === 'High' ? 'warn' as const : 'neutral' as const;
/** What a finding still lacks, in words. */
function lacks(c: Case, f: Finding): string[] {
  const a = findingActions(c, f);
  return [!f.title.trim() && 'a title', !f.condition.trim() && 'what you found', !f.severity && 'a severity', !a.length && 'an action', a.some(x => !x.type || !x.text.trim() || !x.owner.trim() || !dueOf(x)) && 'details of an action', a.some(closedLoosely) && 'proof for a closed action'].filter(Boolean) as string[];
}
export function Findings({ c, up, go, sub }: ViewProps) {
  const add = () => { const id = nextId('F-', c.findings.map(f => f.id)); up(x => { x.findings.push(blankFinding(id)); }, `Finding ${id} added`); go('findings', id); };
  const rank = { Critical: 0, High: 1, '': 2, Medium: 3, Low: 4 };
  const order = c.findings.map((f, i) => ({ f, i })).sort((a, b) => Number(!findingOpen(c, a.f)) - Number(!findingOpen(c, b.f)) || rank[a.f.severity] - rank[b.f.severity]);
  return <>
    <div className="spread"><h1>Findings</h1><div className="row">{c.findings.length > 0 && <Btn onClick={() => go('slides')}>Make slides</Btn>}<EditBtn kind="primary" onClick={add}>Add a finding</EditBtn></div></div>
    <p className="lead">What is wrong, and what you recommend. The partner's response comes under Action plan. Write facts, not names of whistleblowers or survivors.</p>
    <div className="notice"><b>Do you suspect corruption?</b> Report it to the donor's investigation function at once. Then add it here as a critical finding with the action “Reporting obligation”.</div>
    {!c.findings.length && <Empty title="No findings yet">Raise one from a control or a red flag, or add it here.</Empty>}
    {order.map(({ f, i }) => <FindingCard key={f.id + (sub === f.id ? '*' : '')} f={f} i={i} c={c} up={up} open={sub === f.id} />)}
  </>;
}
function FindingCard({ f, i, c, up, open }: { f: Finding; i: number; c: Case; up: ViewProps['up']; open: boolean }) {
  const s = (k: keyof Finding) => (v: unknown) => up(x => { (x.findings[i] as unknown as Record<string, unknown>)[k] = v; });
  const acts = findingActions(c, f), isOpen = findingOpen(c, f), miss = lacks(c, f), ccy = c.contribution.currency || '', n = acts.filter(a => !CLOSED(a.status)).length;
  return <Fold id={f.id} start={open} head={<><span className="mono soft">{f.id}</span><b>{f.title || 'New finding'}</b>{f.severity && <Pill tone={sevTone(f.severity)}>{f.severity}</Pill>}{!isOpen && <Pill tone="good">Closed</Pill>}{acts.some(a => overdueDays(a) > 0) && <Pill tone="bad">Overdue</Pill>}
    <span className="small soft">{miss.length ? `Needs ${miss.join(', ')}` : [isOpen && `${n} open ${n === 1 ? 'action' : 'actions'}`, f.amount && `${fmtN(f.amount)} ${ccy}`].filter(Boolean).join(' · ')}</span></>}>
    <div className="stack">
      <Field label="Title"><Text value={f.title} bad={!f.title.trim()} onChange={s('title')} /></Field>
      <div className="field"><span>How serious is it?</span><Seg aria="Severity" value={f.severity} onChange={v => s('severity')(v ?? '')} options={(['Critical', 'High', 'Medium', 'Low'] as const).map(v => ({ value: v, label: v }))} /></div>
      {f.severity === 'Critical' && <div className="notice bad"><p><b>This blocks a positive recommendation</b> until every action is verified as closed, or management's decision is recorded here.</p>
        <div className="grid2"><Field label="Management decision" wide><Area rows={2} value={f.decision.text} onChange={v => up(x => { x.findings[i].decision.text = v; })} /></Field>
          <Field label="Decided by"><Text value={f.decision.by} onChange={v => up(x => { x.findings[i].decision.by = v; })} /></Field><Field label="Date"><Text type="date" value={f.decision.date} onChange={v => up(x => { x.findings[i].decision.date = v; }, decisionRecorded({ ...f, decision: { ...f.decision, date: v } }) ? `Management decision recorded on ${f.id}` : undefined)} /></Field></div></div>}
      <div className="grid2">
        <Field label="What did you find?" hint="The condition, with document and page"><Area value={f.condition} onChange={s('condition')} bad={!f.condition.trim()} /></Field>
        <Field label="What should it have been?" hint="The criteria: rule, policy or clause"><Area value={f.criteria} onChange={s('criteria')} /></Field>
        <Field label="Why did it happen?" hint="The cause"><Area value={f.cause} onChange={s('cause')} /></Field>
        <Field label="What does it lead to?" hint="The consequence, in money where you can"><Area value={f.consequence} onChange={s('consequence')} /></Field>
        <Field label={`Amount concerned ${ccy && `(${ccy})`}`}><Num value={f.amount} onChange={s('amount')} /></Field>
        <Field label="Controls concerned" hint={f.controls.some(id => !CONTROL[id]) ? `Unknown: ${f.controls.filter(id => !CONTROL[id]).join(', ')}` : f.controls.map(id => CONTROL[id].title).join('; ') || undefined}><ControlIds value={f.controls} onChange={s('controls')} /></Field>
      </div>
    </div>
    <h2 className="pt gap">Recommendations</h2>
    {acts.map(a => <ActionRow key={a.id} a={a} c={c} up={up} />)}
    <div className="spread"><EditBtn onClick={() => { const id = nextId('A-', c.actions.map(a => a.id)); up(x => { x.actions.push(blankAction(f.id, id)); }); }}>Add a recommendation</EditBtn>
      <EditBtn kind="danger" small onClick={() => up(x => { x.findings = x.findings.filter(y => y.id !== f.id); x.actions = x.actions.filter(y => y.findingId !== f.id);
        // The next finding may get the same number, so the red flags that led to this one are open again.
        for (const [k, d] of Object.entries(x.exceptions)) if (d.findingId === f.id) delete x.exceptions[k]; }, `Finding ${f.id} deleted`, `${f.id} and its actions deleted`)}>Delete finding</EditBtn></div>
  </Fold>;
}
/** Keeps what is being typed; the list is updated as whole IDs appear. */
function ControlIds({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [t, setT] = useState(value.join(', '));
  return <Text value={t} placeholder="Such as P.02, O.07" onChange={v => { setT(v); onChange(v.split(/[,\s]+/).filter(Boolean).map(x => x.toUpperCase())); }} />;
}
function ActionRow({ a, c, up }: { a: Action; c: Case; up: ViewProps['up'] }) {
  const i = c.actions.findIndex(x => x.id === a.id);
  const s = (k: keyof Action) => (v: unknown) => up(x => { (x.actions[i] as unknown as Record<string, unknown>)[k] = v; });
  const closing = a.status === 'Closed – verified', accepting = a.status === 'Closed – risk accepted', od = overdueDays(a), pr = PRIORITIES.find(p => p.id === priorityOf(c, a));
  return <div className="action">
    <Field label={`${a.id}: what do you recommend?`}><Area rows={2} value={a.text} bad={!a.text.trim()} onChange={s('text')} /></Field>
    <div className="grid3">
      <Field label="Kind of action" hint={ACTION_TYPES.find(t => t.id === a.type)?.note}><Select value={a.type} bad={!a.type} blank="Choose…" onChange={s('type')} options={ACTION_TYPES.map(t => ({ value: t.id, label: t.label }))} /></Field>
      <Field label="Priority" hint={pr?.text}><Select value={a.priority ?? ''} blank={priorityOf(c, a) ? `${priorityOf(c, a)}, from the finding` : 'Choose…'} onChange={s('priority')} options={PRIORITIES.map(p => p.id)} /></Field>
      <Field label="Responsible function"><Text value={a.owner} bad={!a.owner.trim()} onChange={s('owner')} /></Field>
      <Field label="By when?" hint={od && !a.revisedDue ? `${od} days late` : !a.originalDue && suggestedDue(c, a) ? `Suggested: ${suggestedDue(c, a)} at the latest` : undefined}><Text type="date" value={a.originalDue} bad={!a.originalDue} onChange={s('originalDue')} /></Field>
      <Field label="Status"><Select value={a.status} blank={null} onChange={v => up(x => { x.actions[i].status = v; }, `${a.id} status: ${v}`)} options={ACTION_STATUS} /></Field>
    </div>
    {(a.status === 'Implemented – to verify' || closing || accepting) && <div className="grid2 gap">
      <Field label="What shows that it is done?" wide hint="The partner saying so is not enough."><Text value={a.implementationEvidence} bad={!accepting && !a.implementationEvidence.trim()} onChange={s('implementationEvidence')} /></Field>
      <Field label="How was it verified?"><Text value={a.verificationProcedure} onChange={s('verificationProcedure')} /></Field><Field label="Verified by"><Text value={a.verifier} bad={closing && !a.verifier.trim()} onChange={s('verifier')} /></Field>
      <Field label="Verified on"><Text type="date" value={a.verificationDate} bad={closing && !a.verificationDate} onChange={s('verificationDate')} /></Field>
      {accepting && <><Field label="Remaining exposure"><Text value={a.residualExposure} onChange={s('residualExposure')} /></Field><Field label="Risk accepted by"><Text value={a.acceptanceAuthority} bad={!a.acceptanceAuthority.trim()} onChange={s('acceptanceAuthority')} /></Field></>}
      {(closing || accepting) && <Field label="Why can it be closed?" wide><Text value={a.closureNote} onChange={s('closureNote')} /></Field>}</div>}
    <More label="New deadline, or who follows it up" open={!!a.revisedDue}><div className="grid2">
      <Field label="New deadline" hint={od && a.revisedDue ? `${od} days late` : undefined}><Text type="date" value={a.revisedDue} onChange={s('revisedDue')} /></Field><Field label="Follows it up at the donor"><Text value={a.donorOfficer} onChange={s('donorOfficer')} /></Field>
      {a.revisedDue && <Field label="Why was it extended?" wide><Text value={a.extensionReason} bad={!a.extensionReason.trim()} onChange={s('extensionReason')} /></Field>}</div></More>
    <EditBtn small kind="danger" onClick={() => up(x => { x.actions.splice(i, 1); }, undefined, `${a.id} removed`)}>Remove action</EditBtn>
  </div>;
}

// ── Risk register ─────────────────────────────────────────────────────
export function Risks({ c, up }: ViewProps) {
  const m = c.method;
  const level = (r: Risk) => r.likelihood && r.consequence ? m.riskMatrix[r.likelihood - 1][r.consequence - 1] : '';
  const lt = (l: string) => l === 'Very high' ? 'bad' as const : l === 'High' ? 'warn' as const : l === 'Low' ? 'good' as const : 'neutral' as const;
  const miss = (r: Risk) => [!r.name.trim() && 'a name', !r.description.trim() && 'a description', (!r.likelihood || !r.consequence) && 'a level', !r.response && 'a response', !r.measure.trim() && 'a measure', !r.owner.trim() && 'a person', !r.when.trim() && 'a time'].filter(Boolean);
  return <>
    <div className="spread"><h1>Risks</h1><EditBtn kind="primary" onClick={() => up(x => { x.risks.push({ id: nextId('R-', x.risks.map(r => r.id)), domain: '', source: '', name: '', description: '', likelihood: null, consequence: null, response: '', measure: '', owner: '', when: '', status: 'Active' }); })}>Add a risk</EditBtn></div>
    <p className="lead">What could go wrong later, and what the donor itself will do about it. Judge each risk as it is today, before any planned measures. Leave out risks that only the partner handles.</p>
    {c.risks.map((r, i) => { const s = (k: keyof Risk) => (v: unknown) => up(x => { (x.risks[i] as unknown as Record<string, unknown>)[k] = v; }); const l = level(r), ms = miss(r); return <Fold key={r.id} start={!r.name} head={<><span className="mono soft">{r.id}</span><b>{r.name || 'New risk'}</b>{l && <Pill tone={lt(l)}>{l}</Pill>}<span className="small soft">{ms.length ? `Needs ${ms.join(', ')}` : `${r.owner}, ${r.when.toLowerCase()}`}</span></>}>
      <div className="stack">
        <Field label="What could happen? (one sentence)"><Text value={r.name} bad={!r.name.trim()} onChange={s('name')} /></Field>
        <Field label="Why, and with what result?" hint="Cause → event → consequence"><Area rows={2} value={r.description} bad={!r.description.trim()} onChange={s('description')} /></Field>
        <div className="grid2"><Field label="How likely?"><Select value={r.likelihood ? String(r.likelihood) : ''} bad={!r.likelihood} blank="Choose…" onChange={v => s('likelihood')(v ? Number(v) : null)} options={m.likelihoodLabels.map((t, k) => ({ value: String(k + 1), label: t }))} /></Field>
          <Field label="How bad would it be?"><Select value={r.consequence ? String(r.consequence) : ''} bad={!r.consequence} blank="Choose…" onChange={v => s('consequence')(v ? Number(v) : null)} options={m.consequenceLabels.map((t, k) => ({ value: String(k + 1), label: t }))} /></Field></div>
        <Field label="What will the donor do about it?"><Area rows={2} value={r.measure} bad={!r.measure.trim()} onChange={s('measure')} /></Field>
        <div className="grid3"><Field label="Kind of response"><Select value={r.response} bad={!r.response} blank="Choose…" onChange={s('response')} options={['Accept and monitor', 'Mitigate – agreement', 'Mitigate – dialogue', 'Mitigate – other']} /></Field>
          <Field label="Who at the donor?"><Text value={r.owner} bad={!r.owner.trim()} onChange={s('owner')} /></Field><Field label="When or how often?"><Text value={r.when} bad={!r.when.trim()} onChange={s('when')} /></Field></div>
        <More label="Topic, source and status"><div className="grid3"><Field label="Topic"><Select value={r.domain} onChange={s('domain')} options={DOMAINS.map(d => ({ value: d.code, label: d.name }))} /></Field><Field label="Source (finding or control)"><Text value={r.source} onChange={s('source')} /></Field><Field label="Status or next review"><Text value={r.status} onChange={s('status')} /></Field></div></More>
      </div>
      <div className="gap"><EditBtn small kind="danger" onClick={() => up(x => { x.risks.splice(i, 1); }, undefined, `${r.id} removed`)}>Remove risk</EditBtn></div></Fold>; })}
    {!c.risks.length && <Panel><p><b>No risks yet.</b> Add one, or confirm that there are none.</p><Check checked={c.noDonorRisks.confirmed} onChange={v => up(x => { x.noDonorRisks.confirmed = v; })} label="The donor does not need to act on any risk in this contribution" />
      {c.noDonorRisks.confirmed && <div className="gap"><Field label="Why?"><Area value={c.noDonorRisks.reason} bad={!c.noDonorRisks.reason.trim()} onChange={v => up(x => { x.noDonorRisks.reason = v; })} /></Field></div>}</Panel>}
    <More label="How the level is worked out"><div className="scroll"><table><thead><tr><th>Likely / bad</th>{m.consequenceLabels.map((t, k) => <th key={k}>{t}</th>)}</tr></thead><tbody>
      {m.likelihoodLabels.map((t, k) => <tr key={k}><th>{t}</th>{m.riskMatrix[k].map((v, j) => <td key={j}><Pill tone={lt(v)}>{v}</Pill></td>)}</tr>)}</tbody></table></div><p className="small soft gap">You can match this to your organisation's scale under Method settings.</p></More>
  </>;
}

// ── Disbursement readiness ────────────────────────────────────────────
export function Disbursement({ c, up }: ViewProps) {
  return <>
    <div className="spread"><h1>Disbursement</h1><EditBtn kind="primary" onClick={() => up(x => { x.tranches.push({ id: uid('t'), label: `Disbursement ${x.tranches.length + 1}`, amount: null, date: '', answers: {}, note: '' }); })}>Add a disbursement</EditBtn></div>
    <p className="lead">Is the partner ready for the next payment? Eight questions give a recommendation. The person with the delegation decides.</p>
    {c.tranches.map((t, i) => { const d = disbursement(t); return <Fold key={t.id} start={c.tranches.length === 1 || d.code === 'pending'} head={<><b>{t.label || 'Disbursement'}</b><Pill tone={d.code === 'proceed' ? 'good' : d.code === 'conditions' ? 'warn' : d.code === 'pending' ? 'neutral' : 'bad'}>{DISB_LABEL[d.code]}</Pill></>}>
      <div className="grid3"><Field label="Name"><Text value={t.label} onChange={v => up(x => { x.tranches[i].label = v; })} /></Field><Field label="Amount"><Num value={t.amount} onChange={v => up(x => { x.tranches[i].amount = v; })} /></Field><Field label="Planned date"><Text type="date" value={t.date} onChange={v => up(x => { x.tranches[i].date = v; })} /></Field></div>
      <div className="gap">{DISBURSEMENT_QUESTIONS.map(q => { const a = t.answers[q.id] ?? { a: '', note: '' }; return <div key={q.id} className="qrow tall"><span>{q.text}{q.critical && <small>Must be in place</small>}</span>
        <Seg aria={q.text} value={a.a} onChange={v => up(x => { x.tranches[i].answers[q.id] = { ...a, a: (v ?? '') as string }; })} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'na', label: 'Does not apply' }]} />
        <div className="qnote"><Note aria={q.text} value={a.note} onChange={v => up(x => { x.tranches[i].answers[q.id] = { ...a, note: v }; })} /></div></div>; })}</div>
      {d.reasons.length > 0 && <p className="small gap"><b>Why:</b> {d.reasons.join('; ')}</p>}
      <Field label="Note to the decision-maker"><Area rows={2} value={t.note} onChange={v => up(x => { x.tranches[i].note = v; })} /></Field>
      <div className="gap"><EditBtn small kind="danger" onClick={() => up(x => { x.tranches.splice(i, 1); }, undefined, `${t.label || 'Disbursement'} removed`)}>Remove</EditBtn></div></Fold>; })}
    {!c.tranches.length && <Empty title="No disbursement yet">Add one when a payment is coming up. It is not needed to finish the assessment.</Empty>}
  </>;
}

// ── Result ────────────────────────────────────────────────────────────
const NEGATIVE = ['NOT_RECOMMENDED', 'REJECT_GATE', 'UNSATISFACTORY', 'ESCALATE'];
export function Conclusions({ c, ev, up, go }: ViewProps) {
  const sm = summary(c, ev), fu = followUpIntensity(c, ev.overall), appraisal = engType(c.engagement.type)?.appraisal;
  const [busy, setBusy] = useState(false), [copied, setCopied] = useState(false), [same, setSame] = useState<boolean | null>(null), [reopen, setReopen] = useState<string | null>(null);
  const finalise = async () => { setBusy(true); const hash = await fingerprint({ ...c, status: 'final' }); updateCase(c.id, x => { x.status = 'final'; x.finalised = { date: today(), by: x.engagement.controller, hash }; }, `Finalised; fingerprint ${hash.slice(0, 16)}`); setBusy(false); };
  const signed = c.log.findLast(l => l.what.startsWith('Quality review signed'))?.at, later = c.qa.signed && c.status !== 'final' && !!signed && c.updatedAt > signed;
  const left = ev.checks.filter(x => !x.ok), can = !left.length || NEGATIVE.includes(ev.verdict);
  return <>
    <h1 style={{ marginBottom: 18 }}>Result</h1>
    <Verdict ev={ev} go={go} />
    {left.length > 0 && <Panel title={`Left before a positive recommendation (${left.length})`}>
      <ul className="lines">{left.map(x => <li key={x.id}><button onClick={() => go(x.view)}><span>{x.label}<small>{x.detail}</small></span><span className="soft">Go →</span></button></li>)}</ul>
      <p className="small soft gap">{ev.checks.length - left.length} of {ev.checks.length} checks passed. A negative conclusion does not have to wait for these.</p></Panel>}
    {appraisal && <Panel title="How will you follow it up?">
      {fu && <p className="soft">Suggested for this partner: {fu}</p>}
      {c.followUp.map((f, i) => { const s = (k: keyof typeof f) => (v: string) => up(x => { x.followUp[i][k] = v; }); return <div key={i} className="action"><div className="grid4">
        <Field label="What"><Area rows={2} value={f.what} bad={!f.what.trim()} onChange={s('what')} /></Field><Field label="How"><Area rows={2} value={f.how} bad={!f.how.trim()} onChange={s('how')} /></Field><Field label="Who"><Area rows={2} value={f.who} bad={!f.who.trim()} onChange={s('who')} /></Field><Field label="When"><Area rows={2} value={f.when} onChange={s('when')} /></Field></div>
        <EditBtn small kind="danger" onClick={() => up(x => { x.followUp.splice(i, 1); }, undefined, 'Follow-up line removed')}>Remove</EditBtn></div>; })}
      {!c.followUp.length && <p>Think of the conditions, the annual audit, the risk measures and the dialogue issues. At least one line is needed.</p>}
      <EditBtn onClick={() => up(x => { x.followUp.push({ what: '', how: '', who: '', when: '' }); })}>Add a line</EditBtn>
    </Panel>}
    {c.engagement.type === 'spot' ? <Panel title="By area"><Scroll label="By area"><SpotTable c={c} go={go} /></Scroll></Panel> : <h2>Topic by topic</h2>}
    {ev.domains.filter(d => d.inScope).map(d => { const o = c.overrides[d.code] ?? { conclusion: '', reason: '', approver: '', date: '' }; const so = (p: Partial<typeof o>, log?: string) => up(x => { x.overrides[d.code] = { ...o, ...p }; }, log); const pending = !!o.conclusion && !d.overridden;
      return <Fold key={d.code} head={<><b>{DOMAIN[d.code].name}</b><Pill tone={toneOf(d.conclusion)}>{CONCLUSION_LABEL[d.conclusion]}</Pill>{d.overridden && <span className="small soft">changed by hand</span>}{pending && <Pill tone="warn">Change not justified yet</Pill>}</>}>
        <p>{d.reasons.length ? d.reasons.map((r, k) => <span key={k}>{k > 0 && '; '}<Reason text={r} go={go} /></span>) : 'No weaknesses that affect the conclusion.'}</p>
        <p className="small soft">{d.addressed} of {d.inScope} answered{d.average !== null && `. Average ${d.average.toFixed(2)}, for information only`}. <button className="link" onClick={() => go('controls', d.code)}>See the controls</button></p>
        <More label="Change this conclusion" open={!!o.conclusion}><p className="small soft">Lod concluded: {CONCLUSION_LABEL[d.computed].toLowerCase()}. A change needs a reason and an approval, and it is shown in the report.</p>
          <div className="grid2"><Field label="Conclusion"><Select value={o.conclusion} blank="Keep Lod's conclusion" onChange={v => so({ conclusion: v }, v ? `Override on ${d.code} proposed: ${v}` : `Override on ${d.code} removed`)} options={(['adequate', 'conditions', 'cannotAssess', 'inadequate'] as const).map(k => ({ value: k, label: CONCLUSION_LABEL[k] }))} /></Field>
            {o.conclusion && <><Field label="Why?"><Text value={o.reason} bad={!o.reason.trim()} onChange={v => so({ reason: v })} /></Field><Field label="Approved by"><Text value={o.approver} bad={!o.approver.trim()} onChange={v => so({ approver: v })} /></Field><Field label="Date"><Text type="date" value={o.date} bad={!o.date} onChange={v => so({ date: v })} /></Field></>}</div></More></Fold>; })}
    <Panel title="Text for the decision memo" right={<Btn small onClick={() => { navigator.clipboard?.writeText(sm.en).then(() => setCopied(true)); }}>{copied ? 'Copied' : 'Copy'}</Btn>}><p>{sm.en}</p><p className="small soft">A draft. Edit it before use.</p></Panel>
    <Panel title="Sign off">
      <More label="Second reviewer" open={c.method.qaRequired || !!c.qa.reviewer || c.qa.signed}><div className="grid2">
        <Field label="Reviewer"><Text value={c.qa.reviewer} onChange={v => up(x => { x.qa.reviewer = v; })} /></Field><Field label="Date"><Text type="date" value={c.qa.date} onChange={v => up(x => { x.qa.date = v; })} /></Field>
        <Field label="Comments" wide><Area rows={2} value={c.qa.comment} onChange={v => up(x => { x.qa.comment = v; })} /></Field></div>
        <div className="gap"><Check checked={c.qa.signed} onChange={v => up(x => { x.qa.signed = v; x.status = v ? 'reviewed' : 'review'; }, v ? `Quality review signed by ${c.qa.reviewer || 'reviewer'}` : 'Quality sign-off withdrawn')} label="The reviewer has checked the evidence, the ratings and the conclusions" /></div>
        {later && <p className="notice gap" role="status">The assessment was changed after the reviewer signed. Ask them to look again, and then sign again.</p>}
        {c.status === 'draft' && <div className="gap"><EditBtn onClick={() => up(x => { x.status = 'review'; }, 'Submitted for review')}>Mark as ready for review</EditBtn></div>}</More>
      {c.status !== 'final' ? <><p className="gap">Finalising locks the assessment and gives it a fingerprint, so anyone can check later that nothing was changed.</p>
        <Btn kind="primary" disabled={busy || !can} onClick={finalise}>Finalise and lock</Btn>{!can && <p className="small soft gap">You can finalise when everything on the list above is done.</p>}</>
        : <><p className="gap"><Pill tone="good">Final</Pill> {c.finalised?.date} · fingerprint <span className="mono">{c.finalised?.hash.slice(0, 16)}…</span></p>
          <div className="row"><Btn onClick={async () => setSame(await fingerprint({ ...c, status: 'final' }) === c.finalised?.hash)}>Check the fingerprint</Btn><Btn onClick={() => setReopen('')}>Reopen</Btn></div>
          {same !== null && <div className={'notice gap ' + (same ? 'info' : 'bad')} role="status">{same ? 'It matches. Nothing has changed since the assessment was finalised.' : 'It does not match. The assessment has changed since it was finalised.'}</div>}
          {reopen !== null && <div className="gap stack"><Field label="Why do you reopen it?" hint="The reason goes into the audit trail."><input value={reopen} onChange={e => setReopen(e.target.value)} /></Field><div className="row"><Btn kind="primary" disabled={!reopen.trim()} onClick={() => { updateCase(c.id, x => { x.status = 'draft'; x.finalised = null; x.qa.signed = false; }, `Reopened: ${reopen.trim()}`); setReopen(null); setSame(null); }}>Reopen the assessment</Btn><Btn onClick={() => setReopen(null)}>Cancel</Btn></div></div>}</>}
    </Panel>
  </>;
}

// ── Lists to copy ─────────────────────────────────────────────────────
function CopyList({ title, hint, rows, children }: { title: string; hint: string; rows: string[]; children: React.ReactNode }) {
  const [done, setDone] = useState(false);
  return <Panel title={`${title} (${rows.length})`} right={<Btn small onClick={() => { navigator.clipboard?.writeText(rows.map((r, k) => `${k + 1}. ${r}`).join('\n')).then(() => setDone(true)); }}>{done ? 'Copied' : 'Copy'}</Btn>}><p className="small soft">{hint}</p>{children}</Panel>;
}
export function Outputs({ c, ev, go }: ViewProps) {
  const o = outputs(c, ev);
  const kinds: [string, string, string][] = [['cp', 'Conditions precedent', 'To be met before the decision or the agreement'], ['sc', 'Special conditions', 'For the agreement'], ['dialogue', 'Dialogue issues', 'For the agenda of the annual review'], ['icr', 'Scope of an internal control review', 'For the terms of reference'], ['ml', 'Points to the partner', 'For the letter to the partner; verified at the next follow-up'], ['financial', 'Financial reviews and recoveries', 'Costs that may not be eligible'], ['report', 'Reporting obligations', "For the donor's investigation function"], ['risk', 'Risk register responses', 'Measures that belong in the register']];
  // Lists for the partner leave out what belongs to a reported suspicion.
  const secret = partnerPlan(c).secret.map(f => f.id), toPartner = ['cp', 'sc', 'ml', 'financial', 'info'], of = (t: string) => (o.byType[t] ?? []).filter(a => !toPartner.includes(t) || !secret.includes(a.findingId)), left = toPartner.some(t => of(t).length < (o.byType[t] ?? []).length);
  const irl = [...o.irl.map(r => `${r.id} ${r.title}: ${r.request}`), ...of('info').map(a => `${a.findingId}: ${a.text}`)];
  const cand = o.icrCandidates.map(x => `${x.id} ${x.title} (rated ${x.effective})`);
  const none = [...(irl.length ? [] : ['Information request list']), ...kinds.filter(([t]) => !of(t).length).map(k => k[1]), ...(cand.length ? [] : ['Weak key controls'])];
  return <>
    <h1>Lists to copy</h1>
    <p className="lead">Lod sorts your actions and ratings into the lists you need for letters, agreements and meetings.</p>
    {left && <div className="notice bad"><b>Something is left out.</b> A suspicion is being reported for {secret.join(', ')}, so those actions are not in the lists for the partner. You find them under Findings.</div>}
    {irl.length > 0 && <CopyList title="Information request list" hint="Everything you asked for and have not received. Send it early." rows={irl}><ol>{irl.map((x, k) => <li key={k}>{x}</li>)}</ol></CopyList>}
    {kinds.map(([t, title, hint]) => { const l = of(t); return l.length > 0 && <CopyList key={t} title={title} hint={hint} rows={l.map(a => `${a.text}${dueOf(a) ? ` (by ${dueOf(a)})` : ''} [${a.findingId}]`)}><ol>{l.map(a => <li key={a.id}>{a.text} <span className="small soft">{a.owner}{dueOf(a) ? `, by ${dueOf(a)}` : ''} · <button className="link" onClick={() => go('findings', a.findingId)}>{a.findingId}</button> · {a.status}</span></li>)}</ol></CopyList>; })}
    {cand.length > 0 && <CopyList title="Weak key controls" hint="Floor and critical controls at 2 or below: candidates for a deeper review" rows={cand}><ul>{cand.map(x => <li key={x}>{x}</li>)}</ul></CopyList>}
    {none.length > 0 && <p className="small soft">Nothing yet for: {none.join(', ').toLowerCase()}.</p>}
  </>;
}
