// The user's own logo. It is kept in this browser and used in the reports. It never becomes part of an assessment or its fingerprint.
import { useSyncExternalStore } from 'react';

export interface Logo { src: string; w: number; h: number }
const KEY = 'lod-logo', subs = new Set<() => void>();
function read(): Logo | null { try { const l = JSON.parse(localStorage.getItem(KEY) ?? 'null'); return l && /^data:image\/png;base64,/.test(l.src) && l.w > 0 && l.h > 0 ? l : null; } catch { return null; } }
let logo: Logo | null = read();
addEventListener('storage', e => { if (e.key === KEY || e.key === null) { logo = read(); subs.forEach(f => f()); } });
export const useLogo = () => useSyncExternalStore(cb => { subs.add(cb); return () => subs.delete(cb); }, () => logo);
/** False when the browser could not keep it. The logo then lasts until the tab closes. */
export function setLogo(l: Logo | null): boolean {
  logo = l; subs.forEach(f => f());
  try { if (l) localStorage.setItem(KEY, JSON.stringify(l)); else localStorage.removeItem(KEY); return true; } catch { return false; }
}

const MAX_W = 1000, MAX_H = 500;
const asUrl = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = () => no(r.error); r.readAsDataURL(b); });
/** An SVG without a size of its own is not drawn by every browser, so it gets one from its viewBox. */
async function sized(f: File): Promise<Blob> {
  if (f.type !== 'image/svg+xml' && !/\.svg$/i.test(f.name)) return f;
  const doc = new DOMParser().parseFromString(await f.text(), 'image/svg+xml'), svg = doc.documentElement; if (svg.nodeName !== 'svg') throw new Error('not an svg');
  const box = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number), w = box.length === 4 && box[2] > 0 ? box[2] : parseFloat(svg.getAttribute('width') ?? '') || 300, h = box.length === 4 && box[3] > 0 ? box[3] : parseFloat(svg.getAttribute('height') ?? '') || 150, k = Math.min(MAX_W / w, MAX_H / h);
  svg.setAttribute('width', String(w * k)); svg.setAttribute('height', String(h * k)); return new Blob([new XMLSerializer().serializeToString(doc)], { type: 'image/svg+xml' });
}
/** Draws the picture anew as a PNG of a sensible size. That also removes hidden details, such as where a photo was taken. */
export async function prepareLogo(f: File): Promise<{ logo: Logo; pale: boolean }> {
  if (f.size > 15e6) throw new Error('The file is larger than 15 MB. Choose a smaller one.');
  const img = new Image();
  try { img.src = await asUrl(await sized(f)); await img.decode(); } catch { throw new Error('This file cannot be read as a picture. Use PNG, JPG, SVG or WebP.'); }
  const k = Math.min(1, MAX_W / img.naturalWidth, MAX_H / img.naturalHeight), w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d', { willReadFrequently: true })!; canvas.width = w; canvas.height = h; g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, w, h);
  // Cut away empty edges, so that the logo lines up with the text.
  const d = g.getImageData(0, 0, w, h).data; let x0 = w, y0 = h, x1 = -1, y1 = -1, dark = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (d[i + 3] < 12) continue; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (d[i + 3] > 100 && 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2] < 215) dark++; }
  if (x1 < 0) throw new Error('The picture is empty.');
  const cut = document.createElement('canvas'); cut.width = x1 - x0 + 1; cut.height = y1 - y0 + 1; cut.getContext('2d')!.drawImage(canvas, -x0, -y0);
  return { logo: { src: cut.toDataURL('image/png'), w: cut.width, h: cut.height }, pale: dark < cut.width * cut.height * 0.01 };
}
