# Response to the external review of framework v3

The review rated v3 at 7.3/10 and listed 20 technical issues plus methodological recommendations. Each technical point was checked against the v3 workbook and found to be accurate. Lod replaces the workbook rather than patching it: a web app with a tested decision engine removes whole classes of spreadsheet failure (unprotected formulas, disabled validation, fixed ranges, text-matching).

Every critical and high issue is encoded as a test in `tests/engine.test.ts` using the reviewer's own counter-example.

## Technical issues

| # | Issue | Response in Lod |
|---|---|---|
| 1 | Approval possible with incomplete assessments | `readiness()` runs up to 15 checks, depending on the engagement; any failing check gives *Incomplete*. Test: one rated control cannot produce approval. |
| 2 | Open gate does not prevent approval | An open requirement fails the readiness check; a failed one gives *Reject — basic requirements* before anything else. |
| 3 | All gate requirements can be N/A | Only the state-aid requirement may be N/A, and only with a reason. |
| 4 | Critical findings do not block approval | An open critical finding without a management decision gives *Escalate*. |
| 5 | Verified ratings without evidence references | *Verified* needs a document reference, its location and an observation; otherwise the rating is capped at 3 or 2. |
| 6 | Floor controls excluded without justification | N/A needs a reason; floor and critical controls also need an approver and a date. |
| 7 | Sample of 60 exceeds 40 rows | No fixed rows. Sample size follows the context level; sample numbers are drawn from a recorded seed. |
| 8 | Incomplete tests counted as completed | A test counts only when all six attributes are answered. |
| 9 | Missing linked assessments give strong coverage | Coverage is *strong* only when every linked control is rated and the lowest is 4 or 5. |
| 10 | Fixed output capacities omit items | Outputs are lists without limits. |
| 11 | Multi-level transfers double counted | Forwarding is a tree; first-step and onward amounts are reported separately. |
| 12 | Audit recurrence by category only | Same-category observations raise an *alert*; the controller classifies it (same issue, same cause, ineffective response, or not recurring). |
| 13 | Partial context gives a final risk level | An incomplete profile gives no level; unknown factors need a note. |
| 14 | Context override without justification | An override needs a reason. |
| 15 | R.06 applies to an MFI without the Rwanda overlay | R.06 replaced by a generic microfinance control (F.23) under the MFI module; the Rwanda overlay is separate. |
| 16 | Closed critical findings still affect follow-up verdicts | Only open critical findings without a decision count. |
| 17 | Formula cells unprotected | No formulas to break: the logic is code, under test. |
| 18 | Validation alerts disabled | Inputs are typed controls; invalid states are rejected by the engine and shown as failed checks. |
| 19 | New controls need fixed ranges extended | The library is a JSON file; views and logic read it dynamically. |
| 20 | Verdict depends on matching English text | Stable verdict codes (`APPROVE`, `CONDITIONAL`, `ESCALATE` …) with labels kept apart. |

## Methodological recommendations

| Recommendation | Response |
|---|---|
| Separate design from operating effectiveness | Rated separately; effective = min(design, operation, evidence cap). "Not yet testable" caps at 3. |
| Reconsider averages | Weakest-link domain conclusions; averages shown for information only. |
| Governance and management override | O.11 management override; founder-dominance questions in O.03/O.04. |
| Financial viability and liquidity | Financial health page with 11 indicators and adjustable limits. |
| Additional financial controls | F.17–F.23. |
| Disbursement readiness | Per tranche, eight questions, four of them key. |
| Procurement lifecycle and fraud indicators | P.06–P.09, ten procurement fraud indicators, a procurement test sheet. |
| HR and payroll | H.06–H.10 and nine payroll tests. |
| Operational capacity and value for money | V.01–V.07 and a delivery check against reported progress. |
| Third-party due diligence | Due diligence, screening and audit arrangement for each forwarding recipient; Varde linked for screening. |
| Integrity controls | C.10, plus links from each corruption locus to the Bestiary. |
| ISRS 4400 role | Guide section 9: agreed-upon procedures give factual findings, not assurance. |
| Findings and accountability | Five-part findings, several actions each, owners, deadlines, extensions with reasons, verified closure, risk acceptance by a named authority. |
| Information security and personal data | Local-only storage, CSP without network access, encrypted export, guidance against recording survivors or whistleblowers. |
| Hierarchy of requirements | Authority tag and source on every control. |
| Reconcile guide and tool | The guide describes the engine's actual rules; checked when written. |
| Management dashboard | The Overview shows the next step, the recommendation and deadlines; key figures, domains with previous ratings and follow-up intensity are one click below. Remaining checks are on the Result page. |
| Avoid indiscriminate expansion | Core and extended depth; modules switched on by partner type. A core full appraisal has 96 controls before modules. |

## Not yet done

- **Pilot on five partner profiles** (small national NGO, large INGO, multi-level forwarder, public institution, high-risk partner with past findings).
- **Calibration:** two controllers assessing the same case independently.
- **Independent review** of the method and the code.
- **Donor references** are generic; check each against the rules of the donor concerned before use in a decision.
