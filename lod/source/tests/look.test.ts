import { describe, expect, it } from 'vitest';
import { contrast, fileLook, palette, PLAIN, readColour, SCHEMES, soundLook } from '../src/look';

/** Text and the grounds it stands on, in the light and the dark page. 4.5 is the level of WCAG AA. */
const PAIRS = (l: Record<string, string>, d: Record<string, string>): [string, string, string, number][] => [
  ...(['ink', 'soft', 'faint', 'neutral'] as const).flatMap(t => [['light ' + t, l[t], l.ground, 4.5], ['light ' + t + ' well', l[t], l.well, 4.5], ['dark ' + t, d[t], d.ground, 4.5], ['dark ' + t + ' sheet', d[t], d.sheet, 4.5]] as [string, string, string, number][]),
  ['white on band', '#ffffff', l.deep, 4.5], ['white on band 2', '#ffffff', l['deep-2'], 4.5], ['soft on band', l['deep-soft'], l.deep, 4.5], ['soft on band 2', l['deep-soft'], l['deep-2'], 4.5], ['mark on band', l.lime, l.deep, 4.5], ['mark on band 2', l.lime, l['deep-2'], 4.5], ['text on mark', l['on-lime'], l.lime, 4.5],
  ['accent', l.accent, l.ground, 4.5], ['accent ink on wash', l['accent-ink'], l['accent-wash'], 4.5], ['link', l.link, l.ground, 4.5], ['ink on wash', l.ink, l['accent-wash'], 4.5], ['white on accent', '#ffffff', l.accent, 4.5],
  ['dark accent', d.accent, d.ground, 4.5], ['dark on accent', d['on-accent'], d.accent, 4.5], ['dark link', d.link, d.sheet, 4.5], ['dark ink on wash', d.ink, d['accent-wash'], 4.5], ['dark accent ink on wash', d['accent-ink'], d['accent-wash'], 4.5], ['mark on dark band', l.lime, d.deep, 4.5], ['mark on dark band 2', l.lime, d['deep-2'], 4.5], ['soft on dark band', l['deep-soft'], d.deep, 4.5], ['soft on dark band 2', l['deep-soft'], d['deep-2'], 4.5],
];
describe('appearance', () => {
  it('keeps text readable with every scheme and with any two colours', () => {
    const pairs: [string, string, boolean][] = SCHEMES.slice(1).map(s => [s.main, s.mark, s.id === 'contrast']), some = ['#000000', '#ffffff', '#808080', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#00ffff', '#ff00ff', '#0057b8', '#ffd700', '#e4002b', '#007a33', '#f4a3c0', '#123456'];
    for (const a of some) for (const b of some) pairs.push([a, b, false]); const bad: string[] = [];
    for (const [a, b, s] of pairs) { const p = palette(a, b, s); for (const [n, x, y, min] of PAIRS(p.light, p.dark)) if (contrast(x, y) < min) bad.push(`${a} ${b} ${n} ${x} on ${y} ${contrast(x, y).toFixed(2)}`); }
    expect(bad).toEqual([]);
  });
  it('reads colours as brand guides write them', () => { expect(['#0057B8', '0057b8', '#abc', 'rgb(0, 87, 184)', '0 87 184'].map(readColour)).toEqual(['#0057b8', '#0057b8', '#aabbcc', '#0057b8', '#0057b8']); expect(['', 'blue', '#12', '300,1,1'].map(readColour)).toEqual([null, null, null, null]); });
  it('takes nothing from a file that could reach into the page', () => {
    const l = soundLook({ scheme: 'own', main: 'red;}body{display:none', mark: '#ffffff', size: 'huge', font: 'own', fontName: "x'; } * { color: red", tight: 'yes' }); expect(l.scheme).toBe('lod'); expect(l.main).toBe(PLAIN.main); expect(l.size).toBe('m'); expect(l.tight).toBe(false); expect(l.fontName).not.toMatch(/[;{}':]/);
    expect(soundLook(null)).toEqual(PLAIN);
  });
  it('uses the chosen colours in files only when the user wants it', () => { const l = { ...PLAIN, scheme: 'ocean', main: '#123a5c', mark: '#7fd6e6' }; expect(fileLook(l).deep).not.toBe('35122F'); expect(fileLook({ ...l, inFiles: false }).deep).toBe('35122F'); expect(fileLook(PLAIN)).toMatchObject({ deep: '35122F', accent: '8A3A7C', font: '' }); });
});
