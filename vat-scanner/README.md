# RRA VAT Scanner — web companion

Web version of the EBM-App Android app, served at **https://ebazine.github.io/vat-scanner/**.
It signs in with the same Google account and reads and writes the same Firestore data as the phone,
so receipts scanned on the phone appear here within seconds. Scanning stays on the phone.

Preview without an account: **https://ebazine.github.io/vat-scanner/?demo**

Author: Elies Bazine

## What it does

| Tab | On the web |
| --- | --- |
| Code | Active QR, new code (paste-the-SMS import, manual codes, MyRRA phone and TIN as the form wants them), merchants, history. Opens MyRRA in a new tab (a browser cannot request the code itself). |
| Verify | Queue of scanned receipts with the photo beside the fields. Quick Check (TIN, SDC receipt number, Total A-EX, Tax Class B, Total TAX B, total bill, with the equation line and quick fixes), EBM & Buyer, AI Audit (the 10 QA checks and Gemini). Approve, save draft, approve all clean receipts, manual claims. |
| Verified | Approved receipts: VAT and base totals, period and search, Ready to file, Reported, All verified, "just approved" banner, Move back to Verify. |
| File | Export (Purchase_Ver_1.1.txt, split batches as ZIP, CSV), Split Sets, Validate .txt (from this computer or Google Drive), Sheets Sync. |
| Scans | All scans: Claims, Summary (stages, bulk approve, mark reported, send to Sheets, delete), AI Audit. |
| Settings | Account, Taxpayer (shared with the phone), Gemini AI (model picker), Cloud Backup (Drive and Dropbox photos), Tutorial & Web. |

Sections follow the phone's sub-menus. **v1.4.0** brings the web in line with EBM-App `3c095af`: the Verified tab, the EBM tax-class model (Total A-EX exempt 0%, Tax Class B, Total TAX B = 18% on class B only), SDC receipt numbers as `digits/digits` with trailing letters stripped and the SDC ID kept separately, the TIN database and TIN-to-SDC history checks, QA skill `RRA-VAT-QA-v1.1`, SDC machine IDs no longer counted as an invoice identifier by the duplicate guard, the 12 Gemini model options with *Load models from my key*, and the MyRRA phone format without +250. Phone-only parts (camera, auto-crop, OCR overlay, tutorial mode, receipt reconciliation after extraction) are not on the web.

**AI goods summary** (port of `GeminiService.summarizeInvoiceGoods`): the ✦ button next to *Nature of goods* asks Gemini for a 2-6 word generic category for all items on the receipt (for example "Groceries & Cleaning"), never item or brand names. Without line items it sends the receipt photo from Drive or Dropbox. Column 4 now falls back to the category, not the first item name, as on the phone.

**Gemini AI quality check** (same `RRA-VAT-QA-v1.1` review as the phone's `RraVatQaSkill`): *Gemini scan QA* in the receipt editor (suggestions fill the form; you still save or approve), *Gemini list QA* on the Scans list and *Pre-filing Gemini QA* on the File tab's export batch (suggestions save straight to the receipt). Same reviewer instructions, request, answer format, model choice, fallback to Gemini 2.5 Flash, and history cross-check as the phone. In the demo without a key, the cards show a sample answer and Gemini is not called.

## One-time setup

1. **Allow sign-in from GitHub Pages.** Firebase console, project `sanctions-451618`, Authentication, Settings, Authorized domains: add `ebazine.github.io`. Until then, sign-in shows an "unauthorized domain" message.
2. **Restrict the browser API key.** Google Cloud console, same project, Credentials: limit the key in `config.js` to the APIs it needs (Identity Toolkit, Token Service, Cloud Firestore). Check whether the Android app uses the same key before adding a website restriction.
3. **Photos from Google Drive** (once the phone uploads them): enable the Google Drive API, add the `drive.file` scope to the OAuth consent screen, and add `https://ebazine.github.io` to the Authorized JavaScript origins of the web OAuth client in `config.js`.
   **Validation files from Google Drive** also need the Google Picker API enabled and allowed on the browser API key (API restrictions), because the picker is loaded with that key. The picker grants `drive.file` access only to the file you choose.
4. **Gemini AI quality check and goods summary** (optional): Settings, Gemini AI, Gemini AI quality check: paste a key from Google AI Studio. The key stays in this browser (this tab only, or remembered if you tick it) and is never written to Firestore, so the phone keeps its own key. Running a check sends the receipt details, your buyer name and TIN and, with cross-checking on, a summary of earlier suppliers to Google's Gemini API.
5. **Photos from Dropbox** (optional): create a Dropbox app with App folder access, add `https://ebazine.github.io/vat-scanner/` as a redirect URI, then paste the app key under Settings, Receipt photos, Advanced.

## Depends on the Android app

- Photos show here only after the phone uploads them to Drive or Dropbox and writes `photoProvider`, `photoFileId`, `photoName` and `photoMime` on the claim. Until then each receipt shows "Photo is on the phone only".
- The web writes only fields the current `firestore.rules` allow. It does not send `lastClient` until the rules accept it.

## Files

- `index.html` — page and styles
- `app.js` — sign-in, live Firestore data, the six tabs, Drive and Dropbox photo access, Sheets
- `vat-core.js` — filing logic ported from the Kotlin code (TXT and CSV export, batch splitting, duplicate guard, QA checks, SMS parser, validation-file checks, Gemini QA prompts and answer parsing)
- `config.js` — Firebase project, named database, OAuth client and pinned library versions
- `tests/vat-core.test.mjs` — parity tests mirroring `VatLogicUnitTest.kt`, plus validation-file and Gemini QA tests (ports of the phone's `RraVatQaSkill` tests); run `node --test vat-scanner/tests/vat-core.test.mjs`

## Security notes

- Data is protected by Google sign-in and the owner-only Firestore rules; the values in `config.js` identify the project and are not passwords.
- All apps on `ebazine.github.io` share one browser origin, so they can read each other's browser storage, including the sign-in session. Keep untrusted scripts out of the other apps on this site.
- A Dropbox refresh token, if you connect Dropbox, is kept in this browser only. "Sign out and clear this browser" removes it with the offline data copy.
