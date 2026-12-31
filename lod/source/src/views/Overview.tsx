import type { ReactNode } from 'react';
import type { ViewProps } from '../App';
import { MoveOn } from './MoveOn';
import { CONCLUSION_LABEL, contextNeeded, contextResult, type Conclusion } from '../engine/assess';
import { dueOf, followUpIntensity, kpis, overdueDays, VERDICT } from '../engine/decide';
import { CLOSED, engType } from '../engine/defaults';
import { CONTROL, DOMAIN } from '../engine/library';
import { DISB_LABEL } from '../engine/modules';
import { nextStep, steps } from '../engine/steps';
import { Btn, fmtN, Meter, More, Panel, Pill } from '../ui/kit';

export const toneOf = (k: Conclusion): 'good' | 'warn' | 'bad' | 'neutral' | 'info' =>
  k === 'adequate' ? 'good' : k === 'conditions' ? 'warn' : k === 'inadequate' ? 'bad' : k === 'cannotAssess' ? 'warn' : k === 'incomplete' ? 'info' : 'neutral';

/** Text from the engine with every control number turned into a link that names the control. */
export function Reason({ text, go }: { text: string; go: ViewProps['go'] }) {
  const parts: ReactNode[] = text.split(/([A-Z]\.\d\d)/).map((p, i) => CONTROL[p] ? <button key={i} className="link" onClick={() => go('controls', p)}>{p} {CONTROL[p].title}</button> : p);
  return <>{parts}</>;
}

export function Verdict({ ev, go }: Pick<ViewProps, 'ev' | 'go'>) {
  const v = VERDICT[ev.verdict];
  if (ev.verdict === 'INCOMPLETE' || ev.verdict === 'NOT_STARTED') return <div className="verdict neutral" role="status"><span className="k">Recommendation</span><span className="t">Not ready yet</span>
    <p>A recommendation appears here once every step is complete. A serious problem shows at once.</p></div>;
  const [head, ...rest] = v.text.split(' — ');
  return <div className={'verdict ' + v.tone} role="status">
    <span className="k">Recommendation</span><span className="t">{head}</span>{rest.length > 0 && <p>{rest.join(' — ').replace(/^./, x => x.toUpperCase())}.</p>}
    {ev.reasons.length > 0 && <More label={`Why? ${ev.reasons.length} ${ev.reasons.length === 1 ? 'reason' : 'reasons'}`}><ul>{ev.reasons.map((r, i) => <li key={i}><Reason text={r} go={go} /></li>)}</ul></More>}
  </div>;
}

export function Overview({ c, ev, go, up }: ViewProps) {
  const k = kpis(c, ev), ctx = contextResult(c), ccy = c.contribution.currency || '';
  const nx = nextStep(c, ev), st = steps(c, ev);
  const undecided = ev.verdict === 'INCOMPLETE' || ev.verdict === 'NOT_STARTED';
  const deadlines = c.actions.filter(a => !CLOSED(a.status) && dueOf(a)).sort((a, b) => dueOf(a).localeCompare(dueOf(b))).slice(0, 4);
  const fact = (label: string, value: string, view: string, tone = '') => <button className={'fact ' + tone} onClick={() => go(view)}><span>{label}</span><b>{value}</b></button>;
  return <>
    <h1>{c.partner.name || 'Unnamed partner'}</h1>
    <p className="lead">{engType(c.engagement.type)?.label ?? 'Type not chosen'}{c.contribution.title && ` · ${c.contribution.title}`}{c.contribution.ceiling ? ` · up to ${fmtN(c.contribution.ceiling)} ${ccy}` : ''}{c.demo && ' · every name, figure and document is invented'}</p>
    <MoveOn c={c} up={up} />
    <section className="next"><div><span className="k">Next</span><h2>{nx.title}</h2><p>{nx.text}</p></div><Btn kind="accent" onClick={() => go(nx.view, nx.sub, nx.mode)}>{nx.button} →</Btn></section>
    {!undecided && <Verdict ev={ev} go={go} />}
    <ol className="path">{st.map(s => <li key={s.id} className={s.status}><button onClick={() => go(s.sections[0].view)}>
      <i aria-hidden="true">{s.status === 'done' ? '✓' : s.n}</i><span><b>{s.label}</b><span className="soft">{s.about}</span></span>
      <span className="path-side"><span>{s.detail}</span>{s.progress !== null && s.status !== 'done' && <Meter value={s.progress} />}</span></button></li>)}</ol>
    {deadlines.length > 0 && <Panel title="Coming up">
      <ul className="lines">{deadlines.map(a => <li key={a.id}><button onClick={() => go('findings', a.findingId)}><span>{a.text}<small>{a.owner}</small></span>{overdueDays(a) > 0 ? <Pill tone="bad">{overdueDays(a)} days late</Pill> : <span className="soft nowrap">{dueOf(a)}</span>}</button></li>)}</ul></Panel>}
    <More label="Results by topic and key figures">
      <div className="facts">
        {fact('Context risk', ctx.level ?? (contextNeeded(c) ? 'Not set' : 'Not needed'), 'context')}
        {fact('Ratings with verified evidence', k.verified === null ? '–' : `${Math.round(k.verified * 100)}%`, 'controls')}
        {fact('Floor controls with evidence', `${k.floorsEvidenced} of ${k.floors}`, 'controls')}
        {fact('Critical findings open', String(k.criticalOpen), 'findings', k.criticalOpen ? 'bad' : '')}
        {fact('High findings open', String(k.highOpen), 'findings')}
        {fact('Amount in open findings', `${fmtN(k.exposure)} ${ccy}${k.exposureShare !== null ? ` (${(k.exposureShare * 100).toFixed(1)}%)` : ''}`, 'findings')}
        {fact('Actions overdue', String(k.overdue), 'findings', k.overdue ? 'bad' : '')}
        {k.fwdShare !== null && fact('Forwarded by the partner', `${Math.round(k.fwdShare * 100)}%`, 'forwarding')}
        {k.outstanding > 0 && fact('Forwarded, not yet accounted for', `${fmtN(k.outstanding)} ${ccy}`, 'forwarding')}
        {k.tranche && fact(k.tranche.label || 'Next disbursement', DISB_LABEL[k.tranche.code], 'disbursement')}
      </div>
      <ul className="lines">{ev.domains.filter(d => d.inScope).map(d => <li key={d.code}><button onClick={() => go('controls', d.code)}><span>{DOMAIN[d.code].name}<small>{d.addressed} of {d.inScope} answered{d.average !== null && ` · average ${d.average.toFixed(1)}`}{d.previousAverage !== null && `, last time ${d.previousAverage.toFixed(1)}`}</small></span>
        <Pill tone={toneOf(d.conclusion)}>{CONCLUSION_LABEL[d.conclusion]}{d.overridden ? ' (changed by hand)' : ''}</Pill></button></li>)}</ul>
      {followUpIntensity(c, ev.overall) && <p className="small"><b>How closely to follow up:</b> {followUpIntensity(c, ev.overall)}</p>}
    </More>
  </>;
}
