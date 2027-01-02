import { useMemo, useState } from 'react';
import type { ViewProps } from '../App';
import { analyse, DEPTH, PROOF, type Analysis as Result, type Depth } from '../engine/analysis';
import { CONCLUSION_LABEL } from '../engine/assess';
import type { Evaluation } from '../engine/decide';
import { coverage, coverageText, FRAMEWORKS } from '../engine/frameworks';
import { Btn, Empty, More, Panel, pct, Pill, Scroll } from '../ui/kit';
import { toneOf } from './Overview';

const LEVELS = [1, 2, 3, 4, 5];

/** How the ratings are spread, topic by topic. The number is the count of controls, so colour is never needed to read it. */
export function ScoreTable({ a, go }: { a: Result; go?: ViewProps['go'] }) {
  const before = a.topics.some(t => t.previous !== null);
  return <Scroll label="Scores by topic"><table className="scores"><thead><tr><th>Topic</th>{LEVELS.map(n => <th key={n} className="n">Rated {n}</th>)}<th className="n">Average</th>{before && <th className="n">Last time</th>}<th>Conclusion</th></tr></thead><tbody>
    {a.topics.filter(t => t.controls).map(t => <tr key={t.code}><td>{go ? <button className="link" onClick={() => go('controls', t.code)}>{t.name}</button> : t.name}</td>
      {t.counts.map((n, i) => <td key={i} className={'n' + (n ? ` cell r${i + 1}` : '')} title={`${t.name}: ${n} rated ${i + 1}`}>{n || <span className="soft">–</span>}</td>)}
      <td className="n"><b>{t.average?.toFixed(1) ?? '–'}</b></td>{before && <td className="n">{t.previous?.toFixed(1) ?? '–'}</td>}<td>{go ? <Pill tone={toneOf(t.conclusion)}>{CONCLUSION_LABEL[t.conclusion].split(' – ')[0]}</Pill> : CONCLUSION_LABEL[t.conclusion]}</td></tr>)}
    <tr className="total"><td>All topics</td>{LEVELS.map(n => <td key={n} className="n">{a.topics.reduce((s, t) => s + t.counts[n - 1], 0)}</td>)}<td className="n"><b>{a.average?.toFixed(1) ?? '–'}</b></td>{before && <td />}<td /></tr>
  </tbody></table></Scroll>;
}

export function FocusBars({ a }: { a: Result }) {
  const top = Math.max(...a.types.flatMap(t => [t.share, t.even]), 0.01);
  return <figure className="focus"><ul>{a.types.map(t => <li key={t.id} title={`${t.label}: ${t.done} answers, ${pct(t.share)} of all. Covered equally, it would be ${pct(t.even)}.`}>
    <span>{t.label}<small>{t.topics.join(', ')}</small></span><div className="track" aria-hidden="true"><i style={{ width: `${t.share / top * 100}%` }} /><em style={{ left: `${t.even / top * 100}%` }} /></div><b>{pct(t.share)}<small>equal: {pct(t.even)}</small></b></li>)}</ul>
    <figcaption className="small soft"><i className="key-bar" /> share of all answers in this review <i className="key-tick" /> its share if everything had been covered equally</figcaption></figure>;
}

export function DepthTable({ a, go }: { a: Result; go?: ViewProps['go'] }) {
  return <Scroll label="Depth by topic"><table><thead><tr><th>Topic</th><th>Depth</th><th className="n">Controls answered</th><th className="n">Backed by documents</th><th className="n">Questions asked</th><th className="n">Strong / partly / weak</th></tr></thead><tbody>
    {a.topics.map(t => <tr key={t.code}><td>{go ? <button className="link" onClick={() => go('controls', t.code)}>{t.name}</button> : t.name}</td><td><b>{DEPTH[t.depth].label}</b></td><td className="n">{t.controlsDone} of {t.controls}</td><td className="n">{t.controlsDone ? pct(t.documented) : '–'}</td><td className="n">{t.questionsDone} of {t.questions}</td><td className="n">{t.questionsDone ? `${t.strong} / ${t.part} / ${t.weak}` : '–'}</td></tr>)}
  </tbody></table></Scroll>;
}

/** The ratings seen through COSO, ISO 31000, the fraud guide and the IIA. */
export function FrameworkTables({ ev, go }: { ev: Evaluation; go: ViewProps['go'] }) {
  return <>{FRAMEWORKS.map(f => { const rows = coverage(f, ev), weak = rows.filter(r => r.weak.length).length, open = rows.filter(r => !r.total || !r.rated).length;
    return <More key={f.id} label={`${f.short}: ${weak ? `${weak} of ${rows.length} with a weak control` : 'nothing weak'}${open ? `, ${open} not rated` : ''}`}><p className="soft">{f.name}. {f.about}</p>
      <Scroll label={f.short}><table><thead><tr><th>Part</th><th>What it asks for</th><th className="n">Rated</th><th className="n">Lowest</th><th>Weak controls</th></tr></thead><tbody>
        {rows.map((r, i) => <tr key={i}><td>{r.group}<div className="small soft">{r.ref}</div></td><td>{r.text}</td><td className="n">{r.total ? `${r.rated} of ${r.total}` : '–'}</td><td className="n">{r.lowest ?? '–'}</td><td>{r.weak.length ? r.weak.map((id, k) => <span key={id}>{k > 0 && ', '}<button className="link" onClick={() => go('controls', id)}>{id}</button></span>) : coverageText(r)}</td></tr>)}
      </tbody></table></Scroll></More>; })}</>;
}

export function Analysis({ c, ev, go }: ViewProps) {
  const a = useMemo(() => analyse(c, ev), [c, ev]), [copied, setCopied] = useState(false);
  if (!a.controlsDone && !a.questionsDone) return <><h1>Analysis</h1><Empty title="Nothing to analyse yet"><p>The analysis appears when you have rated controls or answered questions.</p><Btn kind="primary" onClick={() => go('controls')}>Rate controls</Btn></Empty></>;
  const left = a.controls - a.controlsDone, biggest = Math.max(...PROOF.map(p => a.proof[p.id]), 1);
  return <>
    <h1>Analysis</h1>
    <p className="lead">What the review scored, and which areas it focused on.</p>
    {left > 0 && <div className="notice info">{left} {left === 1 ? 'control is' : 'controls are'} not answered yet, so this picture will change. <button className="link" onClick={() => go('controls')}>Continue rating</button></div>}
    <Panel title="In short" right={<Btn small onClick={() => { navigator.clipboard?.writeText(a.text.join(' ')).then(() => setCopied(true)); }}>{copied ? 'Copied' : 'Copy'}</Btn>}><ul>{a.text.map((x, i) => <li key={i}>{x}</li>)}</ul></Panel>
    <h2>Scores</h2>
    <p className="soft">How many controls got each rating. The average is for information only: one failed key control can decide a topic, whatever the average.</p>
    {a.rated ? <ScoreTable a={a} go={go} /> : <p>No control is rated yet.</p>}
    <h2>What the review focused on</h2>
    <p className="soft">A bar that passes its line means that the area got more attention than its size alone would give.</p>
    <FocusBars a={a} />
    <h3>How deep each topic was reviewed</h3>
    <DepthTable a={a} go={go} />
    <More label="What the depths mean"><dl className="src">{(Object.keys(DEPTH) as Depth[]).map(k => [<dt key={k}>{DEPTH[k].label}</dt>, <dd key={k + 'd'}>{DEPTH[k].text.replace(/^./, x => x.toUpperCase())}.</dd>])}</dl></More>
    <h2>What the ratings rest on</h2>
    <figure className="focus"><ul>{PROOF.map(p => <li key={p.id}><span>{p.label}</span><div className="track" aria-hidden="true"><i style={{ width: `${a.proof[p.id] / biggest * 100}%` }} /></div><b>{a.proof[p.id]}<small>{pct(a.controlsDone ? a.proof[p.id] / a.controlsDone : 0)}</small></b></li>)}</ul></figure>
    <h2>Seen through the standards</h2>
    <p className="soft">The same ratings, sorted by COSO, ISO 31000, the COSO/ACFE fraud guide and the IIA. A weak control is rated 1 or 2, or below the level needed here. The links are Lod's own judgement. This is not a statement that the organisation meets a standard.</p>
    <FrameworkTables ev={ev} go={go} />
    <h2>Worth another look</h2>
    {a.looks.length ? <ul className="lines boxed">{a.looks.map((l, i) => <li key={i}><button onClick={() => go(l.view, l.sub)}><span>{l.text}</span><span className="soft nowrap">Go →</span></button></li>)}</ul> : <p>The scores, the depth of the review and the answers fit together.</p>}
    <p className="small soft gap">The analysis describes the review. It does not change a rating or the recommendation, and it is included in the report.</p>
  </>;
}
