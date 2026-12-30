// Reads a scanned page: finds the corner marks, decodes the page, measures every box. Pure arithmetic on a grey image.
import { BOX, CODE, decode, layout, MARKS, PAGE, type Group, type Layout, type Rect } from './layout';

export interface Grey { data: Uint8Array | Uint8ClampedArray; w: number; h: number }
type P = [number, number];
/** Maps a point on the form to a point in the image. */
export type Warp = (x: number, y: number) => P;
export interface BoxRead { fill: number; found: boolean }
export interface GroupRead { group: Group; values: string[]; unsure: string }
export interface PageRead { layout: Layout; tag: number; warp: Warp; groups: GroupRead[]; written: string[] }
export type ReadResult = { ok: true; page: PageRead } | { ok: false; why: 'corners' | 'code' | 'outdated' };

/** Dark or not, judged against the surroundings, so shadows on a photo do no harm. */
export function threshold(g: Grey): Uint8Array {
  const { w, h, data } = g, r = Math.max(12, Math.round(Math.max(w, h) / 22)), out = new Uint8Array(w * h), W = w + 1;
  const sum = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += data[y * w + x]; sum[(y + 1) * W + x + 1] = sum[y * W + x + 1] + row; } }
  for (let y = 0; y < h; y++) { const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1); for (let x = 0; x < w; x++) { const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
    const mean = (sum[y1 * W + x1] - sum[y0 * W + x1] - sum[y1 * W + x0] + sum[y0 * W + x0]) / ((y1 - y0) * (x1 - x0)); out[y * w + x] = data[y * w + x] < mean * 0.8 ? 1 : 0; } }
  return out;
}

interface Blob { x: number; y: number; n: number }
/** Solid, roughly square shapes of the size of a corner mark. */
function squares(bin: Uint8Array, w: number, h: number): Blob[] {
  const W = w >> 1, H = h >> 1, m = new Uint8Array(W * H), long = Math.max(W, H), out: Blob[] = [], stack: number[] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = 2 * y * w + 2 * x; m[y * W + x] = bin[i] + bin[i + 1] + bin[i + w] + bin[i + w + 1] > 1 ? 1 : 0; }
  for (let s = 0; s < m.length; s++) if (m[s]) {
    let n = 0, sx = 0, sy = 0, x0 = W, x1 = 0, y0 = H, y1 = 0; stack.push(s); m[s] = 0;
    while (stack.length) { const i = stack.pop()!, x = i % W, y = (i - x) / W; n++; sx += x; sy += y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x && m[i - 1]) { m[i - 1] = 0; stack.push(i - 1); } if (x < W - 1 && m[i + 1]) { m[i + 1] = 0; stack.push(i + 1); } if (y && m[i - W]) { m[i - W] = 0; stack.push(i - W); } if (y < H - 1 && m[i + W]) { m[i + W] = 0; stack.push(i + W); } }
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
    if (Math.max(bw, bh) < long * 0.045 && Math.min(bw, bh) > long * 0.0075 && bw / bh < 1.7 && bh / bw < 1.7 && n > bw * bh * 0.55) out.push({ x: 2 * sx / n + 0.5, y: 2 * sy / n + 0.5, n });
  }
  return out;
}

export function homography(from: P[], to: P[]): Warp {
  const a: number[][] = [];
  from.forEach(([x, y], i) => { const [u, v] = to[i]; a.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]); });
  for (let c = 0; c < 8; c++) { let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r; [a[c], a[p]] = [a[p], a[c]]; for (let r = 0; r < 8; r++) if (r !== c) { const f = a[r][c] / a[c][c]; for (let k = c; k < 9; k++) a[r][k] -= f * a[c][k]; } }
  const h = a.map((r, i) => r[8] / r[i]);
  return (x, y) => { const d = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / d, (h[3] * x + h[4] * y + h[5]) / d]; };
}

function readCode(dark: (x: number, y: number) => number): number[] {
  const out: number[] = [];
  for (let i = 0; i < CODE.bits; i++) { let n = 0; for (const dx of [0.35, 0.5, 0.65]) for (const dy of [0.3, 0.5, 0.7]) n += dark(CODE.x + (i + dx) * CODE.cell, CODE.y + dy * CODE.h); out.push(n > 4 ? 1 : 0); }
  return out;
}

/** The box outline is looked for near its expected place, because paper curls. */
function measure(dark: (x: number, y: number) => number, x: number, y: number): BoxRead {
  let best = -1, bx = 0, by = 0;
  const edge = (dx: number, dy: number) => { let n = 0; for (let i = 0; i < 8; i++) { const t = (i + 0.5) / 8 * BOX; n += dark(x + dx + t, y + dy) + dark(x + dx + t, y + dy + BOX) + dark(x + dx, y + dy + t) + dark(x + dx + BOX, y + dy + t); } return n; };
  for (let dy = -4; dy <= 4; dy += 0.5) for (let dx = -4; dx <= 4; dx += 0.5) { const s = edge(dx, dy) - (Math.abs(dx) + Math.abs(dy)) * 0.15; if (s > best) { best = s; bx = dx; by = dy; } }
  let n = 0; const N = 14, inset = 1.9, step = (BOX - 2 * inset) / N;
  for (let i = 0; i < N; i++) for (let k = 0; k < N; k++) n += dark(x + bx + inset + (i + 0.5) * step, y + by + inset + (k + 0.5) * step);
  return { fill: n / (N * N), found: best > 15 };
}

const NONE = 0.018, SURE = 0.09, FULL = 0.8;
/** Turns ink into answers. Anything doubtful is left to the person. */
export function judge(group: Group, reads: BoxRead[]): GroupRead {
  const o = group.options.map((x, i) => ({ v: x.value, ...reads[i] })), crossed = o.filter(x => x.fill >= SURE && x.fill < FULL), full = o.filter(x => x.fill >= FULL), faint = o.filter(x => x.fill >= NONE && x.fill < SURE);
  const g = (values: string[], unsure = ''): GroupRead => ({ group, values, unsure });
  if (o.some(x => !x.found && x.fill >= NONE)) return g(crossed.map(x => x.v).slice(0, group.multi ? undefined : 1), 'Lod could not see the boxes clearly.');
  if (group.multi) return full.length && !crossed.length ? g(full.map(x => x.v), 'A box is filled in completely. Is it an answer or a correction?') : g(crossed.map(x => x.v), faint.length ? 'There is a faint mark.' : '');
  if (crossed.length === 1) { const f = Math.max(0, ...faint.map(x => x.fill)); return g([crossed[0].v], f * 1.5 > crossed[0].fill ? 'There is a mark in another box too.' : ''); }
  if (crossed.length > 1) return g([], 'More than one box is crossed.');
  if (full.length === 1) return g([full[0].v], 'The box is filled in completely. Is it an answer or a correction?');
  if (full.length > 1) return g([], 'More than one box is filled in.');
  return faint.length ? g(faint.length === 1 ? [faint[0].v] : [], 'The mark is faint.') : g([]);
}

export function readPage(img: Grey): ReadResult {
  const bin = threshold(img), { w, h } = img, found = squares(bin, w, h);
  if (found.length < 4) return { ok: false, why: 'corners' };
  const pick = (f: (b: Blob) => number) => [...found].sort((a, b) => f(a) - f(b)).slice(0, 5);
  const tl = pick(b => b.x + b.y), tr = pick(b => b.y - b.x), br = pick(b => -b.x - b.y), bl = pick(b => b.x - b.y);
  let outdated = false, square = false;
  for (const a of tl) for (const b of tr) for (const c of br) for (const d of bl) {
    const q = [a, b, c, d], n = q.map(x => x.n); if (new Set(q).size < 4 || Math.max(...n) > 2.6 * Math.min(...n)) continue;
    const side = (p: Blob, r: Blob) => Math.hypot(p.x - r.x, p.y - r.y), s = [side(a, b), side(b, c), side(c, d), side(d, a)];
    if (Math.min(...s) < Math.max(w, h) * 0.25 || Math.max(s[0], s[2]) > 1.35 * Math.min(s[0], s[2]) || Math.max(s[1], s[3]) > 1.35 * Math.min(s[1], s[3])) continue;
    square = true;
    for (let turn = 0; turn < 4; turn++) {
      const warp = homography(MARKS, q.map((_, i) => { const m = q[(i + turn) % 4]; return [m.x, m.y] as P; }));
      const dark = (x: number, y: number) => { const [u, v] = warp(x, y), i = Math.round(u), k = Math.round(v); return i >= 0 && k >= 0 && i < w && k < h ? bin[k * w + i] : 0; };
      const code = decode(readCode(dark)); if (!code) continue; if (code === 'outdated') { outdated = true; continue; }
      const l = layout(code.desc);
      return { ok: true, page: { layout: l, tag: code.tag, warp, groups: l.groups.map(g => judge(g, g.options.map(o => measure(dark, o.x, o.y)))), written: l.writes.filter(x => hasInk(dark, x.rect)).map(x => x.id) } };
    }
  }
  return { ok: false, why: outdated ? 'outdated' : square ? 'code' : 'corners' };
}
function hasInk(dark: (x: number, y: number) => number, r: Rect) { let n = 0; for (let y = r.y + 3.5; y < r.y + r.h - 3.5; y++) for (let x = r.x + 3.5; x < r.x + r.w - 3.5; x++) n += dark(x, y); return n >= 12; }

/** The page as it was printed: upright, straight and cropped. */
export function straighten(rgba: Uint8ClampedArray, w: number, h: number, warp: Warp, scale: number): { data: Uint8ClampedArray; w: number; h: number } {
  const W = Math.round(PAGE.w * scale), H = Math.round(PAGE.h * scale), out = new Uint8ClampedArray(W * H * 4).fill(255);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const [u, v] = warp(x / scale, y / scale), i = Math.round(u), k = Math.round(v); if (i < 0 || k < 0 || i >= w || k >= h) continue; const s = (k * w + i) * 4, d = (y * W + x) * 4; out[d] = rgba[s]; out[d + 1] = rgba[s + 1]; out[d + 2] = rgba[s + 2]; }
  return { data: out, w: W, h: H };
}
