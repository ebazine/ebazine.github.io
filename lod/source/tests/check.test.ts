import { expect, it } from 'vitest';
import { verdict, type StorageCheck } from '../src/check';
const c = (x: Partial<StorageCheck>): StorageCheck => ({ fresh: 'yes', open: 'yes', read: 'yes', count: 0, used: 0, names: 1, ...x });
it('tells a stuck Lod database from a stuck browser', () => { expect([c({}), c({ read: 'no' }), c({ open: 'no', read: 'skipped' }), c({ fresh: 'no', open: 'no', read: 'skipped' }), c({ fresh: 'error', read: 'no' })].map(verdict)).toEqual(['well', 'lod', 'lod', 'all', 'all']); });
