# RRA VAT Scanner — web companion

Web version of the EBM-App Android app, served at **https://ebazine.github.io/vat-scanner/**.
It signs in with the same Google account and reads and writes the same Firestore data as the phone,
so receipts scanned on the phone appear here within seconds. Scanning stays on the phone.

Preview without an account: **https://ebazine.github.io/vat-scanner/?demo**

Author: Elies Bazine

## What it does

| Tab | On the web |
| --- | --- |
| Code | Active purchase code with QR, paste-the-SMS import, manual codes, history, frequent suppliers. Opens MyRRA in a new tab (a browser cannot request the code itself). |
| Verify | Queue of scanned receipts, receipt photo beside the fields, the same 9 QA checks as the phone, Auto 18%, duplicate guard, approve, save draft, approve all clean receipts, manual claims. |
| Scans | All receipts by stage (Scanned, Recorded, Reported), period and search filters, bulk approve, mark reported or unreported, send to Sheets, delete. |
| File | Filing deadline, Purchase_Ver_1.1.txt export (single file, split batches as ZIP), CSV ledger, mark reported by period, invoice dates or scan dates. **Check a validation file**: load a Purchase_Ver_1.1.txt from this computer (button or drag and drop) or Google Drive, see every line RRA would reject, compare the lines with the register, mark matching receipts reported and add missing lines as approved manual receipts. Exports always skip reported, unapproved and duplicate invoices. |
| Settings | Taxpayer profile (shared with the phone), Google Sheets web app, Gemini AI quality check, Drive and Dropbox connections, theme. |

Each tab is split into sections like the phone's sub-menus: **Code** (Get code, Merchants, History, with one search for merchants by name, TIN or category and for codes), **Scans** (Invoices, Summary & QA), **File** (Export, Split & QA with declaration status and input VAT by category, Validate .txt) and **Settings** (Profile, AI & Cloud, History).

**AI goods summary** (port of `GeminiService.summarizeInvoiceGoods`): the ✦ button next to *Nature of goods* asks Gemini for a 2-6 word generic category for all items on the receipt (for example "Groceries & Cleaning"), never item or brand names. Without line items it sends the receipt photo from Drive or Dropbox. Column 4 now falls back to the category, not the first item name, as on the phone.

**Gemini AI quality check** (same `RRA-VAT-QA-v1.0` review as the phone's `RraVatQaSkill`): *Gemini scan QA* in the receipt editor (suggestions fill the form; you still save or approve), *Gemini list QA* on the Scans list and *Pre-filing Gemini QA* on the File tab's export batch (suggestions save straight to the receipt). Same reviewer instructions, request, answer format, model choice, fallback to Gemini 2.5 Flash, and history cross-check as the phone. In the demo without a key, the cards show a sample answer and Gemini is not called.

## One-time setup

1. **Allow sign-in from GitHub Pages.** Firebase console, project `sanctions-451618`, Authentication, Settings, Authorized domains: add `ebazine.github.io`. Until then, sign-in shows an "unauthorized domain" message.
2. **Restrict the browser API key.** Google Cloud console, same project, Credentials: limit the key in `config.js` to the APIs it needs (Identity Toolkit, Token Service, Cloud Firestore). Check whether the Android app uses the same key before adding a website restriction.
3. **Photos from Google Drive** (once the phone uploads them): enable the Google Drive API, add the `drive.file` scope to the OAuth consent screen, and add `https://ebazine.github.io` to the Authorized JavaScript origins of the web OAuth client in `config.js`.
   **Validation files from Google Drive** also need the Google Picker API enabled and allowed on the browser API key (API restrictions), because the picker is loaded with that key. The picker grants `drive.file` access only to the file you choose.
4. **Gemini AI quality check and goods summary** (optional): Settings, AI & Cloud, Gemini AI quality check: paste a key from Google AI Studio. The key stays in this browser (this tab only, or remembered if you tick it) and is never written to Firestore, so the phone keeps its own key. Running a check sends the receipt details, your buyer name and TIN and, with cross-checking on, a summary of earlier suppliers to Google's Gemini API.
5. **Photos from Dropbox** (optional): create a Dropbox app with App folder access, add `https://ebazine.github.io/vat-scanner/` as a redirect URI, then paste the app key under Settings, Receipt photos, Advanced.

## Depends on the Android app

- Photos show here only after the phone uploads them to Drive or Dropbox and writes `photoProvider`, `photoFileId`, `photoName` and `photoMime` on the claim. Until then each receipt shows "Photo is on the phone only".
- The web writes only fields the current `firestore.rules` allow. It does not send `lastClient` until the rules accept it.

## Files

- `index.html` — page and styles
- `app.js` — sign-in, live Firestore data, the five tabs, Drive and Dropbox photo access, Sheets
- `vat-core.js` — filing logic ported from the Kotlin code (TXT and CSV export, batch splitting, duplicate guard, QA checks, SMS parser, validation-file checks, Gemini QA prompts and answer parsing)
- `config.js` — Firebase project, named database, OAuth client and pinned library versions
- `tests/vat-core.test.mjs` — parity tests mirroring `VatLogicUnitTest.kt`, plus validation-file and Gemini QA tests (ports of the phone's `RraVatQaSkill` tests); run `node --test vat-scanner/tests/vat-core.test.mjs`

## Security notes

- Data is protected by Google sign-in and the owner-only Firestore rules; the values in `config.js` identify the project and are not passwords.
- All apps on `ebazine.github.io` share one browser origin, so they can read each other's browser storage, including the sign-in session. Keep untrusted scripts out of the other apps on this site.
- A Dropbox refresh token, if you connect Dropbox, is kept in this browser only. "Sign out and clear this browser" removes it with the offline data copy.
