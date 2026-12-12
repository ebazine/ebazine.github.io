// vat-core.js — RRA VAT Scanner filing logic, ported from the EBM-App Android code
// (CsvExporter, DuplicateInvoiceDetector, ReceiptQaAnalyzer, RraValidator,
// RraTxtBatchOrganizer, SmsReaderHelper, GoogleSheetsSyncService).
// Pure functions, no DOM, no network: the same module runs in the browser and in node tests.
// Claims use the Firestore field names (verified, reportedToRra, items[]).
// Author: Elies Bazine

export const OFFICIAL_RRA_TXT_FILENAME = 'Purchase_Ver_1.1.txt';
export const DEFAULT_RRA_PORTAL_URL = 'https://myrra.rra.gov.rw/main/service/indexPurchaseInitiation';

export const CATEGORIES = [
  'Local Goods / Services',
  'Capital Assets / Machinery',
  'Raw Materials / Inventory',
  'Operating & Admin Expenses',
  'Utilities & Telecom',
  'Imported Supplies'
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// ---------- small helpers ----------

export const digits = (s) => String(s ?? '').replace(/\D/g, '');
const str = (s) => (s == null ? '' : String(s));
const num = (n) => (typeof n === 'number' && isFinite(n) ? n : Number(n) || 0);
const pad2 = (n) => String(n).padStart(2, '0');

/** Mirrors Kotlin Double.toString() for values a receipt can hold (99078.0, 10847.46). */
export function kotlinDouble(value) {
  const v = num(value);
  if (Number.isInteger(v) && Math.abs(v) < 1e7) return v.toFixed(1);
  return String(v);
}

/** Round a number half-up to `scale` decimals using its shortest decimal form, like BigDecimal.valueOf. */
function roundHalfUpString(value, scale) {
  let s = String(value);
  if (/e/i.test(s)) s = value.toFixed(12);
  const neg = s.startsWith('-');
  if (neg) s = s.slice(1);
  let [intPart, frac = ''] = s.split('.');
  if (frac.length <= scale) return (neg ? '-' : '') + intPart + (frac ? '.' + frac : '');
  const keep = frac.slice(0, scale);
  const roundUp = Number(frac[scale]) >= 5;
  let digitsArr = (intPart + keep).split('').map(Number);
  if (roundUp) {
    let i = digitsArr.length - 1;
    while (i >= 0) {
      if (digitsArr[i] === 9) { digitsArr[i] = 0; i--; } else { digitsArr[i]++; break; }
    }
    if (i < 0) digitsArr.unshift(1);
  }
  const joined = digitsArr.join('');
  const ip = joined.slice(0, joined.length - scale) || '0';
  const fp = joined.slice(joined.length - scale);
  return (neg ? '-' : '') + ip + (scale > 0 ? '.' + fp : '');
}

/** RRA comma-decimal notation: 99078 -> "99078", 10847.46 -> "10847,46", 139833.90 -> "139833,9". */
export function formatRraDecimal(value) {
  const v = typeof value === 'number' ? value : Number(value);
  if (!isFinite(v) || isNaN(v) || v < 0) return '0';
  let s = roundHalfUpString(v, 2);
  if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
  if (Number(s) === 0) return '0';
  return s.replace('.', ',');
}

/** YYYY-MM-DD (or dd/MM/yyyy) -> dd/MM/yyyy. */
export function formatRraDate(rawDate) {
  const t = str(rawDate).trim();
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(t)) return t;
  const m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${pad2(m[3])}/${pad2(m[2])}/${m[1]}`;
  return t;
}

export function derivePeriodFromInvoiceDate(invoiceDate, fallbackPeriod) {
  const t = str(invoiceDate).trim();
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) {
    const mo = Number(m[2]);
    if (mo >= 1 && mo <= 12) return `${m[1]}-${pad2(m[2])}`;
  }
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    const mo = Number(m[2]);
    if (mo >= 1 && mo <= 12) return `${m[3]}-${pad2(m[2])}`;
  }
  return fallbackPeriod;
}

export function currentPeriod(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

export function todayIso(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Column 5 of Purchase_Ver_1.1.txt, e.g. SDC014000322/289436. */
export function formatRraEbmInvoiceNumber(invoiceNumber, sdcId) {
  const inv = str(invoiceNumber).trim();
  const sdc = str(sdcId).trim();
  if (!inv) return sdc;
  if (!sdc) return inv;
  if (inv.toLowerCase().includes(sdc.toLowerCase()) || inv.toLowerCase().startsWith('sdc')) return inv;
  return `${sdc}/${inv}`;
}

function itemNames(claim) {
  const items = Array.isArray(claim.items) ? claim.items : [];
  return items.map((it) => str(it && it.name).trim()).filter(Boolean);
}

/** Column 4: goods description, else first item name, else category. */
export function resolveNatureOfGoods(claim) {
  const g = str(claim.goodsDescription).trim();
  if (g) return g;
  const first = itemNames(claim)[0];
  if (first) return first;
  return str(claim.category) || 'Local Goods';
}

export function sanitizePipeField(value) {
  return str(value).replace(/\|/g, '/').replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim();
}

/** Official RRA eTax Purchase Annexure text: no header, no BOM, CRLF, 8 pipe-separated columns. */
export function formatPurchaseVer11Content(claims) {
  let out = '';
  const seen = new Set();
  let sn = 1;
  for (const c of claims) {
    const key = buildFiscalKey(c.supplierTin, c.invoiceNumber, c.sdcId);
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    const base = num(c.totalTaxableBase) > 0 ? num(c.totalTaxableBase) : num(c.taxableAmountB);
    out += [
      sn,
      sanitizePipeField(digits(c.supplierTin)),
      sanitizePipeField(str(c.supplierName).trim()),
      sanitizePipeField(resolveNatureOfGoods(c)),
      sanitizePipeField(formatRraEbmInvoiceNumber(c.invoiceNumber, c.sdcId)),
      formatRraDate(c.invoiceDate),
      formatRraDecimal(base),
      formatRraDecimal(num(c.vatAmount))
    ].join('|') + '\r\n';
    sn++;
  }
  return out;
}

/** VAT returns are due on the 15th of the following month. */
export function computeRraFilingDeadline(referenceDate = new Date()) {
  const today = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  const due = today.getDate() <= 15
    ? new Date(today.getFullYear(), today.getMonth(), 15)
    : new Date(today.getFullYear(), today.getMonth() + 1, 15);
  const filing = new Date(due.getFullYear(), due.getMonth() - 1, 1);
  const daysRemaining = Math.max(0, Math.round((due - today) / 86400000));
  return {
    filingMonthLabel: `${MONTHS[filing.getMonth()]} ${filing.getFullYear()}`,
    filingPeriod: `${filing.getFullYear()}-${pad2(filing.getMonth() + 1)}`,
    dueDateLabel: `${pad2(due.getDate())} ${MONTHS[due.getMonth()]} ${due.getFullYear()}`,
    daysRemaining,
    isUrgent: daysRemaining <= 5
  };
}

function escapeCsv(value) {
  let s = str(value).replace(/"/g, '""');
  if (/[,\n";]/.test(s)) s = `"${s}"`;
  return s;
}

/** Audit ledger CSV for Excel / Google Sheets (UTF-8 BOM, LF), same columns as the app. */
export function buildAnnexureCsv(claims) {
  const headers = ['Claim ID', 'Period', 'Invoice Date', 'Supplier / Seller Name', 'Supplier TIN', 'Nature of Goods',
    'Buyer / Customer Name', 'Buyer TIN', 'Invoice / Receipt No', 'SDC / CIS ID', 'Taxable Base (RWF)', 'VAT Rate (%)',
    'VAT 18% Amount (RWF)', 'Total Amount (RWF)', 'Expense Category', 'Items Description', 'RRA Verification Code',
    'Verified', 'Reported to RRA', 'Sync Status'];
  let out = '﻿' + headers.map(escapeCsv).join(',') + '\n';
  for (const c of claims) {
    out += [
      c.claimId, c.claimPeriod, c.invoiceDate, c.supplierName, c.supplierTin, resolveNatureOfGoods(c),
      c.customerName, c.customerTin, c.invoiceNumber, c.sdcId, kotlinDouble(c.totalTaxableBase), kotlinDouble(c.vatRate ?? 18),
      kotlinDouble(c.vatAmount), kotlinDouble(c.totalAmount), c.category, itemNames(c).join('; '), c.rraVerificationCode,
      c.verified ? 'YES' : 'NO', c.reportedToRra ? 'YES' : 'NO', c.syncStatus || 'PENDING'
    ].map(escapeCsv).join(',') + '\n';
  }
  return out;
}

// ---------- reporting stages ----------

export const STAGES = {
  PENDING_REVIEW: { key: 'PENDING_REVIEW', title: 'Scanned · Needs review', short: 'Scanned', rank: 1 },
  RECORDED_READY: { key: 'RECORDED', title: 'Recorded · Ready to report', short: 'Recorded', rank: 2 },
  REPORTED_TO_RRA: { key: 'REPORTED', title: 'Reported to RRA', short: 'Reported', rank: 3 }
};

export function reportingStage(claim) {
  if (claim.reportedToRra) return 'REPORTED_TO_RRA';
  if (claim.verified) return 'RECORDED_READY';
  return 'PENDING_REVIEW';
}

// ---------- duplicate guard ----------

export const normalizeTin = (tin) => digits(tin);
export const normalizeVerificationCode = (code) => str(code).toUpperCase().replace(/[^A-Z0-9]/g, '');

export function normalizeEbmIdentifier(invoiceNumber, sdcId) {
  return formatRraEbmInvoiceNumber(invoiceNumber, sdcId).toUpperCase().replace(/\s+/g, '').replace(/-/g, '').replace(/^\/+|\/+$/g, '');
}

export function buildFiscalKey(supplierTin, invoiceNumber, sdcId) {
  if (typeof supplierTin === 'object' && supplierTin) {
    const c = supplierTin;
    return buildFiscalKey(c.supplierTin, c.invoiceNumber, c.sdcId);
  }
  const tin = normalizeTin(supplierTin);
  const ebm = normalizeEbmIdentifier(invoiceNumber, sdcId);
  if (!tin || !ebm) return '';
  return `${tin}|${ebm}`;
}

function ebmTokens(invoiceNumber, sdcId) {
  const n = normalizeEbmIdentifier(invoiceNumber, sdcId);
  if (!n) return [];
  return [...new Set(n.split('/').map((t) => t.trim()).filter(Boolean))];
}

const hasInvoiceNumberPart = (claim) => /\d/.test(str(claim.invoiceNumber).trim());

function ebmIdentifiersMatch(cand, exist, sameDate) {
  const a = normalizeEbmIdentifier(cand.invoiceNumber, cand.sdcId);
  const b = normalizeEbmIdentifier(exist.invoiceNumber, exist.sdcId);
  if (!a || !b) return false;
  if (a === b) return true;
  const ta = ebmTokens(cand.invoiceNumber, cand.sdcId);
  const tb = ebmTokens(exist.invoiceNumber, exist.sdcId);
  if (!ta.length || !tb.length) return false;
  const sa = new Set(ta), sb = new Set(tb);
  if (sa.size === sb.size && [...sa].every((t) => sb.has(t))) return true;
  if (sameDate) {
    const shared = ta.filter((t) => sb.has(t) && !t.startsWith('SDC') && t.length >= 3 && /\d/.test(t));
    if (shared.length) {
      const aSdc = ta.some((t) => t.startsWith('SDC'));
      const bSdc = tb.some((t) => t.startsWith('SDC'));
      if (aSdc !== bSdc) return true;
    }
  }
  return false;
}

/**
 * Returns { existingClaim, reason, normalizedFiscalKey, existingStage } or null.
 * excludeId: the candidate's own document id (null for a brand-new claim).
 */
export function findDuplicate(candidate, existingClaims, excludeId = candidate.id || null) {
  const candTin = normalizeTin(candidate.supplierTin);
  const candDate = formatRraDate(candidate.invoiceDate);
  const candCode = normalizeVerificationCode(candidate.rraVerificationCode);
  const candKey = buildFiscalKey(candidate.supplierTin, candidate.invoiceNumber, candidate.sdcId);
  const ordered = [...existingClaims].sort((x, y) => STAGES[reportingStage(y)].rank - STAGES[reportingStage(x)].rank);
  const hit = (existing, reason) => ({
    existingClaim: existing,
    reason,
    normalizedFiscalKey: buildFiscalKey(existing.supplierTin, existing.invoiceNumber, existing.sdcId) || candKey,
    existingStage: reportingStage(existing)
  });

  for (const existing of ordered) {
    if (excludeId != null && existing.id === excludeId) continue;
    if (str(candidate.claimId).trim() && existing.claimId === candidate.claimId && excludeId == null) {
      return { ...hit(existing, `Same internal claim reference (${existing.claimId})`), normalizedFiscalKey: candKey || buildFiscalKey(existing) };
    }
    const existTin = normalizeTin(existing.supplierTin);
    const existDate = formatRraDate(existing.invoiceDate);
    const sameDate = !!candDate && !!existDate && candDate === existDate;

    if (candTin && candTin === existTin && ebmIdentifiersMatch(candidate, existing, sameDate)) {
      return hit(existing, `Same Supplier TIN (${candTin}) and EBM Invoice/SDC number (${formatRraEbmInvoiceNumber(existing.invoiceNumber, existing.sdcId)})`);
    }
    const existCode = normalizeVerificationCode(existing.rraVerificationCode);
    if (candCode.length >= 6 && candCode === existCode) {
      return hit(existing, `Same RRA EBM verification signature code (${existing.rraVerificationCode})`);
    }
    if (candTin.length === 9 && candTin === existTin && sameDate && num(candidate.totalAmount) > 0 && num(existing.totalAmount) > 0) {
      const totalMatches = Math.abs(num(candidate.totalAmount) - num(existing.totalAmount)) < 1;
      const vatMatches = Math.abs(num(candidate.vatAmount) - num(existing.vatAmount)) < 1;
      if (totalMatches && vatMatches) {
        const missing = !hasInvoiceNumberPart(candidate) || !hasInvoiceNumberPart(existing);
        const sameTime = str(candidate.invoiceTime).trim() && str(existing.invoiceTime).trim() &&
          str(candidate.invoiceTime).trim() === str(existing.invoiceTime).trim();
        if (missing || sameTime) {
          return hit(existing, `Same supplier (${candTin}), date (${candDate}), total (${Math.trunc(num(existing.totalAmount))} RWF) & VAT (${Math.trunc(num(existing.vatAmount))} RWF)`);
        }
      }
    }
  }
  return null;
}

/** Double-reporting guard used before TXT export and bulk "mark reported". */
export function deduplicateForRraExport(candidates, allDatabaseClaims, requireVerified = true) {
  const reportedInDb = allDatabaseClaims.filter((c) => c.reportedToRra);
  const eligible = [], skippedAlreadyReported = [], skippedDuplicates = [], skippedUnverified = [];
  for (const claim of candidates) {
    if (claim.reportedToRra) { skippedAlreadyReported.push(claim); continue; }
    const ex = claim.id || null;
    if (findDuplicate(claim, reportedInDb, ex)) { skippedAlreadyReported.push(claim); continue; }
    if (requireVerified && !claim.verified) { skippedUnverified.push(claim); continue; }
    if (findDuplicate(claim, eligible, ex)) { skippedDuplicates.push(claim); continue; }
    eligible.push(claim);
  }
  return { eligibleClaims: eligible, skippedAlreadyReported, skippedDuplicates, skippedUnverified };
}

// ---------- receipt QA ----------

export const QA_FIELDS = {
  SUPPLIER_TIN: 'Supplier 9-Digit TIN',
  SUPPLIER_NAME: 'Supplier Name',
  GOODS_DESCRIPTION: 'Nature of Goods',
  INVOICE_NUMBER: 'EBM Invoice / SDC #',
  INVOICE_DATE: 'Invoice Date',
  TAXABLE_BASE: 'Taxable Base (Excl. VAT)',
  VAT_AMOUNT: '18% VAT Amount',
  TOTAL_AMOUNT: 'Gross Receipt Total',
  BUYER_TIN: 'Buyer / Claimant TIN'
};

const GENERIC_GOODS = new Set(['', 'goods', 'general', 'items', 'purchase', 'local purchase', 'local goods / services', 'other / general', 'misc', 'miscellaneous']);
const GENERIC_SUPPLIER = new Set(['', 'unknown', 'unknown supplier', 'unknown trader', 'supplier', 'merchant', 'n/a']);

function validDate(y, m, d) {
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? dt : null;
}

export function parseFlexibleDate(raw) {
  const t = str(raw).trim();
  if (!t) return null;
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return validDate(+m[1], +m[2], +m[3]);
  m = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (m) return validDate(+m[3], +m[2], +m[1]);
  return null;
}

/** Flags fields to double-check, as the Verify screen on the phone does. */
export function analyzeQa(claim, expectedBuyerTin = '', referenceDate = new Date()) {
  const alerts = [];
  const add = (field, severity, shortBadge, message) => alerts.push({ field, severity, shortBadge, message });
  const supTin = digits(claim.supplierTin);
  const buyTin = digits(claim.customerTin);
  const expTin = digits(expectedBuyerTin);

  if (!supTin) add('SUPPLIER_TIN', 'CRITICAL', 'Missing TIN', 'Supplier 9-digit TIN was not detected — enter it from the top of the EBM receipt.');
  else if (supTin.length !== 9) add('SUPPLIER_TIN', 'CRITICAL', `${supTin.length}/9 digits`, `RRA requires an exact 9-digit Supplier TIN (found ${supTin.length} digits).`);
  else if (buyTin.length === 9 && supTin === buyTin) add('SUPPLIER_TIN', 'CRITICAL', 'Same as Buyer', 'Supplier TIN matches your Buyer TIN — double-check you did not scan your own TIN as the seller.');
  else if (str(claim.supplierTin).trim() !== supTin) add('SUPPLIER_TIN', 'DOUBLE_CHECK', 'Extra chars', 'Supplier TIN contains non-digit characters — use Clean to keep digits only.');

  const name = str(claim.supplierName).trim();
  if (GENERIC_SUPPLIER.has(name.toLowerCase())) add('SUPPLIER_NAME', 'CRITICAL', 'Missing name', 'Supplier registered name is missing or generic — verify the business name on the receipt.');
  else if (name.length < 3 || /^[\d\s]+$/.test(name)) add('SUPPLIER_NAME', 'DOUBLE_CHECK', 'Double-check', 'Supplier name looks unusually short or numeric — double-check against the receipt header.');

  const nature = resolveNatureOfGoods(claim).trim();
  if (GENERIC_GOODS.has(nature.toLowerCase()) || nature.length < 3) {
    add('GOODS_DESCRIPTION', 'DOUBLE_CHECK', 'Double-check', `Nature of Goods is generic ("${nature || 'empty'}") — specify the actual item (e.g. Food, Fuel, Stationery) for RRA Column 4.`);
  }

  const inv = str(claim.invoiceNumber).trim(), sdc = str(claim.sdcId).trim();
  const ebm = formatRraEbmInvoiceNumber(inv, sdc);
  if (!inv && !sdc) add('INVOICE_NUMBER', 'CRITICAL', 'Missing EBM #', 'EBM Invoice / SDC Receipt Number is required by RRA — verify it on the receipt footer.');
  else if (!/sdc/i.test(ebm) && ebm.length < 6) add('INVOICE_NUMBER', 'DOUBLE_CHECK', 'Check EBM #', `Receipt number "${ebm}" looks short or lacks an SDC prefix — double-check the SDC ID & Receipt #.`);

  const parsed = parseFlexibleDate(claim.invoiceDate);
  if (!str(claim.invoiceDate).trim() || !parsed) {
    add('INVOICE_DATE', 'CRITICAL', 'Invalid date', 'Invoice date must be YYYY-MM-DD — confirm the date printed on the receipt.');
  } else {
    const endOfToday = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate(), 23, 59, 59);
    const old = new Date(referenceDate.getTime());
    old.setDate(old.getDate() - 65);
    if (parsed > endOfToday) add('INVOICE_DATE', 'CRITICAL', 'Future date', `Invoice date (${claim.invoiceDate}) is in the future — OCR may have swapped day and month.`);
    else if (parsed < old) add('INVOICE_DATE', 'DOUBLE_CHECK', 'Old date', `Invoice date (${claim.invoiceDate}) is over 2 months old — verify DD/MM vs MM/DD and RRA filing eligibility.`);
  }

  const b = num(claim.taxableAmountB), vat = num(claim.vatAmount), total = num(claim.totalAmount);
  if (b <= 0) add('TAXABLE_BASE', 'CRITICAL', 'Missing base', 'Taxable base (Excl. VAT) is 0 — enter the Tax B net amount from the receipt.');

  const expectedVat = Math.round(b * 0.18 * 100) / 100;
  const vatDiff = Math.abs(vat - expectedVat);
  if (vat <= 0) add('VAT_AMOUNT', 'CRITICAL', 'Zero VAT', '18% VAT amount is 0 — verify if this receipt includes Tax B (18%) items.');
  else if (b > 0 && vat >= b) add('VAT_AMOUNT', 'CRITICAL', 'VAT too high', `VAT (${Math.trunc(vat)}) is higher than Taxable Base (${Math.trunc(b)}) — values may be swapped.`);
  else if (b > 0 && vatDiff >= 2) add('VAT_AMOUNT', 'DOUBLE_CHECK', 'Check 18% VAT', `VAT differs from 18% of Taxable Base by ${Math.trunc(vatDiff)} RWF (expected ${formatRraDecimal(expectedVat)} RWF) — double-check or use Auto 18%.`);

  const effBase = num(claim.totalTaxableBase) > 0 ? num(claim.totalTaxableBase) : b;
  const expectedGross = Math.round((effBase + vat) * 100) / 100;
  const grossDiff = Math.abs(total - expectedGross);
  if (total <= 0) add('TOTAL_AMOUNT', 'CRITICAL', 'Missing total', 'Gross receipt total is 0 — verify the final TOTAL printed on the EBM receipt.');
  else if (effBase > 0 && grossDiff >= 5) add('TOTAL_AMOUNT', 'DOUBLE_CHECK', 'Check total', `Gross total differs from Base + VAT (${Math.trunc(expectedGross)} RWF) by ${Math.trunc(grossDiff)} RWF — double-check exempt items or digits.`);

  if (buyTin.length !== 9) add('BUYER_TIN', 'CRITICAL', 'Invalid Buyer TIN', 'Buyer Claimant TIN must be 9 digits for RRA to grant input VAT credit.');
  else if (expTin.length === 9 && buyTin !== expTin) add('BUYER_TIN', 'DOUBLE_CHECK', 'Profile mismatch', `Buyer TIN (${buyTin}) does not match your Taxpayer Profile TIN (${expTin}) — double-check before claiming.`);

  const flagged = new Set(alerts.map((a) => a.field));
  return {
    alerts,
    totalChecks: 9,
    passedChecks: Math.max(0, 9 - flagged.size),
    criticalCount: alerts.filter((a) => a.severity === 'CRITICAL').length,
    doubleCheckCount: alerts.filter((a) => a.severity === 'DOUBLE_CHECK').length,
    needsAttention: alerts.length > 0,
    alertFor: (field) => alerts.find((a) => a.field === field) || null
  };
}

/** Simple claimability check (RraValidator.kt). */
export function validateClaim(claim) {
  const issues = [];
  const sup = digits(claim.supplierTin), buy = digits(claim.customerTin);
  if (!sup) issues.push({ severity: 'ERROR', field: 'Supplier TIN', message: 'Missing Supplier TIN. RRA requires a valid 9-digit seller TIN.' });
  else if (sup.length !== 9) issues.push({ severity: 'WARNING', field: 'Supplier TIN', message: `Supplier TIN '${sup}' is ${sup.length} digits (expected 9 digits in Rwanda).` });
  if (!buy) issues.push({ severity: 'WARNING', field: 'Buyer TIN', message: 'Buyer TIN is missing. RRA will disallow input VAT claims without buyer TIN on EBM receipt.' });
  else if (buy.length !== 9) issues.push({ severity: 'WARNING', field: 'Buyer TIN', message: `Buyer TIN '${buy}' is not 9 digits.` });
  if (!str(claim.invoiceNumber).trim() && !str(claim.sdcId).trim()) issues.push({ severity: 'ERROR', field: 'Invoice / SDC', message: 'Missing both Invoice Number and SDC Machine ID.' });
  const b = num(claim.taxableAmountB);
  if (b > 0 && Math.abs(b * 0.18 - num(claim.vatAmount)) > 5) {
    issues.push({ severity: 'WARNING', field: 'VAT 18% Math', message: `Claimed VAT (${Math.trunc(num(claim.vatAmount))} RWF) differs from 18% of taxable base (${Math.trunc(b * 0.18)} RWF).` });
  }
  const calc = num(claim.taxableAmountA) + b + num(claim.taxableAmountC) + num(claim.taxableAmountD) + num(claim.vatAmount);
  if (num(claim.totalAmount) > 0 && Math.abs(calc - num(claim.totalAmount)) > 5) {
    issues.push({ severity: 'INFO', field: 'Total Amount', message: `Sum of taxable items + VAT (${Math.trunc(calc)} RWF) vs receipt total (${Math.trunc(num(claim.totalAmount))} RWF).` });
  }
  const hasErrors = issues.some((i) => i.severity === 'ERROR');
  return { isValid: !hasErrors, isRraClaimable: !hasErrors && num(claim.vatAmount) > 0, issues };
}

// ---------- RRA SMS parsing ----------

export function isRraOrEbmMessage(address, body) {
  const a = str(address).toLowerCase(), b = str(body).toLowerCase();
  const byAddress = a.includes('rra') || a.includes('ebm') || a.includes('1002') || a.includes('revenue');
  const byBody = b.includes('rra') || b.includes('ebm') || b.includes('purchase code') || b.includes("code d'achat") ||
    b.includes('kod yo kugura') || b.includes("kod y'igurisha") || (b.includes('tin') && b.includes('code'));
  return byAddress || byBody;
}

/** Pulls the purchase code, supplier TIN, buyer TIN and supplier name from a pasted RRA SMS. */
export function parseRraSms(body, sender = 'RRA', date = Date.now()) {
  const t = str(body).trim();
  if (!t) return null;
  let code = '';
  const labeled = /(?:purchase\s+code|code\s+d'achat|kod\s+yo\s+kugura|kod\s+y'igurisha|code|kod|ni|is)\s*[:=]?\s*\b((?=[A-Z0-9-]*\d)[A-Z0-9-]{5,10})\b/gi;
  let m;
  while ((m = labeled.exec(t))) {
    const cand = m[1].trim().toUpperCase();
    if (cand.length >= 5 && cand.length <= 10 && !/^1\d{8}$/.test(cand)) { code = cand; break; }
  }
  if (!code) {
    const six = t.match(/(?<!\d)(\d{6})(?!\d)/);
    if (six) code = six[1];
  }
  if (!code) return null;
  const tins = [...t.matchAll(/\b(1\d{8})\b/g)].map((x) => x[1]);
  let supplierName = 'Registered RRA Supplier';
  const nm = t.match(/(?:for|kuri|at|chez)\s+([A-Z0-9\s&.'-]{3,35})(?:\s*\(TIN|\s*TIN|\s+is\b|,|\.|$)/i);
  if (nm) {
    const cand = nm[1].trim();
    if (cand && cand.toUpperCase() !== 'TIN') supplierName = cand;
  }
  return {
    purchaseCode: code,
    supplierTin: tins[0] || '',
    supplierName,
    buyerTin: tins[1] || '',
    timestamp: date,
    sender: str(sender).trim() || 'RRA',
    rawBody: t
  };
}

export function extractWebPurchaseCode(pageText, buyerTin = '', supplierTin = '', buyerPhone = '') {
  if (!str(pageText).trim()) return null;
  const excluded = [digits(buyerTin), digits(supplierTin), digits(buyerPhone)].filter(Boolean);
  const re = /(?:purchase\s+code|code\s+d'achat|kod\s+yo\s+kugura|kod\s+y'igurisha|generated\s+code|your\s+code)\s*(?:is|ni|:|=)?\s*\b((?=[A-Z0-9-]*\d)[A-Z0-9-]{5,10})\b/gi;
  let m;
  while ((m = re.exec(pageText))) {
    const cand = m[1].trim().toUpperCase();
    const d = digits(cand);
    if (/^1\d{8}$/.test(cand)) continue;
    if (d && excluded.some((x) => x.includes(d))) continue;
    return cand;
  }
  return null;
}

// ---------- TXT batch organiser ----------

export const TXT_SORT_ORDERS = {
  DATE_ASC: 'Invoice date (oldest first)',
  DATE_DESC: 'Invoice date (newest first)',
  AMOUNT_DESC: 'Total amount (highest first)',
  AMOUNT_ASC: 'Total amount (lowest first)',
  VAT_DESC: '18% VAT (highest first)',
  SUPPLIER_ASC: 'Supplier name (A to Z)'
};

export const TXT_SPLIT_RULES = {
  NONE: 'Single file (no split)',
  BY_DATE: 'One file per invoice date',
  BY_WEEK: 'One file per calendar week',
  BY_MONTH: 'One file per month',
  BY_RECORD_COUNT: 'Fixed number of records per file',
  BY_MAX_TOTAL_AMOUNT: 'Keep each file under a total amount',
  BY_SUPPLIER: 'One file per supplier'
};

export const AMOUNT_METRICS = {
  GROSS_TOTAL: 'Gross total (RWF)',
  TAXABLE_BASE: 'Taxable base (RWF)',
  VAT_AMOUNT: '18% VAT (RWF)'
};

export const DEFAULT_TXT_CONFIG = {
  sortOrder: 'DATE_ASC',
  splitRule: 'NONE',
  maxRecordsPerBatch: 20,
  maxTotalAmountPerBatch: 1000000,
  amountMetric: 'GROSS_TOTAL',
  fromDate: '',
  toDate: ''
};

export function normalizeComparableDate(rawDate) {
  const t = str(rawDate).trim();
  if (!t) return '';
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) return `${m[1]}-${pad2(m[2])}-${pad2(m[3])}`;
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${pad2(m[2])}-${pad2(m[1])}`;
  return '';
}

function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }

export function sortClaims(claims, order) {
  const d = (c) => normalizeComparableDate(c.invoiceDate);
  const list = [...claims];
  switch (order) {
    case 'DATE_DESC':
      return list.sort((a, b) => cmp(d(b), d(a)) || cmp(str(b.invoiceTime), str(a.invoiceTime)) || cmp(str(b.id), str(a.id)));
    case 'AMOUNT_DESC':
      return list.sort((a, b) => num(b.totalAmount) - num(a.totalAmount) || cmp(d(a), d(b)));
    case 'AMOUNT_ASC':
      return list.sort((a, b) => num(a.totalAmount) - num(b.totalAmount) || cmp(d(a), d(b)));
    case 'VAT_DESC':
      return list.sort((a, b) => num(b.vatAmount) - num(a.vatAmount) || cmp(d(a), d(b)));
    case 'SUPPLIER_ASC':
      return list.sort((a, b) => cmp(str(a.supplierName).toLowerCase(), str(b.supplierName).toLowerCase()) || cmp(d(a), d(b)));
    case 'DATE_ASC':
    default:
      return list.sort((a, b) => cmp(d(a) || '9999-99-99', d(b) || '9999-99-99') || cmp(str(a.invoiceTime), str(b.invoiceTime)) || cmp(str(a.id), str(b.id)));
  }
}

function metricValue(c, metric) {
  if (metric === 'TAXABLE_BASE') return num(c.totalTaxableBase) > 0 ? num(c.totalTaxableBase) : num(c.taxableAmountB);
  if (metric === 'VAT_AMOUNT') return num(c.vatAmount);
  return num(c.totalAmount) > 0 ? num(c.totalAmount) : num(c.totalTaxableBase) + num(c.vatAmount);
}

/** ISO-8601 week key and label, e.g. ["2026-W37", "2026-W37 (07 Sep – 13 Sep)"]. */
export function isoWeek(rawDate) {
  const iso = normalizeComparableDate(rawDate);
  if (!iso) return ['UNDATED', 'Undated'];
  const [y, m, dd] = iso.split('-').map(Number);
  const date = validDate(y, m, dd);
  if (!date) return ['UNDATED', 'Undated'];
  const dow = (date.getDay() + 6) % 7; // Monday = 0
  const monday = new Date(y, m - 1, dd - dow);
  const thursday = new Date(y, m - 1, dd - dow + 3);
  const weekYear = thursday.getFullYear();
  const jan4 = new Date(weekYear, 0, 4);
  const week1Monday = new Date(weekYear, 0, 4 - ((jan4.getDay() + 6) % 7));
  const week = 1 + Math.round((monday - week1Monday) / (7 * 86400000));
  const sunday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6);
  const fmt = (dt) => `${pad2(dt.getDate())} ${MONTHS[dt.getMonth()]}`;
  const key = `${weekYear}-W${pad2(week)}`;
  return [key, `${key} (${fmt(monday)} – ${fmt(sunday)})`];
}

/** Filters, sorts and splits claims into Purchase_Ver_1.1.txt batches. */
export function organizeBatches(claims, config = DEFAULT_TXT_CONFIG) {
  const cfg = { ...DEFAULT_TXT_CONFIG, ...config };
  if (!claims.length) return [];
  const from = normalizeComparableDate(cfg.fromDate), to = normalizeComparableDate(cfg.toDate);
  const filtered = claims.filter((c) => {
    const d = normalizeComparableDate(c.invoiceDate);
    return (!from || (d && d >= from)) && (!to || (d && d <= to));
  });
  if (!filtered.length) return [];
  const sorted = sortClaims(filtered, cfg.sortOrder);

  const groupBy = (keyFn) => {
    const map = new Map();
    for (const c of sorted) {
      const k = keyFn(c);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(c);
    }
    return map;
  };

  let groups;
  switch (cfg.splitRule) {
    case 'BY_DATE':
      groups = [...groupBy((c) => normalizeComparableDate(c.invoiceDate) || 'Undated')].map(([k, list]) => [k === 'Undated' ? k : formatRraDate(k), list]);
      break;
    case 'BY_WEEK': {
      const labels = new Map();
      const map = groupBy((c) => { const [k, l] = isoWeek(c.invoiceDate); labels.set(k, l); return k; });
      groups = [...map].map(([k, list]) => [labels.get(k) || k, list]);
      break;
    }
    case 'BY_MONTH':
      groups = [...groupBy((c) => derivePeriodFromInvoiceDate(c.invoiceDate, str(c.claimPeriod) || 'Undated'))];
      break;
    case 'BY_RECORD_COUNT': {
      const size = Math.max(1, Math.trunc(num(cfg.maxRecordsPerBatch)));
      groups = [];
      for (let i = 0; i < sorted.length; i += size) {
        const chunk = sorted.slice(i, i + size);
        groups.push([`Records ${i + 1}–${i + chunk.length}`, chunk]);
      }
      break;
    }
    case 'BY_MAX_TOTAL_AMOUNT': {
      const cap = Math.max(1, num(cfg.maxTotalAmountPerBatch));
      const batches = [];
      let cur = [], sum = 0;
      for (const c of sorted) {
        const v = Math.max(0, metricValue(c, cfg.amountMetric));
        if (cur.length && sum + v > cap) { batches.push(cur); cur = [c]; sum = v; } else { cur.push(c); sum += v; }
      }
      if (cur.length) batches.push(cur);
      groups = batches.map((chunk, i) => {
        const total = Math.trunc(chunk.reduce((s, c) => s + metricValue(c, cfg.amountMetric), 0));
        return [`Part ${i + 1} (${total.toLocaleString('en-US')} RWF)`, chunk];
      });
      break;
    }
    case 'BY_SUPPLIER': {
      const labels = new Map();
      const map = groupBy((c) => {
        const tin = digits(c.supplierTin) || str(c.supplierName).toUpperCase();
        const display = (str(c.supplierName) || `Supplier ${tin}`).slice(0, 28);
        labels.set(tin, tin.length === 9 ? `${display} (${tin})` : display);
        return tin;
      });
      groups = [...map].map(([k, list]) => [labels.get(k) || k, list]);
      break;
    }
    case 'NONE':
    default:
      groups = [['All Records', sorted]];
  }

  const total = groups.length;
  return groups.map(([label, list], idx) => {
    const part = idx + 1;
    const dates = list.map((c) => normalizeComparableDate(c.invoiceDate)).filter(Boolean).sort();
    const dateRangeLabel = !dates.length ? 'Undated'
      : dates[0] === dates[dates.length - 1] ? formatRraDate(dates[0])
        : `${formatRraDate(dates[0])} – ${formatRraDate(dates[dates.length - 1])}`;
    const slug = label.replace(/[^A-Za-z0-9-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24) || `Set${part}`;
    const suggestedFileName = total === 1 && cfg.splitRule === 'NONE' ? OFFICIAL_RRA_TXT_FILENAME : `Purchase_Ver_1.1_Part${pad2(part)}_${slug}.txt`;
    return {
      batchIndex: part,
      totalBatches: total,
      key: `${part}_${slug}`,
      title: total === 1 ? `Batch 1 of 1 · ${label}` : `Batch ${part} of ${total} · ${label}`,
      subtitle: `${list.length} invoice(s) · ${dateRangeLabel}`,
      suggestedFileName,
      claims: list,
      totalTaxableBase: list.reduce((s, c) => s + num(c.totalTaxableBase), 0),
      totalVatAmount: list.reduce((s, c) => s + num(c.vatAmount), 0),
      totalGrossAmount: list.reduce((s, c) => s + num(c.totalAmount), 0),
      dateRangeLabel
    };
  });
}

// ---------- Google Sheets (Apps Script web app) ----------

export function validateWebhookUrl(rawUrl) {
  const t = str(rawUrl).trim();
  if (!t) return { ok: false, error: 'Google Sheets Web App URL is not set.' };
  let u;
  try { u = new URL(t); } catch { return { ok: false, error: 'Invalid webhook URL format.' }; }
  if (u.protocol !== 'https:') return { ok: false, error: 'Webhook URL must use HTTPS (https://).' };
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (!host || !host.includes('.')) return { ok: false, error: 'Webhook URL must include a valid public domain.' };
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || host.includes(':') || /^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    return { ok: false, error: 'Local or private network addresses are not permitted.' };
  }
  return { ok: true, url: t };
}

/** Same JSON body the phone sends to the Apps Script doPost. */
export function buildSheetsPayload(claims) {
  return {
    claims: claims.map((c) => ({
      claimId: str(c.claimId), claimPeriod: str(c.claimPeriod), invoiceDate: str(c.invoiceDate), invoiceTime: str(c.invoiceTime),
      supplierName: str(c.supplierName), supplierTin: str(c.supplierTin), customerName: str(c.customerName), customerTin: str(c.customerTin),
      invoiceNumber: str(c.invoiceNumber), sdcId: str(c.sdcId), mrcCode: str(c.mrcCode),
      taxableAmountA: num(c.taxableAmountA), taxableAmountB: num(c.taxableAmountB), taxableAmountC: num(c.taxableAmountC),
      totalTaxableBase: num(c.totalTaxableBase), vatRate: num(c.vatRate ?? 18), vatAmount: num(c.vatAmount), totalAmount: num(c.totalAmount),
      category: str(c.category),
      itemsSummary: (Array.isArray(c.items) ? c.items : [])
        .filter((it) => str(it && it.name).trim())
        .map((it) => (num(it.quantity ?? 1) > 1 ? `${it.name} (${kotlinDouble(it.quantity)})` : it.name)).join('; '),
      rraVerificationCode: str(c.rraVerificationCode), sourceType: str(c.sourceType)
    }))
  };
}

// ---------- claim helpers ----------

/** RRA-YYYYMM-XXXXXX with a 6-character random suffix, as the phone uses for manual claims. */
export function newClaimId(period = currentPeriod(), rand = Math.random) {
  const chars = '0123456789ABCDEF';
  let s = '';
  for (let i = 0; i < 6; i++) s += chars[Math.floor(rand() * 16)];
  return `RRA-${period.replace('-', '')}-${s}`;
}

export function blankClaim({ buyerName = '', buyerTin = '' } = {}, now = new Date()) {
  const today = todayIso(now);
  const period = derivePeriodFromInvoiceDate(today, currentPeriod(now));
  return {
    claimId: newClaimId(period), claimPeriod: period, invoiceDate: today, invoiceTime: '',
    supplierName: '', supplierTin: '', customerName: buyerName, customerTin: buyerTin,
    invoiceNumber: '', sdcId: '', mrcCode: '',
    taxableAmountA: 0, taxableAmountB: 0, taxableAmountC: 0, taxableAmountD: 0,
    totalTaxableBase: 0, vatRate: 18, vatAmount: 0, totalAmount: 0, items: [],
    category: 'Local Goods / Services', goodsDescription: '', rraVerificationCode: '',
    sourceType: 'MANUAL', verified: false, syncStatus: 'PENDING', reportedToRra: false,
    localCreatedAtMs: now.getTime()
  };
}

/** Auto 18%: VAT = 18% of Tax B; total = base + VAT. */
export function applyAuto18(claim) {
  const b = num(claim.taxableAmountB);
  const vat = Math.round(b * 0.18 * 100) / 100;
  const base = num(claim.totalTaxableBase) > 0 ? num(claim.totalTaxableBase) : b;
  return { ...claim, vatAmount: vat, totalTaxableBase: base, totalAmount: Math.round((base + vat) * 100) / 100 };
}

export function formatRwf(n) {
  const v = num(n);
  return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export function sanitizeFileName(name) {
  return str(name).replace(/[^A-Za-z0-9._ -]+/g, '_');
}

// ---------- validation file import (Purchase_Ver_1.1.txt) ----------

/**
 * Decodes an uploaded .txt. Tries UTF-8 first; files saved by the Excel annexure tool on Windows
 * are often Windows-1252, so fall back to that when the bytes are not valid UTF-8.
 */
export function decodeTextFile(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const hadBom = bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF;
  try {
    return { text: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes).replace(/^﻿/, ''), encoding: 'UTF-8', hadBom };
  } catch {
    return { text: new TextDecoder('windows-1252').decode(bytes), encoding: 'Windows-1252', hadBom: false };
  }
}

/** Reads an RRA amount ("99078", "10847,46"). Returns { value, error, warning }. */
export function parseRraAmount(raw) {
  const t = str(raw).trim();
  if (!t) return { value: 0, error: 'is empty' };
  if (/^\d+(,\d+)?$/.test(t)) {
    const decimals = (t.split(',')[1] || '').length;
    return { value: Number(t.replace(',', '.')), warning: decimals > 2 ? 'has more than 2 decimals' : '' };
  }
  if (/^\d+\.\d+$/.test(t)) return { value: Number(t), error: 'uses a dot for decimals; RRA expects a comma' };
  if (/^\d{1,3}([ ,. ]\d{3})+(,\d{1,2})?$/.test(t)) return { value: Number(t.replace(/[ . ]/g, '').replace(/,(?=\d{3}(\D|$))/g, '').replace(',', '.')) || 0, error: 'has thousands separators; use plain digits' };
  if (/^-/.test(t)) return { value: 0, error: 'is negative' };
  return { value: 0, error: 'is not a number' };
}

function ddmmyyyyToIso(t) {
  const m = str(t).trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return '';
  return validDate(+m[3], +m[2], +m[1]) ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

const looksLikeHeader = (cols) => cols.length >= 4 && !/^\d+$/.test(str(cols[0]).trim()) && /tin|supplier|invoice|date|vat|amount|s\/?n|no\b/i.test(cols.join(' '));

/**
 * Parses and checks a Purchase_Ver_1.1.txt "validation file": 8 pipe-separated columns per line
 * (serial | supplier TIN | supplier name | nature of goods | EBM invoice | dd/mm/yyyy | amount excl. VAT | VAT).
 * Returns { rows, fileIssues, stats }. Each row carries errors (RRA would reject) and warnings (worth a look).
 */
export function parsePurchaseVer11(text, { hadBom = false, encoding = 'UTF-8', fileName = '', today = new Date() } = {}) {
  const src = str(text);
  const fileIssues = [];
  if (hadBom) fileIssues.push({ level: 'warn', message: 'The file starts with a byte-order mark (BOM). RRA expects plain text without one.' });
  if (encoding !== 'UTF-8') fileIssues.push({ level: 'info', message: `Read as ${encoding} text.` });
  const crlf = (src.match(/\r\n/g) || []).length;
  const lf = (src.match(/\n/g) || []).length;
  if (lf > 0 && crlf === 0) fileIssues.push({ level: 'warn', message: 'Lines end with LF only. RRA expects Windows line endings (CRLF).' });
  else if (crlf > 0 && crlf < lf) fileIssues.push({ level: 'warn', message: 'Line endings are mixed (some CRLF, some LF).' });
  if (fileName && !/^Purchase_Ver_1\.1.*\.txt$/i.test(fileName)) fileIssues.push({ level: 'info', message: `The file name "${fileName}" differs from ${OFFICIAL_RRA_TXT_FILENAME}. That is fine for checking.` });

  const lines = src.replace(/^﻿/, '').split(/\r?\n|\r/);
  const todayIsoStr = todayIso(today);
  const seen = new Map();
  const rows = [];
  let dataIndex = 0;
  lines.forEach((rawLine, i) => {
    const raw = rawLine;
    if (!raw.trim()) return;
    let cols = raw.split('|');
    if (cols.length === 9 && cols[8].trim() === '') cols = cols.slice(0, 8);
    if (rows.length === 0 && dataIndex === 0 && looksLikeHeader(cols)) {
      fileIssues.push({ level: 'warn', message: `Line ${i + 1} looks like a header row. RRA files have no header; it was skipped.` });
      return;
    }
    dataIndex++;
    const row = { line: i + 1, raw, errors: [], warnings: [], sn: 0, supplierTin: '', supplierName: '', goods: '', ebmInvoice: '', rraDate: '', isoDate: '', base: 0, vat: 0, key: '' };
    rows.push(row);
    if (cols.length !== 8) { row.errors.push(`Has ${cols.length} column${cols.length === 1 ? '' : 's'}; RRA expects 8 separated by |`); return; }
    const [snRaw, tinRaw, nameRaw, goodsRaw, invRaw, dateRaw, baseRaw, vatRaw] = cols.map((c) => c.trim());
    row.supplierTin = tinRaw; row.supplierName = nameRaw; row.goods = goodsRaw; row.ebmInvoice = invRaw; row.rraDate = dateRaw;

    if (!/^\d+$/.test(snRaw) || Number(snRaw) < 1) row.errors.push('Serial number (column 1) must be a whole number from 1');
    else { row.sn = Number(snRaw); if (row.sn !== dataIndex) row.warnings.push(`Serial number ${row.sn} is out of order (expected ${dataIndex})`); }

    if (!/^\d{9}$/.test(tinRaw)) row.errors.push(digits(tinRaw).length === 9 ? 'Supplier TIN must contain only its 9 digits' : 'Supplier TIN must be 9 digits');
    if (!nameRaw) row.errors.push('Supplier name is empty');
    if (!goodsRaw) row.warnings.push('Nature of goods is empty');
    if (!invRaw) row.errors.push('EBM invoice number is empty');

    row.isoDate = ddmmyyyyToIso(dateRaw);
    if (!row.isoDate) row.errors.push('Invoice date must be a real date written dd/mm/yyyy');
    else if (row.isoDate > todayIsoStr) row.warnings.push('Invoice date is in the future');

    const b = parseRraAmount(baseRaw), v = parseRraAmount(vatRaw);
    row.base = b.value; row.vat = v.value;
    if (b.error) row.errors.push(`Amount excl. VAT ${b.error}`);
    else if (b.value <= 0) row.errors.push('Amount excl. VAT must be above 0');
    if (b.warning) row.warnings.push(`Amount excl. VAT ${b.warning}`);
    if (v.error) row.errors.push(`VAT ${v.error}`);
    if (v.warning) row.warnings.push(`VAT ${v.warning}`);
    if (!b.error && !v.error && b.value > 0) {
      const expected = b.value * 0.18;
      if (v.value === 0) row.warnings.push('VAT is 0');
      else if (Math.abs(v.value - expected) > Math.max(1, expected * 0.01)) row.warnings.push(`VAT is not 18% of the amount (expected about ${formatRraDecimal(Math.round(expected * 100) / 100)})`);
    }

    row.key = buildFiscalKey(tinRaw, invRaw, '');
    if (row.key) {
      if (seen.has(row.key)) row.errors.push(`Same supplier TIN and invoice as line ${seen.get(row.key)}`);
      else seen.set(row.key, row.line);
    }
  });

  if (!rows.length) fileIssues.push({ level: 'bad', message: 'The file has no invoice lines.' });
  const ok = rows.filter((r) => !r.errors.length);
  const stats = {
    lines: rows.length,
    withErrors: rows.length - ok.length,
    withWarnings: ok.filter((r) => r.warnings.length).length,
    totalBase: Math.round(ok.reduce((s, r) => s + r.base, 0) * 100) / 100,
    totalVat: Math.round(ok.reduce((s, r) => s + r.vat, 0) * 100) / 100,
    periods: [...new Set(ok.map((r) => derivePeriodFromInvoiceDate(r.isoDate, '')).filter(Boolean))].sort()
  };
  return { rows, fileIssues, stats };
}

/** Builds a register claim from a checked validation-file line (sourceType MANUAL, approved). */
export function claimFromAnnexRow(row, { buyerName = '', buyerTin = '' } = {}, now = new Date()) {
  const c = blankClaim({ buyerName, buyerTin }, now);
  const period = derivePeriodFromInvoiceDate(row.isoDate, c.claimPeriod);
  const first = str(row.ebmInvoice).split('/')[0].trim();
  return {
    ...c,
    claimId: newClaimId(period), claimPeriod: period, invoiceDate: row.isoDate,
    supplierName: row.supplierName, supplierTin: row.supplierTin,
    invoiceNumber: row.ebmInvoice, sdcId: /^SDC/i.test(first) ? first : '',
    goodsDescription: row.goods, taxableAmountB: row.base, totalTaxableBase: row.base,
    vatAmount: row.vat, totalAmount: Math.round((row.base + row.vat) * 100) / 100,
    sourceType: 'MANUAL', verified: true
  };
}

export const ANNEX_STATUS = {
  INVALID: { label: 'Fix in file', badge: 'bad' },
  REPORTED: { label: 'Reported', badge: 'ok' },
  RECORDED: { label: 'Not reported yet', badge: 'info' },
  PENDING: { label: 'Needs approval', badge: 'warn' },
  MISSING: { label: 'Not in register', badge: 'warn' }
};

/**
 * Compares checked lines with the register using the same duplicate guard as exports.
 * Returns { rows: [{ ...row, status, match, amountDiff }], counts, registerOnly }.
 * registerOnly: approved or reported claims in the same months that the file does not list.
 */
export function reconcileAnnex(parsed, claims) {
  const out = parsed.rows.map((row) => {
    if (row.errors.length) return { ...row, status: 'INVALID', match: null, amountDiff: false };
    const cand = { supplierTin: row.supplierTin, invoiceNumber: row.ebmInvoice, sdcId: '', invoiceDate: row.isoDate, totalAmount: row.base + row.vat, vatAmount: row.vat };
    const dup = findDuplicate(cand, claims, null);
    if (!dup) return { ...row, status: 'MISSING', match: null, amountDiff: false };
    const e = dup.existingClaim;
    const eBase = num(e.totalTaxableBase) > 0 ? num(e.totalTaxableBase) : num(e.taxableAmountB);
    const amountDiff = Math.abs(eBase - row.base) > 1 || Math.abs(num(e.vatAmount) - row.vat) > 1;
    const stage = reportingStage(e);
    const status = stage === 'REPORTED_TO_RRA' ? 'REPORTED' : stage === 'RECORDED_READY' ? 'RECORDED' : 'PENDING';
    return { ...row, status, match: e, amountDiff };
  });
  const matchedIds = new Set(out.filter((r) => r.match).map((r) => r.match.id));
  const periods = new Set(parsed.stats.periods);
  const registerOnly = claims.filter((c) => periods.has(c.claimPeriod) && (c.verified || c.reportedToRra) && !matchedIds.has(c.id));
  const counts = Object.fromEntries(Object.keys(ANNEX_STATUS).map((k) => [k, out.filter((r) => r.status === k).length]));
  counts.amountDiff = out.filter((r) => r.amountDiff).length;
  counts.warnings = out.filter((r) => !r.errors.length && r.warnings.length).length;
  return { rows: out, counts, registerOnly };
}
