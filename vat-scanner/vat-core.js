// vat-core.js — RRA VAT Scanner filing logic, ported from the EBM-App Android code
// (CsvExporter, DuplicateInvoiceDetector, ReceiptQaAnalyzer, RraValidator,
// RraTxtBatchOrganizer, SmsReaderHelper, GoogleSheetsSyncService).
// Pure functions, no DOM, no network: the same module runs in the browser and in node tests.
// Claims use the Firestore field names (verified, reportedToRra, items[]).
// Author: Elies Bazine

export const OFFICIAL_RRA_TXT_FILENAME = 'Purchase_Ver_1.1.txt';
export const DEFAULT_RRA_PORTAL_URL = 'https://myrra.rra.gov.rw/main/service/indexPurchaseInitiation';

/** The 10 standard purchase categories (VatCategory.kt, EBM-App 2.0). */
export const VAT_CATEGORIES = [
  ['Groceries', 'Supermarkets, food stores, bakeries, dairy & beverages'],
  ['Restaurant & Café', 'Restaurants, cafés, coffee shops, dining & catering'],
  ['Fuel & Transport', 'Fuel stations, vehicle maintenance, parking & logistics'],
  ['Utilities & Telecom', 'Electricity, water, internet, mobile airtime & telecom'],
  ['Office Supplies', 'Stationery, paper, printing, toner & cleaning supplies'],
  ['Hardware & Materials', 'Building materials, hardware, paint, electrical & raw stock'],
  ['Equipment & IT', 'Electronics, laptops, printers, software, machinery & furniture'],
  ['Health & Pharmacy', 'Pharmacies, clinics, medicine, optical & medical supplies'],
  ['Services & Travel', 'Hotels, lodging, consulting, legal, security & repairs'],
  ['Other & General', 'General or uncategorized commercial goods & services']
].map(([label, description]) => ({ label, description }));
export const CATEGORIES = VAT_CATEGORIES.map((c) => c.label);
export const DEFAULT_CATEGORY = 'Other & General';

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
/** Column 4: the goods description, else the category (the phone no longer falls back to the first item name). */
export function resolveNatureOfGoods(claim) {
  const g = str(claim.goodsDescription).trim();
  if (g) return g;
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
    dueDateIso: `${due.getFullYear()}-${pad2(due.getMonth() + 1)}-${pad2(due.getDate())}`,
    daysRemaining,
    isUrgent: daysRemaining <= 5,
    // FilingDeadlineHelper.kt: DUE_TODAY, URGENT (3 days or less), SOON (7 or less), CALM
    urgency: daysRemaining === 0 ? 'DUE_TODAY' : daysRemaining <= 3 ? 'URGENT' : daysRemaining <= 7 ? 'SOON' : 'CALM'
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

// An SDC / CIS token names the supplier's EBM machine, not an individual receipt.
const isMachineIdToken = (token) => /^(SDC|CIS)/i.test(token) && !token.includes('/');

function hasInvoiceNumberPart(claim) {
  const inv = str(claim.invoiceNumber).trim();
  if (!inv || !/\d/.test(inv)) return false;
  const tokens = inv.split('/').map((t) => t.trim()).filter(Boolean);
  return tokens.some((t) => !isMachineIdToken(t) && /\d/.test(t));
}

function ebmIdentifiersMatch(cand, exist, sameDate) {
  const a = normalizeEbmIdentifier(cand.invoiceNumber, cand.sdcId);
  const b = normalizeEbmIdentifier(exist.invoiceNumber, exist.sdcId);
  if (!a || !b) return false;
  const ta = ebmTokens(cand.invoiceNumber, cand.sdcId);
  const tb = ebmTokens(exist.invoiceNumber, exist.sdcId);
  if (!ta.length || !tb.length) return false;
  // An SDC ID alone identifies the supplier's machine, not an invoice: repeat purchases share TIN + SDC ID.
  const hasReceipt = (tokens) => tokens.some((t) => !isMachineIdToken(t) && /\d/.test(t));
  if (!hasReceipt(ta) || !hasReceipt(tb)) return false;
  if (a === b) return true;
  const sa = new Set(ta), sb = new Set(tb);
  if (sa.size === sb.size && [...sa].every((t) => sb.has(t))) return true;
  if (sameDate) {
    const shared = ta.filter((t) => sb.has(t) && !isMachineIdToken(t) && t.length >= 3 && /\d/.test(t));
    if (shared.length) {
      const aSdc = ta.some(isMachineIdToken);
      const bSdc = tb.some(isMachineIdToken);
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
  INVOICE_NUMBER: 'SDC Receipt # (digits/digits)',
  SDC_ID: 'SDC Machine ID',
  INVOICE_DATE: 'Invoice Date',
  TAXABLE_A: 'Total A-EX (Exempt 0%)',
  TAXABLE_BASE: 'Tax Class B Base (Excl. VAT)',
  VAT_AMOUNT: 'Total TAX B (18% VAT)',
  TOTAL_AMOUNT: 'Total Bill Amount',
  BUYER_TIN: 'Buyer / Claimant TIN',
  QR_CODE: 'RRA Receipt QR Control',
  EXPORT_FORMAT: 'RRA .txt Export Safety'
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

// ---------- SDC receipt numbers and the TIN database (LiveReceiptParser, TinDirectoryVerifier) ----------

/**
 * Official SDC receipt number (LiveReceiptParser.sanitizeSdcReceiptNumberPair, EBM-App 2.0):
 * "47122/47814 NS" -> "47122/47814", "SDC001/47122/47814NR" -> "47122/47814", "47122 NS" -> "47122". Dates give "".
 */
export function sanitizeSdcReceiptNumberPair(raw) {
  const t = str(raw).trim();
  if (!t) return '';
  const w = t.replace(/^(?:SDC|5DC|CIS)[A-Z0-9]{3,16}\s*\/\s*/i, '').trim();
  if (/^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/.test(w) || /^20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(w)) return '';
  const m = w.match(/(?<![A-Za-z0-9])(\d{1,10})\s*\/\s*(\d{1,10})\s*[A-Za-z]*$/) ||
    w.match(/(?<![A-Za-z0-9])(\d{1,10})\s*\/\s*(\d{1,10})(?:\s*[A-Za-z]{1,4})?(?![\d/])/);
  if (m) return `${m[1]}/${m[2]}`;
  const one = w.match(/^(\d{1,10})(?:\s*(?:NS|NR|CS|CR|TS|TR))?$/i);
  return one ? one[1] : '';
}

/** First number of the receipt pair, compared with the RRA receipt QR ("47122/47814" -> "47122"). */
export function extractFirstSdcNumber(raw) {
  const pair = sanitizeSdcReceiptNumberPair(raw);
  return pair ? pair.split('/')[0] : '';
}

// ---------- RRA receipt QR (RraReceiptQrParser.kt): ddmmyyyy#hhmmss#sdc_id#sdc_receipt_number#internal_data#receipt_signature

const QR_EMBEDDED = /(\d{8}#\d{6}#[A-Za-z0-9\-_]{4,24}#[0-9]{1,12}(?:\/[0-9]{1,12})?#[A-Za-z0-9-]{6,40}#[A-Za-z0-9-]{6,40})/;

/** Parses the 6-part RRA receipt QR payload kept in rraVerificationCode, or null when it is not one. */
export function parseRraQr(raw) {
  const compact = str(raw).trim().replace(/[\r\n]/g, '').trim();
  if (!compact) return null;
  let cand = compact;
  if (!((compact.match(/#/g) || []).length === 5 && /^\d{8}#/.test(compact))) {
    const m = compact.match(QR_EMBEDDED);
    if (!m) return null;
    cand = m[1];
  }
  const parts = cand.split('#').map((x) => x.trim());
  if (parts.length !== 6) return null;
  const [rawDate, rawTime] = parts;
  const sdcId = parts[2].toUpperCase().replace(/ /g, '');
  const internalData = parts[4].toUpperCase().replace(/ /g, '');
  const receiptSignature = parts[5].toUpperCase().replace(/ /g, '');
  if (!/^\d{8}$/.test(rawDate)) return null;
  const d = +rawDate.slice(0, 2), mo = +rawDate.slice(2, 4), y = +rawDate.slice(4, 8);
  if (y < 2015 || y > 2099 || mo < 1 || mo > 12 || d < 1 || d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return null;
  if (!/^\d{6}$/.test(rawTime)) return null;
  const hh = +rawTime.slice(0, 2), mi = +rawTime.slice(2, 4), ss = +rawTime.slice(4, 6);
  if (hh > 23 || mi > 59 || ss > 59) return null;
  if (sdcId.length < 4 || sdcId.length > 24 || !/^[A-Za-z0-9\-_]+$/.test(sdcId)) return null;
  const receipt = parts[3].split('/')[0].replace(/\D/g, '');
  if (!receipt || receipt.length > 12) return null;
  if (internalData.length < 6 || !/^[A-Za-z0-9-]+$/.test(internalData)) return null;
  if (receiptSignature.length < 6 || !/^[A-Za-z0-9-]+$/.test(receiptSignature)) return null;
  return {
    rawPayload: cand, rawDateDmy: rawDate, rawTimeHms: rawTime,
    invoiceDateIso: `${y}-${pad2(mo)}-${pad2(d)}`, invoiceTime: `${pad2(hh)}:${pad2(mi)}:${pad2(ss)}`,
    sdcId, sdcReceiptNumber: receipt, internalData, receiptSignature,
    canonicalPayload: `${rawDate}#${rawTime}#${sdcId}#${receipt}#${internalData}#${receiptSignature}`
  };
}

/** Machine part of an EBM number: "SDC0140/289436" -> "SDC0140" (ReceiptQaAnalyzer.extractNormalizedSdcId). */
export function extractNormalizedSdcId(sdcId, invoiceNumber) {
  const explicit = str(sdcId).trim().toUpperCase().replace(/\s+/g, '');
  if (explicit.startsWith('SDC') || explicit.startsWith('CIS')) return explicit.split('/')[0];
  const inv = str(invoiceNumber).trim().toUpperCase().replace(/\s+/g, '');
  if ((inv.startsWith('SDC') || inv.startsWith('CIS')) && inv.includes('/')) return inv.split('/')[0];
  return '';
}

const TIN_GENERIC_NAMES = new Set(['', 'unknown', 'unknown supplier', 'unknown trader', 'scanned ebm supplier', 'supplier', 'merchant', 'n/a', 'manual draft']);
const TIN_LEGAL_SUFFIX = new Set(['ltd', 'limited', 'plc', 'inc', 'sarl', 'sa', 'rwanda', 'rw', 'co', 'company', 'group', 'ltd.']);

export const isMeaningfulName = (raw) => { const t = str(raw).trim(); return t.length >= 3 && !TIN_GENERIC_NAMES.has(t.toLowerCase()); };

export function normalizeCompanyName(raw) {
  return str(raw).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((t) => t && !TIN_LEGAL_SUFFIX.has(t)).join(' ').trim();
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a) return b.length;
  if (!b) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}

export function areCompanyNamesEquivalent(a, b) {
  const na = normalizeCompanyName(a), nb = normalizeCompanyName(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const shorter = na.length <= nb.length ? na : nb;
  const longer = na.length > nb.length ? na : nb;
  if (shorter.length >= 5 && longer.includes(shorter)) return true;
  return levenshtein(na, nb) <= (shorter.length >= 9 ? 2 : 1);
}

/** Saved merchants first, then verified claims (most frequent clean name), then purchase codes. */
export function buildTinDirectory(suppliers = [], claims = [], purchaseCodes = []) {
  const byTin = new Map();
  suppliers.forEach((s) => { const tin = digits(s.tin), name = str(s.name).trim(); if (tin.length === 9 && isMeaningfulName(name) && !byTin.has(tin)) byTin.set(tin, { tin, canonicalName: name, sourceLabel: 'Saved Merchants' }); });
  const groups = new Map();
  claims.filter((c) => c.verified && digits(c.supplierTin).length === 9 && isMeaningfulName(c.supplierName))
    .forEach((c) => { const t = digits(c.supplierTin); if (!groups.has(t)) groups.set(t, []); groups.get(t).push(c); });
  groups.forEach((group, tin) => {
    if (byTin.has(tin)) return;
    const counts = new Map();
    group.forEach((c) => { const n = str(c.supplierName).trim(); counts.set(n, (counts.get(n) || 0) + 1); });
    let canonical = '', best = 0;
    counts.forEach((n, name) => { if (n > best) { best = n; canonical = name; } });
    if (isMeaningfulName(canonical)) byTin.set(tin, { tin, canonicalName: canonical, sourceLabel: 'Verified Claims' });
  });
  purchaseCodes.forEach((c) => { const tin = digits(c.supplierTin), name = str(c.supplierName).trim(); if (tin.length === 9 && isMeaningfulName(name) && !byTin.has(tin)) byTin.set(tin, { tin, canonicalName: name, sourceLabel: 'Purchase Codes' }); });
  return [...byTin.values()];
}

/** outcome: VERIFIED_MATCH | NAME_MISMATCH_FOR_TIN | TIN_MISMATCH_FOR_NAME | NEW_SUPPLIER */
export function verifyTinAgainstDirectory(scannedTin, scannedName, directory) {
  const tin = digits(scannedTin), name = str(scannedName).trim();
  const base = { scannedTin: tin, scannedName: name, matchedEntry: null, message: '' };
  if (!directory.length) return { ...base, outcome: 'NEW_SUPPLIER' };
  if (tin.length === 9) {
    const e = directory.find((d) => d.tin === tin);
    if (e) {
      return isMeaningfulName(name) && areCompanyNamesEquivalent(name, e.canonicalName)
        ? { ...base, outcome: 'VERIFIED_MATCH', matchedEntry: e, message: `TIN ${tin} verified as ${e.canonicalName} (${e.sourceLabel}).` }
        : { ...base, outcome: 'NAME_MISMATCH_FOR_TIN', matchedEntry: e, message: `TIN ${tin} is registered to "${e.canonicalName}" in your ${e.sourceLabel}, but this scan read "${name || 'blank'}".` };
    }
  }
  if (isMeaningfulName(name)) {
    const e = directory.find((d) => areCompanyNamesEquivalent(name, d.canonicalName));
    if (e && (!tin || e.tin !== tin)) return { ...base, outcome: 'TIN_MISMATCH_FOR_NAME', matchedEntry: e, message: `"${e.canonicalName}" is linked to TIN ${e.tin} in your ${e.sourceLabel}, not "${tin || 'missing'}".` };
  }
  return { ...base, outcome: 'NEW_SUPPLIER' };
}

// ---------- standard categories and the offline goods categorizer (VatCategory.normalize, LocalGoodsCategorizer.kt)

const CAT_KEY = (raw) => str(raw).trim().toLowerCase().replace(/[éèê]/g, 'e').replace(/ and /g, ' & ').replace(/\s+/g, ' ');
const BROAD_LEGACY = new Set(['', 'local goods / services', 'local goods/services', 'local goods', 'local purchase', 'general goods & services', 'general goods and services', 'operating & admin expenses', 'operating and admin expenses', 'imported supplies', 'other / general', 'other', 'general', 'misc', 'miscellaneous']);
const GOODS_PLACEHOLDERS = new Set(['', 'goods', 'general', 'items', 'purchase', 'local purchase', 'local goods / services', 'local goods/services', 'other / general', 'other & general', 'misc', 'miscellaneous', 'products', 'services']);

const GOODS_RULES = [
  ['Groceries', 'Groceries', ['SUPERMARKET', 'SIMBA', 'SAWA CITI', 'WOODLAND', 'NAIVAS', 'CARREFOUR', 'HYPERMARKET', 'MINI MARKET', 'MINIMARKET', 'GROCERY', 'GROCERIES', 'GROCER', 'ALIMENTATION', 'FOOD STORE', 'BAKERY', 'BOULANGERIE', 'PATISSERIE', 'BREAD', 'MILK', 'SUGAR', 'RICE', 'FLOUR', 'COOKING OIL', 'BEVERAGE', 'MINERAL WATER', 'JUICE', 'SNACKS', 'DAIRY', 'BUTCHERY', 'PROVISIONS', 'INYANGE', 'FRUITS', 'VEGETABLES', 'YOGURT', 'CHEESE']],
  ['Restaurant & Café', 'Restaurant & Café', ['RESTAURANT', 'CAFE', 'CAFÉ', 'COFFEE SHOP', 'COFFEE HOUSE', 'BOURBON', 'JAVA HOUSE', 'QUESTION COFFEE', 'SHOKOLA', 'CAMELIA', 'MEZE FRESH', 'BISTRO', 'BRASSERIE', 'KITCHEN', 'CATERING', 'PIZZA', 'BURGER', 'GRILL', 'LOUNGE', 'BAR', 'PUB', 'BUFFET', 'DINING', 'DINER', 'EATERY', 'TAKEAWAY', 'FAST FOOD', 'ESPRESSO', 'CAPPUCCINO', 'LATTE', 'BROCHETTE']],
  ['Fuel & Lubricants', 'Fuel & Transport', ['FUEL', 'PETROL', 'DIESEL', 'GASOLINE', 'ESSENCE', 'MAZOUT', 'SP STATION', 'ENGEN', 'TOTALENERGIES', 'TOTAL RWANDA', 'MOUNT MERU', 'HASHI', 'ORYX', 'KOBIL', 'LAKE PETROLEUM', 'SOURCE OIL', 'LUBRICANT', 'MOTOR OIL', 'GAS STATION', 'SERVICE STATION']],
  ['Vehicle Parts & Maintenance', 'Fuel & Transport', ['GARAGE', 'MOTORS', 'AUTO PARTS', 'SPARE PARTS', 'TYRE', 'TIRE', 'BATTERY', 'BRAKE', 'FILTER', 'CAR WASH', 'MECHANIC', 'SERVICE CENTER', 'AUTOMOBILE', 'TOYOTA', 'AKAGERA MOTORS']],
  ['Transport & Logistics', 'Fuel & Transport', ['LOGISTICS', 'COURIER', 'DHL', 'FEDEX', 'FREIGHT', 'CARGO', 'DELIVERY', 'SHIPPING', 'TRANSPORT', 'MOVERS', 'CLEARING', 'FORWARDING', 'AIRLINE', 'RWANDAIR', 'PARKING']],
  ['Telecom & Internet Services', 'Utilities & Telecom', ['MTN', 'AIRTEL', 'LIQUID TELECOM', 'CANALBOX', 'STARLINK', 'KT RWANDA', 'TELECOM', 'INTERNET', 'FIBER', 'AIRTIME', 'DATA BUNDLE', 'WIFI', 'HOSTING']],
  ['Electricity & Water Utilities', 'Utilities & Telecom', ['REG', 'EUCL', 'WASAC', 'ELECTRICITY', 'POWER', 'WATER BILL', 'UTILITY', 'SOLAR']],
  ['Office Supplies & Stationery', 'Office Supplies', ['STATIONERY', 'PAPETERIE', 'BOOKSHOP', 'OFFICE SUPPLIES', 'OFFICE MART', 'TONER', 'INK', 'CARTRIDGE', 'PAPER', 'A4', 'NOTEBOOK', 'PEN', 'MARKER', 'FOLDER', 'ENVELOPE', 'PRINTING', 'PHOTOCOPY', 'BINDING', 'STAPLER']],
  ['Cleaning & Hygiene Supplies', 'Office Supplies', ['CLEANING', 'DETERGENT', 'SOAP', 'BLEACH', 'DISINFECTANT', 'SANITIZER', 'TISSUE', 'TOILET PAPER', 'MOP', 'BROOM', 'LAUNDRY', 'HYGIENE']],
  ['Hardware & Building Materials', 'Hardware & Materials', ['HARDWARE', 'QUINCAILLERIE', 'CEMENT', 'CIMERWA', 'PRIME CEMENT', 'STEEL', 'IRON SHEET', 'PAINT', 'PLUMBING', 'ELECTRICAL', 'CABLE', 'WIRE', 'PIPE', 'TIMBER', 'PLYWOOD', 'NAILS', 'SCREWS', 'TILES', 'CONSTRUCTION', 'BUILDING', 'TOOLS', 'DRILL', 'BOLT', 'VALVE', 'LIGHTING', 'BULB', 'SWITCH']],
  ['Electronics & IT Equipment', 'Equipment & IT', ['ELECTRONICS', 'COMPUTER', 'LAPTOP', 'PRINTER', 'ROUTER', 'MODEM', 'MONITOR', 'KEYBOARD', 'MOUSE', 'SERVER', 'PHONE', 'TABLET', 'CHARGER', 'ADAPTER', 'SSD', 'HARD DRIVE', 'FLASH DISK', 'SOFTWARE', 'TECH', 'IT SOLUTIONS', 'DIGITAL']],
  ['Furniture & Office Fixtures', 'Equipment & IT', ['FURNITURE', 'CHAIR', 'DESK', 'TABLE', 'CABINET', 'SHELF', 'SOFA', 'MATTRESS', 'INTERIOR']],
  ['Pharmacy & Medical Supplies', 'Health & Pharmacy', ['PHARMACY', 'PHARMACIE', 'CLINIC', 'HOSPITAL', 'MEDICAL', 'HEALTH', 'DIAGNOSTIC', 'DENTAL', 'OPTICAL', 'LABORATORY', 'MEDICINE', 'TABLETS', 'SYRUP', 'BANDAGE', 'FIRST AID', 'VINE PHARMACY', 'GOODLIFE']],
  ['Hotel & Accommodation', 'Services & Travel', ['HOTEL', 'RESORT', 'LODGE', 'GUEST HOUSE', 'APARTMENTS', 'ACCOMMODATION', 'CONFERENCE', 'ROOM CHARGE', 'MARRIOTT', 'SERENA', 'RADISSON', 'MILLE COLLINES']],
  ['Security & Professional Services', 'Services & Travel', ['SECURITY', 'GUARD', 'CONSULTING', 'AUDIT', 'ACCOUNTING', 'LEGAL', 'ADVOCATES', 'INSURANCE', 'MAINTENANCE', 'REPAIR', 'AGENCY', 'MARKETING']]
].map(([goodsLabel, category, keywords]) => ({ goodsLabel, category, keywords }));

export const isGenericGoodsPlaceholder = (d) => { const c = str(d).trim().toLowerCase(); return c.length < 3 || GOODS_PLACEHOLDERS.has(c); };

/** Best standard category from supplier name (weight 3) and other text (weight 1), or null. */
export function inferStandardCategoryFromText(supplierName = '', extraText = '') {
  const sup = str(supplierName).toUpperCase(), body = str(extraText).slice(0, 1500).toUpperCase();
  if (!sup.trim() && !body.trim()) return null;
  let best = null, bestScore = 0;
  for (const r of GOODS_RULES) {
    const score = r.keywords.filter((k) => sup.includes(k)).length * 3 + r.keywords.filter((k) => body.includes(k)).length;
    if (score > bestScore) { best = r; bestScore = score; }
  }
  return best ? best.category : null;
}

/** Maps any legacy or free-form category to one of the 10 standard labels (VatCategory.normalize). */
export function normalizeCategory(rawCategory, supplierName = '', goodsDescription = '') {
  const key = CAT_KEY(rawCategory);
  const exact = CATEGORIES.find((l) => CAT_KEY(l) === key);
  if (key && exact) return exact;
  const hasContext = str(supplierName).trim() || str(goodsDescription).trim();
  if (BROAD_LEGACY.has(key) && hasContext) { const c = inferStandardCategoryFromText(supplierName, goodsDescription); if (c) return c; }
  if (key) {
    const has = (...w) => w.some((x) => key.includes(x));
    if (has('grocery', 'groceries', 'supermarket', 'food store', 'provisions', 'bakery', 'drinks & dairy')) return 'Groceries';
    if (has('restaurant', 'cafe', 'coffee', 'dining', 'catering', 'bistro', 'meal', 'bar')) return 'Restaurant & Café';
    if (has('fuel', 'petrol', 'diesel', 'transport', 'logistics', 'vehicle', 'auto', 'garage', 'taxi')) return 'Fuel & Transport';
    if (has('utilit', 'telecom', 'electric', 'water', 'internet', 'airtime')) return 'Utilities & Telecom';
    if (has('office', 'stationery', 'printing', 'cleaning', 'hygiene')) return 'Office Supplies';
    if (has('hardware', 'building', 'construction', 'raw material', 'inventory', 'cement', 'paint', 'material')) return 'Hardware & Materials';
    if (has('equipment', 'capital asset', 'machinery', 'electronic', 'computer', 'laptop', 'furniture', 'it ') || key === 'it' || key.endsWith(' it')) return 'Equipment & IT';
    if (has('health', 'pharmacy', 'medical', 'clinic', 'hospital', 'dental', 'optical')) return 'Health & Pharmacy';
    if (has('hotel', 'travel', 'lodging', 'accommodation', 'consult', 'legal', 'security', 'insurance', 'professional') ||
      (key.includes('service') && !key.includes('local goods') && !key.includes('general goods'))) return 'Services & Travel';
    if (key === 'operating & admin expenses') return 'Office Supplies';
  }
  if (hasContext) { const c = inferStandardCategoryFromText(supplierName, goodsDescription); if (c) return c; }
  return DEFAULT_CATEGORY;
}

export const claimCategory = (c) => normalizeCategory(c.category, c.supplierName, c.goodsDescription);

function modeOf(values) {
  const counts = new Map();
  values.forEach((v) => counts.set(v, (counts.get(v) || 0) + 1));
  let best = null, n = 0;
  counts.forEach((c, v) => { if (c > n) { n = c; best = v; } });
  return best;
}

/** Offline Nature of Goods and category: same-TIN history first, then keyword rules, then the saved merchant. Returns [goods, category]. */
export function inferGoodsSummaryAndCategory({ supplierName = '', supplierTin = '', itemNames: names = [], rawOcrText = '', historicalClaims = [], suppliers = [] } = {}) {
  const tin = digits(supplierTin);
  if (tin.length === 9 && historicalClaims.length) {
    const sameTin = historicalClaims.filter((c) => digits(c.supplierTin) === tin);
    const preferred = sameTin.some((c) => c.verified) ? sameTin.filter((c) => c.verified) : sameTin;
    const topGoods = modeOf(preferred.map((c) => resolveNatureOfGoods(c).trim()).filter((g) => !isGenericGoodsPlaceholder(g)));
    const rawCat = modeOf(preferred.map((c) => str(c.category).trim()).filter(Boolean)) ||
      str(suppliers.find((x) => digits(x.tin) === tin)?.category).trim();
    if (topGoods) return [topGoods, normalizeCategory(rawCat, supplierName, topGoods)];
  }
  const sup = str(supplierName).toUpperCase();
  const body = (names.map((n) => `${n} `).join('') + str(rawOcrText).slice(0, 1500)).toUpperCase();
  const matched = GOODS_RULES.map((r) => {
    const sh = r.keywords.filter((k) => sup.includes(k)).length, bh = r.keywords.filter((k) => body.includes(k)).length;
    return { r, score: sh * 3 + bh, hits: sh + bh };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  if (matched.length) {
    const primary = matched[0].r;
    if (matched.length >= 2 && matched[1].hits >= 2) {
      const a = primary.goodsLabel.split(' &')[0], b = matched[1].r.goodsLabel.split(' &')[0];
      if (a.toLowerCase() !== b.toLowerCase() && primary.category !== 'Groceries' && primary.category !== 'Restaurant & Café') return [`${a} & ${b}`, primary.category];
    }
    return [primary.goodsLabel, primary.category];
  }
  const dir = suppliers.find((x) => (tin.length === 9 && digits(x.tin) === tin) || (str(supplierName).trim() && str(x.name).toLowerCase() === str(supplierName).trim().toLowerCase()));
  const cat = str(dir?.category).trim() ? normalizeCategory(dir.category, supplierName) : DEFAULT_CATEGORY;
  const goods = { 'Groceries': 'Groceries', 'Restaurant & Café': 'Restaurant & Café', 'Fuel & Transport': 'Fuel & Transport', 'Utilities & Telecom': 'Utilities & Telecom', 'Office Supplies': 'Office Supplies', 'Hardware & Materials': 'Hardware & Materials', 'Equipment & IT': 'Equipment & Machinery', 'Health & Pharmacy': 'Pharmacy & Medical', 'Services & Travel': 'Services & Travel' }[cat];
  return goods ? [goods, cat] : ['Commercial Goods & Services', DEFAULT_CATEGORY];
}

// ---------- receipt QA analyzer (ReceiptQaAnalyzer.kt, EBM-App 2.0: 14 offline checks, readiness score, suggested fixes)

const DEDUCTIBILITY_RISK = [
  ['Alcohol / Bar / Entertainment', ['ALCOHOL', 'BEER', 'WINE', 'WHISKY', 'WHISKEY', 'VODKA', 'GIN', 'LIQUOR', 'BAR ', ' PUB', 'NIGHTCLUB', 'LOUNGE', 'COCKTAIL', 'ENTERTAINMENT', 'AMSTEL', 'PRIMUS', 'MUTZIG']],
  ['Restaurant / Dining / Meals', ['RESTAURANT', 'DINING', 'CAFE', 'BISTRO', 'PIZZA', 'BURGER', 'GRILL', 'CATERING', 'MEAL']],
  ['Personal / Luxury / Cosmetics', ['COSMETICS', 'PERFUME', 'JEWELRY', 'JEWELLERY', 'SALON', 'SPA ', 'BARBER', 'GYM', 'FITNESS']]
];
export const QA_TOTAL_CHECKS = 14;

const isoOf = (dt) => `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;

/**
 * Offline RRA checks, as the phone's Verify screen runs them. Each alert may carry suggestedValue and
 * suggestedFieldKey (a QA field key such as "invoice_number") so the fix can be applied in one tap.
 * context: { knownSuppliers, knownClaims, knownPurchaseCodes } enables the TIN database, history and outlier checks.
 */
export function analyzeQa(claim, expectedBuyerTin = '', referenceDate = new Date(), context = {}) {
  const { knownSuppliers = [], knownClaims = [], knownPurchaseCodes = [] } = context;
  const alerts = [];
  const add = (field, severity, shortBadge, message, suggestedValue = '', suggestedFieldKey = '') =>
    alerts.push({ field, severity, shortBadge, message, suggestedValue: str(suggestedValue), suggestedFieldKey: suggestedValue ? suggestedFieldKey : '' });
  const supTin = digits(claim.supplierTin);
  const buyTin = digits(claim.customerTin);
  const expTin = digits(expectedBuyerTin);
  const fmt = formatRraDecimal;

  const others = knownClaims.filter((c) => c.id !== claim.id && c.claimId !== claim.claimId);
  const tinVerification = knownSuppliers.length || others.length || knownPurchaseCodes.length
    ? verifyTinAgainstDirectory(supTin, claim.supplierName, buildTinDirectory(knownSuppliers, others, knownPurchaseCodes))
    : null;
  const match = tinVerification?.matchedEntry || null;

  // 0. RRA receipt QR control
  const qr = parseRraQr(claim.rraVerificationCode);
  if (qr) {
    const first = extractFirstSdcNumber(claim.invoiceNumber);
    if (first && first !== qr.sdcReceiptNumber) add('INVOICE_NUMBER', 'CRITICAL', 'QR Receipt # ≠ OCR', `RRA QR encodes receipt # "${qr.sdcReceiptNumber}", but form has "${str(claim.invoiceNumber).trim()}". First number must match the QR receipt number.`, qr.sdcReceiptNumber, 'invoice_number');
    const cur = extractNormalizedSdcId(claim.sdcId, claim.invoiceNumber);
    if (cur && cur.toUpperCase() !== qr.sdcId.toUpperCase()) add('SDC_ID', 'CRITICAL', 'QR SDC ≠ OCR', `RRA QR encodes SDC ID "${qr.sdcId}", but form has "${cur}".`, qr.sdcId, 'sdc_id');
    const d = str(claim.invoiceDate).trim();
    const iso = normalizeLooseDateToIso(d) || d;
    if (iso && iso !== qr.invoiceDateIso) add('INVOICE_DATE', 'CRITICAL', 'QR Date ≠ OCR', `RRA QR encodes date ${qr.invoiceDateIso}, but form has ${iso}.`, qr.invoiceDateIso, 'invoice_date');
  } else if (str(claim.rraVerificationCode).includes('#')) {
    add('QR_CODE', 'DOUBLE_CHECK', 'QR format', "Receipt QR payload does not match RRA's 6-part format (ddmmyyyy#hhmmss#sdc_id#sdc_receipt_number#internal_data#receipt_signature) — re-scan the receipt QR.");
  }

  // 1. Supplier TIN
  if (!supTin) add('SUPPLIER_TIN', 'CRITICAL', 'Missing TIN', 'Supplier 9-digit TIN was not detected — enter it from the top of the EBM receipt.');
  else if (supTin.length !== 9) add('SUPPLIER_TIN', 'CRITICAL', `${supTin.length}/9 digits`, `RRA requires an exact 9-digit Supplier TIN (found ${supTin.length} digits).`);
  else if (buyTin.length === 9 && supTin === buyTin) add('SUPPLIER_TIN', 'CRITICAL', 'Same as Buyer', 'Supplier TIN matches your Buyer TIN — double-check you did not scan your own TIN as the seller.');
  else if (str(claim.supplierTin).trim() !== supTin) add('SUPPLIER_TIN', 'DOUBLE_CHECK', 'Extra chars', `Supplier TIN contains non-digit characters — clean to digits only (${supTin}).`, supTin, 'supplier_tin');
  else if (tinVerification?.outcome === 'TIN_MISMATCH_FOR_NAME') add('SUPPLIER_TIN', 'CRITICAL', 'TIN DB mismatch', tinVerification.message, match?.tin || '', 'supplier_tin');

  // 2. Supplier name and the TIN database
  const name = str(claim.supplierName).trim();
  if (GENERIC_SUPPLIER.has(name.toLowerCase())) {
    add('SUPPLIER_NAME', 'CRITICAL', 'Missing name', match
      ? `Supplier name is blank, but TIN ${supTin} belongs to "${match.canonicalName}" in your TIN database.`
      : 'Supplier registered name is missing or generic — verify the business name on the receipt.', match?.canonicalName || '', 'supplier_name');
  } else if (tinVerification?.outcome === 'NAME_MISMATCH_FOR_TIN') add('SUPPLIER_NAME', 'CRITICAL', 'Name ≠ TIN DB', tinVerification.message, match?.canonicalName || '', 'supplier_name');
  else if (name.length < 3 || /^[\d\s]+$/.test(name)) add('SUPPLIER_NAME', 'DOUBLE_CHECK', 'Double-check', 'Supplier name looks unusually short or numeric — double-check against the receipt header.');

  // 3. Nature of goods, offline suggestion and the Law No. 049/2023 deductibility advisory
  const nature = resolveNatureOfGoods(claim).trim();
  if (GENERIC_GOODS.has(nature.toLowerCase()) || nature.length < 3) {
    const [suggested] = inferGoodsSummaryAndCategory({ supplierName: claim.supplierName, supplierTin: supTin, historicalClaims: others, suppliers: knownSuppliers });
    add('GOODS_DESCRIPTION', 'DOUBLE_CHECK', 'Generic goods', `Nature of Goods is generic ("${nature || 'empty'}") — suggested category: "${suggested}".`, suggested, 'goods_description');
  } else {
    const text = ` ${str(claim.supplierName)} ${nature} `.toUpperCase();
    const risk = DEDUCTIBILITY_RISK.find(([, kws]) => kws.some((k) => text.includes(k)));
    if (risk) add('GOODS_DESCRIPTION', 'DOUBLE_CHECK', 'VAT eligibility', `Deductibility advisory (Law No. 049/2023): "${risk[0]}" expenses are often non-deductible for input VAT unless directly tied to taxable business resale — confirm before filing.`);
  }

  // 4. Official SDC receipt # (full digits/digits, trailing letters and SDC prefix removed)
  const inv = str(claim.invoiceNumber).trim(), sdc = str(claim.sdcId).trim();
  const cleanPair = sanitizeSdcReceiptNumberPair(inv);
  const trailing = /\d+(?:\s*\/\s*\d+)?\s*[A-Za-z]+$/.test(inv);
  const sdcPrefix = /^(?:SDC|5DC|CIS)[A-Z0-9]{3,16}\s*\//i.test(inv);
  const cleanFull = /^\d{1,10}(?:\/\d{1,10})?$/.test(inv);
  if (!inv && !sdc) add('INVOICE_NUMBER', 'CRITICAL', 'Missing SDC #', 'Official SDC receipt number (e.g. 47122/47814 under SDC INFORMATION) is required — pick it from the receipt photo or scan the QR.', qr?.sdcReceiptNumber || '', 'invoice_number');
  else if ((trailing || sdcPrefix) && cleanPair && cleanPair !== inv) add('INVOICE_NUMBER', 'DOUBLE_CHECK', 'Clean SDC #', `Remove SDC prefix/trailing letters from SDC receipt # (use "${cleanPair}" instead of "${inv}").`, cleanPair, 'invoice_number');
  else if (inv && (!/\d/.test(inv) || (sdc && !cleanFull))) add('INVOICE_NUMBER', 'DOUBLE_CHECK', 'Check format', `SDC receipt # "${inv}" should be digits/digits (e.g. 47122/47814) with trailing letters removed — verify against the SDC footer.`, cleanPair, 'invoice_number');
  else if (inv && inv.length < 2) add('INVOICE_NUMBER', 'DOUBLE_CHECK', 'Short #', `Receipt # "${inv}" looks unusually short — verify against the SDC footer or QR code.`);

  // 4b. The same TIN normally keeps the same SDC ID: only the receipt number changes
  const currentSdc = extractNormalizedSdcId(claim.sdcId, claim.invoiceNumber);
  if (currentSdc && supTin.length === 9 && others.length) {
    const onOtherTin = others
      .filter((c) => { const t = digits(c.supplierTin); return t.length === 9 && t !== supTin; })
      .sort((a, b) => Number(!!b.verified) - Number(!!a.verified))
      .find((c) => extractNormalizedSdcId(c.sdcId, c.invoiceNumber) === currentSdc);
    if (onOtherTin) {
      const otherTin = digits(onOtherTin.supplierTin);
      const otherName = str(onOtherTin.supplierName).trim() || 'another supplier';
      add('SDC_ID', 'CRITICAL', 'SDC ≠ TIN history', `Note: ${currentSdc} was previously linked to TIN ${otherTin} (${otherName}), not TIN ${supTin}. Normally repeat invoices share the same TIN and SDC ID with a different receipt number — double-check both the Supplier TIN and SDC ID.`);
    } else {
      const sameTin = others.filter((c) => digits(c.supplierTin) === supTin);
      const ids = (list) => [...new Set(list.map((c) => extractNormalizedSdcId(c.sdcId, c.invoiceNumber)).filter(Boolean))];
      const verifiedIds = ids(sameTin.filter((c) => c.verified));
      const history = verifiedIds.length ? verifiedIds : ids(sameTin);
      if (history.length && !history.includes(currentSdc)) {
        add('SDC_ID', 'DOUBLE_CHECK', 'SDC changed', `Note: TIN ${supTin} previously used ${history.join(', ')}, not ${currentSdc}. Invoices from the same TIN normally keep the same SDC ID with just a different receipt number — verify this SDC ID or confirm if the merchant uses another EBM machine.`, history[0], 'sdc_id');
      }
    }
  }

  // 5. Invoice date: format, future, older than 2 years, over 65 days, claim period
  const parsed = parseFlexibleDate(claim.invoiceDate);
  if (!str(claim.invoiceDate).trim() || !parsed) {
    add('INVOICE_DATE', 'CRITICAL', 'Invalid date', 'Invoice date must be YYYY-MM-DD — confirm the date printed on the receipt.', qr?.invoiceDateIso || '', 'invoice_date');
  } else {
    const endOfToday = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate(), 23, 59, 59);
    const old = new Date(referenceDate.getTime()); old.setDate(old.getDate() - 65);
    const twoYears = new Date(referenceDate.getTime()); twoYears.setFullYear(twoYears.getFullYear() - 2);
    const iso = isoOf(parsed);
    const derived = derivePeriodFromInvoiceDate(iso, '');
    const period = str(claim.claimPeriod);
    if (parsed > endOfToday) add('INVOICE_DATE', 'CRITICAL', 'Future date', `Invoice date (${claim.invoiceDate}) is in the future — OCR may have swapped day and month.`);
    else if (parsed < twoYears) add('INVOICE_DATE', 'CRITICAL', '>2 yrs expired', `Invoice date (${claim.invoiceDate}) is older than RRA's 2-year statutory VAT claim window.`);
    else if (parsed < old) add('INVOICE_DATE', 'DOUBLE_CHECK', 'Old date', `Invoice date (${claim.invoiceDate}) is over 2 months old — verify DD/MM vs MM/DD and RRA filing eligibility.`);
    else if (/^\d{4}-\d{2}$/.test(period) && /^\d{4}-\d{2}$/.test(derived) && period !== derived) add('INVOICE_DATE', 'DOUBLE_CHECK', 'Period ≠ date', `Invoice date (${iso}) belongs to period ${derived}, but claim period is set to ${period}.`, iso, 'invoice_date');
  }

  // 6. Tax Class B base against exempt Total A-EX
  const a = Math.max(0, num(claim.taxableAmountA));
  const b = num(claim.taxableAmountB), vat = num(claim.vatAmount), total = num(claim.totalAmount);
  const otherNonVat = Math.max(0, num(claim.taxableAmountC) + num(claim.taxableAmountD));
  const r2 = (x) => Math.round(x * 100) / 100;
  if (b <= 0 && vat > 0) {
    const inferred = r2(vat / 0.18);
    add('TAXABLE_BASE', 'CRITICAL', 'Missing Tax B', `Tax Class B net base (excl. VAT) is 0, even though Total TAX B is ${fmt(vat)} RWF. Expected Tax B net = ${fmt(inferred)} RWF.`, fmt(inferred), 'taxable_base');
  } else if (b <= 0 && a <= 0) add('TAXABLE_BASE', 'CRITICAL', 'Missing base', 'Tax Class B base (Excl. VAT) is 0 — enter the net Tax B amount (= Total B-18% − Total TAX B).');

  // 7. Total TAX B: 18% on Tax Class B only, never on the grand total or Total A-EX
  const expectedVat = r2(b * 0.18);
  const vatDiff = Math.abs(vat - expectedVat);
  const totalB18 = r2(b + vat);
  if (b > 0 && vat <= 0) add('VAT_AMOUNT', 'CRITICAL', 'Zero TAX B', `Total TAX B is 0, but Tax Class B base is ${fmt(b)} RWF (18% = ${fmt(expectedVat)} RWF). If items are VAT-exempt, put them under Total A-EX instead.`, fmt(expectedVat), 'vat_amount');
  else if (b <= 0 && vat <= 0) add('VAT_AMOUNT', 'CRITICAL', 'Zero VAT', 'No 18% Tax B VAT detected — confirm whether this receipt is 100% Total A-EX (exempt, 0% VAT) or has a Total B-18% section.');
  else if (b > 0 && vat >= b) add('VAT_AMOUNT', 'CRITICAL', 'VAT too high', `Total TAX B (${Math.trunc(vat)}) is higher than Tax Class B base (${Math.trunc(b)}) — values may be swapped.`);
  else if (b > 0 && vatDiff >= 2) {
    const inclusiveNet = r2(b - vat);
    const baseInclusive = inclusiveNet > 0 && Math.abs(inclusiveNet * 0.18 - vat) <= Math.max(2, vat * 0.015);
    const impliedNetB = r2(vat / 0.18);
    const impliedTotalB18 = r2(impliedNetB + vat);
    const impliedA = r2(total - impliedTotalB18 - otherNonVat);
    const mixed = !baseInclusive && vat > 0 && vat < expectedVat - 5 && a <= 0 && impliedA >= 5;
    if (baseInclusive) add('TAXABLE_BASE', 'DOUBLE_CHECK', 'Incl. VAT in Base', `Tax Class B base (${fmt(b)}) appears to be VAT-inclusive Total B-18%. Net excl. VAT should be ${fmt(inclusiveNet)} RWF (18% = ${fmt(vat)} RWF).`, fmt(inclusiveNet), 'taxable_base');
    else if (mixed) add('VAT_AMOUNT', 'DOUBLE_CHECK', 'Split A-EX/B', `Total TAX B (${fmt(vat)} RWF) corresponds to Tax Class B net ${fmt(impliedNetB)} RWF (Total B-18% = ${fmt(impliedTotalB18)} RWF) + ${fmt(impliedA)} RWF VAT-exempt Total A-EX. Do NOT compute 18% VAT on Total A-EX or the Grand Total.`, fmt(impliedNetB), 'taxable_base');
    else add('VAT_AMOUNT', 'DOUBLE_CHECK', 'Check TAX B', `Total TAX B (${fmt(vat)}) differs from 18% of Tax Class B net base (${fmt(expectedVat)} RWF; Tax B only, excluding Total A-EX). Double-check Total B-18% & Total TAX B on the receipt.`, fmt(expectedVat), 'vat_amount');
  }

  // 8. Grand total = Total A-EX + Total B-18% (Tax B net + Total TAX B) + C + D
  const expectedGrand = r2(a + totalB18 + otherNonVat);
  const grossDiff = Math.abs(total - expectedGrand);
  const remainder = r2(total - totalB18 - otherNonVat);
  if (total <= 0) add('TOTAL_AMOUNT', 'CRITICAL', 'Missing total', 'Total bill amount is 0 — verify the final TOTAL printed on the EBM receipt.', expectedGrand > 0 ? fmt(expectedGrand) : '', 'total_amount');
  else if (a <= 0 && b > 0 && vatDiff < 2 && remainder >= 5) add('TAXABLE_A', 'DOUBLE_CHECK', 'Check A-EX', `Tax Class B 18% VAT is exact (Total B-18% = ${fmt(totalB18)} RWF). The remaining ${fmt(remainder)} RWF in Total (${fmt(total)}) is likely Total A-EX (VAT-exempt, 0% VAT) — use Fill A-EX to record it.`, fmt(remainder), 'taxable_amount_a');
  else if ((a + b + otherNonVat) > 0 && grossDiff >= 5) add('TOTAL_AMOUNT', 'DOUBLE_CHECK', 'Check total', `Total bill (${fmt(total)}) differs from Total A-EX (${fmt(a)}) + Total B-18% (${fmt(totalB18)}) = ${fmt(expectedGrand)} RWF by ${Math.trunc(grossDiff)} RWF.`, fmt(expectedGrand), 'total_amount');

  // 8b. Amount far outside this supplier's history (a 10x OCR slip)
  if (supTin.length === 9 && total > 0 && others.length) {
    const hist = others.filter((c) => digits(c.supplierTin) === supTin && num(c.totalAmount) > 0).map((c) => num(c.totalAmount));
    if (hist.length >= 2) {
      const lo = Math.min(...hist), hi = Math.max(...hist), avg = hist.reduce((t, x) => t + x, 0) / hist.length;
      if (hi > 0 && total > hi * 5) {
        const tenX = avg > 0 && total / avg >= 7.5 && total / avg <= 13.5;
        add('TOTAL_AMOUNT', 'DOUBLE_CHECK', tenX ? 'Possible 10x OCR' : 'Amount outlier', `Total (${fmt(total)} RWF) is much higher than your past ${hist.length} invoice(s) from this supplier (max ${fmt(hi)} RWF) — check for an extra trailing zero.`);
      } else if (lo >= 1000 && total < lo * 0.12) {
        add('TOTAL_AMOUNT', 'DOUBLE_CHECK', 'Possible ÷10 OCR', `Total (${fmt(total)} RWF) is far below your past ${hist.length} invoice(s) from this supplier (min ${fmt(lo)} RWF) — check for a dropped digit.`);
      }
    }
  }

  // 9. Buyer TIN
  if (buyTin.length !== 9) add('BUYER_TIN', 'CRITICAL', 'Invalid Buyer TIN', 'Buyer Claimant TIN must be 9 digits for RRA to grant input VAT credit.', expTin.length === 9 ? expTin : '', 'customer_tin');
  else if (expTin.length === 9 && buyTin !== expTin) add('BUYER_TIN', 'DOUBLE_CHECK', 'Profile mismatch', `Scanned Buyer TIN (${buyTin}) does not match your Taxpayer Profile TIN (${expTin}) — double-check before claiming.`, expTin, 'customer_tin');

  // 10. Purchase_Ver_1.1.txt safety: no pipes or line breaks
  const pipe = /[|\n]/;
  const hazard = pipe.test(str(claim.supplierName)) ? ['supplier_name', str(claim.supplierName).replace(/\|/g, ' ').replace(/\n/g, ' ').trim()]
    : pipe.test(str(claim.goodsDescription)) ? ['goods_description', str(claim.goodsDescription).replace(/\|/g, ' ').replace(/\n/g, ' ').trim()]
      : pipe.test(str(claim.invoiceNumber)) ? ['invoice_number', str(claim.invoiceNumber).replace(/\|/g, '').replace(/\n/g, '').trim()] : null;
  if (hazard) add('EXPORT_FORMAT', 'CRITICAL', 'Pipe | hazard', `Field "${hazard[0].replace(/_/g, ' ')}" contains a pipe (|) or line break that will corrupt RRA's Purchase_Ver_1.1.txt export.`, hazard[1], hazard[0]);

  const flagged = new Set(alerts.map((x) => x.field));
  const crit = alerts.filter((x) => x.severity === 'CRITICAL').length;
  const dbl = alerts.filter((x) => x.severity === 'DOUBLE_CHECK').length;
  const qrVerified = !!qr && !alerts.some((x) => x.field === 'QR_CODE' || x.shortBadge.startsWith('QR '));
  return {
    alerts,
    totalChecks: QA_TOTAL_CHECKS,
    passedChecks: Math.max(0, QA_TOTAL_CHECKS - flagged.size),
    criticalCount: crit,
    doubleCheckCount: dbl,
    needsAttention: alerts.length > 0,
    readinessScore: Math.min(100, Math.max(0, 100 - crit * 18 - dbl * 7 + (qrVerified ? 5 : 0))),
    parsedQr: qr,
    qrVerified,
    tinVerification,
    alertFor: (field) => alerts.find((x) => x.field === field) || null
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
    issues.push({ severity: 'WARNING', field: 'Total TAX B (18%)', message: `Claimed Total TAX B (${Math.trunc(num(claim.vatAmount))} RWF) differs from 18% of Tax Class B net base (${Math.trunc(b * 0.18)} RWF; exempt Total A-EX is 0% VAT).` });
  }
  const calc = num(claim.taxableAmountA) + b + num(claim.taxableAmountC) + num(claim.taxableAmountD) + num(claim.vatAmount);
  if (num(claim.totalAmount) > 0 && Math.abs(calc - num(claim.totalAmount)) > 5) {
    issues.push({ severity: 'INFO', field: 'Total Amount', message: `Sum of Total A-EX + Tax Class B + Total TAX B (${Math.trunc(calc)} RWF) vs receipt Total (${Math.trunc(num(claim.totalAmount))} RWF).` });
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
    category: DEFAULT_CATEGORY, goodsDescription: '', rraVerificationCode: '',
    sourceType: 'MANUAL', verified: false, syncStatus: 'PENDING', reportedToRra: false,
    localCreatedAtMs: now.getTime()
  };
}

/** Auto 18%: VAT = 18% of Tax B; total = base + VAT. */
export function applyAuto18(claim) {
  const b = num(claim.taxableAmountB);
  const vat = Math.round(b * 0.18 * 100) / 100;
  const nonVat = num(claim.taxableAmountA) + num(claim.taxableAmountC) + num(claim.taxableAmountD);
  const base = Math.round((b + nonVat) * 100) / 100;
  const expected = Math.round((base + vat) * 100) / 100;
  const total = num(claim.totalAmount);
  return { ...claim, vatAmount: vat, totalTaxableBase: base, totalAmount: total === 0 || Math.abs(total - expected) > 5 ? expected : total };
}

/** What the amounts say about Total A-EX versus Tax Class B (Verify screen on the phone). */
export function mixedBillHints(claim) {
  const a = Math.max(0, num(claim.taxableAmountA)), b = num(claim.taxableAmountB), vat = num(claim.vatAmount), total = num(claim.totalAmount);
  const other = Math.max(0, num(claim.taxableAmountC) + num(claim.taxableAmountD));
  const r2 = (x) => Math.round(x * 100) / 100;
  const impliedNetB = vat > 0 ? r2(vat / 0.18) : 0;
  const impliedA = r2(total - impliedNetB - vat - other);
  const missingA = r2(total - b - vat - other);
  return {
    // exact 18% on B, and the rest of the total is not recorded anywhere
    missingExemptA: a <= 0 && b > 0 && total > 0 && Math.abs(b * 0.18 - vat) < 2 && missingA >= 5 ? missingA : 0,
    // Total TAX B is right, but Tax B net swallowed the exempt items
    splitNetB: vat > 0 && b > 0 && vat < b * 0.18 - 5 && a <= 0 && impliedA >= 5 ? impliedNetB : 0,
    splitExemptA: vat > 0 && b > 0 && vat < b * 0.18 - 5 && a <= 0 && impliedA >= 5 ? impliedA : 0
  };
}

export function fillExemptA(claim) {
  const h = mixedBillHints(claim);
  if (!h.missingExemptA) return claim;
  return { ...claim, taxableAmountA: h.missingExemptA, totalTaxableBase: Math.round((h.missingExemptA + num(claim.taxableAmountB) + num(claim.taxableAmountC) + num(claim.taxableAmountD)) * 100) / 100 };
}

export function splitMixedBill(claim) {
  const h = mixedBillHints(claim);
  if (!h.splitNetB) return claim;
  return { ...claim, taxableAmountB: h.splitNetB, taxableAmountA: h.splitExemptA, totalTaxableBase: Math.round((h.splitExemptA + h.splitNetB + num(claim.taxableAmountC) + num(claim.taxableAmountD)) * 100) / 100 };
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
  if (/^\d+(,\d{1,2})?$/.test(t)) return { value: Number(t.replace(',', '.')) };
  if (/^\d+\.\d+$/.test(t)) return { value: Math.round(Number(t) * 100) / 100, warning: 'uses a dot for decimals; RRA files use a comma' };
  // Same reading as the phone: a comma followed by 3+ digits, or grouped digits, is a thousands separator.
  const grouped = t.match(/^(\d{1,3}(?:[ ,.\u00A0]\d{3})+)([.,]\d{1,2})?$/);
  if (grouped && !(grouped[2] && grouped[2][0] === grouped[1].replace(/\d/g, '')[0])) {
    return { value: Number(grouped[1].replace(/\D/g, '') + (grouped[2] ? '.' + grouped[2].slice(1) : '')), warning: 'has thousands separators; RRA files use plain digits' };
  }
  if (/^\d+,\d{3,}$/.test(t)) return { value: Number(t.replace(',', '')), warning: 'has thousands separators; RRA files use plain digits' };
  if (/^-/.test(t)) return { value: 0, error: 'is negative' };
  return { value: 0, error: 'is not a number' };
}

function ddmmyyyyToIso(t) {
  const m = str(t).trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return '';
  return validDate(+m[3], +m[2], +m[1]) ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

const NEGATIVE_STATUS = /REJECT|ERROR|INVALID|FAIL|DUPLICATE|MISMATCH|DENIED/i;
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
    const cols = raw.split('|');
    if (rows.length === 0 && dataIndex === 0 && looksLikeHeader(cols)) {
      fileIssues.push({ level: 'warn', message: `Line ${i + 1} looks like a header row. RRA files have no header; it was skipped.` });
      return;
    }
    dataIndex++;
    const row = { line: i + 1, raw, errors: [], warnings: [], note: '', sn: 0, supplierTin: '', supplierName: '', goods: '', ebmInvoice: '', rraDate: '', isoDate: '', base: 0, vat: 0, key: '' };
    rows.push(row);
    if (cols.length < 8) { row.errors.push(`Has ${cols.length} column${cols.length === 1 ? '' : 's'}; RRA expects 8 separated by |`); return; }
    // Columns after the 8th carry a status note from RRA's validator (the phone app reads them the same way).
    row.note = cols.slice(8).map((c) => c.trim()).filter(Boolean).join(' • ');
    if (row.note && NEGATIVE_STATUS.test(row.note)) row.errors.push(`Validation file flagged: ${row.note}`);
    const [snRaw, tinRaw, nameRaw, goodsRaw, invRaw, dateRaw, baseRaw, vatRaw] = cols.slice(0, 8).map((c) => c.trim());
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
    goodsDescription: str(row.goods).trim() || DEFAULT_CATEGORY, category: normalizeCategory('', row.supplierName, row.goods),
    taxableAmountB: row.base, totalTaxableBase: row.base,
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


// ---------- Gemini QA review (port of EBM-App RraVatQaSkill.kt and GeminiService.kt) ----------

export const QA_SKILL_VERSION = 'RRA-VAT-QA-v1.1';
export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
export const FALLBACK_GEMINI_MODEL = 'gemini-2.5-flash';
/** The phone's SUPPORTED_MODEL_OPTIONS (GeminiService.kt, commit 0eedec3). */
export const GEMINI_MODEL_OPTIONS = [
  { id: 'gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', tierTag: 'Balanced', description: 'Fast, reliable receipt scanning & VAT QA' },
  { id: 'gemini-2.5-pro', displayName: 'Gemini 2.5 Pro', tierTag: 'Deep Audit', description: 'Thorough reasoning for complex RRA tax checks' },
  { id: 'gemini-2.5-flash-lite', displayName: 'Gemini 2.5 Flash-Lite', tierTag: 'Quick', description: 'Lightweight & economical for bulk scans' },
  { id: 'gemini-3.8-flash', displayName: 'Gemini 3.8 Flash', tierTag: 'Latest Flash', description: 'Next-gen speed & multimodal intelligence' },
  { id: 'gemini-3.5-flash-lite', displayName: 'Gemini 3.5 Flash-Lite', tierTag: 'Ultra-Fast', description: 'Lowest latency for high-volume receipt summaries' },
  { id: 'gemini-3.1-pro-preview', displayName: 'Gemini 3.1 Pro Preview', tierTag: 'Deep Pro', description: 'Refined Pro reasoning & high factual consistency' },
  { id: 'gemini-3.1-flash-lite', displayName: 'Gemini 3.1 Flash-Lite', tierTag: 'Fast Lite', description: 'Low-latency, cost-effective multimodal model' },
  { id: 'gemini-3-flash-preview', displayName: 'Gemini 3 Flash Preview', tierTag: 'Preview', description: 'Early Gemini 3 Flash multimodal preview' },
  { id: 'gemini-3-pro-preview', displayName: 'Gemini 3 Pro Preview', tierTag: 'Preview', description: 'Advanced Gemini 3 multi-step audit reasoning' },
  { id: 'gemini-2.0-flash', displayName: 'Gemini 2.0 Flash', tierTag: 'Classic', description: 'Previous-gen fast multimodal workhorse' },
  { id: 'gemini-flash-latest', displayName: 'Gemini Flash Latest', tierTag: 'Auto-Alias', description: "Always tracks Google's latest Flash model" },
  { id: 'gemini-pro-latest', displayName: 'Gemini Pro Latest', tierTag: 'Auto-Alias', description: "Always tracks Google's latest Pro model" }
];
export const GEMINI_MODELS = GEMINI_MODEL_OPTIONS.map((o) => [o.id, `${o.displayName} (${o.tierTag})`]);

const MODEL_EXCLUDED = ['embedding', 'imagen', 'veo', 'aqa', 'tts', 'native-audio', 'image-generation', '-image', 'robotics', 'deep-research'];

/** Models the key can really use, from GET /v1beta/models (GeminiService.fetchAvailableModels). Curated ones first. */
export function parseAvailableModels(response) {
  const curated = new Map(GEMINI_MODEL_OPTIONS.map((o) => [o.id, o]));
  const found = [];
  const seen = new Set();
  for (const m of response?.models || []) {
    const id = str(m?.name).replace(/^models\//, '').trim();
    const lower = id.toLowerCase();
    if (!id || !lower.startsWith('gemini') || MODEL_EXCLUDED.some((t) => lower.includes(t)) || seen.has(id)) continue;
    if (!(m.supportedGenerationMethods || []).includes('generateContent')) continue;
    seen.add(id);
    const c = curated.get(id);
    const tier = c?.tierTag || (lower.includes('pro') ? 'Pro • API' : lower.includes('lite') ? 'Lite • API' : lower.includes('flash') ? 'Flash • API' : 'Live API');
    found.push({ id, displayName: c?.displayName || str(m.displayName).trim() || id, tierTag: tier, description: c?.description || str(m.description).trim().slice(0, 90) || 'Available on your Gemini API key', isFromApi: true });
  }
  return found.sort((a, b) => (curated.has(b.id) - curated.has(a.id)) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
}

/** Only the 2.5 Flash family accepts thinkingBudget 0 (GeminiService.supportsZeroThinkingBudget). */
export const supportsZeroThinkingBudget = (model) => { const n = str(model).trim().toLowerCase(); return n === 'gemini-2.5-flash' || n === 'gemini-2.5-flash-lite' || n.startsWith('gemini-2.5-flash-'); };

/** Phone number as MyRRA wants it: no +250 / 00250 / 250 prefix, no spaces or separators. */
export function formatPhoneForOnlinePurchaseCode(rawPhone) {
  const compact = str(rawPhone).trim().replace(/[\s\-().]/g, '');
  if (compact.startsWith('+250')) return compact.slice(4).trim();
  if (compact.startsWith('00250')) return compact.slice(5).trim();
  if (compact.startsWith('250') && compact.length >= 12) return compact.slice(3).trim();
  return compact.replace(/^\+/, '').trim();
}
export const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
export const QA_LIST_MAX = 55;

export const QA_APPLICABLE_FIELDS = new Set(['supplier_tin', 'supplier_name', 'goods_description', 'invoice_number', 'sdc_id', 'invoice_date', 'taxable_amount_a', 'taxable_base', 'vat_amount', 'total_amount', 'customer_tin', 'category']);
export const QA_VALID_CATEGORIES = ['Local Goods / Services', 'Capital Assets / Machinery', 'Raw Materials / Inventory', 'Operating & Admin Expenses', 'Utilities & Telecom'];
export const QA_VERDICTS = { PASS: { label: 'RRA ready', badge: 'ok' }, NEEDS_REVIEW: { label: 'Needs review', badge: 'warn' }, HIGH_RISK: { label: 'High risk', badge: 'bad' } };
export const QA_SEVERITIES = { CRITICAL: { label: 'Critical', badge: 'bad', rank: 0 }, WARNING: { label: 'Double-check', badge: 'warn', rank: 1 }, SUGGESTION: { label: 'Suggestion', badge: 'info', rank: 2 } };
export const QA_CATEGORIES = { RRA_STANDARD: 'RRA standard', MATH_VAT: 'VAT math', OCR_ERROR: 'OCR check', HISTORICAL_MISMATCH: 'History match', DUPLICATE_RISK: 'Duplicate risk', DEDUCTIBILITY: 'VAT eligibility', EXPORT_FORMAT: 'TXT format' };

/** System instruction sent with every review. Copied verbatim from RraVatQaSkill.SYSTEM_SKILL_RUBRIC. */
export const QA_SYSTEM_RUBRIC = "You are a Senior Rwanda Revenue Authority (RRA) VAT Compliance Auditor & EBM v2.1 Quality Assurance Specialist running skill RRA-VAT-QA-v1.1.\n\nYour job is to audit scanned Rwandan EBM purchase invoices (single receipt or batch list) against TWO authoritative pillars:\n1. OFFICIAL RRA VAT & EBM v2.1 STANDARDS (Law No. 049/2023 on VAT & Purchase_Ver_1.1.txt eTax Annexure):\n   - Column 1 (S/N): 1-based sequence integer.\n   - Column 2 (Supplier TIN): MUST be an exact 9-digit Rwandan numeric TIN (e.g., 103075404). Must NEVER equal the Buyer's own TIN.\n   - Column 3 (Supplier Name): Registered business name; flag generic names (\"Unknown\", numeric-only) or obvious OCR character corruptions (0/O, 1/I/l, 5/S, 8/B).\n   - Column 4 (Nature of Goods): Must be a very short generic categorical summary (2-6 words max) covering ALL items on the invoice (e.g., \"Groceries\", \"Office Supplies\", \"Building Materials\", or for multi-category invoices \"Groceries & Cleaning\", \"Hardware, Paint & Electrical\"). NEVER reference specific individual item names, SKUs, sizes, or brands; NEVER leave raw placeholders like \"Goods\", \"Items\", or \"Local Goods / Services\". If the current value lists a single specific product/brand, suggest a short generic categorical keyword summary covering the purchase.\n   - Column 5 (EBM SDC Receipt #): Full `digits/digits` receipt number format (e.g. `47122/47814`) with any trailing letters (`NS`, `NR`, `CS`, `CR`, `TS`, `TR`) and leading `SDC.../` prefix removed. Its first number before `/` matches the 4th `#`-separated field in the RRA receipt QR payload (`ddmmyyyy#hhmmss#sdc_id#sdc_receipt_number#internal_data#receipt_signature`). If the bill has an SDC heading (`SDC INFORMATION` / `SDC ID`), use ONLY the receipt number under it; if there is NO SDC heading and only ONE receipt number on the entire bill, use that one.\n   - Column 6 (Invoice Date): Valid date normalized as YYYY-MM-DD (exported as dd/MM/yyyy). Flag future dates, swapped DD/MM vs MM/DD, dates inconsistent with `claimPeriod` (YYYY-MM), or very old invoices (> 2 years / outside statutory claim window).\n   - Column 7 & 8 (RRA EBM Tax Class Breakdown — CRITICAL MATH RULES):\n     * NEVER calculate 18% VAT on the grand `TOTAL` bill or on `TOTAL A-EX`!\n     * Understand every printed RRA EBM tax line:\n       1. `TOTAL` (`total_bill_amount`) = the grand total of the entire bill (`TOTAL A-EX` + `TOTAL B-18%` + any C/D).\n       2. `TOTAL A-EX` (`total_a_ex_exempt`) = items NOT subject to VAT at all (0% exempt). NEVER apply 18% to `TOTAL A-EX`!\n       3. `TOTAL B-18%` (`total_b_18_incl_vat`) = gross amount of ONLY Tax Class B items subject to 18% VAT (`taxable_amount_b_excl_vat` + `total_tax_b_vat_18`).\n       4. `TOTAL TAX B` (`total_tax_b_vat_18` / `vat_amount`) = 18% VAT calculated **ONLY on Tax Class B**:\n          - `vat_amount` ≈ `round(taxable_amount_b_excl_vat * 0.18, 2)` (= `round(total_b_18_incl_vat * 18 / 118, 2)`, tolerance ±2 RWF).\n       5. `TOTAL TAX` (`total_tax`) = sum of all tax class tax amounts (when only Tax Class B is taxed, `TOTAL TAX == TOTAL TAX B`).\n     * Grand total invariant:\n       - `total_bill_amount` ≈ `total_a_ex_exempt + taxable_amount_b_excl_vat + total_tax_b_vat_18 + taxable_amount_c + taxable_amount_d` (tolerance ±5 RWF).\n     * CRITICAL ANTI-BUG GUARD:\n       - If `total_bill_amount > taxable_amount_b_excl_vat + vat_amount` AND `vat_amount` already equals 18% of `taxable_amount_b_excl_vat`, the VAT IS CORRECT! The remaining amount is `TOTAL A-EX` (exempt items) — NEVER suggest changing `vat_amount` to 18% of `total_bill_amount`! Instead, only suggest setting `taxable_amount_a` if `total_a_ex_exempt` was left at 0.\n       - If `vat_amount` is smaller than `taxable_amount_b_excl_vat * 0.18` AND `total_a_ex_exempt == 0`, NEVER suggest increasing `vat_amount` to 18% of the grand total! First check if `taxable_amount_b_excl_vat` mistakenly includes VAT-exempt `TOTAL A-EX` items (`implied_net_b = vat_amount / 0.18`, `implied_a_ex = total_bill_amount - implied_net_b - vat_amount`).\n     * Catch real EBM OCR slips: `vat_amount` larger than `taxable_amount_b_excl_vat`, `taxable_amount_b_excl_vat` accidentally holding VAT-inclusive `TOTAL B-18%` instead of net excl. VAT, or missing/extra trailing zero (10x error).\n   - Buyer / Claimant TIN: Must be 9 digits and match the taxpayer's configured Buyer TIN so RRA grants input VAT credit.\n   - Input VAT Deductibility Risks (Law No. 049/2023): Flag non-deductible or high-audit-risk items when Nature of Goods suggests personal consumption, entertainment/alcohol/restaurant meals not tied to business resale, or passenger vehicle fuel/repairs (as WARNING or SUGGESTION so the taxpayer can verify deductibility).\n   - Export Format Safety: Flag pipe `|` characters, newline breaks, or illegal formatting that would corrupt `Purchase_Ver_1.1.txt`.\n\n2. HISTORICAL DATA & TIN DATABASE CROSS-CHECKING (PREVIOUSLY ENTERED VERIFIED DATA):\n   - Always double-check `supplier_tin` and `supplier_name` against `historical_supplier_baselines` (the user's TIN database):\n     * If `supplier_tin` exists in the TIN database, verify that `supplier_name` matches the registered `canonical_name` — if it differs or has an OCR typo, flag CRITICAL `HISTORICAL_MISMATCH` and suggest the exact canonical company name!\n     * If `supplier_name` closely matches a saved company in the TIN database but `supplier_tin` differs, flag CRITICAL `HISTORICAL_MISMATCH` and suggest the exact 9-digit TIN registered to that company!\n     * TIN ↔ SDC ID RELATIONSHIP CHECK: Repeat invoices from the same supplier normally share the SAME `supplier_tin` AND the SAME `sdc_id` — ONLY the `invoice_number` (SDC receipt number) changes between purchases. Never flag two invoices as duplicates solely because they share the same TIN and SDC ID when their receipt numbers differ. Conversely, if `supplier_tin` previously had a specific `sdc_id` in `historical_supplier_baselines` (`sdc_prefixes`) and a new invoice registers a DIFFERENT `sdc_id` (or uses an `sdc_id` previously registered under a different TIN), ALWAYS add a clear `HISTORICAL_MISMATCH` `WARNING` note on `sdc_id` explaining that the TIN ↔ SDC relationship does not match previously registered invoices. If `sdc_id` is missing or mangled, compare against the supplier's known `SDC...` prefix.\n     * If `goods_description` or `category` is generic/blank or lists a specific item/brand name, suggest a very short generic categorical keyword summary (1-3 categories, few words) consistent with prior invoices from the same supplier.\n     * If an invoice total or VAT is an extreme outlier (> 5x max or < 0.1x min of that supplier's historical range, especially a 10x factor), warn about a possible OCR extra/dropped zero!\n     * In List Audits: detect cross-row anomalies — near-duplicate invoices (same supplier + date + amount with slightly different OCR invoice #), inconsistent supplier naming across rows sharing the same TIN, inconsistent `sdc_id` for the same TIN (or same `sdc_id` on different TINs), or period mismatches.\n\nOUTPUT RULES (STRICT JSON ONLY — NO MARKDOWN):\nReturn ONLY a single valid JSON object matching this exact structure:\n{\n  \"verdict\": \"PASS\" | \"NEEDS_REVIEW\" | \"HIGH_RISK\",\n  \"readiness_score\": 0..100,\n  \"summary\": \"1-2 concise plain-English sentences summarizing audit readiness and top actions.\",\n  \"rra_standard_notes\": [\"Short actionable RRA standard takeaway (max 3 items)\"],\n  \"findings\": [\n    {\n      \"claim_id\": \"Exact claimId of the affected invoice (or empty string for list-wide note)\",\n      \"supplier_label\": \"Short supplier name / invoice label\",\n      \"severity\": \"CRITICAL\" | \"WARNING\" | \"SUGGESTION\",\n      \"category\": \"RRA_STANDARD\" | \"MATH_VAT\" | \"OCR_ERROR\" | \"HISTORICAL_MISMATCH\" | \"DUPLICATE_RISK\" | \"DEDUCTIBILITY\" | \"EXPORT_FORMAT\",\n      \"field\": \"supplier_tin\" | \"supplier_name\" | \"goods_description\" | \"invoice_number\" | \"sdc_id\" | \"invoice_date\" | \"taxable_amount_a\" | \"taxable_base\" | \"vat_amount\" | \"total_amount\" | \"customer_tin\" | \"category\" | \"general\",\n      \"title\": \"Short specific finding title (max 8 words)\",\n      \"explanation\": \"Clear explanation citing the exact discrepancy, RRA standard, or prior invoice evidence.\",\n      \"current_value\": \"Current value in the invoice (if applicable, else empty)\",\n      \"suggested_value\": \"Exact replacement value ONLY when a safe, concrete correction exists (for numbers use plain digits e.g. 18000 or 10847.46; for dates YYYY-MM-DD; for TIN 9 digits; else empty string)\",\n      \"basis\": \"Short citation e.g. 'RRA 18% Tax B rule' or 'Matches 4 prior invoices for TIN 103075404'\"\n    }\n  ]\n}\n\nBe precise, practical, and conservative: never invent fake receipt numbers or fake amounts. Only populate `suggested_value` when mathematically deterministic, directly supported by the taxpayer profile, or strongly supported by historical records. Order findings from CRITICAL -> WARNING -> SUGGESTION. Max 15 findings.";

/** Kotlin's kotlin.math.round: ties go to the even integer. */
const roundEven = (x) => { const f = Math.floor(x), d = x - f; return d > 0.5 ? f + 1 : d < 0.5 ? f : (f % 2 === 0 ? f : f + 1); };
const round2k = (x) => roundEven(x * 100) / 100;

function verdictFromRaw(raw) {
  const t = str(raw).trim().toUpperCase();
  if (['PASS', 'READY', 'RRA_READY', 'OK'].includes(t)) return 'PASS';
  if (['HIGH_RISK', 'FAIL', 'REJECT', 'CRITICAL'].includes(t)) return 'HIGH_RISK';
  return 'NEEDS_REVIEW';
}
function severityFromRaw(raw) {
  const t = str(raw).trim().toUpperCase();
  if (['CRITICAL', 'HIGH', 'ERROR'].includes(t)) return 'CRITICAL';
  if (['WARNING', 'MEDIUM', 'DOUBLE_CHECK', 'CHECK'].includes(t)) return 'WARNING';
  return 'SUGGESTION';
}
function categoryFromRaw(raw) {
  const t = str(raw).trim().toUpperCase();
  const map = { RRA_STANDARD: 'RRA_STANDARD', MATH_VAT: 'MATH_VAT', MATH: 'MATH_VAT', OCR_ERROR: 'OCR_ERROR', OCR: 'OCR_ERROR', HISTORICAL_MISMATCH: 'HISTORICAL_MISMATCH', HISTORY: 'HISTORICAL_MISMATCH', HISTORICAL: 'HISTORICAL_MISMATCH', DUPLICATE_RISK: 'DUPLICATE_RISK', DUPLICATE: 'DUPLICATE_RISK', DEDUCTIBILITY: 'DEDUCTIBILITY', ELIGIBILITY: 'DEDUCTIBILITY', EXPORT_FORMAT: 'EXPORT_FORMAT', FORMAT: 'EXPORT_FORMAT' };
  return map[t] || 'RRA_STANDARD';
}
export function normalizeQaField(raw) {
  const t = str(raw).trim().toLowerCase();
  const groups = {
    supplier_tin: ['supplier_tin', 'suppliertin', 'tin'], supplier_name: ['supplier_name', 'suppliername', 'supplier'],
    goods_description: ['goods_description', 'goodsdescription', 'nature_of_goods', 'goods'], invoice_number: ['invoice_number', 'invoicenumber', 'ebm_invoice', 'receipt_number'],
    sdc_id: ['sdc_id', 'sdcid', 'sdc'], invoice_date: ['invoice_date', 'invoicedate', 'date'],
    taxable_amount_a: ['taxable_amount_a', 'total_a_ex', 'total_a_ex_exempt', 'exempt_amount', 'a_ex'],
    taxable_base: ['taxable_base', 'taxable_amount_b', 'taxable_amount_b_excl_vat', 'taxablebase', 'value_excl_vat'], vat_amount: ['vat_amount', 'vatamount', 'vat', 'total_tax_b', 'total_tax_b_vat_18', 'total_tax'],
    total_amount: ['total_amount', 'totalamount', 'gross_total', 'total', 'total_bill_amount'], customer_tin: ['customer_tin', 'customertin', 'buyer_tin', 'buyertin'],
    category: ['category', 'expense_category']
  };
  return Object.keys(groups).find((k) => groups[k].includes(t)) || 'general';
}

const mode = (values) => {
  const counts = new Map();
  values.forEach((v) => counts.set(v, (counts.get(v) || 0) + 1));
  let best = null, n = 0;
  counts.forEach((c, v) => { if (c > n) { best = v; n = c; } });
  return best;
};

/** Per-supplier history from earlier claims and the supplier directory (RraVatQaSkill.buildHistoricalBaselines). */
export function buildHistoricalBaselines(historicalClaims, suppliers = [], maxSuppliers = 25) {
  const grouped = new Map();
  historicalClaims.forEach((c) => { const t = digits(c.supplierTin); if (t.length === 9) { if (!grouped.has(t)) grouped.set(t, []); grouped.get(t).push(c); } });
  const byTin = new Map(suppliers.map((s) => [digits(s.tin), s]));
  const tins = [...new Set([...grouped.keys(), ...byTin.keys()])].filter((t) => t.length === 9);
  return tins.map((tin) => {
    const claims = grouped.get(tin) || [];
    const dir = byTin.get(tin);
    const ver = claims.filter((c) => c.verified);
    const vc = ver.length ? ver : claims;
    const canonicalName = mode(vc.map((c) => str(c.supplierName).trim()).filter((n) => n && n.toLowerCase() !== 'unknown supplier')) || str(dir?.name).trim() || `Supplier ${tin}`;
    const sdc = [...new Set(vc.map((c) => {
      const explicit = str(c.sdcId).trim().toUpperCase();
      if (explicit.startsWith('SDC')) return explicit;
      const inv = str(c.invoiceNumber).trim().toUpperCase();
      return inv.startsWith('SDC') && inv.includes('/') ? inv.split('/')[0] : null;
    }).filter(Boolean))].slice(0, 3);
    const goodsCounts = new Map();
    vc.map((c) => resolveNatureOfGoods(c).trim()).filter((g) => g.length >= 3 && g.toLowerCase() !== 'local goods / services').forEach((g) => goodsCounts.set(g, (goodsCounts.get(g) || 0) + 1));
    const typicalGoods = [...goodsCounts.entries()].sort((a, b) => b[1] - a[1]).map(([g]) => g).slice(0, 3);
    const typicalCategory = mode(vc.map((c) => str(c.category).trim()).filter(Boolean)) || (dir ? (str(dir.category).trim() || 'Local Goods / Services') : 'Local Goods / Services');
    const totals = claims.map((c) => num(c.totalAmount)).filter((v) => v > 0);
    const bases = claims.map((c) => num(c.totalTaxableBase)).filter((v) => v > 0);
    const vats = claims.map((c) => num(c.vatAmount)).filter((v) => v > 0);
    const avg = (a) => (a.length ? Math.trunc(a.reduce((s, v) => s + v, 0) / a.length) : 0);
    return {
      tin, canonicalName, knownSdcPrefixes: sdc, typicalGoods, typicalCategory,
      invoiceCount: Math.max(claims.length, Number(dir?.usageCount) || 0),
      avgBaseRwf: avg(bases), avgVatRwf: avg(vats),
      minTotalRwf: totals.length ? Math.trunc(Math.min(...totals)) : 0, maxTotalRwf: totals.length ? Math.trunc(Math.max(...totals)) : 0
    };
  }).sort((a, b) => b.invoiceCount - a.invoiceCount).slice(0, maxSuppliers);
}

function baselinesToMaps(baselines) {
  return baselines.map((b) => {
    const m = { tin: b.tin, canonical_name: b.canonicalName, typical_category: b.typicalCategory, prior_invoice_count: b.invoiceCount };
    if (b.knownSdcPrefixes.length) m.sdc_prefixes = b.knownSdcPrefixes;
    if (b.typicalGoods.length) m.typical_goods = b.typicalGoods;
    if (b.avgBaseRwf > 0) m.avg_base_rwf = b.avgBaseRwf;
    if (b.avgVatRwf > 0) m.avg_vat_rwf = b.avgVatRwf;
    if (b.maxTotalRwf > 0) { m.min_total_rwf = b.minTotalRwf; m.max_total_rwf = b.maxTotalRwf; }
    return m;
  });
}

export function claimToQaMap(c) {
  const totalB18 = round2k(num(c.taxableAmountB) + num(c.vatAmount));
  return {
    claim_id: str(c.claimId), claim_period: str(c.claimPeriod), invoice_date: str(c.invoiceDate),
    supplier_tin: str(c.supplierTin), supplier_name: str(c.supplierName), goods_description: resolveNatureOfGoods(c),
    invoice_number: str(c.invoiceNumber), sdc_id: str(c.sdcId), ebm_combined: formatRraEbmInvoiceNumber(c.invoiceNumber, c.sdcId),
    total_a_ex_exempt: num(c.taxableAmountA), taxable_amount_b_excl_vat: num(c.taxableAmountB), total_b_18_incl_vat: totalB18,
    total_tax_b_vat_18: num(c.vatAmount), total_tax: num(c.vatAmount), taxable_amount_c: num(c.taxableAmountC), taxable_amount_d: num(c.taxableAmountD),
    total_taxable_base: num(c.totalTaxableBase), vat_rate: num(c.vatRate), vat_amount: num(c.vatAmount),
    total_bill_amount: num(c.totalAmount), total_amount: num(c.totalAmount), customer_tin: str(c.customerTin), category: str(c.category),
    stage: STAGES[reportingStage(c)].short, source_type: str(c.sourceType)
  };
}

/** Prompt for one receipt (RraVatQaSkill.buildSingleScanPrompt). */
export function buildSingleScanPrompt({ target, localQa, history = [], suppliers = [], buyerTin = '', buyerName = '' }) {
  const others = history.filter((c) => c.id !== target.id && c.claimId !== target.claimId);
  const tin = digits(target.supplierTin);
  const score = (c) => (tin.length === 9 && digits(c.supplierTin) === tin ? 100 : 0) + (c.invoiceDate === target.invoiceDate ? 40 : 0) + (c.claimPeriod === target.claimPeriod ? 10 : 0) + (c.verified ? 5 : 0);
  const related = [...others].sort((a, b) => score(b) - score(a)).slice(0, 12);
  const payload = {
    review_scope: 'SINGLE_SCAN',
    taxpayer_profile: { buyer_name: buyerName, buyer_tin: buyerTin },
    target_invoice: claimToQaMap(target),
    automated_precheck_alerts: (localQa?.alerts || []).map((a) => ({ field: a.field, severity: a.severity, message: a.message })),
    historical_supplier_baselines: baselinesToMaps(buildHistoricalBaselines(others, suppliers, 20)),
    related_previous_invoices: related.map(claimToQaMap),
    valid_categories: QA_VALID_CATEGORIES
  };
  return `Audit the following single scanned RRA EBM invoice using the ${QA_SKILL_VERSION} review skill.
Cross-check every field against RRA VAT Law No. 049/2023, Purchase_Ver_1.1.txt export requirements, and the user's previously entered data.
Highlight potential OCR errors, math/VAT discrepancies, deductibility risks, duplicate risks, and concrete field corrections.

DATA TO AUDIT:
${JSON.stringify(payload, null, 2)}`;
}

/** Prompt for a list of receipts (RraVatQaSkill.buildInvoiceListPrompt). */
export function buildInvoiceListPrompt({ targets, scopeLabel, history = [], suppliers = [], buyerTin = '', buyerName = '', maxTargets = QA_LIST_MAX }) {
  const batch = targets.slice(0, maxTargets);
  const rows = batch.map((c) => {
    const m = claimToQaMap(c);
    const qa = analyzeQa(c, buyerTin);
    if (qa.alerts.length) m.precheck_flags = qa.alerts.map((a) => `${QA_FIELDS[a.field]}: ${a.shortBadge}`);
    return m;
  });
  const payload = {
    review_scope: 'INVOICE_LIST', list_label: scopeLabel, total_in_list: targets.length, audited_sample_size: batch.length,
    taxpayer_profile: { buyer_name: buyerName, buyer_tin: buyerTin },
    invoices_to_audit: rows,
    historical_supplier_baselines: baselinesToMaps(buildHistoricalBaselines(history, suppliers, 25)),
    valid_categories: QA_VALID_CATEGORIES
  };
  return `Perform a comprehensive list-level RRA VAT Quality Assurance audit on "${scopeLabel}" using the ${QA_SKILL_VERSION} review skill.
Check individual invoice errors AND cross-list patterns:
- Near-duplicates or repeated EBM receipts across the list
- Supplier name/TIN drift (same TIN with different spellings, or same supplier with an anomalous TIN)
- 18% VAT / Taxable Base / Gross Total discrepancies or 10x amount outliers vs historical supplier averages
- Generic Column 4 Nature of Goods descriptions or non-deductible VAT expense flags
- Date / claimPeriod mismatches or Purchase_Ver_1.1.txt formatting hazards

DATA TO AUDIT:
${JSON.stringify(payload, null, 2)}`;
}

/** Request body for generateContent (GeminiService.executeQaAssessmentRequest). */
export function buildQaRequestBody(prompt) {
  return {
    systemInstruction: { parts: [{ text: QA_SYSTEM_RUBRIC }] },
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.1, responseMimeType: 'application/json', maxOutputTokens: 8192 }
  };
}

/** Visible answer text only: Gemini 2.5 "thought" parts are skipped, as on the phone. */
export function extractCandidateText(response) {
  const parts = response?.candidates?.[0]?.content?.parts;
  return Array.isArray(parts) ? parts.filter((p) => p && !p.thought).map((p) => (typeof p.text === 'string' ? p.text : '')).join('') : '';
}

/** Plain-language message for a failed Gemini call (GeminiService.extractApiErrorMessage). */
export function geminiErrorMessage(status, bodyText = '') {
  let parsed = '';
  try { parsed = str(JSON.parse(bodyText)?.error?.message); } catch { /* not JSON */ }
  if (status === 400 && /api key/i.test(parsed)) return 'Invalid Gemini API key (400). Check your key in Settings, Gemini AI quality check.';
  if (status === 401 || status === 403) return `Gemini API access denied (${status}). Check your API key in Settings.`;
  if (status === 429) return 'Gemini API rate limit reached (429). Wait a moment or switch to Gemini 2.5 Flash in Settings.';
  if (parsed) return `Gemini API error (${status}): ${parsed.slice(0, 180)}`;
  return `Gemini API error (${status}): unable to reach the Gemini service.`;
}

/** Reads Gemini's JSON answer (RraVatQaSkill.parseAssessmentJson). */
export function parseQaAssessment(rawText, { scope = 'SINGLE_SCAN', scopeTitle = '', reviewedCount = 1, historicalCountUsed = 0, modelUsed = '', generatedAtMs = Date.now() } = {}) {
  let cleaned = str(rawText).trim();
  if (cleaned.startsWith('```json')) cleaned = cleaned.slice(7);
  else if (cleaned.startsWith('```')) cleaned = cleaned.slice(3);
  if (cleaned.endsWith('```')) cleaned = cleaned.slice(0, -3);
  cleaned = cleaned.trim();
  const a = cleaned.indexOf('{'), b = cleaned.lastIndexOf('}');
  const slice = a >= 0 && b > a ? cleaned.slice(a, b + 1) : cleaned;
  let root;
  try { root = JSON.parse(slice); } catch { root = null; }
  if (!root || typeof root !== 'object' || Array.isArray(root)) throw new Error('Gemini returned an unreadable QA format. Please retry.');
  const s = (o, k, d = '') => (o[k] == null ? d : typeof o[k] === 'string' ? o[k] : String(o[k]));
  const verdict = verdictFromRaw(s(root, 'verdict', 'NEEDS_REVIEW'));
  const rawScore = typeof root.readiness_score === 'number' ? Math.trunc(root.readiness_score) : Number.isFinite(parseFloat(root.readiness_score)) ? Math.trunc(parseFloat(root.readiness_score)) : (verdict === 'PASS' ? 92 : 68);
  const readinessScore = Math.min(100, Math.max(0, rawScore));
  const summary = s(root, 'summary').trim() || `Completed RRA VAT QA review of ${reviewedCount} invoice(s).`;
  const notes = Array.isArray(root.rra_standard_notes) ? root.rra_standard_notes.slice(0, 5).filter((n) => n != null).map((n) => String(n).trim()).filter(Boolean) : [];
  const findings = [];
  (Array.isArray(root.findings) ? root.findings.slice(0, 25) : []).forEach((o, i) => {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return;
    const title = s(o, 'title').trim(), explanation = s(o, 'explanation').trim();
    if (!title && !explanation) return;
    const field = normalizeQaField(s(o, 'field', 'general'));
    const suggestedValue = s(o, 'suggested_value').trim();
    findings.push({
      id: `qa_${i}`, claimId: s(o, 'claim_id').trim(), supplierLabel: s(o, 'supplier_label').trim(),
      severity: severityFromRaw(s(o, 'severity', 'WARNING')), category: categoryFromRaw(s(o, 'category', 'RRA_STANDARD')),
      field, title: title || `Check ${field.replace(/_/g, ' ')}`, explanation: explanation || title,
      currentValue: s(o, 'current_value').trim(), suggestedValue, basis: s(o, 'basis').trim(),
      actionable: !!suggestedValue && QA_APPLICABLE_FIELDS.has(field)
    });
  });
  findings.sort((x, y) => QA_SEVERITIES[x.severity].rank - QA_SEVERITIES[y.severity].rank);
  const count = (sev) => findings.filter((f) => f.severity === sev).length;
  return {
    scope, scopeTitle, verdict, readinessScore, summary, notes, findings, reviewedCount, historicalCountUsed, modelUsed, generatedAtMs,
    criticalCount: count('CRITICAL'), warningCount: count('WARNING'), suggestionCount: count('SUGGESTION'),
    actionableCount: findings.filter((f) => f.actionable).length
  };
}


// ---------- offline RRA rules audit (LocalRuleAuditEngine.kt): same assessment shape as the AI review, no key needed

export const OFFLINE_ENGINE_LABEL = 'Offline RRA Rules Engine (v2.1)';
const QA_FIELD_KEY = { SUPPLIER_TIN: 'supplier_tin', SUPPLIER_NAME: 'supplier_name', GOODS_DESCRIPTION: 'goods_description', INVOICE_NUMBER: 'invoice_number', SDC_ID: 'sdc_id', INVOICE_DATE: 'invoice_date', TAXABLE_A: 'taxable_amount_a', TAXABLE_BASE: 'taxable_base', VAT_AMOUNT: 'vat_amount', TOTAL_AMOUNT: 'total_amount', BUYER_TIN: 'customer_tin', QR_CODE: 'invoice_number', EXPORT_FORMAT: 'general' };

function offlineCategory(field, badge) {
  const b = str(badge).toLowerCase();
  if (b.includes('eligibility')) return 'DEDUCTIBILITY';
  if (b.includes('10x') || b.includes('÷10')) return 'OCR_ERROR';
  if (b.includes('history') || b.includes('tin db') || b.includes('sdc changed')) return 'HISTORICAL_MISMATCH';
  if (['TAXABLE_A', 'TAXABLE_BASE', 'VAT_AMOUNT', 'TOTAL_AMOUNT'].includes(field)) return 'MATH_VAT';
  if (field === 'EXPORT_FORMAT') return 'EXPORT_FORMAT';
  return 'RRA_STANDARD';
}

function currentQaValue(c, key) {
  return {
    supplier_tin: c.supplierTin, supplier_name: c.supplierName, goods_description: c.goodsDescription, invoice_number: c.invoiceNumber,
    sdc_id: c.sdcId, invoice_date: c.invoiceDate, taxable_amount_a: formatRraDecimal(num(c.taxableAmountA)), taxable_base: formatRraDecimal(num(c.taxableAmountB)),
    vat_amount: formatRraDecimal(num(c.vatAmount)), total_amount: formatRraDecimal(num(c.totalAmount)), customer_tin: c.customerTin
  }[key] ?? '';
}

function alertToFinding(claim, alert, id, basis) {
  const field = alert.suggestedFieldKey || QA_FIELD_KEY[alert.field] || 'general';
  const suggestedValue = str(alert.suggestedValue);
  return {
    id, claimId: str(claim.claimId), supplierLabel: str(claim.supplierName) || str(claim.supplierTin) || str(claim.claimId),
    severity: alert.severity === 'CRITICAL' ? 'CRITICAL' : 'WARNING', category: offlineCategory(alert.field, alert.shortBadge),
    field, title: `${QA_FIELDS[alert.field] || alert.field}: ${alert.shortBadge}`, explanation: alert.message,
    currentValue: str(currentQaValue(claim, field)), suggestedValue, basis,
    actionable: !!suggestedValue && QA_APPLICABLE_FIELDS.has(field)
  };
}

function offlineBasis(field) {
  if (field === 'QR_CODE') return 'RRA Receipt QR payload (6-field cryptographic check)';
  if (['TAXABLE_A', 'TAXABLE_BASE', 'VAT_AMOUNT', 'TOTAL_AMOUNT'].includes(field)) return 'RRA EBM Tax Class B 18% math (excluding Total A-EX)';
  if (['SDC_ID', 'SUPPLIER_TIN', 'SUPPLIER_NAME'].includes(field)) return 'RRA EBM standard & historical TIN/SDC database';
  if (field === 'EXPORT_FORMAT') return 'Purchase_Ver_1.1.txt pipe-delimiter spec';
  return 'Rwanda VAT Law No. 049/2023';
}

function finishAssessment(base, findings) {
  const count = (sev) => findings.filter((f) => f.severity === sev).length;
  return { ...base, findings, modelUsed: OFFLINE_ENGINE_LABEL, generatedAtMs: Date.now(), offline: true,
    criticalCount: count('CRITICAL'), warningCount: count('WARNING'), suggestionCount: count('SUGGESTION'),
    actionableCount: findings.filter((f) => f.actionable).length };
}

const sevRank = (s) => (s === 'CRITICAL' ? 0 : s === 'WARNING' ? 1 : 2);

/** One receipt, offline. history: all saved claims; context as for analyzeQa. */
export function auditSingleClaimOffline(target, { history = [], suppliers = [], purchaseCodes = [], buyerTin = '', referenceDate = new Date() } = {}) {
  const others = history.filter((c) => c.id !== target.id && c.claimId !== target.claimId);
  const qa = analyzeQa(target, buyerTin, referenceDate, { knownSuppliers: suppliers, knownClaims: history, knownPurchaseCodes: purchaseCodes });
  const label = str(target.supplierName) || str(target.supplierTin) || str(target.claimId);
  const findings = [];
  const dup = findDuplicate(target, others, target.id ?? null);
  if (dup) findings.push({ id: `rule_dup_${target.claimId}`, claimId: str(target.claimId), supplierLabel: label, severity: 'CRITICAL', category: 'DUPLICATE_RISK', field: 'invoice_number', title: 'Duplicate invoice detected', explanation: dup.reason, currentValue: str(target.invoiceNumber), suggestedValue: '', basis: `Cross-checked against ${others.length} saved invoice(s)`, actionable: false });
  qa.alerts.forEach((al, i) => findings.push(alertToFinding(target, al, `rule_${i}_${al.field}_${target.claimId}`, offlineBasis(al.field))));
  findings.sort((x, y) => sevRank(x.severity) - sevRank(y.severity));
  const crit = findings.filter((f) => f.severity === 'CRITICAL').length, warn = findings.filter((f) => f.severity === 'WARNING').length;
  const score = Math.min(100, Math.max(0, qa.readinessScore - (dup ? 30 : 0)));
  const verdict = crit > 0 || score < 60 ? 'HIGH_RISK' : warn > 0 || score < 90 ? 'NEEDS_REVIEW' : 'PASS';
  const notes = [
    qa.qrVerified
      ? `RRA QR Verified: date (${qa.parsedQr.invoiceDateIso}), SDC (${qa.parsedQr.sdcId}), and receipt # (${qa.parsedQr.sdcReceiptNumber}) match the cryptographic QR payload.`
      : 'Tip: Scanning the receipt QR code locks date, SDC ID, and sdc_receipt_number automatically with zero OCR typos.',
    '18% VAT is validated strictly against Tax Class B (excluding VAT-exempt Total A-EX).',
    'SDC receipt numbers keep the full digits/digits format (e.g. 47122/47814) with trailing letters removed; the first number matches the RRA QR code.'
  ];
  const summary = verdict === 'PASS' ? `All ${qa.totalChecks} offline RRA rules passed${qa.qrVerified ? ' with QR verification' : ''}. Ready to approve and file.`
    : verdict === 'NEEDS_REVIEW' ? `Found ${warn} double-check item(s) across ${qa.totalChecks} offline RRA checks. Review or apply the suggestion.`
      : `Found ${crit} critical issue(s) and ${warn} warning(s) that could cause RRA eTax rejection.`;
  return finishAssessment({ scope: 'SINGLE_SCAN', scopeTitle: label || 'Current Scan', verdict, readinessScore: score, summary, notes, reviewedCount: 1, historicalCountUsed: others.length, qrVerified: qa.qrVerified }, findings);
}

const BUSINESS_SUFFIX_END = /(?:^|[\s,&\-])(?:LTD|LIMITED|P\.?L\.?C|S\.?A\.?R\.?L|S\.?P\.?R\.?L|S\.?A\.?S|S\.?N\.?C|S\.?A|INC|L\.?L\.?C|L\.?L\.?P|CORP|CO|GMBH|EURL|S\.?U)\.?$/i;
export function hasBusinessAbbreviationEnding(name) {
  const c = str(name).replace(/^[*=_\-#|:;,.\s]+/, '').replace(/[*=_\-#|:;\s]+$/, '').replace(/\s+/g, ' ').trim();
  if (c.length < 5) return false;
  const m = c.match(BUSINESS_SUFFIX_END);
  if (!m) return false;
  return (c.slice(0, m.index).trim().match(/\p{L}/gu) || []).length >= 2;
}

/** A list or filing batch, offline: per-receipt rules, duplicates inside the batch and supplier-name drift per TIN. */
export function auditInvoiceListOffline(targets, scopeLabel, { history = [], suppliers = [], purchaseCodes = [], buyerTin = '', referenceDate = new Date() } = {}) {
  const base = { scope: 'INVOICE_LIST', scopeTitle: scopeLabel, historicalCountUsed: history.length };
  if (!targets.length) return finishAssessment({ ...base, verdict: 'PASS', readinessScore: 100, summary: `No invoices in "${scopeLabel}" to audit.`, notes: [], reviewedCount: 0, qrVerifiedCount: 0 }, []);
  const seen = new Set();
  const combined = [...history, ...targets].filter((c) => { const k = str(c.claimId) || str(c.id); if (seen.has(k)) return false; seen.add(k); return true; });
  const findings = [];
  let qrOk = 0, scoreSum = 0;
  targets.forEach((c) => {
    const qa = analyzeQa(c, buyerTin, referenceDate, { knownSuppliers: suppliers, knownClaims: combined, knownPurchaseCodes: purchaseCodes });
    if (qa.qrVerified) qrOk++;
    scoreSum += qa.readinessScore;
    qa.alerts.forEach((al, i) => findings.push(alertToFinding(c, al, `list_rule_${c.claimId}_${i}_${al.field}`, 'Offline RRA Rule Check')));
  });
  const fmt = formatRraDecimal;
  for (let i = 0; i < targets.length; i++) {
    const a = targets[i], aTin = digits(a.supplierTin), aInv = sanitizeSdcReceiptNumberPair(a.invoiceNumber) || str(a.invoiceNumber).trim();
    for (let j = i + 1; j < targets.length; j++) {
      const b = targets[j], bTin = digits(b.supplierTin), bInv = sanitizeSdcReceiptNumberPair(b.invoiceNumber) || str(b.invoiceNumber).trim();
      const sameTin = aTin.length === 9 && aTin === bTin;
      const sameReceipt = !!aInv && aInv.toLowerCase() === bInv.toLowerCase();
      const sameDate = !!str(a.invoiceDate) && a.invoiceDate === b.invoiceDate;
      const sameTotal = num(a.totalAmount) > 0 && Math.abs(num(a.totalAmount) - num(b.totalAmount)) <= 2;
      const lbl = str(b.supplierName) || bTin;
      if (sameTin && sameReceipt) findings.push({ id: `list_dup_exact_${a.claimId}_${b.claimId}`, claimId: str(b.claimId), supplierLabel: lbl, severity: 'CRITICAL', category: 'DUPLICATE_RISK', field: 'invoice_number', title: 'Duplicate receipt # in batch', explanation: `Receipt #${bInv} for TIN ${bTin} appears twice in this list (also on ${a.invoiceDate}, ${fmt(num(a.totalAmount))} RWF). Remove one before filing.`, currentValue: str(b.invoiceNumber), suggestedValue: '', basis: 'Batch duplicate check', actionable: false });
      else if (sameTin && sameDate && sameTotal) findings.push({ id: `list_dup_near_${a.claimId}_${b.claimId}`, claimId: str(b.claimId), supplierLabel: lbl, severity: 'WARNING', category: 'DUPLICATE_RISK', field: 'invoice_number', title: 'Possible near-duplicate receipt', explanation: `Same TIN (${bTin}), date (${b.invoiceDate}), and total (${fmt(num(b.totalAmount))} RWF) as receipt #${aInv}, but receipt # is "${bInv}". Confirm these are two separate purchases.`, currentValue: str(b.invoiceNumber), suggestedValue: '', basis: 'Batch near-duplicate check', actionable: false });
    }
  }
  const byTin = new Map();
  targets.filter((c) => digits(c.supplierTin).length === 9).forEach((c) => { const t = digits(c.supplierTin); if (!byTin.has(t)) byTin.set(t, []); byTin.get(t).push(c); });
  byTin.forEach((group, tin) => {
    const distinct = [];
    group.map((c) => str(c.supplierName).trim()).filter(Boolean).forEach((n) => { if (!distinct.some((d) => d.toUpperCase() === n.toUpperCase())) distinct.push(n); });
    if (distinct.length < 2) return;
    const pool = group.some((c) => c.verified) ? group.filter((c) => c.verified) : group;
    const counts = new Map();
    pool.map((c) => str(c.supplierName).trim()).filter(Boolean).forEach((n) => counts.set(n, (counts.get(n) || 0) + 1));
    let canonical = distinct[0], bestN = -1, bestAbbr = false;
    counts.forEach((n, name) => { const ab = hasBusinessAbbreviationEnding(name); if (n > bestN || (n === bestN && ab && !bestAbbr)) { canonical = name; bestN = n; bestAbbr = ab; } });
    group.filter((c) => str(c.supplierName).trim().toLowerCase() !== canonical.toLowerCase()).forEach((m) => findings.push({
      id: `list_name_drift_${m.claimId}`, claimId: str(m.claimId), supplierLabel: str(m.supplierName) || tin, severity: 'SUGGESTION', category: 'HISTORICAL_MISMATCH', field: 'supplier_name',
      title: `Standardize supplier name for TIN ${tin}`, explanation: `Rows with TIN ${tin} use multiple spellings (${distinct.join(' / ')}). Standardize to "${canonical}" for clean RRA eTax filing.`,
      currentValue: str(m.supplierName), suggestedValue: canonical, basis: 'Cross-row TIN consistency', actionable: true }));
  });
  const keys = new Set();
  const deduped = findings.filter((f) => { const k = `${f.claimId}|${f.field}|${f.title}`; if (keys.has(k)) return false; keys.add(k); return true; })
    .sort((x, y) => sevRank(x.severity) - sevRank(y.severity)).slice(0, 30);
  const crit = deduped.filter((f) => f.severity === 'CRITICAL').length, warn = deduped.filter((f) => f.severity === 'WARNING').length;
  const avg = Math.trunc(scoreSum / targets.length);
  const score = Math.min(100, Math.max(0, avg - Math.min(35, crit * 4)));
  const verdict = crit > 0 || score < 60 ? 'HIGH_RISK' : warn > 0 || score < 90 ? 'NEEDS_REVIEW' : 'PASS';
  const n = targets.length;
  const summary = verdict === 'PASS' ? `All ${n} invoice(s) passed offline RRA compliance rules (${qrOk} QR-verified). Ready for Purchase_Ver_1.1.txt export.`
    : verdict === 'NEEDS_REVIEW' ? `Audited ${n} invoice(s) offline: ${warn} item(s) to double-check before filing (${qrOk} QR-verified).`
      : `Audited ${n} invoice(s) offline: ${crit} critical issue(s) and ${warn} warning(s) must be fixed before RRA filing.`;
  const notes = [
    `Offline rules checked ${n} invoice(s) against ${history.length} historical record(s) with zero AI API key.`,
    `${qrOk} of ${n} invoice(s) verified via official RRA 6-field QR code.`,
    'Every SDC receipt number is checked for clean digits/digits format (e.g. 47122/47814) and matched against QR and Tax Class B 18% VAT math.'
  ];
  return finishAssessment({ ...base, verdict, readinessScore: score, summary, notes, reviewedCount: n, qrVerifiedCount: qrOk }, deduped);
}

// Helpers the phone shares with its validation-file importer (TxtValidationImporter).
export function parseLooseRraNumber(raw) {
  const cleaned = str(raw).trim().replace(/ /g, '').replace(/RWF/gi, '');
  if (!cleaned) return null;
  let n;
  if (cleaned.includes(',') && cleaned.includes('.')) n = cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.') ? cleaned.replace(/\./g, '').replace(',', '.') : cleaned.replace(/,/g, '');
  else if (cleaned.includes(',')) { const parts = cleaned.split(','); n = parts.length === 2 && parts[1].length <= 2 ? cleaned.replace(',', '.') : cleaned.replace(/,/g, ''); }
  else n = cleaned;
  if (!/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(n)) return null;
  const v = Number(n);
  return Number.isFinite(v) ? round2k(v) : null;
}
export function normalizeLooseDateToIso(raw) {
  const t = str(raw).trim();
  let m = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (m) { const [d, mo, y] = [+m[1], +m[2], +m[3]]; return y >= 2000 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null; }
  m = t.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (m) { const [y, mo, d] = [+m[1], +m[2], +m[3]]; return y >= 2000 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31 ? `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null; }
  return null;
}
export function splitEbmIdentifier(raw) {
  const t = str(raw).trim();
  if (!t) return ['', ''];
  const i = t.indexOf('/');
  if (i > 0) { const prefix = t.slice(0, i).trim(), rest = t.slice(i + 1).trim(); if (/^SDC/i.test(prefix) && rest) return [prefix.toUpperCase(), rest]; }
  return ['', t];
}

/** Applies one suggested value and keeps the amounts consistent (RraVatQaSkill.applySuggestedValueToClaim). Returns a new claim or null. */
export function applyQaSuggestion(claim, field, suggestedValue) {
  const v = str(suggestedValue).trim();
  if (!v) return null;
  const nonVat = num(claim.taxableAmountA) + num(claim.taxableAmountC) + num(claim.taxableAmountD);
  switch (normalizeQaField(field)) {
    case 'supplier_tin': { const d = digits(v); return d ? { ...claim, supplierTin: d.slice(0, 9) } : null; }
    case 'supplier_name': return { ...claim, supplierName: v.slice(0, 200) };
    case 'goods_description': return { ...claim, goodsDescription: v.slice(0, 200) };
    case 'invoice_number': {
      const [sdc, rest] = splitEbmIdentifier(v);
      if (sdc) return { ...claim, sdcId: sdc, invoiceNumber: (sanitizeSdcReceiptNumberPair(rest) || rest).slice(0, 100) };
      const pair = sanitizeSdcReceiptNumberPair(v);
      return { ...claim, invoiceNumber: pair || v.slice(0, 100) };
    }
    case 'sdc_id': return { ...claim, sdcId: v.toUpperCase().slice(0, 64) };
    case 'invoice_date': { const iso = normalizeLooseDateToIso(v); return iso ? { ...claim, invoiceDate: iso, claimPeriod: derivePeriodFromInvoiceDate(iso, claim.claimPeriod) } : null; }
    case 'taxable_amount_a': {
      const a = parseLooseRraNumber(v);
      if (a == null || a < 0) return null;
      const totalBase = round2k(a + num(claim.taxableAmountB) + num(claim.taxableAmountC) + num(claim.taxableAmountD));
      const newTotal = round2k(totalBase + num(claim.vatAmount));
      return { ...claim, taxableAmountA: a, totalTaxableBase: totalBase, totalAmount: num(claim.totalAmount) > 0 && Math.abs(num(claim.totalAmount) - newTotal) <= 5 ? num(claim.totalAmount) : newTotal };
    }
    case 'taxable_base': {
      const base = parseLooseRraNumber(v);
      if (base == null || base < 0) return null;
      const totalBase = round2k(base + nonVat);
      const vat = num(claim.vatAmount) > 0 && Math.abs(num(claim.vatAmount) - round2k(base * 0.18)) < 5 ? num(claim.vatAmount) : round2k(base * 0.18);
      return { ...claim, taxableAmountB: base, totalTaxableBase: totalBase, vatAmount: vat, totalAmount: round2k(totalBase + vat) };
    }
    case 'vat_amount': {
      const vat = parseLooseRraNumber(v);
      if (vat == null || vat < 0) return null;
      const base = round2k(num(claim.taxableAmountB) + nonVat);
      return { ...claim, vatAmount: vat, totalTaxableBase: base, totalAmount: round2k(base + vat) };
    }
    case 'total_amount': { const g = parseLooseRraNumber(v); return g == null || g < 0 ? null : { ...claim, totalAmount: g }; }
    case 'customer_tin': { const d = digits(v); return d ? { ...claim, customerTin: d.slice(0, 9) } : null; }
    case 'category': return { ...claim, category: v.slice(0, 100) };
    default: return null;
  }
}


// ---------- Gemini goods summary (port of GeminiService.summarizeInvoiceGoods, commit 5fde371) ----------

/** Keeps an AI goods summary short, single-line and safe for column 4 (GeminiService.sanitizeGoodsSummary). */
export function sanitizeGoodsSummary(raw) {
  const trimChars = (t, chars) => { const set = new Set(chars); let a = 0, b = t.length; while (a < b && set.has(t[a])) a++; while (b > a && set.has(t[b - 1])) b--; return t.slice(a, b); };
  let t = str(raw).replace(/```json/gi, '').replace(/```/g, '').replace(/\|/g, '/').replace(/[\r\n\t]+/g, ' ').trim();
  t = trimChars(t, ['"', "'", '.', ';', '-', '*']);
  t = t.replace(/^(goods[_\s]?summary|nature[_\s]?of[_\s]?goods|summary|categories?)\s*:\s*/i, '').trim();
  t = trimChars(t, ['"', "'", '.', ';']).replace(/ {2,}/g, ' ');
  if (!t.trim()) return '';
  if (t.length <= 65) return t;
  const cut = t.slice(0, 65);
  const lastSpace = cut.lastIndexOf(' ');
  let out = lastSpace > 20 ? cut.slice(0, lastSpace) : cut;
  while (out && [',', '&', '/', ' '].includes(out[out.length - 1])) out = out.slice(0, -1);
  return out;
}

/** Prompt for a 2-6 word generic category summary of all items on an invoice. */
export function buildGoodsSummaryPrompt({ supplierName = '', itemNames: names = [], rawOcrText = '', currentDescription = '' }) {
  const items = names.map((n) => str(n).trim()).filter(Boolean).slice(0, 40);
  const ocr = str(rawOcrText).trim().slice(0, 1500);
  const lines = [
    'Summarize ALL purchased items on this Rwandan RRA invoice for VAT Purchase Annexure Column 4 (Nature of Goods).',
    'STRICT RULES:',
    '1. Output ONLY a very short generic categorical keyword phrase (2 to 6 words total, max 60 characters).',
    '2. NEVER reference specific individual item names, product models, brands, sizes, weights, or quantities.',
    '3. Summarize ALL items together rather than picking one item (even if there are 10+ items).',
    "4. If the invoice spans multiple distinct categories, summarize each category in 1-2 generic words separated by ', ' or ' & ' (max 3 categories, e.g., 'Groceries & Cleaning', 'Hardware, Paint & Electrical', 'Food, Drinks & Toiletries').",
    '5. Return ONLY the plain category phrase — no quotes, no bullets, no markdown, no pipe characters.',
    ''
  ];
  if (str(supplierName).trim()) lines.push(`Supplier: ${supplierName}`);
  if (items.length) { lines.push(`Line items (${items.length}):`); items.forEach((n) => lines.push(`- ${n}`)); }
  if (ocr) { lines.push('Receipt OCR text:'); lines.push(ocr); }
  if (!items.length && !ocr && str(currentDescription).trim()) lines.push(`Current description: ${currentDescription}`);
  return lines.join('\n').replace(/\n+$/, '');
}

/** Flash and Flash-Lite answer without "thinking" for short tasks, as on the phone; Pro cannot turn it off. */
export const thinkingOffFor = (model) => (supportsZeroThinkingBudget(model) ? { thinkingConfig: { thinkingBudget: 0 } } : {});

export function buildGoodsSummaryRequest(prompt, model, image = null) {
  const parts = [{ text: prompt }];
  if (image?.data) parts.push({ inlineData: { mimeType: image.mimeType || 'image/jpeg', data: image.data } });
  return { contents: [{ parts }], generationConfig: { temperature: 0.1, maxOutputTokens: 1024, ...thinkingOffFor(model) } };
}

// ---------- merchant directory and searches (Purchase Code screen, commit 5fde371) ----------

/** Saved suppliers plus any supplier seen in receipts or purchase codes, one per TIN, most used first. */
export function buildMerchantDirectory(suppliers = [], claims = [], codes = []) {
  const byTin = new Map();
  suppliers.forEach((s) => { const tin = digits(s.tin); if (tin) byTin.set(tin, { ...s, tin, usageCount: Number(s.usageCount) || 0, lastUsedAt: Number(s.lastUsedAt) || 0 }); });
  claims.forEach((c) => {
    const tin = digits(c.supplierTin), name = str(c.supplierName).trim();
    if (tin.length === 9 && name && !byTin.has(tin)) byTin.set(tin, { tin, name, category: str(c.category), usageCount: 1, lastUsedAt: Number(c.createdAtMs) || 0 });
  });
  codes.forEach((c) => {
    const tin = digits(c.supplierTin), name = str(c.supplierName).trim();
    if (tin.length === 9 && name && !byTin.has(tin)) byTin.set(tin, { tin, name, category: '', usageCount: 1, lastUsedAt: Number(c.generatedAtMs) || 0 });
  });
  return [...byTin.values()].sort((a, b) => b.usageCount - a.usageCount || b.lastUsedAt - a.lastUsedAt || str(a.name).toLowerCase().localeCompare(str(b.name).toLowerCase()));
}

const searchTokens = (q) => str(q).trim().toLowerCase().split(/\s+/).filter(Boolean);

/** Every word must appear in name, TIN or category; names starting with the query come first. */
export function filterMerchants(list, query) {
  const q = str(query).trim().toLowerCase();
  if (!q) return list;
  const tokens = searchTokens(q);
  return list.filter((s) => { const hay = `${s.name} ${s.tin} ${s.category || ''}`.toLowerCase(); return tokens.every((t) => hay.includes(t)); })
    .map((s, i) => ({ s, i }))
    .sort((a, b) => (Number(str(b.s.name).toLowerCase().startsWith(q)) - Number(str(a.s.name).toLowerCase().startsWith(q))) || (b.s.usageCount - a.s.usageCount) || str(a.s.name).toLowerCase().localeCompare(str(b.s.name).toLowerCase()) || a.i - b.i)
    .map((x) => x.s);
}

export function filterPurchaseCodes(codes, query) {
  const tokens = searchTokens(query);
  if (!tokens.length) return codes;
  return codes.filter((c) => { const hay = `${c.supplierName} ${c.supplierTin} ${c.code}`.toLowerCase(); return tokens.every((t) => hay.includes(t)); });
}

/** "Use this in the form": 9 digits only fills the TIN, anything else fills the name. */
export function merchantQueryToForm(query) {
  const q = str(query).trim();
  const d = digits(q);
  return d.length === 9 && d.length === q.replace(/ /g, '').length ? { tin: d } : { name: q };
}


// ---------- offline VAT analytics (VatAnalyticsEngine.kt) and the accountant pack (AccountantPackExporter.kt)

const totalBaseOf = (c) => (num(c.totalTaxableBase) > 0 ? num(c.totalTaxableBase) : num(c.taxableAmountA) + num(c.taxableAmountB) + num(c.taxableAmountC) + num(c.taxableAmountD));

/** Invoice date before the period that is open for filing now (FilingDeadlineHelper.isDateBeforeClosedPeriod). */
export function isDateBeforeClosedPeriod(invoiceDateIso, now = new Date()) {
  const t = str(invoiceDateIso).trim();
  if (t.length < 7) return false;
  return t.slice(0, 7) < computeRraFilingDeadline(now).filingPeriod;
}

export function analyzeVatAnalytics(claims, now = new Date(), maxMonths = 6, maxSuppliers = 5) {
  if (!claims.length) return { monthlyTrend: [], topSuppliers: [], anomalies: [], verifiedRatio: 0, reportedRatio: 0, totalClaims: 0, qrVerifiedCount: 0, missingQrCount: 0 };
  const byPeriod = new Map();
  claims.forEach((c) => { const k = str(c.claimPeriod).slice(0, 7) || str(c.invoiceDate).slice(0, 7) || 'Unknown'; if (!byPeriod.has(k)) byPeriod.set(k, []); byPeriod.get(k).push(c); });
  const monthlyTrend = [...byPeriod.entries()].filter(([k]) => /^\d{4}-\d{2}$/.test(k)).sort(([a], [b]) => (a < b ? -1 : 1)).slice(-maxMonths)
    .map(([period, list]) => ({ period, shortLabel: MONTHS[+period.slice(5) - 1] || period.slice(-2), vatAmount: list.reduce((t, c) => t + num(c.vatAmount), 0), taxableBase: list.reduce((t, c) => t + totalBaseOf(c), 0), invoiceCount: list.length }));
  const allVat = Math.max(1, claims.reduce((t, c) => t + num(c.vatAmount), 0));
  const bySup = new Map();
  claims.forEach((c) => { const k = digits(c.supplierTin) || str(c.supplierName).trim().toLowerCase(); if (!bySup.has(k)) bySup.set(k, []); bySup.get(k).push(c); });
  const topSuppliers = [...bySup.values()].map((g) => {
    const primary = g.reduce((a, b) => (num(b.createdAt) > num(a.createdAt) ? b : a), g[0]);
    const vat = g.reduce((t, c) => t + num(c.vatAmount), 0);
    return { supplierTin: digits(primary.supplierTin), supplierName: str(primary.supplierName) || 'Unknown Merchant', totalVat: vat, totalBase: g.reduce((t, c) => t + totalBaseOf(c), 0), invoiceCount: g.length, shareFraction: Math.min(1, Math.max(0, vat / allVat)) };
  }).sort((a, b) => b.totalVat - a.totalVat).slice(0, maxSuppliers);
  const anomalies = [];
  claims.forEach((c) => { if (!c.reportedToRra && isDateBeforeClosedPeriod(c.invoiceDate, now)) anomalies.push({ id: `backdated_${c.id}_${c.claimId}`, claimId: c.claimId, title: 'Prior-period invoice', detail: `${c.supplierName} (${c.invoiceDate}) is before the current open RRA filing period.`, severity: 'WARNING' }); });
  claims.forEach((c) => {
    const d = parseFlexibleDate(c.invoiceDate);
    if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(str(c.invoiceDate).trim())) return;
    const hour = parseInt(str(c.invoiceTime).split(':')[0], 10);
    if (d.getDay() === 0 && Number.isFinite(hour) && (hour >= 22 || hour < 5)) anomalies.push({ id: `weekend_late_${c.id}_${c.claimId}`, claimId: c.claimId, title: 'Late Sunday receipt', detail: `${c.supplierName} issued at ${c.invoiceTime} on ${c.invoiceDate} — double-check business purpose.`, severity: 'INFO' });
  });
  if (claims.length >= 4) {
    const sorted = claims.map((c) => num(c.vatAmount)).sort((a, b) => a - b);
    const median = Math.max(1, sorted[Math.floor(sorted.length / 2)]);
    const threshold = Math.max(median * 5, 250000);
    claims.filter((c) => num(c.vatAmount) >= threshold && !c.verified).forEach((o) => anomalies.push({ id: `outlier_${o.id}_${o.claimId}`, claimId: o.claimId, title: 'Unusually high VAT amount', detail: `${o.supplierName}: ${Math.round(num(o.vatAmount))} RWF VAT (over 5× your median receipt).`, severity: 'WARNING' }));
  }
  claims.filter((c) => !c.reportedToRra && str(c.sdcId).trim() && !parseRraQr(c.rraVerificationCode)).slice(0, 8)
    .forEach((c) => anomalies.push({ id: `no_qr_${c.id}_${c.claimId}`, claimId: c.claimId, title: 'No RRA QR payload linked', detail: `${c.supplierName} (${str(c.invoiceNumber) || c.sdcId}) was saved without QR verification data.`, severity: 'INFO' }));
  const rank = { INFO: 0, WARNING: 1, CRITICAL: 2 };
  anomalies.sort((a, b) => rank[b.severity] - rank[a.severity]);
  return {
    monthlyTrend, topSuppliers, anomalies,
    verifiedRatio: claims.filter((c) => c.verified || c.reportedToRra).length / claims.length,
    reportedRatio: claims.filter((c) => c.reportedToRra).length / claims.length,
    totalClaims: claims.length,
    qrVerifiedCount: claims.filter((c) => parseRraQr(c.rraVerificationCode)).length,
    missingQrCount: claims.filter((c) => !parseRraQr(c.rraVerificationCode) && !str(c.rraVerificationCode).trim()).length
  };
}

const packCsv = (raw) => { const v = str(raw).replace(/"/g, '""'); return /[,"\n]/.test(v) ? `"${v}"` : v; };

/** VAT_Spreadsheet_<period>.csv in the accountant pack. */
export function formatAccountantCsv(claims) {
  const lines = ['ClaimID,Period,InvoiceDate,SupplierTIN,SupplierName,GoodsDescription,SDC_ID,ReceiptNumber,TaxableBase_RWF,VAT_18_RWF,Total_RWF,Verified,ReportedToRRA,QR_Verified'];
  claims.forEach((c) => lines.push([
    packCsv(c.claimId), packCsv(c.claimPeriod), packCsv(c.invoiceDate), packCsv(c.supplierTin), packCsv(c.supplierName),
    packCsv(str(c.goodsDescription) || str(c.category)), packCsv(c.sdcId), packCsv(c.invoiceNumber),
    totalBaseOf(c).toFixed(2), num(c.vatAmount).toFixed(2), num(c.totalAmount).toFixed(2),
    String(!!c.verified), String(!!c.reportedToRra), String(!!parseRraQr(c.rraVerificationCode))
  ].join(',')));
  return lines.join('\n') + '\n';
}

/** receipts/<TIN>_<ReceiptNo>_<Date>.<ext> */
export function buildSafePhotoEntryName(c, ext = 'jpg') {
  const tin = digits(c.supplierTin) || 'NOTIN';
  const rcpt = str(c.invoiceNumber).replace(/\//g, '-').replace(/[^A-Za-z0-9_-]/g, '') || str(c.claimId).replace(/[^A-Za-z0-9_-]/g, '');
  const date = str(c.invoiceDate).replace(/[^0-9-]/g, '') || 'nodate';
  return `${tin}_${rcpt}_${date}.${ext}`;
}

export const safePackPeriod = (label) => str(label).replace(/[^A-Za-z0-9_-]/g, '_') || 'ALL';

const WIN_ANSI = { '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '™': 0x99 };
function pdfText(t) {
  let out = '';
  for (const ch of str(t)) {
    const code = WIN_ANSI[ch] ?? ch.codePointAt(0);
    const b = code < 256 ? code : 63;
    const c = String.fromCharCode(b);
    out += c === '(' || c === ')' || c === '\\' ? `\\${c}` : c;
  }
  return out;
}

/**
 * One-page A4 summary PDF (KoraVAT_Summary_<period>.pdf), drawn like the phone's native PdfDocument page:
 * header bar, ribbon, taxpayer block, KPI box, top suppliers by VAT and the first 24 invoices. Returns Uint8Array.
 */
export function buildSummaryPdf(claims, { periodLabel = 'ALL', companyName = '', companyTin = '', generatedAt = new Date() } = {}) {
  const W = 595, H = 842;
  const nf = (x) => Math.trunc(num(x)).toLocaleString('en-US');
  const analytics = analyzeVatAnalytics(claims);
  const totalBase = claims.reduce((t, c) => t + totalBaseOf(c), 0);
  const totalVat = claims.reduce((t, c) => t + num(c.vatAmount), 0);
  const totalGross = claims.reduce((t, c) => t + num(c.totalAmount), 0);
  const ops = [];
  const rgb = (hex) => [0, 2, 4].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');
  const rect = (x1, top, x2, bottom, hex) => ops.push(`${rgb(hex)} rg ${x1} ${(H - bottom).toFixed(2)} ${x2 - x1} ${(bottom - top).toFixed(2)} re f`);
  const text = (t, x, y, size, hex, bold = false) => ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgb(hex)} rg ${x} ${(H - y).toFixed(2)} Td (${pdfText(t)}) Tj ET`);
  const teal = '10393D', sky = '28A3C7', gold = 'E8B230', green = '1B805E', muted = '4B5F61', ink = '102022';
  rect(0, 0, W, 86, teal);
  rect(0, 86, W * 0.5, 92, sky); rect(W * 0.5, 86, W * 0.75, 92, gold); rect(W * 0.75, 86, W, 92, green);
  text('KoraVAT  •  Monthly VAT Pack', 36, 44, 22, 'FFFFFF', true);
  const g = generatedAt;
  const stamp = `${pad2(g.getDate())} ${MONTHS[g.getMonth()]} ${g.getFullYear()}, ${pad2(g.getHours())}:${pad2(g.getMinutes())}`;
  text(`Period: ${periodLabel}   |   Generated: ${stamp}`, 36, 66, 11, 'CBE4E6');
  let y = 124;
  text('TAXPAYER WORKSPACE', 36, y, 10, muted); y += 18;
  text(str(companyName).trim() || 'Unnamed Company', 36, y, 15, ink, true); y += 16;
  text(`TIN: ${str(companyTin).trim() || 'Not set'}   •   ${claims.length} invoice(s)   •   QR Verified: ${analytics.qrVerifiedCount}`, 36, y, 11, muted);
  y += 22;
  rect(36, y, W - 36, y + 66, 'F4F7F7');
  const kpi = (label, value, x, hex) => { text(label, x, y + 22, 9, muted, true); text(value, x, y + 46, 14, hex, true); };
  kpi('TAXABLE BASE (EX. VAT)', `${nf(totalBase)} RWF`, 52, ink);
  kpi('CLAIMABLE 18% VAT', `${nf(totalVat)} RWF`, 232, green);
  kpi('GROSS TOTAL', `${nf(totalGross)} RWF`, 412, ink);
  y += 96;
  text('Top Suppliers by VAT Credit', 36, y, 12, teal, true); y += 18;
  analytics.topSuppliers.forEach((sup) => {
    text(`${str(sup.supplierName).slice(0, 32)} (${sup.supplierTin || '-'})`, 36, y, 10, ink);
    text(`${sup.invoiceCount} inv`, 335, y, 10, ink);
    text(`${nf(sup.totalVat)} RWF`, 440, y, 10, ink);
    y += 16;
  });
  y += 16;
  text('Invoice Register (first 24 rows; full list in CSV & .txt)', 36, y, 12, teal, true); y += 18;
  rect(36, y - 12, W - 36, y + 6, 'E3ECEB');
  [['Date', 40], ['TIN', 98], ['Supplier', 158], ['SDC Receipt #', 315], ['VAT (RWF)', 475]].forEach(([l, x]) => text(l, x, y, 8.5, ink, true));
  y += 16;
  for (const c of claims.slice(0, 24)) {
    if (y > H - 50) break;
    text(str(c.invoiceDate).slice(0, 10), 40, y, 8.5, ink);
    text(str(c.supplierTin).slice(0, 9), 98, y, 8.5, ink);
    text(str(c.supplierName).slice(0, 26), 158, y, 8.5, ink);
    text(str(c.invoiceNumber).slice(0, 18), 315, y, 8.5, ink);
    text(nf(c.vatAmount), 475, y, 8.5, ink);
    y += 14;
  }
  text('Pack includes Purchase_Ver_1.1.txt (RRA pipe-delimited UTF-8), VAT_Spreadsheet.csv, and optional receipt images.', 36, H - 24, 8, muted);
  const stream = ops.join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>`,
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'
  ];
  let out = '%PDF-1.4\n';
  const offsets = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
  return bytes;
}
