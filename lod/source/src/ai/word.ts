// The text of a Word file, with the paragraph numbers that Word works out itself and the pages it showed when the file was last saved.
export interface WordPart { page?: number; section?: string; text: string }
export const entity = (s: string) => s.replace(/&(#x?[0-9a-f]+|amp|lt|gt|quot|apos);/gi, (m, e: string) => e[0] === '#' ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[e.toLowerCase()] ?? m);
const val = (xml: string, tag: string) => new RegExp(`<w:${tag} [^>]*?w:val="([^"]*)"`).exec(xml)?.[1], id = (xml: string, a: string) => new RegExp(`w:${a}="([^"]*)"`).exec(xml)?.[1] ?? '';
const roman = (n: number) => { let s = ''; for (const [v, r] of [[100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as const) while (n >= v) { s += r; n -= v; } return s; };
const letter = (n: number) => String.fromCharCode(97 + (n - 1) % 26).repeat(Math.ceil(n / 26));

interface Level { start: number; fmt: string; text: string; legal: boolean; style?: string }
/** Counts as Word does: each list has nine levels, and a level starts again after a higher one. */
function numbering(xml: string, styles: string) {
  const level = (x: string): Level => ({ start: Number(val(x, 'start') ?? 1), fmt: val(x, 'numFmt') ?? 'decimal', text: entity(val(x, 'lvlText') ?? ''), legal: /<w:isLgl(?: w:val="(?:1|true)")?\/>/.test(x), style: val(x, 'pStyle') });
  const levels = (x: string) => new Map([...x.matchAll(/<w:lvl [\s\S]*?<\/w:lvl>/g)].map(([l]) => [Number(id(l, 'ilvl')), level(l)]));
  const lists = new Map([...xml.matchAll(/<w:abstractNum [\s\S]*?<\/w:abstractNum>/g)].map(([a]) => [id(a, 'abstractNumId'), levels(a)]));
  const nums = new Map([...xml.matchAll(/<w:num [\s\S]*?<\/w:num>/g)].map(([n]) => [id(n, 'numId'), { list: val(n, 'abstractNumId') ?? '', starts: new Map([...n.matchAll(/<w:lvlOverride [^>]*w:ilvl="(\d)"[^>]*>\s*<w:startOverride w:val="(\d+)"/g)].map(m => [Number(m[1]), Number(m[2])])) }]));
  const style = new Map([...styles.matchAll(/<w:style [\s\S]*?<\/w:style>/g)].map(([s]) => [id(s, 'styleId'), { num: val(s, 'numId'), lvl: val(s, 'ilvl'), base: val(s, 'basedOn'), name: val(s, 'name') ?? '', outline: val(s, 'outlineLvl') }]));
  const of = <K extends 'num' | 'lvl' | 'outline'>(s: string | undefined, k: K) => { for (let i = 0, x = style.get(s ?? ''); x && i < 12; i++, x = style.get(x.base ?? '')) if (x[k] !== undefined) return x[k]; return undefined; };
  const counts = new Map<string, number[]>(), used = new Set<string>();
  return {
    style: (s?: string) => style.get(s ?? '')?.name ?? s ?? '', heading: (s?: string) => { const o = of(s, 'outline'); return o !== undefined && Number(o) < 9; },
    next(props: string): string {
      const s = val(props, 'pStyle'), num = val(props, 'numId') ?? of(s, 'num'), n = nums.get(num ?? ''); if (!n || num === '0') return ''; const list = lists.get(n.list); if (!list) return '';
      const own = [...list].find(([, l]) => l.style === s && s)?.[0], at = Number(val(props, 'ilvl') ?? of(s, 'lvl') ?? own ?? 0), l = list.get(at); if (!l) return '';
      const c = counts.get(n.list) ?? []; if (!used.has(num!)) { used.add(num!); for (const [k, v] of n.starts) c[k] = v - 1; }
      for (let k = 0; k < at; k++) c[k] ??= list.get(k)?.start ?? 1; c[at] = (c[at] ?? l.start - 1) + 1; c.length = at + 1; counts.set(n.list, c);
      if (l.fmt === 'bullet' || l.fmt === 'none') return '';
      return l.text.replace(/%(\d)/g, (_, d) => { const k = Number(d) - 1, v = c[k] ?? 1, f = l.legal ? 'decimal' : list.get(k)?.fmt; return f === 'lowerLetter' ? letter(v) : f === 'upperLetter' ? letter(v).toUpperCase() : f === 'lowerRoman' ? roman(v) : f === 'upperRoman' ? roman(v).toUpperCase() : f === 'decimalZero' ? String(v).padStart(2, '0') : String(v); });
    },
  };
}

/** Word writes down where its pages ended. Files from other programs often lack that, and then the page stays unknown. */
export function fromWord(xml: string, numbers = '', styles = ''): { parts: WordPart[]; title: string } {
  const parts: WordPart[] = [], paged = /<w:lastRenderedPageBreak\/>/.test(xml), num = numbering(numbers, styles); let page = 1, section: string | undefined, text: string[] = [], size = 0, title = '';
  const close = () => { if (text.length) parts.push({ ...(paged ? { page } : {}), ...(section ? { section } : {}), text: text.join('\n\n') }); text = []; size = 0; };
  const read = (p: string) => entity([...p.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr|noBreakHyphen)(?: [^>]*)?\/>|<w:(lastRenderedPageBreak)\/>/g)].map(m => m[3] ? '\f' : m[2] ? m[2] === 'noBreakHyphen' ? '-' : ' ' : m[1]).join(''));
  const para = '<w:p(?: [^>]*[^/>])?>[\\s\\S]*?<\\/w:p>', body = new RegExp(`<w:tr[ >][\\s\\S]*?<\\/w:tr>|${para}`, 'g');
  for (const [b] of xml.replace(/<w:(tabs|del|moveFrom)(?: [^>]*[^/>])?>[\s\S]*?<\/w:\1>/g, '').matchAll(body)) {
    const props = /<w:pPr>[\s\S]*?<\/w:pPr>/.exec(b)?.[0] ?? '', row = b.startsWith('<w:tr'), s = row ? undefined : val(props, 'pStyle'), name = num.style(s);
    const raw = row ? [...b.matchAll(new RegExp(para, 'g'))].map(([p]) => read(p)).filter(t => t.trim()).join(' | ') : read(b), bare = raw.replace(/\s+/g, ' ').trim();
    if (!bare) { for (const _ of raw.matchAll(/\f/g)) { void _; close(); page++; } continue; }
    const no = row ? '' : num.next(props), heading = !row && bare.length < 140 && (/heading|rubrik|titre|title|berschrift/i.test(name) || /<w:outlineLvl /.test(props) || num.heading(s));
    if (!title && /^(title|titel|titre)$/i.test(name)) title = bare;
    if (heading && size > 300 || size > 5000) close();
    raw.split('\f').forEach((t, i) => { if (i) { close(); page++; } t = t.replace(/\s+/g, ' ').trim(); if (!t) return;
      if (heading) { if (section !== t && text.length && !paged) close(); section = t.slice(0, 80); } const line = no && !text.at(-1)?.startsWith(no + ' ') && t === bare.slice(0, t.length) ? `${no} ${t}` : t; text.push(line); size += line.length; });
  }
  close(); return { parts, title };
}
