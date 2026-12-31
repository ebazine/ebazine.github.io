import lib from '../data/library.json';
import beasts from '../data/bestiary.json';
import type { Beast, Case, Control, Domain } from './types';

export const DOMAINS: Domain[] = lib.domains as Domain[];
export const CONTROLS: Control[] = lib.controls as Control[];
export const CONTROL: Record<string, Control> = Object.fromEntries(CONTROLS.map(c => [c.id, c]));

/** Assessments made before version 3 keep the questions, scales and key controls they were made with. */
export const newQuestions = (c: Case) => (c.questions ?? 1) >= 2;
const FIRST: Control[] = CONTROLS.filter(c => !c.since).map(({ parts, paper, practice, last, unit, whole, was, ...x }) => ({ ...x, ...was }));
const FIRST_BY: Record<string, Control> = Object.fromEntries(FIRST.map(c => [c.id, c]));
export const controlsOf = (c: Case) => newQuestions(c) ? CONTROLS : FIRST;
export const controlOf = (c: Case, id: string): Control | undefined => (newQuestions(c) ? CONTROL : FIRST_BY)[id];
export const DOMAIN: Record<string, Domain> = Object.fromEntries(DOMAINS.map(d => [d.code, d]));
export const BEASTS: Beast[] = beasts as Beast[];
export const BEAST: Record<string, Beast> = Object.fromEntries(BEASTS.map(b => [b.id, b]));
