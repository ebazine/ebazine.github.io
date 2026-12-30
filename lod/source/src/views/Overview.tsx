import type { ViewProps } from '../App';
import { CONCLUSION_LABEL, contextResult, type Conclusion } from '../engine/assess';
import { dueOf, findingOpen, followUpIntensity, kpis, overdueDays, VERDICT } from '../engine/decide';
import { CLOSED, engType } from '../engine/defaults';
import { DOMAIN } from '../engine/library';
import { DISB_LABEL } from '../engine/modules';
import { fmtN, Meter, Panel, Pill, Rate } from '../ui/kit';

export const toneOf = (k: Conclusion): 'good' | 'warn' | 'bad' | 'neutral' | 'info' =>
  k === 'adequate' ? 'good' : k === 'conditions' ? 'warn' : k === 'inadequate' ? 'bad' : k === 'cannotAssess' ? 'warn' : k === 'incomplete' ? 'info' : 'neutral';

export function Verdict({ ev }: Pick<ViewProps, 'ev'>) {
  const v = VERDICT[ev.verdict];
  return <div className={'verdict ' + v.tone} role="status">
    <span className="k">Recommendation</span><span className="t">{v.text}</span>
    {ev.reasons.length > 0 && <ul>{ev.reasons.slice(0, 6).map((r, i) => <li key={i}>{r}</li>)}{ev.reasons.length > 6 && <li>…and {ev.reasons.length - 6} more</li>}</ul>}
  </div>;
}

export function Overview({ c, ev, go }: ViewProps) {
  const k = kpis(c, ev);
  const ctx = contextResult(c);
  const ccy = c.contribution.currency || '';
  const tile = (label: string, value: string, tone: '' | 'good' | 'warn' | 'bad', view: string, sub?: string) =>
    <button className={'tile ' + tone} onClick={() => go(view)}><span className="v">{value}</span><span className="l">{label}</span>{sub && <span className="small faint">{sub}</span>}</button>;
  const open = c.findings.filter(f => findingOpen(c, f));
  const sevRank = { Critical: 0, High: 1, Medium: 2, Low: 3, '': 4 };
  const deadlines = c.actions.filter(a => !CLOSED(a.status) && dueOf(a)).sort((a, b) => dueOf(a).localeCompare(dueOf(b))).slice(0, 6);
  return <>
    <div className="spread"><div><h1>{c.partner.name || 'Unnamed partner'}</h1>
      <p className="lead">{engType(c.engagement.type)?.label ?? 'Choose an engagement type'} · {c.contribution.title || 'contribution not named'}{c.contribution.ceiling ? ` · ceiling ${fmtN(c.contribution.ceiling)} ${ccy}` : ''}</p></div></div>
    {c.demo && <div className="notice info">Demo case. Every name, figure and document here is invented.</div>}
    <Verdict ev={ev} />
    <div className="tiles">
      {tile('Assessment completion', k.completion === null ? '–' : `${Math.round(k.completion * 100)}%`, k.completion === 1 ? 'good' : 'warn', 'controls')}
      {tile('Ratings with verified evidence', k.verified === null ? '–' : `${Math.round(k.verified * 100)}%`, '', 'controls')}
      {tile('Floor controls evidenced', `${k.floorsEvidenced}/${k.floors}`, k.floorsEvidenced === k.floors ? 'good' : 'bad', 'controls')}
      {tile('Context risk', ctx.level ?? 'Not rated', ctx.level === 'Very high' || ctx.level === 'High' ? 'warn' : '', 'context')}
      {tile('Critical findings open', String(k.criticalOpen), k.criticalOpen ? 'bad' : 'good', 'findings')}
      {tile('High findings open', String(k.highOpen), k.highOpen ? 'warn' : '', 'findings')}
      {tile('Potential exposure', `${fmtN(k.exposure)}`, k.exposure ? 'warn' : '', 'findings', k.exposureShare !== null ? `${(k.exposureShare * 100).toFixed(1)}% of ceiling · ${ccy}` : ccy)}
      {tile('Exceptions without decision', String(k.exceptionsOpen), k.exceptionsOpen ? 'warn' : 'good', 'exceptions')}
      {tile('Overdue actions', String(k.overdue), k.overdue ? 'bad' : '', 'findings')}
      {tile('Forwarded by the partner', k.fwdShare === null ? '–' : `${Math.round(k.fwdShare * 100)}%`, '', 'forwarding', k.outstanding ? `${fmtN(k.outstanding)} not yet accounted for` : undefined)}
      {tile('Next disbursement', k.tranche ? DISB_LABEL[k.tranche.code] : 'None set', k.tranche?.code === 'proceed' ? 'good' : k.tranche ? 'warn' : '', 'disbursement', k.tranche?.label)}
    </div>
    <div className="grid2">
      <Panel title="Domains" right={<span className="small soft">Overall: <b>{CONCLUSION_LABEL[ev.overall]}</b></span>}>
        <table><thead><tr><th>Domain</th><th>Done</th><th className="num">Avg</th><th className="num">Prev</th><th>Conclusion</th></tr></thead><tbody>
          {ev.domains.filter(d => d.inScope).map(d => <tr key={d.code} className="click" onClick={() => go('controls', d.code)}>
            <td>{DOMAIN[d.code].name}</td><td style={{ width: 90 }}><Meter value={d.inScope ? d.addressed / d.inScope : null} /></td>
            <td className="num">{d.average?.toFixed(1) ?? '–'}</td><td className="num faint">{d.previousAverage?.toFixed(1) ?? ''}</td>
            <td><Pill tone={toneOf(d.conclusion)}>{CONCLUSION_LABEL[d.conclusion]}{d.overridden ? ' (override)' : ''}</Pill></td></tr>)}
        </tbody></table>
      </Panel>
      <div>
        <Panel title="Most significant findings" right={<button className="btn small" onClick={() => go('findings')}>All findings</button>}>
          {!open.length ? <p className="soft">No open findings.</p> : <table><tbody>
            {open.sort((a, b) => sevRank[a.severity] - sevRank[b.severity]).slice(0, 5).map(f => <tr key={f.id} className="click" onClick={() => go('findings', f.id)}>
              <td className="mono nowrap">{f.id}</td><td>{f.title}</td><td><Pill tone={f.severity === 'Critical' ? 'bad' : f.severity === 'High' ? 'warn' : 'neutral'}>{f.severity || '—'}</Pill></td>
              <td className="num nowrap">{f.amount ? fmtN(f.amount) : ''}</td></tr>)}</tbody></table>}
        </Panel>
        <Panel title="Upcoming and overdue deadlines">
          {!deadlines.length ? <p className="soft">No open actions with deadlines.</p> : <table><tbody>{deadlines.map(a => <tr key={a.id} className="click" onClick={() => go('findings', a.findingId)}>
            <td className="mono nowrap">{dueOf(a)}</td><td>{a.text}</td><td className="small">{a.owner}</td>
            <td>{overdueDays(a) > 0 ? <Pill tone="bad">{overdueDays(a)} days late</Pill> : <Pill tone="neutral">{a.status}</Pill>}</td></tr>)}</tbody></table>}
        </Panel>
        <Panel title="Before a positive recommendation">
          <ul className="checks">{ev.checks.map(x => <li key={x.id}><span className={x.ok ? 'ok' : 'no'} aria-label={x.ok ? 'done' : 'open'}>{x.ok ? '✓' : '✕'}</span>
            <span>{x.label}{!x.ok && <div className="small soft">{x.detail}</div>}</span>{!x.ok && <button className="btn small" onClick={() => go(x.view)}>Go</button>}</li>)}</ul>
        </Panel>
      </div>
    </div>
    {followUpIntensity(c, ev.overall) && <Panel title="Follow-up intensity"><p>{followUpIntensity(c, ev.overall)}</p><p className="small faint">From the methodology matrix: context {ctx.level?.toLowerCase()} × {CONCLUSION_LABEL[ev.overall].toLowerCase()}.</p></Panel>}
    <Panel title="Ratings at a glance">
      <div className="row" style={{ gap: 3 }}>{ev.states.filter(s => s.inScope).map(s => <span key={s.ctrl.id} title={`${s.ctrl.id} ${s.ctrl.title}`} style={{ cursor: 'pointer' }} onClick={() => go('controls', s.ctrl.id)}>
        <Rate v={s.effective} /></span>)}</div>
      <p className="small faint" style={{ marginTop: 8 }}>Each square is one control in scope, coloured by its effective rating; grey means not yet rated.</p>
    </Panel>
  </>;
}
