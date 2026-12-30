import lib from '../data/library.json';
import beasts from '../data/bestiary.json';
import type { Beast, Control, Domain } from './types';

export const DOMAINS: Domain[] = lib.domains as Domain[];
export const CONTROLS: Control[] = lib.controls as Control[];
export const CONTROL: Record<string, Control> = Object.fromEntries(CONTROLS.map(c => [c.id, c]));
export const DOMAIN: Record<string, Domain> = Object.fromEntries(DOMAINS.map(d => [d.code, d]));
export const BEASTS: Beast[] = beasts as Beast[];
export const BEAST: Record<string, Beast> = Object.fromEntries(BEASTS.map(b => [b.id, b]));
