// app.js — KoraVAT web companion (the RRA VAT Scanner website for the KoraVAT Android app).
// Reads and writes the same Firestore data as the EBM-App Android app. Scanning stays on the phone.
// Author: Elies Bazine

import * as core from './vat-core.js';
import * as ins from './insights.js';
import * as ai from './ai.js';
import {
  FIREBASE_CONFIG, FIRESTORE_DATABASE_ID, GOOGLE_OAUTH_CLIENT_ID,
  FIREBASE_SDK_VERSION, QR_MODULE_URL, JSZIP_URL
} from './config.js';

const APP_VERSION = '2.0.0';
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const SOURCE_TYPES = ['PHOTO', 'PDF', 'MANUAL', 'SAMPLE', 'CAMERAX'];
const CODE_TTL_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------- helpers

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const T = (s, n) => String(s ?? '').trim().slice(0, n);
const N = (v) => { const n = Number(v); return isFinite(n) && n > 0 ? n : 0; };
const rwf = (n) => core.formatRwf(n);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const LS = {
  get(k, d) { try { const v = localStorage.getItem('vatscan.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('vatscan.' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
  del(k) { try { localStorage.removeItem('vatscan.' + k); } catch { /* ignore */ } }
};

function niceDate(iso) {
  const d = core.normalizeComparableDate(iso);
  if (!d) return esc(iso || '—');
  const [y, m, dd] = d.split('-');
  return `${Number(dd)} ${MONTHS[Number(m) - 1]} ${y}`;
}
function niceTime(ms) {
  if (!ms) return '—';
  const d = new Date(ms);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function periodLabel(p) {
  if (!p || p === 'ALL') return 'All periods';
  const [y, m] = p.split('-');
  return MONTHS[Number(m) - 1] ? `${MONTHS[Number(m) - 1]} ${y}` : p;
}
function loadScript(src) {
  return new Promise((resolve, reject) => {
    if ($$('script').some((s) => s.src === src)) return resolve();
    const s = document.createElement('script');
    s.src = src; s.async = true; s.onload = () => resolve(); s.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.appendChild(s);
  });
}
function download(name, content, mime) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
}
function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve('__timeout__'), ms))]);
}

// ---------------------------------------------------------------- state

const DEFAULT_PROFILE = { buyerName: '', buyerTin: '', buyerPhone: '', sheetsUrl: '', rraPortalUrl: core.DEFAULT_RRA_PORTAL_URL, autoSync: false, selectedPeriod: '' };

// The phone's KoraMenuHierarchy: every screen has sub-menus. The first entry is the default.
const MENUS = {
  code: [['active', 'Active QR'], ['request', 'New Code'], ['merchants', 'Merchants'], ['history', 'History']],
  verify: [['review', 'Quick Check'], ['details', 'EBM & Buyer'], ['ai_audit', 'QA Audit']],
  verified: [['ready', 'Ready to File'], ['reported', 'Reported'], ['all_verified', 'All Verified']],
  file: [['export', 'Export .txt'], ['organize', 'Split Sets'], ['validate', 'Validate .txt'], ['sheets', 'Sheets Sync']],
  insights: [['browse', 'Browse & Sort'], ['plots', 'Plots & Stats'], ['trends', 'Trend Analysis']],
  scans: [['ai_qa', 'Batch QA Audit'], ['claims', 'Bulk Stage Tag']],
  settings: [['account', 'Account'], ['taxpayer', 'Taxpayer'], ['gemini', 'AI (Optional)'], ['backup', 'Cloud Backup'], ['guide', 'Tutorial & Web']]
};
const savedSub = (menu) => { const v = LS.get(`sub.${menu}`, ''); return MENUS[menu].some(([id]) => id === v) ? v : MENUS[menu][0][0]; };
const TAB_IDS = ['code', 'verify', 'verified', 'file', 'insights', 'scans', 'settings'];

// Menus and key labels in English, French or Kinyarwanda (the phone's values-fr and values-rw strings).
const LANGS = { en: 'English', fr: 'Français', rw: 'Ikinyarwanda' };
const I18N = {
  en: { code: 'Code', verify: 'Verify', verified: 'Verified', file: 'File', insights: 'Insights', scans: 'Batch QA', settings: 'Settings', deadline: 'RRA VAT Filing Deadline', dueToday: 'Due today ({0})', daysLeft: '{0} days left • Due {1}', pack: 'Accountant Monthly Pack (.zip)', packDesc: 'Bundle branded PDF summary, official Purchase_Ver_1.1.txt, CSV register, and optional receipt photos.', packBtn: 'Build & Share Pack', language: 'Language', languageDesc: 'Choose English, French, or Kinyarwanda for menus and key labels.' },
  fr: { code: 'Code', verify: 'Vérifier', verified: 'Vérifiés', file: 'Déclarer', insights: 'Analyses', scans: 'Lot QA', settings: 'Paramètres', deadline: 'Échéance de déclaration TVA (RRA)', dueToday: "Échéance aujourd'hui ({0})", daysLeft: '{0} jours restants • Échéance {1}', pack: 'Dossier mensuel du comptable (.zip)', packDesc: 'Regroupe le résumé PDF, le Purchase_Ver_1.1.txt officiel, le registre CSV et, au choix, les photos des reçus.', packBtn: 'Créer et partager', language: 'Langue', languageDesc: 'Choisissez anglais, français ou kinyarwanda pour les menus et les libellés clés.' },
  rw: { code: 'Kode', verify: 'Suzuma', verified: 'Byemejwe', file: 'Menyekanisha', insights: 'Isesengura', scans: 'Lisiti', settings: 'Igenamiterere', deadline: 'Itariki ntarengwa ya TVA (RRA)', dueToday: 'Itariki ni uyu munsi ({0})', daysLeft: 'Hasigaye iminsi {0} • Kugeza {1}', pack: 'Dosiye y’umucungamutungo (.zip)', packDesc: 'Irimo raporo ya PDF, Purchase_Ver_1.1.txt, CSV hamwe n’amafoto ubishatse.', packBtn: 'Kora kandi usangize', language: 'Ururimi', languageDesc: 'Hitamo Icyongereza, Igifaransa cyangwa Ikinyarwanda.' }
};
const lang = () => (LANGS[LS.get('lang', 'en')] ? LS.get('lang', 'en') : 'en');
const t = (key, ...args) => String((I18N[lang()] || I18N.en)[key] ?? I18N.en[key] ?? key).replace(/\{(\d)\}/g, (_, i) => args[Number(i)] ?? '');

const state = {
  mode: null,           // 'firebase' | 'demo'
  user: null,
  loaded: { claims: false, codes: false, suppliers: false, profile: false },
  fromCache: false,
  claims: [], codes: [], suppliers: [], profile: { ...DEFAULT_PROFILE }, profileExists: false,
  tab: TAB_IDS.includes(LS.get('tab', 'verify')) ? LS.get('tab', 'verify') : 'verify',
  scans: { stage: 'ALL', period: 'ALL', q: '', selecting: false, selected: new Set() },
  verifyId: null,
  file: { period: 'ALL', onlyUnreported: true, verifiedOnly: true, markReported: false, cfg: { ...core.DEFAULT_TXT_CONFIG, ...LS.get('txtCfg', {}) } },
  editor: null,         // { id, draft, dirty, baseUpdatedAt, where }
  staleNotice: false,
  codeForm: { tin: '', name: '' },
  code: { q: '' },      // merchant / purchase code search, shared by the Code sub-menus (as on the phone)
  sub: Object.fromEntries(Object.keys(MENUS).map((m) => [m, savedSub(m)])),
  verified: { q: '', period: 'ALL', justApproved: null },   // Verified list filters and the 'moved to Verified' banner
  models: null,          // live Gemini model list from the user's key ({ list, status, message })
  goodsBusy: false,     // AI goods summary running
  imp: null,           // { name, source, parsed, filter } for a loaded validation file
  qa: { scan: null, scans: null, file: null },  // QA audit results per place (offline rules or AI)
  geminiTest: null,     // { status, message } from the Settings test button
  insights: { ...ins.DEFAULT_CRITERIA, ...LS.get('insightsCriteria', {}), filtersOpen: false },
  trend: null,          // { status, report, error, scope } for the optional AI deep-dive
  freeRiderRoute: '',   // last Free-Rider route, e.g. "Groq • llama-3.3-70b-versatile (failover from Gemini)"
  packBusy: false
};
let store = null;

// ---------------------------------------------------------------- Firestore payloads (must match firestore.rules)

function itemsForFirestore(items) {
  return (Array.isArray(items) ? items : []).slice(0, 100).filter((i) => i && typeof i === 'object').map((i) => ({
    name: T(i.name, 200), quantity: i.quantity == null ? 1 : N(i.quantity), unitPrice: N(i.unitPrice),
    taxCode: T(i.taxCode || 'B', 8) || 'B', totalPrice: N(i.totalPrice)
  }));
}

/** Action A of the rules: edit / verify receipt fields. */
function claimEditFields(c) {
  return {
    claimId: T(c.claimId, 64) || `RRA-${Date.now()}`,
    claimPeriod: T(c.claimPeriod, 16) || core.currentPeriod(),
    invoiceDate: T(c.invoiceDate, 32), invoiceTime: T(c.invoiceTime, 32),
    supplierName: T(c.supplierName, 200), supplierTin: T(c.supplierTin, 32),
    customerName: T(c.customerName, 200), customerTin: T(c.customerTin, 32),
    invoiceNumber: T(c.invoiceNumber, 100), sdcId: T(c.sdcId, 64), mrcCode: T(c.mrcCode, 64),
    taxableAmountA: N(c.taxableAmountA), taxableAmountB: N(c.taxableAmountB), taxableAmountC: N(c.taxableAmountC), taxableAmountD: N(c.taxableAmountD),
    totalTaxableBase: N(c.totalTaxableBase),
    vatRate: c.vatRate == null || c.vatRate === '' ? 18 : Math.min(100, Math.max(0, Number(c.vatRate) || 0)),
    vatAmount: N(c.vatAmount), totalAmount: N(c.totalAmount),
    items: itemsForFirestore(c.items), category: T(c.category, 100), goodsDescription: T(c.goodsDescription, 200),
    rraVerificationCode: T(c.rraVerificationCode, 120),
    sourceType: SOURCE_TYPES.includes(c.sourceType) ? c.sourceType : 'PHOTO',
    verified: !!c.verified
  };
}

function normalizeClaim(x) {
  const n = (v) => (typeof v === 'number' && isFinite(v) ? v : Number(v) || 0);
  return {
    ...x,
    claimId: x.claimId || '', claimPeriod: x.claimPeriod || '', invoiceDate: x.invoiceDate || '', invoiceTime: x.invoiceTime || '',
    supplierName: x.supplierName || '', supplierTin: x.supplierTin || '', customerName: x.customerName || '', customerTin: x.customerTin || '',
    invoiceNumber: x.invoiceNumber || '', sdcId: x.sdcId || '', mrcCode: x.mrcCode || '',
    taxableAmountA: n(x.taxableAmountA), taxableAmountB: n(x.taxableAmountB), taxableAmountC: n(x.taxableAmountC), taxableAmountD: n(x.taxableAmountD),
    totalTaxableBase: n(x.totalTaxableBase), vatRate: x.vatRate == null ? 18 : n(x.vatRate), vatAmount: n(x.vatAmount), totalAmount: n(x.totalAmount),
    items: Array.isArray(x.items) ? x.items : [], category: x.category || '', goodsDescription: x.goodsDescription || '',
    rraVerificationCode: x.rraVerificationCode || '', sourceType: x.sourceType || 'PHOTO',
    verified: !!x.verified, reportedToRra: !!x.reportedToRra, syncStatus: x.syncStatus || 'PENDING',
    localCreatedAtMs: n(x.localCreatedAtMs) || n(x.createdAtMs)
  };
}

// ---------------------------------------------------------------- Firebase store

async function createFirebaseStore() {
  const V = FIREBASE_SDK_VERSION;
  const [appMod, authMod, fs] = await Promise.all([
    import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`),
    import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`),
    import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`)
  ]);
  const app = appMod.initializeApp(FIREBASE_CONFIG);
  const auth = authMod.getAuth(app);
  let db;
  try {
    db = fs.initializeFirestore(app, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) }, FIRESTORE_DATABASE_ID);
  } catch {
    db = fs.getFirestore(app, FIRESTORE_DATABASE_ID);
  }
  const ts = () => fs.serverTimestamp();
  let uid = null;
  const unsubs = [];
  const userDoc = () => fs.doc(db, 'users', uid);
  const col = (name) => fs.collection(db, 'users', uid, name);
  const toMs = (t) => (t && typeof t.toMillis === 'function' ? t.toMillis() : 0);
  const fromDoc = (d) => {
    const x = d.data({ serverTimestamps: 'estimate' });
    const out = { ...x, id: d.id, createdAtMs: toMs(x.createdAt), updatedAtMs: toMs(x.updatedAt) };
    delete out.createdAt; delete out.updatedAt;
    return out;
  };
  async function commitBatches(ids, apply) {
    for (let i = 0; i < ids.length; i += 450) {
      const batch = fs.writeBatch(db);
      ids.slice(i, i + 450).forEach((id) => apply(batch, id));
      await batch.commit();
    }
  }

  return {
    kind: 'firebase',
    onAuth(cb) { return authMod.onAuthStateChanged(auth, cb); },
    async signIn() {
      const provider = new authMod.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      return authMod.signInWithPopup(auth, provider);
    },
    async signOut(clearCache) {
      unsubs.splice(0).forEach((u) => u());
      await authMod.signOut(auth);
      if (clearCache) {
        try { await fs.terminate(db); await fs.clearIndexedDbPersistence(db); } catch { /* best effort */ }
      }
    },
    subscribe(user, onData, onError) {
      uid = user.uid;
      unsubs.splice(0).forEach((u) => u());
      unsubs.push(fs.onSnapshot(fs.query(col('vat_claims'), fs.orderBy('localCreatedAtMs', 'desc')), { includeMetadataChanges: true },
        (s) => onData('claims', s.docs.map((d) => normalizeClaim(fromDoc(d))), s.metadata.fromCache), (e) => onError(e, 'claims')));
      unsubs.push(fs.onSnapshot(fs.query(col('purchase_codes'), fs.orderBy('generatedAtMs', 'desc')),
        (s) => onData('codes', s.docs.map(fromDoc)), (e) => onError(e, 'codes')));
      unsubs.push(fs.onSnapshot(fs.query(col('suppliers'), fs.orderBy('usageCount', 'desc')),
        (s) => onData('suppliers', s.docs.map(fromDoc)), (e) => onError(e, 'suppliers')));
      unsubs.push(fs.onSnapshot(userDoc(),
        (d) => onData('profile', d.exists() ? fromDoc(d) : null), (e) => onError(e, 'profile')));
    },
    async fetchClaimsOnce() {
      const q = fs.query(col('vat_claims'), fs.orderBy('localCreatedAtMs', 'desc'));
      let snap;
      try { snap = await fs.getDocsFromServer(q); } catch { snap = await fs.getDocs(q); }
      return snap.docs.map((d) => normalizeClaim(fromDoc(d)));
    },
    async createClaim(c) {
      const ref = fs.doc(col('vat_claims'));
      const payload = {
        userId: uid, ...claimEditFields(c), syncStatus: 'PENDING', reportedToRra: false,
        localCreatedAtMs: Math.round(c.localCreatedAtMs || Date.now()), createdAt: ts(), updatedAt: ts()
      };
      const p = fs.setDoc(ref, payload);
      return { id: ref.id, done: p };
    },
    updateClaim(id, c) { return fs.updateDoc(fs.doc(col('vat_claims'), id), { ...claimEditFields(c), updatedAt: ts() }); },
    setVerified(ids, verified = true) {
      return commitBatches(ids, (b, id) => b.update(fs.doc(col('vat_claims'), id), { verified, updatedAt: ts() }));
    },
    setReported(ids, reported, atMs) {
      return commitBatches(ids, (b, id) => b.update(fs.doc(col('vat_claims'), id), {
        reportedToRra: reported, reportedToRraDateMs: reported ? Math.round(atMs) : fs.deleteField(), updatedAt: ts()
      }));
    },
    setSync(ids, status, syncedAtMs, error) {
      return commitBatches(ids, (b, id) => b.update(fs.doc(col('vat_claims'), id), {
        syncStatus: status, syncedAtMs: syncedAtMs ? Math.round(syncedAtMs) : fs.deleteField(),
        syncError: error ? T(error, 500) : fs.deleteField(), updatedAt: ts()
      }));
    },
    deleteClaims(ids) { return commitBatches(ids, (b, id) => b.delete(fs.doc(col('vat_claims'), id))); },
    createCode(c) {
      const ref = fs.doc(col('purchase_codes'));
      return fs.setDoc(ref, {
        userId: uid, code: T(c.code, 32) || '000000', buyerName: T(c.buyerName, 200), buyerTin: T(c.buyerTin, 32), buyerPhone: T(c.buyerPhone, 40),
        supplierName: T(c.supplierName, 200), supplierTin: T(c.supplierTin, 32),
        generatedAtMs: Math.round(c.generatedAtMs), expiresAtMs: Math.round(c.expiresAtMs), status: c.status || 'ACTIVE',
        smsSender: T(c.smsSender, 64), smsRawBody: T(c.smsRawBody, 1000), notes: T(c.notes, 300), createdAt: ts(), updatedAt: ts()
      });
    },
    updateCodeStatus(id, status) { return fs.updateDoc(fs.doc(col('purchase_codes'), id), { status, updatedAt: ts() }); },
    deleteCodes(ids) { return commitBatches(ids, (b, id) => b.delete(fs.doc(col('purchase_codes'), id))); },
    async touchSupplier(tin, name) {
      const clean = core.digits(tin);
      if (clean.length !== 9) return;
      const ref = fs.doc(col('suppliers'), clean);
      const now = Date.now();
      await fs.runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (snap.exists()) {
          const count = Math.trunc(Number(snap.get('usageCount')) || 0) + 1;
          tx.update(ref, {
            name: T(String(name || '').trim() || snap.get('name') || 'Registered Supplier', 200),
            lastUsedAtMs: now, usageCount: count, frequent: count >= 2, updatedAt: ts()
          });
        } else {
          tx.set(ref, {
            userId: uid, tin: clean, name: T(name, 200) || 'Registered Supplier', category: core.DEFAULT_CATEGORY, location: 'Kigali, Rwanda',
            lastUsedAtMs: now, usageCount: 1, frequent: false, createdAt: ts(), updatedAt: ts()
          });
        }
      });
    },
    deleteSupplier(tin) { return fs.deleteDoc(fs.doc(col('suppliers'), core.digits(tin))); },
    async saveProfile(p) {
      const ref = userDoc();
      const fields = {
        buyerName: T(p.buyerName, 120), buyerTin: core.digits(p.buyerTin).slice(0, 20), buyerPhone: T(p.buyerPhone, 40),
        sheetsUrl: T(p.sheetsUrl, 500), rraPortalUrl: T(p.rraPortalUrl, 500), autoSync: !!p.autoSync
      };
      await fs.runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (snap.exists()) tx.update(ref, { ...fields, updatedAt: ts() });
        else tx.set(ref, { userId: uid, ...fields, selectedPeriod: T(p.selectedPeriod, 16), createdAt: ts(), updatedAt: ts() });
      });
    }
  };
}

// ---------------------------------------------------------------- demo store (preview without an account)

function createDemoStore() {
  const now = Date.now();
  const day = 86400000;
  const d = (offset) => core.todayIso(new Date(now - offset * day));
  const buyer = { buyerName: 'Demo Buyer Ltd', buyerTin: '109876543' };
  const mk = (o) => normalizeClaim({ ...core.blankClaim(buyer), sourceType: 'PHOTO', photoProvider: 'demo', photoFileId: 'demo', ...o });
  // RRA receipt QR payload (ddmmyyyy#hhmmss#sdc_id#receipt#internal_data#signature) for the first sample, so the QR control shows.
  const qr = (iso, time, sdc, receipt) => `${iso.slice(8, 10)}${iso.slice(5, 7)}${iso.slice(0, 4)}#${time.replace(/:/g, '')}#${sdc}#${receipt}#TE68SLA234J5EAV3#V249J39CFJ48HE2W`;
  const DEMO_CATEGORIES = { demo1: 'Groceries', demo2: 'Restaurant & Café', demo3: 'Local Goods / Services', demo4: 'Office Supplies', demo5: 'Fuel & Transport', demo6: 'Groceries', demo7: 'Utilities & Telecom' };
  const db = {
    profile: { ...DEFAULT_PROFILE, ...buyer, buyerPhone: '+250788000000' },
    claims: [
      mk({ id: 'demo1', claimId: 'RRA-DEMO-0001', invoiceDate: d(2), invoiceTime: '18:42:10', rraVerificationCode: qr(d(2), '18:42:10', 'SDC014000322', '289436'), supplierName: 'SAWA CITI LTD', supplierTin: '103075404', invoiceNumber: '289436', sdcId: 'SDC014000322', goodsDescription: 'Food', taxableAmountB: 99078, totalTaxableBase: 99078, vatAmount: 17834.04, totalAmount: 116912.04, localCreatedAtMs: now - 2 * day,
        items: [{ name: 'INYANGE MILK 1L', quantity: 12, unitPrice: 1200, totalPrice: 14400, taxCode: 'B' }, { name: 'OMO DETERGENT 500G', quantity: 6, unitPrice: 4500, totalPrice: 27000, taxCode: 'B' }, { name: 'BREAD 600G', quantity: 10, unitPrice: 1500, totalPrice: 15000, taxCode: 'B' }, { name: 'BIC PEN BLUE', quantity: 20, unitPrice: 300, totalPrice: 6000, taxCode: 'B' }] }),
      mk({ id: 'demo2', claimId: 'RRA-DEMO-0002', invoiceDate: d(4), supplierName: 'MEZE FRESH LTD', supplierTin: '102599676', invoiceNumber: 'SDC007012143/44299/44299', sdcId: 'SDC007012143', goodsDescription: 'Food', taxableAmountB: 10847.46, totalTaxableBase: 10847.46, vatAmount: 1952.54, totalAmount: 12800, localCreatedAtMs: now - 4 * day }),
      mk({ id: 'demo3', claimId: 'RRA-DEMO-0003', invoiceDate: d(5), supplierName: 'Unknown Supplier', supplierTin: '10307', invoiceNumber: '', goodsDescription: '', taxableAmountB: 50000, totalTaxableBase: 50000, vatAmount: 7000, totalAmount: 59000, localCreatedAtMs: now - 5 * day }),
      mk({ id: 'demo4', claimId: 'RRA-DEMO-0004', invoiceDate: d(9), supplierName: 'SIMBA SUPERMARKET', supplierTin: '100154892', invoiceNumber: '0045', sdcId: 'SDC00084512', goodsDescription: 'Office supplies', taxableAmountB: 50000, totalTaxableBase: 50000, vatAmount: 9000, totalAmount: 59000, verified: true, localCreatedAtMs: now - 9 * day }),
      mk({ id: 'demo5', claimId: 'RRA-DEMO-0005', invoiceDate: d(11), supplierName: 'TOTALENERGIES RWANDA', supplierTin: '100789012', invoiceNumber: '771204', sdcId: 'SDC00220011', goodsDescription: 'Fuel', taxableAmountB: 42372.88, totalTaxableBase: 42372.88, vatAmount: 7627.12, totalAmount: 50000, verified: true, localCreatedAtMs: now - 11 * day }),
      mk({ id: 'demo6', claimId: 'RRA-DEMO-0006', invoiceDate: d(40), supplierName: 'SAWA CITI LTD', supplierTin: '103075404', invoiceNumber: '148124', sdcId: 'SDC014000125', goodsDescription: 'Food', taxableAmountB: 105594, totalTaxableBase: 105594, vatAmount: 19006.92, totalAmount: 124600.92, verified: true, reportedToRra: true, reportedToRraDateMs: now - 20 * day, syncStatus: 'SYNCED', localCreatedAtMs: now - 40 * day }),
      mk({ id: 'demo7', claimId: 'RRA-DEMO-0007', invoiceDate: d(1), supplierName: 'MTN RWANDACELL PLC', supplierTin: '100456789', invoiceNumber: '55021', sdcId: 'SDC00990011', goodsDescription: 'Airtime', taxableAmountB: 8474.58, totalTaxableBase: 8474.58, vatAmount: 1525.42, totalAmount: 10000, sourceType: 'PDF', photoProvider: undefined, photoFileId: undefined, localCreatedAtMs: now - 1 * day })
    ].map((c) => ({ ...c, category: DEMO_CATEGORIES[c.id] || c.category, updatedAtMs: now })),
    codes: [
      { id: 'code1', code: '849201', supplierName: 'SIMBA SUPERMARKET', supplierTin: '100154892', ...buyer, buyerPhone: '+250788000000', generatedAtMs: now - 3600000, expiresAtMs: now - 3600000 + CODE_TTL_MS, status: 'ACTIVE', smsSender: 'RRA-SMS', notes: 'Imported from official RRA SMS' },
      { id: 'code2', code: '519302', supplierName: 'SAWA CITI LTD', supplierTin: '103075404', ...buyer, buyerPhone: '+250788000000', generatedAtMs: now - 3 * day, expiresAtMs: now - 2 * day, status: 'USED', smsSender: 'RRA-SMS', notes: 'Entered manually' }
    ],
    suppliers: [
      { id: '103075404', tin: '103075404', name: 'SAWA CITI LTD', usageCount: 6, lastUsedAtMs: now - day, frequent: true },
      { id: '100154892', tin: '100154892', name: 'SIMBA SUPERMARKET', usageCount: 4, lastUsedAtMs: now - 2 * day, frequent: true },
      { id: '100789012', tin: '100789012', name: 'TOTALENERGIES RWANDA', usageCount: 1, lastUsedAtMs: now - 11 * day, frequent: false }
    ]
  };
  let cb = null;
  const emit = () => setTimeout(() => {
    if (!cb) return;
    cb('claims', [...db.claims].sort((a, b) => b.localCreatedAtMs - a.localCreatedAtMs).map((c) => ({ ...c })));
    cb('codes', [...db.codes].sort((a, b) => b.generatedAtMs - a.generatedAtMs).map((c) => ({ ...c })));
    cb('suppliers', [...db.suppliers].sort((a, b) => b.usageCount - a.usageCount).map((c) => ({ ...c })));
    cb('profile', { ...db.profile });
  }, 0);
  const patch = (ids, fn) => { db.claims.forEach((c) => { if (ids.includes(c.id)) { fn(c); c.updatedAtMs = Date.now(); } }); emit(); return Promise.resolve(); };
  let seq = 100;
  return {
    kind: 'demo',
    onAuth(fn) { fn({ uid: 'demo', email: 'demo@example.com', displayName: 'Demo' }); return () => {}; },
    async signIn() {},
    async signOut() {},
    subscribe(user, onData) { cb = onData; emit(); },
    async fetchClaimsOnce() { return db.claims.map((c) => ({ ...c })); },
    async createClaim(c) {
      const id = `demo${seq++}`;
      db.claims.push(normalizeClaim({ ...claimEditFields(c), id, syncStatus: 'PENDING', reportedToRra: false, localCreatedAtMs: Date.now(), updatedAtMs: Date.now() }));
      emit();
      return { id, done: Promise.resolve() };
    },
    updateClaim(id, c) { return patch([id], (x) => Object.assign(x, claimEditFields(c))); },
    setVerified(ids, v = true) { return patch(ids, (x) => { x.verified = v; }); },
    setReported(ids, r, at) { return patch(ids, (x) => { x.reportedToRra = r; x.reportedToRraDateMs = r ? at : undefined; }); },
    setSync(ids, s, at, err) { return patch(ids, (x) => { x.syncStatus = s; x.syncedAtMs = at || undefined; x.syncError = err || undefined; }); },
    deleteClaims(ids) { db.claims = db.claims.filter((c) => !ids.includes(c.id)); emit(); return Promise.resolve(); },
    createCode(c) { db.codes.push({ ...c, id: `code${seq++}` }); emit(); return Promise.resolve(); },
    updateCodeStatus(id, status) { const c = db.codes.find((x) => x.id === id); if (c) c.status = status; emit(); return Promise.resolve(); },
    deleteCodes(ids) { db.codes = db.codes.filter((c) => !ids.includes(c.id)); emit(); return Promise.resolve(); },
    touchSupplier(tin, name) {
      const clean = core.digits(tin);
      if (clean.length !== 9) return Promise.resolve();
      const s = db.suppliers.find((x) => x.tin === clean);
      if (s) { s.usageCount++; s.lastUsedAtMs = Date.now(); s.frequent = s.usageCount >= 2; if (name) s.name = name; }
      else db.suppliers.push({ id: clean, tin: clean, name: name || 'Registered Supplier', usageCount: 1, lastUsedAtMs: Date.now(), frequent: false });
      emit(); return Promise.resolve();
    },
    deleteSupplier(tin) { db.suppliers = db.suppliers.filter((s) => s.tin !== core.digits(tin)); emit(); return Promise.resolve(); },
    saveProfile(p) { Object.assign(db.profile, p); emit(); return Promise.resolve(); }
  };
}

// ---------------------------------------------------------------- photos: Google Drive and Dropbox

const photoCache = new Map();
const drive = { token: null, exp: 0 };
const dbx = { access: null, exp: 0 };

function googleClientId() { return LS.get('googleClientId', '') || GOOGLE_OAUTH_CLIENT_ID; }
function needs(provider) { const e = new Error(`${provider} not connected`); e.needs = provider; return e; }

function preloadGis() { loadScript('https://accounts.google.com/gsi/client').catch(() => {}); }

function connectDrive() {
  return new Promise((resolve, reject) => {
    const start = () => {
      try {
        const client = window.google.accounts.oauth2.initTokenClient({
          client_id: googleClientId(),
          scope: DRIVE_SCOPE,
          hint: state.user?.email || undefined,
          callback: (resp) => {
            if (resp.error) return reject(new Error(resp.error_description || resp.error));
            drive.token = resp.access_token;
            drive.exp = Date.now() + (Number(resp.expires_in) || 3600) * 1000;
            LS.set('driveGranted', true);
            resolve(drive.token);
          },
          error_callback: (e) => reject(new Error(e?.message || 'The Google window was closed'))
        });
        client.requestAccessToken({ prompt: LS.get('driveGranted', false) ? '' : 'consent' });
      } catch (e) { reject(e); }
    };
    if (window.google?.accounts?.oauth2) start();
    else loadScript('https://accounts.google.com/gsi/client').then(start, reject);
  });
}

async function driveToken() {
  if (drive.token && Date.now() < drive.exp - 60000) return drive.token;
  throw needs('gdrive');
}

// Dropbox: PKCE in the browser, refresh token kept in this browser only.
const dropboxKey = () => LS.get('dropboxAppKey', '');
const dropboxRedirect = () => location.origin + location.pathname;
function b64url(bytes) { return btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }

async function connectDropbox() {
  const key = dropboxKey();
  if (!key) { toast('Add your Dropbox app key first.', 'warn'); return; }
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const st = b64url(crypto.getRandomValues(new Uint8Array(12)));
  sessionStorage.setItem('vatscan.dbxVerifier', verifier);
  sessionStorage.setItem('vatscan.dbxState', st);
  const u = new URL('https://www.dropbox.com/oauth2/authorize');
  Object.entries({ client_id: key, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', token_access_type: 'offline', redirect_uri: dropboxRedirect(), state: st })
    .forEach(([k, v]) => u.searchParams.set(k, v));
  location.href = u.toString();
}

async function handleDropboxRedirect() {
  const p = new URLSearchParams(location.search);
  const code = p.get('code');
  if (!code || p.get('state') !== sessionStorage.getItem('vatscan.dbxState')) return;
  history.replaceState(null, '', dropboxRedirect());
  try {
    const body = new URLSearchParams({ code, grant_type: 'authorization_code', client_id: dropboxKey(), code_verifier: sessionStorage.getItem('vatscan.dbxVerifier') || '', redirect_uri: dropboxRedirect() });
    const res = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body });
    const j = await res.json();
    if (!res.ok) throw new Error(j.error_description || j.error || `HTTP ${res.status}`);
    if (j.refresh_token) LS.set('dropboxRefresh', j.refresh_token);
    dbx.access = j.access_token; dbx.exp = Date.now() + (j.expires_in || 14400) * 1000;
    setTimeout(() => toast('Dropbox connected.'), 500);
  } catch (e) {
    setTimeout(() => toast(`Dropbox sign-in failed: ${e.message}`, 'error'), 500);
  } finally {
    sessionStorage.removeItem('vatscan.dbxVerifier'); sessionStorage.removeItem('vatscan.dbxState');
  }
}

async function dropboxAccess() {
  if (dbx.access && Date.now() < dbx.exp - 60000) return dbx.access;
  const rt = LS.get('dropboxRefresh', '');
  if (!rt || !dropboxKey()) throw needs('dropbox');
  const res = await fetch('https://api.dropboxapi.com/oauth2/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: rt, client_id: dropboxKey() }) });
  const j = await res.json();
  if (!res.ok) { LS.del('dropboxRefresh'); throw needs('dropbox'); }
  dbx.access = j.access_token; dbx.exp = Date.now() + (j.expires_in || 14400) * 1000;
  return dbx.access;
}

function demoReceiptSvg(c) {
  const lines = [
    c.supplierName || 'SUPPLIER', `TIN: ${c.supplierTin || '—'}`, `Date: ${core.formatRraDate(c.invoiceDate)} ${c.invoiceTime || ''}`, '--------------------------------',
    `${c.goodsDescription || 'Item'}`, `TOTAL B-18%   ${rwf(c.taxableAmountB + c.vatAmount)}`, `TOTAL TAX B   ${rwf(c.vatAmount)}`, '--------------------------------',
    `TOTAL         ${rwf(c.totalAmount)}`, '', `SDC ID: ${c.sdcId || '—'}`, `RECEIPT: ${c.invoiceNumber || '—'}`, `CLIENT TIN: ${c.customerTin || '—'}`, '', 'Demo receipt image'
  ];
  const text = lines.map((l, i) => `<text x="24" y="${48 + i * 26}">${esc(l)}</text>`).join('');
  return new Blob([`<svg xmlns="http://www.w3.org/2000/svg" width="360" height="${80 + lines.length * 26}"><rect width="100%" height="100%" fill="#FFFEF6"/><g font-family="monospace" font-size="15" fill="#1B1B16">${text}</g></svg>`], { type: 'image/svg+xml' });
}

async function loadPhoto(c) {
  const key = `${c.photoProvider}:${c.photoFileId}:${c.id}`;
  if (photoCache.has(key)) return photoCache.get(key);
  let out;
  if (c.photoProvider === 'demo') {
    out = { url: URL.createObjectURL(demoReceiptSvg(c)), mime: 'image/svg+xml' };
  } else if (c.photoProvider === 'gdrive') {
    const token = await driveToken();
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(c.photoFileId)}?alt=media`, { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 401) { drive.token = null; throw needs('gdrive'); }
    if (res.status === 404 || res.status === 403) throw new Error('Google Drive did not return this file. The web app can only open photos the phone app uploaded with the same Google project.');
    if (!res.ok) throw new Error(`Google Drive returned HTTP ${res.status}`);
    const blob = await res.blob();
    out = { url: URL.createObjectURL(blob), mime: blob.type || c.photoMime || 'image/jpeg' };
  } else if (c.photoProvider === 'dropbox') {
    const token = await dropboxAccess();
    const res = await fetch('https://api.dropboxapi.com/2/files/get_temporary_link', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ path: c.photoFileId }) });
    if (res.status === 401) { dbx.access = null; throw needs('dropbox'); }
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.link) throw new Error('Dropbox did not return this file.');
    out = { url: j.link, mime: c.photoMime || (String(c.photoName || '').toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg') };
  } else {
    throw new Error('Unknown photo service');
  }
  photoCache.set(key, out);
  return out;
}

async function trashPhoto(c) {
  if (!c.photoFileId || !c.photoProvider) return false;
  try {
    if (c.photoProvider === 'gdrive' && drive.token) {
      const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(c.photoFileId)}`, { method: 'PATCH', headers: { Authorization: `Bearer ${drive.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) });
      return res.ok;
    }
    if (c.photoProvider === 'dropbox' && LS.get('dropboxRefresh', '')) {
      const token = await dropboxAccess();
      const res = await fetch('https://api.dropboxapi.com/2/files/delete_v2', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ path: c.photoFileId }) });
      return res.ok;
    }
  } catch { /* leave the file in place */ }
  return false;
}

// ---------------------------------------------------------------- validation file import (Purchase_Ver_1.1.txt)

const GAPI_URL = 'https://apis.google.com/js/api.js';
const MAX_TXT_BYTES = 5 * 1024 * 1024;
let pickerReady = null;

async function loadValidationBuffer(buffer, name, source) {
  if (buffer.byteLength > MAX_TXT_BYTES) return toast('That file is over 5 MB. A validation file is plain text and much smaller.', 'warn');
  const d = core.decodeTextFile(buffer);
  if (/\u0000/.test(d.text.slice(0, 4000))) return toast(`${name} is not a text file. Choose the .txt validation file.`, 'warn');
  const parsed = core.parsePurchaseVer11(d.text, { ...d, fileName: name });
  state.imp = { name, source, parsed, filter: 'ALL' };
  if (state.tab !== 'file') { state.tab = 'file'; LS.set('tab', 'file'); }
  render();
  $('#import-card')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  const s = parsed.stats;
  if (!s.lines) toast(`${name} has no invoice lines.`, 'warn');
  else toast(`Checked ${s.lines} line(s) from ${name}${s.withErrors ? `: ${s.withErrors} need fixing` : ': no errors'}.`, s.withErrors ? 'warn' : 'ok');
}

async function readLocalTxt(file) {
  if (!file) return;
  if (!/\.txt$/i.test(file.name) && file.type && file.type !== 'text/plain') toast(`${file.name} is not a .txt file. Checking it anyway.`, 'warn');
  try { await loadValidationBuffer(await file.arrayBuffer(), file.name, 'this computer'); }
  catch (e) { toast(`Could not read ${file.name}: ${e.message}`, 'error'); }
}

function loadPicker() {
  if (!pickerReady) {
    pickerReady = loadScript(GAPI_URL).then(() => new Promise((resolve, reject) => {
      window.gapi.load('picker', { callback: resolve, onerror: () => reject(new Error('Google Picker did not load')), timeout: 15000, ontimeout: () => reject(new Error('Google Picker timed out')) });
    }));
    pickerReady.catch(() => { pickerReady = null; });
  }
  return pickerReady;
}

/** Google Drive: the Picker grants drive.file access to the one file the user chooses; nothing else in Drive is readable. */
async function pickDriveTxt() {
  if (state.mode === 'demo') return toast('Google Drive needs sign-in. In the demo, use "Try a sample file".', 'warn');
  let token;
  try { token = await driveToken(); }
  catch {
    try { token = await connectDrive(); } catch (e) { return toast(`Google Drive: ${e.message}`, 'error'); }
  }
  try { await loadPicker(); } catch { return toast('Could not load the Google Drive file picker. Check your connection and try again.', 'error'); }
  const G = window.google.picker;
  const view = new G.DocsView(G.ViewId.DOCS).setMimeTypes('text/plain').setIncludeFolders(true).setMode(G.DocsViewMode.LIST);
  const picker = new G.PickerBuilder()
    .addView(view)
    .setOAuthToken(token)
    .setDeveloperKey(FIREBASE_CONFIG.apiKey)
    .setAppId(FIREBASE_CONFIG.messagingSenderId)
    .setTitle('Choose a validation file (.txt)')
    .setCallback(async (data) => {
      if (data[G.Response.ACTION] !== G.Action.PICKED) return;
      const doc = data[G.Response.DOCUMENTS]?.[0];
      if (!doc) return;
      const id = doc[G.Document.ID], name = doc[G.Document.NAME] || 'Drive file.txt';
      try {
        const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`, { headers: { Authorization: `Bearer ${token}` } });
        if (res.status === 401) { drive.token = null; throw new Error('the sign-in expired. Choose the file again.'); }
        if (res.status === 403) throw new Error('access to this file was refused. The Google Drive API may be turned off for the project.');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        await loadValidationBuffer(await res.arrayBuffer(), name, 'Google Drive');
      } catch (e) { toast(`Google Drive: ${e.message}`, 'error'); }
    })
    .build();
  picker.setVisible(true);
}

/** Demo only: a file built from the demo receipts plus one new, one broken and one odd-VAT line. */
function sampleValidationText() {
  const pick = ['demo4', 'demo6', 'demo1'].map(claimById).filter(Boolean);
  let txt = core.formatPurchaseVer11Content(pick);
  let n = pick.length;
  const today = core.formatRraDate(core.todayIso());
  txt += `${++n}|100456789|MTN RWANDACELL PLC|Airtime|SDC00990011/55099|${today}|8474,58|1525,42\r\n`;
  txt += `${++n}|10045678|KIGALI HARDWARE|Tools|SDC00123456/9001|${today}|25000.50|4500\r\n`;
  txt += `${++n}|100154892|SIMBA SUPERMARKET|Office supplies|SDC00084512/0099|${today}|20000|3000\r\n`;
  return txt;
}

function importReconcile() {
  return state.imp ? core.reconcileAnnex(state.imp.parsed, state.claims) : null;
}

async function importMarkReported() {
  const rec = importReconcile();
  if (!rec) return;
  const rows = rec.rows.filter((r) => r.status === 'RECORDED');
  const diff = rows.filter((r) => r.amountDiff).length;
  const label = `${state.imp.name}${diff ? `; ${diff} with different amounts in the register` : ''}`;
  await guardedTag([...new Map(rows.map((r) => [r.match.id, r.match])).values()], true, label);
}

function askAddOptions(n) {
  return new Promise((resolve) => {
    const dlg = openModal(`<h2>Add ${n} receipt(s) to the register?</h2>
      <p class="muted">They are added as approved manual receipts, without photos, with the supplier, invoice, date and amounts from the file. They show on the phone too.</p>
      <label class="inline"><input type="checkbox" id="imp-add-reported"> These are already filed with RRA: mark them as reported</label>
      <div class="row end"><button class="btn ghost" data-x="no">Cancel</button><button class="btn primary" data-x="yes">Add ${n}</button></div>`);
    let answered = false;
    dlg.addEventListener('click', (e) => {
      const x = e.target.closest('[data-x]')?.dataset.x;
      if (!x) return;
      answered = true;
      resolve(x === 'yes' ? { reported: $('#imp-add-reported', dlg).checked } : null);
      dlg.close();
    });
    dlg.addEventListener('close', () => { if (!answered) resolve(null); });
  });
}

async function importAddMissing() {
  const rec = importReconcile();
  if (!rec) return;
  const rows = rec.rows.filter((r) => r.status === 'MISSING');
  if (!rows.length) return toast('Every valid line is already in the register.', 'warn');
  const opts = await askAddOptions(rows.length);
  if (!opts) return;
  const created = [];
  for (const r of rows) created.push(await store.createClaim(core.claimFromAnnexRow(r, state.profile)));
  const ok = await run(Promise.all(created.map((x) => x.done)), opts.reported ? '' : `Added ${rows.length} receipt(s) to the register.`);
  if (!ok) return;
  if (opts.reported) await run(store.setReported(created.map((x) => x.id), true, Date.now()), `Added ${rows.length} receipt(s) and marked them reported.`);
  const tins = new Map(rows.map((r) => [r.supplierTin, r.supplierName]));
  tins.forEach((name, tin) => store.touchSupplier(tin, name).catch(() => {}));
  render();
}

// ---------------------------------------------------------------- QA audit and optional AI (EBM-App 2.0)
//
// The offline RRA rules engine always works. AI is optional: Gemini by default, or Claude, OpenAI, Mistral, DeepSeek,
// Grok, Kimi, GLM, OpenRouter, Groq or any OpenAI-compatible endpoint, with Free-Rider mode cycling across the keys
// you saved. Keys stay in this browser, like the phone keeps its own on the device; they are never written to Firestore.

const GEMINI_KEY = 'vatscan.geminiKey';                       // kept from 1.x so a saved Gemini key still works
const keyStoreName = (id) => (id === 'gemini' ? GEMINI_KEY : `vatscan.aiKey.${id}`);
function providerKey(id) { try { const k = keyStoreName(id); return localStorage.getItem(k) || sessionStorage.getItem(k) || ''; } catch { return ''; } }
function providerKeyRemembered(id) { try { return !!localStorage.getItem(keyStoreName(id)); } catch { return false; } }
function setProviderKey(id, key, remember) {
  const k = keyStoreName(id);
  try {
    localStorage.removeItem(k); sessionStorage.removeItem(k);
    if (key) (remember ? localStorage : sessionStorage).setItem(k, key);
  } catch { /* storage unavailable */ }
}
const aiPrefs = {
  enabled: () => LS.get('geminiQa', false),                   // "Use AI" (AI is optional and off by default, as on the phone)
  history: () => LS.get('geminiHistory', true),
  provider: () => ai.providerById(LS.get('aiProvider', ai.DEFAULT_PROVIDER_ID)),
  model: (id) => (id === 'gemini' ? LS.get('geminiModel', core.DEFAULT_GEMINI_MODEL) : LS.get(`aiModel.${id}`, ai.providerById(id).defaultModelId)),
  setModel: (id, m) => (id === 'gemini' ? LS.set('geminiModel', m) : LS.set(`aiModel.${id}`, m)),
  customBaseUrl: () => LS.get('aiCustomBaseUrl', ''),
  freeRider: () => LS.get('freeRider', false),
  strategy: () => (ai.FREE_RIDER_STRATEGIES[LS.get('freeRiderStrategy', 'failover')] ? LS.get('freeRiderStrategy', 'failover') : 'failover'),
  altModels: () => LS.get('freeRiderAltModels', true)
};
const router = new ai.FreeRiderRouter();
const maskKey = (k) => (k.length > 12 ? `${k.slice(0, 6)}…${k.slice(-4)}` : '••••');
const allKeys = () => Object.fromEntries(ai.PROVIDERS.map((p) => [p.id, providerKey(p.id)]));
const allModels = () => Object.fromEntries(ai.PROVIDERS.map((p) => [p.id, aiPrefs.model(p.id)]));

function aiCandidates(requiresVision = false, advanceRoundRobin = true) {
  return router.buildCandidates({
    primaryId: aiPrefs.provider().id, keys: allKeys(), models: allModels(), customBaseUrl: aiPrefs.customBaseUrl(),
    requiresVision, freeRiderEnabled: aiPrefs.freeRider(), strategy: aiPrefs.strategy(), cycleAltModels: aiPrefs.altModels(), advanceRoundRobin
  });
}
/** isActiveAiReadyForCall on the phone: AI switched on and a usable provider. */
function aiReady() {
  if (!aiPrefs.enabled()) return false;
  if (aiPrefs.freeRider()) return router.configuredProviders({ primaryId: aiPrefs.provider().id, keys: allKeys(), customBaseUrl: aiPrefs.customBaseUrl() }).length > 0;
  const p = aiPrefs.provider();
  return p.id === 'custom' ? !!ai.normalizeBaseUrl(aiPrefs.customBaseUrl()) : !!providerKey(p.id);
}
function aiModeLabel() { return aiPrefs.freeRider() ? 'Free-Rider' : aiPrefs.provider().shortName; }

/** One AI task through the router; block(candidate) returns the value. Remembers the route for Settings. */
async function runAi(block, requiresVision = false) {
  const routed = await router.execute(aiCandidates(requiresVision), block);
  state.freeRiderRoute = ai.formatRouteSummary(routed);
  return routed;
}

async function loadProviderModels(id) {
  const p = ai.providerById(id);
  state.models = { provider: id, status: 'loading', message: 'Loading models…' };
  render();
  try {
    const list = await ai.fetchModels(p, providerKey(id), aiPrefs.customBaseUrl());
    state.models = list.length ? { provider: id, status: 'ok', list, message: `${list.length} models available on your key.` } : { provider: id, status: 'error', message: `Your key did not list any ${p.shortName} models that can generate text.` };
  } catch (e) { state.models = { provider: id, status: 'error', message: e.message || 'Could not load the model list.' }; }
  if (state.tab === 'settings') render();
}

async function testProvider(id, keyDraft) {
  const p = ai.providerById(id);
  const key = keyDraft || providerKey(id);
  if (!key && id !== 'custom') { state.geminiTest = { provider: id, status: 'error', message: `No ${p.shortName} API key yet. Paste one above to test it.` }; return render(); }
  const model = aiPrefs.model(id);
  state.geminiTest = { provider: id, status: 'testing', message: `Testing ${model}…` };
  render();
  try {
    const cand = { provider: p, modelId: model, apiKey: key, baseUrl: id === 'custom' ? aiPrefs.customBaseUrl() : p.defaultBaseUrl };
    await ai.completeWith(cand, { userPrompt: 'Reply with OK only.', maxTokens: p.protocol === 'GEMINI' ? 1024 : 64, timeoutMs: 30000 });
    state.geminiTest = { provider: id, status: 'ok', message: `Connected to ${p.shortName} (${model}) successfully.` };
  } catch (e) { state.geminiTest = { provider: id, status: 'error', message: e.message }; }
  if (state.tab === 'settings') render();
}

const QA_PLACES = {
  scan: { title: 'QA audit', button: 'Run QA audit', subtitle: () => 'Offline RRA rules and the receipt QR control, plus an optional AI review. Uses your earlier supplier history.' },
  scans: { title: 'Batch QA audit', button: 'Audit list', subtitle: (n) => `Checks the ${n} receipt(s) in this selection${n > core.QA_LIST_MAX ? ` (AI reviews the first ${core.QA_LIST_MAX})` : ''} for errors, duplicates and name drift across the list.` },
  file: { title: 'Pre-filing QA', button: 'Audit export batch', subtitle: (n) => `Checks the ${n} invoice(s) in your RRA export batch before you make the .txt.` }
};

function scansQaLabel(n) {
  const { stage, period, q } = state.scans;
  const name = { ALL: 'All scans', PENDING_REVIEW: 'Scanned', RECORDED: 'Recorded', REPORTED: 'Reported' }[stage] || 'Scans';
  return `${name}${period !== 'ALL' ? ` · ${periodLabel(period)}` : ''}${q.trim() ? ` · "${q.trim()}"` : ''} (${n})`;
}

function qaTargets(where) {
  if (where === 'scan') return state.editor ? [state.editor.draft] : [];
  return where === 'scans' ? filteredScans() : reportClaims();
}

/** runGeminiSingleScanQa / runGeminiListQa on the phone: AI when switched on and set up, otherwise the offline rules engine. */
async function runQa(where, { offline = false } = {}) {
  const targets = qaTargets(where);
  const claimId = where === 'scan' ? state.editor?.id : '';
  const label = where === 'scan' ? (targets[0]?.supplierName || targets[0]?.claimId || 'Current scan')
    : where === 'scans' ? scansQaLabel(targets.length) : `Pre-filing RRA batch (${targets.length})`;
  if (!targets.length) { state.qa[where] = { status: 'error', error: `No invoices in "${label}" to review.`, claimId }; return updateQaCard(where); }
  const useHistory = aiPrefs.history();
  const history = useHistory ? state.claims : [];
  const suppliers = useHistory ? state.suppliers : [];
  const ctx = { history, suppliers, purchaseCodes: state.codes, buyerTin: state.profile.buyerTin };
  if (offline || !aiReady()) {
    const assessment = where === 'scan' ? core.auditSingleClaimOffline(targets[0], ctx) : core.auditInvoiceListOffline(targets, label, ctx);
    state.qa[where] = { status: 'ok', label, claimId, filter: 'ALL', applied: [], assessment };
    return updateQaCard(where);
  }
  const token = {};
  state.qa[where] = { status: 'loading', label: `${label} • ${aiModeLabel()}`, claimId, token, filter: 'ALL', applied: [] };
  updateQaCard(where);
  const meta = where === 'scan'
    ? { scope: 'SINGLE_SCAN', scopeTitle: label, reviewedCount: 1, historicalCountUsed: history.length }
    : { scope: 'INVOICE_LIST', scopeTitle: label, reviewedCount: Math.min(targets.length, core.QA_LIST_MAX), historicalCountUsed: history.length };
  const profile = { buyerTin: state.profile.buyerTin, buyerName: state.profile.buyerName };
  const prompt = where === 'scan'
    ? core.buildSingleScanPrompt({ target: targets[0], localQa: qaFor(targets[0]), history, suppliers, ...profile })
    : core.buildInvoiceListPrompt({ targets, scopeLabel: label, history, suppliers, ...profile });
  try {
    const routed = await runAi(async (cand) => {
      const out = await ai.completeWith(cand, { systemPrompt: core.QA_SYSTEM_RUBRIC, userPrompt: prompt, expectJson: cand.provider.defaultSupportsJsonMode, maxTokens: cand.provider.protocol === 'GEMINI' ? 8192 : 6144 });
      if (!out.text.trim()) throw new Error(`${cand.provider.shortName} returned an empty QA assessment. Please retry.`);
      return core.parseQaAssessment(out.text, { ...meta, modelUsed: `${cand.provider.shortName}: ${out.model}` });
    });
    if (state.qa[where]?.token !== token) return;
    state.qa[where] = { ...state.qa[where], status: 'ok', assessment: routed.value };
  } catch (e) {
    if (state.qa[where]?.token !== token) return;
    state.qa[where] = { ...state.qa[where], status: 'error', error: e.message || `${aiModeLabel()} QA assessment failed.`, missingKey: !!e.missingKey || /api key/i.test(e.message || '') };
  }
  updateQaCard(where);
}

async function applyQa(where, fid) {
  const st = state.qa[where];
  const f = st?.assessment?.findings.find((x) => x.id === fid);
  if (!f) return;
  const what = f.field.replace(/_/g, ' ');
  if (where === 'scan') {
    if (!state.editor || state.editor.id !== st.claimId) return toast('Open that receipt again to apply this suggestion.', 'warn');
    const patched = core.applyQaSuggestion(state.editor.draft, f.field, f.suggestedValue);
    if (!patched) return toast('Check this suggestion by hand in the form.', 'warn');
    state.editor.draft = patched;
    state.editor.dirty = true;
    st.applied.push(fid);
    rerenderEditorInPlace();
    return toast(`Applied the suggestion to ${what}. Save or approve to keep it.`);
  }
  const c = state.claims.find((x) => x.claimId === f.claimId);
  if (!c) return toast(`Could not find invoice ${f.claimId || ''} to apply this suggestion.`, 'warn');
  const patched = core.applyQaSuggestion(c, f.field, f.suggestedValue);
  if (!patched) return toast(`Could not apply the suggested value for ${what}.`, 'warn');
  if (await run(store.updateClaim(c.id, patched), `Applied the suggestion to ${c.supplierName || f.claimId}.`)) {
    st.applied.push(fid);
    updateQaCard(where);
  }
}

/** A suggested fix from the offline checks in the Verify panel (alert.suggestedValue). */
function applyAlertFix(field) {
  const ed = state.editor;
  if (!ed) return;
  const a = qaFor(ed.draft).alerts.find((x) => x.field === field && x.suggestedValue && x.suggestedFieldKey);
  if (!a) return;
  const patched = core.applyQaSuggestion(ed.draft, a.suggestedFieldKey, a.suggestedValue);
  if (!patched) return toast('Check this one by hand in the form.', 'warn');
  ed.draft = patched;
  ed.dirty = true;
  rerenderEditorInPlace();
  toast(`Set ${a.suggestedFieldKey.replace(/_/g, ' ')} to ${a.suggestedValue}. Save or approve to keep it.`);
}

function updateQaCard(where) {
  const root = where === 'scan' ? editorRoot() : document;
  const el = $(`[data-qa-card="${where}"]`, root);
  if (el) el.outerHTML = qaCardHtml(where);
}

// ---------------------------------------------------------------- goods summary: AI when set up, otherwise the offline categorizer

const AI_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf'];
/** The receipt photo from Drive or Dropbox as base64, for invoices without line items. Never fails the summary. */
async function photoForAi(c) {
  if (!c.photoFileId || !c.photoProvider || c.photoProvider === 'demo') return null;
  try {
    const ph = await loadPhoto(c);
    const blob = await (await fetch(ph.url)).blob();
    const mimeType = blob.type || ph.mime || 'image/jpeg';
    if (!AI_IMAGE_TYPES.includes(mimeType) || blob.size > 15 * 1024 * 1024) return null;
    const data = await new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1] || ''); r.onerror = reject; r.readAsDataURL(blob); });
    return data ? { data, mimeType } : null;
  } catch { return null; }
}

function offlineGoods(d, names) {
  return core.inferGoodsSummaryAndCategory({ supplierName: d.supplierName, supplierTin: d.supplierTin, itemNames: names, rawOcrText: d.goodsDescription, historicalClaims: state.claims, suppliers: state.suppliers })[0];
}

async function summarizeGoods() {
  const ed = state.editor;
  if (!ed || state.goodsBusy) return;
  const d = ed.draft;
  const names = (d.items || []).map((i) => String(i?.name || '').trim()).filter(Boolean);
  const done = (summary, how) => {
    if (state.editor?.id !== ed.id) return;
    state.editor.draft = { ...state.editor.draft, goodsDescription: summary };
    state.editor.dirty = true;
    toast(`${how} goods as "${summary}". Save or approve to keep it.`);
  };
  if (!aiReady()) { done(offlineGoods(d, names), 'Categorized offline'); return rerenderEditorInPlace(); }
  state.goodsBusy = true;
  rerenderEditorInPlace();
  try {
    const image = names.length ? null : await photoForAi(d);
    const prompt = core.buildGoodsSummaryPrompt({ supplierName: d.supplierName, itemNames: names, currentDescription: d.goodsDescription });
    const routed = await runAi(async (cand) => {
      const out = await ai.completeWith(cand, { userPrompt: prompt, image: cand.supportsVision ? image : null, maxTokens: cand.provider.protocol === 'GEMINI' ? 1024 : 256, timeoutMs: 45000 });
      const clean = core.sanitizeGoodsSummary(out.text);
      if (!clean) throw new Error(`${cand.provider.shortName} returned an empty category summary.`);
      return clean;
    });
    done(routed.value, `${routed.usedCandidate.provider.shortName} summarized`);
  } catch {
    done(offlineGoods(d, names), 'AI was unavailable, so it categorized offline');
  } finally {
    state.goodsBusy = false;
    if (state.editor) rerenderEditorInPlace();
  }
}

// ---------------------------------------------------------------- Claims & Insights: optional AI deep-dive

async function runTrendAi(claims, scope) {
  if (!aiReady()) { state.trend = { status: 'error', error: 'Turn on AI and add a provider key in Settings, AI (Optional), for an AI deep-dive. The statistics above work without it.', missingKey: true, scope }; return render(); }
  if (!claims.length) { state.trend = { status: 'error', error: 'There are no matching claims to analyze. Adjust your filters first.', scope }; return render(); }
  const token = {};
  state.trend = { status: 'loading', scope, token };
  render();
  const prompt = ins.buildAiTrendPrompt(claims, ins.computeAnalytics(claims), scope);
  try {
    const routed = await runAi(async (cand) => {
      const out = await ai.completeWith(cand, { systemPrompt: ins.AI_TREND_SYSTEM_PROMPT, userPrompt: prompt, expectJson: cand.provider.defaultSupportsJsonMode, maxTokens: 4096 });
      if (!out.text.trim()) throw new Error(`${cand.provider.shortName} returned an empty trend analysis. Please retry.`);
      return ins.parseAiTrendJson(out.text, claims, scope, `${cand.provider.shortName}: ${out.model}`);
    });
    if (state.trend?.token !== token) return;
    state.trend = { status: 'ok', report: routed.value, scope };
  } catch (e) {
    if (state.trend?.token !== token) return;
    state.trend = { status: 'error', error: e.message || 'AI trend analysis failed.', scope };
  }
  if (state.tab === 'insights') render();
}

// ---------------------------------------------------------------- Google Sheets

async function syncToSheets(claims) {
  const v = core.validateWebhookUrl(state.profile.sheetsUrl);
  if (!v.ok) { toast(v.error, 'warn'); return false; }
  if (!claims.length) { toast('Nothing to sync.'); return false; }
  const ids = claims.map((c) => c.id);
  try {
    const res = await fetch(v.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(core.buildSheetsPayload(claims)) });
    const body = await res.json().catch(() => ({}));
    if (res.ok && body.status !== 'error') {
      await store.setSync(ids, 'SYNCED', Date.now(), null);
      toast(`Sent ${claims.length} claim(s) to Google Sheets.`);
      return true;
    }
    const msg = body.message || `HTTP ${res.status}`;
    await store.setSync(ids, 'FAILED', null, msg);
    toast(`Google Sheets refused the data: ${msg}`, 'error');
    return false;
  } catch (e) {
    if (!navigator.onLine) {
      await store.setSync(ids, 'FAILED', null, 'Offline');
      toast('You are offline. Try again when connected.', 'error');
      return false;
    }
    // The request went out but the browser could not read Apps Script's reply.
    await store.setSync(ids, 'SYNCED', Date.now(), 'Sent from the web; reply unreadable, check the sheet');
    toast('Sent to Google Sheets. The browser could not read the reply, so check the sheet.', 'warn');
    return true;
  }
}

async function testSheets(url) {
  const v = core.validateWebhookUrl(url);
  if (!v.ok) return toast(v.error, 'warn');
  try {
    const res = await fetch(v.url);
    const j = await res.json().catch(() => ({}));
    if (res.ok) toast(j.sheetName ? `Connected to "${j.sheetName}".` : 'The Sheets web app answered.');
    else toast(`The Sheets web app answered HTTP ${res.status}.`, 'error');
  } catch {
    toast('Could not read a reply from the Sheets web app. Check the URL and that it is deployed for "Anyone".', 'error');
  }
}

// ---------------------------------------------------------------- UI shell

// Material Icons, as on the phone's bottom bar: filled when selected, outlined otherwise (Apache-2.0).
const TAB_ICONS = {
  code: ['<path d="M15 21h-2v-2h2v2zm-2-7h-2v5h2v-5zm8-2h-2v4h2v-4zm-2-2h-2v2h2v-2zM7 12H5v2h2v-2zm-2-2H3v2h2v-2zm7-5h2V3h-2v2zm-7.5-.5v3h3v-3h-3zM9 9H3V3h6v6zm-4.5 7.5v3h3v-3h-3zM9 21H3v-6h6v6zm7.5-16.5v3h3v-3h-3zM21 9h-6V3h6v6zm-2 10v-3h-4v2h2v3h4v-2h-2zm-2-7h-4v2h4v-2zm-4-2H7v2h2v2h2v-2h2v-2zm1-1V7h-2V5h-2v4h4zM6.75 5.25h-1.5v1.5h1.5v-1.5zm0 12h-1.5v1.5h1.5v-1.5zm12-12h-1.5v1.5h1.5v-1.5z"/>', '<path d="M15 21h-2v-2h2v2zm-2-7h-2v5h2v-5zm8-2h-2v4h2v-4zm-2-2h-2v2h2v-2zM7 12H5v2h2v-2zm-2-2H3v2h2v-2zm7-5h2V3h-2v2zm-7.5-.5v3h3v-3h-3zM9 9H3V3h6v6zm-4.5 7.5v3h3v-3h-3zM9 21H3v-6h6v6zm7.5-16.5v3h3v-3h-3zM21 9h-6V3h6v6zm-2 10v-3h-4v2h2v3h4v-2h-2zm-2-7h-4v2h4v-2zm-4-2H7v2h2v2h2v-2h2v-2zm1-1V7h-2V5h-2v4h4zM6.75 5.25h-1.5v1.5h1.5v-1.5zm0 12h-1.5v1.5h1.5v-1.5zm12-12h-1.5v1.5h1.5v-1.5z"/>'],
  verify: ['<path fill-rule="evenodd" d="M20 3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zM10 17H5v-2h5v2zm0-4H5v-2h5v2zm0-4H5V7h5v2zm4.82 6L12 12.16l1.41-1.41 1.41 1.42L17.99 9l1.42 1.42L14.82 15z"/>', '<g fill-rule="evenodd"><path d="M20 3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16H4V5h16v14z"/><path d="M19.41 10.42 17.99 9l-3.17 3.17-1.41-1.42L12 12.16 14.82 15zM5 7h5v2H5zm0 4h5v2H5zm0 4h5v2H5z"/></g>'],
  verified: ['<path d="m23 12-2.44-2.79.34-3.69-3.61-.82-1.89-3.2L12 2.96 8.6 1.5 6.71 4.69 3.1 5.5l.34 3.7L1 12l2.44 2.79-.34 3.7 3.61.82L8.6 22.5l3.4-1.47 3.4 1.46 1.89-3.19 3.61-.82-.34-3.69L23 12zm-12.91 4.72-3.8-3.81 1.48-1.48 2.32 2.33 5.85-5.87 1.48 1.48-7.33 7.35z"/>', '<path d="M23 11.99 20.56 9.2l.34-3.69-3.61-.82L15.4 1.5 12 2.96 8.6 1.5 6.71 4.69 3.1 5.5l.34 3.7L1 11.99l2.44 2.79-.34 3.7 3.61.82 1.89 3.2 3.4-1.47 3.4 1.46 1.89-3.19 3.61-.82-.34-3.69 2.44-2.8zm-3.95 1.48-.56.65.08.85.18 1.95-1.9.43-.84.19-.44.74-.99 1.68-1.78-.77-.8-.34-.79.34-1.78.77-.99-1.67-.44-.74-.84-.19-1.9-.43.18-1.96.08-.85-.56-.65L3.67 12l1.29-1.48.56-.65-.09-.86-.18-1.94 1.9-.43.84-.19.44-.74.99-1.68 1.78.77.8.34.79-.34 1.78-.77.99 1.68.44.74.84.19 1.9.43-.18 1.95-.08.85.56.65 1.29 1.47-1.28 1.48z"/><path d="m10.09 13.75-2.32-2.33-1.48 1.49 3.8 3.81 7.34-7.36-1.48-1.49z"/>'],
  file: ['<path d="M19 3h-4.18C14.4 1.84 13.3 1 12 1c-1.3 0-2.4.84-2.82 2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-7 0c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zm-2 14-4-4 1.41-1.41L10 14.17l6.59-6.59L18 9l-8 8z"/>', '<path d="m18 9-1.41-1.42L10 14.17l-2.59-2.58L6 13l4 4zm1-6h-4.18C14.4 1.84 13.3 1 12 1c-1.3 0-2.4.84-2.82 2H5c-.14 0-.27.01-.4.04a2.008 2.008 0 0 0-1.44 1.19c-.1.23-.16.49-.16.77v14c0 .27.06.54.16.78s.25.45.43.64c.27.27.62.47 1.01.55.13.02.26.03.4.03h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-7-.25c.41 0 .75.34.75.75s-.34.75-.75.75-.75-.34-.75-.75.34-.75.75-.75zM19 19H5V5h14v14z"/>'],
  insights: ['<path d="M21 8c-1.45 0-2.26 1.44-1.93 2.51l-3.55 3.56c-.3-.09-.74-.09-1.04 0l-2.55-2.55C12.27 10.45 11.46 9 10 9c-1.45 0-2.27 1.44-1.93 2.52l-4.56 4.55C2.44 15.74 1 16.55 1 18c0 1.1.9 2 2 2 1.45 0 2.26-1.44 1.93-2.51l4.55-4.56c.3.09.74.09 1.04 0l2.55 2.55C12.73 16.55 13.54 18 15 18c1.45 0 2.27-1.44 1.93-2.52l3.56-3.55c1.07.33 2.51-.48 2.51-1.93 0-1.1-.9-2-2-2z"/><path d="m15 9 .94-2.07L18 6l-2.06-.93L15 3l-.92 2.07L12 6l2.08.93zM3.5 11 4 9l2-.5L4 8l-.5-2L3 8l-2 .5L3 9z"/>', '<path d="M21 8c-1.45 0-2.26 1.44-1.93 2.51l-3.55 3.56c-.3-.09-.74-.09-1.04 0l-2.55-2.55C12.27 10.45 11.46 9 10 9c-1.45 0-2.27 1.44-1.93 2.52l-4.56 4.55C2.44 15.74 1 16.55 1 18c0 1.1.9 2 2 2 1.45 0 2.26-1.44 1.93-2.51l4.55-4.56c.3.09.74.09 1.04 0l2.55 2.55C12.73 16.55 13.54 18 15 18c1.45 0 2.27-1.44 1.93-2.52l3.56-3.55c1.07.33 2.51-.48 2.51-1.93 0-1.1-.9-2-2-2z"/><path d="m15 9 .94-2.07L18 6l-2.06-.93L15 3l-.92 2.07L12 6l2.08.93zM3.5 11 4 9l2-.5L4 8l-.5-2L3 8l-2 .5L3 9z"/>'],
  scans: ['<path d="M19.5 3.5 18 2l-1.5 1.5L15 2l-1.5 1.5L12 2l-1.5 1.5L9 2 7.5 3.5 6 2v14H3v3c0 1.66 1.34 3 3 3h12c1.66 0 3-1.34 3-3V2l-1.5 1.5zM19 19c0 .55-.45 1-1 1s-1-.45-1-1v-3H8V5h11v14z"/><path d="M9 7h6v2H9zm7 0h2v2h-2zm-7 3h6v2H9zm7 0h2v2h-2z"/>', '<path d="M19.5 3.5 18 2l-1.5 1.5L15 2l-1.5 1.5L12 2l-1.5 1.5L9 2 7.5 3.5 6 2v14H3v3c0 1.66 1.34 3 3 3h12c1.66 0 3-1.34 3-3V2l-1.5 1.5zM15 20H6c-.55 0-1-.45-1-1v-1h10v2zm4-1c0 .55-.45 1-1 1s-1-.45-1-1v-3H8V5h11v14z"/><path d="M9 7h6v2H9zm7 0h2v2h-2zm-7 3h6v2H9zm7 0h2v2h-2z"/>'],
  settings: ['<path d="M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z"/>', '<path d="M19.43 12.98c.04-.32.07-.64.07-.98 0-.34-.03-.66-.07-.98l2.11-1.65c.19-.15.24-.42.12-.64l-2-3.46a.5.5 0 0 0-.61-.22l-2.49 1c-.52-.4-1.08-.73-1.69-.98l-.38-2.65A.488.488 0 0 0 14 2h-4c-.25 0-.46.18-.49.42l-.38 2.65c-.61.25-1.17.59-1.69.98l-2.49-1a.566.566 0 0 0-.18-.03c-.17 0-.34.09-.43.25l-2 3.46c-.13.22-.07.49.12.64l2.11 1.65c-.04.32-.07.65-.07.98 0 .33.03.66.07.98l-2.11 1.65c-.19.15-.24.42-.12.64l2 3.46a.5.5 0 0 0 .61.22l2.49-1c.52.4 1.08.73 1.69.98l.38 2.65c.03.24.24.42.49.42h4c.25 0 .46-.18.49-.42l.38-2.65c.61-.25 1.17-.59 1.69-.98l2.49 1c.06.02.12.03.18.03.17 0 .34-.09.43-.25l2-3.46c.12-.22.07-.49-.12-.64l-2.11-1.65zm-1.98-1.71c.04.31.05.52.05.73 0 .21-.02.43-.05.73l-.14 1.13.89.7 1.08.84-.7 1.21-1.27-.51-1.04-.42-.9.68c-.43.32-.84.56-1.25.73l-1.06.43-.16 1.13-.2 1.35h-1.4l-.19-1.35-.16-1.13-1.06-.43c-.43-.18-.83-.41-1.23-.71l-.91-.7-1.06.43-1.27.51-.7-1.21 1.08-.84.89-.7-.14-1.13c-.03-.31-.05-.54-.05-.74s.02-.43.05-.73l.14-1.13-.89-.7-1.08-.84.7-1.21 1.27.51 1.04.42.9-.68c.43-.32.84-.56 1.25-.73l1.06-.43.16-1.13.2-1.35h1.39l.19 1.35.16 1.13 1.06.43c.43.18.83.41 1.23.71l.91.7 1.06-.43 1.27-.51.7 1.21-1.07.85-.89.7.14 1.13zM12 8c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4zm0 6c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2z"/>']
};
const TABS = TAB_IDS.map((id) => ({ id, icon: TAB_ICONS[id] }));
const THEME_ICONS = { dark: '<path d="M9.37 5.51A7.35 7.35 0 0 0 9.1 7.5c0 4.08 3.32 7.4 7.4 7.4.68 0 1.35-.09 1.99-.27A7.014 7.014 0 0 1 12 19c-3.86 0-7-3.14-7-7 0-2.93 1.81-5.45 4.37-6.49zM12 3a9 9 0 1 0 9 9c0-.46-.04-.92-.1-1.36a5.389 5.389 0 0 1-4.4 2.26 5.403 5.403 0 0 1-3.14-9.8c-.44-.06-.9-.1-1.36-.1z"/>', light: '<path d="M12 9c1.65 0 3 1.35 3 3s-1.35 3-3 3-3-1.35-3-3 1.35-3 3-3m0-2c-2.76 0-5 2.24-5 5s2.24 5 5 5 5-2.24 5-5-2.24-5-5-5zM2 13h2c.55 0 1-.45 1-1s-.45-1-1-1H2c-.55 0-1 .45-1 1s.45 1 1 1zm18 0h2c.55 0 1-.45 1-1s-.45-1-1-1h-2c-.55 0-1 .45-1 1s.45 1 1 1zM11 2v2c0 .55.45 1 1 1s1-.45 1-1V2c0-.55-.45-1-1-1s-1 .45-1 1zm0 18v2c0 .55.45 1 1 1s1-.45 1-1v-2c0-.55-.45-1-1-1s-1 .45-1 1zM5.99 4.58a.996.996 0 0 0-1.41 0 .996.996 0 0 0 0 1.41l1.06 1.06c.39.39 1.03.39 1.41 0s.39-1.03 0-1.41L5.99 4.58zm12.37 12.37a.996.996 0 0 0-1.41 0 .996.996 0 0 0 0 1.41l1.06 1.06c.39.39 1.03.39 1.41 0a.996.996 0 0 0 0-1.41l-1.06-1.06zm1.06-10.96a.996.996 0 0 0 0-1.41.996.996 0 0 0-1.41 0l-1.06 1.06c-.39.39-.39 1.03 0 1.41s1.03.39 1.41 0l1.06-1.06zM7.05 18.36a.996.996 0 0 0 0-1.41.996.996 0 0 0-1.41 0l-1.06 1.06c-.39.39-.39 1.03 0 1.41s1.03.39 1.41 0l1.06-1.06z"/>' };

// Top-bar screen titles and sub-menu descriptions from the phone (MainActivity topBarTitle, MenuHierarchy.kt).
const SCREEN_TITLES = { code: 'Purchase Code', verify: 'Verify VAT', verified: 'Verified List', file: 'Export & File', insights: 'Claims & Insights', scans: 'Batch QA & Bulk Tag', settings: 'Settings' };
const SUB_DESCRIPTIONS = {
  active: 'Show your active 6-digit code & QR at checkout', request: 'Request via MyRRA, USSD, or paste an RRA SMS',
  merchants: 'Search saved RRA suppliers & TIN directory', history: 'View past purchase codes & used status',
  review: 'Compare receipt photo, seller TIN, date & 18% VAT', details: 'Buyer TIN, SDC/MRC codes, category & RRA checks',
  ai_audit: 'Offline RRA rules, QR control & optional AI review',
  ready: 'Approved & verified invoices ready for RRA .txt filing', reported: 'Verified invoices already filed on RRA eTax',
  all_verified: 'Complete archive of every approved invoice',
  export: 'Generate Purchase_Ver_1.1.txt & e-Tax boxes', organize: 'Sort & split claims into custom filing batches',
  validate: 'Upload & reconcile a .txt file from File or Drive', sheets: 'Connect Google Sheets webhook & export CSV',
  browse: 'Filter verified/unverified claims by supplier, time, amount & category',
  plots: 'Monthly VAT/spend plots, categories, suppliers & weekday charts', trends: 'Live non-AI statistical trends + optional AI deep-dive',
  ai_qa: 'Offline RRA batch rules audit & optional AI list review', claims: 'Multi-select & date-range bulk RRA reported tagging',
  account: 'Google sign-in, cloud sync status & theme', taxpayer: 'RRA legal name, 9-digit TIN, phone & portal URL',
  gemini: 'Gemini (default), Claude, OpenAI, Mistral, DeepSeek, Grok, Kimi, GLM & more',
  backup: 'Google Drive & Dropbox receipt photo backup', guide: 'Interactive Tutorial Mode, web app & code archive'
};
const VIEW_MENU = { code: 'code', verify: 'verify', verified: 'verified', file: 'file', insights: 'insights', scans: 'scans', settings: 'settings' };
const isDark = () => { const th = LS.get('theme', 'system'); return th === 'dark' || (th === 'system' && !!window.matchMedia?.('(prefers-color-scheme: dark)').matches); };
function initials() {
  if (state.mode === 'demo') return 'DM';
  const u = state.user || {};
  const src = (u.displayName || '').trim() || String(u.email || '').split('@')[0];
  const parts = src.split(/[\s._-]+/).filter(Boolean);
  return ((parts[0]?.[0] || 'K') + (parts.length > 1 ? parts[parts.length - 1][0] : (parts[0]?.[1] || ''))).toUpperCase();
}


function toast(msg, kind = 'ok') {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  el.textContent = msg;
  box.appendChild(el);
  while (box.children.length > 3) box.firstElementChild.remove();
  setTimeout(() => el.classList.add('out'), kind === 'error' ? 7000 : 4200);
  setTimeout(() => el.remove(), kind === 'error' ? 7600 : 4800);
}

function firestoreMessage(e) {
  const code = e?.code || '';
  if (code.includes('permission-denied')) return 'Firestore refused this change (permission denied). Check you are signed in with the same Google account as the phone, and that firestore.rules allow it.';
  if (code.includes('unavailable')) return 'Firestore is unreachable right now. Your change stays on this device and syncs when you are back online.';
  if (code.includes('failed-precondition')) return 'Firestore needs an index or the offline cache is busy in another tab. Reload the page.';
  return e?.message || 'Something went wrong.';
}

async function run(promise, okMsg) {
  try {
    const r = await withTimeout(Promise.resolve(promise), 8000);
    if (r === '__timeout__') toast('Saved on this device. It will sync when the connection is back.', 'warn');
    else if (okMsg) toast(okMsg);
    return true;
  } catch (e) {
    console.error(e);
    toast(firestoreMessage(e), 'error');
    return false;
  }
}

function openModal(html, { wide = false } = {}) {
  closeModal();
  const dlg = document.createElement('dialog');
  dlg.className = `modal${wide ? ' wide' : ''}`;
  dlg.innerHTML = `<div class="modal-body">${html}</div>`;
  dlg.addEventListener('close', () => { dlg.remove(); if (state.editor?.where === 'sheet') { state.editor = null; render(); } });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  document.body.appendChild(dlg);
  dlg.showModal();
  hydratePhotos(dlg);
  return dlg;
}
function closeModal() { $$('dialog.modal').forEach((d) => d.close()); }

function confirmBox(message, okLabel = 'Confirm', danger = false) {
  return new Promise((resolve) => {
    const dlg = openModal(`<h2>${esc(okLabel)}?</h2><p class="muted">${esc(message)}</p>
      <div class="row end"><button class="btn ghost" data-x="no">Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" data-x="yes">${esc(okLabel)}</button></div>`);
    let answered = false;
    dlg.addEventListener('click', (e) => {
      const x = e.target.closest('[data-x]')?.dataset.x;
      if (!x) return;
      answered = true; resolve(x === 'yes'); dlg.close();
    });
    dlg.addEventListener('close', () => { if (!answered) resolve(false); });
  });
}

// ---------------------------------------------------------------- derived data

const stageOf = (c) => core.reportingStage(c);
function counts(list = state.claims) {
  const r = { all: list.length, pending: 0, recorded: 0, reported: 0 };
  list.forEach((c) => { const s = stageOf(c); if (s === 'PENDING_REVIEW') r.pending++; else if (s === 'RECORDED_READY') r.recorded++; else r.reported++; });
  return r;
}
function periods() {
  return [...new Set(state.claims.map((c) => c.claimPeriod).filter(Boolean))].sort().reverse();
}
function pendingClaims() { return state.claims.filter((c) => stageOf(c) === 'PENDING_REVIEW'); }
function claimById(id) { return state.claims.find((c) => c.id === id) || null; }
function matchesStage(c, key) {
  const s = stageOf(c);
  if (key === 'ALL') return true;
  if (key === 'PENDING_REVIEW') return s === 'PENDING_REVIEW';
  if (key === 'RECORDED') return s === 'RECORDED_READY';
  if (key === 'REPORTED') return s === 'REPORTED_TO_RRA';
  if (key === 'UNREPORTED') return !c.reportedToRra;
  return c.syncStatus === key;
}
function filteredScans() {
  const { stage, period, q } = state.scans;
  const qq = q.trim().toLowerCase();
  return state.claims.filter((c) => (period === 'ALL' || c.claimPeriod === period) && matchesStage(c, stage) &&
    (!qq || [c.supplierName, c.supplierTin, c.invoiceNumber, c.sdcId, c.goodsDescription, c.category].some((v) => String(v || '').toLowerCase().includes(qq))));
}
function reportClaims() {
  const { period, onlyUnreported, verifiedOnly } = state.file;
  const inPeriod = state.claims.filter((c) => period === 'ALL' || c.claimPeriod === period);
  if (onlyUnreported) return core.deduplicateForRraExport(inPeriod, state.claims, verifiedOnly).eligibleClaims;
  return inPeriod.filter((c) => !verifiedOnly || c.verified);
}
function activeCode() {
  const now = Date.now();
  return state.codes.find((c) => c.status === 'ACTIVE' && (!c.expiresAtMs || c.expiresAtMs > now)) || null;
}

// ---------------------------------------------------------------- render

let rendering = false, renderAgain = false;
function render() {
  if (rendering) { renderAgain = true; return; }
  rendering = true;
  try { renderNow(); } finally {
    rendering = false;
    if (renderAgain) { renderAgain = false; setTimeout(render, 0); }
  }
}

function renderNow() {
  const app = $('#app');
  if (!state.mode) return;
  const c = counts();
  const loading = !state.loaded.claims;
  const who = state.mode === 'demo' ? 'Test data · nothing is saved' : `${state.user?.email || ''}${state.fromCache ? ' · offline copy' : ''}`;
  const dot = state.syncError ? 'err' : state.fromCache || loading ? 'sync' : '';
  $('#who').innerHTML = `<b>${esc(initials())}</b><i class="dot ${dot}"></i><span>${esc(who)}</span>`;
  $('#who').title = `${who} · Account & sync`;
  $('#who').setAttribute('aria-label', `Account: ${who}`);
  const dark = isDark();
  $('#btn-theme').innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${dark ? THEME_ICONS.light : THEME_ICONS.dark}</svg>`;
  $('#btn-theme').title = dark ? 'Light mode' : 'Dark mode';
  const menu = VIEW_MENU[state.tab];
  const subLabel = menu && MENUS[menu] ? (MENUS[menu].find(([id]) => id === state.sub[menu]) || [])[1] : '';
  $('#screen-title').textContent = SCREEN_TITLES[state.tab] || 'KoraVAT';
  $('#screen-sub').textContent = subLabel || '';
  document.title = `${SCREEN_TITLES[state.tab] || 'KoraVAT'} · KoraVAT`;
  const tr = t;
  $('#tabrow').innerHTML = TABS.map((t) => { const on = state.tab === t.id; return `<button type="button" data-tab="${t.id}" ${on ? 'aria-current="page"' : ''}>
      <span class="ind"><svg viewBox="0 0 24 24" aria-hidden="true">${t.icon[on ? 0 : 1]}</svg>${t.id === 'verify' && c.pending ? `<i class="count">${c.pending}</i>` : ''}</span><span>${esc(tr(t.id))}</span></button>`; }).join('');
  $('#banner').innerHTML = state.mode === 'demo'
    ? '<div class="notice sandbox"><span><b>Sandbox Mode</b> • Practice data stays local</span><button class="btn small primary" data-action="exit-demo">Sign In</button></div>'
    : (state.staleNotice ? '<div class="notice">New data arrived from your phone. <button class="link" data-action="refresh-view">Refresh this view</button></div>' : '');
  const view = $('#view');
  if (loading) { view.innerHTML = '<div class="empty"><div class="spinner"></div><p>Loading your receipts…</p></div>'; return; }
  const fn = { code: renderCode, verify: renderVerify, verified: renderVerified, insights: renderInsights, scans: renderScans, file: renderFile, settings: renderSettings }[state.tab] || renderVerify;
  view.innerHTML = fn();
  app.dataset.view = state.tab;
  afterRender();
}

function afterRender() {
  hydratePhotos(document);
  if (state.tab === 'code') drawQr();
}

function stageBadge(c) {
  const s = stageOf(c);
  const cls = s === 'PENDING_REVIEW' ? 'warn' : s === 'RECORDED_READY' ? 'ok' : 'info';
  return `<span class="badge ${cls}">${core.STAGES[s].short}</span>`;
}

// ---- photo pane

function photoPane(c) {
  if (c.photoFileId && c.photoProvider) {
    return `<div class="photo" data-photo="${esc(c.id)}"><div class="photo-msg"><div class="spinner"></div><p>Loading receipt photo…</p></div></div>`;
  }
  const manual = c.sourceType === 'MANUAL';
  return `<div class="photo"><div class="photo-msg">
    <svg viewBox="0 0 24 24" width="40" height="40" aria-hidden="true"><path d="M4 7h3l2-3h6l2 3h3v13H4z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="12" cy="13" r="4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>
    <p><b>${manual ? 'Manual entry' : 'Photo is on the phone only'}</b></p>
    <p class="muted small">${manual ? 'This claim was typed in, so there is no receipt photo.' : 'It appears here once the phone app uploads it to your Google Drive or Dropbox.'}</p>
  </div></div>`;
}

function hydratePhotos(root) {
  $$('[data-photo]', root).forEach(async (el) => {
    if (el.dataset.loaded) return;
    el.dataset.loaded = '1';
    const c = claimById(el.dataset.photo) || (state.editor && state.editor.id === el.dataset.photo ? state.editor.draft : null);
    if (!c) return;
    try {
      const p = await loadPhoto(c);
      if (String(p.mime).includes('pdf')) {
        el.innerHTML = `<iframe title="Receipt PDF" src="${esc(p.url)}"></iframe><a class="btn ghost small" href="${esc(p.url)}" target="_blank" rel="noopener">Open PDF</a>`;
      } else {
        el.innerHTML = `<a href="${esc(p.url)}" target="_blank" rel="noopener" title="Open full size"><img alt="Receipt photo for ${esc(c.supplierName)}" src="${esc(p.url)}"></a>`;
      }
    } catch (e) {
      if (e.needs) {
        const name = e.needs === 'gdrive' ? 'Google Drive' : 'Dropbox';
        el.innerHTML = `<div class="photo-msg"><p><b>Photo saved in ${name}</b></p><p class="muted small">Connect ${name} in this browser to see it.</p>
          <button class="btn primary small" data-action="connect-${e.needs}">Connect ${name}</button></div>`;
      } else {
        el.innerHTML = `<div class="photo-msg"><p><b>Photo unavailable</b></p><p class="muted small">${esc(e.message)}</p></div>`;
      }
      delete el.dataset.loaded;
    }
  });
}

// ---- Code tab

// ---- sub-menus (the phone's KoraSubMenuBar): Code, Scans, File and Settings each split into sections

function subMenu(menu, badges = {}) {
  const current = state.sub[menu];
  const items = MENUS[menu];
  const idx = Math.max(0, items.findIndex(([id]) => id === current));
  return `<div class="sub-head"><span class="step">${idx + 1}</span><span>${esc(SCREEN_TITLES[menu] || '')} › <b>${esc(items[idx][1])}</b></span></div>
  <p class="sub-desc">${esc(SUB_DESCRIPTIONS[items[idx][0]] || '')}</p>
  <div class="seg submenu" role="tablist" aria-label="Sections">${items.map(([id, label]) =>
    `<button role="tab" aria-selected="${current === id}" data-action="sub" data-menu="${menu}" data-sub="${id}">${esc(label)}${badges[id] ? ` <i>${badges[id]}</i>` : ''}</button>`).join('')}</div>`;
}

/** QA with the TIN database and supplier history, as the phone's Verify screen does. */
function qaFor(c) {
  return core.analyzeQa(c, state.profile.buyerTin, new Date(), { knownSuppliers: state.suppliers, knownClaims: state.claims, knownPurchaseCodes: state.codes });
}

function setSub(menu, id) { state.sub[menu] = id; LS.set(`sub.${menu}`, id); }
function gotoTab(tab, menu, id) { if (menu) setSub(menu, id); state.tab = tab; LS.set('tab', tab); render(); window.scrollTo({ top: 0 }); }

function merchantDir() { return core.buildMerchantDirectory(state.suppliers, state.claims, state.codes); }

function codeSearchBox(kind, label, placeholder) {
  return `<label>${esc(label)}<input id="code-q" type="search" data-kind="${kind}" value="${esc(state.code.q)}" placeholder="${esc(placeholder)}" autocomplete="off"></label>`;
}

function codeResults(kind) {
  const q = state.code.q.trim();
  if (kind === 'quick') {
    const dir = merchantDir();
    if (!q) return dir.length ? `<div class="chips">${dir.slice(0, 6).map((s) => `<button class="chip" data-action="pick-supplier" data-tin="${esc(s.tin)}" data-name="${esc(s.name)}">${esc(s.name)}</button>`).join('')}</div>` : '';
    const hits = core.filterMerchants(dir, q);
    if (!hits.length) return `<div class="quick"><p class="muted small">No saved merchant matching "${esc(q)}".</p>
      <button class="btn small" data-action="use-query">Use "${esc(q)}" in the form</button></div>`;
    return `<div class="quick"><p class="muted small">Matching merchants (${hits.length})</p><ul class="list">${hits.slice(0, 6).map((s) => `<li class="item">
      <div class="item-main"><span class="strong">${esc(s.name)}</span><div class="muted small mono">${esc(s.tin)}</div></div>
      <div class="item-actions"><button class="btn small" data-action="pick-supplier" data-tin="${esc(s.tin)}" data-name="${esc(s.name)}">Use</button></div></li>`).join('')}</ul>
      ${hits.length > 6 ? `<p class="muted small">Showing the top 6 of ${hits.length}. <button class="link" data-action="sub" data-menu="code" data-sub="merchants">See all in Merchants</button></p>` : ''}</div>`;
  }
  if (kind === 'merchants') {
    const dir = merchantDir();
    if (!dir.length) return '<div class="empty small"><p><b>No saved merchants yet</b></p><p class="muted">Merchants are saved automatically when you request a code or record receipts.</p></div>';
    const hits = core.filterMerchants(dir, q);
    if (!hits.length) return `<div class="empty small"><p class="muted">No merchants match "${esc(q)}".</p><button class="btn small" data-action="code-q-clear">Show all</button></div>`;
    const saved = new Set(state.suppliers.map((s) => core.digits(s.tin)));
    return `<p class="muted small">${q ? `Matching merchants (${hits.length} of ${dir.length})` : `Merchants (${dir.length})`}</p><ul class="list">${hits.map((s) => `<li class="item">
      <div class="item-main"><span class="strong">${esc(s.name)}</span><div class="muted small mono">${esc(s.tin)}${s.usageCount ? ` · used ${s.usageCount}×` : ''}${s.category ? ` · ${esc(s.category)}` : ''}</div></div>
      <div class="item-actions"><button class="btn ghost small" data-action="pick-supplier" data-tin="${esc(s.tin)}" data-name="${esc(s.name)}">Use</button>
      ${saved.has(s.tin) ? `<button class="btn ghost small danger-text" data-action="delete-supplier" data-tin="${esc(s.tin)}" aria-label="Delete supplier ${esc(s.name)}">Delete</button>` : ''}</div></li>`).join('')}</ul>`;
  }
  // history
  if (!state.codes.length) return '<div class="empty small"><p><b>No purchase codes yet</b></p><p class="muted">Codes you get from MyRRA or *800# appear here.</p></div>';
  const list = core.filterPurchaseCodes(state.codes, q);
  return `<div class="row between"><p class="muted small">${q ? `Matching codes (${list.length} of ${state.codes.length})` : `Saved codes (${state.codes.length})`}</p>
      <button class="btn ghost small" data-action="clear-codes">Clear all</button></div>
    ${list.length ? `<ul class="list">${list.map((c) => {
      const expired = c.status === 'ACTIVE' && c.expiresAtMs && c.expiresAtMs < Date.now();
      const st = expired ? 'EXPIRED' : c.status;
      return `<li class="item">
        <div class="item-main"><span class="mono strong">${esc(c.code)}</span> <span class="badge ${st === 'ACTIVE' ? 'ok' : st === 'USED' ? 'info' : 'muted'}">${esc(st)}</span>
          <div class="muted small">${esc(c.supplierName || '—')} · ${esc(niceTime(c.generatedAtMs))}</div>
          <div class="muted small mono">Supplier TIN ${esc(c.supplierTin || '—')} · Buyer TIN ${esc(c.buyerTin || '—')}</div></div>
        <div class="item-actions">
          ${c.status !== 'USED' ? `<button class="btn ghost small" data-action="code-status" data-id="${esc(c.id)}" data-status="USED">Used</button>` : ''}
          ${c.status !== 'ACTIVE' ? `<button class="btn ghost small" data-action="code-status" data-id="${esc(c.id)}" data-status="ACTIVE">Active</button>` : ''}
          <button class="btn ghost small danger-text" data-action="delete-code" data-id="${esc(c.id)}" aria-label="Delete code ${esc(c.code)}">Delete</button>
        </div></li>`;
    }).join('')}</ul>` : `<div class="empty small"><p class="muted">No codes match "${esc(q)}".</p><button class="btn small" data-action="code-q-clear">Show all</button></div>`}`;
}

function codeHistoryCard() {
  return `<section class="card span2"><h2>Code history</h2>${codeSearchBox('history', 'Search purchase codes or merchant', 'e.g. Mocha, TIN or code…')}
    <div id="code-results" data-kind="history">${codeResults('history')}</div></section>`;
}

function renderCode() {
  const ac = activeCode();
  const p = state.profile;
  const sub = state.sub.code;
  const hours = ac?.expiresAtMs ? Math.max(0, Math.round((ac.expiresAtMs - Date.now()) / 3600000)) : null;
  const menu = subMenu('code', { merchants: merchantDir().length, history: state.codes.length });
  if (sub === 'merchants') {
    return `${menu}<div class="grid two"><section class="card span2"><h2>Merchants</h2>
      ${codeSearchBox('merchants', 'Search merchants or TIN', 'e.g. Mocha, Simba, 103075…')}
      <div id="code-results" data-kind="merchants">${codeResults('merchants')}</div></section></div>`;
  }
  if (sub === 'history') return `${menu}<div class="grid two">${codeHistoryCard()}</div>`;
  const strip = `<div class="buyer-strip"><span><b>${esc(p.buyerName || 'Set your business name')}</b> · TIN <span class="mono">${esc(p.buyerTin || 'not set')}</span>${p.buyerPhone ? ` · ${esc(p.buyerPhone)}` : ''}</span>
    <button class="link" data-action="go-settings" data-sub="taxpayer">Edit</button></div>`;
  if (sub === 'request') {
    const myrraPhone = core.formatPhoneForOnlinePurchaseCode(p.buyerPhone);
    return `${menu}${strip}
  <div class="grid two">
  <section class="card span2">
    <h2>Get a new code</h2>
    <p class="muted small">Pick a merchant, request the code on MyRRA, then paste the SMS or type the code. The browser cannot request it for you.</p>
    ${codeSearchBox('quick', 'Search merchant or TIN', 'e.g. Mocha, Simba, 103075…')}
    <div id="code-results" data-kind="quick">${codeResults('quick')}</div>
    <div class="fields two">
      <label>Supplier TIN <span class="muted small" id="cf-tin-count">${core.digits(state.codeForm.tin).length}/9 digits</span><input id="cf-tin" inputmode="numeric" maxlength="12" value="${esc(state.codeForm.tin)}" list="supplier-tins" autocomplete="off"></label>
      <label>Merchant name (optional)<input id="cf-name" value="${esc(state.codeForm.name)}" autocomplete="off"></label>
    </div>
    <datalist id="supplier-tins">${merchantDir().map((s) => `<option value="${esc(s.tin)}">${esc(s.name)}</option>`).join('')}</datalist>
    <dl class="kv myrra-fill"><dt>Your TIN</dt><dd class="mono">${esc(p.buyerTin || 'not set')} ${p.buyerTin ? `<button class="link" data-action="copy" data-text="${esc(p.buyerTin)}">Copy</button>` : ''}</dd>
      <dt>Phone for the MyRRA form</dt><dd class="mono">${esc(myrraPhone || 'not set')} ${myrraPhone ? `<button class="link" data-action="copy" data-text="${esc(myrraPhone)}">Copy</button>` : ''}</dd></dl>
    <div class="row wrap"><a class="btn primary" href="${esc(p.rraPortalUrl || core.DEFAULT_RRA_PORTAL_URL)}" target="_blank" rel="noopener">Open MyRRA portal</a></div>
    <label>Paste the RRA SMS<textarea id="cf-sms" rows="3" placeholder="RRA-EBM: Your purchase code is 849201 for …"></textarea></label>
    <div class="row wrap"><button class="btn" data-action="import-sms">Import code from SMS</button></div>
    <div class="fields two">
      <label>Or type the code<input id="cf-code" class="mono" maxlength="32" autocomplete="off"></label>
      <div class="align-end"><button class="btn" data-action="save-code">Save code</button></div>
    </div>
  </section>
</div>`;
  }
  return `${menu}${strip}
  <div class="grid two">
  <section class="card span2">
    <h2>Active purchase code</h2>
    ${ac ? `<div class="slip">
        <div class="slip-head"><span>RRA EBM PURCHASE CODE</span><span>${esc(niceTime(ac.generatedAtMs))}</span></div>
        <div class="code-big mono" aria-label="Purchase code">${esc(ac.code)}</div>
        <div id="qr" class="qr" data-code="${esc(ac.code)}" aria-label="QR code for the cashier"></div>
        <dl class="kv"><dt>Supplier</dt><dd>${esc(ac.supplierName || '—')}</dd><dt>Supplier TIN</dt><dd class="mono">${esc(ac.supplierTin || '—')}</dd>
        <dt>Buyer TIN</dt><dd class="mono">${esc(ac.buyerTin || '—')}</dd><dt>Valid</dt><dd>${hours == null ? '—' : `about ${hours} h left`}</dd></dl>
      </div>
      <div class="row wrap">
        <button class="btn primary" data-action="code-status" data-id="${esc(ac.id)}" data-status="USED">Mark used</button>
        <button class="btn ghost" data-action="copy" data-text="${esc(ac.code)}">Copy code</button>
        <button class="btn ghost" data-action="code-status" data-id="${esc(ac.id)}" data-status="EXPIRED">Mark expired</button>
      </div>`
      : `<div class="empty small"><p><b>No active purchase code</b></p>
        <p class="muted">Request a 6-digit RRA purchase code before paying, so the merchant includes your TIN on the EBM invoice.</p>
        <div class="row wrap center"><button class="btn primary" data-action="sub" data-menu="code" data-sub="request">Request new purchase code</button>
        <button class="btn ghost" data-action="sub" data-menu="code" data-sub="request">Paste RRA SMS / enter code</button></div></div>`}
  </section>
</div>`;
}

async function drawQr() {
  const el = $('#qr');
  if (!el) return;
  try {
    const mod = await import(QR_MODULE_URL);
    const qrcode = mod.default || mod.qrcode;
    const qr = qrcode(0, 'M');
    qr.addData(el.dataset.code);
    qr.make();
    const n = qr.getModuleCount();
    let path = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) path += `M${c + 2} ${r + 2}h1v1h-1z`;
    el.innerHTML = `<svg viewBox="0 0 ${n + 4} ${n + 4}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="100%" height="100%" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
  } catch {
    el.innerHTML = '<p class="muted small">QR code unavailable offline.</p>';
  }
}

// ---- claim editor (Verify tab and the Scans sheet)

// Quick Check, EBM & Buyer and More fields (the phone's Verify sub-menus).
const REVIEW_ROWS = [
  [['supplierName', 'Supplier name', 'SUPPLIER_NAME'], ['supplierTin', 'Supplier TIN', 'SUPPLIER_TIN', 'numeric']],
  [['invoiceDate', 'Invoice date', 'INVOICE_DATE', 'date'], ['invoiceTime', 'Time', null]],
  [['taxableAmountA', 'Total A-EX, exempt 0% (RWF)', 'TAXABLE_A', 'money'], ['taxableAmountB', 'Tax Class B net, excl. VAT (RWF)', 'TAXABLE_BASE', 'money']],
  [['vatAmount', 'Total TAX B, 18% on Class B (RWF)', 'VAT_AMOUNT', 'money'], ['totalAmount', 'Total bill (RWF)', 'TOTAL_AMOUNT', 'money']]
];
const DETAIL_ROWS = [
  [['invoiceNumber', 'SDC receipt # (digits/digits)', 'INVOICE_NUMBER'], ['sdcId', 'SDC machine ID', 'SDC_ID']],
  [['goodsDescription', 'Nature of goods (TXT column 4)', 'GOODS_DESCRIPTION'], ['category', 'Category', null, 'category']],
  [['customerName', 'Buyer name', null], ['customerTin', 'Buyer TIN', 'BUYER_TIN', 'numeric']],
  [['rraVerificationCode', 'RRA receipt QR (ddmmyyyy#hhmmss#SDC#receipt#…)', 'QR_CODE'], ['claimPeriod', 'Claim period (YYYY-MM)', null]]
];
const MORE_ROWS = [
  [['taxableAmountC', 'Tax C, zero-rated (RWF)', null, 'money'], ['taxableAmountD', 'Tax D, special (RWF)', null, 'money']],
  [['totalTaxableBase', 'Total taxable base (RWF)', null, 'money'], ['mrcCode', 'MRC code', null]]
];

function fieldInput(c, [key, label, qaKey, kind], qa) {
  const alert = qaKey ? qa.alertFor(qaKey) : null;
  const cls = alert ? (alert.severity === 'CRITICAL' ? 'bad' : 'check') : '';
  const val = c[key] ?? '';
  let input;
  if (kind === 'category') {
    const legacy = val && !core.CATEGORIES.includes(val) ? val : '';
    const suggested = core.normalizeCategory(val, c.supplierName, c.goodsDescription);
    input = `<select data-f="${key}">${legacy ? `<option selected value="${esc(legacy)}">${esc(legacy)} (old category)</option>` : ''}${core.CATEGORIES.map((o) => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    if (legacy) input += `<span class="muted small hint">Standard category: ${esc(suggested)} <button type="button" class="link" data-action="use-category" data-v="${esc(suggested)}">Use it</button></span>`;
  } else if (kind === 'money') {
    input = `<input data-f="${key}" inputmode="decimal" value="${esc(val === 0 ? '' : val)}" placeholder="0" class="mono">`;
  } else if (kind === 'date') {
    input = `<input data-f="${key}" type="date" value="${esc(core.normalizeComparableDate(val) || val)}">`;
  } else if (key === 'goodsDescription') {
    const busy = state.goodsBusy;
    const tip = aiReady() ? `Summarize all items into short generic category keywords with ${aiModeLabel()}` : 'Suggest a short generic category offline (turn on AI in Settings for an AI summary)';
    input = `<span class="with-ai"><input data-f="goodsDescription" value="${esc(val)}" autocomplete="off" placeholder="e.g. Groceries, Office Supplies, Hardware & Paint">
      <button type="button" class="btn small ai-btn" data-action="ai-goods" title="${tip}" aria-label="${tip}" ${busy ? 'disabled' : ''}>${busy ? '<span class="spinner"></span>' : '✦'}</button></span>`;
    const n = (c.items || []).filter((i) => i?.name).length;
    if (!alert && n) input += `<span class="muted small hint">Short generic category for ${n === 1 ? "the 1 item" : `all ${n} items`} · ✦ summarizes again${aiReady() ? ' with AI' : ' offline'}</span>`;
  } else {
    input = `<input data-f="${key}" ${kind === 'numeric' ? 'inputmode="numeric" class="mono"' : ''} value="${esc(val)}" autocomplete="off">`;
  }
  return `<label class="${cls}" data-qa="${qaKey || ''}">${esc(label)}${alert ? ` <span class="qa-tag ${cls}">${esc(alert.shortBadge)}</span>` : ''}${input}</label>`;
}

function qrBadge(qa) {
  const q = qa.parsedQr;
  if (!q) return '';
  return qa.qrVerified
    ? `<div class="qr-badge ok">▣ QR Verified • SDC ${esc(q.sdcId)} • Receipt #${esc(q.sdcReceiptNumber)} • ${esc(q.invoiceDateIso)} ${esc(q.invoiceTime)}</div>`
    : `<div class="qr-badge bad">▣ QR Mismatch • QR encodes #${esc(q.sdcReceiptNumber)} (${esc(q.sdcId)}, ${esc(q.invoiceDateIso)})</div>`;
}

const MONEY_FIX = new Set(['taxable_amount_a', 'taxable_base', 'vat_amount', 'total_amount']);
function fixLabel(a) {
  const v = a.suggestedValue;
  if (MONEY_FIX.has(a.suggestedFieldKey)) { const n = Number(String(v).replace(',', '.')); if (isFinite(n)) return `${rwf(n)} RWF`; }
  return v.length > 28 ? `${v.slice(0, 26)}…` : v;
}

function qaPanel(c) {
  const qa = qaFor(c);
  if (!qa.alerts.length) return `<div class="qa ok"><b>RRA rules QA passed • ${qa.readinessScore}/100 (${qa.passedChecks}/${qa.totalChecks})</b> TINs, SDC receipt #, QR/date, Total A-EX & Tax Class B 18% math all passed.${qrBadge(qa)}</div>`;
  return `<div class="qa ${qa.criticalCount ? 'bad' : 'check'}"><b>RRA rules QA • ${qa.readinessScore}/100 (${qa.alerts.length} to check)</b> · ${qa.criticalCount} to fix, ${qa.doubleCheckCount} to double-check
    <span class="muted small">Offline RRA compliance checks, no AI key needed. Apply a fix or check the highlighted fields.</span>${qrBadge(qa)}
    <ul>${qa.alerts.map((a) => `<li class="${a.severity === 'CRITICAL' ? 'bad' : 'check'}"><b>${esc(core.QA_FIELDS[a.field])}:</b> ${esc(a.message)}${a.suggestedValue && a.suggestedFieldKey
      ? ` <button class="btn small ghost fix-btn" data-action="alert-fix" data-field="${esc(a.field)}">Use ${esc(fixLabel(a))}</button>` : ''}</li>`).join('')}</ul></div>`;
}

/** A-EX + Tax B net + TAX B = total bill, live under the amounts. */
function equationLine(c) {
  const a = Number(c.taxableAmountA) || 0, b = Number(c.taxableAmountB) || 0, v = Number(c.vatAmount) || 0, t = Number(c.totalAmount) || 0;
  const rest = (Number(c.taxableAmountC) || 0) + (Number(c.taxableAmountD) || 0);
  const sum = Math.round((a + b + v + rest) * 100) / 100;
  const ok = t > 0 && Math.abs(sum - t) < 5;
  return `<p class="eq ${ok ? 'ok' : t > 0 ? 'check' : ''}" id="eq-line"><span class="mono">${rwf(a)}</span> A-EX + <span class="mono">${rwf(b)}</span> Tax B net + <span class="mono">${rwf(v)}</span> TAX B = <b class="mono">${rwf(sum)}</b>${t > 0 ? ` · bill ${rwf(t)}${ok ? ' ✓' : ''}` : ''}</p>
    <p class="muted small">Total A-EX is 0% VAT exempt. Total TAX B (18%) applies only to Tax Class B, never to A-EX or the grand total.</p>`;
}

/** The phone's one-tap fixes, shown only when they apply. */
function quickFixes(c, qa) {
  const hints = core.mixedBillHints(c);
  const btn = (action, label, tip = '') => `<button class="btn ghost small" data-action="${action}" ${tip ? `title="${esc(tip)}"` : ''}>${esc(label)}</button>`;
  const tv = qa.tinVerification, m = tv?.matchedEntry;
  const strict = core.sanitizeSdcReceiptNumberPair(c.invoiceNumber);
  const b = [btn('auto18', `Auto 18% B (${rwf(Math.round((Number(c.taxableAmountB) || 0) * 18) / 100)})`)];
  if (hints.splitNetB) b.push(btn('split-aex', 'Split A-EX & B-18%', `A-EX ${rwf(hints.splitExemptA)} + Tax B net ${rwf(hints.splitNetB)}`));
  if (hints.missingExemptA) b.push(btn('fill-aex', `Fill A-EX (${rwf(hints.missingExemptA)})`));
  if (strict && strict !== String(c.invoiceNumber).trim()) b.push(btn('clean-sdc', `Clean SDC # (${strict})`));
  if (tv?.outcome === 'NAME_MISMATCH_FOR_TIN' && m) b.push(`<button class="btn ghost small" data-action="use-db-name">Use DB name: ${esc(m.canonicalName.slice(0, 22))}</button>`);
  if (tv?.outcome === 'TIN_MISMATCH_FOR_NAME' && m) b.push(`<button class="btn ghost small" data-action="use-db-tin">Use DB TIN: ${esc(m.tin)}</button>`);
  if (tv?.outcome === 'VERIFIED_MATCH') return { html: b.join(''), tinNote: `<p class="muted small">✓ ${esc(tv.message)}</p>` };
  return { html: b.join(''), tinNote: '' };
}

function editorHtml(ed) {
  const c = ed.draft;
  const qa = qaFor(c);
  const original = claimById(ed.id);
  const changedElsewhere = original && ed.baseUpdatedAt && original.updatedAtMs && original.updatedAtMs !== ed.baseUpdatedAt && !ed.savingSelf;
  // On the Verify tab the sub-menu picks the part; in the Scans pop-up everything is shown.
  const part = ed.where === 'verify' ? state.sub.verify : 'all';
  const show = (name) => part === 'all' || part === name;
  const rows = (list) => list.map((row) => `<div class="fields two">${row.map((f) => fieldInput(c, f, qa)).join('')}</div>`).join('');
  const fixes = quickFixes(c, qa);
  return `<div class="editor" data-editor="${esc(ed.id)}">
    <div class="editor-photo">${photoPane(c)}</div>
    <div class="editor-form">
      <div class="row between wrap"><div>${stageBadge(c)} <span class="muted small mono">${esc(c.claimId)}</span>
        ${c.syncStatus === 'SYNCED' ? '<span class="badge muted">In Sheets</span>' : ''}</div>
        <span class="muted small">${esc(c.sourceType)} · captured ${esc(niceTime(c.localCreatedAtMs))}</span></div>
      ${changedElsewhere ? `<div class="notice warn">This claim changed on another device since you opened it. <button class="link" data-action="reload-editor">Load the latest</button> or save to overwrite.</div>` : ''}
      <div id="qa-box">${qaPanel(c)}</div>
      ${show('review') ? `${rows(REVIEW_ROWS)}<div id="eq-box">${equationLine(c)}</div>${fixes.tinNote}
        <div class="row wrap tight" id="fix-box">${fixes.html}<button class="btn ghost small" data-action="clean-tin">Clean TINs</button></div>` : ''}
      ${show('details') ? `${rows(DETAIL_ROWS)}
        <div class="row wrap tight"><button class="btn ghost small" data-action="use-profile-buyer">Use my buyer TIN</button></div>
        <details class="more" ${part === 'details' ? 'open' : ''}><summary>More fields</summary>${rows(MORE_ROWS)}
        ${c.items?.length ? `<p class="muted small">${c.items.length} line item(s) from the scan: ${esc(c.items.map((i) => i.name).filter(Boolean).slice(0, 6).join(', '))}</p>` : ''}</details>` : ''}
      <div class="row wrap actions">
        ${c.reportedToRra ? '' : `<button class="btn primary" data-action="approve">${c.verified ? 'Save changes' : (state.profile.sheetsUrl && state.profile.autoSync ? 'Approve and sync' : 'Approve and save')}</button>`}
        ${!c.verified && !c.reportedToRra ? '<button class="btn" data-action="save-draft">Save draft</button>' : ''}
        ${c.verified ? `<button class="btn" data-action="toggle-reported" data-id="${esc(ed.id)}">${c.reportedToRra ? 'Move back to Recorded' : 'Mark reported to RRA'}</button>` : ''}
        ${c.verified ? `<button class="btn ghost" data-action="move-back-verify" data-id="${esc(ed.id)}">Move back to Verify</button>` : ''}
        ${state.profile.sheetsUrl ? `<button class="btn ghost" data-action="sync-one" data-id="${esc(ed.id)}">Send to Sheets</button>` : ''}
        <button class="btn ghost danger-text" data-action="delete-claim" data-id="${esc(ed.id)}">Delete</button>
      </div>
      ${show('ai_audit') ? qaCardHtml('scan') : ''}
    </div></div>`;
}

function openEditor(id, where) {
  const c = claimById(id);
  if (!c) return;
  if (state.qa.scan && state.qa.scan.claimId !== id) state.qa.scan = null;
  state.editor = { id, draft: { ...c, items: [...(c.items || [])] }, dirty: false, baseUpdatedAt: c.updatedAtMs || 0, where };
}

function parseMoney(raw) {
  let t = String(raw ?? '').trim().replace(/\s/g, '');
  if (/^\d+,\d{1,2}$/.test(t)) t = t.replace(',', '.');
  else t = t.replace(/,/g, '');
  const n = Number(t);
  return isFinite(n) && n > 0 ? n : 0;
}

function readEditorInput(el) {
  const key = el.dataset.f;
  const d = state.editor.draft;
  let v = el.value;
  if (['taxableAmountA', 'taxableAmountB', 'taxableAmountC', 'taxableAmountD', 'totalTaxableBase', 'vatAmount', 'totalAmount'].includes(key)) {
    v = parseMoney(v);
  }
  if (key === 'invoiceDate' && v) d.claimPeriod = core.derivePeriodFromInvoiceDate(v, d.claimPeriod);
  d[key] = v;
  state.editor.dirty = true;
}

function editorRoot() {
  return $('dialog.modal[open]') || document;
}

function refreshQa() {
  const root = editorRoot();
  const box = $('#qa-box', root);
  if (!box || !state.editor) return;
  box.innerHTML = qaPanel(state.editor.draft);
  const eq = $('#eq-box', root);
  if (eq) eq.innerHTML = equationLine(state.editor.draft);
  const qa = qaFor(state.editor.draft);
  const fix = $('#fix-box', root);
  if (fix) fix.innerHTML = `${quickFixes(state.editor.draft, qa).html}<button class="btn ghost small" data-action="clean-tin">Clean TINs</button>`;
  $$('[data-qa]', root).forEach((label) => {
    const key = label.dataset.qa;
    if (!key) return;
    const a = qa.alertFor(key);
    label.classList.toggle('bad', a?.severity === 'CRITICAL');
    label.classList.toggle('check', a?.severity === 'DOUBLE_CHECK');
    const tag = label.querySelector('.qa-tag');
    if (a && tag) tag.textContent = a.shortBadge;
    else if (a && !tag) label.firstChild.after(Object.assign(document.createElement('span'), { className: `qa-tag ${a.severity === 'CRITICAL' ? 'bad' : 'check'}`, textContent: a.shortBadge }));
    else if (!a && tag) tag.remove();
  });
}

function rerenderEditorInPlace() {
  const host = $('[data-editor]', editorRoot());
  if (!host || !state.editor) return render();
  const parent = host.parentElement;
  host.outerHTML = editorHtml(state.editor);
  hydratePhotos(parent || document);
}

// ---- Verify tab

function renderVerify() {
  const pend = pendingClaims();
  if (!state.verifyId || !pend.some((c) => c.id === state.verifyId)) {
    if (state.editor?.where === 'verify' && state.editor.dirty && claimById(state.editor.id)) state.verifyId = state.editor.id;
    else state.verifyId = pend[0]?.id || null;
  }
  if (state.verifyId && (!state.editor || state.editor.id !== state.verifyId || state.editor.where !== 'verify')) openEditor(state.verifyId, 'verify');
  const clean = pend.filter((c) => !qaFor(c).needsAttention);
  const verifiedCount = state.claims.filter((c) => c.verified).length;
  const menu = subMenu('verify', { ai_audit: state.verifyId && state.editor ? qaFor(state.editor.draft).alerts.length : 0 });
  const idx = pend.findIndex((c) => c.id === state.verifyId);
  const dl = core.computeRraFilingDeadline();
  const ready = state.claims.filter((c) => c.verified && !c.reportedToRra).length;
  const banner = dl.daysRemaining <= 7 && (pend.length || ready)
    ? `<div class="notice ${dl.urgency === 'CALM' || dl.urgency === 'SOON' ? '' : 'warn'} deadline-note"><b>${esc(t('deadline'))}:</b> ${esc(dl.urgency === 'DUE_TODAY' ? t('dueToday', dl.filingPeriod) : t('daysLeft', dl.daysRemaining, dl.dueDateLabel))}
      · ${pend.length} to review · ${ready} ready to file <button class="link" data-action="goto" data-tab="file" data-menu="file" data-sub="export">File</button></div>` : '';
  return `${menu}${banner}<div class="verify">
    <aside class="card queue">
      <div class="row between"><h2>To review <span class="muted">(${pend.length})</span></h2>${pend.length > 1 && idx >= 0 ? `<span class="muted small">${idx + 1} / ${pend.length}</span>` : ''}</div>
      <div class="row wrap tight"><button class="btn small" data-action="new-claim">New manual claim</button>
        ${clean.length ? `<button class="btn small primary" data-action="verify-clean">Approve ${clean.length} clean</button>` : ''}</div>
      ${pend.length ? `<ul class="list">${pend.map((c) => {
        const qa = qaFor(c);
        return `<li><button class="queue-item ${c.id === state.verifyId ? 'on' : ''}" data-action="select-verify" data-id="${esc(c.id)}">
          <span class="strong">${esc(c.supplierName || 'Unnamed supplier')}</span>
          <span class="muted small">${niceDate(c.invoiceDate)} · ${rwf(c.totalAmount)} RWF</span>
          <span class="qa-mini ${qa.criticalCount ? 'bad' : qa.doubleCheckCount ? 'check' : 'ok'}">${qa.criticalCount ? `${qa.criticalCount} to fix` : qa.doubleCheckCount ? `${qa.doubleCheckCount} to double-check` : 'Clean'}</span>
        </button></li>`;
      }).join('')}</ul>` : ''}
    </aside>
    <section class="card">
      ${state.verifyId && state.editor ? editorHtml(state.editor)
        : `<div class="empty"><p><b>${verifiedCount ? 'All scans approved!' : 'No receipts waiting to verify'}</b></p>
          <p class="muted">${verifiedCount ? `Every receipt has moved to your Verified list (${verifiedCount} verified). Open Verified to review them or file them to RRA.` : 'Receipts you scan on the phone land here for checking. You can also add one by hand.'}</p>
          <div class="row wrap center">${verifiedCount ? `<button class="btn primary" data-action="goto" data-tab="verified">Open Verified list (${verifiedCount})</button>` : ''}
          <button class="btn ${verifiedCount ? 'ghost' : 'primary'}" data-action="new-claim">New manual claim</button></div></div>`}
    </section></div>`;
}

// ---- Verified tab (the phone's Verified List): approved receipts, ready to file or reported

function verifiedLists() {
  const v = state.verified;
  const q = v.q.trim().toLowerCase();
  const all = state.claims.filter((c) => c.verified && (v.period === 'ALL' || c.claimPeriod === v.period));
  const ready = all.filter((c) => !c.reportedToRra), reported = all.filter((c) => c.reportedToRra);
  const base = { ready, reported, all_verified: all }[state.sub.verified] || ready;
  const list = (!q ? base : base.filter((c) => [c.supplierName, c.supplierTin, c.invoiceNumber, c.sdcId, c.goodsDescription].some((x) => String(x || '').toLowerCase().includes(q))))
    .slice().sort((a, b) => (b.id === v.justApproved) - (a.id === v.justApproved));
  return { all, ready, reported, list };
}

function renderVerified() {
  const v = state.verified;
  const { all, ready, reported, list } = verifiedLists();
  const sub = state.sub.verified;
  const pending = pendingClaims().length;
  const vat = list.reduce((t, c) => t + (Number(c.vatAmount) || 0), 0);
  const base = list.reduce((t, c) => t + (Number(c.totalTaxableBase) || 0), 0);
  const just = v.justApproved && state.claims.find((c) => c.id === v.justApproved && c.verified);
  const hero = { ready: 'Verified · ready to file', reported: 'Verified · filed to RRA', all_verified: 'All verified invoices' }[sub];
  const periodSel = `<label>Period<select data-action-change="verified-period">${['ALL', ...[...new Set(state.claims.filter((c) => c.verified).map((c) => c.claimPeriod).filter(Boolean))].sort().reverse()].map((p) => `<option value="${p}" ${p === v.period ? 'selected' : ''}>${esc(periodLabel(p))}</option>`).join('')}</select></label>`;
  const emptyText = v.q.trim() ? ['No matching verified invoices', 'Try a different supplier name or TIN, or switch to all periods.']
    : sub === 'reported' ? ['No reported invoices yet', 'Once you export and mark your verified invoices as reported to RRA, they appear here.']
      : pending ? ['No verified invoices yet', `You have ${pending} scanned receipt(s) waiting in Verify. Approve them to move them into your Verified list.`]
        : ['No verified invoices yet', 'Scan an EBM receipt on the phone and approve it in Verify. It moves here, ready to file.'];
  return `${subMenu('verified', { ready: ready.length, reported: reported.length, all_verified: all.length })}
  ${just ? `<div class="notice ok-note"><span><b>Moved to Verified list.</b> ${esc(just.supplierName || 'Invoice')} · ${rwf(just.vatAmount)} RWF VAT</span>
    <span class="row tight">${pending ? `<button class="btn small" data-action="goto" data-tab="verify">Review next pending scan (${pending} left)</button>` : ''}<button class="link" data-action="dismiss-approved">Dismiss</button></span></div>` : ''}
  <section class="card">
    <div class="hero-card"><div class="row between"><span class="hero-label">${esc(hero)}</span><span class="pill">${ready.length} ready</span></div>
      <div class="hero-big">${rwf(vat)}<small>RWF</small></div>
      <div class="hero-foot">${list.length} verified · Base ${rwf(base)} RWF · 18% input VAT</div></div>
    <div class="row wrap">
      <button class="btn primary" data-action="goto" data-tab="file" data-menu="file" data-sub="export">File .txt to RRA</button>
      <button class="btn" data-action="goto" data-tab="verify">${pending ? `Verify (${pending})` : 'Verify'}</button>
      <button class="btn ghost" data-action="goto" data-tab="scans" data-menu="scans" data-sub="ai_qa">All scans &amp; AI audit</button>
    </div>
    <div class="fields two filters">${periodSel}
      <label>Search<input id="verified-q" type="search" value="${esc(v.q)}" placeholder="Verified merchant, TIN or receipt #"></label></div>
    <div id="verified-list">${list.length ? `<ul class="rows">${list.map((c) => `<li><button class="row-btn" data-action="open-claim" data-id="${esc(c.id)}">
        <span class="r-main"><span class="strong">${esc(c.supplierName || 'Unnamed supplier')}${c.id === v.justApproved ? ' <span class="badge ok">Just approved</span>' : ''}</span>
          <span class="muted small">${niceDate(c.invoiceDate)} · ${esc(core.formatRraEbmInvoiceNumber(c.invoiceNumber, c.sdcId) || 'no EBM number')}</span></span>
        <span class="r-num"><span class="mono strong">${rwf(c.totalAmount)}</span><span class="muted small mono">VAT ${rwf(c.vatAmount)}</span></span>
        <span class="r-tags">${stageBadge(c)}${c.photoFileId ? '<span class="badge muted">Photo</span>' : ''}</span></button></li>`).join('')}</ul>`
      : `<div class="empty small"><p><b>${emptyText[0]}</b></p><p class="muted">${emptyText[1]}</p>
        ${pending && !v.q.trim() && sub !== 'reported' ? `<button class="btn primary" data-action="goto" data-tab="verify">Verify scans (${pending})</button>` : ''}</div>`}</div>
  </section>`;
}

// ---- Scans tab

function renderScans() {
  const base = state.claims.filter((c) => state.scans.period === 'ALL' || c.claimPeriod === state.scans.period);
  const k = counts(base);
  const shown = filteredScans();
  const menu = subMenu('scans', { claims: k.all });
  const periodSelect = `<label>Period<select data-action-change="scan-period">${['ALL', ...periods()].map((p) => `<option value="${p}" ${p === state.scans.period ? 'selected' : ''}>${esc(periodLabel(p))}</option>`).join('')}</select></label>`;
  const chips = [['ALL', 'All', k.all], ['PENDING_REVIEW', 'Scanned', k.pending], ['RECORDED', 'Recorded', k.recorded], ['REPORTED', 'Reported', k.reported]];
  const stageSeg = `<div class="seg" role="tablist">${chips.map(([key, label, n]) => `<button role="tab" aria-selected="${state.scans.stage === key}" data-action="stage" data-stage="${key}">${label} <i>${n}</i></button>`).join('')}</div>`;
  const filters = `${stageSeg}<div class="fields two filters">${periodSelect}
      <label>Search<input id="scan-q" type="search" value="${esc(state.scans.q)}" placeholder="Supplier, TIN, invoice, goods…"></label></div>`;
  if (state.sub.scans === 'ai_qa') {
    return `${menu}<section class="card"><h2>Batch QA audit</h2>
      <p class="muted small">Offline RRA batch rules (duplicates, near-duplicates, supplier-name drift, QR and Tax Class B math) and an optional AI list review. Pick the receipts with the stage, period and search below.</p>
      ${filters}
      <div class="tiles"><div><span>In selection</span><b>${shown.length}</b></div><div><span>Input VAT</span><b class="mono">${rwf(shown.reduce((t, c) => t + (Number(c.vatAmount) || 0), 0))}</b></div>
        <div><span>QR verified</span><b>${shown.filter((c) => core.parseRraQr(c.rraVerificationCode)).length}</b></div></div>
      ${qaCardHtml('scans')}</section>`;
  }
  const hidden = state.claims.length - base.length;
  return `${menu}<section class="card">
    <div class="row between wrap"><h2>Bulk stage tag</h2>
      <div class="row tight"><button class="btn small" data-action="new-claim">New claim</button>
      <button class="btn small ${state.scans.selecting ? 'primary' : 'ghost'}" data-action="toggle-select">${state.scans.selecting ? 'Done' : 'Select'}</button></div></div>
    <p class="muted small">Select receipts to approve, tag as reported to RRA, untag, send to Sheets or delete. Tagging by period or date range is on File, Export.</p>
    ${filters}
    ${hidden > 0 && state.scans.period !== 'ALL' ? `<p class="notice">${hidden} receipt(s) from other months are hidden by the period filter. <button class="link" data-action="scan-period-all">Show all months</button></p>` : ''}
    ${state.scans.selecting ? bulkBar() : ''}
    <div id="scan-list">${scanList()}</div>
  </section>`;
}

function bulkBar() {
  const n = state.scans.selected.size;
  return `<div class="bulk" role="region" aria-label="Bulk actions"><span><b>${n}</b> selected</span>
    <button class="btn small ghost" data-action="select-all">Select all shown</button>
    <button class="btn small" data-action="bulk-verify" ${n ? '' : 'disabled'}>Approve</button>
    <button class="btn small" data-action="bulk-report" ${n ? '' : 'disabled'}>Mark reported</button>
    <button class="btn small" data-action="bulk-unreport" ${n ? '' : 'disabled'}>Unreport</button>
    ${state.profile.sheetsUrl ? `<button class="btn small" data-action="bulk-sync" ${n ? '' : 'disabled'}>Send to Sheets</button>` : ''}
    <button class="btn small danger" data-action="bulk-delete" ${n ? '' : 'disabled'}>Delete</button></div>`;
}

function scanList() {
  const list = filteredScans();
  if (!list.length) return `<div class="empty small"><p class="muted">${state.claims.length ? 'No receipts match these filters.' : 'No receipts yet. Scan one with the phone app and it appears here.'}</p></div>`;
  return `<ul class="rows">${list.map((c) => `<li>
    ${state.scans.selecting ? `<label class="check-cell"><input type="checkbox" data-action-change="select-claim" data-id="${esc(c.id)}" ${state.scans.selected.has(c.id) ? 'checked' : ''} aria-label="Select ${esc(c.supplierName)}"></label>` : ''}
    <button class="row-btn" data-action="open-claim" data-id="${esc(c.id)}">
      <span class="r-main"><span class="strong">${esc(c.supplierName || 'Unnamed supplier')}</span>
        <span class="muted small">${niceDate(c.invoiceDate)} · ${esc(core.formatRraEbmInvoiceNumber(c.invoiceNumber, c.sdcId) || 'no EBM number')}</span></span>
      <span class="r-num"><span class="mono strong">${rwf(c.totalAmount)}</span><span class="muted small mono">VAT ${rwf(c.vatAmount)}</span></span>
      <span class="r-tags">${stageBadge(c)}${c.photoFileId ? '<span class="badge muted" title="Photo in Drive or Dropbox">Photo</span>' : ''}${c.syncStatus === 'FAILED' ? '<span class="badge bad">Sheets failed</span>' : ''}</span>
    </button></li>`).join('')}</ul>`;
}

// ---- Insights tab (the phone's Claims & Insights: Browse & Sort, Plots & Stats, Trend Analysis)

function insightsScope() {
  const cr = state.insights;
  const sup = cr.supplierKey ? ins.distinctSuppliers(state.claims).find((x) => x.key === cr.supplierKey)?.displayName : null;
  return ins.describeScope(cr, sup);
}
function insightsClaims() { return ins.filterAndSort(state.claims, state.insights); }
function saveInsights() { const { filtersOpen, ...rest } = state.insights; LS.set('insightsCriteria', rest); }

function insightsFilters() {
  const cr = state.insights;
  const n = ins.activeFilterCount(cr);
  const sups = ins.distinctSuppliers(state.claims);
  const cats = ins.distinctCategories(state.claims);
  const chip = (group, val, label) => `<button role="tab" aria-selected="${cr[group] === val}" data-action="ins-set" data-k="${group}" data-v="${val}">${esc(label)}</button>`;
  return `<section class="card ins-filters">
    <div class="fields two filters">
      <label>Search<input id="ins-q" type="search" value="${esc(cr.searchQuery)}" placeholder="Search supplier, TIN, receipt #, goods, category"></label>
      <label>Sort<select data-action-change="ins-sort">${Object.entries(ins.SORT_OPTIONS).map(([k, [label]]) => `<option value="${k}" ${k === cr.sortBy ? 'selected' : ''}>${esc(label)}</option>`).join('')}</select></label>
    </div>
    <div class="seg" role="tablist" aria-label="Verification">${Object.entries(ins.VERIFICATION_FILTERS).map(([k, l]) => chip('verificationFilter', k, l)).join('')}</div>
    <details class="more" ${cr.filtersOpen ? 'open' : ''} data-action-toggle="ins-filters"><summary>More filters${n ? ` (${n} active)` : ''}</summary>
      <div class="fields two">
        <label>Supplier<select data-action-change="ins-supplier"><option value="">All suppliers</option>${sups.map((x) => `<option value="${esc(x.key)}" ${x.key === cr.supplierKey ? 'selected' : ''}>${esc(x.displayName)} (${x.claimCount})</option>`).join('')}</select></label>
        <label>Category<select data-action-change="ins-category"><option value="">All categories</option>${cats.map((x) => `<option ${x === cr.category ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
      </div>
      <div class="seg wrap" role="tablist" aria-label="Time range">${Object.entries(ins.TIME_RANGES).map(([k, l]) => chip('timeRange', k, l)).join('')}</div>
      <div class="fields two">
        <label>Min RWF<input id="ins-min" inputmode="numeric" value="${cr.minAmountRwf ?? ''}" placeholder="0"></label>
        <label>Max RWF<input id="ins-max" inputmode="numeric" value="${cr.maxAmountRwf ?? ''}" placeholder="No limit"></label>
      </div>
    </details>
    <p class="muted small ins-scope">${esc(insightsScope())}${n ? ` · <button class="link" data-action="ins-reset">Reset all filters</button>` : ''}</p>
  </section>`;
}

const ACCENT_FMT = (n) => rwf(Math.round(n));
function barRows(rows, { action, valueLabel, max }) {
  const top = max || Math.max(1, ...rows.map((r) => r.value));
  return `<ul class="hbars">${rows.map((r) => `<li><button class="hbar" ${action ? `data-action="${action}" data-v="${esc(r.key)}"` : 'tabindex="-1"'} title="${esc(`${r.label}: ${valueLabel(r)}`)}">
    <span class="hbar-label"><span class="strong">${esc(r.label)}</span><span class="muted small">${esc(r.sub || '')}</span></span>
    <span class="hbar-track"><span class="hbar-fill" style="width:${r.value > 0 ? Math.max(1, (r.value / top) * 100).toFixed(1) : 0}%"></span></span>
    <span class="hbar-val mono small">${esc(valueLabel(r))}</span></button></li>`).join('')}</ul>`;
}
function colChart(points, { value, label, fmt, caption }) {
  const top = Math.max(1, ...points.map(value));
  return `<figure class="cols" aria-label="${esc(caption)}"><div class="cols-plot">${points.map((pt) => `<div class="col" title="${esc(`${label(pt)}: ${fmt(value(pt))}`)}">
      <span class="col-val mono">${value(pt) > 0 ? esc(fmt(value(pt))) : ''}</span><span class="col-bar" style="height:${Math.max(value(pt) > 0 ? 2 : 0, (value(pt) / top) * 100).toFixed(1)}%"></span></div>`).join('')}</div>
    <div class="cols-axis">${points.map((pt) => `<span>${esc(label(pt))}</span>`).join('')}</div></figure>`;
}
const compact = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(Math.round(n)));

function insightsBrowse(list) {
  const a = ins.computeAnalytics(list);
  return `<section class="card">
    <div class="tiles">
      <div><span>Matched</span><b>${a.totalClaims}</b></div>
      <div><span>Gross spend</span><b class="mono">${rwf(a.totalSpendRwf)}</b></div>
      <div><span>18% input VAT</span><b class="mono">${rwf(a.totalVatRwf)}</b></div>
      <div><span>Verified</span><b>${a.reportedCount + a.verifiedReadyCount}</b></div>
      <div><span>Unverified</span><b>${a.unverifiedCount}</b></div>
    </div>
    ${list.length ? `<ul class="rows">${list.slice(0, 300).map((c) => `<li><button class="row-btn" data-action="open-claim" data-id="${esc(c.id)}">
      <span class="r-main"><span class="strong">${esc(c.supplierName || 'Unnamed supplier')}</span>
        <span class="muted small">${niceDate(c.invoiceDate)} · ${esc(ins.categoryOf(c))}${c.goodsDescription ? ` · ${esc(c.goodsDescription)}` : ''}</span></span>
      <span class="r-num"><span class="mono strong">${rwf(c.totalAmount)}</span><span class="muted small mono">VAT ${rwf(c.vatAmount)}</span></span>
      <span class="r-tags">${stageBadge(c)}${core.parseRraQr(c.rraVerificationCode) ? '<span class="badge muted">QR</span>' : ''}</span></button></li>`).join('')}</ul>
      ${list.length > 300 ? `<p class="muted small">Showing the first 300 of ${list.length}. Narrow the filters to see the rest.</p>` : ''}`
      : `<div class="empty small"><p><b>${state.claims.length ? 'No claims match these filters' : 'No claims yet'}</b></p><p class="muted">${state.claims.length ? 'Reset or loosen the filters above.' : 'Receipts you scan on the phone appear here.'}</p>
        ${ins.activeFilterCount(state.insights) ? '<button class="btn" data-action="ins-reset">Reset all filters</button>' : ''}</div>`}
  </section>`;
}

function insightsPlots(list) {
  const a = ins.computeAnalytics(list);
  if (!list.length) return `<section class="card"><div class="empty small"><p><b>No claims to plot</b></p><p class="muted">Reset the filters or scan receipts on the phone.</p></div></section>`;
  const seg = [['Reported to RRA', a.reportedCount, 's1'], ['Verified • Ready', a.verifiedReadyCount, 's2'], ['Unverified Pending', a.unverifiedCount, 's3']];
  return `<div class="grid two">
  <section class="card span2">
    <div class="tiles">
      <div><span>Gross spend</span><b class="mono">${rwf(a.totalSpendRwf)}</b></div>
      <div><span>18% input VAT</span><b class="mono">${rwf(a.totalVatRwf)}</b></div>
      <div><span>Average receipt</span><b class="mono">${rwf(Math.round(a.averageReceiptRwf))}</b></div>
      <div><span>Effective VAT</span><b>${a.effectiveVatRatePercent.toFixed(1)}%</b></div>
    </div>
  </section>
  <section class="card">
    <h2>Monthly spend</h2><p class="muted small">Gross purchases by billing month (RWF, last 6 months)</p>
    ${colChart(a.monthlySeries, { value: (m) => m.totalSpendRwf, label: (m) => m.shortLabel, fmt: compact, caption: 'Monthly gross spend' })}
  </section>
  <section class="card">
    <h2>Monthly 18% VAT</h2><p class="muted small">Recoverable input VAT by billing month (RWF)</p>
    ${colChart(a.monthlySeries, { value: (m) => m.totalVatRwf, label: (m) => m.shortLabel, fmt: compact, caption: 'Monthly input VAT' })}
  </section>
  <section class="card span2">
    <h2>Verification & filing breakdown</h2><p class="muted small">${Math.round(a.verificationCompletionPercent)}% verified · ratio of reported, verified-ready and unverified claims</p>
    <div class="stackbar" role="img" aria-label="${esc(seg.map(([l, n]) => `${l} ${n}`).join(', '))}">${seg.filter(([, n]) => n > 0).map(([l, n, cls]) => `<span class="${cls}" style="flex:${n}" title="${esc(`${l}: ${n}`)}"></span>`).join('')}</div>
    <ul class="legend">${seg.map(([l, n, cls]) => `<li><i class="${cls}"></i>${esc(l)} <b>${n}</b></li>`).join('')}</ul>
  </section>
  <section class="card">
    <h2>Purchase categories</h2><p class="muted small">Tap a category to filter and inspect its claims</p>
    ${barRows(a.categoryBreakdown.map((c) => ({ key: c.category, label: c.category, sub: `${c.claimCount} claim(s) · VAT ${rwf(c.totalVatRwf)}`, value: c.totalSpendRwf, share: c.sharePercent })), { action: 'ins-pick-category', valueLabel: (r) => `${Math.round(r.share)}%` })}
  </section>
  <section class="card">
    <h2>Top suppliers by spend</h2><p class="muted small">Tap a supplier to see its verified and unverified claims</p>
    ${barRows(a.topSuppliers.slice(0, 8).map((x) => ({ key: x.key, label: x.supplierName, sub: `${x.claimCount} claim(s)${x.unverifiedCount ? ` · ${x.unverifiedCount} unverified` : ''}`, value: x.totalSpendRwf, share: x.sharePercent })), { action: 'ins-pick-supplier', valueLabel: (r) => `${Math.round(r.share)}%` })}
  </section>
  <section class="card">
    <h2>Purchase rhythm by weekday</h2><p class="muted small">Receipts issued Monday to Sunday (count)</p>
    ${colChart(a.weekdayActivity, { value: (d) => d.claimCount, label: (d) => d.shortLabel, fmt: (n) => String(n), caption: 'Receipts by weekday' })}
  </section>
  <section class="card">
    <h2>Receipt amount distribution</h2><p class="muted small">Invoice count by ticket size (RWF)</p>
    ${barRows(a.amountBuckets.map((b) => ({ key: b.label, label: b.label, sub: `${rwf(b.totalSpendRwf)} RWF`, value: b.claimCount })), { valueLabel: (r) => `${r.value}` })}
  </section>
  <details class="card span2 more"><summary>Monthly figures as a table</summary>
    <table class="ins-table"><thead><tr><th>Month</th><th>Claims</th><th>Verified</th><th>Spend (RWF)</th><th>VAT (RWF)</th></tr></thead>
    <tbody>${a.monthlySeries.map((m) => `<tr><td>${esc(m.period)}</td><td>${m.claimCount}</td><td>${m.verifiedCount}</td><td class="mono">${rwf(m.totalSpendRwf)}</td><td class="mono">${rwf(m.totalVatRwf)}</td></tr>`).join('')}</tbody></table>
  </details>
</div>`;
}

const KIND_BADGE = { GROWTH: 'info', CONCENTRATION: 'muted', EFFICIENCY: 'ok', RISK: 'bad', OPPORTUNITY: 'check' };
function trendBody(r) {
  const fmtPct = (x) => (x == null ? '—' : `${x >= 0 ? '+' : ''}${Math.round(x)}%`);
  return `<h2>${esc(r.headline)}</h2>
    <p>${esc(r.executiveSummary)}</p>
    <p class="muted small">${esc(r.engineLabel)} · ${r.analyzedCount} claim(s) · ${esc(r.scopeDescription)}</p>
    <div class="tiles">
      <div><span>MoM trajectory</span><b>${fmtPct(r.monthOverMonthSpendPct)}</b></div>
      <div><span>Top vendor share</span><b>${Math.round(r.topSupplierSharePct)}%</b></div>
      <div><span>Avg receipt</span><b class="mono">${rwf(Math.round(r.averageReceiptRwf))}</b></div>
      <div><span>Median receipt</span><b class="mono">${rwf(Math.round(r.medianReceiptRwf))}</b></div>
      <div><span>Effective VAT</span><b>${r.effectiveVatRatePercent.toFixed(1)}%</b></div>
      <div><span>Unverified VAT</span><b class="mono">${rwf(r.unverifiedVatPendingRwf)}</b></div>
    </div>
    ${r.highlights.length ? `<h3 class="sub-h">Key purchase insights</h3><ul class="list">${r.highlights.map((h) => `<li class="item"><div class="item-main">
      <div><span class="badge ${KIND_BADGE[h.kind] || 'muted'}">${esc(ins.TREND_KINDS[h.kind] || h.kind)}</span>${h.metricBadge ? ` <span class="ai-chip">${esc(h.metricBadge)}</span>` : ''}</div>
      <span class="strong">${esc(h.title)}</span><div class="small">${esc(h.detail)}</div></div></li>`).join('')}</ul>` : ''}
    ${r.recommendations.length ? `<h3 class="sub-h">Recommended actions</h3><ol class="steps">${r.recommendations.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}`;
}

function insightsTrends(list) {
  const scope = insightsScope();
  const r = ins.buildOfflineTrendReport(list, scope);
  const st = state.trend && state.trend.scope === scope ? state.trend : null;
  const fmtPct = (x) => (x == null ? 'new' : `${x >= 0 ? '+' : ''}${Math.round(x)}%`);
  return `<div class="grid two">
  <section class="card span2">${trendBody(r)}</section>
  ${list.length ? `<section class="card">
    <h3>Category spend momentum</h3><p class="muted small">Latest month against the month before</p>
    <ul class="list">${r.categoryMomentum.map((m) => `<li class="item"><div class="item-main"><span class="strong">${esc(m.category)}</span>
      <div class="muted small">${m.claimCount} claim(s) · ${Math.round(m.sharePercent)}% of spend</div></div><span class="mono small">${rwf(m.latestSpendRwf)} · ${fmtPct(m.deltaPercent)}</span></li>`).join('')}</ul>
  </section>
  <section class="card">
    <h3>Vendor frequency & ticket size</h3><p class="muted small">${Math.round(r.repeatSupplierRatioPct)}% of claims are from repeat vendors · busiest day ${esc(r.peakWeekday)}</p>
    <ul class="list">${r.supplierFrequency.map((x) => `<li class="item"><div class="item-main"><span class="strong">${esc(x.supplierName)}</span>
      <div class="muted small">${x.claimCount} receipt(s) · avg ${rwf(Math.round(x.averageReceiptRwf))} RWF${x.isRepeatVendor ? ' · repeat vendor' : ''}</div></div><span class="mono small">${Math.round(x.sharePercent)}%</span></li>`).join('')}</ul>
  </section>
  <section class="card span2">
    <h3>Statistical outliers & audit flags</h3>
    ${r.anomalyFlags.length ? `<ul class="list">${r.anomalyFlags.map((f) => `<li class="item"><div class="item-main"><span class="strong">${esc(f.title)}</span><div class="small">${esc(f.detail)}</div></div><span class="badge check">${esc(f.badge)}</span></li>`).join('')}</ul>`
      : '<p class="muted small">No statistical outliers, same-day duplicate bills, or low-VAT anomalies detected.</p>'}
  </section>` : ''}
  <section class="card span2 ai">
    <div class="row between wrap"><h3><span aria-hidden="true">✦</span> Optional AI additional analysis</h3>
      <button class="btn small ${st?.status === 'ok' ? '' : 'primary'}" data-action="trend-ai" ${st?.status === 'loading' || !list.length ? 'disabled' : ''}>${st?.status === 'ok' ? 'Run again' : aiReady() ? `Ask ${esc(aiModeLabel())}` : 'Set up AI'}</button></div>
    ${!st ? `<p class="muted small">${aiReady() ? `Sends the figures above for these ${list.length} claim(s) (up to 25 recent invoices) to ${esc(aiModeLabel())} for extra commentary.` : 'The statistics above need no AI. Turn on AI in Settings for an extra AI deep-dive.'}</p>`
      : st.status === 'loading' ? '<div class="ai-loading"><span class="spinner"></span><b>Generating additional AI insights…</b></div>'
        : st.status === 'error' ? `<div class="notice warn">${esc(st.error)}${st.missingKey ? ' <button class="link" data-action="qa-settings">Open AI settings</button>' : ''}</div>`
          : `<h3 class="sub-h">AI deep-dive observations</h3>${trendBody(st.report)}`}
  </section>
</div>`;
}

function renderInsights() {
  const list = insightsClaims();
  const sub = state.sub.insights;
  const menu = subMenu('insights', { browse: list.length });
  const body = sub === 'plots' ? insightsPlots(list) : sub === 'trends' ? insightsTrends(list) : insightsBrowse(list);
  return `${menu}${insightsFilters()}${body}`;
}

// ---- File tab

function renderFile() {
  const f = state.file;
  const sub = state.sub.file;
  const menu = subMenu('file', { validate: state.imp?.parsed?.stats?.totalDataRows || 0 });
  if (sub === 'validate') return `${menu}<div class="grid two">${renderImport()}</div>`;
  if (sub === 'sheets') return `${menu}<div class="grid two">${sheetsCard()}</div>`;
  const dl = core.computeRraFilingDeadline();
  const claims = reportClaims();
  const batches = core.organizeBatches(claims, f.cfg);
  const sum = (k) => claims.reduce((s, c) => s + (Number(c[k]) || 0), 0);
  const base = claims.reduce((s, c) => s + (c.totalTaxableBase > 0 ? c.totalTaxableBase : c.taxableAmountB), 0);
  const split = f.cfg.splitRule;
  const periodSelect = `<label>Period<select data-action-change="file-period">${['ALL', ...periods()].map((p) => `<option value="${p}" ${p === f.period ? 'selected' : ''}>${esc(periodLabel(p))}</option>`).join('')}</select></label>`;

  if (sub === 'organize') {
    const inPeriod = state.claims.filter((c) => f.period === 'ALL' || c.claimPeriod === f.period);
    const k = counts(inPeriod);
    const vat = sum('vatAmount');
    const byCat = new Map();
    claims.forEach((c) => byCat.set(c.category || 'Uncategorised', (byCat.get(c.category || 'Uncategorised') || 0) + (Number(c.vatAmount) || 0)));
    const p = state.profile;
    return `${menu}<div class="grid two">
  <section class="card span2">
    <div class="row between wrap"><h2>Split sets: sort and split the TXT export</h2><span class="muted small">${batches.length} file${batches.length === 1 ? '' : 's'} · ${esc(core.TXT_SORT_ORDERS[f.cfg.sortOrder] || '')}</span></div>
    <div class="fields two">
      ${periodSelect}
      <label>Order<select data-cfg="sortOrder">${Object.entries(core.TXT_SORT_ORDERS).map(([k2, v]) => `<option value="${k2}" ${k2 === f.cfg.sortOrder ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      <label>Split<select data-cfg="splitRule">${Object.entries(core.TXT_SPLIT_RULES).map(([k2, v]) => `<option value="${k2}" ${k2 === split ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
      ${split === 'BY_RECORD_COUNT' ? `<label>Records per file<input data-cfg="maxRecordsPerBatch" type="number" min="1" value="${esc(f.cfg.maxRecordsPerBatch)}"></label>` : ''}
      ${split === 'BY_MAX_TOTAL_AMOUNT' ? `<label>Maximum per file (RWF)<input data-cfg="maxTotalAmountPerBatch" type="number" min="1" value="${esc(f.cfg.maxTotalAmountPerBatch)}"></label>
        <label>Amount to add up<select data-cfg="amountMetric">${Object.entries(core.AMOUNT_METRICS).map(([k2, v]) => `<option value="${k2}" ${k2 === f.cfg.amountMetric ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>` : ''}
      <label>Invoice date from<input data-cfg="fromDate" type="date" value="${esc(f.cfg.fromDate)}"></label>
      <label>Invoice date to<input data-cfg="toDate" type="date" value="${esc(f.cfg.toDate)}"></label>
    </div>
    ${claims.length ? `<ul class="list">${batches.map((b, i) => `<li class="item">
        <div class="item-main"><span class="strong">${esc(b.title)}</span><div class="muted small">${esc(b.subtitle)} · VAT ${rwf(b.totalVatAmount)} RWF · <span class="mono">${esc(b.suggestedFileName)}</span></div></div>
        <div class="item-actions"><button class="btn ghost small" data-action="preview-batch" data-i="${i}">Preview</button>
        <button class="btn small" data-action="export-batch" data-i="${i}">Download</button></div></li>`).join('')}</ul>`
      : `<div class="empty small"><p class="muted">No receipts are ready to file for ${esc(periodLabel(f.period))}. Approve receipts in Verify first.</p></div>`}
  </section>

  <section class="card span2">${qaCardHtml('file')}</section>

  <section class="card">
    <h2>Declaration status</h2>
    <p class="strong">${k.recorded === 0 && k.reported > 0 ? 'All recorded invoices are reported' : `${k.reported} reported · ${k.recorded} ready`}</p>
    <p class="muted small">${esc(periodLabel(f.period))}: ${k.pending} waiting for review · ${k.recorded} recorded · ${k.reported} reported to RRA</p>
    <div class="row wrap"><button class="btn small" data-action="open-scans" data-stage="RECORDED">Recorded (${k.recorded})</button>
      <button class="btn small ghost" data-action="open-scans" data-stage="REPORTED">Reported (${k.reported})</button></div>
  </section>

  <section class="card">
    <h2>Input VAT by expense category</h2>
    ${byCat.size ? `<ul class="list">${[...byCat.entries()].map(([cat, v]) => `<li class="item"><div class="item-main"><span class="strong">${esc(cat)}</span>
      <div class="muted small">${vat > 0 ? Math.trunc((v / vat) * 100) : 0}% of VAT credit</div></div><span class="mono strong">${rwf(v)} RWF</span></li>`).join('')}</ul>`
      : '<p class="muted small">No receipts in this export yet.</p>'}
  </section>

  <section class="card span2">
    <div class="row between wrap"><div><h2>Claimant</h2><p class="strong">${esc(p.buyerName || 'Set your business name')}</p>
      <p class="muted small">TIN <span class="mono">${esc(p.buyerTin || 'not set')}</span> · ${esc(p.buyerPhone || 'no phone')}</p></div>
      <button class="btn small ghost" data-action="go-settings" data-sub="taxpayer">Edit profile</button></div>
  </section>
</div>`;
  }

  return `${menu}<div class="grid two">
  <section class="card span2 deadline ${dl.isUrgent ? 'urgent' : ''}">
    <div><span class="muted small">VAT return for ${esc(dl.filingMonthLabel)}</span><div class="big">Due ${esc(dl.dueDateLabel)}</div></div>
    <div class="days"><b>${dl.daysRemaining}</b><span>day${dl.daysRemaining === 1 ? '' : 's'} left</span></div>
  </section>

  <section class="card span2">
    <h2>Export scope</h2>
    <div class="fields two">
      ${periodSelect}
      <div class="checks">
        <label class="inline"><input type="checkbox" data-action-change="file-unreported" ${f.onlyUnreported ? 'checked' : ''}> Only unreported, no duplicates</label>
        <label class="inline"><input type="checkbox" data-action-change="file-verified" ${f.verifiedOnly ? 'checked' : ''}> Only approved receipts</label>
      </div>
    </div>
    <div class="tiles">
      <div><span>Invoices</span><b>${claims.length}</b></div>
      <div><span>Excl. VAT</span><b class="mono">${rwf(base)}</b></div>
      <div><span>Input VAT</span><b class="mono">${rwf(sum('vatAmount'))}</b></div>
      <div><span>Gross</span><b class="mono">${rwf(sum('totalAmount'))}</b></div>
    </div>
    ${f.onlyUnreported ? `<p class="notice">Double-reporting guard is on: duplicates and invoices already reported are left out of ${esc(core.OFFICIAL_RRA_TXT_FILENAME)}.</p>` : ''}
  </section>

  <section class="card span2">
    <div class="row between wrap"><h2>Export ${esc(core.OFFICIAL_RRA_TXT_FILENAME)}</h2>
      <div class="row wrap tight">
        <label class="inline"><input type="checkbox" data-action-change="file-mark" ${f.markReported ? 'checked' : ''}> Mark exported invoices as reported</label>
        <button class="btn primary" data-action="export-all" ${claims.length ? '' : 'disabled'}>${batches.length > 1 ? `Download all ${batches.length} (ZIP)` : 'Download TXT'}</button>
        ${claims.length ? `<button class="btn ghost" data-action="preview-batch" data-i="0">Preview${batches.length > 1 ? ' first file' : ''}</button>` : ''}
        <button class="btn ghost" data-action="export-csv" ${claims.length ? '' : 'disabled'}>Download CSV ledger</button>
      </div></div>
    <p class="muted small">${claims.length ? `${claims.length} invoice(s) in ${batches.length} file${batches.length === 1 ? '' : 's'}. ` : 'No receipts are ready to file yet. Approve receipts in Verify first. '}
      <button class="link" data-action="sub" data-menu="file" data-sub="organize">Change the order or split in Split Sets</button></p>
    <ol class="steps">
      <li><b>Export ${esc(core.OFFICIAL_RRA_TXT_FILENAME)}.</b> <span class="muted">8 columns separated by |, dd/MM/yyyy dates and comma decimals, ready for eTax.</span></li>
      <li><b>Upload it on eTax.</b> <span class="muted">Log in to RRA eTax, VAT declaration, Local purchases annexure, and upload the file.</span></li>
      <li><b>Mark the invoices reported.</b> <span class="muted">Use the box below once submitted, so these receipts are not claimed twice.</span></li>
    </ol>
  </section>

  <section class="card span2" id="pack-card">
    <div class="row between wrap"><div><h2>${esc(t('pack'))}</h2>
      <p class="muted small">${esc(t('packDesc'))}</p></div>
      <button class="btn primary" data-action="build-pack" ${claims.length && !state.packBusy ? '' : 'disabled'}>${state.packBusy ? 'Building…' : esc(t('packBtn'))}</button></div>
    <p class="small">${claims.length} invoice(s) · Period ${esc(periodLabel(f.period))} · KoraVAT_Summary.pdf, ${esc(core.OFFICIAL_RRA_TXT_FILENAME)}, VAT_Spreadsheet.csv</p>
    <label class="inline"><input type="checkbox" id="pack-photos" ${LS.get('packPhotos', false) ? 'checked' : ''}> Include linked receipt photos (${claims.filter((c) => c.photoFileId && c.photoProvider !== 'demo').length} in Drive or Dropbox; needs the connection in Settings, Cloud Backup)</label>
  </section>

  <section class="card span2">
    <h2>Mark as reported to RRA</h2>
    <p class="muted small">Use this after you upload the file on RRA eTax. Unapproved receipts and duplicates of reported invoices are skipped.</p>
    <div class="fields three">
      <div class="group"><label>Period<select id="tag-period">${['ALL', ...periods()].map((p) => `<option value="${p}">${esc(periodLabel(p))}</option>`).join('')}</select></label>
        <div class="row tight"><button class="btn small" data-action="tag" data-by="period" data-r="1">Mark reported</button><button class="btn small ghost" data-action="tag" data-by="period" data-r="0">Unreport</button></div></div>
      <div class="group"><label>Invoice dates<span class="row tight"><input id="tag-inv-from" type="date"><input id="tag-inv-to" type="date"></span></label>
        <div class="row tight"><button class="btn small" data-action="tag" data-by="invoice" data-r="1">Mark reported</button><button class="btn small ghost" data-action="tag" data-by="invoice" data-r="0">Unreport</button></div></div>
      <div class="group"><label>Scan dates<span class="row tight"><input id="tag-scan-from" type="date"><input id="tag-scan-to" type="date"></span></label>
        <div class="row tight"><button class="btn small" data-action="tag" data-by="scan" data-r="1">Mark reported</button><button class="btn small ghost" data-action="tag" data-by="scan" data-r="0">Unreport</button></div></div>
    </div>
  </section>
</div>`;
}

const IMPORT_FILTERS = [
  ['ALL', 'All', () => true],
  ['INVALID', 'Fix in file', (r) => r.status === 'INVALID'],
  ['MISSING', 'Not in register', (r) => r.status === 'MISSING'],
  ['RECORDED', 'Not reported yet', (r) => r.status === 'RECORDED'],
  ['PENDING', 'Needs approval', (r) => r.status === 'PENDING'],
  ['REPORTED', 'Reported', (r) => r.status === 'REPORTED'],
  ['DIFF', 'Amounts differ', (r) => r.amountDiff],
  ['WARN', 'Warnings', (r) => !r.errors.length && r.warnings.length > 0]
];
const IMPORT_LIST_CAP = 300;

function importRow(r) {
  const st = core.ANNEX_STATUS[r.status];
  const m = r.match;
  const mBase = m ? (m.totalTaxableBase > 0 ? m.totalTaxableBase : m.taxableAmountB) : 0;
  const issues = [...r.errors.map((t) => `<li class="e">${esc(t)}</li>`), ...r.warnings.map((t) => `<li class="w">${esc(t)}</li>`)];
  if (r.amountDiff) issues.push(`<li class="w">Register has ${rwf(mBase)} excl. VAT and ${rwf(m.vatAmount)} VAT</li>`);
  const title = r.supplierName || (r.errors.length ? 'Line could not be read' : 'No supplier name');
  return `<li class="item imp-row">
    <div class="item-main">
      <div><span class="muted small mono">Line ${r.line}</span> <span class="badge ${st.badge}">${esc(st.label)}</span>${r.amountDiff ? '<span class="badge warn">Amounts differ</span>' : ''}</div>
      <span class="strong">${esc(title)}</span>
      <div class="muted small">${[r.supplierTin && `TIN ${esc(r.supplierTin)}`, r.ebmInvoice && `<span class="mono">${esc(r.ebmInvoice)}</span>`, r.rraDate && esc(r.rraDate), !r.errors.length && `${rwf(r.base)} + VAT ${rwf(r.vat)} RWF`].filter(Boolean).join(' · ')}</div>
      ${r.note && !r.errors.length ? `<div class="muted small">RRA note: ${esc(r.note)}</div>` : ''}
      ${issues.length ? `<ul class="issues">${issues.join('')}</ul>` : ''}
      ${r.status === 'INVALID' && r.raw ? `<div class="raw mono small">${esc(r.raw)}</div>` : ''}
    </div>
    ${m ? `<div class="item-actions"><button class="btn ghost small" data-action="open-claim" data-id="${esc(m.id)}">Open</button></div>` : ''}
  </li>`;
}

function renderImport() {
  const imp = state.imp;
  const head = `<section class="card span2" id="import-card">
    <div class="row between wrap"><h2>Check a validation file</h2>${imp ? '<button class="btn ghost small" data-action="imp-clear">Close file</button>' : ''}</div>
    <p class="muted small">Load a Purchase_Ver_1.1.txt from this computer or from Google Drive: one made here, on the phone, or with RRA's Excel annexure tool. Each line is checked against RRA's format and compared with your register.</p>
    <div class="drop" id="import-drop">
      <input type="file" id="imp-input" accept=".txt,text/plain" hidden data-action-change="imp-input">
      <button class="btn ${imp ? '' : 'primary'}" data-action="imp-file">Choose file</button>
      <button class="btn" data-action="imp-drive">From Google Drive</button>
      ${state.mode === 'demo' ? '<button class="btn ghost" data-action="imp-sample">Try a sample file</button>' : ''}
      <span class="muted small">or drop a .txt file here</span>
    </div>`;
  if (!imp) return `${head}</section>`;
  const { parsed } = imp;
  const rec = importReconcile();
  const k = rec.counts;
  const filter = IMPORT_FILTERS.find((f) => f[0] === imp.filter) || IMPORT_FILTERS[0];
  const counts = Object.fromEntries(IMPORT_FILTERS.map(([key, , fn]) => [key, rec.rows.filter(fn).length]));
  const shown = rec.rows.filter(filter[2]);
  const months = parsed.stats.periods.map(periodLabel).join(', ');
  return `${head}
    <h3 class="imp-title"><span class="mono">${esc(imp.name)}</span> <span class="muted small">from ${esc(imp.source)}</span></h3>
    ${parsed.fileIssues.map((i) => `<p class="notice ${i.level === 'info' ? '' : 'warn'}">${esc(i.message)}</p>`).join('')}
    <div class="tiles">
      <div><span>Lines</span><b>${parsed.stats.lines}</b></div>
      <div><span>Need fixing</span><b class="${parsed.stats.withErrors ? 'danger-text' : ''}">${parsed.stats.withErrors}</b></div>
      <div><span>Excl. VAT</span><b class="mono">${rwf(parsed.stats.totalBase)}</b></div>
      <div><span>Input VAT</span><b class="mono">${rwf(parsed.stats.totalVat)}</b></div>
    </div>
    ${parsed.stats.lines ? `<p class="small">${parsed.stats.withErrors ? `<b class="danger-text">${parsed.stats.withErrors} line(s) would be rejected by RRA.</b> Fix them in the file and load it again. Totals leave them out.` : '<b>Every line follows the RRA format.</b>'}
      ${k.REPORTED} already reported · ${k.RECORDED} in the register but not reported · ${k.PENDING} waiting for approval · ${k.MISSING} not in the register.</p>` : ''}
    ${k.RECORDED || k.MISSING ? `<div class="row wrap tight">
      ${k.RECORDED ? `<button class="btn primary" data-action="imp-mark">Mark ${k.RECORDED} as reported</button>` : ''}
      ${k.MISSING ? `<button class="btn" data-action="imp-add">Add ${k.MISSING} to the register</button>` : ''}
    </div>` : ''}
    <div class="seg" role="tablist">${IMPORT_FILTERS.filter(([key]) => key === 'ALL' || counts[key]).map(([key, label]) => `<button role="tab" aria-selected="${filter[0] === key}" data-action="imp-filter" data-filter="${key}">${label} <i>${counts[key]}</i></button>`).join('')}</div>
    ${shown.length ? `<ul class="list">${shown.slice(0, IMPORT_LIST_CAP).map(importRow).join('')}</ul>` : '<div class="empty small"><p class="muted">No lines in this view.</p></div>'}
    ${shown.length > IMPORT_LIST_CAP ? `<p class="muted small">Showing the first ${IMPORT_LIST_CAP} of ${shown.length} lines.</p>` : ''}
    ${rec.registerOnly.length ? `<details class="more"><summary>${rec.registerOnly.length} approved receipt(s) from ${esc(months)} are not in this file</summary>
      <ul class="list">${rec.registerOnly.slice(0, IMPORT_LIST_CAP).map((c) => `<li class="item"><div class="item-main"><span class="strong">${esc(c.supplierName || 'No supplier')}</span> ${stageBadge(c)}
        <div class="muted small">${niceDate(c.invoiceDate)} · <span class="mono">${esc(core.formatRraEbmInvoiceNumber(c.invoiceNumber, c.sdcId))}</span> · VAT ${rwf(c.vatAmount)} RWF</div></div>
        <div class="item-actions"><button class="btn ghost small" data-action="open-claim" data-id="${esc(c.id)}">Open</button></div></li>`).join('')}</ul></details>` : ''}
  </section>`;
}

// ---- Gemini QA card (Verify editor, Scans list, File tab)

const QA_FILTERS = [['ALL', 'All', () => true], ['CRITICAL', 'Critical', (f) => f.severity === 'CRITICAL'], ['WARNING', 'Check', (f) => f.severity === 'WARNING'], ['SUGGESTION', 'Tips', (f) => f.severity === 'SUGGESTION']];

function qaFindingHtml(where, f, applied) {
  const sev = core.QA_SEVERITIES[f.severity];
  const claim = where === 'scan' ? null : state.claims.find((c) => c.claimId && c.claimId === f.claimId);
  const canApply = f.actionable && (where === 'scan' || !!claim);
  return `<li class="item ai-finding"><div class="item-main">
    <div><span class="badge ${sev.badge}">${esc(sev.label)}</span><span class="muted small">${esc(core.QA_CATEGORIES[f.category])}</span>${f.supplierLabel && where !== 'scan' ? ` <span class="small">· ${esc(f.supplierLabel)}</span>` : ''}</div>
    <span class="strong">${esc(f.title)}</span>
    <div class="small">${esc(f.explanation)}</div>
    ${f.suggestedValue ? `<div class="ai-suggest mono small">${f.currentValue ? `${esc(f.currentValue)} → ${esc(f.suggestedValue)}` : `Suggested: ${esc(f.suggestedValue)}`}</div>` : ''}
    ${f.basis ? `<div class="muted small">Basis: ${esc(f.basis)}</div>` : ''}
    ${canApply || claim ? `<div class="row tight">
      ${canApply ? `<button class="btn small ${applied ? '' : 'primary'}" data-action="qa-apply" data-where="${where}" data-fid="${esc(f.id)}" ${applied ? 'disabled' : ''}>${applied ? 'Applied' : 'Apply suggestion'}</button>` : ''}
      ${claim ? `<button class="btn small ghost" data-action="open-claim" data-id="${esc(claim.id)}">Inspect</button>` : ''}</div>` : ''}
  </div></li>`;
}

function qaCardHtml(where) {
  const place = QA_PLACES[where];
  const raw = state.qa[where];
  const st = where === 'scan' && raw && raw.claimId !== state.editor?.id ? null : raw;
  const useAi = aiReady();
  const n = where === 'scan' ? 1 : qaTargets(where).length;
  const loading = st?.status === 'loading';
  let body = '';
  if (loading) {
    body = `<div class="ai-loading"><span class="spinner"></span><div><b>Running ${core.QA_SKILL_VERSION} on ${esc(st.label)}…</b><div class="muted small">Checking RRA VAT standards, math and earlier invoice history.</div></div></div>`;
  } else if (st?.status === 'error') {
    body = `<div class="notice warn">${esc(st.error)} <button class="link" data-action="qa-offline" data-where="${where}">Run the offline rules instead</button>${st.missingKey ? ' · <button class="link" data-action="qa-settings">Open AI settings</button>' : ''}</div>`;
  } else if (st?.status === 'ok') {
    const a = st.assessment;
    const v = core.QA_VERDICTS[a.verdict];
    const filter = QA_FILTERS.find((x) => x[0] === st.filter) || QA_FILTERS[0];
    const shown = a.findings.filter(filter[2]);
    const counts = Object.fromEntries(QA_FILTERS.map(([k, , fn]) => [k, a.findings.filter(fn).length]));
    body = `<div class="ai-verdict"><span class="badge ${v.badge}">${esc(v.label)}</span><b>Score ${a.readinessScore}/100</b>${where !== 'scan' ? ` <span class="muted small">${esc(a.scopeTitle)}</span>` : ''}</div>
      <p class="ai-summary">${esc(a.summary)}</p>
      <p class="muted small">Reviewed ${a.reviewedCount} invoice(s) · ${a.historicalCountUsed} earlier record(s) referenced · ${esc(a.modelUsed)}</p>
      ${a.notes.length ? `<div class="ai-notes"><b class="small">RRA standard notes</b><ul>${a.notes.map((t) => `<li>${esc(t)}</li>`).join('')}</ul></div>` : ''}
      ${a.findings.length ? `<div class="seg" role="tablist">${QA_FILTERS.filter(([k]) => k === 'ALL' || counts[k]).map(([k, label]) => `<button role="tab" aria-selected="${filter[0] === k}" data-action="qa-filter" data-where="${where}" data-filter="${k}">${label} <i>${counts[k]}</i></button>`).join('')}</div>
      <details class="more" open><summary>Findings and suggestions (${shown.length})</summary><ul class="list">${shown.map((f) => qaFindingHtml(where, f, st.applied.includes(f.id))).join('')}</ul></details>`
      : '<p class="ai-clean"><b>No likely errors or history mismatches found.</b></p>'}`;
  }
  return `<div class="ai" data-qa-card="${where}">
    <div class="row between wrap ai-head"><div><h3><span aria-hidden="true">✦</span> ${esc(place.title)}</h3><p class="muted small">${esc(place.subtitle(n))}</p></div>
      ${st && !loading ? `<button class="btn ghost small" data-action="qa-clear" data-where="${where}">Clear</button>` : ''}</div>
    <div class="row wrap tight ai-actions"><span class="ai-chip">${useAi ? `AI: ${esc(aiModeLabel())}` : 'Offline RRA rules'}</span><span class="ai-chip">QR control</span>${aiPrefs.history() ? '<span class="ai-chip">History aware</span>' : ''}
      <button class="btn small ${st?.status === 'ok' ? '' : 'primary'}" data-action="qa-run" data-where="${where}" ${loading || !n ? 'disabled' : ''}>${st?.status === 'ok' ? 'Re-run QA' : place.button}</button>
      ${useAi ? `<button class="btn small ghost" data-action="qa-offline" data-where="${where}" ${loading || !n ? 'disabled' : ''}>Offline rules only</button>` : '<button class="link small" data-action="qa-settings">Add an AI review</button>'}</div>
    ${body}
  </div>`;
}

function geminiSettingsCard() {
  const active = aiPrefs.provider();
  const sel = ai.providerById(state.aiPick || active.id);
  const key = providerKey(sel.id);
  const remembered = providerKeyRemembered(sel.id);
  const tst = state.geminiTest?.provider === sel.id ? state.geminiTest : null;
  const model = aiPrefs.model(sel.id);
  const m = state.models?.provider === sel.id ? state.models : null;
  const options = m?.list?.length ? m.list : sel.suggestedModels;
  const shown = options.some((o) => o.id === model) ? options : [...options, { id: model, displayName: model, tierTag: 'Custom', description: 'Saved model name', supportsVision: ai.modelSupportsVision(sel, model) }];
  const picked = shown.find((o) => o.id === model);
  const ready = router.configuredProviders({ primaryId: active.id, keys: allKeys(), customBaseUrl: aiPrefs.customBaseUrl() });
  const fr = aiPrefs.freeRider();
  const cool = router.cooldownCount();
  return `<section class="card span2" id="gemini-card">
    <h2>AI assistant (optional)</h2>
    <p class="muted small">QA audits, goods categories and trends work offline with no key. Turn AI on for a deeper ${core.QA_SKILL_VERSION} review, AI goods summaries and an AI trend deep-dive. Gemini is the default; any of these providers works with your own key.</p>
    <label class="inline"><input type="checkbox" data-action-change="gemini-enabled" ${aiPrefs.enabled() ? 'checked' : ''}> Use AI for QA audits, goods summaries and trends</label>
    <label class="inline"><input type="checkbox" data-action-change="gemini-history" ${aiPrefs.history() ? 'checked' : ''}> Cross-check earlier receipts (supplier names, TINs, SDC codes, typical totals)</label>
    <p class="small">${aiReady() ? `<b class="ok-text">AI is ready: ${esc(aiModeLabel())}${fr ? ` across ${ready.length} provider(s)` : ` (${esc(aiPrefs.model(active.id))})`}.</b>` : aiPrefs.enabled() ? `<b class="danger-text">AI is on but ${esc(active.shortName)} has no key yet, so the offline rules run.</b>` : 'AI is off: the offline RRA rules engine runs.'}</p>

    <h3 class="sub-h">Provider</h3>
    <div class="provider-grid" role="radiogroup" aria-label="AI provider">${ai.PROVIDERS.map((p) => `<button type="button" class="provider ${p.id === sel.id ? 'on' : ''}" role="radio" aria-checked="${p.id === sel.id}" data-action="ai-pick" data-id="${p.id}">
      <span class="strong">${esc(p.shortName)}</span><span class="muted small">${providerKey(p.id) || (p.id === 'custom' && aiPrefs.customBaseUrl()) ? '● key saved' : esc(p.vendor)}${p.id === active.id ? ' · active' : ''}</span></button>`).join('')}</div>
    <div class="provider-detail">
      <div class="row between wrap"><span class="strong">${esc(sel.displayName)}</span>${sel.id === active.id ? '<span class="badge ok">Active provider</span>' : `<button class="btn small" data-action="ai-activate" data-id="${sel.id}">Make ${esc(sel.shortName)} the active provider</button>`}</div>
      <p class="muted small">${esc(sel.bestForSummary)}</p>
      ${sel.id === 'custom' ? `<label>OpenAI-compatible base URL<input id="ai-base" value="${esc(aiPrefs.customBaseUrl())}" placeholder="https://dashscope-intl.aliyuncs.com/compatible-mode/v1" class="mono" autocomplete="off" spellcheck="false"></label>` : ''}
      <label>${esc(sel.shortName)} API key<input id="gm-key" type="password" class="mono" autocomplete="off" spellcheck="false" placeholder="${key ? `Saved: ${esc(maskKey(key))}` : esc(sel.apiKeyPlaceholder)}"></label>
      <label class="inline"><input type="checkbox" id="gm-remember" ${remembered ? 'checked' : ''}> Remember on this browser</label>
      <div class="row wrap"><button class="btn primary" data-action="gemini-save" data-id="${sel.id}">Save${sel.id === 'custom' ? '' : ' key'}</button>
        <button class="btn ghost" data-action="gemini-test" data-id="${sel.id}" ${tst?.status === 'testing' ? 'disabled' : ''}>Test</button>
        ${key ? `<button class="btn ghost danger-text" data-action="gemini-clear" data-id="${sel.id}">Remove key</button>` : ''}</div>
      ${tst ? `<p class="small"><b class="${tst.status === 'error' ? 'danger-text' : tst.status === 'ok' ? 'ok-text' : ''}">${esc(tst.message)}</b></p>` : ''}
      <p class="muted small">${esc(sel.apiKeyHint)} ${sel.apiKeyGuideUrl ? `<a href="${esc(sel.apiKeyGuideUrl)}" target="_blank" rel="noopener">${esc(sel.apiKeyGuideLabel)}</a>: ` : ''}${esc(sel.apiKeyGuideSteps)}</p>
      <div class="row between wrap"><span class="strong">Model</span><span class="muted small">${m?.list ? `${m.list.length} models on your key` : `${options.length} suggested models`}</span></div>
      <label>Model for ${esc(sel.shortName)}<select data-action-change="gemini-model" data-id="${sel.id}">${shown.map((o) => `<option value="${esc(o.id)}" ${o.id === model ? 'selected' : ''}>${esc(o.displayName)} · ${esc(o.tierTag)}${o.supportsVision === false ? ' · text only' : ''}</option>`).join('')}</select></label>
      <p class="muted small mono">${esc(model)}${picked?.description ? ` · ${esc(picked.description)}` : ''}</p>
      <div class="row wrap"><button class="btn ghost small" data-action="gemini-models" data-id="${sel.id}" ${m?.status === 'loading' ? 'disabled' : ''}>${m?.list ? 'Refresh models from my key' : 'Load models from my key'}</button>
        ${m?.message ? `<span class="small ${m.status === 'error' ? 'danger-text' : m.status === 'ok' ? 'ok-text' : 'muted'}">${esc(m.message)}</span>` : ''}</div>
    </div>

    <h3 class="sub-h">Free-Rider mode</h3>
    <label class="inline"><input type="checkbox" data-action-change="free-rider" ${fr ? 'checked' : ''}> Cycle across the free-tier keys you saved, to ride through rate limits and outages</label>
    <div class="fields two">
      <label>Strategy<select data-action-change="free-rider-strategy" ${fr ? '' : 'disabled'}>${Object.entries(ai.FREE_RIDER_STRATEGIES).map(([id, v]) => `<option value="${id}" ${id === aiPrefs.strategy() ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select></label>
      <label class="inline"><input type="checkbox" data-action-change="free-rider-alt" ${aiPrefs.altModels() ? 'checked' : ''} ${fr ? '' : 'disabled'}> Also try up to 2 backup models per provider</label>
    </div>
    <p class="muted small">${esc(ai.FREE_RIDER_STRATEGIES[aiPrefs.strategy()].description)} Providers with a key: ${ready.length ? ready.map((p) => esc(p.shortName)).join(', ') : 'none yet'}.
      ${state.freeRiderRoute ? `Last route: <span class="mono">${esc(state.freeRiderRoute)}</span>.` : ''} ${cool ? `${cool} model(s) cooling down. <button class="link" data-action="free-rider-reset">Clear cooldowns</button>` : ''}</p>
    <p class="muted small">Keys stay in this browser and are never saved to your account, so the phone keeps its own. Remembered keys can be read by other pages on ebazine.github.io. An AI review sends the receipt details, your buyer name and TIN and, with cross-checking on, a summary of earlier suppliers to the provider you pick. Some providers block requests from web pages; Test tells you if yours does.</p>
  </section>`;
}

function sheetsCard() {
  const p = state.profile;
  const pendingSync = state.claims.filter((c) => c.verified && c.syncStatus !== 'SYNCED').length;
  return `<section class="card span2">
    <h2>Google Sheets sync</h2>
    <p class="muted small">The Apps Script web app URL the phone uses. Approved receipts can be appended to your sheet.</p>
    <label>Web app URL<input id="pf-sheets" value="${esc(p.sheetsUrl)}" placeholder="https://script.google.com/macros/s/…/exec" maxlength="500"></label>
    <label class="inline"><input id="pf-auto" type="checkbox" ${p.autoSync ? 'checked' : ''}> Send each receipt to Sheets when I approve it</label>
    <div class="row wrap"><button class="btn primary" data-action="save-profile">Save</button><button class="btn ghost" data-action="test-sheets">Test connection</button>
      <button class="btn ghost" data-action="sync-pending" ${pendingSync && p.sheetsUrl ? '' : 'disabled'}>Send ${pendingSync} unsent</button>
      <button class="btn ghost" data-action="export-everything" ${state.claims.length ? '' : 'disabled'}>Download CSV ledger</button></div>
  </section>`;
}


function renderSettings() {
  const p = state.profile;
  const samples = state.claims.filter((c) => c.sourceType === 'SAMPLE').length;
  const driveOn = !!drive.token && Date.now() < drive.exp;
  const dbxOn = !!LS.get('dropboxRefresh', '');
  const theme = LS.get('theme', 'system');
  const sub = state.sub.settings;
  const menu = subMenu('settings');
  if (sub === 'gemini') return `${menu}<div class="grid two">${geminiSettingsCard()}</div>`;
  if (sub === 'taxpayer') {
    return `${menu}<div class="grid two">
  <section class="card span2">
    <h2>RRA identity and contact details</h2>
    <p class="muted small">Used for purchase codes and VAT annexures. Shared with the phone app.</p>
    <div class="fields two">
      <label>Buyer name<input id="pf-name" value="${esc(p.buyerName)}" maxlength="120"></label>
      <label>Buyer TIN<input id="pf-tin" class="mono" inputmode="numeric" value="${esc(p.buyerTin)}" maxlength="12"></label>
      <label>Phone for RRA SMS<input id="pf-phone" value="${esc(p.buyerPhone)}" maxlength="40"></label>
      <label>MyRRA portal URL<input id="pf-portal" value="${esc(p.rraPortalUrl || core.DEFAULT_RRA_PORTAL_URL)}" maxlength="500"></label>
    </div>
    ${p.buyerPhone ? `<p class="muted small">On the MyRRA form the phone is entered as <b class="mono">${esc(core.formatPhoneForOnlinePurchaseCode(p.buyerPhone))}</b> (no +250).</p>` : ''}
    <button class="btn primary" data-action="save-profile">Save profile</button>
  </section>
</div>`;
  }
  if (sub === 'backup') {
    return `${menu}<div class="grid two">
  <section class="card span2">
    <h2>Receipt photos</h2>
    <p class="muted small">Photos stay in your own Google Drive or Dropbox. The phone uploads them and records where each one is; this page only reads them.</p>
    <div class="item"><div class="item-main"><span class="strong">Google Drive</span><div class="muted small">${driveOn ? 'Connected in this browser for this session' : 'Not connected in this browser'}</div></div>
      <div class="item-actions">${driveOn ? '<button class="btn ghost small" data-action="disconnect-gdrive">Disconnect</button>' : '<button class="btn small" data-action="connect-gdrive">Connect</button>'}</div></div>
    <div class="item"><div class="item-main"><span class="strong">Dropbox</span><div class="muted small">${dbxOn ? 'Connected in this browser' : 'Not connected'}</div></div>
      <div class="item-actions">${dbxOn ? '<button class="btn ghost small" data-action="disconnect-dropbox">Disconnect</button>' : '<button class="btn small" data-action="connect-dropbox">Connect</button>'}</div></div>
    <details class="more"><summary>Advanced</summary>
      <label>Dropbox app key<input id="pf-dbx" value="${esc(dropboxKey())}" class="mono" autocomplete="off"></label>
      <label>Google OAuth client ID<input id="pf-gcid" value="${esc(LS.get('googleClientId', ''))}" placeholder="${esc(GOOGLE_OAUTH_CLIENT_ID)}" class="mono" autocomplete="off"></label>
      <button class="btn small" data-action="save-photo-settings">Save</button>
    </details>
  </section>
</div>`;
  }
  if (sub === 'guide') {
    return `${menu}<div class="grid two">
  <section class="card">
    <h2>Purchase code history</h2>
    <p class="muted small">${state.codes.length} saved RRA purchase code${state.codes.length === 1 ? '' : 's'}.</p>
    <button class="btn" data-action="goto" data-tab="code" data-menu="code" data-sub="history">Open</button>
  </section>
  <section class="card">
    <h2>Your data</h2>
    <div class="row wrap"><button class="btn ghost" data-action="export-everything" ${state.claims.length ? '' : 'disabled'}>Download all claims (CSV)</button>
      ${samples ? `<button class="btn ghost danger-text" data-action="clear-samples">Delete ${samples} demo claim(s)</button>` : ''}</div>
  </section>
  <section class="card span2">
    <h2>About this web app</h2>
    <p class="muted small">KoraVAT web ${APP_VERSION} · works with the KoraVAT Android app (EBM-App). It does everything the phone does except scanning invoices: the workflow runs Code, Scan (phone), Verify, Verified, File, with All Scans for the full list.</p>
    <ol class="steps">
      <li><b>Code.</b> <span class="muted">Request a purchase code on MyRRA, paste the SMS, show the QR at checkout.</span></li>
      <li><b>Scan.</b> <span class="muted">Photograph the receipt with the phone app. It appears here within seconds.</span></li>
      <li><b>Verify.</b> <span class="muted">Check TIN, SDC receipt number, Total A-EX, Tax B and 18% VAT, then approve.</span></li>
      <li><b>Verified.</b> <span class="muted">Approved receipts wait here, ready to file or already reported.</span></li>
      <li><b>File.</b> <span class="muted">Export ${esc(core.OFFICIAL_RRA_TXT_FILENAME)}, upload it on eTax, then mark the invoices reported.</span></li>
    </ol>
  </section>
</div>`;
  }
  return `${menu}<div class="grid two">
  <section class="card">
    <h2>Account</h2>
    <p>${state.mode === 'demo' ? 'Demo mode. Nothing is saved.' : `Signed in as <b>${esc(state.user?.email)}</b>. Use the same Google account as the phone app.`}</p>
    <div class="row wrap">${state.mode === 'demo' ? '<button class="btn primary" data-action="exit-demo">Sign in with Google</button>'
      : '<button class="btn" data-action="sign-out">Sign out</button><button class="btn ghost" data-action="sign-out-clear">Sign out and clear this browser</button>'}</div>
  </section>
  <section class="card">
    <h2>${esc(t('language'))}</h2>
    <label>${esc(t('language'))}<select data-action-change="lang">${Object.entries(LANGS).map(([k, v]) => `<option value="${k}" ${k === lang() ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
    <p class="muted small">${esc(t('languageDesc'))}</p>
  </section>
  <section class="card">
    <h2>Appearance</h2>
    <label>Theme<select data-action-change="theme">${[['system', 'Match device'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => `<option value="${v}" ${v === theme ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <p class="muted small">${state.fromCache ? 'Showing an offline copy.' : 'Synced with your account.'} ${state.claims.length} claim(s) loaded.</p>
  </section>
</div>`;
}

// ---------------------------------------------------------------- actions

async function saveClaimFromEditor({ verify }) {
  const ed = state.editor;
  if (!ed) return;
  const draft = { ...ed.draft, claimPeriod: core.derivePeriodFromInvoiceDate(ed.draft.invoiceDate, ed.draft.claimPeriod) };
  if (verify) draft.verified = true;
  // Duplicate guard against the authoritative list, as the phone does.
  let all = state.claims;
  try { all = await withTimeout(store.fetchClaimsOnce(), 6000); if (all === '__timeout__') all = state.claims; } catch { all = state.claims; }
  const dup = core.findDuplicate(draft, all, ed.id);
  if (dup) { showDuplicate(dup, verify ? 'Cannot record the same invoice twice.' : 'These changes would duplicate an existing invoice.'); return; }
  ed.savingSelf = true;
  const newlyApproved = !!verify && !ed.draft.verified;
  const ok = await run(store.updateClaim(ed.id, draft), newlyApproved ? `Approved ${draft.supplierName || 'receipt'} — moved to the Verified list.` : 'Saved.');
  if (!ok) { ed.savingSelf = false; return; }
  if (draft.verified) store.touchSupplier(draft.supplierTin, draft.supplierName).catch(() => {});
  if (newlyApproved) { state.verified.justApproved = ed.id; state.verified.period = 'ALL'; }
  if (verify && state.profile.autoSync && state.profile.sheetsUrl) {
    const fresh = { ...draft, id: ed.id };
    syncToSheets([fresh]);
  }
  const wasVerify = ed.where === 'verify';
  state.editor = null;
  if (wasVerify) {
    const next = pendingClaims().find((c) => c.id !== ed.id);
    state.verifyId = next?.id || null;
    // Like the phone: a freshly approved receipt lands on Verified > Ready to file.
    if (newlyApproved) gotoTab('verified', 'verified', 'ready'); else render();
  } else {
    closeModal();
    render();
  }
}

function showDuplicate(dup, context) {
  const e = dup.existingClaim;
  openModal(`<h2>Duplicate invoice blocked</h2><p>${esc(context)}</p><p class="muted">${esc(dup.reason)}</p>
    <div class="card inset"><b>${esc(e.supplierName)}</b> ${stageBadge(e)}<div class="muted small">${niceDate(e.invoiceDate)} · ${esc(core.formatRraEbmInvoiceNumber(e.invoiceNumber, e.sdcId))} · ${rwf(e.totalAmount)} RWF</div></div>
    <div class="row end"><button class="btn ghost" data-action="close-modal">Close</button><button class="btn primary" data-action="open-claim" data-id="${esc(e.id)}">Open the existing claim</button></div>`);
}

async function toggleReported(id) {
  const c = claimById(id);
  if (!c) return;
  const next = !c.reportedToRra;
  if (next) {
    if (!c.verified) { toast('Approve this receipt before marking it reported.', 'warn'); return; }
    const dup = core.findDuplicate(c, state.claims.filter((x) => x.reportedToRra), c.id);
    if (dup) { showDuplicate(dup, 'An identical invoice is already reported to RRA.'); return; }
  }
  await run(store.setReported([id], next, Date.now()), next ? 'Marked as reported to RRA.' : 'Moved back to Recorded.');
  if (state.editor?.id === id) { state.editor.draft.reportedToRra = next; state.editor.baseUpdatedAt = 0; rerenderEditorInPlace(); }
}

async function guardedTag(candidates, reported, label) {
  if (!candidates.length) return toast(`No invoices found for ${label}.`, 'warn');
  let ids, notes = [];
  if (reported) {
    const g = core.deduplicateForRraExport(candidates, state.claims, true);
    ids = g.eligibleClaims.map((c) => c.id);
    if (g.skippedUnverified.length) notes.push(`${g.skippedUnverified.length} unapproved`);
    if (g.skippedAlreadyReported.length) notes.push(`${g.skippedAlreadyReported.length} already reported`);
    if (g.skippedDuplicates.length) notes.push(`${g.skippedDuplicates.length} duplicate`);
  } else {
    ids = candidates.filter((c) => c.reportedToRra).map((c) => c.id);
  }
  if (!ids.length) return toast(`Nothing to change for ${label}${notes.length ? ` (${notes.join(', ')} skipped)` : ''}.`, 'warn');
  const ok = await confirmBox(`${reported ? 'Mark' : 'Unmark'} ${ids.length} invoice(s) (${label}) as reported to RRA?${notes.length ? ` Skipped: ${notes.join(', ')}.` : ''}`, reported ? 'Mark reported' : 'Unreport');
  if (!ok) return;
  await run(store.setReported(ids, reported, Date.now()), `${ids.length} invoice(s) ${reported ? 'marked reported' : 'moved back to Recorded'}.`);
  state.scans.selected.clear();
}

/** Accountant Monthly Pack (AccountantPackExporter.kt): TXT, CSV, summary PDF and, optionally, the receipt photos. */
async function buildAccountantPack() {
  const claims = reportClaims();
  if (!claims.length || state.packBusy) return;
  const withPhotos = !!$('#pack-photos')?.checked;
  LS.set('packPhotos', withPhotos);
  state.packBusy = true;
  render();
  try {
    await loadScript(JSZIP_URL);
    const label = state.file.period === 'ALL' ? 'ALL' : state.file.period;
    const safe = core.safePackPeriod(label);
    const z = new window.JSZip();
    z.file(core.OFFICIAL_RRA_TXT_FILENAME, core.formatPurchaseVer11Content(claims));
    z.file(`VAT_Spreadsheet_${safe}.csv`, core.formatAccountantCsv(claims));
    z.file(`KoraVAT_Summary_${safe}.pdf`, core.buildSummaryPdf(claims, { periodLabel: label, companyName: state.profile.buyerName, companyTin: state.profile.buyerTin }));
    let photos = 0, missed = 0;
    if (withPhotos) {
      const used = new Set();
      for (const c of claims) {
        if (!c.photoFileId || c.photoProvider === 'demo') continue;
        try {
          const ph = await loadPhoto(c);
          const blob = await (await fetch(ph.url)).blob();
          const ext = { 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' }[blob.type] || 'jpg';
          let name = `receipts/${core.buildSafePhotoEntryName(c, ext)}`;
          for (let i = 2; used.has(name); i++) name = `receipts/${core.buildSafePhotoEntryName(c, ext).replace(`.${ext}`, '')}_${i}.${ext}`;
          used.add(name);
          z.file(name, blob);
          photos++;
        } catch { missed++; }
      }
    }
    download(`KoraVAT_Accountant_Pack_${safe}.zip`, await z.generateAsync({ type: 'blob' }), 'application/zip');
    const vat = claims.reduce((s2, c) => s2 + (Number(c.vatAmount) || 0), 0);
    toast(`Built the accountant pack: ${claims.length} invoice(s), ${rwf(vat)} RWF VAT${withPhotos ? `, ${photos} photo(s)${missed ? ` (${missed} could not be read; connect Drive or Dropbox in Settings)` : ''}` : ''}.`, missed ? 'warn' : 'ok');
  } catch (e) {
    toast(e.message === `Could not load ${JSZIP_URL}` ? 'The ZIP library could not load. Check your connection and try again.' : (e.message || 'Could not build the accountant pack.'), 'error');
  } finally {
    state.packBusy = false;
    render();
  }
}

async function exportBatches(batches, zip) {
  const claims = batches.flatMap((b) => b.claims);
  const g = core.deduplicateForRraExport(claims, state.claims, true);
  const safe = new Set(g.eligibleClaims.map((c) => c.id));
  const cleaned = batches.map((b) => ({ ...b, claims: b.claims.filter((c) => safe.has(c.id)) })).filter((b) => b.claims.length);
  const skipped = claims.length - safe.size;
  if (skipped > 0) toast(`${skipped} invoice(s) left out: already reported, not approved, or duplicates.`, 'warn');
  if (!cleaned.length) return toast('Export blocked to prevent double-reporting: nothing eligible.', 'warn');
  if (zip && cleaned.length > 1) {
    try {
      await loadScript(JSZIP_URL);
      const z = new window.JSZip();
      const used = new Set();
      cleaned.forEach((b) => { let n = b.suggestedFileName; if (used.has(n)) n = `Batch_${b.batchIndex}_${n}`; used.add(n); z.file(n, core.formatPurchaseVer11Content(b.claims)); });
      download('Purchase_Ver_1.1_Split_Batches.zip', await z.generateAsync({ type: 'blob' }), 'application/zip');
    } catch {
      toast('ZIP is unavailable offline. Downloading the files one by one.', 'warn');
      cleaned.forEach((b, i) => setTimeout(() => download(b.suggestedFileName, core.formatPurchaseVer11Content(b.claims), 'text/plain'), i * 400));
    }
  } else {
    cleaned.forEach((b, i) => setTimeout(() => download(b.suggestedFileName, core.formatPurchaseVer11Content(b.claims), 'text/plain'), i * 400));
  }
  const n = cleaned.reduce((s, b) => s + b.claims.length, 0);
  if (state.file.markReported) {
    const ids = cleaned.flatMap((b) => b.claims).filter((c) => c.verified && !c.reportedToRra).map((c) => c.id);
    if (ids.length) await run(store.setReported(ids, true, Date.now()), `Exported ${n} invoice(s) and marked them reported.`);
  } else {
    toast(`Exported ${n} invoice(s).`);
  }
}

async function deleteClaims(ids) {
  const list = ids.map(claimById).filter(Boolean);
  if (!list.length) return;
  const ok = await confirmBox(`Delete ${list.length} claim(s) from your account on every device? Their photos go to the Drive or Dropbox trash if this browser is connected.`, 'Delete', true);
  if (!ok) return;
  const okDel = await run(store.deleteClaims(list.map((c) => c.id)), `Deleted ${list.length} claim(s).`);
  if (!okDel) return;
  let trashed = 0, kept = 0;
  for (const c of list) { if (c.photoFileId && c.photoProvider !== 'demo') { (await trashPhoto(c)) ? trashed++ : kept++; } }
  if (kept) toast(`${kept} photo(s) stay in Drive or Dropbox because this browser is not connected.`, 'warn');
  else if (trashed) toast(`${trashed} photo(s) moved to the trash.`);
  state.scans.selected.clear();
  if (state.editor && ids.includes(state.editor.id)) { state.editor = null; closeModal(); }
  render();
}

function waitForClaim(id, ms = 4000) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const tick = () => (claimById(id) || Date.now() - t0 > ms ? resolve(!!claimById(id)) : setTimeout(tick, 60));
    tick();
  });
}

async function newManualClaim() {
  const c = core.blankClaim(state.profile);
  const res = await store.createClaim(c);
  const ok = await run(res.done);
  if (!ok) return;
  await waitForClaim(res.id);
  state.tab = 'verify'; state.verifyId = res.id; state.editor = null; LS.set('tab', state.tab);
  toast('Manual claim created. Fill in the details and approve it.');
  render();
}

async function saveCode(code, tin, name, raw = '', sender = 'RRA-SMS') {
  const clean = String(code || '').trim().toUpperCase();
  if (clean.length < 4) return toast('Enter a valid RRA purchase code.', 'warn');
  const now = Date.now();
  const cleanTin = core.digits(tin);
  const p = state.profile;
  const ok = await run(store.createCode({
    code: clean, buyerName: p.buyerName, buyerTin: p.buyerTin, buyerPhone: p.buyerPhone,
    supplierName: String(name || '').trim() || 'RRA Registered Supplier', supplierTin: cleanTin,
    generatedAtMs: now, expiresAtMs: now + CODE_TTL_MS, status: 'ACTIVE', smsSender: sender, smsRawBody: raw,
    notes: raw ? 'Imported from official RRA SMS (web)' : 'Entered manually (web)'
  }), `Purchase code ${clean} saved.`);
  if (ok && cleanTin.length === 9) store.touchSupplier(cleanTin, name).catch(() => {});
  if (ok) { state.codeForm = { tin: '', name: '' }; setSub('code', 'active'); render(); }
}

const actions = {
  'exit-demo': () => { location.href = location.pathname; },
  'toggle-theme': () => { LS.set('theme', isDark() ? 'light' : 'dark'); applyTheme(); render(); },
  'refresh-view': () => { state.staleNotice = false; render(); },
  'close-modal': () => closeModal(),
  copy: (el) => { navigator.clipboard?.writeText(el.dataset.text).then(() => toast('Copied.'), () => toast('Copy failed.', 'error')); },
  'pick-supplier': (el) => {
    state.codeForm = { tin: el.dataset.tin, name: el.dataset.name };
    state.code.q = '';
    setSub('code', 'request');
    if (state.tab !== 'code') { state.tab = 'code'; LS.set('tab', 'code'); }
    render();
    $('#cf-tin')?.scrollIntoView({ block: 'center' });
  },
  'import-sms': () => {
    const raw = $('#cf-sms').value;
    const parsed = core.parseRraSms(raw);
    if (!parsed) return toast('No RRA purchase code found in that text.', 'warn');
    const tin = parsed.supplierTin || core.digits($('#cf-tin').value);
    const name = parsed.supplierName !== 'Registered RRA Supplier' ? parsed.supplierName : ($('#cf-name').value || parsed.supplierName);
    saveCode(parsed.purchaseCode, tin, name, parsed.rawBody, parsed.sender);
  },
  'save-code': () => saveCode($('#cf-code').value, $('#cf-tin').value, $('#cf-name').value, '', 'Manual'),
  'code-status': (el) => run(store.updateCodeStatus(el.dataset.id, el.dataset.status), `Code marked ${el.dataset.status.toLowerCase()}.`),
  'delete-code': async (el) => { if (await confirmBox('Delete this purchase code?', 'Delete', true)) run(store.deleteCodes([el.dataset.id]), 'Code deleted.'); },
  'clear-codes': async () => { if (await confirmBox(`Delete all ${state.codes.length} purchase codes?`, 'Delete all', true)) run(store.deleteCodes(state.codes.map((c) => c.id)), 'All codes deleted.'); },
  'delete-supplier': async (el) => { if (await confirmBox('Remove this supplier from your list?', 'Remove', true)) run(store.deleteSupplier(el.dataset.tin), 'Supplier removed.'); },
  'new-claim': () => newManualClaim(),
  'select-verify': (el) => {
    if (state.editor?.dirty && state.editor.id !== el.dataset.id && !window.confirm('Discard unsaved changes to this receipt?')) return;
    state.verifyId = el.dataset.id; state.editor = null; render();
  },
  'verify-clean': async () => {
    const clean = pendingClaims().filter((c) => !qaFor(c).needsAttention);
    const ok = clean.filter((c) => !core.findDuplicate(c, state.claims.filter((x) => x.id !== c.id && x.verified), c.id));
    if (!ok.length) return toast('No clean receipts without duplicates.', 'warn');
    if (!(await confirmBox(`Approve ${ok.length} receipt(s) that pass every check?`, 'Approve'))) return;
    await run(store.setVerified(ok.map((c) => c.id)), `Approved ${ok.length} receipt(s).`);
    ok.forEach((c) => store.touchSupplier(c.supplierTin, c.supplierName).catch(() => {}));
    state.editor = null; state.verifyId = null; render();
  },
  goto: (el) => gotoTab(el.dataset.tab, el.dataset.menu, el.dataset.sub),
  'dismiss-approved': () => { state.verified.justApproved = null; render(); },
  'split-aex': () => { state.editor.draft = core.splitMixedBill(state.editor.draft); state.editor.dirty = true; rerenderEditorInPlace(); },
  'fill-aex': () => { state.editor.draft = core.fillExemptA(state.editor.draft); state.editor.dirty = true; rerenderEditorInPlace(); },
  'clean-sdc': () => { const d = state.editor.draft; d.invoiceNumber = core.sanitizeSdcReceiptNumberPair(d.invoiceNumber) || d.invoiceNumber; state.editor.dirty = true; rerenderEditorInPlace(); },
  'use-db-name': () => { const m = qaFor(state.editor.draft).tinVerification?.matchedEntry; if (m) { state.editor.draft.supplierName = m.canonicalName; state.editor.dirty = true; rerenderEditorInPlace(); } },
  'use-db-tin': () => { const m = qaFor(state.editor.draft).tinVerification?.matchedEntry; if (m) { state.editor.draft.supplierTin = m.tin; state.editor.dirty = true; rerenderEditorInPlace(); } },
  'move-back-verify': async (el) => {
    const c = claimById(el.dataset.id);
    if (!c) return;
    const back = (async () => { if (c.reportedToRra) await store.setReported([c.id], false, Date.now()); await store.setVerified([c.id], false); })();
    const ok = await run(back, `Moved ${c.supplierName || 'invoice'} back to the Verify queue.`);
    if (!ok) return;
    if (state.verified.justApproved === c.id) state.verified.justApproved = null;
    closeModal(); state.editor = null; state.verifyId = c.id; gotoTab('verify');
  },
  approve: () => saveClaimFromEditor({ verify: true }),
  'save-draft': () => saveClaimFromEditor({ verify: false }),
  auto18: () => { state.editor.draft = core.applyAuto18(state.editor.draft); state.editor.dirty = true; rerenderEditorInPlace(); },
  'clean-tin': () => { const d = state.editor.draft; d.supplierTin = core.digits(d.supplierTin); d.customerTin = core.digits(d.customerTin); state.editor.dirty = true; rerenderEditorInPlace(); },
  'use-profile-buyer': () => { const d = state.editor.draft; d.customerTin = state.profile.buyerTin; if (!d.customerName) d.customerName = state.profile.buyerName; state.editor.dirty = true; rerenderEditorInPlace(); },
  'reload-editor': () => { const ed = state.editor; openEditor(ed.id, ed.where); rerenderEditorInPlace(); },
  'toggle-reported': (el) => toggleReported(el.dataset.id),
  'sync-one': (el) => { const c = claimById(el.dataset.id); if (c) syncToSheets([c]); },
  'delete-claim': (el) => deleteClaims([el.dataset.id]),
  'open-claim': (el) => {
    const c = claimById(el.dataset.id);
    if (!c) return;
    closeModal();
    openEditor(c.id, 'sheet');
    openModal(editorHtml(state.editor), { wide: true });
  },
  stage: (el) => { state.scans.stage = el.dataset.stage; render(); },
  sub: (el) => { state.sub[el.dataset.menu] = el.dataset.sub; LS.set(`sub.${el.dataset.menu}`, el.dataset.sub); render(); window.scrollTo({ top: 0 }); },
  'go-settings': (el) => { const m = { profile: 'taxpayer', cloud: 'gemini' }; setSub('settings', m[el.dataset.sub] || el.dataset.sub || 'account'); state.tab = 'settings'; LS.set('tab', 'settings'); render(); window.scrollTo({ top: 0 }); },
  'open-scans': (el) => { state.scans.stage = el.dataset.stage; state.scans.period = state.file.period; setSub('scans', 'claims'); state.tab = 'scans'; LS.set('tab', 'scans'); render(); window.scrollTo({ top: 0 }); },
  'scan-period-all': () => { state.scans.period = 'ALL'; render(); },
  'use-query': () => { state.codeForm = { ...state.codeForm, ...core.merchantQueryToForm(state.code.q) }; state.code.q = ''; render(); $('#cf-tin')?.focus(); },
  'code-q-clear': () => { state.code.q = ''; render(); },
  'ai-goods': () => summarizeGoods(),
  'toggle-select': () => { state.scans.selecting = !state.scans.selecting; state.scans.selected.clear(); render(); },
  'select-all': () => { filteredScans().forEach((c) => state.scans.selected.add(c.id)); render(); },
  'bulk-verify': async () => {
    const list = [...state.scans.selected].map(claimById).filter((c) => c && !c.verified);
    if (!list.length) return toast('The selected receipts are already approved.', 'warn');
    const blocked = list.filter((c) => core.findDuplicate(c, state.claims.filter((x) => x.id !== c.id), c.id));
    const ok = list.filter((c) => !blocked.includes(c));
    if (!(await confirmBox(`Approve ${ok.length} receipt(s)?${blocked.length ? ` ${blocked.length} skipped as possible duplicates.` : ''}`, 'Approve'))) return;
    if (ok.length) await run(store.setVerified(ok.map((c) => c.id)), `Approved ${ok.length} receipt(s).`);
    state.scans.selected.clear(); render();
  },
  'bulk-report': () => guardedTag([...state.scans.selected].map(claimById).filter(Boolean), true, 'selected'),
  'bulk-unreport': () => guardedTag([...state.scans.selected].map(claimById).filter(Boolean), false, 'selected'),
  'bulk-sync': () => syncToSheets([...state.scans.selected].map(claimById).filter(Boolean)),
  'bulk-delete': () => deleteClaims([...state.scans.selected]),
  'export-all': () => exportBatches(core.organizeBatches(reportClaims(), state.file.cfg), true),
  'export-batch': (el) => exportBatches([core.organizeBatches(reportClaims(), state.file.cfg)[Number(el.dataset.i)]], false),
  'preview-batch': (el) => {
    const b = core.organizeBatches(reportClaims(), state.file.cfg)[Number(el.dataset.i)];
    if (!b) return;
    openModal(`<h2>${esc(b.suggestedFileName)}</h2><p class="muted small">${esc(b.subtitle)}. Pipe-separated, no header, CRLF line endings, comma decimals.</p>
      <pre class="txt">${esc(core.formatPurchaseVer11Content(b.claims))}</pre>
      <div class="row end"><button class="btn ghost" data-action="close-modal">Close</button><button class="btn primary" data-action="export-batch" data-i="${esc(el.dataset.i)}">Download</button></div>`, { wide: true });
  },
  'qa-run': (el) => runQa(el.dataset.where),
  'qa-clear': (el) => { state.qa[el.dataset.where] = null; updateQaCard(el.dataset.where); },
  'qa-filter': (el) => { const st = state.qa[el.dataset.where]; if (st) { st.filter = el.dataset.filter; updateQaCard(el.dataset.where); } },
  'qa-apply': (el) => applyQa(el.dataset.where, el.dataset.fid),
  'qa-settings': () => {
    if (state.editor?.dirty && state.editor.where === 'verify' && !window.confirm('Leave without saving this receipt?')) return;
    if (state.editor?.where === 'sheet') closeModal();
    if (state.editor?.where === 'verify') state.editor = null;
    setSub('settings', 'gemini');
    state.tab = 'settings'; LS.set('tab', 'settings'); render();
    $('#gemini-card')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  },
  'gemini-save': (el) => {
    const id = el.dataset.id || aiPrefs.provider().id;
    const p = ai.providerById(id);
    const v = ($('#gm-key')?.value || '').trim();
    const remember = !!$('#gm-remember')?.checked;
    if (id === 'custom') {
      const base = ai.normalizeBaseUrl($('#ai-base')?.value || '');
      if (base && !/^https?:\/\//i.test(base)) return toast('The base URL must start with https:// (or http:// for a local Ollama).', 'warn');
      LS.set('aiCustomBaseUrl', base);
      if (v || providerKey(id)) setProviderKey(id, v || providerKey(id), remember);
      state.geminiTest = null;
      toast(base ? 'Saved the custom AI endpoint in this browser.' : 'Cleared the custom AI endpoint.');
      return render();
    }
    if (!v && !providerKey(id)) return toast(`Paste your ${p.shortName} API key first.`, 'warn');
    setProviderKey(id, v || providerKey(id), remember);
    state.geminiTest = null;
    const looksOdd = id === 'gemini' && v && !/^AIza[\w-]{30,}$/.test(v);
    toast(v ? (looksOdd ? 'Saved. That does not look like a usual Gemini key (they start with AIza); use Test to check it.' : `Saved your ${p.shortName} API key in this browser.`) : 'Updated where the key is kept.', looksOdd ? 'warn' : 'ok');
    render();
  },
  'gemini-models': (el) => loadProviderModels(el.dataset.id || aiPrefs.provider().id),
  'gemini-test': (el) => testProvider(el.dataset.id || aiPrefs.provider().id, ($('#gm-key')?.value || '').trim()),
  'gemini-clear': (el) => { const id = el.dataset.id || aiPrefs.provider().id; setProviderKey(id, '', false); state.geminiTest = null; toast(`Removed the ${ai.providerById(id).shortName} API key from this browser.`); render(); },
  'ai-pick': (el) => { state.aiPick = el.dataset.id; state.geminiTest = null; render(); },
  'ai-activate': (el) => { LS.set('aiProvider', el.dataset.id); toast(`${ai.providerById(el.dataset.id).displayName} is now the active AI provider.`); render(); },
  'free-rider-reset': () => { router.reset(); toast('Free-Rider cooldowns cleared.'); render(); },
  'qa-offline': (el) => runQa(el.dataset.where, { offline: true }),
  'alert-fix': (el) => applyAlertFix(el.dataset.field),
  'use-category': (el) => { state.editor.draft.category = el.dataset.v; state.editor.dirty = true; rerenderEditorInPlace(); },
  'ins-set': (el) => { state.insights[el.dataset.k] = el.dataset.v; saveInsights(); render(); },
  'ins-reset': () => { state.insights = { ...ins.DEFAULT_CRITERIA, filtersOpen: state.insights.filtersOpen }; saveInsights(); render(); },
  'ins-pick-category': (el) => { state.insights.category = el.dataset.v; saveInsights(); gotoTab('insights', 'insights', 'browse'); },
  'ins-pick-supplier': (el) => { state.insights.supplierKey = el.dataset.v; saveInsights(); gotoTab('insights', 'insights', 'browse'); },
  'trend-ai': () => { if (!aiReady()) return actions['qa-settings'](); runTrendAi(insightsClaims(), insightsScope()); },
  'build-pack': () => buildAccountantPack(),
  'imp-file': () => { const input = $('#imp-input'); if (input) { input.value = ''; input.click(); } },
  'imp-drive': () => pickDriveTxt(),
  'imp-sample': () => loadValidationBuffer(new TextEncoder().encode(sampleValidationText()).buffer, 'Purchase_Ver_1.1_sample.txt', 'the demo'),
  'imp-clear': () => { state.imp = null; render(); },
  'imp-filter': (el) => { if (state.imp) { state.imp.filter = el.dataset.filter; render(); } },
  'imp-mark': () => importMarkReported(),
  'imp-add': () => importAddMissing(),
  'export-csv': () => download(`RRA_VAT_Audit_Ledger_${state.file.period}_${Date.now()}.csv`, core.buildAnnexureCsv(reportClaims()), 'text/csv'),
  'export-everything': () => download(`RRA_VAT_All_Claims_${core.todayIso()}.csv`, core.buildAnnexureCsv(state.claims), 'text/csv'),
  tag: (el) => {
    const reported = el.dataset.r === '1';
    if (el.dataset.by === 'period') {
      const p = $('#tag-period').value;
      return guardedTag(state.claims.filter((c) => p === 'ALL' || c.claimPeriod === p), reported, periodLabel(p));
    }
    if (el.dataset.by === 'invoice') {
      const a = $('#tag-inv-from').value, b = $('#tag-inv-to').value;
      if (!a || !b) return toast('Pick both invoice dates.', 'warn');
      return guardedTag(state.claims.filter((c) => { const d = core.normalizeComparableDate(c.invoiceDate); return d && d >= a && d <= b; }), reported, `invoices ${a} to ${b}`);
    }
    const a = $('#tag-scan-from').value, b = $('#tag-scan-to').value;
    if (!a || !b) return toast('Pick both scan dates.', 'warn');
    const from = new Date(`${a}T00:00:00`).getTime(), to = new Date(`${b}T23:59:59`).getTime();
    return guardedTag(state.claims.filter((c) => c.localCreatedAtMs >= from && c.localCreatedAtMs <= to), reported, `scans ${a} to ${b}`);
  },
  'save-profile': async () => {
    const p = {
      ...state.profile,
      buyerName: $('#pf-name')?.value ?? state.profile.buyerName, buyerTin: $('#pf-tin')?.value ?? state.profile.buyerTin,
      buyerPhone: $('#pf-phone')?.value ?? state.profile.buyerPhone, rraPortalUrl: $('#pf-portal')?.value ?? state.profile.rraPortalUrl,
      sheetsUrl: $('#pf-sheets')?.value ?? state.profile.sheetsUrl, autoSync: $('#pf-auto') ? $('#pf-auto').checked : state.profile.autoSync
    };
    if (p.sheetsUrl.trim() && !core.validateWebhookUrl(p.sheetsUrl).ok) return toast(core.validateWebhookUrl(p.sheetsUrl).error, 'warn');
    if (p.buyerTin && core.digits(p.buyerTin).length !== 9) toast('Buyer TIN should have 9 digits.', 'warn');
    await run(store.saveProfile(p), 'Profile saved. The phone picks it up too.');
  },
  'test-sheets': () => testSheets($('#pf-sheets').value),
  'sync-pending': () => syncToSheets(state.claims.filter((c) => c.verified && c.syncStatus !== 'SYNCED')),
  'connect-gdrive': async () => {
    try { await connectDrive(); toast('Google Drive connected for this session.'); photoCache.clear(); render(); $$('dialog.modal').forEach((d) => hydratePhotos(d)); }
    catch (e) { toast(`Google Drive: ${e.message}`, 'error'); }
  },
  'disconnect-gdrive': () => {
    if (drive.token && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(drive.token, () => {});
    drive.token = null; drive.exp = 0; LS.del('driveGranted'); photoCache.clear(); render(); toast('Google Drive disconnected.');
  },
  'connect-dropbox': () => connectDropbox(),
  'disconnect-dropbox': () => { LS.del('dropboxRefresh'); dbx.access = null; photoCache.clear(); render(); toast('Dropbox disconnected in this browser.'); },
  'save-photo-settings': () => { LS.set('dropboxAppKey', $('#pf-dbx').value.trim()); LS.set('googleClientId', $('#pf-gcid').value.trim()); toast('Saved in this browser.'); render(); },
  'clear-samples': async () => {
    const ids = state.claims.filter((c) => c.sourceType === 'SAMPLE').map((c) => c.id);
    if (await confirmBox(`Delete ${ids.length} demo claim(s) created by the phone app at first sign-in?`, 'Delete', true)) run(store.deleteClaims(ids), 'Demo claims deleted.');
  },
  'sign-out': async () => { await store.signOut(false); try { sessionStorage.removeItem(GEMINI_KEY); } catch { /* ignore */ } location.reload(); },
  'sign-out-clear': async () => { await store.signOut(true); try { sessionStorage.removeItem(GEMINI_KEY); Object.keys(localStorage).filter((k) => k.startsWith('vatscan.')).forEach((k) => localStorage.removeItem(k)); } catch { /* ignore */ } location.reload(); }
};

const changeActions = {
  'scan-period': (el) => { state.scans.period = el.value; render(); },
  'select-claim': (el) => { el.checked ? state.scans.selected.add(el.dataset.id) : state.scans.selected.delete(el.dataset.id); const bar = $('.bulk'); if (bar) bar.outerHTML = bulkBar(); },
  'file-period': (el) => { state.file.period = el.value; render(); },
  'file-unreported': (el) => { state.file.onlyUnreported = el.checked; render(); },
  'file-verified': (el) => { state.file.verifiedOnly = el.checked; render(); },
  'file-mark': (el) => { state.file.markReported = el.checked; },
  'imp-input': (el) => readLocalTxt(el.files?.[0]),
  'gemini-model': (el) => { aiPrefs.setModel(el.dataset.id || aiPrefs.provider().id, el.value); state.geminiTest = null; if (state.tab === 'settings') render(); },
  'free-rider': (el) => { LS.set('freeRider', el.checked); render(); },
  'free-rider-strategy': (el) => { LS.set('freeRiderStrategy', el.value); render(); },
  'free-rider-alt': (el) => { LS.set('freeRiderAltModels', el.checked); },
  lang: (el) => { LS.set('lang', el.value); document.documentElement.lang = el.value; render(); },
  'ins-sort': (el) => { state.insights.sortBy = el.value; saveInsights(); render(); },
  'ins-supplier': (el) => { state.insights.supplierKey = el.value || null; saveInsights(); render(); },
  'ins-category': (el) => { state.insights.category = el.value || null; saveInsights(); render(); },
  'verified-period': (el) => { state.verified.period = el.value; render(); },
  'gemini-enabled': (el) => { LS.set('geminiQa', el.checked); render(); },
  'gemini-history': (el) => { LS.set('geminiHistory', el.checked); },
  theme: (el) => { LS.set('theme', el.value); applyTheme(); }
};

function applyTheme() {
  const t = LS.get('theme', 'system');
  if (t === 'system') document.documentElement.removeAttribute('data-theme');
  else document.documentElement.setAttribute('data-theme', t);
}

// ---------------------------------------------------------------- events

document.addEventListener('click', (e) => {
  const tab = e.target.closest('#tabrow [data-tab]');
  if (tab) {
    if (state.editor?.dirty && state.editor.where === 'verify' && tab.dataset.tab !== 'verify' && !window.confirm('Leave without saving this receipt?')) return;
    if (state.editor?.where === 'verify') state.editor = null;
    state.tab = tab.dataset.tab; LS.set('tab', state.tab); state.staleNotice = false; render(); window.scrollTo(0, 0); return;
  }
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const fn = actions[el.dataset.action];
  if (fn) { e.preventDefault(); fn(el, e); }
});

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.actionChange && changeActions[el.dataset.actionChange]) return changeActions[el.dataset.actionChange](el);
  if (el.dataset.cfg) {
    const k = el.dataset.cfg;
    state.file.cfg[k] = el.type === 'number' ? Number(el.value) : el.value;
    LS.set('txtCfg', state.file.cfg);
    render();
    return;
  }
  if (el.dataset.f && state.editor) { readEditorInput(el); refreshQa(); }
});

// Drag a .txt validation file onto the File tab's drop zone. Files dropped elsewhere are ignored
// so the browser does not navigate away from the app.
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
document.addEventListener('dragover', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  const zone = e.target.closest?.('#import-drop');
  $$('#import-drop').forEach((z) => z.classList.toggle('over', z === zone));
  if (e.dataTransfer) e.dataTransfer.dropEffect = zone ? 'copy' : 'none';
});
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) $$('#import-drop').forEach((z) => z.classList.remove('over')); });
document.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  $$('#import-drop').forEach((z) => z.classList.remove('over'));
  if (e.target.closest?.('#import-drop')) readLocalTxt(e.dataTransfer.files[0]);
  else if (state.tab === 'file') toast('Drop the file on the "Check a validation file" box.', 'warn');
});

let insightsTimer = null;
document.addEventListener('toggle', (e) => { if (e.target.dataset?.actionToggle === 'ins-filters') state.insights.filtersOpen = e.target.open; }, true);
document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.id === 'code-q') { state.code.q = el.value; const box = $('#code-results'); if (box) box.innerHTML = codeResults(el.dataset.kind); return; }
  if (el.id === 'verified-q') { state.verified.q = el.value; const at = el.selectionStart; render(); const n = $('#verified-q'); if (n) { n.focus(); n.setSelectionRange(at, at); } return; }
  if (el.id === 'ins-q' || el.id === 'ins-min' || el.id === 'ins-max') {
    if (el.id === 'ins-q') state.insights.searchQuery = el.value;
    else { const n = Number(String(el.value).replace(/[^\d.]/g, '')); state.insights[el.id === 'ins-min' ? 'minAmountRwf' : 'maxAmountRwf'] = el.value.trim() && isFinite(n) ? n : null; }
    saveInsights();
    const id = el.id, at = el.selectionStart;
    clearTimeout(insightsTimer);
    insightsTimer = setTimeout(() => { render(); const n2 = $(`#${id}`); if (n2) { n2.focus(); try { n2.setSelectionRange(at, at); } catch { /* number-like input */ } } }, 250);
    return;
  }
  if (el.id === 'scan-q') {
    state.scans.q = el.value;
    const list = $('#scan-list');
    if (list) { list.innerHTML = scanList(); updateQaCard('scans'); return; }
    const at = el.selectionStart; render(); const n = $('#scan-q'); if (n) { n.focus(); n.setSelectionRange(at, at); }
    return;
  }
  if (el.id === 'cf-tin') { state.codeForm.tin = el.value; const n = $('#cf-tin-count'); if (n) n.textContent = `${core.digits(el.value).length}/9 digits`; }
  if (el.id === 'cf-name') state.codeForm.name = el.value;
  if (el.dataset.f && state.editor) { readEditorInput(el); refreshQa(); }
});

// ---------------------------------------------------------------- data flow

function onData(kind, data, fromCache) {
  if (kind === 'claims') { state.claims = data; state.fromCache = !!fromCache; state.syncError = false; }
  else if (kind === 'codes') state.codes = data;
  else if (kind === 'suppliers') state.suppliers = data;
  else if (kind === 'profile') { state.profileExists = !!data; state.profile = { ...DEFAULT_PROFILE, ...(data || {}) }; }
  state.loaded[kind] = true;
  if (state.editor?.dirty) {
    // Keep the form the user is typing in; refresh only the counts and lists around it.
    $('#tabrow') && render.light();
    if (state.editor.where === 'verify' && state.tab === 'verify') {
      const host = $('[data-editor]');
      const original = claimById(state.editor.id);
      if (host && original && original.updatedAtMs !== state.editor.baseUpdatedAt && !state.editor.savingSelf && !host.querySelector('.notice.warn')) {
        host.querySelector('.editor-form').insertAdjacentHTML('afterbegin', '<div class="notice warn">This claim changed on another device since you opened it. <button class="link" data-action="reload-editor">Load the latest</button> or save to overwrite.</div>');
      }
    }
    return;
  }
  if (state.editor?.where === 'sheet') {
    // Modal editor open but untouched: refresh it with the latest data.
    const c = claimById(state.editor.id);
    if (!c) { closeModal(); state.editor = null; }
    else if (c.updatedAtMs !== state.editor.baseUpdatedAt) {
      openEditor(c.id, 'sheet');
      const body = $('dialog.modal .modal-body');
      if (body) { body.innerHTML = editorHtml(state.editor); hydratePhotos(body); }
    }
  }
  if (document.activeElement && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) && $('#view').contains(document.activeElement)) {
    render.light();
    state.staleNotice = kind === 'claims';
    $('#banner') && renderBannerOnly();
    return;
  }
  render();
}

render.light = function () {
  const c = counts();
  $$('#tabrow [data-tab="verify"] span').forEach((s) => { s.innerHTML = `Verify${c.pending ? ` <i class="count">${c.pending}</i>` : ''}`; });
};
function renderBannerOnly() {
  if (state.mode === 'demo') return;
  $('#banner').innerHTML = state.staleNotice ? '<div class="notice">New data arrived from your phone. <button class="link" data-action="refresh-view">Refresh this view</button></div>' : '';
}

function onError(e, what) {
  console.error(what, e);
  state.syncError = true;
  toast(`Could not read your ${what}: ${firestoreMessage(e)}`, 'error');
  state.loaded[what] = true;
  render();
}

// ---------------------------------------------------------------- boot

function showAuth(message = '') {
  $('#auth').hidden = false;
  $('#app').hidden = true;
  $('#auth-msg').innerHTML = message;
}

function showApp() {
  $('#auth').hidden = true;
  $('#app').hidden = false;
  render();
}

async function startDemo() {
  state.mode = 'demo';
  store = createDemoStore();
  state.user = { uid: 'demo', email: 'demo@example.com' };
  store.subscribe(state.user, onData, onError);
  showApp();
}

async function boot() {
  applyTheme();
  document.documentElement.lang = lang();
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => { applyTheme(); if (state.mode) render(); });
  const params = new URLSearchParams(location.search);
  if (params.has('demo')) return startDemo();
  await handleDropboxRedirect();
  $('#btn-demo').addEventListener('click', () => { history.replaceState(null, '', '?demo'); startDemo(); });
  $('#btn-signin').disabled = true;
  try {
    store = await createFirebaseStore();
  } catch (e) {
    console.error(e);
    showAuth('<p class="error">Could not load Firebase. Check your connection and reload.</p>');
    return;
  }
  state.mode = 'firebase';
  $('#btn-signin').disabled = false;
  $('#btn-signin').innerHTML = '<span class="g" aria-hidden="true">G</span> Sign in with Google';
  $('#btn-signin').addEventListener('click', async () => {
    $('#auth-msg').textContent = '';
    try { await store.signIn(); }
    catch (e) {
      const code = e?.code || '';
      let msg = e?.message || 'Sign-in failed.';
      if (code.includes('unauthorized-domain')) msg = `This site (${location.hostname}) is not yet allowed to sign in. In the Firebase console for project ${FIREBASE_CONFIG.projectId}, open Authentication, Settings, Authorized domains, and add ${location.hostname}.`;
      else if (code.includes('popup-blocked')) msg = 'The browser blocked the sign-in window. Allow pop-ups for this site and try again.';
      else if (code.includes('popup-closed')) msg = 'The sign-in window was closed before finishing.';
      $('#auth-msg').innerHTML = `<p class="error">${esc(msg)}</p>`;
    }
  });
  store.onAuth((user) => {
    if (!user) { state.user = null; showAuth(); return; }
    state.user = user;
    state.loaded = { claims: false, codes: false, suppliers: false, profile: false };
    store.subscribe(user, onData, onError);
    preloadGis();
    showApp();
  });
}

boot();
