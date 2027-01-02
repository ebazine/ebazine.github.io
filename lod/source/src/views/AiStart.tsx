// The way in to AI help: what it can do, and the offers of it on other pages.
import { useState } from 'react';
import { openAi, type ViewProps } from '../App';
import { loadAi, saveAi } from '../ai/settings';
import { newQuestions } from '../engine/library';
import type { Case } from '../engine/types';
import { Btn, Empty, More } from '../ui/kit';
import { Spark } from '../ui/Logo';
import { Connect } from './AiHelp';

/** Whether AI can draft answers to the questions here. The ledger can be read in every open assessment. */
export const aiDrafts = (c: Case) => c.status !== 'final' && !!c.engagement.type && c.engagement.type !== 'spot' && newQuestions(c);

const TASK = [
  { id: 'project', title: 'Read project documents', text: 'You add your agreement, project document, appraisal or budget. AI takes out the facts about the project, the payments, and what you and the partner have promised each other.', act: 'Choose project documents' },
  { id: 'manuals', title: 'Read manuals and policies', text: 'You add the partner’s manuals, policies or guidelines. AI drafts answers, and quotes the document, paragraph and page for each one.', act: 'Choose manuals' },
  { id: 'interviews', title: 'Read interview notes', text: 'You add your notes from talks with staff, such as the HR or procurement officer. AI drafts answers on their topics, and says who said what.', act: 'Choose notes' },
  { id: 'ledger', title: 'Look for patterns in the ledger', text: 'You add the partner’s list of payments. AI looks for signs of fraud, as a forensic accountant would, and says what to check on the spot.', act: 'Choose the ledger' },
];

/** The first page of AI help. */
export function AiStart({ c, go }: ViewProps) {
  const [ai, setAi] = useState(loadAi), list = aiDrafts(c) ? TASK : c.engagement.type === 'spot' ? TASK.filter(t => t.id === 'project' || t.id === 'ledger').reverse() : TASK;
  if (c.status === 'final') return <><h1>AI help</h1><Empty title="This assessment is final">AI help cannot change it.</Empty></>;
  return <div className="ai">
    <h1>AI help</h1>
    <p className="lead">AI reads your files and drafts answers. You check every draft before it is added. What do you want it to read?</p>
    <ul className="flow">{list.map(t => <li key={t.id}><div><h2>{t.title}</h2><p>{t.text}</p></div><div className="row"><Btn kind={t === list[0] ? 'primary' : undefined} onClick={() => go('ai', t.id)}>{t.act}</Btn></div></li>)}</ul>
    <Connect ai={ai} disabled={false} set={s => { saveAi(s); setAi(s); }} />
    <More label="What is sent, and what is not"><ul>
      <li>Only the files you choose are sent, and only when you press Send. They go to the service you choose, under your own account with it.</li>
      <li>Before anything is sent, you can read the exact text and hide names and numbers.</li>
      <li>Your own ratings, findings and remarks are not sent. Facts that you type for the ledger are.</li>
      <li>Never use files that could identify a whistleblower or a survivor. Check first that the partner, your employer and the data protection rules allow it.</li></ul></More>
  </div>;
}

/** A band that offers AI help where there is much left to answer. */
export const AiOffer = ({ c }: { c: Case }) => !aiDrafts(c) ? null : <section className="offer" aria-label="AI help"><Spark /><p><b>Do you have the partner’s manuals or interview notes?</b> AI can draft answers from them for you to check.</p>
  <div className="row"><Btn onClick={() => openAi(c.id, 'manuals')}>Read manuals</Btn><Btn onClick={() => openAi(c.id, 'interviews')}>Read notes</Btn></div></section>;

/** One line that offers a draft for the topic at hand. */
export const AiLine = ({ c, topic }: { c: Case; topic: string }) => !aiDrafts(c) ? null : <p className="ailine small"><Spark /><span>AI can draft answers for this topic from <button className="link" onClick={() => openAi(c.id, 'manuals', topic)}>a manual</button> or <button className="link" onClick={() => openAi(c.id, 'interviews', topic)}>interview notes</button>.</span></p>;

