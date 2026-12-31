import { boardGroup, live, needsWork } from '../src/engine/board';
import { evaluate } from '../src/engine/decide';
import { demoCase } from '../src/engine/demo';
import { newCase } from '../src/engine/newCase';

describe('the overview of all controls', () => {
  it('puts every control in the group that its status gives', () => {
    const c = demoCase(), s = evaluate(c).states.filter(live), n = (g: string) => s.filter(x => boardGroup(x) === g).length;
    expect(['weak', 'fair', 'good', 'none', 'todo', 'na'].reduce((a, g) => a + n(g), 0)).toBe(s.length);
    for (const x of s) if (x.status === 'rated') expect(boardGroup(x)).toBe(x.effective! <= 2 ? 'weak' : x.effective === 3 ? 'fair' : 'good');
    expect(n('weak')).toBeGreaterThan(0); expect(n('todo')).toBe(0); expect(n('none')).toBe(s.filter(x => x.status === 'notprovided' || x.status === 'scope').length);
  });
  it('starts with everything to do', () => { const c = newCase({ type: 'full', partner: 'X' } as never), s = evaluate(c).states.filter(live); expect(s.length).toBeGreaterThan(50); expect(s.every(x => boardGroup(x) === 'todo' && !needsWork(x))).toBe(true); });
});
