// Parity tests for vat-core.js, mirroring app/src/test/java/com/example/VatLogicUnitTest.kt in EBM-App.
// Run: node --test vat-scanner/tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../vat-core.js';

const claim = (o) => ({
  id: '', claimId: '', claimPeriod: '2026-09', invoiceDate: '2026-09-11', invoiceTime: '',
  supplierName: '', supplierTin: '', customerName: 'Apex Enterprises Ltd', customerTin: '109876543',
  invoiceNumber: '', sdcId: '', mrcCode: '', taxableAmountA: 0, taxableAmountB: 0, taxableAmountC: 0, taxableAmountD: 0,
  totalTaxableBase: 0, vatRate: 18, vatAmount: 0, totalAmount: 0, items: [], category: 'Local Goods / Services',
  goodsDescription: '', rraVerificationCode: '', sourceType: 'PHOTO', verified: false, syncStatus: 'PENDING',
  reportedToRra: false, localCreatedAtMs: 0, ...o
});

test('SMS parser handles English, French and Kinyarwanda and avoids false matches', () => {
  const en = core.parseRraSms('RRA-EBM: Your purchase code is 849201 for SIMBA SUPERMARKET (TIN 100154892). Buyer TIN 109876543.');
  assert.equal(en.purchaseCode, '849201');
  assert.equal(en.supplierTin, '100154892');
  assert.equal(en.buyerTin, '109876543');
  assert.equal(en.supplierName, 'SIMBA SUPERMARKET');
  assert.ok(core.isRraOrEbmMessage('RRA-EBM', 'x'));

  const fr = core.parseRraSms("RRA EBM: Votre code d'achat: 519302 chez KIGALI HARDWARE TIN 100998877.");
  assert.equal(fr.purchaseCode, '519302');
  assert.equal(fr.supplierTin, '100998877');

  const rw = core.parseRraSms('RRA EBM: Kod yo kugura ni 731904 kuri KIGALI ELECTRONICS TIN 100223344.');
  assert.equal(rw.purchaseCode, '731904');
  assert.equal(rw.supplierTin, '100223344');

  assert.equal(core.parseRraSms('Your RRA tax status is valid and active with no code provided.'), null);
});

test('web purchase code extractor ignores TINs and phones', () => {
  const page = 'MyRRA EBM Service\nBuyer TIN: 109876543\nSeller TIN: 100234567\nYour Purchase Code is 638291. Valid for 24 hours.';
  assert.equal(core.extractWebPurchaseCode(page, '109876543', '100234567', '+250788123456'), '638291');
  const form = 'MyRRA Get Purchase Code\nBuyer TIN: 109876543\nSeller TIN: 100234567\nPhone: 0788123456\nSubmit';
  assert.equal(core.extractWebPurchaseCode(form, '109876543', '100234567', '+250788123456'), null);
});

test('Purchase_Ver_1.1.txt matches the exact specification', () => {
  const claims = [
    claim({ claimId: 'C1', invoiceDate: '2026-09-11', supplierName: 'SAWA CITI LTD', supplierTin: '103075404', goodsDescription: 'Food', invoiceNumber: '289436', sdcId: 'SDC014000322', taxableAmountB: 99078, totalTaxableBase: 99078, vatAmount: 13622, totalAmount: 112700 }),
    claim({ claimId: 'C2', invoiceDate: '2026-08-25', supplierName: 'MEZE FRESH LTD', supplierTin: '102599676', goodsDescription: 'Food', invoiceNumber: 'SDC007012143/44299/44299', sdcId: 'SDC007012143', taxableAmountB: 10847.46, totalTaxableBase: 10847.46, vatAmount: 1952.54, totalAmount: 12800 }),
    claim({ claimId: 'C3', invoiceDate: '2026-10-27', supplierName: 'SAWA CITI LTD', supplierTin: '103075404', goodsDescription: 'Food', invoiceNumber: 'SDC014000320/313937/313938', sdcId: 'SDC014000320', taxableAmountB: 139833.90, totalTaxableBase: 139833.90, vatAmount: 16566.10, totalAmount: 156400 })
  ];
  const content = core.formatPurchaseVer11Content(claims);
  assert.ok(!content.startsWith('﻿'));
  assert.equal(content,
    '1|103075404|SAWA CITI LTD|Food|SDC014000322/289436|11/09/2026|99078|13622\r\n' +
    '2|102599676|MEZE FRESH LTD|Food|SDC007012143/44299/44299|25/08/2026|10847,46|1952,54\r\n' +
    '3|103075404|SAWA CITI LTD|Food|SDC014000320/313937/313938|27/10/2026|139833,9|16566,1\r\n');
});

test('period derivation and filing deadline', () => {
  assert.equal(core.derivePeriodFromInvoiceDate('2026-09-11', '2026-01'), '2026-09');
  assert.equal(core.derivePeriodFromInvoiceDate('25/08/2026', '2026-01'), '2026-08');
  assert.equal(core.derivePeriodFromInvoiceDate('invalid', '2026-01'), '2026-01');
  const before = core.computeRraFilingDeadline(new Date(2026, 8, 12, 10));
  assert.equal(before.filingMonthLabel, 'Aug 2026');
  assert.equal(before.dueDateLabel, '15 Sep 2026');
  assert.equal(before.daysRemaining, 3);
  assert.ok(before.isUrgent);
  const after = core.computeRraFilingDeadline(new Date(2026, 8, 20, 10));
  assert.equal(after.filingMonthLabel, 'Sep 2026');
  assert.equal(after.dueDateLabel, '15 Oct 2026');
  assert.equal(after.daysRemaining, 25);
  assert.ok(!after.isUrgent);
  const on15 = core.computeRraFilingDeadline(new Date(2026, 8, 15, 9));
  assert.equal(on15.daysRemaining, 0);
  assert.equal(on15.filingMonthLabel, 'Aug 2026');
});

test('reporting stages', () => {
  assert.equal(core.reportingStage(claim({})), 'PENDING_REVIEW');
  assert.equal(core.reportingStage(claim({ verified: true })), 'RECORDED_READY');
  assert.equal(core.reportingStage(claim({ verified: true, reportedToRra: true })), 'REPORTED_TO_RRA');
});

test('duplicate detector: combined SDC, verification code, missing invoice number, distinct receipt allowed', () => {
  const existing = claim({ id: 'd10', claimId: 'RRA-202609-0010', supplierName: 'SAWA CITI LTD', supplierTin: '103075404', invoiceNumber: '289436', sdcId: 'SDC014000322', rraVerificationCode: 'AB12-CD34-EF56', taxableAmountB: 99078, totalTaxableBase: 99078, vatAmount: 13622, totalAmount: 112700, verified: true, reportedToRra: true });
  const m1 = core.findDuplicate({ ...existing, id: '', claimId: 'RRA-202609-0099', invoiceNumber: 'SDC014000322/289436', sdcId: '', rraVerificationCode: '' }, [existing], null);
  assert.ok(m1);
  assert.equal(m1.existingStage, 'REPORTED_TO_RRA');
  assert.ok(core.findDuplicate({ ...existing, id: '', claimId: 'X100', invoiceNumber: '999999', sdcId: '', rraVerificationCode: 'ab12cd34ef56' }, [existing], null));
  assert.ok(core.findDuplicate({ ...existing, id: '', claimId: 'X101', invoiceNumber: '', sdcId: '', rraVerificationCode: '' }, [existing], null));
  assert.equal(core.findDuplicate({ ...existing, id: '', claimId: 'X102', invoiceNumber: '289437', sdcId: 'SDC014000322', rraVerificationCode: 'ZZ99-YY88-XX77' }, [existing], null), null);
});

test('duplicate detector: reversed tokens prefer reported; same timestamp catches garbled number', () => {
  const pending = claim({ id: 'p20', claimId: 'RRA-202609-0020', invoiceDate: '2026-09-12', invoiceTime: '14:22:10', supplierName: 'SIMBA SUPERMARKET', supplierTin: '100154892', invoiceNumber: '0045/SDC00084512', sdcId: 'SDC00084512', taxableAmountB: 50000, totalTaxableBase: 50000, vatAmount: 9000, totalAmount: 59000 });
  const reported = { ...pending, id: 'r21', claimId: 'RRA-202609-0021', verified: true, reportedToRra: true };
  const m = core.findDuplicate({ ...pending, id: '', claimId: 'RRA-202609-0099', invoiceNumber: 'SDC00084512/0045', sdcId: '' }, [pending, reported], null);
  assert.equal(m.existingClaim.id, 'r21');
  assert.ok(core.findDuplicate({ ...pending, id: '', claimId: 'RRA-202609-0100', invoiceNumber: 'GARBLED-999', sdcId: 'SDC99999999' }, [reported], null));
});

test('export guard blocks reported, unverified and duplicate invoices', () => {
  const reported = claim({ id: 'a1', claimId: 'C1', supplierName: 'SAWA CITI LTD', supplierTin: '103075404', invoiceNumber: '289436', sdcId: 'SDC014000322', totalTaxableBase: 99078, vatAmount: 13622, totalAmount: 112700, verified: true, reportedToRra: true });
  const dupOfReported = { ...reported, id: 'a2', claimId: 'C2', invoiceNumber: 'SDC014000322/289436', sdcId: '', reportedToRra: false };
  const unverified = { ...reported, id: 'a3', claimId: 'C3', invoiceNumber: '289500', verified: false, reportedToRra: false };
  const valid = { ...reported, id: 'a4', claimId: 'C4', invoiceNumber: '289600', reportedToRra: false };
  const batchDup = { ...valid, id: 'a5', claimId: 'C5', invoiceNumber: 'SDC014000322/289600', sdcId: '' };
  const all = [reported, dupOfReported, unverified, valid, batchDup];
  const g = core.deduplicateForRraExport(all, all, true);
  assert.deepEqual(g.eligibleClaims.map((c) => c.id), ['a4']);
  assert.equal(g.skippedAlreadyReported.length, 2);
  assert.equal(g.skippedUnverified.length, 1);
  assert.equal(g.skippedDuplicates.length, 1);
  assert.equal(core.formatPurchaseVer11Content([valid, batchDup]).trimEnd().split('\r\n').length, 1);
});

test('QA analyzer passes a clean receipt and flags a noisy one', () => {
  const ref = new Date(2026, 8, 15, 12);
  const clean = claim({ id: 'q1', claimId: 'RRA-202609-0001', supplierName: 'SAWA CITI LTD', supplierTin: '103075404', goodsDescription: 'Office Supplies', invoiceNumber: '289436/289437', sdcId: 'SDC014000322', taxableAmountB: 100000, totalTaxableBase: 100000, vatAmount: 18000, totalAmount: 118000 });
  const r1 = core.analyzeQa(clean, '109876543', ref);
  assert.ok(!r1.needsAttention);
  assert.equal(r1.passedChecks, r1.totalChecks);
  const noisy = { ...clean, supplierTin: '10307', supplierName: 'Unknown Supplier', goodsDescription: 'Local Goods / Services', invoiceNumber: '', sdcId: '', invoiceDate: '2026-10-01', vatAmount: 12000, totalAmount: 115000, customerTin: '111222333' };
  const r2 = core.analyzeQa(noisy, '109876543', ref);
  for (const f of ['SUPPLIER_TIN', 'SUPPLIER_NAME', 'GOODS_DESCRIPTION', 'INVOICE_NUMBER', 'INVOICE_DATE', 'VAT_AMOUNT', 'TOTAL_AMOUNT', 'BUYER_TIN']) {
    assert.ok(r2.alertFor(f), `expected alert for ${f}`);
  }
  assert.equal(r2.alertFor('BUYER_TIN').severity, 'DOUBLE_CHECK');
});

test('QA analyzer: self-invoicing, old date, short EBM number, VAT above base', () => {
  const ref = new Date(2026, 8, 15, 12);
  const c = claim({ claimPeriod: '2026-05', invoiceDate: '2026-05-01', supplierName: '12345', supplierTin: '109876543', goodsDescription: 'Office Chairs', invoiceNumber: 'AB', taxableAmountB: 10000, totalTaxableBase: 10000, vatAmount: 15000, totalAmount: 25000 });
  const r = core.analyzeQa(c, '109876543', ref);
  assert.ok(r.criticalCount > 0);
  assert.equal(r.alertFor('SUPPLIER_TIN').severity, 'CRITICAL');
  assert.equal(r.alertFor('SUPPLIER_NAME').severity, 'DOUBLE_CHECK');
  assert.equal(r.alertFor('INVOICE_NUMBER').severity, 'DOUBLE_CHECK');
  assert.equal(r.alertFor('INVOICE_DATE').severity, 'DOUBLE_CHECK');
  assert.equal(r.alertFor('VAT_AMOUNT').severity, 'CRITICAL');
});

test('TXT exporter sanitises pipes and newlines and rounds half-up', () => {
  const c = claim({ claimId: 'C-MESSY', invoiceDate: '2026-9-5', supplierName: 'ACME | HARDWARE\nLTD', supplierTin: '103-075-404', goodsDescription: 'Tools | Nails\r\nBoxes', invoiceNumber: '4455', sdcId: 'SDC00112233', taxableAmountB: 100.005, totalTaxableBase: 100.005, vatAmount: 18.50, totalAmount: 118.505 });
  const cols = core.formatPurchaseVer11Content([c]).trimEnd().split('|');
  assert.deepEqual(cols, ['1', '103075404', 'ACME / HARDWARE LTD', 'Tools / Nails Boxes', 'SDC00112233/4455', '05/09/2026', '100,01', '18,5']);
  assert.equal(core.formatRraDecimal(NaN), '0');
  assert.equal(core.formatRraDecimal(Infinity), '0');
  assert.equal(core.formatRraDecimal(-50), '0');
  assert.equal(core.formatRraDecimal(0.004), '0');
  assert.equal(core.formatRraDecimal(9.995), '10');
});

test('batch organiser splits by count, date, week, month, amount and supplier', () => {
  const claims = [];
  for (let i = 0; i < 45; i++) {
    const day = 1 + (i % 28);
    claims.push(claim({ id: `b${String(i).padStart(3, '0')}`, claimId: `B${i}`, invoiceDate: `2026-${i < 30 ? '09' : '10'}-${String(day).padStart(2, '0')}`, supplierName: i % 3 ? 'SAWA CITI LTD' : 'SIMBA SUPERMARKET', supplierTin: i % 3 ? '103075404' : '100154892', invoiceNumber: `${1000 + i}`, sdcId: 'SDC1', totalTaxableBase: 10000, taxableAmountB: 10000, vatAmount: 1800, totalAmount: 11800, verified: true }));
  }
  const single = core.organizeBatches(claims, { splitRule: 'NONE' });
  assert.equal(single.length, 1);
  assert.equal(single[0].suggestedFileName, 'Purchase_Ver_1.1.txt');
  const byCount = core.organizeBatches(claims, { splitRule: 'BY_RECORD_COUNT', maxRecordsPerBatch: 20 });
  assert.deepEqual(byCount.map((b) => b.claims.length), [20, 20, 5]);
  assert.equal(byCount[0].suggestedFileName, 'Purchase_Ver_1.1_Part01_Records_1_20.txt');
  const byMonth = core.organizeBatches(claims, { splitRule: 'BY_MONTH' });
  assert.deepEqual(byMonth.map((b) => b.claims.length), [30, 15]);
  const byAmount = core.organizeBatches(claims, { splitRule: 'BY_MAX_TOTAL_AMOUNT', maxTotalAmountPerBatch: 100000 });
  assert.ok(byAmount.every((b) => b.totalGrossAmount <= 100000));
  assert.equal(byAmount.reduce((s, b) => s + b.claims.length, 0), 45);
  const bySupplier = core.organizeBatches(claims, { splitRule: 'BY_SUPPLIER' });
  assert.equal(bySupplier.length, 2);
  const byWeek = core.organizeBatches(claims, { splitRule: 'BY_WEEK' });
  assert.equal(byWeek.length, 7);
  assert.match(byWeek[0].title, /2026-W36 \(31 Aug – 06 Sep\)/);
  const window = core.organizeBatches(claims, { fromDate: '2026-10-01', toDate: '2026-10-31' });
  assert.equal(window[0].claims.length, 15);
});

test('ISO week matches Java Calendar with Monday start and 4-day minimum', () => {
  assert.equal(core.isoWeek('2026-09-11')[0], '2026-W37');
  assert.equal(core.isoWeek('2027-01-01')[0], '2026-W53');
  assert.equal(core.isoWeek('2024-12-30')[0], '2025-W01');
});

test('webhook URL validator', () => {
  assert.ok(core.validateWebhookUrl('https://script.google.com/macros/s/abc/exec').ok);
  assert.ok(!core.validateWebhookUrl('http://script.google.com/x').ok);
  assert.ok(!core.validateWebhookUrl('https://192.168.1.4/x').ok);
  assert.ok(!core.validateWebhookUrl('https://localhost/x').ok);
});

test('annexure CSV and Sheets payload keep the app formats', () => {
  const c = claim({ claimId: 'C1', supplierName: 'A, B', supplierTin: '103075404', totalTaxableBase: 99078, vatAmount: 13622, totalAmount: 112700, items: [{ name: 'Milk', quantity: 2 }, { name: 'Bread', quantity: 1 }], verified: true });
  const csv = core.buildAnnexureCsv([c]);
  assert.ok(csv.startsWith('﻿Claim ID,'));
  assert.ok(csv.includes('"A, B"'));
  assert.ok(csv.includes('99078.0,18.0,13622.0,112700.0'));
  assert.equal(core.buildSheetsPayload([c]).claims[0].itemsSummary, 'Milk (2.0); Bread');
});

test('new claim IDs and blank claims satisfy the Firestore rules shape', () => {
  assert.match(core.newClaimId('2026-12'), /^RRA-202612-[0-9A-F]{6}$/);
  const b = core.blankClaim({ buyerName: 'X', buyerTin: '109876543' }, new Date(2026, 11, 12));
  assert.equal(b.claimPeriod, '2026-12');
  assert.equal(b.invoiceDate, '2026-12-12');
  assert.ok(Number.isInteger(b.localCreatedAtMs));
  const a = core.applyAuto18({ ...b, taxableAmountB: 10847.46 });
  assert.equal(a.vatAmount, 1952.54);
  assert.equal(a.totalAmount, 12800);
});

// ---------- validation file import ----------

const sawa = claim({ id: 'a', supplierName: 'SAWA CITI LTD', supplierTin: '103075404', invoiceNumber: '289436', sdcId: 'SDC014000322', goodsDescription: 'Food', invoiceDate: '2026-09-11', taxableAmountB: 99078, totalTaxableBase: 99078, vatAmount: 17834.04, totalAmount: 116912.04, verified: true });
const meze = claim({ id: 'b', supplierName: 'MEZE FRESH LTD', supplierTin: '102599676', invoiceNumber: 'SDC007012143/44299/44299', sdcId: 'SDC007012143', goodsDescription: 'Food', invoiceDate: '2026-09-14', taxableAmountB: 10847.46, totalTaxableBase: 10847.46, vatAmount: 1952.54, totalAmount: 12800, verified: true, reportedToRra: true });

test('a file exported by the app reads back with no errors and the same values', () => {
  const txt = core.formatPurchaseVer11Content([sawa, meze]);
  const p = core.parsePurchaseVer11(txt, { fileName: 'Purchase_Ver_1.1.txt', today: new Date(2026, 9, 1) });
  assert.equal(p.rows.length, 2);
  assert.deepEqual(p.rows.map((r) => r.errors), [[], []]);
  assert.deepEqual(p.rows.map((r) => r.warnings), [[], []]);
  assert.deepEqual(p.fileIssues, []);
  assert.equal(p.rows[0].ebmInvoice, 'SDC014000322/289436');
  assert.equal(p.rows[0].isoDate, '2026-09-11');
  assert.equal(p.rows[1].base, 10847.46);
  assert.equal(p.stats.totalVat, 19786.58);
  assert.deepEqual(p.stats.periods, ['2026-09']);
});

test('a line turned into a claim exports to the identical line', () => {
  const txt = core.formatPurchaseVer11Content([sawa, meze]);
  const p = core.parsePurchaseVer11(txt, { today: new Date(2026, 9, 1) });
  const back = p.rows.map((r) => core.claimFromAnnexRow(r, { buyerName: 'Apex', buyerTin: '109876543' }));
  assert.equal(core.formatPurchaseVer11Content(back), txt);
  assert.equal(back[0].sdcId, 'SDC014000322');
  assert.equal(back[0].claimPeriod, '2026-09');
  assert.equal(back[0].sourceType, 'MANUAL');
  assert.equal(back[0].verified, true);
  assert.equal(back[1].totalAmount, 12800);
});

test('reconcile sorts lines into reported, not reported, needs approval and not in register', () => {
  const pending = claim({ id: 'c', supplierName: 'SIMBA', supplierTin: '100154892', invoiceNumber: '0045', sdcId: 'SDC00084512', invoiceDate: '2026-09-02', taxableAmountB: 50000, totalTaxableBase: 50000, vatAmount: 9000, totalAmount: 59000 });
  const extra = claim({ id: 'd', supplierName: 'TOTAL', supplierTin: '100789012', invoiceNumber: '771204', sdcId: 'SDC00220011', invoiceDate: '2026-09-20', taxableAmountB: 100, totalTaxableBase: 100, vatAmount: 18, totalAmount: 118, verified: true });
  const txt = core.formatPurchaseVer11Content([sawa, meze, pending]) +
    '4|100456789|MTN RWANDACELL PLC|Airtime|SDC00990011/55021|01/09/2026|8474,58|1525,42\r\n' +
    '5|10307|Unknown|Goods|X1|01/09/2026|100|18\r\n';
  const p = core.parsePurchaseVer11(txt, { today: new Date(2026, 9, 1) });
  const r = core.reconcileAnnex(p, [sawa, meze, pending, extra]);
  assert.deepEqual(r.rows.map((x) => x.status), ['RECORDED', 'REPORTED', 'PENDING', 'MISSING', 'INVALID']);
  assert.equal(r.rows[0].match.id, 'a');
  assert.equal(r.counts.MISSING, 1);
  assert.deepEqual(r.registerOnly.map((c) => c.id), ['d']);
});

test('reconcile flags amounts that differ from the register', () => {
  const txt = '1|103075404|SAWA CITI LTD|Food|SDC014000322/289436|11/09/2026|99000|17820\r\n';
  const r = core.reconcileAnnex(core.parsePurchaseVer11(txt, { today: new Date(2026, 9, 1) }), [sawa]);
  assert.equal(r.rows[0].status, 'RECORDED');
  assert.equal(r.rows[0].amountDiff, true);
  assert.equal(r.counts.amountDiff, 1);
});

test('line checks catch what RRA would reject', () => {
  const txt = [
    '1|103075404|SAWA|Food|SDC1/1|11/09/2026|1000|180',          // fine
    '2|10307540|SAWA|Food|SDC1/2|11/09/2026|1000|180',           // short TIN
    '3|103075404|SAWA|Food|SDC1/3|2026-09-11|1000|180',          // ISO date
    '4|103075404|SAWA|Food|SDC1/4|31/02/2026|1000|180',          // impossible date
    '5|103075404|SAWA|Food|SDC1/5|11/09/2026|1000.50|180,09',    // dot decimal (warning, as on the phone)
    '6|103075404|SAWA|Food|SDC1/6|11/09/2026|1000',              // 7 columns
    '7|103075404||Food||11/09/2026|1000|180',                    // empty name and invoice
    '8|103075404|SAWA|Food|SDC1/1|11/09/2026|1000|180',          // duplicate of line 1
    '9|103075404|SAWA|Food|SDC1/9|11/09/2026|1000|100',          // VAT not 18% (warning)
    'x|103075404|SAWA||SDC1/10|11/09/2026|0|0',                  // serial, zero amount, empty goods
    '12|103075404|SAWA|Food|SDC1/11|11/09/2026|1 000|180|'       // thousands separator (warning), trailing pipe ok
  ].join('\r\n') + '\r\n';
  const rows = core.parsePurchaseVer11(txt, { today: new Date(2026, 9, 1) }).rows;
  const err = (i) => rows[i].errors.join(' / ');
  assert.equal(rows.length, 11);
  assert.equal(err(0), '');
  assert.match(err(1), /9 digits/);
  assert.match(err(2), /dd\/mm\/yyyy/);
  assert.match(err(3), /real date/);
  assert.equal(err(4), '');
  assert.match(rows[4].warnings.join(), /dot for decimals/);
  assert.equal(rows[4].base, 1000.5);
  assert.match(err(5), /7 columns/);
  assert.match(err(6), /name is empty.*invoice number is empty/);
  assert.match(err(7), /as line 1/);
  assert.equal(err(8), '');
  assert.match(rows[8].warnings.join(), /not 18%/);
  assert.match(err(9), /Serial number.*must be above 0/);
  assert.match(rows[9].warnings.join(), /Nature of goods/);
  assert.equal(err(10), '');
  assert.match(rows[10].warnings.join(), /thousands separators.*|out of order/);
  assert.equal(rows[10].base, 1000);
});

test('file checks: BOM, LF endings, header row, empty file and Windows-1252 text', () => {
  const bytes = new TextEncoder().encode('﻿S/N|TIN|Supplier|Goods|Invoice|Date|Amount|VAT\n1|103075404|SAWA|Food|SDC1/1|11/09/2026|1000|180\n');
  const d = core.decodeTextFile(bytes);
  assert.equal(d.hadBom, true);
  const p = core.parsePurchaseVer11(d.text, { ...d, fileName: 'march.txt', today: new Date(2026, 9, 1) });
  const msgs = p.fileIssues.map((i) => i.message).join(' | ');
  assert.match(msgs, /byte-order mark/);
  assert.match(msgs, /LF only/);
  assert.match(msgs, /header row/);
  assert.match(msgs, /march\.txt/);
  assert.equal(p.rows.length, 1);
  assert.deepEqual(p.rows[0].errors, []);
  assert.match(core.parsePurchaseVer11('\r\n\r\n').fileIssues[0].message, /no invoice lines/);
  const cp = core.decodeTextFile(new Uint8Array([0x31, 0x7C, 0x43, 0x41, 0x46, 0xC9]));  // "1|CAFÉ" in Windows-1252
  assert.equal(cp.encoding, 'Windows-1252');
  assert.equal(cp.text, '1|CAFÉ');
});

test('phone parity: the EBM-App TxtValidationImporter test file gives the same counts', () => {
  const ready = claim({ id: '101', claimId: 'RRA-202609-0101', claimPeriod: '2026-09', invoiceDate: '2026-09-11', supplierName: 'SAWA CITI LTD', supplierTin: '103075404', customerName: 'Apex Enterprises Ltd', customerTin: '109876543', invoiceNumber: '289436', sdcId: 'SDC014000322', taxableAmountB: 100000, totalTaxableBase: 100000, vatAmount: 18000, totalAmount: 118000, verified: true });
  const reported = { ...ready, id: '102', claimId: 'RRA-202609-0102', invoiceNumber: '289437', reportedToRra: true };
  const txt = '﻿' + [
    'SN|Supplier TIN|Supplier Name|Nature of Goods|EBM Invoice|Date|Value Excl VAT|VAT Amount',
    '1|103075404|SAWA CITI LTD|Office Supplies|SDC014000322/289436|11/09/2026|100000|18000',
    '2|103075404|SAWA CITI LTD|Groceries|SDC014000322/289437|11/09/2026|100000|18000',
    '3|100154892|SIMBA SUPERMARKET|Catering|SDC00084512/0045|15/09/2026|10847,46|1952,54',
    '4|100154892|SIMBA SUPERMARKET|Catering|SDC00084512/0045|15/09/2026|10847,46|1952,54',
    '5|12345|BAD TIN SHOP|Tools|SDC000999/0001|99/99/2026|50000|9000',
    '6|100154892|SIMBA SUPERMARKET|Supplies|SDC00084512/0099|16/09/2026|50000|9000|REJECTED - Invalid EBM'
  ].join('\n');
  const p = core.parsePurchaseVer11(txt, { today: new Date(2026, 9, 1) });
  assert.equal(p.rows.length, 6);
  assert.match(p.fileIssues.map((i) => i.message).join(), /header row/);
  const r = core.reconcileAnnex(p, [ready, reported]);
  assert.equal(r.counts.RECORDED, 1);
  assert.equal(r.rows.find((x) => x.status === 'RECORDED').match.id, '101');
  assert.equal(r.counts.REPORTED, 1);
  assert.equal(r.counts.MISSING, 1);
  assert.equal(r.counts.INVALID, 3);
  assert.match(p.rows[5].errors.join(), /Validation file flagged: REJECTED - Invalid EBM/);
  const row = r.rows.find((x) => x.status === 'MISSING');
  const c = core.claimFromAnnexRow(row, { buyerName: 'Apex Enterprises Ltd', buyerTin: '109876543' });
  assert.equal(c.supplierTin, '100154892');
  assert.equal(c.sdcId, 'SDC00084512');
  assert.equal(c.invoiceDate, '2026-09-15');
  assert.equal(c.claimPeriod, '2026-09');
  assert.equal(c.totalAmount, 12800);
});

test('a positive status column is kept as a note, not an error', () => {
  const p = core.parsePurchaseVer11('1|103075404|SAWA|Food|SDC1/1|11/09/2026|1000|180|ACCEPTED\r\n', { today: new Date(2026, 9, 1) });
  assert.deepEqual(p.rows[0].errors, []);
  assert.equal(p.rows[0].note, 'ACCEPTED');
});

// ---------- Gemini QA (ports of the EBM-App RraVatQaSkill tests) ----------

const h1 = claim({ id: '201', claimId: 'RRA-202608-0001', claimPeriod: '2026-08', invoiceDate: '2026-08-10', supplierName: 'SAWA CITI LTD', supplierTin: '103075404', customerName: 'Apex Enterprises Ltd', customerTin: '109876543', goodsDescription: 'Office Supplies', invoiceNumber: '289100', sdcId: 'SDC014000322', taxableAmountB: 100000, totalTaxableBase: 100000, vatAmount: 18000, totalAmount: 118000, verified: true });
const h2 = { ...h1, id: '202', claimId: 'RRA-202608-0002', invoiceDate: '2026-08-22', invoiceNumber: '289250', taxableAmountB: 200000, totalTaxableBase: 200000, vatAmount: 36000, totalAmount: 236000 };
const cand = { ...h1, id: '203', claimId: 'RRA-202609-0003', claimPeriod: '2026-09', invoiceDate: '2026-09-05', supplierName: 'SAWA ClTI LTD', invoiceNumber: '289400', taxableAmountB: 150000, totalTaxableBase: 150000, vatAmount: 25000, totalAmount: 175000, verified: false };

test('QA skill builds supplier baselines and both prompts (phone test)', () => {
  const b = core.buildHistoricalBaselines([h1, h2]);
  assert.equal(b.length, 1);
  assert.equal(b[0].tin, '103075404');
  assert.equal(b[0].canonicalName, 'SAWA CITI LTD');
  assert.equal(b[0].invoiceCount, 2);
  assert.equal(b[0].avgBaseRwf, 150000);
  assert.ok(b[0].knownSdcPrefixes.includes('SDC014000322'));

  const single = core.buildSingleScanPrompt({ target: cand, localQa: core.analyzeQa(cand, '109876543'), history: [h1, h2, cand], buyerTin: '109876543', buyerName: 'Apex Enterprises Ltd' });
  for (const s of [core.QA_SKILL_VERSION, 'SAWA CITI LTD', '103075404', 'SDC014000322']) assert.ok(single.includes(s), s);
  const data = JSON.parse(single.split('DATA TO AUDIT:\n')[1]);
  assert.equal(data.review_scope, 'SINGLE_SCAN');
  assert.equal(data.target_invoice.claim_id, 'RRA-202609-0003');
  assert.equal(data.target_invoice.ebm_combined, 'SDC014000322/289400');
  assert.equal(data.related_previous_invoices.length, 2, 'the target itself is left out of history');
  assert.ok(data.automated_precheck_alerts.some((a) => a.field === 'VAT_AMOUNT'));

  const list = core.buildInvoiceListPrompt({ targets: [cand, h2], scopeLabel: 'Needs Review (2)', history: [h1, h2, cand], buyerTin: '109876543', buyerName: 'Apex Enterprises Ltd' });
  for (const s of ['Needs Review (2)', 'RRA-202609-0003', 'historical_supplier_baselines']) assert.ok(list.includes(s), s);
  const ld = JSON.parse(list.split('DATA TO AUDIT:\n')[1]);
  assert.equal(ld.total_in_list, 2);
  assert.match(ld.invoices_to_audit[0].precheck_flags.join(), /Total TAX B/);
});

test('QA skill reads the JSON answer and applies suggestions safely (phone test)', () => {
  const raw = '```json\n' + JSON.stringify({
    verdict: 'NEEDS_REVIEW', readiness_score: 74, summary: '18% VAT math differs by 2,000 RWF and supplier name has an OCR typo vs prior verified records.',
    rra_standard_notes: ['RRA Purchase_Ver_1.1.txt requires VAT = 18% of Tax B value.', 'Supplier TIN 103075404 previously verified as SAWA CITI LTD.'],
    findings: [
      { severity: 'SUGGESTION', category: 'HISTORICAL_MISMATCH', claim_id: 'RRA-202609-0003', supplier_label: 'SAWA ClTI LTD', field: 'supplier_name', title: 'Normalize supplier name to prior verified spelling', explanation: 'Prior verified invoices for TIN 103075404 use SAWA CITI LTD.', current_value: 'SAWA ClTI LTD', suggested_value: 'SAWA CITI LTD', basis: 'Historical supplier baseline (2 verified invoices)' },
      { severity: 'CRITICAL', category: 'MATH_VAT', claim_id: 'RRA-202609-0003', supplier_label: 'SAWA ClTI LTD', field: 'vat_amount', title: 'VAT does not equal 18% of taxable base', explanation: '18% of 150,000 RWF is 27,000 RWF, not 25,000 RWF.', current_value: '25000', suggested_value: '27000', basis: 'RRA VAT Law No. 049/2023 (18% standard rate)' }
    ]
  }, null, 2) + '\n```';
  const a = core.parseQaAssessment(raw, { scope: 'SINGLE_SCAN', scopeTitle: 'SAWA ClTI LTD', reviewedCount: 1, historicalCountUsed: 2, modelUsed: 'gemini-2.5-flash' });
  assert.equal(a.verdict, 'NEEDS_REVIEW');
  assert.equal(a.readinessScore, 74);
  assert.equal(a.findings.length, 2);
  assert.equal(a.findings[0].severity, 'CRITICAL');
  assert.equal(a.findings[0].field, 'vat_amount');
  assert.ok(a.findings[0].actionable);
  assert.equal(a.findings[1].severity, 'SUGGESTION');
  assert.ok(a.findings[1].actionable);
  assert.equal(a.notes.length, 2);

  const base = { ...cand, id: '300' };
  const named = core.applyQaSuggestion(base, 'supplier_name', 'SAWA CITI LTD');
  assert.equal(named.supplierName, 'SAWA CITI LTD');
  const vat = core.applyQaSuggestion(named, 'vat_amount', '27000');
  assert.equal(vat.vatAmount, 27000);
  assert.equal(vat.totalAmount, 177000);
  const ebm = core.applyQaSuggestion(vat, 'invoice_number', 'SDC099000111/554321');
  assert.equal(ebm.sdcId, 'SDC099000111');
  assert.equal(ebm.invoiceNumber, '554321');
  const dated = core.applyQaSuggestion(ebm, 'invoice_date', '14/10/2026');
  assert.equal(dated.invoiceDate, '2026-10-14');
  assert.equal(dated.claimPeriod, '2026-10');
  assert.equal(base.supplierName, 'SAWA ClTI LTD', 'the original claim is not changed');
});

test('QA answers: bad JSON, odd values, field names and taxable-base suggestions', () => {
  assert.throws(() => core.parseQaAssessment('not json at all'), /unreadable QA format/);
  const a = core.parseQaAssessment('Here you go: {"verdict":"ready","readiness_score":"140","findings":[{"severity":"medium","category":"ocr","field":"TIN","title":"","explanation":"TIN looks short","suggested_value":"1030754040"},{"title":"","explanation":""},{"severity":"x","field":"notes","title":"General tip","suggested_value":"x"}]} thanks');
  assert.equal(a.verdict, 'PASS');
  assert.equal(a.readinessScore, 100);
  assert.equal(a.findings.length, 2);
  assert.equal(a.findings[0].severity, 'WARNING');
  assert.equal(a.findings[0].category, 'OCR_ERROR');
  assert.equal(a.findings[0].field, 'supplier_tin');
  assert.equal(a.findings[0].title, 'Check supplier tin');
  assert.equal(a.findings[1].actionable, false, 'general findings never apply');
  assert.match(a.summary, /Completed RRA VAT QA review/);
  assert.equal(core.applyQaSuggestion(h1, 'supplier_tin', '1030754040').supplierTin, '103075404');
  const tb = core.applyQaSuggestion({ ...h1, taxableAmountA: 500 }, 'taxable_base', '150000');
  assert.deepEqual([tb.taxableAmountB, tb.totalTaxableBase, tb.vatAmount, tb.totalAmount], [150000, 150500, 27000, 177500]);
  assert.equal(core.applyQaSuggestion(h1, 'invoice_date', '31/13/2026'), null);
  assert.equal(core.applyQaSuggestion(h1, 'vat_amount', 'abc'), null);
  assert.equal(core.applyQaSuggestion(h1, 'general', 'x'), null);
  assert.equal(core.parseLooseRraNumber('10,847.46'), 10847.46);
  assert.equal(core.parseLooseRraNumber('10847,46'), 10847.46);
  assert.equal(core.parseLooseRraNumber('99,078'), 99078);
  assert.equal(core.parseLooseRraNumber('RWF 1 200'), 1200);
  assert.match(core.geminiErrorMessage(400, '{"error":{"message":"API key not valid. Please pass a valid API key."}}'), /Invalid Gemini API key/);
  assert.match(core.geminiErrorMessage(429, ''), /rate limit/);
  assert.match(core.geminiErrorMessage(500, '{"error":{"message":"Internal"}}'), /\(500\): Internal/);
  const body = core.buildQaRequestBody('hi');
  assert.equal(body.systemInstruction.parts[0].text, core.QA_SYSTEM_RUBRIC);
  assert.equal(body.generationConfig.responseMimeType, 'application/json');
  assert.equal(core.extractCandidateText({ candidates: [{ content: { parts: [{ text: '{"a"' }, { text: ':1}' }] } }] }), '{"a":1}');
});

// ---------- goods summary and merchant search (EBM-App commit 5fde371) ----------

test('goods summary sanitizer and nature of goods use generic categories, not item names (phone test)', () => {
  assert.equal(core.sanitizeGoodsSummary('"Summary: Groceries & Cleaning Supplies."'), 'Groceries & Cleaning Supplies');
  assert.equal(core.sanitizeGoodsSummary('```Nature of goods: Hardware, Paint | Electrical\n```'), 'Hardware, Paint / Electrical');
  const long = core.sanitizeGoodsSummary('Groceries, Beverages, Household Cleaning Supplies, Office Stationery & Personal Toiletries');
  assert.ok(long.length <= 65);
  assert.ok(!long.endsWith(','));
  assert.ok(!long.includes('|'));
  assert.equal(core.sanitizeGoodsSummary('  \n '), '');
  assert.equal(core.sanitizeGoodsSummary('```json\n"categories: Fuel"\n```'), 'Fuel');

  const c = claim({ supplierName: 'SIMBA SUPERMARKET', goodsDescription: 'Groceries, Cleaning & Stationery', category: 'Local Goods / Services',
    items: [{ name: 'INYANGE MILK 1L', quantity: 2, totalPrice: 3000 }, { name: 'OMO DETERGENT 500G', quantity: 1, totalPrice: 4500 }] });
  assert.equal(core.resolveNatureOfGoods(c), 'Groceries, Cleaning & Stationery');
  const blank = { ...c, goodsDescription: '', category: 'Operating & Admin Expenses' };
  assert.equal(core.resolveNatureOfGoods(blank), 'Operating & Admin Expenses', 'no longer falls back to the first item');
  assert.equal(core.resolveNatureOfGoods({ ...blank, category: '' }), 'Local Goods');
});

test('goods summary prompt and request match the phone', () => {
  const p = core.buildGoodsSummaryPrompt({ supplierName: 'SIMBA', itemNames: [' MILK ', '', 'SOAP'], currentDescription: 'Food' });
  assert.match(p, /^Summarize ALL purchased items/);
  assert.match(p, /Supplier: SIMBA\nLine items \(2\):\n- MILK\n- SOAP$/);
  assert.ok(!p.includes('Current description'), 'only used when there are no items');
  assert.match(core.buildGoodsSummaryPrompt({ currentDescription: 'Food' }), /Current description: Food$/);
  const flash = core.buildGoodsSummaryRequest('x', 'gemini-2.5-flash', { data: 'AAAA', mimeType: 'image/png' });
  assert.deepEqual(flash.generationConfig, { temperature: 0.1, maxOutputTokens: 1024, thinkingConfig: { thinkingBudget: 0 } });
  assert.deepEqual(flash.contents[0].parts[1], { inlineData: { mimeType: 'image/png', data: 'AAAA' } });
  const pro = core.buildGoodsSummaryRequest('x', 'gemini-2.5-pro');
  assert.equal(pro.generationConfig.thinkingConfig, undefined);
  assert.equal(pro.contents[0].parts.length, 1);
  assert.equal(core.buildQaRequestBody('x').generationConfig.maxOutputTokens, 8192);
  assert.equal(core.extractCandidateText({ candidates: [{ content: { parts: [{ text: 'thinking…', thought: true }, { text: 'Groceries' }] } }] }), 'Groceries');
  assert.match(core.QA_SYSTEM_RUBRIC, /very short generic categorical summary \(2-6 words max\)/);
});

test('merchant directory joins saved suppliers, receipts and codes, and search ranks like the phone', () => {
  const dir = core.buildMerchantDirectory(
    [{ tin: '103075404', name: 'SAWA CITI LTD', category: 'Groceries', usageCount: 5, lastUsedAt: 10 }, { tin: '100154892', name: 'SIMBA SUPERMARKET', usageCount: 5, lastUsedAt: 20 }],
    [claim({ supplierTin: '103075404', supplierName: 'Sawa typo' }), claim({ supplierTin: '102599676', supplierName: 'MEZE FRESH LTD', createdAtMs: 5 }), claim({ supplierTin: '12345', supplierName: 'Short TIN' })],
    [{ supplierTin: '108000111', supplierName: 'MOCHA CAFE', code: '849201', generatedAtMs: 7 }]
  );
  assert.deepEqual(dir.map((s) => s.name), ['SIMBA SUPERMARKET', 'SAWA CITI LTD', 'MOCHA CAFE', 'MEZE FRESH LTD']);
  assert.deepEqual(core.filterMerchants(dir, 'mocha').map((s) => s.tin), ['108000111']);
  assert.deepEqual(core.filterMerchants(dir, 'S').map((s) => s.name).slice(0, 2), ['SAWA CITI LTD', 'SIMBA SUPERMARKET']);
  assert.deepEqual(core.filterMerchants(dir, 'ltd fresh').map((s) => s.name), ['MEZE FRESH LTD']);
  assert.deepEqual(core.filterMerchants(dir, 'grocer').map((s) => s.name), ['SAWA CITI LTD']);
  assert.deepEqual(core.filterMerchants(dir, '1030').map((s) => s.name), ['SAWA CITI LTD']);
  assert.equal(core.filterPurchaseCodes([{ supplierName: 'MOCHA CAFE', supplierTin: '108000111', code: '849201' }, { supplierName: 'SIMBA', supplierTin: '1', code: '1' }], '8492').length, 1);
  assert.deepEqual(core.merchantQueryToForm('103 075 404'), { tin: '103075404' });
  assert.deepEqual(core.merchantQueryToForm('Mocha 2'), { name: 'Mocha 2' });
});

// ---- phone commits 0eedec3 and 3c095af -------------------------------------------------------

const mixed = (o = {}) => claim({ id: 'm1', claimId: 'RRA-MIXED-001', claimPeriod: '2026-09', invoiceDate: '2026-09-18', supplierName: 'SAWA CITI SUPERMARKET LTD', supplierTin: '100154892', customerName: 'Apex Solutions Ltd', customerTin: '109876543', invoiceNumber: '123456/123478', sdcId: 'SDC00100045', goodsDescription: 'Office Groceries & Supplies', taxableAmountA: 20000, taxableAmountB: 10000, totalTaxableBase: 30000, vatAmount: 1800, totalAmount: 31800, ...o });

test('mixed bill: VAT is 18% of Tax Class B only, never of the grand total (phone test)', () => {
  const ref = new Date(2026, 8, 20, 12);
  const ok = core.analyzeQa(mixed(), '109876543', ref);
  for (const f of ['VAT_AMOUNT', 'TAXABLE_A', 'TOTAL_AMOUNT', 'INVOICE_NUMBER']) assert.equal(ok.alertFor(f), null, f);
  const noA = core.analyzeQa(mixed({ taxableAmountA: 0, totalTaxableBase: 10000 }), '109876543', ref);
  assert.ok(noA.alertFor('TAXABLE_A'), 'asks for Total A-EX');
  assert.equal(noA.alertFor('VAT_AMOUNT'), null, 'does not ask for 18% of the grand total');

  const map = core.claimToQaMap(mixed());
  assert.equal(map.total_a_ex_exempt, 20000);
  assert.equal(map.taxable_amount_b_excl_vat, 10000);
  assert.equal(map.total_b_18_incl_vat, 11800);
  assert.equal(map.total_tax_b_vat_18, 1800);
  assert.equal(map.total_tax, 1800);
  assert.equal(map.total_bill_amount, 31800);

  const fixed = core.applyQaSuggestion(mixed({ taxableAmountA: 0, totalTaxableBase: 10000 }), 'taxable_amount_a', '20000');
  assert.equal(fixed.taxableAmountA, 20000);
  assert.equal(fixed.totalTaxableBase, 30000);
  assert.equal(fixed.totalAmount, 31800);
  assert.equal(core.normalizeQaField('total_a_ex'), 'taxable_amount_a');
  assert.equal(core.normalizeQaField('total_tax_b'), 'vat_amount');
});

test('QA suggests splitting A-EX and Tax B instead of VAT on the grand total (phone test)', () => {
  const bad = mixed({ taxableAmountA: 0, taxableAmountB: 30000, totalTaxableBase: 30000, vatAmount: 1800, totalAmount: 31800 });
  const a = core.analyzeQa(bad, '109876543', new Date(2026, 8, 20, 12)).alertFor('VAT_AMOUNT');
  assert.equal(a.shortBadge, 'Split A-EX/B');
  assert.match(a.message, /Total A-EX/);
  assert.match(a.message, /10000/);
  assert.match(a.message, /20000/);
});

test('SDC receipt number is digits/digits without trailing letters (phone test)', () => {
  assert.equal(core.sanitizeSdcReceiptNumberPair('123456/123478 NS'), '123456/123478');
  assert.equal(core.sanitizeSdcReceiptNumberPair('SDC001/123456/123478CS'), '123456/123478');
  assert.equal(core.sanitizeSdcReceiptNumberPair('88421 NR'), '');
  const ref = new Date(2026, 8, 20, 12);
  assert.equal(core.analyzeQa(mixed({ invoiceNumber: '123456/123478 NS' }), '109876543', ref).alertFor('INVOICE_NUMBER').shortBadge, 'Strip letters');
  assert.equal(core.analyzeQa(mixed({ invoiceNumber: 'POS-998' }), '109876543', ref).alertFor('INVOICE_NUMBER').shortBadge, 'Use SDC #/#');
  assert.equal(core.analyzeQa(mixed({ invoiceNumber: '', sdcId: '' }), '109876543', ref).alertFor('INVOICE_NUMBER').shortBadge, 'Missing SDC #');
  assert.equal(core.applyQaSuggestion(mixed(), 'invoice_number', '999/1000 NR').invoiceNumber, '999/1000');
});

test('TIN database cross-checks TIN and company name (phone test)', () => {
  const dir = core.buildTinDirectory([{ tin: '100154892', name: 'SIMBA SUPERMARKET LTD' }, { tin: '102334455', name: 'KIGALI OFFICE DEPOT LTD' }]);
  const ok = core.verifyTinAgainstDirectory('100154892', 'SIMBA SUPERMARKET', dir);
  assert.equal(ok.outcome, 'VERIFIED_MATCH');
  const wrongName = core.verifyTinAgainstDirectory('100154892', 'NAIVAS HARDWARE RWANDA', dir);
  assert.equal(wrongName.outcome, 'NAME_MISMATCH_FOR_TIN');
  assert.equal(wrongName.matchedEntry.canonicalName, 'SIMBA SUPERMARKET LTD');
  const wrongTin = core.verifyTinAgainstDirectory('109999888', 'KIGALI OFFICE DEPOT LTD', dir);
  assert.equal(wrongTin.outcome, 'TIN_MISMATCH_FOR_NAME');
  assert.equal(wrongTin.matchedEntry.tin, '102334455');
  assert.equal(core.verifyTinAgainstDirectory('111222333', 'Brand New Trader', dir).outcome, 'NEW_SUPPLIER');

  const ref = new Date(2026, 8, 20, 12);
  const ctx = { knownSuppliers: [{ tin: '100154892', name: 'SIMBA SUPERMARKET LTD' }] };
  assert.equal(core.analyzeQa(mixed({ supplierName: 'NAIVAS HARDWARE RWANDA' }), '109876543', ref, ctx).alertFor('SUPPLIER_NAME').shortBadge, 'Name ≠ TIN DB');
  assert.equal(core.analyzeQa(mixed({ supplierName: '' }), '109876543', ref, ctx).alertFor('SUPPLIER_NAME').severity, 'CRITICAL');
});

test('the same TIN keeps its SDC ID; a change is flagged (phone test)', () => {
  const ref = new Date(2026, 8, 20, 12);
  const old = mixed({ id: 'old', claimId: 'RRA-OLD', verified: true, invoiceNumber: '111/112' });
  assert.equal(core.analyzeQa(mixed({ invoiceNumber: '123456/123478' }), '109876543', ref, { knownClaims: [old] }).alertFor('SDC_ID'), null);
  const changed = core.analyzeQa(mixed({ sdcId: 'SDC99999999' }), '109876543', ref, { knownClaims: [old] }).alertFor('SDC_ID');
  assert.equal(changed.shortBadge, 'SDC changed');
  const otherTin = mixed({ id: 'o2', claimId: 'RRA-O2', supplierTin: '103075404', sdcId: 'SDC77777777', verified: true });
  const clash = core.analyzeQa(mixed({ sdcId: 'SDC77777777' }), '109876543', ref, { knownClaims: [otherTin] }).alertFor('SDC_ID');
  assert.equal(clash.shortBadge, 'SDC ≠ TIN history');
  assert.equal(clash.severity, 'CRITICAL');
});

test('an SDC ID alone is not an invoice: repeat purchases are not duplicates (phone test)', () => {
  const a = mixed({ id: 'a', claimId: 'A', invoiceNumber: '', sdcId: 'SDC00100045', totalAmount: 5000, vatAmount: 100 });
  const b = mixed({ id: 'b', claimId: 'B', invoiceNumber: '', sdcId: 'SDC00100045', totalAmount: 9000, vatAmount: 200 });
  assert.equal(core.findDuplicate(b, [a]), null);
  const c = mixed({ id: 'c', claimId: 'C', invoiceNumber: '555/556', sdcId: 'SDC00100045' });
  const d = mixed({ id: 'd', claimId: 'D', invoiceNumber: '555/556', sdcId: 'SDC00100045' });
  assert.ok(core.findDuplicate(d, [c]), 'same receipt number is still a duplicate');
  const e = mixed({ id: 'e', claimId: 'E', invoiceNumber: '777/778', sdcId: 'SDC00100045' });
  assert.equal(core.findDuplicate(e, [c]), null, 'same TIN and SDC, different receipt');
});

test('phone number for the MyRRA form drops the Rwanda prefix (phone test)', () => {
  const f = core.formatPhoneForOnlinePurchaseCode;
  assert.equal(f('+250788123456'), '788123456');
  assert.equal(f('+250 788 123 456'), '788123456');
  assert.equal(f('+2500788123456'), '0788123456');
  assert.equal(f('00250788123456'), '788123456');
  assert.equal(f('250788123456'), '788123456');
  assert.equal(f('0788123456'), '0788123456');
  assert.equal(f('788123456'), '788123456');
  assert.equal(f('   '), '');
});

test('Gemini model list, live list and thinking rules (phone commit 0eedec3)', () => {
  assert.equal(core.GEMINI_MODEL_OPTIONS.length, 12);
  assert.equal(core.GEMINI_MODELS[0][1], 'Gemini 2.5 Flash (Balanced)');
  assert.equal(core.QA_SKILL_VERSION, 'RRA-VAT-QA-v1.1');
  assert.ok(core.supportsZeroThinkingBudget('gemini-2.5-flash'));
  assert.ok(core.supportsZeroThinkingBudget('gemini-2.5-flash-lite'));
  assert.ok(!core.supportsZeroThinkingBudget('gemini-2.5-pro'));
  assert.ok(!core.supportsZeroThinkingBudget('gemini-3-flash-preview'));
  assert.deepEqual(core.thinkingOffFor('gemini-3.1-pro-preview'), {});
  const live = core.parseAvailableModels({ models: [
    { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-embedding-001', supportedGenerationMethods: ['embedContent'] },
    { name: 'models/gemini-2.5-flash-image', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-9-pro-exp', displayName: 'Gemini 9 Pro Exp', description: 'Brand new', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/text-bison', supportedGenerationMethods: ['generateContent'] }
  ] });
  assert.deepEqual(live.map((m) => m.id), ['gemini-2.5-flash', 'gemini-9-pro-exp']);
  assert.equal(live[0].tierTag, 'Balanced');
  assert.equal(live[1].tierTag, 'Pro • API');
});

test('QA rubric is the phone v1.1 text with the A-EX field', () => {
  assert.equal(core.QA_SKILL_VERSION, 'RRA-VAT-QA-v1.1');
  assert.match(core.QA_SYSTEM_RUBRIC, /RRA-VAT-QA-v1\.1/);
  assert.match(core.QA_SYSTEM_RUBRIC, /TOTAL A-EX/i);
  assert.ok(core.QA_APPLICABLE_FIELDS.has('taxable_amount_a'));
});

test('mixed-bill helpers: fillExemptA, splitMixedBill, applyAuto18', () => {
  const base = { taxableAmountA: 0, taxableAmountB: 0, taxableAmountC: 0, taxableAmountD: 0, vatAmount: 0, totalAmount: 11800, nonVatAmount: 0 };
  const split = core.splitMixedBill({ ...base, taxableAmountB: 10000, vatAmount: 1800, totalAmount: 11800 });
  assert.equal(split.vatAmount, 1800);
  const filled = core.fillExemptA({ ...base, taxableAmountB: 10000, vatAmount: 1800, totalAmount: 15000 });
  assert.equal(filled.taxableAmountA, 3200);
  const auto = core.applyAuto18({ ...base, taxableAmountA: 3000, taxableAmountB: 10000, totalAmount: 14800 });
  assert.equal(auto.vatAmount, 1800);
  assert.equal(auto.totalAmount, 14800);
});
