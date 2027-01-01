import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { search } from '../src/ui/Find';
import { topicsOf } from '../src/ai/ask';
import { talkTopics } from '../src/ai/interviews';
import { evaluate } from '../src/engine/decide';
import { DOMAINS } from '../src/engine/library';
import { newCase } from '../src/engine/newCase';

const s = (label: string, kind = 'Page', words = '') => ({ label, kind, words, act: () => undefined });
it('finds by name first, then by other words, and by control number', () => {
  const all = [s('Budget', 'Page', 'payroll lines'), s('Staff and payroll'), s('Payroll'), s('Advances', 'Control F.10')], names = (q: string) => search(all, q).map(x => x.label);
  expect(names('payroll')).toEqual(['Payroll', 'Staff and payroll', 'Budget']); expect(names('f.10')).toEqual(['Advances']); expect(names('  ')).toEqual([]); expect(names('zebra')).toEqual([]);
});
it('every topic that offers AI help is one that AI help can tick', () => {
  const c = newCase({ type: 'full' }), ev = evaluate(c), live = DOMAINS.filter(d => ev.states.some(x => x.inScope && x.ctrl.domain === d.code)).map(d => d.code);
  for (const list of [topicsOf(c, ev, false), talkTopics(c, ev, false)]) for (const d of live) expect(list.some(t => t.id === d), d).toBe(true);
});
it('AI help is one step away on every page of an assessment', () => {
  const shell = readFileSync('src/ui/Shell.tsx', 'utf8'); expect(shell.match(/onClick=\{ai\}/g)).toHaveLength(2);
});
