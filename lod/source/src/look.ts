// How Lod looks: colours, text size, typeface, spacing. Kept in this browser, and never part of an assessment.
// The user picks two colours. Everything else is worked out from them, so that text stays readable whatever they pick.
import { useSyncExternalStore } from 'react';

export interface Look { scheme: string; main: string; mark: string; size: 's' | 'm' | 'l' | 'xl'; font: 'lod' | 'system' | 'arial' | 'serif' | 'own'; fontName: string; tight: boolean; inFiles: boolean; logoOnTop: boolean }
export type Mode = 'auto' | 'light' | 'dark';
type Rgb = [number, number, number];
export type Palette = Record<string, string>;

export const SCHEMES: { id: string; label: string; main: string; mark: string }[] = [
  { id: 'lod', label: 'Lod', main: '#35122f', mark: '#d9ef4f' },
  { id: 'ocean', label: 'Ocean', main: '#123a5c', mark: '#7fd6e6' },
  { id: 'forest', label: 'Forest', main: '#1d4331', mark: '#f0c75a' },
  { id: 'clay', label: 'Clay', main: '#6a2b1c', mark: '#f6bd8b' },
  { id: 'indigo', label: 'Indigo', main: '#2b2f77', mark: '#ffc94d' },
  { id: 'graphite', label: 'Graphite', main: '#2e3338', mark: '#ff9f5a' },
  { id: 'contrast', label: 'High contrast', main: '#000000', mark: '#ffe100' },
];
export const SIZES: { value: Look['size']; label: string; share: number }[] = [{ value: 's', label: 'Small', share: 90 }, { value: 'm', label: 'Normal', share: 100 }, { value: 'l', label: 'Large', share: 112.5 }, { value: 'xl', label: 'Very large', share: 125 }];
export const FONTS_TO_PICK: { value: Look['font']; label: string; css: string; /** The name that Word and PowerPoint know. */ office: string }[] = [
  { value: 'lod', label: 'Lod’s own', css: '', office: '' }, { value: 'system', label: 'Same as this computer', css: 'system-ui, sans-serif', office: 'Calibri' },
  { value: 'arial', label: 'Arial', css: "Arial, 'Liberation Sans', Helvetica, sans-serif", office: 'Arial' }, { value: 'serif', label: 'Georgia', css: "Georgia, 'Times New Roman', serif", office: 'Georgia' }, { value: 'own', label: 'Another one', css: '', office: '' }];
export const PLAIN: Look = { scheme: 'lod', main: SCHEMES[0].main, mark: SCHEMES[0].mark, size: 'm', font: 'lod', fontName: '', tight: false, inFiles: true, logoOnTop: true };

// ── Colour ────────────────────────────────────────────────────────────
const isHex = (s: unknown): s is string => typeof s === 'string' && /^#[0-9a-f]{6}$/i.test(s);
/** Reads what people paste from a brand guide: #1A2B3C, 1a2b3c, #abc or rgb(1, 2, 3). */
export function readColour(s: string): string | null {
  const t = s.trim().toLowerCase().replace(/^#/, ''); if (/^[0-9a-f]{6}$/.test(t)) return `#${t}`; if (/^[0-9a-f]{3}$/.test(t)) return `#${[...t].map(x => x + x).join('')}`;
  const m = /^(?:rgb\()?\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*\)?$/.exec(t), n = m?.slice(1).map(Number); return n && n.every(x => x < 256) ? `#${n.map(x => x.toString(16).padStart(2, '0')).join('')}` : null;
}
const rgb = (h: string): Rgb => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb, linear = (x: number) => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4, curve = (x: number) => x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055;
const light = (h: string) => { const [r, g, b] = rgb(h).map(linear); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a: string, b: string) => { const x = light(a), y = light(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
/** Lightness, strength and hue, the way the eye sees them (OKLCH). */
function lch(h: string): Rgb {
  const [r, g, b] = rgb(h).map(linear), l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s; return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(A, B), Math.atan2(B, A)];
}
function hex(L: number, C: number, H: number): string {
  for (let c = C; ; c = c < 0.004 ? 0 : c - 0.004) { // a colour that no screen can show is made weaker until it can
    const A = c * Math.cos(H), B = c * Math.sin(H), l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
    const v = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
    if (c === 0 || v.every(x => x > -0.0005 && x < 1.0005)) return `#${v.map(x => Math.round(curve(Math.min(1, Math.max(0, x))) * 255).toString(16).padStart(2, '0')).join('')}`;
  }
}
/** Makes a colour lighter or darker, only as much as needed to be read on all of these grounds. */
function readable(colour: string, on: string[], least: number, way: 1 | -1): string {
  const ok = (x: string) => on.every(g => contrast(x, g) >= least); if (ok(colour)) return colour; const [l, c, h] = lch(colour);
  for (let L = l; L >= 0 && L <= 1; L += way * 0.01) { const x = hex(L, c, h); if (ok(x)) return x; } return way > 0 ? '#ffffff' : '#000000';
}

// Lod's own values, as in styles.css. Another scheme keeps how light each one is and changes its hue.
const LIGHT: Palette = { ground: '#f5f2f4', well: '#f8f4f7', rule: '#dcd2da', 'rule-2': '#ebe4e9', edge: '#ab9ba7', ink: '#291625', soft: '#645660', faint: '#6e606a', neutral: '#5a4b56', 'neutral-bg': '#eee8ec' };
const DARK: Palette = { ground: '#190e16', sheet: '#241720', well: '#1e121b', rule: '#47353f', 'rule-2': '#35262f', edge: '#6d5865', ink: '#f1e8ef', soft: '#bfaeba', faint: '#a694a1', deep: '#12070f', 'deep-2': '#331e2d', neutral: '#c6b6c1', 'neutral-bg': '#35262f' };
export function palette(main: string, mark: string, strong = false): { light: Palette; dark: Palette } {
  const [ml, mc, mh] = lch(main), much = Math.min(1, mc / 0.07), tint = (p: Palette) => Object.fromEntries(Object.entries(p).map(([k, v]) => { const [l, c] = lch(v); return [k, hex(l, c * much, mh)]; }));
  const day: Palette = tint(LIGHT), night = tint(DARK), flip = (on: string) => contrast('#ffffff', on) >= contrast('#161116', on) ? '#ffffff' : '#161116';
  if (strong) { Object.assign(day, { ground: '#ffffff', well: '#f4f4f4', rule: '#8a8a8a', 'rule-2': '#b5b5b5', edge: '#4a4a4a', ink: '#000000', soft: '#2b2b2b', faint: '#3a3a3a' }); Object.assign(night, { ground: '#000000', sheet: '#0c0c0c', well: '#161616', rule: '#8a8a8a', 'rule-2': '#5c5c5c', edge: '#b5b5b5', ink: '#ffffff', soft: '#e2e2e2', faint: '#d0d0d0', deep: '#000000', 'deep-2': '#2b2b2b' }); }
  const deep = readable(main, ['#ffffff'], 8.5, -1), dl = lch(deep)[0], band = (l: number, c = mc) => hex(Math.min(0.97, l), Math.min(c, mc), mh);
  const onBand = { 'deep-rule': band(dl + 0.12), 'deep-edge': band(dl + 0.32, 0.07) };
  const lime = readable(mark, [deep, band(dl + 0.07), night.deep, night['deep-2']], 4.5, 1), [yl, yc, yh] = lch(lime);
  Object.assign(day, { deep, 'deep-2': band(dl + 0.07), ...onBand, 'deep-ink': hex(0.95, 0.014 * much, mh), 'deep-text': readable(hex(0.87, 0.025 * much, mh), [band(dl + 0.07)], 5, 1), 'deep-soft': readable(hex(0.8, 0.035 * much, mh), [deep, band(dl + 0.07)], 4.6, 1),
    lime, 'on-lime': flip(lime), 'lime-hi': hex(Math.min(0.97, yl + 0.04), yc, yh), 'bob-2': hex(yl * 0.8, yc * 0.85, yh) });
  const grounds = [day.ground, day.well, '#ffffff', hex(0.955, 0.016 * much, mh)], accent = readable(hex(Math.max(ml, 0.47), Math.max(mc, mc > 0.02 ? 0.1 : mc), mh), grounds, strong ? 7 : 5.2, -1), al = lch(accent)[0];
  Object.assign(day, { accent, 'on-accent': '#ffffff', 'accent-ink': hex(al - 0.05, mc, mh), link: hex(al - 0.05, Math.max(mc, mc > 0.02 ? 0.1 : mc), mh), 'accent-wash': hex(0.955, 0.016 * much, mh) });
  const bright = readable(lime, [night.ground, night.sheet, night.well], 7, 1);
  Object.assign(night, { accent: bright, 'on-accent': flip(bright), 'accent-ink': bright, link: readable(hex(0.8, Math.min(0.09, mc), mh), [night.sheet], 7, 1), 'accent-wash': hex(0.31, Math.min(0.045, yc), yh), 'deep-rule': hex(0.36, 0.05 * much, mh), 'deep-edge': hex(0.58, 0.06 * much, mh) });
  return { light: day, dark: night };
}

// ── What is kept ──────────────────────────────────────────────────────
const KEY = 'lod-look', THEME = 'lod-theme', here = typeof document !== 'undefined', subs = new Set<() => void>();
const one = <T,>(v: unknown, of: readonly T[], or: T) => of.includes(v as T) ? v as T : or;
/** Font names go into a style sheet and into files, so only letters, digits, spaces and hyphens pass. */
export const fontWord = (s: unknown) => typeof s === 'string' ? s.replace(/[^\p{L}\p{N} -]/gu, '').slice(0, 40) : '';
export function soundLook(x: unknown): Look {
  const l = (x && typeof x === 'object' ? x : {}) as Partial<Look>, s = SCHEMES.find(y => y.id === l.scheme), own = l.scheme === 'own' && isHex(l.main) && isHex(l.mark), yes = (v: unknown, or: boolean) => typeof v === 'boolean' ? v : or;
  return { scheme: own ? 'own' : s?.id ?? 'lod', main: own ? l.main! : (s ?? SCHEMES[0]).main, mark: own ? l.mark! : (s ?? SCHEMES[0]).mark, size: one(l.size, SIZES.map(y => y.value), 'm'), font: one(l.font, FONTS_TO_PICK.map(y => y.value), 'lod'), fontName: fontWord(l.fontName), tight: yes(l.tight, false), inFiles: yes(l.inFiles, true), logoOnTop: yes(l.logoOnTop, true) };
}
const read = (): { look: Look; mode: Mode } => { if (!here) return { look: PLAIN, mode: 'auto' }; let look = PLAIN, mode: Mode = 'auto'; try { look = soundLook(JSON.parse(localStorage.getItem(KEY) ?? 'null')); const m = localStorage.getItem(THEME); mode = m === 'light' || m === 'dark' ? m : 'auto'; } catch { /* nothing is kept */ } return { look, mode }; };
let state = read();
const system = here && typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;
export const isDark = () => state.mode === 'dark' || state.mode === 'auto' && !!system?.matches;
const face = (l: Look) => l.font === 'own' ? fontWord(l.fontName).trim() && `'${fontWord(l.fontName).trim()}', system-ui, sans-serif` : FONTS_TO_PICK.find(f => f.value === l.font)!.css;
/** Writes the look into the page. Lod's own look needs nothing, because it is the style sheet itself. */
function paint() {
  if (!here) return; const { look: l } = state, root = document.documentElement; root.dataset.theme = isDark() ? 'dark' : 'light';
  root.style.fontSize = l.size === 'm' ? '' : `${SIZES.find(s => s.value === l.size)!.share}%`; if (l.tight) root.dataset.tight = ''; else delete root.dataset.tight;
  const list = (p: Palette) => Object.entries(p).map(([k, v]) => `--${k}:${v}`).join(';'), p = l.scheme === 'lod' ? null : palette(l.main, l.mark, l.scheme === 'contrast'), f = face(l);
  let el = document.getElementById('look'); if (!el) { el = document.createElement('style'); el.id = 'look'; document.head.append(el); }
  el.textContent = `${p ? `:root,.report{${list(p.light)}}:root[data-theme='dark']{${list(p.dark)}}` : ''}${f ? `:root{--head:${f};--body:${f}}` : ''}${p && !l.inFiles ? '.report{--rep:#35122f;--rep-line:#8a3a7c}' : ''}`;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', p ? p.light.deep : '#35122f');
}
const change = (s: Partial<typeof state>) => { state = { ...state, ...s }; paint(); subs.forEach(f => f()); };
export const useLook = () => useSyncExternalStore(cb => { subs.add(cb); return () => subs.delete(cb); }, () => state);
/** False when the browser could not keep it. */
export function setLook(p: Partial<Look>): boolean { const look = soundLook({ ...state.look, ...p }); change({ look }); try { localStorage.setItem(KEY, JSON.stringify(look)); return true; } catch { return false; } }
export function setMode(mode: Mode) { change({ mode }); try { if (mode === 'auto') localStorage.removeItem(THEME); else localStorage.setItem(THEME, mode); } catch { /* lasts until the tab closes */ } }
if (here) { paint(); system?.addEventListener('change', () => change({})); addEventListener('storage', e => { if ([KEY, THEME, null].includes(e.key)) change(read()); }); }

/** Severity, priority and answers in the files: a small dot beside the word. Calm colours, in the order red, orange, yellow, green. */
export const DOT: Record<string, string> = { Critical: 'B5392B', Urgent: 'B5392B', High: 'D9823B', Medium: 'E0B93F', Low: '8DAA8A', none: 'B4BABF' };
/** Colours and typeface for the files that Lod makes, without the # that Word and PowerPoint do not want. */
export interface FileLook { ink: string; deep: string; accent: string; link: string; mark: string; soft: string; rule: string; well: string; pale: string; /** The main colour, very light, for a field behind dark text. */ wash: string; /** Empty: Lod's own typefaces. */ font: string }
const thin = (h: string) => [0, 2, 4].map(i => Math.round(255 - (255 - parseInt(h.slice(i, i + 2), 16)) * 0.15).toString(16).padStart(2, '0')).join('').toUpperCase();
export function fileLook(l: Look = state.look): FileLook {
  if (l.scheme === 'lod' || !l.inFiles) return { ink: '1E2022', deep: '35122F', accent: '8A3A7C', link: '7A2F6D', mark: 'D9EF4F', soft: '62686D', rule: 'D6D9DB', well: 'F4F5F5', pale: 'F0E3ED', wash: thin('8A3A7C'), font: l.inFiles ? officeFont(l) : '' };
  const p = palette(l.main, l.mark, l.scheme === 'contrast').light, x = (k: string) => p[k].slice(1).toUpperCase();
  return { ink: x('ink'), deep: x('deep'), accent: x('accent'), link: x('link'), mark: x('lime'), soft: x('soft'), rule: x('rule'), well: x('well'), pale: x('deep-ink'), wash: thin(x('accent')), font: officeFont(l) };
}
const officeFont = (l: Look) => l.font === 'own' ? fontWord(l.fontName).trim() : FONTS_TO_PICK.find(f => f.value === l.font)!.office;
