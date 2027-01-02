// The Word files: the final report and the action plan. Without a case they come out as blank templates, with yellow fields and guidance.
import { aiNote } from '../ai/ask';
import { AlignmentType, Bookmark, BorderStyle, convertMillimetersToTwip as mm, Document, Footer, Header, HeadingLevel, ImageRun, InternalHyperlink, LevelFormat, LineRuleType, Packer, PageNumber, PageOrientation, Paragraph, ShadingType, Table, TableCell, TableLayoutType, TableRow, TabStopType, TextRun, VerticalAlign, WidthType, type ISectionOptions } from 'docx';
import JSZip from 'jszip';
import { analyse } from '../engine/analysis';
import { ABOUT, byDate, stateText } from '../engine/project';
import { coverage, coverageText, FRAMEWORKS } from '../engine/frameworks';
import { CONCLUSION_LABEL, contextResult, testText, weakParts } from '../engine/assess';
import { dacLine, dueOf, evaluate, followUpIntensity, outputs, spotSummary, today, VERDICT } from '../engine/decide';
import { ACTION_TYPES, CLOSED, engType } from '../engine/defaults';
import { CONTROL, DOMAIN } from '../engine/library';
import { forwardingTree } from '../engine/modules';
import { blankItem, gapOf, hasProblem, nameOf, problemText, questions, spotStats } from '../engine/spot';
import { focusText } from '../engine/focus';
import { SIGNS, SPOT, SPOT_AREAS } from '../engine/spotAreas';
import { ownQuestions, ownText, topicsOf } from '../engine/own';
import { newCase } from '../engine/newCase';
import { findingOf, partnerPlan, planOrder, planStats, PRIORITIES, priorityOf, reportDue, responseLabel, schedule } from '../engine/plan';
import type { Action, Case, Finding } from '../engine/types';
import type { Logo } from '../logo';
import { DOT, fileLook } from '../look';
import { BY, FIELDS, formRows, given as answered, HOW, ON, PROPOSAL, proposal, REC, REF, type Key } from '../respond/form';
import { CAP_ANSWERS, CAP_RESULT, CAPACITY, capacity, hasOrg, orgFacts, orgText, POSTS, practiceText } from '../engine/org';
import { ANSWER, ANSWERS, FACTS, fieldName, known, QUESTION, SELF_HEADS, SELF_HOW, SELF_INTRO, showAsk, SHOWS, WORKS, type Fact } from '../respond/self';
import { bytes, FONTS } from './brand';

// The same colours and typefaces as the page: Lod's own, or what the user has chosen under Appearance. Set anew for each file.
let INK = '', DEEP = '', LINK = '', SOFT = '', RULE = '', FONT = '', ownFonts = true;
const PORTRAIT = 9638, LANDSCAPE = 14570;
const SEVERITY = [['Critical', 'Fraud, illegality or loss is likely or has happened, or a control that must exist is missing. Needs a decision by management at once.'], ['High', 'A key control does not work. Money or people are exposed.'], ['Medium', 'A control works only in part. The exposure is limited.'], ['Low', 'An improvement that makes a working control better.']];
const n = (x: number | null | undefined) => x == null ? '' : Math.round(x).toLocaleString('en-GB');
const pct = (x: number | null | undefined) => x == null ? '' : `${Math.round(x * 100)}%`;
// Text read from scans can hold characters that Word refuses.
// eslint-disable-next-line no-control-regex
const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '');

type Bit = string | { t: string; bold?: boolean; soft?: boolean; ask?: boolean };
/** The value, or a yellow field that says what belongs there. */
const val = (v: string | null | undefined, ask: string): Bit => v?.trim() ? v : { t: `[${ask}]`, ask: true };
const b = (t: string): Bit => ({ t, bold: true });
const runs = (x: Bit | Bit[], size?: number, bold?: boolean, color?: string) => (Array.isArray(x) ? x : [x]).flatMap(y => { const o = typeof y === 'string' ? { t: y } : y; return clean(o.t).split(/\r?\n/).map((t, i) => new TextRun({ text: t, break: i ? 1 : undefined, bold: bold || o.bold, size, shading: o.ask ? { type: ShadingType.CLEAR, fill: 'FBEFA6', color: 'auto' } : undefined, color: color ?? (o.soft ? SOFT : undefined) })); });
const p = (x: Bit | Bit[], o: { after?: number; size?: number; keep?: boolean } = {}) => new Paragraph({ children: runs(x, o.size), spacing: { after: o.after ?? 120 }, keepNext: o.keep });
const li = (x: Bit | Bit[]) => new Paragraph({ children: runs(x), numbering: { reference: 'dots', level: 0 }, spacing: { after: 60 } });
const guide = (x: string) => new Paragraph({ children: [new TextRun({ text: x, italics: true, color: SOFT })], spacing: { after: 120 } });
const h2 = (t: string) => new Paragraph({ text: clean(t), heading: HeadingLevel.HEADING_2 });
type Cell = Bit | Bit[] | { x: Bit | Bit[]; fill?: string; /** The colour of a small dot before the text. */ dot?: string; span?: number; head?: boolean };
// Hairlines between the rows and nothing else: no filled heads, no boxes.
let line = { style: BorderStyle.SINGLE, size: 4, color: RULE };
const none = { style: BorderStyle.NONE, size: 0, color: 'auto' }, bare = { top: none, bottom: none, left: none, right: none };
function dress() {
  const f = fileLook(); [INK, DEEP, LINK, SOFT, RULE] = [f.ink, f.deep, f.link, f.soft, f.rule]; ownFonts = !f.font; FONT = f.font || 'Atkinson Hyperlegible Next';
  line = { style: BorderStyle.SINGLE, size: 4, color: RULE };
}
function table(widths: number[], head: string[] | null, rows: Cell[][], size = 19, together = false) {
  const total = widths.reduce((x, y) => x + y, 0);
  const row = (r: Cell[], isHead: boolean, last = false) => { let at = 0; return new TableRow({ tableHeader: isHead, cantSplit: true, children: r.map((c, i) => {
    const o = typeof c === 'object' && 'x' in c ? c : { x: c as Bit | Bit[] }, span = o.span ?? 1, w = widths.slice(at, at + span).reduce((x, y) => x + y, 0); at += span; const h = isHead || o.head, fill = o.fill;
    return new TableCell({ columnSpan: span, width: { size: w, type: WidthType.DXA }, borders: { top: none, bottom: isHead ? { ...line, size: 6, color: INK } : line, left: none, right: none }, verticalAlign: isHead ? VerticalAlign.BOTTOM : VerticalAlign.TOP, margins: { top: 50, bottom: 50, left: i && fill ? 90 : i ? 30 : 0, right: 130 }, shading: fill ? { type: ShadingType.CLEAR, fill, color: 'auto' } : undefined, children: [new Paragraph({ children: [...(o.dot ? [new TextRun({ text: '●\u00a0', font: 'Arial', size: size + 3, color: o.dot })] : []), ...runs(o.x, isHead ? size - 1 : size, false, h ? SOFT : undefined)], keepNext: isHead || together && !last })] });
  }) }); };
  return new Table({ width: { size: total, type: WidthType.DXA }, columnWidths: widths, layout: TableLayoutType.FIXED, borders: { ...bare, insideHorizontal: none, insideVertical: none }, rows: [...(head ? [row(head, true)] : []), ...rows.map((r, i) => row(r, false, i === rows.length - 1))] });
}
const gap = () => new Paragraph({ children: [], spacing: { after: 100 } });
const facts = (rows: [string, Bit | Bit[]][], width = PORTRAIT) => table([2700, width - 2700], null, rows.map(([k, v]) => [{ x: k, head: true }, v]), 20);

type Block = Paragraph | Table;
const page = (wide: boolean, cover: boolean) => ({ size: { width: mm(210), height: mm(297), orientation: wide ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT }, margin: { top: cover ? 560 : 1360, bottom: 1134, left: 1134, right: 1134, header: cover ? 0 : 480, footer: 567 } });
/** The logo, as large as fits in the box. Sizes are in points. */
function picture(l: Logo, w: number, h: number) { const k = Math.min(w / l.w, h / l.h) * 96 / 72; return new ImageRun({ type: 'png', data: bytes(l.src), transformation: { width: Math.max(1, l.w * k), height: Math.max(1, l.h * k) }, altText: { name: 'Logo', title: 'Logo', description: 'Logo' } }); }
/** Only the user's own logo. Lod does not put its name on their papers. */
const emblem = (l: Logo | null | undefined, w: number, h: number) => l ? [picture(l, w, h)] : [];
/** The top of the first page: the logo and the mark, then the title alone with space around it. */
function cover(title: string, lines: Bit[][], mark: string, wide: boolean, logo?: Logo | null, air = 700): Block[] {
  const inner = wide ? LANDSCAPE : PORTRAIT, left = Math.round(inner * 0.6), cell = { verticalAlign: VerticalAlign.CENTER, borders: bare };
  return [
    new Table({ width: { size: inner, type: WidthType.DXA }, columnWidths: [left, inner - left], layout: TableLayoutType.FIXED, borders: { ...bare, insideHorizontal: none, insideVertical: none }, rows: [new TableRow({ children: [
      new TableCell({ ...cell, width: { size: left, type: WidthType.DXA }, margins: { left: 0 }, children: [new Paragraph({ spacing: { line: 240, lineRule: LineRuleType.AUTO }, children: emblem(logo, 190, 54) })] }),
      new TableCell({ ...cell, width: { size: inner - left, type: WidthType.DXA }, margins: { right: 0 }, children: [new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: clean(mark), size: 16, color: SOFT })] })] })] })] }),
    new Paragraph({ heading: HeadingLevel.TITLE, spacing: { before: wide ? Math.min(air, 500) : air, after: 120 }, children: [new TextRun({ text: clean(title) })] }),
    ...lines.map((x, i) => new Paragraph({ children: runs(x, i ? 20 : 26, false, i && !x.some(y => typeof y === 'object' && y.ask) ? SOFT : undefined), spacing: { after: i === lines.length - 1 ? Math.round(air * 0.6) : 60 } })),
  ];
}
/** A field to fill in. The library cannot write Word's form fields, so a mark is put in the text and exchanged afterwards. */
interface Slot { tag: string; name: string; ask: string; value: string; kind: 'text' | 'long' | 'date' | 'choice'; /** For a choice. */ options?: string[] }
const xmlSafe = (s: string) => clean(s).replace(/[&<>"]/g, x => `&#${x.charCodeAt(0)};`);
function withSlots(xml: string, slots: Slot[]): string {
  return xml.replace(/<w:r>(?:<w:rPr>(?:(?!<\/w:rPr>).)*<\/w:rPr>)?<w:t[^>]*>⟦(\d+)⟧<\/w:t><\/w:r>/g, (_, i) => {
    const f = slots[Number(i)], day = /^\d{4}-\d\d-\d\d$/.test(f.value), text = f.value || f.ask;
    const kind = f.kind === 'choice' ? `<w:dropDownList>${(f.options ?? ['Agree', 'Agree in part', 'Disagree']).map(x => `<w:listItem w:displayText="${xmlSafe(x)}" w:value="${xmlSafe(x)}"/>`).join('')}</w:dropDownList>`
      : f.kind === 'date' ? `<w:date${day ? ` w:fullDate="${f.value}T00:00:00Z"` : ''}><w:dateFormat w:val="yyyy-MM-dd"/><w:lid w:val="en-GB"/><w:storeMappedDataAs w:val="dateTime"/><w:calendar w:val="gregorian"/></w:date>` : `<w:text${f.kind === 'long' ? ' w:multiLine="1"' : ''}/>`;
    const run = text.split(/\r?\n/).map((t, k) => `${k ? '<w:br/>' : ''}<w:t xml:space="preserve">${xmlSafe(t)}</w:t>`).join('');
    return `<w:sdt><w:sdtPr><w:alias w:val="${xmlSafe(f.name)}"/><w:tag w:val="${xmlSafe(f.tag)}"/><w:id w:val="${71000 + Number(i)}"/><w:lock w:val="sdtLocked"/>${f.value ? '' : '<w:showingPlcHdr/>'}${kind}</w:sdtPr><w:sdtContent><w:r><w:rPr>${f.value ? '' : `<w:color w:val="${SOFT}"/>`}<w:sz w:val="20"/></w:rPr>${run}</w:r></w:sdtContent></w:sdt>`; });
}
/** A watermark as Word itself makes it, so that Design > Watermark in Word can change or remove it. The library cannot write one, so it is added to each header afterwards. */
function withWater(xml: string, text: string, no: number): string {
  const long = text.length > 14, [w, h] = text.length < 8 ? [440, 176] : long ? [600, 62] : [540, 90];
  const shape = `<w:r><w:rPr><w:noProof/></w:rPr><w:pict><v:shapetype id="_x0000_t136" coordsize="21600,21600" o:spt="136" adj="10800" path="m@7,l@8,m@5,21600l@6,21600e"><v:formulas><v:f eqn="sum #0 0 10800"/><v:f eqn="prod #0 2 1"/><v:f eqn="sum 21600 0 @1"/><v:f eqn="sum 0 0 @2"/><v:f eqn="sum 21600 0 @3"/><v:f eqn="if @0 @3 0"/><v:f eqn="if @0 21600 @1"/><v:f eqn="if @0 0 @2"/><v:f eqn="if @0 @4 21600"/><v:f eqn="mid @5 @6"/><v:f eqn="mid @8 @5"/><v:f eqn="mid @7 @8"/><v:f eqn="mid @6 @7"/><v:f eqn="sum @6 0 @5"/></v:formulas><v:path textpathok="t" o:connecttype="custom" o:connectlocs="@9,0;@10,10800;@11,21600;@12,10800" o:connectangles="270,180,90,0"/><v:textpath on="t" fitshape="t"/><v:handles><v:h position="#0,bottomRight" xrange="6629,14971"/></v:handles><o:lock v:ext="edit" text="t" shapetype="t"/></v:shapetype><v:shape id="PowerPlusWaterMarkObject${no}" o:spid="_x0000_s${2048 + no}" type="#_x0000_t136" alt="Watermark: ${xmlSafe(text)}" style="position:absolute;margin-left:0;margin-top:0;width:${w}pt;height:${h}pt;rotation:315;z-index:-251658240;mso-position-horizontal:center;mso-position-horizontal-relative:margin;mso-position-vertical:center;mso-position-vertical-relative:margin" o:allowincell="f" fillcolor="silver" stroked="f"><v:fill opacity=".5"/><v:textpath style="font-family:&quot;Calibri&quot;;font-size:1pt" string="${xmlSafe(text)}"/><w10:wrap anchorx="margin" anchory="margin"/></v:shape></w:pict></w:r>`;
  const at = xml.indexOf('</w:p>'); return at < 0 ? xml : xml.slice(0, at) + shape + xml.slice(at);
}
async function pack(title: string, mark: string, logo: Logo | null | undefined, parts: { wide: boolean; cover?: boolean; children: Block[] }[], slots?: Slot[], water = ''): Promise<Uint8Array> {
  const head = (s: number, before: number, after: number, color = INK, bold = false) => ({ run: { font: FONT, size: s, bold, color }, paragraph: { spacing: { before, after, line: 240, lineRule: LineRuleType.AUTO }, keepNext: true } });
  const sections: ISectionOptions[] = parts.map(x => { const width = x.wide ? LANDSCAPE : PORTRAIT; return { properties: { page: page(x.wide, !!x.cover) }, children: x.children,
    headers: { default: new Header({ children: x.cover ? [new Paragraph({ children: [], spacing: { line: 20 } })] : [new Paragraph({ spacing: { line: 240, lineRule: LineRuleType.AUTO }, tabStops: [{ type: TabStopType.RIGHT, position: width }], children: [...emblem(logo, 110, 20), new TextRun({ text: `\t${clean(mark)}`, size: 16, color: SOFT })] })] }) },
    footers: { default: new Footer({ children: [new Paragraph({ tabStops: [{ type: TabStopType.RIGHT, position: width }], children: [new TextRun({ size: 16, color: SOFT, children: [clean(title), '\t', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES] })] })] }) } }; });
  const doc = new Document({ title: clean(title), creator: 'Lod', description: '', sections, ...(ownFonts && { fonts: FONTS() as never }),
    styles: { default: { document: { run: { font: FONT, size: 22, color: INK, language: { value: 'en-GB' } }, paragraph: { spacing: { line: 264, lineRule: LineRuleType.AUTO } } }, title: head(72, 0, 120, DEEP), heading1: head(36, 440, 150, DEEP), heading2: head(23, 240, 70, INK, true) } },
    numbering: { config: [{ reference: 'dots', levels: [{ level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 425, hanging: 283 } } } }] }] } });
  // Word has refused files with folder entries in the ZIP, so they are left out.
  const from = await JSZip.loadAsync(await Packer.toArrayBuffer(doc)), to = new JSZip();
  for (const [name, f] of Object.entries(from.files)) if (!f.dir) to.file(name, slots && name === 'word/document.xml' ? withSlots(await f.async('string'), slots) : water && /^word\/header\d+\.xml$/.test(name) ? withWater(await f.async('string'), water, Number(name.match(/\d+/)![0])) : await f.async('uint8array'), { createFolders: false });
  return to.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/** An empty case with one finding, so that the template shows every field once. */
function blank(): Case {
  const c = newCase(); c.engagement.date = ''; c.partner.country = ''; c.contribution.supportForm = ''; c.contribution.currency = '';
  c.findings = [{ id: 'F-01', controls: [], title: '', criteria: '', condition: '', cause: '', consequence: '', amount: null, severity: '', decision: { text: '', by: '', date: '' } }];
  c.actions = ['A-01', 'A-02'].map(id => ({ id, findingId: 'F-01', type: '', text: '', owner: '', donorOfficer: '', originalDue: '', revisedDue: '', extensionReason: '', status: 'Open', implementationEvidence: '', verificationProcedure: '', verifier: '', verificationDate: '', closureNote: '', residualExposure: '', acceptanceAuthority: '' }));
  return c;
}
const PRI = 'Urgent, High, Medium or Low', tone = (x: string, ask: string): Cell => ({ x: val(x, ask), dot: DOT[x] });

function matrix(c: Case): Block[] {
  const w = [700, 2650, 950, 1250, 2370, 1500, 1200, 1750, 1200, 1000];
  return [table(w, ['No.', 'Recommendation', 'Priority', 'Management response', 'Agreed action', 'Responsible function', 'Deadline', 'Proof that it is done', 'Report to the donor', 'Status'], planOrder(c).map((a): Cell[] => [
    [b(a.id), { t: `\n${a.findingId}`, soft: true }], val(a.text, 'What should be done'), tone(priorityOf(c, a), PRI), needsReply(c, a) ? val(responseLabel(a), 'Agree, agree in part or disagree') : { t: 'Donor’s own measure', soft: true }, needsReply(c, a) ? val(a.plan, 'Steps that can be checked') : { t: '–', soft: true },
    [val(a.owner, 'Function'), ...(a.person ? [`\n${a.person}`] : [])], [val(dueOf(a), 'Date'), ...(a.revisedDue && a.revisedDue !== a.originalDue && a.originalDue ? [{ t: `\nfirst set to ${a.originalDue}`, soft: true }] : [])], !a.proof && !needsReply(c, a) ? { t: '–', soft: true } : val(a.proof, 'Document or test'), CLOSED(a.status) ? { t: '–', soft: true } : val(reportDue(c, a), 'Date'), a.status || 'Open',
  ]), 17)];
}
/** The reasons as an outside reader needs them: no words that only Lod uses, and the names of the controls. */
const plain = (r: string) => r.replace(/floor or critical controls?/gi, m => m[0] === 'F' ? 'Key control' : 'key control').replace(/(\d+) (control|finding)\(s\)/g, (_, x, w) => `${x} ${w}${x === '1' ? '' : 's'}`).replace(/finding\(s\)/g, 'findings').replace(/ at (\d) or below/g, ' rated $1 or lower').replace(/ at (\d)(?=:)/g, ' rated $1').replace(/\b([A-Z]\.\d\d)\b/g, (m, id: string) => CONTROL[id] ? `${id} ${CONTROL[id].title.replace(/^[A-Z](?=[a-z])/, x => x.toLowerCase())}` : m);
const needsReply = (c: Case, a: Action) => !a.type || partnerPlan(c).rows.some(x => x.a.id === a.id);
const plural = (x: number, one: string) => `${x} ${one}${x === 1 ? '' : 's'}`;
function reporting(c: Case, width: number): Block[] {
  const r = c.reporting, s = schedule(c);
  return [facts([['How often', val(r?.frequency, 'Such as quarterly')], ['Reported to', val(r?.to, 'Name and function at the donor')], ['In what form', val(r?.how, 'Such as this plan, updated, with proof for each finished action')]], width), gap(),
    table([2700, width - 2700], ['Report due', 'What it must cover'], s.length ? s.map(d => [d.date, d.actions.length ? `Progress on all open recommendations. Proof for ${d.actions.map(a => a.id).join(', ')}.` : 'Progress on all open recommendations.']) : [[val('', 'Date'), val('', 'The recommendations with a deadline before this date')]], 20), gap(),
    p('Report at once, without waiting for the next date, if fraud, corruption or misuse of funds is suspected, or if a deadline marked Urgent will be missed.')];
}
const sign = (who: [string, string][], width: number) => table([3000, 3300, width - 8300, 2000], ['Function', 'Name', 'Signature', 'Date'], who.map(([f, name]) => [f, val(name, 'Name'), '\n', '']), 20);

// ── Final report ──────────────────────────────────────────────────────
export async function reportDocx(given?: Case, logo?: Logo | null, water = ''): Promise<Uint8Array> {
  dress();
  const c = given ?? blank(), t = !given, ev = evaluate(c), ctx = contextResult(c), o = outputs(c, ev), an = analyse(c, ev), fw = forwardingTree(c), st = planStats(c), ccy = c.contribution.currency, e = c.engagement, spot = e.type === 'spot', ss = spotStats(c);
  const name = c.partner.name, type = engType(e.type)?.label, final = c.status === 'final', kind = (a: Action) => ACTION_TYPES.find(x => x.id === a.type)?.label ?? '';
  const duties = !t && !!c.project?.duties.some(d => d.text.trim());
  const withOrg = !spot && (t || hasOrg(c)), names = ['Executive summary', 'Background and purpose', ...(withOrg ? ['The organisation and its capacity'] : []), 'Scope, method and limitations', spot ? 'What the spot check showed' : 'Conclusions by area', 'Findings and recommendations', 'Action plan', 'Reporting to the donor and follow-up', 'Risks', 'Annex A. Definitions', 'Annex B. Documents relied on', ...(t || spot ? [] : ['Annex C. Control ratings', 'Annex D. The ratings seen through the standards']), ...(duties ? [`Annex ${spot ? 'C' : 'E'}. What each side has promised`] : [])];
  const label = (i: number) => names[i].startsWith('Annex') ? names[i] : `${i + 1}. ${names[i]}`;
  /** By the number it has without the chapter on the organisation. */
  const h1 = (k: number, breakBefore = false) => heading(withOrg && k >= 2 ? k + 1 : k, breakBefore);
  const heading = (i: number, breakBefore = false) => new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: breakBefore, children: [new Bookmark({ id: `s${i}`, children: [new TextRun(label(i))] })] });
  const g = (x: string) => t ? [guide(x)] : [];
  const sev = (s: string) => c.findings.filter(f => f.severity === s).length, bySev = ['Critical', 'High', 'Medium', 'Low'].filter(s => sev(s)).map(s => `${sev(s)} ${s.toLowerCase()}`).join(', ');
  const order = [...c.findings].sort((x, y) => ['Critical', 'High', 'Medium', 'Low', ''].indexOf(x.severity) - ['Critical', 'High', 'Medium', 'Low', ''].indexOf(y.severity)), top = order.filter(f => f.severity === 'Critical' || f.severity === 'High');

  const mark = `INTERNAL${final || t ? '' : ' · DRAFT'}${c.demo ? ' · INVENTED DATA' : ''}`;
  const front: Block[] = [
    ...cover(t || final ? 'Final report' : 'Draft report', [[val(type, 'Type of review'), ': ', val(name, 'Name of the partner')], ...(c.demo ? [['Example with invented data.']] : [])], mark, false, logo),
    facts([['Project', [val(c.contribution.title, 'Title'), c.contribution.number ? ` (${c.contribution.number})` : '']], ['Amount', c.contribution.ceiling ? `${n(c.contribution.ceiling)} ${ccy}` : val('', 'Amount and currency')], ['Period reviewed', e.periodFrom || e.periodTo ? `${e.periodFrom || '–'} to ${e.periodTo || '–'}` : val('', 'From and to')], ['Date of the report', val(t ? '' : c.finalised?.date || today(), 'Date')], ['Prepared by', val(e.controller, 'Name and function')], ['Programme officer', val(e.programmeOfficer, 'Name')], ['Version', t ? val('', 'Draft for comments, or final') : final ? 'Final' : 'Draft'], ['Classification', 'Internal. Contains sensitive assessment information.']]), gap(),
    ...g('Fill in the yellow fields, and delete the notes in italics before you send the report. Send a draft to the partner for comments first, so that factual errors are corrected and management can respond. Leave out anything that could identify a whistleblower or a survivor, or warn someone under suspicion.'),
    h2('Contents'), ...names.map((_, i) => new Paragraph({ spacing: { after: 30 }, children: [new InternalHyperlink({ anchor: `s${i}`, children: [new TextRun({ text: label(i), color: LINK })] })] })),
  ];
  const first: Block[] = [
    h1(0), ...g('One page. A reader who stops here must know the conclusion, the reasons, the most serious findings and what happens next.'),
    p([b('Recommendation: '), t ? val('', 'Your recommendation in one sentence') : `${VERDICT[ev.verdict].text.replace(/^Recommend /, '').replace(/^./, x => x.toUpperCase()).replace(' — ', ': ')}.`]),
    ...(spot ? [p([b('What was checked: '), spotSummary(c)])] : [p([b('Internal control: '), t ? val('', 'Adequate, adequate subject to conditions, or inadequate') : `${CONCLUSION_LABEL[ev.overall]}.`, ...(t || !ctx.level ? [] : [' ', b('Context risk: '), `${ctx.level}.`])])]),
    ...(ev.reasons.length && !t ? [p('Main reasons:', { after: 60, keep: true }), ...ev.reasons.map(r => li(plain(r)))] : t ? [p('Main reasons:', { after: 60, keep: true }), li(val('', 'Reason, with a reference to the finding'))] : []),
    ...(t ? [] : [p([b('Findings: '), c.findings.length ? `${plural(c.findings.length, 'finding')} (${bySev || 'not yet rated'}), with ${plural(st.all, 'recommendation')}. ${st.open} of them ${st.open === 1 ? 'is' : 'are'} still open${st.late ? `, and ${st.late} ${st.late === 1 ? 'is' : 'are'} late` : ''}.` : 'none.'])]),
    ...(st.asked && !t ? [p([b('Management response: '), `${st.answered} of ${st.asked} recommendations to the partner have been answered${st.disagreed ? `, and ${st.disagreed} ${st.disagreed === 1 ? 'was' : 'were'} not agreed` : ''}.`])] : []),
    ...(t || top.length ? [h2('Most serious findings'), table([800, 4738, 1200, 2900], ['No.', 'Finding', 'Severity', 'Deadlines'], (t ? c.findings : top).map(f => { const own = c.actions.filter(a => a.findingId === f.id && !CLOSED(a.status)); return [f.id, val(f.title, 'What is wrong, in one line'), tone(f.severity, 'Severity'), t ? val('', 'Date') : own.map(a => `${a.id}: ${dueOf(a) || 'not set'}`).join('\n') || 'All closed']; }), 20)] : []),

    h1(1), ...g('Say who the partner is, what the money is for and why the review was made. Keep to what the reader needs for the conclusions.'),
    p([val(name, 'Name of the partner'), ' (', val(c.partner.legalForm, 'legal form'), ') is registered in ', val(c.partner.country, 'country'), '. Ownership and control: ', val(c.partner.ownership.replace(/\.$/, ''), 'who owns and controls it'), '.']),
    ...(t ? [p([b('Type of organisation (OECD DAC): '), val('', 'Name and code'), '. ', b('Type of support (OECD DAC): '), val('', 'Name and code'), '.'])] : dacLine(c) ? [p(dacLine(c).trim())] : []),
    ...(c.partner.history.trim() ? [p(c.partner.history)] : []),
    ...(c.project ? ABOUT.filter(a => c.project![a.id].trim()).map(a => p([b(`${a.label}. `), c.project![a.id]])) : []),
    ...(duties ? [p(`What the donor and the partner have promised each other is set out in Annex ${spot ? 'C' : 'E'}.`)] : []),
    p(spot ? 'The purpose of the spot check is to see whether the money was used as agreed and reported. It follows payments to the invoices, goods, people and activities behind them.' : 'The purpose of the review is to assess whether the partner can manage the funds as agreed: that its internal control is suitable, works in practice and gives reliable reports.'),
    ...(fw.count ? [p(`The partner forwards funds to ${plural(fw.count, 'recipient')} in up to ${plural(fw.maxStep, 'step')}: ${n(fw.firstPlanned)} ${ccy}${fw.firstShare !== null ? `, or ${pct(fw.firstShare)} of the amount` : ''}.`)] : []),

    ...(withOrg ? [heading(2), ...g('Who works there, which posts are vacant, and whether the partner can manage this grant. Say which level of practice you measured it against, and why that is fair.'), ...orgBlocks(c, t)] : []),

    h1(2), ...g('Say what was covered, how, and above all what was not. A limitation that is left out makes the conclusion look safer than it is.'),
    ...(spot ? sampling(c) : [p([t ? val('', 'Number of controls or areas covered, and how they were chosen') : `The review covered ${an.controlsDone} of ${an.controls} applicable controls in ${ev.domains.filter(d => d.inScope).length} areas.${an.controlsDone ? ` ${pct((an.proof.verified) / an.controlsDone)} of the answers rest on documents that were read and tested.` : ''}`]),
    p('Each control was judged twice: whether the rule is suitable, and whether it is followed. The lower of the two counts, and weak evidence lowers the rating. A failed key control is not made up for by good results elsewhere.'),
    ...(ss.entered ? sampling(c) : [])]),
    p('The work was done as a review and not as an audit. It does not give the assurance of an audit opinion.'),
    ...(!t && ownText(c, ev) ? [p(ownText(c, ev))] : []),
    ...(!t && aiNote(c) ? [p(aiNote(c))] : []),
    p([b('Limitations')], { after: 60, keep: true }),
    ...(t ? [li(val('', 'What could not be tested, why, and what it means for the conclusion'))] : (() => { const l = ev.states.filter(s => s.status === 'scope' || s.status === 'notprovided'), left = an.controls - an.controlsDone; const out = [...l.map(s => li(`${s.ctrl.id} ${s.ctrl.title}: ${s.status === 'scope' ? `could not be tested. ${c.ratings[s.ctrl.id].scopeReason}` : 'the partner was asked but did not provide evidence.'}`)), ...(left ? [li(`${plural(left, 'control')} not yet reviewed.`)] : [])]; const miss = spot || ss.entered ? ss.areas.filter(a => !a.picked).map(a => a.area.title.toLowerCase()) : []; if (miss.length) out.push(li(`The spot check did not look at: ${miss.join('; ')}.`)); return out.length ? out : [p('None that affect the conclusions.')]; })()),

    h1(3), ...g('One line for each area. Explain every conclusion that is not “Adequate”.'),
    ...(spot ? spotResults(c) : [t ? table([3300, 2000, 4338], ['Area', 'Conclusion', 'Main reasons'], ['Governance', 'Financial management', 'Procurement', 'Human resources and payroll', 'Anti-corruption', 'Safeguarding'].map(x => [x, val('', 'Conclusion'), val('', 'Reasons')]), 20)
      : table([2650, 1220, 1120, 1850, 2798], ['Area', 'Reviewed', 'Average', 'Conclusion', 'Main reasons'], ev.domains.filter(d => d.inScope).map(d => [DOMAIN[d.code].name, `${d.addressed} of ${d.inScope}`, d.average?.toFixed(1) ?? '–', `${CONCLUSION_LABEL[d.conclusion]}${d.overridden ? ` (changed from “${CONCLUSION_LABEL[d.computed]}”, approved by ${c.overrides[d.code].approver}: ${c.overrides[d.code].reason})` : ''}`, d.reasons.map(plain).join('; ') || '–'])),
    gap(), ...(t ? [] : [p('Ratings run from 1 (missing) to 5 (leading). The average is for information and does not decide the conclusion.')]), ...(ss.entered ? [h2('What the spot check showed'), p(spotSummary(c)), ...spotResults(c)] : [])]),

    h1(4, true), ...g('One table for each finding. Build it in five parts: what you found, what it should have been, why it happened, what it leads to, and what you recommend. Recommend something that removes the cause, that one function can do, and that can be checked afterwards.'),
    ...(order.length ? order.flatMap(f => findingBlock(c, f, kind, ccy)) : [p('No findings.')]),
    ...(o.irl.length ? [h2('Documents still to be provided'), ...o.irl.map(r => li(`${r.id} ${r.title}: ${r.request}`))] : []),
  ];
  const plan: Block[] = [h1(5), ...g('One line for each recommendation. Give it to one function, not to a person or a department, and agree now on what will prove that it is done. Agree on the plan with the partner before the report is final.'), ...(c.actions.length ? matrix(c) : [p('No recommendations.')])];
  const last: Block[] = [
    h1(6), ...reporting(c, PORTRAIT), p('A recommendation is closed only when the reviewer has checked the proof, or when an authorised person has accepted the remaining risk in writing. A new deadline needs a reason.'),
    ...(!t && followUpIntensity(c, ev.overall) ? [p([b('Level of follow-up: '), followUpIntensity(c, ev.overall)])] : []),
    ...(c.followUp.length || t ? [h2('Follow-up by the donor'), table([3500, 2738, 1900, 1500], ['What', 'How', 'Who', 'When'], (c.followUp.length ? c.followUp : [{ what: '', how: '', who: '', when: '' }]).map(f => [val(f.what, 'What is followed up'), val(f.how, 'Visit, spot check or report'), val(f.who, 'Function'), val(f.when, 'Date')]), 20)] : []),
    h1(7), ...g('The risks that remain for the donor after the recommendations, and what the donor does about them.'),
    c.risks.length || t ? table([700, 3538, 1200, 2700, 1500], ['No.', 'Risk', 'Level', 'Response', 'Responsible, when'], c.risks.length ? c.risks.map(r => { const l = r.likelihood && r.consequence ? c.method.riskMatrix[r.likelihood - 1][r.consequence - 1] : ''; return [r.id, [b(r.name), `\n${r.description}`], { x: l || '–', dot: DOT[l === 'Very high' ? 'Critical' : l] }, `${r.response}: ${r.measure}`, `${r.owner}, ${r.when}`]; }) : [['R-01', val('', 'What may happen, and why'), val('', 'Level'), val('', 'What the donor does'), val('', 'Who and when')]]) : p(c.noDonorRisks.confirmed ? `No measures are needed from the donor. ${c.noDonorRisks.reason}` : 'No risks have been registered.'),
    h2('Sign-off'), sign([['Prepared by', e.controller], ['Quality review', c.qa.reviewer || e.reviewer], ['Approved by', '']], PORTRAIT),
    h1(8, true), h2('Severity of a finding'), table([1500, 8138], null, SEVERITY.map(([x, y]) => [{ x: b(x), dot: DOT[x] }, y]), 20), h2('Priority of a recommendation'), table([1500, 8138], null, PRIORITIES.map(x => [{ x: b(x.id), dot: DOT[x.id] }, x.text]), 20),
    h1(9), ...(c.evidence.length || t ? [table([900, 4838, 1400, 2500], ['No.', 'Document', 'Date', 'Source'], c.evidence.length ? c.evidence.map(d => [d.id, d.title, d.date, d.source]) : [['D01', val('', 'Title'), val('', 'Date'), val('', 'Who provided it')]])] : [p('None registered.')]),
    ...(t || spot ? [] : [h1(10), table(c.org?.practice ? [800, 3988, 900, 1000, 1050, 900, 1000] : [900, 4738, 1000, 1000, 1000, 1000], ['No.', 'Control', 'Design', 'Practice', 'Evidence', 'Rating', ...(c.org?.practice ? ['Needed'] : [])], ev.states.filter(s => s.inScope).map(s => { const r = c.ratings[s.ctrl.id]; const more = r && (s.status === 'rated' || s.status === 'unaddressed') ? [testText(r, s.ctrl), ...weakParts(r, s.ctrl), s.status === 'rated' && r.alt?.ok && r.alt.text.trim() ? `Solved in another way: ${r.alt.text.trim()}` : '', s.against?.length && r.why?.trim() ? `Why the rating stands: ${r.why.trim()}` : ''].filter(Boolean) : []; return [s.ctrl.id, more.length ? [`${s.ctrl.title}\n`, { t: more.join('\n'), soft: true }] : s.ctrl.title, r?.design?.toString() ?? '–', r?.oe === 'nt' ? 'not tested' : r?.oe?.toString() ?? '–', s.evidenceUsed === 'notprovided' ? 'none' : s.evidenceUsed || '–', s.effective?.toString() ?? { unaddressed: 'open', notprovided: 'not provided', scope: 'not tested' }[s.status as string] ?? '–', ...(c.org?.practice ? [String(s.need)] : [])]; }), 17)]),
    ...(t || spot ? [] : [h1(11), p('The same ratings, sorted by the parts of recognised frameworks. A weak control is rated 1 or 2, or below the level needed here. The links between controls and frameworks are a judgement made for this review. This is not a statement that the organisation meets a standard.'),
      table([2300, 2700, 1000, 900, 2738], ['Framework', 'Part', 'Rated', 'Lowest', 'Result'], FRAMEWORKS.flatMap(f => coverage(f, ev, true).map((r, i) => [i ? '\u00a0' : b(f.short), r.group, `${r.rated} of ${r.total}`, r.lowest?.toString() ?? '–', coverageText(r)])), 17), gap(), ...FRAMEWORKS.map(f => li([b(f.short), `: ${f.name}. ${f.about}`]))]),
    ...(duties ? [h1(spot ? 10 : 12), p('Short versions of the commitments in the agreement and its documents. The agreement itself applies.'), ...(['us', 'them'] as const).flatMap(x => { const l = byDate(c.project!.duties.filter(d => d.side === x && d.text.trim())); return l.length ? [h2(x === 'us' ? 'What the donor has promised the partner' : 'What the partner has promised the donor'),
      table([3700, 2000, 2338, 1600], ['Commitment', 'When', 'Source', 'State'], l.map(d => [d.text, [d.when, d.date, d.amount !== null ? n(d.amount) : ''].filter(Boolean).join(', ') || '–', d.place || '–', [stateText(d), d.note.trim()].filter(Boolean).join('. ')]), 17), gap()] : []; })] : []),
  ];
  return pack(t ? 'Final report' : `${final ? 'Final' : 'Draft'} report: ${name || 'partner'}`, mark, logo, [{ wide: false, cover: true, children: front }, { wide: false, children: first }, { wide: true, children: plan }, { wide: false, children: last }], undefined, water);
}

/** Posts and vacancies, the capacity, and the level of practice. */
function orgBlocks(c: Case, t: boolean): Block[] {
  const f = orgFacts(c), k = capacity(c), o = c.org, tones = { yes: DOT.Low, part: DOT.Medium, no: DOT.Critical }, w = [4438, 1700, 1700, 1800];
  const cap = CAPACITY.filter(q => t || o?.cap[q.id]?.v);
  return [
    ...(t ? [table(w, ['Function', 'Posts', 'In post', 'Vacant'], POSTS.map(x => [x.name, val('', 'No.'), val('', 'No.'), val('', 'No.')]), 20), gap(), p([b('Vacant posts: '), val('', 'Which ones, since when, and who does the work now')])]
      : f.rows.length ? [p(orgText(c), { keep: true }), table(w, ['Function', 'Posts', 'In post', 'Vacant'], [...f.rows.map(x => [x.name, `${x.posts}`, x.filled === null ? '–' : `${x.filled}`, x.vacant ? { x: b(`${x.vacant}`), dot: DOT.Medium } : x.vacant === 0 ? '0' : '–']), [b('All'), b(`${f.posts}`), b(`${f.filled}`), b(`${f.vacant}`)]], 20), gap()] : []),
    ...(!t && o?.vacant.trim() ? [p([b('Vacant posts: '), o.vacant])] : []),
    ...(cap.length ? [h2('Administrative capacity'), ...(t ? [p([b('Result: '), val('', 'Enough for this grant, enough with support, or not enough yet')])] : k.result ? [p([b(`${CAP_RESULT[k.result].label}. `), CAP_RESULT[k.result].text], { keep: true })] : []),
      table([2100, 1500, 2900, 3138], ['Area', 'Assessment', 'Basis', 'What can help'], cap.map(q => { const a = o?.cap[q.id]; return t || !a?.v ? [q.label, val('', 'Assessment'), val('', 'Basis'), val('', 'Support')] : [q.label, { x: CAP_ANSWERS[a.v], dot: tones[a.v] }, a.note || '–', a.v === 'yes' ? '–' : q.help]; }), 19), gap()] : []),
    ...(t || o?.practice ? [h2('Level of practice that fits'), ...(t ? [p([val('', 'Essential, standard or advanced'), '. ', val('', 'Why it fits the size of the partner, the grant and the risk')])] : [p(practiceText(c)), ...(o!.why.trim() ? [p([b('Why this level: '), o!.why])] : [])])] : []),
  ];
}

function findingBlock(c: Case, f: Finding, kind: (a: Action) => string, ccy: string): Block[] {
  const w = [2560, PORTRAIT - 2560], row = (k: string, v: Bit | Bit[]): Cell[] => [{ x: k, head: true }, v];
  return [h2(`${f.id}${f.title ? ` ${f.title}` : ' [Title: what is wrong, in one line]'}`),
    table(w, null, [[{ x: 'Severity', head: true }, tone(f.severity, 'Critical, High, Medium or Low')], row('What we found', val(f.condition, 'The facts, with document and page')), row('What it should be', val(f.criteria, 'The rule, policy or clause')), row('Cause', val(f.cause.replace(/^[—–-]$/, ''), 'Why it happened')), row('Consequence', val(f.consequence, 'What it leads to, in money if possible')), ...(f.amount ? [row('Amount', `${n(f.amount)} ${ccy}`)] : []), ...(f.decision.text ? [row('Decision by management', `${f.decision.text} (${f.decision.by}, ${f.decision.date})`)] : [])], 20, true), gap(),
    ...c.actions.filter(a => a.findingId === f.id).flatMap(a => [table(w, null, [
      row(`Recommendation ${a.id}`, [val(a.text, 'What should be done, by one function'), ...(kind(a) ? [{ t: ` (${kind(a).toLowerCase()})`, soft: true }] : [])]),
      [{ x: 'Priority', head: true }, tone(priorityOf(c, a), PRI)],
      ...(needsReply(c, a) ? [row('Management response', [val(responseLabel(a), 'Agree, agree in part or disagree'), ...(a.response?.text ? [`. ${a.response.text}`] : []), ...(a.response?.by ? [{ t: ` (${[a.response.by, a.response.date].filter(Boolean).join(', ')})`, soft: true }] : [])]), row('Agreed action', val(a.plan, 'What the partner will do, in steps that can be checked'))] : []),
      row('Responsible, deadline', [val(a.owner, 'Function'), ', ', val(dueOf(a), 'date')]), ...(a.response?.reply ? [row('Our comment', a.response.reply)] : []),
    ], 20, true), gap()])];
}

function sampling(c: Case): Block[] {
  const q = c.testing.population, s = spotStats(c), ccy = c.contribution.currency;
  return [p([b('Spot check. '), focusText(c) ? `${focusText(c)} ` : '', q.count ? `The items were picked from ${n(q.count)} payments${q.value ? ` with a total of ${n(q.value)} ${ccy}` : ''} (${q.source || 'source not recorded'}). ` : `${plural(s.entered, 'item')} were picked. `, q.complete === 'yes' ? 'The total matched the financial report. ' : q.complete === 'no' ? 'The total did not match the financial report. ' : '', q.method, ' Each item was followed to the real thing where that was possible.'])];
}
function spotResults(c: Case): Block[] {
  const s = spotStats(c), bad = s.items.filter(hasProblem);
  return [table([3638, 1400, 1500, 1600, 1500], ['Area', 'Checked', 'With problems', 'Amount checked', 'Questioned'], s.areas.filter(a => a.picked).map(a => [a.area.title, `${a.done} of ${a.picked}`, `${a.problems}`, a.area.money ? n(a.value) : '–', n(a.questioned)]), 20), gap(),
    ...(bad.length ? [h2('Items with problems'), table([2900, 5238, 1500], ['Item', 'What was seen', 'Questioned'], bad.map(x => [[b(nameOf(x)), { t: `\n${SPOT[x.area].title}${x.place ? `. ${x.place}` : ''}`, soft: true }], problemText(x), x.questioned ? n(x.questioned) : '–']), 19), gap()] : [p('No problems were found in the items.')])];
}

// ── Working papers for the spot check ─────────────────────────────────
/** One page for each item, to take along and tick by hand. With a case, what is already known and answered is filled in. */
export async function spotDocx(given?: Case, logo?: Logo | null, water = ''): Promise<Uint8Array> {
  dress();
  const t = !given, c = given ?? blank(), s = spotStats(c), items = t ? SPOT_AREAS.map(a => blankItem('', a.id)) : s.items, ccy = c.contribution.currency, mark = `INTERNAL${c.demo ? ' · INVENTED DATA' : ''}`, e = c.engagement, q = c.testing.population;
  const front: Block[] = [
    ...cover('Spot check', [[val(c.partner.name, 'Name of the partner'), ...(c.contribution.title || t ? [': ', val(c.contribution.title, 'Project')] : [])], ...(c.demo ? [['Example with invented data.']] : [])], mark, false, logo),
    facts([['Period', e.periodFrom || e.periodTo ? `${e.periodFrom || '–'} to ${e.periodTo || '–'}` : val('', 'From and to')], ['Checked by', val(e.controller, 'Name')], ['Picked from', q.source ? `${q.source}${q.count ? `, ${n(q.count)} payments` : ''}${q.value ? `, ${n(q.value)} ${ccy}` : ''}` : val('', 'Ledger, with number of payments and total')], ['How they were picked', val(q.method, 'Large, risky and random')], ...(focusText(c) ? [['Focus', focusText(c)]] as [string, string][] : [])]), gap(),
    ...['Ask for original papers, and go and look at the real thing. Do not say in advance what you will look at.', 'Mark each check: yes, no, not shown (the partner could not show it) or not relevant.', 'Write facts: what you looked at, where, and what you saw. Do not write down who told you something in confidence.', 'If you suspect corruption, do not confront anyone. Report it to the donor’s investigation function first.'].map(x => li(x)), gap(),
    ...(t ? [h2('Contents'), ...SPOT_AREAS.map(a => li(a.title))] : [table([700, 4738, 2700, 1500], ['No.', 'Item', 'Kind', `Amount${ccy ? ` ${ccy}` : ''}`], items.map((x, i) => [`${i + 1}`, nameOf(x), SPOT[x.area].title, x.amount === null ? '–' : n(x.amount)]), 19)]),
  ];
  const w = [5038, 1150, 1150, 1150, 1150], tick = (on: boolean) => on ? '☒' : '☐';
  const body = items.flatMap((x, i): Block[] => { const a = SPOT[x.area], g = gapOf(x), blankLine = '\n';
    return [new Paragraph({ heading: HeadingLevel.HEADING_1, pageBreakBefore: i > 0, children: [new TextRun(clean(t ? a.title : `${i + 1}. ${nameOf(x)}`))] }), ...(t ? [guide(a.pick)] : [p([{ t: `${a.title}${x.basis ? `. Picked because: ${x.basis.replace(/^[A-Z](?=[a-z])/, y => y.toLowerCase())}` : ''}`, soft: true }])]),
      ...(x.hint ? [p([b('What to look at here: '), x.hint.replace(/\n+/g, ' ')])] : []),
      table([1500, 3319, 1500, 3319], null, [[{ x: 'Voucher', head: true }, x.ref || blankLine, { x: 'Date', head: true }, x.date], [{ x: a.who, head: true }, x.who || blankLine, { x: 'Amount', head: true }, x.amount === null ? '' : `${n(x.amount)} ${ccy}`], [{ x: a.what, head: true }, x.what || blankLine, { x: 'Budget line', head: true }, x.line], ...(a.count ? [[{ x: a.count.a, head: true }, x.a === null ? '' : x.a.toLocaleString('en-GB'), { x: a.count.b, head: true }, x.b === null ? '' : `${x.b.toLocaleString('en-GB')}${g ? ` (difference ${g.toLocaleString('en-GB')})` : ''}`] as Cell[]] : [])], 18), gap(),
      table(w, ['Check', 'Yes', 'No', 'Not shown', 'Not relevant'], questions(x).map(y => [[b(y.q), { t: `\n${y.look}`, soft: true }], ...(['ok', 'bad', 'none', 'na'] as const).map(v => tick(x.checks[y.key] === v))]), 17), gap(),
      table([2700, PORTRAIT - 2700], null, [[{ x: 'What you saw', head: true }, x.note || '\n\n\n'], [{ x: 'Where the proof is', head: true }, x.place || blankLine], [{ x: 'Amount questioned', head: true }, x.questioned === null ? blankLine : `${n(x.questioned)} ${ccy}`], [{ x: 'Warning signs', head: true }, t || !x.signs.length ? (a.signs ?? SIGNS).map(y => `☐ ${y.replace(/ /g, '\u00a0')}`).join('   ') : x.signs.map(y => `☒ ${y}`).join('\n')]], 17)]; });
  return pack(`Spot check${c.partner.name ? `: ${c.partner.name}` : ''}`, mark, logo, [{ wide: false, cover: true, children: front }, ...(items.length ? [{ wide: false, children: body }] : [])], undefined, water);
}

// ── Management response form ──────────────────────────────────────────
/** The partner's part of the action plan, to fill in and send back. Lod reads the answers from the fields: see respond/read.ts. */
export async function responseDocx(given?: Case, logo?: Logo | null, o: { until?: string; unanswered?: boolean } = {}): Promise<Uint8Array> {
  dress();
  const t = !given, c = given ?? blank(), rows = t ? c.actions.map(a => ({ a, f: findingOf(c, a)! })) : formRows(c, o.unanswered), slots: Slot[] = [], w = [2700, PORTRAIT - 2700];
  const slot = (s: Slot): Cell => ({ x: `⟦${slots.push(s) - 1}⟧`, fill: 'F4F5F5' }), row = (k: string, v: Cell): Cell[] => [{ x: k, head: true }, v], kind = (k: Key) => k === 'view' ? 'choice' as const : k === 'due' ? 'date' as const : k === 'text' || k === 'plan' ? 'long' as const : 'text' as const;
  const findings = [...new Set(rows.map(x => x.f))], mark = `CONFIDENTIAL${c.demo ? ' · INVENTED DATA' : ''}`, who = c.partner.name;
  const front: Block[] = [
    ...cover('Management response', [[val(who, 'Name of the partner'), ...(c.contribution.title || t ? [': ', val(c.contribution.title, 'Project')] : [])], ...(c.demo ? [['Example with invented data.']] : [])], mark, false, logo),
    p(`The review led to ${t ? 'the recommendations below' : plural(rows.length, 'recommendation')}. Please say what you will do about ${rows.length === 1 && !t ? 'it' : 'each one'}, who is responsible and by when. Your answers become part of the action plan.`), ...HOW.map(x => li(x)), gap(),
    table(w, null, [...(o.until || t ? [row('Please answer by', val(o.until, 'Date'))] : []), row(BY.label, slot({ tag: 'by', name: BY.label, ask: BY.ask, value: '', kind: 'text' })), row(ON.label, slot({ tag: 'on', name: ON.label, ask: ON.ask, value: '', kind: 'date' })), ...(t ? [] : [row(REF, { t: c.id, soft: true })])], 20),
  ], body: Block[] = [
    ...findings.flatMap(f => [new Paragraph({ text: clean(`${f.id}${f.title ? ` ${f.title}` : ' [Finding]'}`), heading: HeadingLevel.HEADING_1 }), p([val(f.condition, 'What was found'), ...(f.criteria ? [`\n`, b('What it should be: '), f.criteria] : []), ...(f.consequence ? [`\n`, b('Consequence: '), f.consequence] : [])], { keep: true }),
      ...rows.filter(x => x.f === f).flatMap(({ a }) => { const now = answered(a), prop = proposal(a); return [table(w, null, [
        row(`${REC} ${a.id}`, [{ t: a.text || '[What should be done]', bold: true, ask: !a.text }]), [{ x: 'Priority', head: true }, priorityOf(c, a) ? { x: `${priorityOf(c, a)}. ${PRIORITIES.find(x => x.id === priorityOf(c, a))!.text}`, dot: DOT[priorityOf(c, a)] } : val('', PRI)], ...(prop ? [row(PROPOSAL, prop)] : []),
        ...FIELDS.map(x => row(x.label, slot({ tag: `${a.id}/${x.key}`, name: `${a.id} ${x.label}`, ask: x.ask, value: now[x.key], kind: kind(x.key) }))),
      ], 20, true), gap()]; })]),
  ];
  return pack(`Management response${who ? `: ${who}` : ''}`, mark, logo, [{ wide: false, cover: true, children: front }, { wide: false, children: body }], slots);
}

// ── Self-assessment form ──────────────────────────────────────────────
/** What the partner says about itself, before the review. Without a case it is a blank form with every question. See respond/self.ts. */
export async function selfDocx(c?: Case, logo?: Logo | null, o: { until?: string } = {}): Promise<Uint8Array> {
  dress();
  const slots: Slot[] = [], w = [2700, PORTRAIT - 2700], now = c ? known(c) : {}, who = c?.partner.name ?? '', mark = `CONFIDENTIAL${c?.demo ? ' · INVENTED DATA' : ''}`;
  const slot = (tag: string, name: string, ask: string, kind: Slot['kind'], value = '', options?: string[]): Cell => ({ x: `⟦${slots.push({ tag, name, ask, value, kind, options }) - 1}⟧`, fill: 'F4F5F5' }), row = (k: string, v: Cell): Cell[] => [{ x: k, head: true }, v];
  const about = (f: Fact): Cell[] => row(f.label, slot(`f/${f.key}`, f.label, f.ask, f.options ? 'choice' : f.lines > 1 ? 'long' : 'text', now[f.key], f.options));
  const front: Block[] = [
    ...cover('Self-assessment', [[who || 'For partner organisations', ...(c?.contribution.title ? [`: ${c.contribution.title}`] : [])], ...(c?.demo ? [['Example with invented data.']] : [])], mark, false, logo),
    p(SELF_INTRO), ...SELF_HOW.map(x => li(x)), gap(),
    table(w, null, [...(o.until ? [row('Please answer by', o.until)] : []), row(BY.label, slot('by', BY.label, BY.ask, 'text')), row(ON.label, slot('on', ON.label, ON.ask, 'date')), ...(c ? [row(REF, { t: c.id, soft: true })] : [])], 20),
  ], h1 = (t: string) => new Paragraph({ text: t, heading: HeadingLevel.HEADING_1 });
  const body: Block[] = [
    h1(SELF_HEADS.about), table(w, null, FACTS.filter(f => !f.end && !f.people).map(about), 20),
    h1(SELF_HEADS.people), table(w, null, FACTS.filter(f => f.people).map(about), 20),
    ...topicsOf(ownQuestions(c)).flatMap(t => [h1(t.name), ...t.list.flatMap(q => [table(w, null, [
      row(`${QUESTION} ${q.id}`, b(q.q)), row(ANSWER.label, slot(fieldName(q.id, 'v'), `${q.id} ${ANSWER.label}`, ANSWER.ask, 'choice', '', ANSWERS)), row(WORKS.label, slot(fieldName(q.id, 'text'), `${q.id} ${WORKS.label}`, WORKS.ask, 'long')), row(SHOWS.label, slot(fieldName(q.id, 'doc'), `${q.id} ${SHOWS.label}`, showAsk(q), 'text')),
    ], 20, true), gap()])]),
    h1(SELF_HEADS.end), table(w, null, FACTS.filter(f => f.end).map(about), 20),
  ];
  return pack(`Self-assessment${who ? `: ${who}` : ''}`, mark, logo, [{ wide: false, cover: true, children: front }, { wide: false, children: body }], slots);
}

// ── Action plan for the partner ───────────────────────────────────────
export async function planDocx(given?: Case, logo?: Logo | null, water = ''): Promise<Uint8Array> {
  dress();
  const t = !given, all = given ?? blank(), rows = t ? all.actions.map(a => ({ a, f: findingOf(all, a)! })) : partnerPlan(all).rows;
  // Everything below sees only what the partner may see. What was left out is not mentioned either.
  const c: Case = { ...all, findings: all.findings.filter(f => rows.some(x => x.f === f)), actions: rows.map(x => x.a) };
  const w = [2700, LANDSCAPE - 2700], row = (k: string, v: Bit | Bit[]): Cell[] => [{ x: k, head: true }, v], write = (v: string | undefined, ask: string) => val(v, ask);
  const mark = `CONFIDENTIAL${c.demo ? ' · INVENTED DATA' : ''}`;
  const front: Block[] = [
    ...cover('Action plan', [[val(c.partner.name, 'Name of the partner'), ...(c.contribution.title || t ? [': ', val(c.contribution.title, 'Project')] : [])], ...(c.demo ? [['Example with invented data.']] : [])], mark, true, logo),
    p('The review led to the recommendations below. For each one, please fill in the yellow fields:', { after: 60, keep: true }),
    li([b('Response. '), 'Agree, agree in part or disagree. If you do not agree fully, say why.']), li([b('Agreed action. '), 'What you will do, in steps that can be checked.']), li([b('Responsible function. '), 'One function that answers for it, such as the finance manager.']), li([b('Deadline. '), 'A date that you can keep. The priority shows how long it may take.']), li([b('Proof. '), 'The document or test that will show that it is done.']), gap(),
    table([1500, LANDSCAPE - 1500], ['Priority', 'Meaning'], PRIORITIES.map(x => [{ x: b(x.id), dot: DOT[x.id] }, x.text]), 20),
  ];
  const body: Block[] = [
    new Paragraph({ text: '1. Your response to each recommendation', heading: HeadingLevel.HEADING_1 }),
    ...(rows.length ? c.findings.flatMap(f => [h2(`${f.id}${f.title ? ` ${f.title}` : ' [Finding]'}`), p([val(f.condition, 'What was found'), ...(f.consequence ? [` ${f.consequence}`] : [])], { keep: true }),
      ...c.actions.filter(a => a.findingId === f.id).flatMap(a => [table(w, null, [
        row(`Recommendation ${a.id}`, val(a.text, 'What should be done')), [{ x: 'Priority', head: true }, tone(priorityOf(c, a), PRI)],
        row('Response', write(responseLabel(a), 'Agree, agree in part or disagree')), row('Comment', a.response?.text || (a.response?.view === 'agree' ? '–' : write('', 'The reason, if you do not agree fully'))), row('Agreed action', write(a.plan, 'What you will do')),
        row('Responsible function', [write(a.owner, 'Function'), ', contact person: ', write(a.person, 'name')]), row('Deadline', write(dueOf(a), 'Date')), row('Proof', write(a.proof, 'Document or test')),
      ], 20, true), gap()])]) : [p('There are no recommendations.')]),
    new Paragraph({ text: '2. Overview for follow-up', heading: HeadingLevel.HEADING_1, pageBreakBefore: true }), p('Update this table before each progress report.'), ...(rows.length ? matrix(c) : []),
    new Paragraph({ text: '3. Reporting to the donor', heading: HeadingLevel.HEADING_1 }), ...reporting(c, LANDSCAPE), p('A recommendation is closed when the reviewer has checked the proof. If you need a new deadline, ask before the old one has passed and give the reason.'),
    new Paragraph({ text: '4. Approval by the partner', heading: HeadingLevel.HEADING_1 }), sign([['Head of the organisation', ''], ['Finance manager', '']], LANDSCAPE),
  ];
  return pack(`Action plan${c.partner.name ? `: ${c.partner.name}` : ''}`, mark, logo, [{ wide: true, cover: true, children: front }, { wide: true, children: body }], undefined, water);
}
