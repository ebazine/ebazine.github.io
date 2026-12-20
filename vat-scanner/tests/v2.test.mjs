// Tests ported from EBM-App 2.0 (KoraComprehensiveRulesUnitTest, ClaimsInsightsRobolectricTest, FreeRiderRouterUnitTest).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../vat-core.js';
import * as ins from '../insights.js';
import * as ai from '../ai.js';

const dateOf = (y, m, d, h = 10, mi = 0) => new Date(y, m - 1, d, h, mi, 0, 0);

function baseClaim(o = {}) {
  const id = o.id ?? 1;
  const c = {
    id, claimId: `RRA-2026-${id}`, claimPeriod: '2026-12', invoiceDate: '2026-12-10', invoiceTime: '14:32:11',
    supplierName: 'SIMBA SUPERMARKET LTD', supplierTin: '100154892', customerName: 'Apex Enterprises Ltd', customerTin: '109876543',
    sdcId: 'SDC013000001', invoiceNumber: '47122/47814', taxableAmountA: 0, taxableAmountB: 100000, vatAmount: 18000, totalAmount: 118000,
    goodsDescription: 'Groceries & Provisions', category: 'Local Goods / Services', verified: false, reportedToRra: false, rraVerificationCode: '', ...o
  };
  c.totalTaxableBase = num(c.taxableAmountA) + num(c.taxableAmountB);
  return c;
}
const num = (x) => Number(x) || 0;

// ---------- 1. RRA QR parser

test('QR parser: direct, embedded, leap year and pair receipt numbers', () => {
  const direct = '09052026#143211#SDC013000001#4821#TE68SLA234J5EAV3#V249J39CFJ48HE2W';
  const p1 = core.parseRraQr(direct);
  assert.equal(p1.invoiceDateIso, '2026-05-09');
  assert.equal(p1.invoiceTime, '14:32:11');
  assert.equal(p1.sdcId, 'SDC013000001');
  assert.equal(p1.sdcReceiptNumber, '4821');
  assert.equal(p1.internalData, 'TE68SLA234J5EAV3');
  assert.equal(p1.receiptSignature, 'V249J39CFJ48HE2W');
  assert.equal(p1.canonicalPayload, direct);
  const p2 = core.parseRraQr('https://ebm2.rra.gov.rw/verify?q=29022024#000000#sdc014000322#47122/47814#abcd1234#efgh5678\r\n');
  assert.equal(p2.invoiceDateIso, '2024-02-29');
  assert.equal(p2.invoiceTime, '00:00:00');
  assert.equal(p2.sdcId, 'SDC014000322');
  assert.equal(p2.sdcReceiptNumber, '47122');
  assert.equal(p2.internalData, 'ABCD1234');
  assert.equal(p2.receiptSignature, 'EFGH5678');
});

test('QR parser rejects bad dates, times, field counts and short signatures', () => {
  [null, '', '29022026#143211#SDC013000001#4821#TE68SLA234#V249J39CFJ', '31042026#143211#SDC013000001#4821#TE68SLA234#V249J39CFJ',
    '09132026#143211#SDC013000001#4821#TE68SLA234#V249J39CFJ', '09052026#240000#SDC013000001#4821#TE68SLA234#V249J39CFJ',
    '09052026#146000#SDC013000001#4821#TE68SLA234#V249J39CFJ', '09052026#143211#SD#4821#TE68SLA234#V249J39CFJ',
    '09052026#143211#SDC013000001#4821#ABC#V249J39CFJ', '09052026#143211#SDC013000001#4821#TE68SLA234#XYZ',
    '09052026#143211#SDC013000001#4821#TE68SLA234', 'not-a-qr'].forEach((raw) => assert.equal(core.parseRraQr(raw), null, String(raw)));
});

// ---------- 2. SDC receipt numbers (EBM-App 2.0: single numbers allowed, dates rejected)

test('SDC receipt number keeps digits/digits, strips letters and SDC prefix', () => {
  assert.equal(core.sanitizeSdcReceiptNumberPair('47122/47814 NS'), '47122/47814');
  assert.equal(core.sanitizeSdcReceiptNumberPair('SDC001/123456/123478CS'), '123456/123478');
  assert.equal(core.sanitizeSdcReceiptNumberPair('SDC013000001/47122/47814 NS'), '47122/47814');
  assert.equal(core.sanitizeSdcReceiptNumberPair('88421 NR'), '88421');
  assert.equal(core.sanitizeSdcReceiptNumberPair('47122'), '47122');
  assert.equal(core.sanitizeSdcReceiptNumberPair('09/05/2026'), '');
  assert.equal(core.sanitizeSdcReceiptNumberPair('2026-05-09'), '');
  assert.equal(core.extractFirstSdcNumber('47122/47814 NS'), '47122');
  const ref = dateOf(2026, 12, 19);
  assert.equal(core.analyzeQa(baseClaim({ invoiceNumber: '47122/47814 NS' }), '109876543', ref).alertFor('INVOICE_NUMBER').shortBadge, 'Clean SDC #');
  assert.equal(core.analyzeQa(baseClaim({ invoiceNumber: 'POS-998' }), '109876543', ref).alertFor('INVOICE_NUMBER').shortBadge, 'Check format');
  assert.equal(core.analyzeQa(baseClaim({ invoiceNumber: '', sdcId: '' }), '109876543', ref).alertFor('INVOICE_NUMBER').shortBadge, 'Missing SDC #');
  assert.equal(core.applyQaSuggestion(baseClaim(), 'invoice_number', '999/1000 NR').invoiceNumber, '999/1000');
  const split = core.applyQaSuggestion(baseClaim({ sdcId: '' }), 'invoice_number', 'SDC014000322/289436/289437 NS');
  assert.equal(split.sdcId, 'SDC014000322');
  assert.equal(split.invoiceNumber, '289436/289437');
});

// ---------- 3. analyzer: QR control, readiness score, suggestions

test('analyzer verifies the QR and flags QR mismatches with a fix', () => {
  const ref = dateOf(2026, 12, 19);
  const qr = '10122026#143211#SDC013000001#47122#TE68SLA234J5EAV3#V249J39CFJ48HE2W';
  const ok = core.analyzeQa(baseClaim({ rraVerificationCode: qr, goodsDescription: 'Groceries' }), '109876543', ref);
  assert.equal(ok.alerts.length, 0, JSON.stringify(ok.alerts));
  assert.equal(ok.qrVerified, true);
  assert.equal(ok.totalChecks, 14);
  assert.equal(ok.readinessScore, 100);
  const bad = core.analyzeQa(baseClaim({ rraVerificationCode: qr, invoiceNumber: '47123/47815', invoiceDate: '2026-12-11' }), '109876543', ref);
  const inv = bad.alertFor('INVOICE_NUMBER');
  assert.equal(inv.shortBadge, 'QR Receipt # ≠ OCR');
  assert.equal(inv.suggestedValue, '47122');
  assert.equal(inv.suggestedFieldKey, 'invoice_number');
  assert.equal(bad.alertFor('INVOICE_DATE').shortBadge, 'QR Date ≠ OCR');
  assert.equal(bad.qrVerified, false);
  assert.ok(bad.readinessScore <= 100 - 2 * 18);
  assert.equal(core.analyzeQa(baseClaim({ rraVerificationCode: '1#2#3' }), '109876543', ref).alertFor('QR_CODE').shortBadge, 'QR format');
});

test('analyzer: VAT-inclusive base, 2-year window, period, deductibility, pipe hazard and outliers', () => {
  const ref = dateOf(2026, 12, 19);
  const incl = core.analyzeQa(baseClaim({ taxableAmountB: 118000, vatAmount: 18000, totalAmount: 118000 }), '109876543', ref).alertFor('TAXABLE_BASE');
  assert.equal(incl.shortBadge, 'Incl. VAT in Base');
  assert.equal(incl.suggestedValue, '100000');
  assert.equal(core.analyzeQa(baseClaim({ invoiceDate: '2024-06-01', claimPeriod: '2024-06' }), '109876543', ref).alertFor('INVOICE_DATE').shortBadge, '>2 yrs expired');
  const period = core.analyzeQa(baseClaim({ claimPeriod: '2026-11' }), '109876543', ref).alertFor('INVOICE_DATE');
  assert.equal(period.shortBadge, 'Period ≠ date');
  assert.equal(period.suggestedValue, '2026-12-10');
  assert.equal(core.analyzeQa(baseClaim({ supplierName: 'HEAVEN RESTAURANT', goodsDescription: 'Team Dinner' }), '109876543', ref).alertFor('GOODS_DESCRIPTION').shortBadge, 'VAT eligibility');
  const generic = core.analyzeQa(baseClaim({ supplierName: 'VINE PHARMACY LTD', goodsDescription: '' }), '109876543', ref).alertFor('GOODS_DESCRIPTION');
  assert.equal(generic.shortBadge, 'Generic goods');
  assert.equal(generic.suggestedValue, 'Pharmacy & Medical Supplies');
  const pipe = core.analyzeQa(baseClaim({ supplierName: 'SIMBA | LTD' }), '109876543', ref).alertFor('EXPORT_FORMAT');
  assert.equal(pipe.shortBadge, 'Pipe | hazard');
  assert.equal(pipe.suggestedValue, 'SIMBA   LTD');
  const history = [baseClaim({ id: 5, invoiceNumber: '1/2', totalAmount: 11800 }), baseClaim({ id: 6, invoiceNumber: '3/4', totalAmount: 11800 })];
  const out = core.analyzeQa(baseClaim({ id: 7, invoiceNumber: '5/6' }), '109876543', ref, { knownClaims: history });
  assert.equal(out.alertFor('TOTAL_AMOUNT').shortBadge, 'Possible 10x OCR');
  const buyer = core.analyzeQa(baseClaim({ customerTin: '12' }), '109876543', ref).alertFor('BUYER_TIN');
  assert.equal(buyer.suggestedValue, '109876543');
});

// ---------- 4. duplicates and the offline rules audit

test('same TIN and SDC with different receipt numbers are never duplicates', () => {
  const r1 = baseClaim({ id: 1, supplierTin: '103075404', sdcId: 'SDC014000322', invoiceNumber: '47122/47814', invoiceTime: '10:15:00', verified: true, reportedToRra: true });
  const r2 = { ...r1, id: 2, claimId: 'RRA-2026-2', invoiceNumber: '47123/47815', invoiceTime: '10:25:00' };
  const r3 = { ...r1, id: 3, claimId: 'RRA-2026-3', invoiceNumber: 'SDC014000322', invoiceTime: '11:00:00', totalAmount: 59000, vatAmount: 9000 };
  assert.equal(core.findDuplicate(r2, [r1], null), null);
  assert.equal(core.findDuplicate(r3, [r1], null), null);
});

test('offline audit passes a clean QR-verified invoice and catches batch issues', () => {
  const ref = dateOf(2026, 12, 19);
  const clean = baseClaim({ id: 1, rraVerificationCode: '10122026#143211#SDC013000001#47122#TE68SLA234J5EAV3#V249J39CFJ48HE2W', verified: true });
  const pass = core.auditSingleClaimOffline(clean, { history: [clean], buyerTin: '109876543', referenceDate: ref });
  assert.equal(pass.verdict, 'PASS');
  assert.ok(pass.readinessScore >= 90);
  assert.match(pass.modelUsed, /Offline/i);
  const dup = { ...clean, id: 2, claimId: 'RRA-2026-2' };
  const dupAudit = core.auditSingleClaimOffline(dup, { history: [clean], buyerTin: '109876543', referenceDate: ref });
  assert.equal(dupAudit.verdict, 'HIGH_RISK');
  assert.ok(dupAudit.findings.some((f) => f.category === 'DUPLICATE_RISK' && f.severity === 'CRITICAL'));
  const d1 = baseClaim({ id: 10, claimId: 'B-10', invoiceNumber: '1001/1002', verified: true });
  const d2 = baseClaim({ id: 11, claimId: 'B-11', supplierName: 'SIMBA SUPERMARKET', invoiceNumber: '1003/1004', totalAmount: 236000, taxableAmountB: 200000, vatAmount: 36000, verified: true });
  const near = baseClaim({ id: 12, claimId: 'B-12', invoiceNumber: '1005/1006', verified: true });
  const exact = { ...d1, id: 13, claimId: 'B-13' };
  const batch = core.auditInvoiceListOffline([d1, d2, near, exact], 'December Batch', { buyerTin: '109876543', referenceDate: ref });
  assert.equal(batch.verdict, 'HIGH_RISK');
  assert.ok(batch.findings.some((f) => f.title === 'Duplicate receipt # in batch'));
  assert.ok(batch.findings.some((f) => f.title === 'Possible near-duplicate receipt'));
  assert.ok(batch.findings.some((f) => f.field === 'supplier_name' && f.suggestedValue === 'SIMBA SUPERMARKET LTD'));
  const empty = core.auditInvoiceListOffline([], 'Empty', { referenceDate: ref });
  assert.equal(empty.verdict, 'PASS');
  assert.equal(empty.readinessScore, 100);
});

test('offline audit allows the same TIN with several SDC machines', () => {
  const ref = dateOf(2026, 12, 19);
  const history = [baseClaim({ id: 1, supplierTin: '103075404', supplierName: 'SAWA CITI LTD', sdcId: 'SDC014000320', invoiceNumber: '100/101', verified: true })];
  const branch = baseClaim({ id: 2, supplierTin: '103075404', supplierName: 'SAWA CITI LTD', sdcId: 'SDC014000322', invoiceNumber: '200/201', invoiceTime: '16:10:00', taxableAmountB: 50000, vatAmount: 9000, totalAmount: 59000 });
  const audit = core.auditSingleClaimOffline(branch, { history, buyerTin: '109876543', referenceDate: ref });
  assert.ok(!audit.findings.some((f) => f.category === 'DUPLICATE_RISK'));
  assert.ok(!audit.findings.some((f) => f.severity === 'CRITICAL'));
});

// ---------- 5. categories

test('goods categorizer: history first, then keywords, then the saved merchant', () => {
  assert.ok(core.isGenericGoodsPlaceholder(''));
  assert.ok(core.isGenericGoodsPlaceholder('Local Goods / Services'));
  assert.ok(core.isGenericGoodsPlaceholder('Other & General'));
  assert.ok(!core.isGenericGoodsPlaceholder('Office Stationery'));
  const history = [baseClaim({ id: 1, supplierTin: '100888777', supplierName: 'SP STATION KIGALI', goodsDescription: 'Fleet Fuel & Oil', category: 'Operating & Admin Expenses', verified: true })];
  assert.deepEqual(core.inferGoodsSummaryAndCategory({ supplierName: 'SP STATION KIGALI', supplierTin: '100888777', historicalClaims: history }), ['Fleet Fuel & Oil', 'Fuel & Transport']);
  assert.deepEqual(core.inferGoodsSummaryAndCategory({ supplierName: 'SIMBA SUPERMARKET LTD', itemNames: ['FRESH MILK', 'ROASTED COFFEE 500G', 'BREAD'] }), ['Groceries', 'Groceries']);
  assert.deepEqual(core.inferGoodsSummaryAndCategory({ supplierName: 'BOURBON COFFEE LTD', itemNames: ['CAPPUCCINO', 'CHICKEN SANDWICH'] }), ['Restaurant & Café', 'Restaurant & Café']);
  assert.deepEqual(core.inferGoodsSummaryAndCategory({ supplierName: 'TOTALENERGIES RWANDA' }), ['Fuel & Lubricants', 'Fuel & Transport']);
  assert.deepEqual(core.inferGoodsSummaryAndCategory({ supplierName: 'VINE PHARMACY LTD' }), ['Pharmacy & Medical Supplies', 'Health & Pharmacy']);
  assert.deepEqual(core.inferGoodsSummaryAndCategory({ supplierName: 'REG EUCL ELECTRICITY' }), ['Electricity & Water Utilities', 'Utilities & Telecom']);
  assert.deepEqual(core.inferGoodsSummaryAndCategory({ supplierName: 'MTN RWANDA PLC' }), ['Telecom & Internet Services', 'Utilities & Telecom']);
  assert.deepEqual(core.inferGoodsSummaryAndCategory({ supplierName: 'XYZ HOLDINGS', supplierTin: '105555444', suppliers: [{ tin: '105555444', name: 'XYZ HOLDINGS', category: 'Capital Assets / Machinery' }] }), ['Equipment & Machinery', 'Equipment & IT']);
  assert.deepEqual(core.inferGoodsSummaryAndCategory({ supplierName: 'UNKNOWN VENDOR' }), ['Commercial Goods & Services', 'Other & General']);
  assert.equal(core.CATEGORIES.length, 10);
  assert.equal(core.normalizeCategory('Cafe'), 'Restaurant & Café');
  assert.equal(core.normalizeCategory('Local Goods / Services', 'SIMBA SUPERMARKET LTD', 'Milk, Bread & Coffee'), 'Groceries');
});

// ---------- 6. deadline, analytics, accountant pack

test('filing deadline boundaries and urgency', () => {
  const at = (y, m, d) => core.computeRraFilingDeadline(dateOf(y, m, d));
  const jan1 = at(2027, 1, 1);
  assert.equal(jan1.filingPeriod, '2026-12'); assert.equal(jan1.dueDateIso, '2027-01-15'); assert.equal(jan1.daysRemaining, 14); assert.equal(jan1.urgency, 'CALM');
  assert.equal(at(2027, 1, 10).urgency, 'SOON');
  assert.equal(at(2027, 1, 13).urgency, 'URGENT');
  assert.equal(at(2027, 1, 15).urgency, 'DUE_TODAY');
  const dec31 = at(2026, 12, 31);
  assert.equal(dec31.filingPeriod, '2026-12'); assert.equal(dec31.dueDateIso, '2027-01-15'); assert.equal(dec31.daysRemaining, 15);
});

test('VAT analytics: empty, single and anomalies', () => {
  const empty = core.analyzeVatAnalytics([]);
  assert.equal(empty.totalClaims, 0);
  const single = core.analyzeVatAnalytics([baseClaim({ verified: true, reportedToRra: true, rraVerificationCode: '10122026#143211#SDC013000001#47122#TE68SLA234J5EAV3#V249J39CFJ48HE2W' })], dateOf(2026, 12, 19));
  assert.equal(single.verifiedRatio, 1); assert.equal(single.reportedRatio, 1); assert.equal(single.qrVerifiedCount, 1); assert.equal(single.anomalies.length, 0);
  const multi = [
    baseClaim({ id: 1, claimPeriod: '2026-07', invoiceDate: '2026-07-05', supplierTin: '100111111', supplierName: 'S1', vatAmount: 10000, verified: true }),
    baseClaim({ id: 2, claimPeriod: '2026-08', invoiceDate: '2026-08-05', supplierTin: '100111111', supplierName: 'S1', vatAmount: 12000, verified: true }),
    baseClaim({ id: 3, claimPeriod: '2026-09', invoiceDate: '2026-09-05', supplierTin: '100222222', supplierName: 'S2', vatAmount: 15000, verified: true }),
    baseClaim({ id: 4, claimPeriod: '2026-10', invoiceDate: '2026-10-05', supplierTin: '100222222', supplierName: 'S2', vatAmount: 18000, verified: true }),
    baseClaim({ id: 5, claimPeriod: '2026-11', invoiceDate: '2026-11-05', supplierTin: '100333333', supplierName: 'S3', vatAmount: 20000, verified: true }),
    baseClaim({ id: 6, claimPeriod: '2026-12', invoiceDate: '2026-12-06', invoiceTime: '23:15', supplierTin: '100444444', supplierName: 'Late Spot', vatAmount: 19000 }),
    baseClaim({ id: 7, claimPeriod: '2026-12', invoiceDate: '2026-12-08', supplierTin: '100555555', supplierName: 'Mega Corp', vatAmount: 500000 })
  ];
  const snap = core.analyzeVatAnalytics(multi, dateOf(2026, 12, 19));
  assert.equal(snap.monthlyTrend.length, 6);
  assert.equal(snap.monthlyTrend[0].shortLabel, 'Jul');
  assert.equal(snap.monthlyTrend[5].shortLabel, 'Dec');
  assert.equal(snap.topSuppliers[0].supplierTin, '100555555');
  assert.ok(snap.anomalies.some((a) => a.title === 'Prior-period invoice' && a.severity === 'WARNING'));
  assert.ok(snap.anomalies.some((a) => a.title === 'Late Sunday receipt'));
  assert.ok(snap.anomalies.some((a) => a.title === 'Unusually high VAT amount'));
});

test('accountant pack: CSV escaping, photo names, summary PDF', () => {
  const c = baseClaim({ id: 77, supplierName: 'Cafe, "Kigali" Ltd', invoiceNumber: '47122/47814', invoiceDate: '2026-12-18' });
  const csv = core.formatAccountantCsv([c]);
  assert.ok(csv.includes('"Cafe, ""Kigali"" Ltd"'));
  assert.ok(csv.startsWith('ClaimID,Period,InvoiceDate,SupplierTIN'));
  assert.equal(core.buildSafePhotoEntryName(c, 'jpg'), '100154892_47122-47814_2026-12-18.jpg');
  assert.ok(core.formatPurchaseVer11Content([{ ...c, verified: true }]).includes('SDC013000001/47122/47814'));
  const pdf = core.buildSummaryPdf([c], { periodLabel: '2026-12', companyName: 'Apex Enterprises Ltd', companyTin: '109876543', generatedAt: dateOf(2026, 12, 20, 9) });
  const text = Buffer.from(pdf).toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.ok(text.trimEnd().endsWith('%%EOF'));
  assert.ok(text.includes('(Apex Enterprises Ltd)'));
  assert.ok(text.includes('Cafe, "Kigali" Ltd'));
  const xref = Number(text.match(/startxref\n(\d+)/)[1]);
  assert.equal(text.slice(xref, xref + 4), 'xref');
  const offs = [...text.matchAll(/(\d{10}) 00000 n/g)].map((m) => Number(m[1]));
  offs.forEach((o, i) => assert.equal(text.slice(o, o + `${i + 1} 0 obj`.length), `${i + 1} 0 obj`));
  const len = Number(text.match(/\/Length (\d+) >>\nstream\n/)[1]);
  const start = text.indexOf('stream\n') + 7;
  assert.equal(text.slice(start + len, start + len + 10), '\nendstream');
});

test('validation-file import lines get a standard category', () => {
  const c = core.claimFromAnnexRow({ isoDate: '2026-12-12', supplierName: 'SIMBA SUPERMARKET', supplierTin: '100154892', ebmInvoice: 'SDC013000001/9001/9002', goods: 'Groceries', base: 50000, vat: 9000 }, { buyerTin: '109876543' });
  assert.equal(c.category, 'Groceries');
  assert.equal(c.sdcId, 'SDC013000001');
  assert.equal(core.blankClaim().category, 'Other & General');
});

// ---------- 7. Claims & Insights

const sample = () => [
  { id: 1, claimId: 'RRA-202607-001', claimPeriod: '2026-07', invoiceDate: '2026-07-10', invoiceTime: '09:15:00', supplierName: 'Kigali Hardware Ltd', supplierTin: '100111222', invoiceNumber: '101/201', totalTaxableBase: 100000, vatAmount: 18000, totalAmount: 118000, category: 'Raw Materials / Inventory', goodsDescription: 'Cement & Hardware', verified: true, reportedToRra: true, createdAt: 1752138900000 },
  { id: 2, claimId: 'RRA-202608-002', claimPeriod: '2026-08', invoiceDate: '2026-08-05', invoiceTime: '14:30:00', supplierName: 'Alpha Fuel Station', supplierTin: '100333444', invoiceNumber: '202/302', totalTaxableBase: 50000, vatAmount: 9000, totalAmount: 59000, category: 'Operating & Admin Expenses', goodsDescription: 'Diesel Fuel', verified: true, reportedToRra: false, createdAt: 1754404200000 },
  { id: 3, claimId: 'RRA-202608-003', claimPeriod: '2026-08', invoiceDate: '2026-08-18', invoiceTime: '11:00:00', supplierName: 'Kigali Hardware Ltd', supplierTin: '100111222', invoiceNumber: '303/403', totalTaxableBase: 300000, vatAmount: 54000, totalAmount: 354000, category: 'Capital Assets / Machinery', goodsDescription: 'Power Generator', verified: false, reportedToRra: false, createdAt: 1755514800000 },
  { id: 4, claimId: 'RRA-202608-004', claimPeriod: '2026-08', invoiceDate: '2026-08-20', invoiceTime: '16:45:00', supplierName: 'MTN Business Rwanda', supplierTin: '100555666', invoiceNumber: '404/504', totalTaxableBase: 20000, vatAmount: 3600, totalAmount: 23600, category: 'Utilities & Telecom', goodsDescription: 'Fiber Internet', verified: false, reportedToRra: false, createdAt: 1755708300000 }
];
const crit = (o) => ({ ...ins.DEFAULT_CRITERIA, ...o });
const ids = (l) => l.map((c) => c.id);

test('insights: filter by verification, supplier, category, amount and search', () => {
  const s = sample();
  assert.deepEqual(ids(ins.filterAndSort(s, crit({ verificationFilter: 'VERIFIED' }))), [2, 1]);
  assert.deepEqual(ids(ins.filterAndSort(s, crit({ verificationFilter: 'UNVERIFIED' }))), [4, 3]);
  assert.deepEqual(ids(ins.filterAndSort(s, crit({ verificationFilter: 'REPORTED' }))), [1]);
  assert.deepEqual(ids(ins.filterAndSort(s, crit({ supplierKey: 'TIN:100111222' }))), [3, 1]);
  assert.deepEqual(ids(ins.filterAndSort(s, crit({ category: 'Utilities & Telecom' }))), [4]);
  assert.deepEqual(ids(ins.filterAndSort(s, crit({ minAmountRwf: 50000, maxAmountRwf: 200000 }))), [2, 1]);
  assert.deepEqual(ids(ins.filterAndSort(s, crit({ searchQuery: 'generator' }))), [3]);
  const aug22 = new Date(2026, 7, 22, 12);
  assert.deepEqual(ids(ins.filterAndSort(s, crit({ timeRange: 'LAST_7_DAYS' }), aug22)), [4, 3]);
  assert.deepEqual(ids(ins.filterAndSort(s, crit({ timeRange: 'THIS_MONTH' }), aug22)), [4, 3, 2]);
});

test('insights: sorting', () => {
  const s = sample();
  const by = (k) => ids(ins.filterAndSort(s, crit({ sortBy: k })));
  assert.deepEqual(by('AMOUNT_DESC'), [3, 1, 2, 4]);
  assert.deepEqual(by('AMOUNT_ASC'), [4, 2, 1, 3]);
  assert.deepEqual(by('VAT_DESC'), [3, 1, 2, 4]);
  assert.deepEqual(by('SCAN_TIMESTAMP_ASC'), [1, 2, 3, 4]);
  assert.deepEqual(by('SUPPLIER_ASC'), [2, 3, 1, 4]);
  assert.deepEqual(by('CATEGORY_ASC'), [3, 2, 1, 4]);
});

test('insights: analytics totals, months, categories, suppliers and buckets', () => {
  const a = ins.computeAnalytics(sample());
  assert.equal(a.totalClaims, 4); assert.equal(a.reportedCount, 1); assert.equal(a.verifiedReadyCount, 1); assert.equal(a.unverifiedCount, 2);
  assert.equal(a.totalSpendRwf, 554600); assert.equal(a.totalVatRwf, 84600); assert.equal(a.unverifiedVatRwf, 57600); assert.equal(a.verificationCompletionPercent, 50);
  assert.deepEqual(a.monthlySeries.map((m) => m.period), ['2026-07', '2026-08']);
  assert.equal(a.monthlySeries[1].claimCount, 3);
  assert.equal(a.topSuppliers[0].supplierName, 'Kigali Hardware Ltd');
  assert.equal(a.topSuppliers[0].claimCount, 2);
  assert.deepEqual(new Set(a.categoryBreakdown.map((c) => c.category)), new Set(['Equipment & IT', 'Hardware & Materials', 'Fuel & Transport', 'Utilities & Telecom']));
  assert.equal(a.weekdayActivity.length, 7);
  assert.deepEqual(a.amountBuckets.map((b) => b.claimCount), [1, 1, 1, 1]);
});

test('insights: store food is Groceries, dining is Restaurant & Café', () => {
  const list = [
    { id: 10, claimId: 'g', invoiceDate: '2026-08-12', supplierName: 'SIMBA SUPERMARKET LTD', supplierTin: '100154892', totalTaxableBase: 50000, vatAmount: 9000, totalAmount: 59000, category: 'Local Goods / Services', goodsDescription: 'Milk, Bread & Coffee' },
    { id: 11, claimId: 'c', invoiceDate: '2026-08-13', supplierName: 'Question Coffee Cafe', supplierTin: '100777888', totalTaxableBase: 20000, vatAmount: 3600, totalAmount: 23600, category: 'Cafe', goodsDescription: 'Lunch & Espresso' },
    { id: 12, claimId: 'r', invoiceDate: '2026-08-14', supplierName: 'Heaven Restaurant Kigali', supplierTin: '100777999', totalTaxableBase: 80000, vatAmount: 14400, totalAmount: 94400, category: 'Operating & Admin Expenses', goodsDescription: 'Team Dinner' }
  ];
  const a = ins.computeAnalytics(list);
  assert.equal(a.categoryBreakdown.length, 2);
  assert.equal(a.categoryBreakdown[0].category, 'Restaurant & Café');
  assert.equal(a.categoryBreakdown[0].claimCount, 2);
  assert.deepEqual(ids(ins.filterAndSort(list, crit({ category: 'Groceries' }))), [10]);
  assert.deepEqual(ids(ins.filterAndSort(list, crit({ category: 'Restaurant & Café' }))), [12, 11]);
});

test('insights: offline trend report and AI JSON merge', () => {
  const s = sample();
  const r = ins.buildOfflineTrendReport(s, 'All claims');
  assert.equal(r.isAiPowered, false);
  assert.equal(r.analyzedCount, 4);
  assert.notEqual(r.monthOverMonthSpendPct, null);
  assert.equal(r.medianReceiptRwf, 88500);
  assert.ok(Math.abs(r.effectiveVatRatePercent - 18) < 0.1);
  assert.equal(r.repeatSupplierRatioPct, 50);
  assert.ok(r.categoryMomentum.length > 0);
  assert.ok(r.supplierFrequency[0].isRepeatVendor);
  assert.ok(r.anomalyFlags.some((f) => /outlier/i.test(f.title)));
  assert.ok(r.highlights.length >= 3);
  assert.ok(r.recommendations.length > 0);
  const raw = '<think>Calculating...</think>\n```json\n{"headline":"Hardware Capital Spend Drives August Surge","executive_summary":"August climbed.","highlights":[{"title":"Supplier Concentration","detail":"Kigali Hardware Ltd accounts for 85%.","metric_badge":"85% share","kind":"CONCENTRATION"}],"recommendations":["Verify the generator receipt."]}\n```';
  const aiR = ins.parseAiTrendJson(raw, s, 'All claims', 'Gemini: gemini-2.5-flash');
  assert.equal(aiR.isAiPowered, true);
  assert.equal(aiR.headline, 'Hardware Capital Spend Drives August Surge');
  assert.equal(aiR.highlights[0].kind, 'CONCENTRATION');
  assert.ok(ins.buildAiTrendPrompt(s, ins.computeAnalytics(s), 'All claims').includes('Kigali Hardware Ltd (TIN 100111222)'));
  assert.equal(ins.buildOfflineTrendReport([], 'x').headline, 'No Matching Claims in Current Filter');
});

// ---------- 8. AI providers and Free-Rider

test('providers: catalog, vision and base URLs', () => {
  assert.deepEqual(ai.PROVIDERS.map((p) => p.id), ['gemini', 'claude', 'openai', 'mistral', 'deepseek', 'grok', 'kimi', 'glm', 'openrouter', 'groq', 'custom']);
  assert.equal(ai.providerById('nope').id, 'gemini');
  assert.equal(ai.modelSupportsVision(ai.providerById('deepseek'), 'deepseek-v9'), false);
  assert.equal(ai.modelSupportsVision(ai.providerById('custom'), 'llava-vision'), true);
  assert.equal(ai.normalizeBaseUrl('https://x.ai/v1/chat/completions/'), 'https://x.ai/v1');
  assert.equal(ai.extractOpenAiText({ choices: [{ message: { content: '<think>x</think>OK' } }] }), 'OK');
  assert.equal(ai.extractAnthropicText({ content: [{ type: 'text', text: 'Hi' }, { type: 'tool_use' }] }), 'Hi');
  assert.match(ai.providerErrorMessage(ai.providerById('groq'), 429, '{}'), /rate limit/);
  const parsed = ai.parseModelsListResponse(ai.providerById('openai'), { data: [{ id: 'whisper-1' }, { id: 'zeta-mini' }, { id: 'gpt-6.2-sol' }] });
  assert.deepEqual(parsed.map((m) => m.id), ['gpt-6.2-sol', 'zeta-mini']);
  const body = ai.buildOpenAiBody({ userPrompt: 'Hi', model: 'o3-mini', maxTokens: 10 }, true);
  assert.equal(body.temperature, undefined);
  assert.deepEqual(body.response_format, { type: 'json_object' });
});

const keys3 = { gemini: 'g-key', groq: 'q-key', mistral: 'm-key' };

test('Free-Rider: configured providers, candidates and round-robin', () => {
  const r = new ai.FreeRiderRouter();
  assert.deepEqual(r.configuredProviders({ primaryId: 'groq', keys: { gemini: 'g', groq: 'q', deepseek: '  ' }, customBaseUrl: 'https://example.com/v1' }).map((p) => p.id), ['groq', 'gemini', 'custom']);
  const off = r.buildCandidates({ primaryId: 'gemini', keys: { gemini: 'g', groq: 'q' }, models: { gemini: 'gemini-2.5-flash' }, freeRiderEnabled: false, cycleAltModels: true });
  assert.equal(off.length, 1); assert.equal(off[0].modelId, 'gemini-2.5-flash');
  const vision = r.buildCandidates({ primaryId: 'deepseek', keys: { deepseek: 'd', gemini: 'g', mistral: 'm' }, requiresVision: true, freeRiderEnabled: true, cycleAltModels: false });
  assert.ok(vision.length && vision.every((c) => c.supportsVision) && !vision.some((c) => c.provider.id === 'deepseek'));
  const rr = new ai.FreeRiderRouter();
  const start = () => rr.buildCandidates({ primaryId: 'gemini', keys: keys3, freeRiderEnabled: true, strategy: 'round_robin', cycleAltModels: false })[0].provider.id;
  assert.deepEqual([start(), start(), start()], ['gemini', 'mistral', 'groq']);
});

test('Free-Rider: rate limit cools down and fails over; auth errors skip the provider', async () => {
  let now = 1000;
  const r = new ai.FreeRiderRouter(() => now);
  const cands = r.buildCandidates({ primaryId: 'gemini', keys: { gemini: 'g', groq: 'q' }, freeRiderEnabled: true, cycleAltModels: false });
  const out = await r.execute(cands, async (c) => { if (c.provider.id === 'gemini') throw new Error('Gemini API rate limit reached (429).'); return `ok-from-${c.provider.id}`; });
  assert.equal(out.value, 'ok-from-groq'); assert.equal(out.failedOverFrom.id, 'gemini'); assert.equal(out.attemptedCount, 2);
  assert.equal(r.cooldownCount(), 1);
  const visited = [];
  await r.execute(cands, async (c) => { visited.push(c.provider.id); return 'fast'; });
  assert.deepEqual(visited, ['groq']);
  now += ai.RATE_LIMIT_COOLDOWN_MS + 1000;
  assert.equal(r.cooldownCount(), 0);
  assert.match(ai.formatRouteSummary(out), /failover from Gemini/);
  const r2 = new ai.FreeRiderRouter(() => 5000);
  const c2 = r2.buildCandidates({ primaryId: 'gemini', keys: { gemini: 'bad', groq: 'good' }, freeRiderEnabled: true, cycleAltModels: true, maxBackupModelsPerProvider: 2 });
  const seen = [];
  const res = await r2.execute(c2, async (c) => { seen.push(c.provider.id); if (c.provider.id === 'gemini') throw new Error('Gemini access denied (401). Check your API key.'); return 'recovered'; });
  assert.equal(seen.filter((x) => x === 'gemini').length, 1);
  assert.equal(res.usedCandidate.provider.id, 'groq');
  await assert.rejects(r2.execute(c2.filter((c) => c.provider.id === 'groq'), async () => { throw new Error('Prompt is empty'); }), /Prompt is empty/);
  await assert.rejects(new ai.FreeRiderRouter().execute([], async () => 1), /No compatible AI provider/);
});

test('completeWith: OpenAI-compatible retries without JSON mode on 400, Anthropic sends browser header', async () => {
  const calls = [];
  const fake = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body, headers: init.headers });
    if (url.endsWith('/chat/completions') && body.response_format) return new Response('{"error":{"message":"json mode unsupported"}}', { status: 400 });
    if (url.endsWith('/chat/completions')) return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":1}' } }] }), { status: 200 });
    return new Response(JSON.stringify({ content: [{ type: 'text', text: 'OK' }] }), { status: 200 });
  };
  const groq = { provider: ai.providerById('groq'), modelId: 'llama-3.3-70b-versatile', apiKey: 'k', baseUrl: ai.providerById('groq').defaultBaseUrl };
  const out = await ai.completeWith(groq, { userPrompt: 'x', expectJson: true, maxTokens: 64 }, fake);
  assert.equal(out.text, '{"ok":1}');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].headers.authorization, 'Bearer k');
  const claude = { provider: ai.providerById('claude'), modelId: 'claude-sonnet-5-5', apiKey: 'a', baseUrl: ai.providerById('claude').defaultBaseUrl };
  const out2 = await ai.completeWith(claude, { systemPrompt: 'S', userPrompt: 'x', maxTokens: 64 }, fake);
  assert.equal(out2.text, 'OK');
  const last = calls[calls.length - 1];
  assert.equal(last.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(last.headers['anthropic-dangerous-direct-browser-access'], 'true');
  assert.equal(last.body.system, 'S');
  await assert.rejects(ai.completeWith({ ...groq, apiKey: '' }, { userPrompt: 'x', maxTokens: 8 }, fake), /not configured/);
});
