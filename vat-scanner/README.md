# KoraVAT — web companion

Web version of the KoraVAT Android app (repo EBM-App, formerly RRA VAT Scanner), served at **https://ebazine.github.io/vat-scanner/**.
It signs in with the same Google account and reads and writes the same Firestore data as the phone,
so receipts scanned on the phone appear here within seconds. Scanning stays on the phone.

Preview without an account: **https://ebazine.github.io/vat-scanner/?demo**

Author: Elies Bazine

## What it does

| Tab | On the web |
| --- | --- |
| Code | Active QR, new code (paste-the-SMS import, manual codes, MyRRA phone and TIN as the form wants them), merchants, history. Opens MyRRA in a new tab (a browser cannot request the code itself). |
| Verify | Queue of scanned receipts with the photo beside the fields. Quick Check (TIN, SDC receipt number, Total A-EX, Tax Class B, Total TAX B, total bill, equation line, quick fixes), EBM & Buyer (with the RRA receipt QR payload), QA Audit. Filing-deadline reminder in the last week before the 15th. |
| Verified | Approved receipts: VAT and base totals, period and search, Ready to file, Reported, All verified, "just approved" banner, Move back to Verify. |
| File | Export (Purchase_Ver_1.1.txt, split batches as ZIP, CSV, accountant monthly pack), Split Sets, Validate .txt (from this computer or Google Drive), Sheets Sync. |
| Insights | Claims & Insights: Browse & Sort (search, verification, supplier, category, time range, amount range, 11 sort orders), Plots & Stats, Trend Analysis (offline statistics plus an optional AI deep-dive). |
| Batch QA | Batch QA Audit (offline batch rules plus an optional AI list review) and Bulk Stage Tag (multi-select approve, report, unreport, Sheets, delete). |
| Settings | Account (language: English, Français, Ikinyarwanda), Taxpayer (shared with the phone), AI (Optional), Cloud Backup (Drive and Dropbox photos), Tutorial & Web. |

**Design.** The web uses the phone's KoraVAT design language: the Modern Rwanda Civic Minimal palette (light) and Calm Slate-Pine (dark), Outfit for titles, Plus Jakarta Sans for the interface and JetBrains Mono for TINs, receipt numbers and amounts, the KoraVAT logo and wordmark, the Rwanda civic ribbon (sky, gold, green), a Material 3 navigation bar (a navigation rail on wide screens) with the phone's icons, the sub-menu bar with breadcrumb and description, and the gradient hero cards with the Kigali hills motif. Fonts are self-hosted in `fonts/` (SIL Open Font License; licences included) and the logo sizes are in `icons/`.

**v2.0.0** brings the web in line with EBM-App 2.0 (`4633a04`, KoraVAT):

- **Offline RRA rules engine** (`ReceiptQaAnalyzer` and `LocalRuleAuditEngine`): 14 checks with a 0-100 readiness score and one-tap fixes, including the RRA receipt QR control (`ddmmyyyy#hhmmss#sdc_id#receipt#internal_data#signature` against date, SDC ID and receipt number), the 2-year claim window, claim period against invoice date, VAT-inclusive Tax B base, 10x amount slips against the supplier's history, the Law No. 049/2023 deductibility advisory and pipe characters that would break the .txt. Batch audits add duplicates, near-duplicates and supplier-name drift. No key needed.
- **SDC receipt numbers** keep `digits/digits` (single numbers allowed), with trailing letters and a leading `SDC.../` removed; dates are rejected.
- **10 standard categories** (Groceries, Restaurant & Café, Fuel & Transport, Utilities & Telecom, Office Supplies, Hardware & Materials, Equipment & IT, Health & Pharmacy, Services & Travel, Other & General). Old categories map to them in Insights, and an offline categorizer suggests Nature of Goods from the supplier's history and keywords.
- **Claims & Insights** (`ClaimsInsightsEngine`).
- **Accountant monthly pack** (`AccountantPackExporter`): KoraVAT_Accountant_Pack_<period>.zip with Purchase_Ver_1.1.txt, VAT_Spreadsheet_<period>.csv, a one-page KoraVAT_Summary_<period>.pdf and, if chosen, the receipt photos from Drive or Dropbox.
- **AI is optional** (`AiProviderConfig`, `MultiProviderAiService`, `FreeRiderRouter`): Gemini by default, or Claude, OpenAI, Mistral, DeepSeek, Grok, Kimi, GLM, OpenRouter, Groq or any OpenAI-compatible endpoint, each with its own key and model. Free-Rider mode cycles across the keys you saved (failover or round-robin, with backup models and cooldowns on rate limits). With AI off or no key, QA and goods summaries run offline. QA skill `RRA-VAT-QA-v1.1` (receipt-number rule updated).
- Phone-only parts not on the web: camera, ML Kit barcode/QR scanning, app lock, notifications, company workspaces (they only change the label on the phone).

## One-time setup

1. **Allow sign-in from GitHub Pages.** Firebase console, project `sanctions-451618`, Authentication, Settings, Authorized domains: add `ebazine.github.io`. Until then, sign-in shows an "unauthorized domain" message.
2. **Restrict the browser API key.** Google Cloud console, same project, Credentials: limit the key in `config.js` to the APIs it needs (Identity Toolkit, Token Service, Cloud Firestore). Check whether the Android app uses the same key before adding a website restriction.
3. **Photos from Google Drive** (once the phone uploads them): enable the Google Drive API, add the `drive.file` scope to the OAuth consent screen, and add `https://ebazine.github.io` to the Authorized JavaScript origins of the web OAuth client in `config.js`.
   **Validation files from Google Drive** also need the Google Picker API enabled and allowed on the browser API key (API restrictions), because the picker is loaded with that key. The picker grants `drive.file` access only to the file you choose.
4. **AI (optional)**: Settings, AI (Optional): pick a provider, paste its key, then tick *Use AI*. Gemini keys come from Google AI Studio. The key stays in this browser (this tab only, or remembered if you tick it) and is never written to Firestore, so the phone keeps its own key. Running a check sends the receipt details, your buyer name and TIN and, with cross-checking on, a summary of earlier suppliers to Google's Gemini API.
5. **Photos from Dropbox** (optional): create a Dropbox app with App folder access, add `https://ebazine.github.io/vat-scanner/` as a redirect URI, then paste the app key under Settings, Receipt photos, Advanced.

## Depends on the Android app

- Photos show here only after the phone uploads them to Drive or Dropbox and writes `photoProvider`, `photoFileId`, `photoName` and `photoMime` on the claim. Until then each receipt shows "Photo is on the phone only".
- The web writes only fields the current `firestore.rules` allow. It does not send `lastClient` until the rules accept it.

## Files

- `index.html` — page and styles
- `app.js` — sign-in, live Firestore data, the seven tabs, Drive and Dropbox photo access, Sheets
- `insights.js` — Claims & Insights (port of `ClaimsInsightsEngine.kt`)
- `ai.js` — optional AI providers, requests and Free-Rider routing (ports of `AiProviderConfig.kt`, `MultiProviderAiService.kt`, `FreeRiderRouter.kt`)
- `vat-core.js` — filing logic ported from the Kotlin code (TXT and CSV export, batch splitting, duplicate guard, QA checks, SMS parser, validation-file checks, Gemini QA prompts and answer parsing)
- `config.js` — Firebase project, named database, OAuth client and pinned library versions
- `tests/v2.test.mjs` — ports of the phone's 2.0 tests (rules engine, QR, categories, insights, Free-Rider)
- `tests/vat-core.test.mjs` — parity tests mirroring `VatLogicUnitTest.kt`, plus validation-file and Gemini QA tests (ports of the phone's `RraVatQaSkill` tests); run `node --test vat-scanner/tests/vat-core.test.mjs`

## Security notes

- Data is protected by Google sign-in and the owner-only Firestore rules; the values in `config.js` identify the project and are not passwords.
- All apps on `ebazine.github.io` share one browser origin, so they can read each other's browser storage, including the sign-in session. Keep untrusted scripts out of the other apps on this site.
- A Dropbox refresh token, if you connect Dropbox, is kept in this browser only. "Sign out and clear this browser" removes it with the offline data copy.
