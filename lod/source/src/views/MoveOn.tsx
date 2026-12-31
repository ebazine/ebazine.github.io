import type { ViewProps } from '../App';
import { moveOn } from '../engine/deep';
import { newQuestions } from '../engine/library';
import { EditBtn } from '../ui/kit';

/** Shown in an assessment that was made with the first set of questions. */
export function MoveOn({ c, up, need }: Pick<ViewProps, 'c' | 'up'> & { need?: string }) {
  if (newQuestions(c) || !need && c.status === 'final') return null;
  return <div className="notice info"><p style={{ marginTop: 0 }}><b>This assessment uses the earlier questions.</b> {need ?? 'You can finish it as it is, with the same scoring as before.'}</p>
    {c.status === 'final' ? <p className="small" style={{ marginBottom: 0 }}>It is final, so its questions and result stay as they are. Start a new assessment from it to use the present questions.</p> : <>
      <p className="small">If you move to the present questions, your answers stay. Some key controls will then ask for test results, and some topics can get a stricter result.</p>
      <EditBtn onClick={() => up(moveOn, 'Moved to the present questions', 'Moved to the present questions')}>Move to the present questions</EditBtn></>}
  </div>;
}
