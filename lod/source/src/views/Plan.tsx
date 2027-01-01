import { useState } from 'react';
import type { ViewProps } from '../App';
import { dueOf, overdueDays } from '../engine/decide';
import { ACTION_TYPES, CLOSED } from '../engine/defaults';
import { findingOf, FREQUENCIES, partnerPlan, planGaps, planOrder, planStats, priorityOf, reportDue, RESPONSES, responseLabel, schedule } from '../engine/plan';
import type { Action, Case } from '../engine/types';
import { useLogo } from '../logo';
import { download } from '../store';
import { Responses } from './Responses';
import { useWaterWords, WaterChoice } from '../water';
import { Area, Btn, Empty, Field, Fold, Panel, Pill, Seg, Select, Text } from '../ui/kit';

export const priorityTone = (p: string) => p === 'Urgent' ? 'bad' as const : p === 'High' ? 'warn' as const : 'neutral' as const;
const NOREPLY = { view: '' as const, text: '', by: '', date: '', reply: '' };

/** Makes a Word file. The writer is large, so it is fetched only when it is needed. */
export function WordBtn({ kind, c, label, primary }: { kind: 'report' | 'plan' | 'response' | 'spot' | 'self'; c?: Case; label: string; primary?: boolean }) {
  const [busy, setBusy] = useState(false), logo = useLogo(), water = useWaterWords(c), [err, setErr] = useState(false);
  const make = async () => { setBusy(true); setErr(false);
    try { const w = await import('../word/make'), bytes = await (kind === 'report' ? w.reportDocx(c, logo, water) : kind === 'plan' ? w.planDocx(c, logo, water) : kind === 'self' ? w.selfDocx(c, logo) : kind === 'spot' ? w.spotDocx(c, logo, water) : w.responseDocx(c, logo)); const who = c ? `_${(c.partner.acronym || c.partner.name || 'partner').replace(/[^\w-]+/g, '_').slice(0, 40)}` : '_template';
      download(new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), `${kind === 'report' ? 'Final_report' : kind === 'plan' ? 'Action_plan' : kind === 'spot' ? 'Spot_check' : kind === 'self' ? 'Self-assessment' : 'Management_response'}${who}.docx`); } catch { setErr(true); }
    setBusy(false); };
  return <><Btn kind={primary ? 'primary' : undefined} disabled={busy} onClick={make}>{busy ? 'Making the file…' : label}</Btn>{err && <span className="small" role="alert">The file could not be made. Reload the page and try again.</span>}</>;
}

export function ActionPlan({ c, up, go, sub }: ViewProps) {
  const s = planStats(c), p = partnerPlan(c), rep = c.reporting ?? { frequency: '', first: '', to: '', how: '' }, dates = schedule(c);
  const setRep = (k: keyof typeof rep) => (v: string) => up(x => { x.reporting = { ...(x.reporting ?? { frequency: '', first: '', to: '', how: '' }), [k]: v }; });
  return <>
    <h1>Action plan</h1>
    <p className="lead">What the partner answers to each recommendation, who does what by when, and when the donor is told.</p>
    {!c.actions.length ? <Empty title="No recommendations yet"><p>Add them to your findings. They then appear here.</p><Btn kind="primary" onClick={() => go('findings')}>Go to findings</Btn></Empty> : <>
      <p>{[`${s.open} of ${s.all} recommendations open`, s.urgent && `${s.urgent} urgent`, s.late && `${s.late} late`, s.asked && `management has answered ${s.answered} of ${s.asked}`, s.disagreed && `${s.disagreed} not agreed`].filter(Boolean).join(' · ')}</p>
      <Responses c={c} up={up} />
      {p.rows.length > 0 && <Panel title="3. Share the action plan">
        <p>{s.answered < s.asked ? 'The whole plan, with the answers so far, an overview, the reporting dates and a page for signatures. Send it when the answers are in and you agree on them.' : 'The agreed plan, with an overview, the reporting dates and a page for signatures.'}</p>
        <WaterChoice c={c} />
        <WordBtn kind="plan" c={c} label="Action plan for the partner (Word)" />
      </Panel>}
      <Panel title="Present it"><p>Slides of the findings for a meeting, before or after the management response.</p><Btn onClick={() => go('slides')}>Make slides (PowerPoint)</Btn></Panel>
      <Panel title="Reporting to the donor">
        <div className="grid4"><Field label="How often?"><Select value={rep.frequency} blank="Choose…" onChange={setRep('frequency')} options={FREQUENCIES.map(f => f.id)} /></Field><Field label="First progress report"><Text type="date" value={rep.first} onChange={setRep('first')} /></Field>
          <Field label="To whom?"><Text value={rep.to} placeholder="Such as the programme officer" onChange={setRep('to')} /></Field><Field label="In what form?"><Text value={rep.how} placeholder="Such as this plan, updated, with proof" onChange={setRep('how')} /></Field></div>
        {dates.length > 0 ? <table className="gap"><thead><tr><th>Report due</th><th>Proof due for</th></tr></thead><tbody>{dates.map(d => <tr key={d.date}><td className="nowrap">{d.date}</td><td>{d.actions.length ? d.actions.map(a => a.id).join(', ') : 'Progress only'}</td></tr>)}</tbody></table> : <p className="small soft gap">Choose how often and when the first report is due. Each deadline is then tied to the next report.</p>}
      </Panel>
      <h2>Recommendations</h2>
      {planOrder(c).map(a => <Row key={a.id + (sub === a.id ? '*' : '')} a={a} c={c} up={up} go={go} open={sub === a.id} />)}</>}
  </>;
}

function Row({ a, c, up, go, open }: Pick<ViewProps, 'c' | 'up' | 'go'> & { a: Action; open: boolean }) {
  const i = c.actions.findIndex(x => x.id === a.id), f = findingOf(c, a), pr = priorityOf(c, a), gaps = planGaps(c, a), r = a.response ?? NOREPLY, late = overdueDays(a), partner = partnerPlan(c).rows.some(x => x.a.id === a.id);
  const s = (k: 'plan' | 'proof' | 'person' | 'reportBy' | 'owner') => (v: string) => up(x => { x.actions[i][k] = v; });
  const reply = (k: keyof typeof r) => (v: string) => up(x => { x.actions[i].response = { ...(x.actions[i].response ?? NOREPLY), [k]: v }; }, k === 'view' ? `${a.id} management response: ${RESPONSES.find(y => y.value === v)?.label ?? 'cleared'}` : undefined);
  return <Fold id={a.id} start={open} head={<><span className="mono soft">{a.id}</span><b>{a.text || 'No recommendation written'}</b>{pr && <Pill tone={priorityTone(pr)}>{pr}</Pill>}{CLOSED(a.status) ? <Pill tone="good">Closed</Pill> : late > 0 && <Pill tone="bad">Late</Pill>}
    <span className="small soft">{[a.owner, dueOf(a) && `by ${dueOf(a)}`, responseLabel(a)].filter(Boolean).join(' · ')}{gaps.length > 0 && `${a.owner || dueOf(a) ? ' · ' : ''}needs ${gaps.length} more`}</span></>}>
    <p>{f && <><b>{f.id} {f.title}.</b> {f.condition} </>}<button className="link" onClick={() => go('findings', a.findingId)}>Change the finding, priority or deadline</button></p>
    {gaps.length > 0 && <p className="small soft">Still needs {gaps.join(', ')}.</p>}
    {partner ? <>
      <h3>Management response</h3>
      <Seg aria={`Management response to ${a.id}`} value={r.view} onChange={v => reply('view')(String(v ?? ''))} options={RESPONSES} />
      <div className="grid2 gap"><Field label="Comment from management" hint={r.view === 'no' || r.view === 'part' ? 'Why do they not agree fully?' : undefined}><Area rows={2} value={r.text} bad={(r.view === 'no' || r.view === 'part') && !r.text.trim()} onChange={reply('text')} /></Field>
        <Field label="Agreed action" hint="What the partner will do, in steps that can be checked"><Area rows={2} value={a.plan ?? ''} onChange={s('plan')} /></Field>
        <Field label="Answered by"><Text value={r.by} placeholder="Name and function" onChange={reply('by')} /></Field><Field label="Date"><Text type="date" value={r.date} onChange={reply('date')} /></Field>
        {(r.view === 'no' || r.view === 'part' || r.reply) && <Field label="Your comment on the response" wide hint="Is the reason acceptable? What risk remains, and who accepts it?"><Area rows={2} value={r.reply} bad={r.view === 'no' && !r.reply.trim()} onChange={reply('reply')} /></Field>}</div></>
      : <p className="small soft">{ACTION_TYPES.find(t => t.id === a.type)?.label ?? 'This action'}: the donor's own measure, so no management response is needed.</p>}
    <h3>Follow-up</h3>
    <div className="grid2"><Field label="Responsible function"><Text value={a.owner} bad={!a.owner.trim()} placeholder="Such as Finance manager" onChange={s('owner')} /></Field><Field label="Contact person"><Text value={a.person ?? ''} onChange={s('person')} /></Field>
      <Field label="What will show that it is done?" hint="Agree on it now, so that nobody argues later"><Text value={a.proof ?? ''} onChange={s('proof')} /></Field>
      <Field label="Report to the donor by" hint={!a.reportBy && reportDue(c, a) ? `With the progress report on ${reportDue(c, a)}` : 'Only if it cannot wait for the next progress report'}><Text type="date" value={a.reportBy ?? ''} onChange={s('reportBy')} /></Field></div>
  </Fold>;
}
