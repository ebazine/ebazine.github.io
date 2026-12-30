import { BOX, CODE, encode, layout, MARK, MARKS, PAGE, type Desc } from '../src/form/layout';
import { homography } from '../src/form/read';

/** Draws a page as a scanner or a crooked photo would see it. `q` is where the four paper corners land. */
export function scan(d: Desc, marks: Record<string, 'x' | 'full'>, q?: [number, number][], tag = 0) {
  const w = 1300, h = 1800, data = new Uint8Array(w * h).fill(90), S = 4, P = new Uint8Array(PAGE.w * S * PAGE.h * S).fill(235), l = layout(d);
  const fill = (x: number, y: number, a: number, b: number) => { for (let i = Math.round(y * S); i < (y + b) * S; i++) for (let k = Math.round(x * S); k < (x + a) * S; k++) P[i * PAGE.w * S + k] = 30; };
  for (const [x, y] of MARKS) fill(x - MARK / 2, y - MARK / 2, MARK, MARK);
  encode(d, tag).forEach((b, i) => { if (b) fill(CODE.x + i * CODE.cell, CODE.y, CODE.cell, CODE.h); });
  for (const g of l.groups) for (const o of g.options) {
    fill(o.x, o.y, BOX, 0.8); fill(o.x, o.y + BOX - 0.4, BOX, 0.8); fill(o.x, o.y, 0.8, BOX); fill(o.x + BOX - 0.4, o.y, 0.8, BOX);
    const m = marks[`${g.id}=${o.value}`]; if (m === 'full') fill(o.x, o.y, BOX, BOX); if (m === 'x') for (let t = 0; t < 11; t += 0.2) { fill(o.x + t, o.y + t, 1, 1); fill(o.x + 10 - t, o.y + t, 1, 1); }
  }
  const back = homography(q ?? [[30, 20], [1260, 20], [1260, 1761], [30, 1761]], [[0, 0], [PAGE.w, 0], [PAGE.w, PAGE.h], [0, PAGE.h]]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const [u, v] = back(x, y), i = Math.floor(u * S), k = Math.floor(v * S); if (i >= 0 && k >= 0 && i < PAGE.w * S && k < PAGE.h * S) data[y * w + x] = P[k * PAGE.w * S + i] * (0.6 + 0.4 * x / w); }
  return { data, w, h };
}
