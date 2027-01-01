// Two places that gather what is otherwise spread over the steps: what goes to and from the partner, and the files that can fill in answers.
// They only show how far things have come and lead on. The work itself is done on the page of each part.
import type { ReactNode } from 'react';
import { openAi, type ViewProps } from '../App';
import { outputs } from '../engine/decide';
import { ownCount, ownUsed } from '../engine/own';
import { partnerPlan, planStats } from '../engine/plan';
import { newQuestions } from '../engine/library';
import type { Case } from '../engine/types';
import { Btn, Pill } from '../ui/kit';
import { WordBtn } from './Plan';

type Tone = 'good' | 'warn' | 'bad' | 'neutral' | 'info';
function Item({ title, state, tone = 'neutral', children, act }: { title: string; state?: string; tone?: Tone; children: ReactNode; act: ReactNode }) {
  return <li><div><h2>{title}</h2><p>{children}</p>{state && <Pill tone={tone}>{state}</Pill>}</div><div className="row">{act}</div></li>;
}
/** How far each exchange with the partner has come. Also shown on the overview. */
export function exchange(c: Case, ev: ViewProps['ev']) {
  const own = ownCount(c).all, s = planStats(c), irl = outputs(c, ev).irl.length, plan = partnerPlan(c).rows.length;
  return { own, irl, plan,
    ownState: own ? `${own} answers added` : 'No answers yet', ownTone: (own ? 'good' : 'neutral') as Tone,
    irlState: irl ? `${irl} missing` : 'Nothing missing', irlTone: (irl ? 'warn' : 'neutral') as Tone,
    replyState: !s.asked ? 'No recommendations yet' : s.answered === s.asked ? `All ${s.asked} answered` : `${s.answered} of ${s.asked} answered`, replyTone: (!s.asked ? 'neutral' : s.answered === s.asked ? 'good' : 'warn') as Tone };
}

export function WithPartner({ c, ev, go }: ViewProps) {
  const x = exchange(c, ev);
  return <><h1>With the partner</h1>
    <p className="lead">What you send to the partner, and what comes back. In the order you are likely to need it.</p>
    <ol className="flow">
      {ownUsed(c) && <Item title="Self-assessment" state={x.ownState} tone={x.ownTone} act={<Btn onClick={() => go('own')}>{x.own ? 'See the answers' : 'Send or upload'}</Btn>}>Before the review, the partner answers basic questions about itself. You send a form in Word or PDF and upload it when it comes back.</Item>}
      <Item title="Documents you asked for" state={x.irlState} tone={x.irlTone} act={<Btn onClick={() => go('outputs')}>Open the list</Btn>}>Everything you marked as asked for but not received. Copy the list into an email.</Item>
      <Item title="Slides of the findings" act={<Btn onClick={() => go('slides')}>Make slides</Btn>}>A PowerPoint presentation for the meeting with the partner, before or after the management response.</Item>
      <Item title="Management response" state={x.replyState} tone={x.replyTone} act={<Btn onClick={() => go(x.plan ? 'plan' : 'findings')}>{x.plan ? 'Send or upload' : 'Go to findings'}</Btn>}>For each recommendation, the partner says whether it agrees, what it will do, who does it and by when. Its answers go into the action plan.</Item>
      <Item title="Action plan" act={<>{x.plan > 0 && <WordBtn kind="plan" c={c} label="Download (Word)" />}<Btn onClick={() => go('plan')}>Open</Btn></>}>The agreed plan with owners, deadlines, proof and the dates when the donor is told.</Item>
      <Item title="Final report" act={<Btn onClick={() => go('report')}>Open</Btn>}>Read it before you share it. It can hold things that are meant for the donor only.</Item>
    </ol></>;
}

const here = 'Read in your browser', out = 'Goes to the AI service you choose';
export function FillIn({ c, go }: ViewProps) {
  return <><h1>Fill in from a file</h1>
    <p className="lead">Do you have it on file already? Let Lod read it. You see what it found first, and choose what to keep.</p>
    <ul className="flow">
      {ownUsed(c) && <Item title="The partner’s self-assessment" state={here} tone="good" act={<Btn onClick={() => go('own')}>Upload</Btn>}>The form that came back, in Word or PDF. Fills in facts about the partner and shows its answers next to your ratings.</Item>}
      <Item title="Audit reports and management letters" state={here} tone="good" act={<Btn onClick={() => go('audits')}>Upload</Btn>}>PDF or a photo. Fills in the auditor, the opinion and the observations.</Item>
      {c.engagement.type !== 'spot' && newQuestions(c) && <Item title="A paper form filled in by hand" state={here} tone="good" act={<Btn onClick={() => go('paper')}>Print or upload</Btn>}>Print the questions, tick with a pen, and upload the scan.</Item>}
      <Item title="The partner’s ledger" state={here} tone="good" act={<Btn onClick={() => go('testing', 'pick')}>Upload</Btn>}>Excel or CSV. Lod looks for warning signs and picks the payments to check on the spot.</Item>
      <Item title="The management response" state={here} tone="good" act={<Btn onClick={() => go('plan')}>Upload</Btn>}>The form that came back, in Word or PDF. Fills in the partner’s part of the action plan.</Item>
    </ul>
    <h2>With help from AI (optional)</h2>
    <p className="soft">You need a key of your own from Claude, ChatGPT, Gemini or Mistral. Check first that your organisation and the partner allow it.</p>
    <ul className="flow">
      <Item title="Manuals, policies and guidelines" state={out} tone="warn" act={<Btn onClick={() => openAi(c.id)}>Open AI help</Btn>}>AI drafts answers, and quotes the document, paragraph and page for each one.</Item>
      <Item title="Interview notes" state={out} tone="warn" act={<Btn onClick={() => openAi(c.id, 'interviews')}>Upload notes</Btn>}>Your notes from talks with staff, such as the HR or procurement officer. AI drafts answers to the questions on their topics, and says who said what.</Item>
      <Item title="Patterns in the ledger" state={out} tone="warn" act={<Btn onClick={() => openAi(c.id, 'ledger')}>Open AI help</Btn>}>AI looks for signs of fraud, as a forensic accountant would, and says what to look at.</Item>
    </ul></>;
}
