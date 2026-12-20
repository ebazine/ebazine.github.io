// Claims & Insights for the RRA VAT Scanner web app: a port of ClaimsInsightsEngine.kt (EBM-App 2.0).
// Filters and sorts claims, builds the plot data, and writes the offline (non-AI) trend report.
// Author: Elies Bazine

import { CATEGORIES, normalizeCategory, digits } from './vat-core.js';

const str = (s) => (s == null ? '' : String(s));
const num = (n) => (typeof n === 'number' && isFinite(n) ? n : Number(n) || 0);
const pad2 = (n) => String(n).padStart(2, '0');
const nf = (x) => Math.trunc(num(x)).toLocaleString('en-US');
const pct = (x) => Math.round(num(x));
const totalBaseOf = (c) => (num(c.totalTaxableBase) > 0 ? num(c.totalTaxableBase) : num(c.taxableAmountA) + num(c.taxableAmountB) + num(c.taxableAmountC) + num(c.taxableAmountD));
const sum = (list, f) => list.reduce((t, c) => t + f(c), 0);

export const VERIFICATION_FILTERS = { ALL: 'All', VERIFIED: 'Verified', UNVERIFIED: 'Unverified', REPORTED: 'Reported' };
export const TIME_RANGES = { ALL_TIME: 'All Time', LAST_7_DAYS: '7 Days', LAST_30_DAYS: '30 Days', THIS_MONTH: 'This Month', LAST_90_DAYS: '90 Days', THIS_YEAR: 'This Year' };
export const SORT_OPTIONS = {
  INVOICE_DATE_DESC: ['Invoice Date (Newest)', 'Date ↓'],
  INVOICE_DATE_ASC: ['Invoice Date (Oldest)', 'Date ↑'],
  SCAN_TIMESTAMP_DESC: ['Scan Timestamp (Newest)', 'Scanned ↓'],
  SCAN_TIMESTAMP_ASC: ['Scan Timestamp (Oldest)', 'Scanned ↑'],
  AMOUNT_DESC: ['Total Amount (Highest)', 'Amount ↓'],
  AMOUNT_ASC: ['Total Amount (Lowest)', 'Amount ↑'],
  VAT_DESC: ['VAT Amount (Highest)', 'VAT ↓'],
  VAT_ASC: ['VAT Amount (Lowest)', 'VAT ↑'],
  SUPPLIER_ASC: ['Supplier (A–Z)', 'Supplier A–Z'],
  SUPPLIER_DESC: ['Supplier (Z–A)', 'Supplier Z–A'],
  CATEGORY_ASC: ['Category (A–Z)', 'Category A–Z']
};
export const TREND_KINDS = { GROWTH: 'Trend', CONCENTRATION: 'Suppliers', EFFICIENCY: 'VAT', RISK: 'Attention', OPPORTUNITY: 'Action' };

export const DEFAULT_CRITERIA = Object.freeze({ searchQuery: '', verificationFilter: 'ALL', supplierKey: null, category: null, timeRange: 'ALL_TIME', minAmountRwf: null, maxAmountRwf: null, sortBy: 'INVOICE_DATE_DESC' });

export function activeFilterCount(c) {
  let n = 0;
  if (str(c.searchQuery).trim()) n++;
  if (c.verificationFilter !== 'ALL') n++;
  if (c.supplierKey) n++;
  if (c.category) n++;
  if (c.timeRange !== 'ALL_TIME') n++;
  if (c.minAmountRwf != null || c.maxAmountRwf != null) n++;
  return n;
}

export function describeScope(c, supplierDisplayName = null) {
  const parts = [{ ALL: 'All claims', VERIFIED: 'Verified claims', UNVERIFIED: 'Unverified claims', REPORTED: 'Reported claims' }[c.verificationFilter] || 'All claims'];
  if (c.timeRange !== 'ALL_TIME') parts.push(TIME_RANGES[c.timeRange]);
  if (c.supplierKey) parts.push(`Supplier: ${supplierDisplayName || c.supplierKey}`);
  if (c.category) parts.push(`Category: ${c.category}`);
  if (c.minAmountRwf != null || c.maxAmountRwf != null) parts.push(`${c.minAmountRwf != null ? nf(c.minAmountRwf) : '0'}–${c.maxAmountRwf != null ? nf(c.maxAmountRwf) : '∞'} RWF`);
  if (str(c.searchQuery).trim()) parts.push(`"${str(c.searchQuery).trim()}"`);
  return parts.join(' • ');
}

export function supplierKeyFor(c) {
  const tin = digits(c.supplierTin);
  return tin ? `TIN:${tin}` : `NAME:${str(c.supplierName).trim().toLowerCase() || 'unknown'}`;
}

export const categoryOf = (c) => normalizeCategory(c.category, c.supplierName, c.goodsDescription);

const createdMs = (c) => num(c.createdAt);

function invoiceDateMs(c) {
  const m = str(c.invoiceDate).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3] ? d.getTime() : null;
}
export const claimTimestampMs = (c) => invoiceDateMs(c) ?? createdMs(c);

export function periodKeyOf(c) {
  const d = str(c.invoiceDate).trim();
  if (d.length >= 7 && d[4] === '-') return d.slice(0, 7);
  const p = str(c.claimPeriod).trim();
  if (p.length >= 7 && p[4] === '-') return p.slice(0, 7);
  const t = new Date(createdMs(c));
  return `${t.getFullYear()}-${pad2(t.getMonth() + 1)}`;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function formatMonthShort(period) {
  const parts = str(period).split('-');
  if (parts.length < 2) return str(period).slice(0, 6);
  const m = parseInt(parts[1], 10);
  return `${SHORT_MONTHS[m - 1] || parts[1]} '${parts[0].slice(-2)}`;
}

export function distinctSuppliers(claims) {
  const groups = new Map();
  claims.forEach((c) => { const k = supplierKeyFor(c); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(c); });
  return [...groups.entries()].map(([key, list]) => ({
    key,
    displayName: str(list.find((c) => str(c.supplierName).trim())?.supplierName).trim() || 'Unknown Supplier',
    supplierTin: str(list.find((c) => str(c.supplierTin).trim())?.supplierTin).trim(),
    claimCount: list.length
  })).sort((a, b) => b.claimCount - a.claimCount || a.displayName.toLowerCase().localeCompare(b.displayName.toLowerCase()));
}

export function distinctCategories(claims) {
  const present = new Set(claims.map(categoryOf));
  const ordered = CATEGORIES.filter((l) => present.has(l));
  return [...ordered, ...[...present].filter((x) => !ordered.includes(x)).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))];
}

function matchesTime(c, range, now) {
  if (range === 'ALL_TIME') return true;
  const ms = claimTimestampMs(c), day = 86400000, nowMs = now.getTime();
  switch (range) {
    case 'LAST_7_DAYS': return ms >= nowMs - 7 * day;
    case 'LAST_30_DAYS': return ms >= nowMs - 30 * day;
    case 'LAST_90_DAYS': return ms >= nowMs - 90 * day;
    case 'THIS_MONTH': return periodKeyOf(c) === `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
    case 'THIS_YEAR': return periodKeyOf(c).startsWith(String(now.getFullYear()));
    default: return true;
  }
}

const invoiceSortKey = (c) => `${str(c.invoiceDate).trim() || '0000-00-00'}T${str(c.invoiceTime).trim() || '00:00:00'}`;
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function sortClaims(claims, sortBy) {
  const list = [...claims];
  const sup = (c) => str(c.supplierName).trim().toLowerCase();
  const by = {
    INVOICE_DATE_DESC: (a, b) => cmp(invoiceSortKey(b), invoiceSortKey(a)) || createdMs(b) - createdMs(a),
    INVOICE_DATE_ASC: (a, b) => cmp(invoiceSortKey(a), invoiceSortKey(b)) || createdMs(a) - createdMs(b),
    SCAN_TIMESTAMP_DESC: (a, b) => createdMs(b) - createdMs(a),
    SCAN_TIMESTAMP_ASC: (a, b) => createdMs(a) - createdMs(b),
    AMOUNT_DESC: (a, b) => num(b.totalAmount) - num(a.totalAmount) || createdMs(b) - createdMs(a),
    AMOUNT_ASC: (a, b) => num(a.totalAmount) - num(b.totalAmount) || createdMs(a) - createdMs(b),
    VAT_DESC: (a, b) => num(b.vatAmount) - num(a.vatAmount) || num(b.totalAmount) - num(a.totalAmount),
    VAT_ASC: (a, b) => num(a.vatAmount) - num(b.vatAmount) || num(a.totalAmount) - num(b.totalAmount),
    SUPPLIER_ASC: (a, b) => cmp(sup(a), sup(b)) || cmp(invoiceSortKey(b), invoiceSortKey(a)),
    SUPPLIER_DESC: (a, b) => cmp(sup(b), sup(a)) || cmp(invoiceSortKey(b), invoiceSortKey(a)),
    CATEGORY_ASC: (a, b) => cmp(categoryOf(a).toLowerCase(), categoryOf(b).toLowerCase()) || num(b.totalAmount) - num(a.totalAmount)
  }[sortBy] || ((a, b) => cmp(invoiceSortKey(b), invoiceSortKey(a)));
  return list.sort(by);
}

export function filterAndSort(claims, criteria, now = new Date()) {
  const q = str(criteria.searchQuery).trim().toLowerCase();
  const wantCat = criteria.category ? normalizeCategory(criteria.category).toLowerCase() : null;
  const out = claims.filter((c) => {
    const v = criteria.verificationFilter;
    if (v === 'VERIFIED' && !c.verified) return false;
    if (v === 'UNVERIFIED' && (c.verified || c.reportedToRra)) return false;
    if (v === 'REPORTED' && !c.reportedToRra) return false;
    if (criteria.supplierKey && supplierKeyFor(c) !== criteria.supplierKey) return false;
    if (wantCat && categoryOf(c).toLowerCase() !== wantCat) return false;
    if (!matchesTime(c, criteria.timeRange, now)) return false;
    if (criteria.minAmountRwf != null && num(c.totalAmount) < criteria.minAmountRwf) return false;
    if (criteria.maxAmountRwf != null && num(c.totalAmount) > criteria.maxAmountRwf) return false;
    if (q && ![c.supplierName, c.supplierTin, c.invoiceNumber, c.goodsDescription, c.category, categoryOf(c), c.claimId, c.invoiceDate].some((x) => str(x).toLowerCase().includes(q))) return false;
    return true;
  });
  return sortClaims(out, criteria.sortBy);
}

const isDone = (c) => c.verified || c.reportedToRra;

export function computeAnalytics(claims) {
  const total = claims.length;
  const reported = claims.filter((c) => c.reportedToRra);
  const ready = claims.filter((c) => c.verified && !c.reportedToRra);
  const unverified = claims.filter((c) => !c.verified && !c.reportedToRra);
  const spend = sum(claims, (c) => num(c.totalAmount));
  const base = sum(claims, totalBaseOf);
  const vat = sum(claims, (c) => num(c.vatAmount));
  const byPeriod = new Map();
  claims.forEach((c) => { const k = periodKeyOf(c); if (!byPeriod.has(k)) byPeriod.set(k, []); byPeriod.get(k).push(c); });
  const monthlySeries = [...byPeriod.entries()].sort(([a], [b]) => cmp(a, b)).slice(-6).map(([period, list]) => ({
    period, shortLabel: formatMonthShort(period), totalSpendRwf: sum(list, (c) => num(c.totalAmount)), totalVatRwf: sum(list, (c) => num(c.vatAmount)),
    claimCount: list.length, verifiedCount: list.filter(isDone).length, unverifiedCount: list.filter((c) => !isDone(c)).length
  }));
  const byCat = new Map();
  claims.forEach((c) => { const k = categoryOf(c); if (!byCat.has(k)) byCat.set(k, []); byCat.get(k).push(c); });
  const categoryBreakdown = [...byCat.entries()].map(([category, list]) => {
    const s = sum(list, (c) => num(c.totalAmount));
    return { category, totalSpendRwf: s, totalVatRwf: sum(list, (c) => num(c.vatAmount)), claimCount: list.length, sharePercent: spend > 0 ? (s / spend) * 100 : 0 };
  }).sort((a, b) => b.totalSpendRwf - a.totalSpendRwf);
  const bySup = new Map();
  claims.forEach((c) => { const k = supplierKeyFor(c); if (!bySup.has(k)) bySup.set(k, []); bySup.get(k).push(c); });
  const topSuppliers = [...bySup.entries()].map(([key, list]) => {
    const s = sum(list, (c) => num(c.totalAmount));
    return {
      key, supplierName: str(list.find((c) => str(c.supplierName).trim())?.supplierName).trim() || 'Unknown Supplier',
      supplierTin: str(list.find((c) => str(c.supplierTin).trim())?.supplierTin).trim(),
      totalSpendRwf: s, totalVatRwf: sum(list, (c) => num(c.vatAmount)), claimCount: list.length,
      verifiedCount: list.filter(isDone).length, unverifiedCount: list.filter((c) => !isDone(c)).length,
      sharePercent: spend > 0 ? (s / spend) * 100 : 0
    };
  }).sort((a, b) => b.totalSpendRwf - a.totalSpendRwf);
  const labels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const wc = [0, 0, 0, 0, 0, 0, 0], ws = [0, 0, 0, 0, 0, 0, 0];
  claims.forEach((c) => { const i = (new Date(claimTimestampMs(c)).getDay() + 6) % 7; wc[i]++; ws[i] += num(c.totalAmount); });
  const weekdayActivity = labels.map((shortLabel, dayIndex) => ({ dayIndex, shortLabel, claimCount: wc[dayIndex], totalSpendRwf: ws[dayIndex] }));
  const amountBuckets = [['< 25k', 0, 25000], ['25k–100k', 25000, 100000], ['100k–300k', 100000, 300000], ['300k+', 300000, null]].map(([label, lo, hi]) => {
    const m = claims.filter((c) => num(c.totalAmount) >= lo && (hi == null || num(c.totalAmount) < hi));
    return { label, minInclusive: lo, maxExclusive: hi, claimCount: m.length, totalSpendRwf: sum(m, (c) => num(c.totalAmount)) };
  });
  return {
    totalClaims: total, verifiedReadyCount: ready.length, reportedCount: reported.length, unverifiedCount: unverified.length,
    totalSpendRwf: spend, totalTaxableBaseRwf: base, totalVatRwf: vat,
    verifiedVatRwf: sum(claims.filter(isDone), (c) => num(c.vatAmount)), unverifiedVatRwf: sum(unverified, (c) => num(c.vatAmount)), reportedVatRwf: sum(reported, (c) => num(c.vatAmount)),
    averageReceiptRwf: total ? spend / total : 0, effectiveVatRatePercent: base > 0 ? (vat / base) * 100 : 0,
    verificationCompletionPercent: total ? ((reported.length + ready.length) / total) * 100 : 0,
    monthlySeries, categoryBreakdown, topSuppliers, weekdayActivity, amountBuckets
  };
}

export function monthOverMonthPct(series) {
  if (series.length < 2) return null;
  const prev = series[series.length - 2].totalSpendRwf, latest = series[series.length - 1].totalSpendRwf;
  return prev <= 0 ? null : ((latest - prev) / prev) * 100;
}

/** Deterministic trend report: works with no network and no API key. */
export function buildOfflineTrendReport(claims, scopeDescription) {
  const a = computeAnalytics(claims);
  const mom = monthOverMonthPct(a.monthlySeries);
  const topSup = a.topSuppliers[0] || null, topCat = a.categoryBreakdown[0] || null;
  const peak = a.weekdayActivity.reduce((best, d) => (!best || d.totalSpendRwf > best.totalSpendRwf ? d : best), null);
  const peakLabel = peak && peak.claimCount > 0 ? peak.shortLabel : '—';
  const base = { engineLabel: 'Statistical Trend Analysis (No AI)', isAiPowered: false, scopeDescription, generatedAtMs: Date.now() };
  if (!claims.length) {
    return { ...base, engineLabel: 'KoraVAT Offline Analytics Engine', headline: 'No Matching Claims in Current Filter',
      executiveSummary: 'Adjust or reset your active filters, or scan new EBM receipts to unlock spend trajectories, supplier insights, and VAT recovery recommendations.',
      analyzedCount: 0, totalSpendRwf: 0, totalVatRwf: 0, monthOverMonthSpendPct: null, topSupplierSharePct: 0, unverifiedVatPendingRwf: 0, averageReceiptRwf: 0,
      medianReceiptRwf: 0, effectiveVatRatePercent: 0, repeatSupplierRatioPct: 0, peakWeekday: '—', categoryMomentum: [], supplierFrequency: [], anomalyFlags: [], highlights: [],
      recommendations: ['Reset active filters or scan your latest RRA EBM receipts to begin tracking purchase trends.'] };
  }
  const highlights = [];
  if (mom != null && a.monthlySeries.length >= 2) {
    const latest = a.monthlySeries[a.monthlySeries.length - 1], prev = a.monthlySeries[a.monthlySeries.length - 2];
    highlights.push({ title: 'Monthly Purchase Trajectory', kind: 'GROWTH', metricBadge: `${mom >= 0 ? '+' : ''}${pct(mom)}% MoM`,
      detail: `Spend ${mom >= 0 ? 'increased' : 'decreased'} from ${nf(prev.totalSpendRwf)} RWF (${prev.shortLabel}) to ${nf(latest.totalSpendRwf)} RWF (${latest.shortLabel}) across ${latest.claimCount} invoice(s).` });
  } else {
    const only = a.monthlySeries[0];
    highlights.push({ title: 'Average Receipt Size', kind: 'GROWTH', metricBadge: `${nf(a.averageReceiptRwf)} RWF avg`,
      detail: `Across ${a.totalClaims} invoice(s)${only ? ` in ${only.period}` : ''}, your average gross purchase is ${nf(a.averageReceiptRwf)} RWF.` });
  }
  if (topSup) {
    const conc = topSup.sharePercent >= 45 && a.topSuppliers.length > 1;
    highlights.push({ title: conc ? 'High Supplier Concentration' : 'Leading Vendor Partner', kind: conc ? 'RISK' : 'CONCENTRATION', metricBadge: `${pct(topSup.sharePercent)}% share`,
      detail: `${topSup.supplierName} accounts for ${pct(topSup.sharePercent)}% of spend (${nf(topSup.totalSpendRwf)} RWF across ${topSup.claimCount} receipt(s)).` });
  }
  if (topCat) highlights.push({ title: 'Dominant Purchase Category', kind: 'EFFICIENCY', metricBadge: `${pct(topCat.sharePercent)}% of spend`,
    detail: `${topCat.category} leads procurement with ${nf(topCat.totalSpendRwf)} RWF spend and ${nf(topCat.totalVatRwf)} RWF recoverable VAT.` });
  if (a.unverifiedCount > 0) highlights.push({ title: 'Unverified VAT Waiting Approval', kind: 'RISK', metricBadge: `${nf(a.unverifiedVatRwf)} RWF pending`,
    detail: `${a.unverifiedCount} receipt(s) holding ${nf(a.unverifiedVatRwf)} RWF in input VAT have not been verified yet and won't be included in your RRA filing until approved.` });
  else highlights.push({ title: 'Clean Verification Pipeline', kind: 'EFFICIENCY', metricBadge: '100% verified',
    detail: `All ${a.totalClaims} matched receipt(s) are verified (${a.reportedCount} reported to RRA, ${a.verifiedReadyCount} ready to file).` });
  if (a.totalTaxableBaseRwf > 0) {
    const rate = `${a.effectiveVatRatePercent.toFixed(1)}%`;
    const low = a.effectiveVatRatePercent < 12;
    highlights.push({ title: 'VAT Recovery Yield', kind: low ? 'OPPORTUNITY' : 'EFFICIENCY', metricBadge: `${rate} eff. VAT`,
      detail: low ? `Effective VAT is ${rate} of taxable base — many items appear VAT-exempt (Class A) or zero-rated. Double-check Tax Class B extraction on large bills.`
        : `Effective VAT rate across your taxable base is ${rate}, generating ${nf(a.totalVatRwf)} RWF in recoverable input VAT.` });
  }
  const recs = [];
  if (a.unverifiedCount > 0) recs.push(`Review and approve the ${a.unverifiedCount} unverified claim(s) to unlock ${nf(a.unverifiedVatRwf)} RWF before the RRA 15th filing deadline.`);
  if (a.verifiedReadyCount > 0) recs.push(`Export your Purchase_Ver_1.1.txt batch in the File tab for ${a.verifiedReadyCount} verified invoice(s) ready for RRA declaration.`);
  if (topSup && topSup.sharePercent >= 45 && a.topSuppliers.length > 1) recs.push(`Verify TIN ${topSup.supplierTin || '(missing)'} and SDC receipts for ${topSup.supplierName}, as they represent ${pct(topSup.sharePercent)}% of spend.`);
  if (a.effectiveVatRatePercent >= 0.1 && a.effectiveVatRatePercent <= 12) recs.push('Confirm whether receipts with low VAT yield include VAT-exempt Class A goods or missed 18% Tax Class B lines.');
  if (peak && peak.claimCount >= 2) recs.push(`Most procurement occurs on ${peak.shortLabel}s (${peak.claimCount} bills) — schedule a quick weekly receipt scan review right after.`);
  if (!recs.length) recs.push('Keep scanning EBM receipts promptly to maintain accurate monthly VAT credit forecasting.');
  const headline = a.unverifiedCount > 0 && a.unverifiedVatRwf >= a.totalVatRwf * 0.35 ? `${nf(a.unverifiedVatRwf)} RWF in Unverified VAT Ready to Unlock`
    : mom != null && mom >= 15 ? `Purchases Up +${pct(mom)}% Month-over-Month`
      : mom != null && mom <= -15 ? `Purchases Down ${pct(Math.abs(mom))}% Month-over-Month`
        : topCat ? `${topCat.category} Leads ${nf(a.totalSpendRwf)} RWF Spend`
          : `${a.totalClaims} Claims Analyzed • ${nf(a.totalVatRwf)} RWF VAT`;
  const summary = `Analyzed ${a.totalClaims} claim(s) totaling ${nf(a.totalSpendRwf)} RWF with ${nf(a.totalVatRwf)} RWF in 18% input VAT (${pct(a.verificationCompletionPercent)}% verified). `
    + (topSup ? `Top supplier is ${topSup.supplierName} (${pct(topSup.sharePercent)}% of spend). ` : '')
    + (a.unverifiedCount > 0 ? `${a.unverifiedCount} receipt(s) remain unverified.` : 'Every invoice in this selection is verified.');
  const amounts = claims.map((c) => num(c.totalAmount)).sort((x, y) => x - y);
  const mid = Math.floor(amounts.length / 2);
  const median = amounts.length % 2 === 1 ? amounts[mid] : (amounts[mid - 1] + amounts[mid]) / 2;
  const periods = [...new Set(claims.map(periodKeyOf))].sort();
  const latestP = periods[periods.length - 1] ?? null, prevP = periods.length >= 2 ? periods[periods.length - 2] : null;
  const categoryMomentum = a.categoryBreakdown.slice(0, 5).map((cat) => {
    const cc = claims.filter((c) => categoryOf(c) === cat.category);
    const latestSpend = latestP != null ? sum(cc.filter((c) => periodKeyOf(c) === latestP), (c) => num(c.totalAmount)) : cat.totalSpendRwf;
    const prevSpend = prevP != null ? sum(cc.filter((c) => periodKeyOf(c) === prevP), (c) => num(c.totalAmount)) : 0;
    return { category: cat.category, latestSpendRwf: latestSpend, previousSpendRwf: prevSpend, deltaPercent: prevP == null ? null : prevSpend > 0 ? ((latestSpend - prevSpend) / prevSpend) * 100 : null, sharePercent: cat.sharePercent, claimCount: cat.claimCount };
  });
  const repeat = sum(a.topSuppliers.filter((x) => x.claimCount >= 2), (x) => x.claimCount);
  const supplierFrequency = a.topSuppliers.slice(0, 5).map((x) => ({ supplierName: x.supplierName, supplierTin: x.supplierTin, claimCount: x.claimCount, averageReceiptRwf: x.claimCount ? x.totalSpendRwf / x.claimCount : 0, totalSpendRwf: x.totalSpendRwf, sharePercent: x.sharePercent, isRepeatVendor: x.claimCount >= 2 }));
  const anomalyFlags = [];
  if (claims.length >= 3 && median > 0) {
    const threshold = Math.max(median * 2, a.averageReceiptRwf * 1.65);
    const biggest = claims.filter((c) => num(c.totalAmount) >= threshold).sort((x, y) => num(y.totalAmount) - num(x.totalAmount))[0];
    if (biggest) {
      const mult = (num(biggest.totalAmount) / median).toFixed(1);
      anomalyFlags.push({ title: 'High-Value Outlier Receipt', badge: `${mult}x median`, detail: `${biggest.supplierName} (${biggest.invoiceDate}) is ${nf(biggest.totalAmount)} RWF — ${mult}x your median receipt size.` });
    }
  }
  const groups = new Map();
  claims.forEach((c) => { const k = `${supplierKeyFor(c)}|${str(c.invoiceDate).trim()}|${Math.trunc(num(c.totalAmount))}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(c); });
  const dupGroup = [...groups.values()].find((g) => g.length >= 2);
  if (dupGroup) anomalyFlags.push({ title: 'Same-Day Identical Purchase', badge: `${dupGroup.length} identical`, detail: `${dupGroup.length} receipts from ${dupGroup[0].supplierName} on ${dupGroup[0].invoiceDate} for ${nf(dupGroup[0].totalAmount)} RWF each — verify they are not duplicate scans.` });
  const lowVat = claims.filter((c) => num(c.totalAmount) >= 25000 && totalBaseOf(c) > 0 && num(c.vatAmount) / totalBaseOf(c) < 0.10);
  if (lowVat.length) anomalyFlags.push({ title: 'Low-VAT or Exempt-Heavy Bills', badge: `${lowVat.length} bill(s)`, detail: `${lowVat.length} receipt(s) above 25,000 RWF have under 10% effective VAT — confirm whether items are Tax Class A exempt or missing 18% Class B.` });
  return {
    ...base, headline, executiveSummary: summary, analyzedCount: a.totalClaims, totalSpendRwf: a.totalSpendRwf, totalVatRwf: a.totalVatRwf,
    monthOverMonthSpendPct: mom, topSupplierSharePct: topSup ? topSup.sharePercent : 0, unverifiedVatPendingRwf: a.unverifiedVatRwf,
    averageReceiptRwf: a.averageReceiptRwf, medianReceiptRwf: median, effectiveVatRatePercent: a.effectiveVatRatePercent,
    repeatSupplierRatioPct: a.totalClaims ? (repeat / a.totalClaims) * 100 : 0, peakWeekday: peakLabel,
    categoryMomentum, supplierFrequency, anomalyFlags, highlights, recommendations: recs
  };
}

export const AI_TREND_SYSTEM_PROMPT = `You are a senior Rwanda Revenue Authority (RRA) VAT & procurement analytics advisor inside the KoraVAT app.
Analyze the user's purchase claims, spend trajectory, supplier concentration, category mix, and verification pipeline.
Always ground every insight strictly in the numeric data provided (currency is RWF; standard Rwanda VAT rate is 18%).
Return ONLY valid JSON with no markdown fences and no extra commentary.`;

export function buildAiTrendPrompt(claims, a, scopeDescription) {
  const L = [];
  L.push("Analyze this Rwandan taxpayer's filtered VAT purchase claims and produce concise, actionable purchase trend insights.");
  L.push(`Scope: ${scopeDescription}`);
  L.push(`Total claims: ${a.totalClaims} (Reported: ${a.reportedCount}, Verified Ready: ${a.verifiedReadyCount}, Unverified: ${a.unverifiedCount})`);
  L.push(`Total Spend: ${Math.trunc(a.totalSpendRwf)} RWF | Total VAT: ${Math.trunc(a.totalVatRwf)} RWF | Unverified VAT Pending: ${Math.trunc(a.unverifiedVatRwf)} RWF | Avg Receipt: ${Math.trunc(a.averageReceiptRwf)} RWF | Effective VAT Rate: ${a.effectiveVatRatePercent.toFixed(1)}%`);
  L.push('', 'Monthly Spend & VAT:');
  a.monthlySeries.forEach((m) => L.push(`- ${m.period}: spend=${Math.trunc(m.totalSpendRwf)} RWF, vat=${Math.trunc(m.totalVatRwf)} RWF, count=${m.claimCount} (verified=${m.verifiedCount}, unverified=${m.unverifiedCount})`));
  L.push('', 'Top Categories:');
  a.categoryBreakdown.slice(0, 6).forEach((c) => L.push(`- ${c.category}: spend=${Math.trunc(c.totalSpendRwf)} RWF (${pct(c.sharePercent)}%), vat=${Math.trunc(c.totalVatRwf)} RWF, count=${c.claimCount}`));
  L.push('', 'Top Suppliers:');
  a.topSuppliers.slice(0, 8).forEach((s) => L.push(`- ${s.supplierName} (TIN ${s.supplierTin || 'missing'}): spend=${Math.trunc(s.totalSpendRwf)} RWF (${pct(s.sharePercent)}%), vat=${Math.trunc(s.totalVatRwf)} RWF, count=${s.claimCount}, unverified=${s.unverifiedCount}`));
  L.push('', 'Recent Sample Invoices (up to 25):');
  [...claims].sort((x, y) => cmp(invoiceSortKey(y), invoiceSortKey(x))).slice(0, 25).forEach((c) => {
    const status = c.reportedToRra ? 'REPORTED' : c.verified ? 'VERIFIED' : 'UNVERIFIED';
    L.push(`- ${c.invoiceDate} | ${c.supplierName} | ${categoryOf(c)} | total=${Math.trunc(num(c.totalAmount))} RWF | vat=${Math.trunc(num(c.vatAmount))} RWF | ${status} | goods=${str(c.goodsDescription).slice(0, 40)}`);
  });
  L.push('', `Return ONLY a valid JSON object matching this exact schema:
{
  "headline": "Short punchy 5-10 word headline summarizing the most important purchase trend",
  "executive_summary": "2-3 sentence executive summary grounded in the RWF amounts, suppliers, categories, and verification status",
  "highlights": [
    {
      "title": "Short 3-5 word insight title",
      "detail": "1-2 concise sentences explaining the pattern or anomaly with real numbers",
      "metric_badge": "Short stat pill like +18% MoM or 42% share",
      "kind": "One of: GROWTH, CONCENTRATION, EFFICIENCY, RISK, OPPORTUNITY"
    }
  ],
  "recommendations": [
    "Actionable recommendation 1 for better VAT recovery, supplier negotiation, or filing hygiene",
    "Actionable recommendation 2",
    "Actionable recommendation 3"
  ]
}
Provide 3 to 5 highlights and 3 to 4 recommendations.`);
  return L.join('\n');
}

/** Merges the AI's JSON into the offline report (keeps the offline numbers, takes the AI's words). */
export function parseAiTrendJson(rawText, claims, scopeDescription, engineLabel) {
  const fallback = buildOfflineTrendReport(claims, scopeDescription);
  let t = str(rawText).trim().replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  if (t.startsWith('```json')) t = t.slice(7); else if (t.startsWith('```')) t = t.slice(3);
  if (t.endsWith('```')) t = t.slice(0, -3);
  t = t.trim();
  const i = t.indexOf('{'), j = t.lastIndexOf('}');
  let json;
  try { json = JSON.parse(i >= 0 && j > i ? t.slice(i, j + 1) : t); } catch { throw new Error('Could not parse AI trend report JSON. Please retry.'); }
  if (!json || typeof json !== 'object') throw new Error('Could not parse AI trend report JSON. Please retry.');
  const s = (o, k) => (o && o[k] != null ? String(o[k]).trim() : '');
  const highlights = (Array.isArray(json.highlights) ? json.highlights : []).map((o) => {
    const title = s(o, 'title'), detail = s(o, 'detail');
    if (!title || !detail) return null;
    const kind = s(o, 'kind').toUpperCase();
    return { title, detail, metricBadge: s(o, 'metric_badge'), kind: TREND_KINDS[kind] ? kind : 'GROWTH' };
  }).filter(Boolean);
  const recommendations = (Array.isArray(json.recommendations) ? json.recommendations : []).map((r) => str(r).trim()).filter(Boolean);
  return {
    ...fallback,
    headline: s(json, 'headline') || fallback.headline,
    executiveSummary: s(json, 'executive_summary') || fallback.executiveSummary,
    engineLabel, isAiPowered: true,
    highlights: highlights.length ? highlights : fallback.highlights,
    recommendations: recommendations.length ? recommendations : fallback.recommendations,
    generatedAtMs: Date.now()
  };
}
