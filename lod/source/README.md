# Lod

*Hold a plumb line to the partner.*

Lod assesses a cooperation partner's capacity and internal control across the grant cycle: full appraisal, amendment, spot check and follow-up of controls. It checks the basic requirements first, rates controls on evidence, and recommends a decision with conditions, dialogue issues, a risk register and a follow-up plan.

Live: <https://ebazine.github.io/lod/> · Guide: <https://ebazine.github.io/lod/guide.html>

A personal project by Elies Bazine. It does not represent my employer. It is not tied to any particular donor: references are to "the donor", and each requirement should be checked against the rules of the donor you work for.

## Five steps

1. **Set up** — the basics and, for a new appraisal, the basic requirements and the context risk. Both are optional for amendments, and the context risk also for spot checks, follow-ups and reviews.
2. **Rate controls** — all controls on one page, as a board or a table, then one question at a time, key controls first.
3. **Extra checks** — forwarding, audits, budget, financial health, a spot check, delivery and the corruption map, with the ones that fit first.
4. **Decide what to do** — red flags, findings, the action plan, risks and disbursement.
5. **Conclude** — the recommendation, lists to copy, the report and the sign-off.

The Overview always names the one thing to do next. On wide screens the steps hang on a line at the left, and the plumb marks where the next work is. **With the partner** gathers what is sent and what comes back. **Fill in from a file** gathers everything Lod can read on its own. **AI help** and **Find** are at the top of every page.

## Topics, sub-topics and questions

Each of the 14 topics is split into sub-topics with three or four short questions. Each question has points to follow up and what a good answer looks like. A sub-topic also says whom to ask, what to see, the warning signs, and what to expect at five levels of maturity. The answers support the ratings and never change them, but a high rating against weak answers has to be explained. The texts are in `src/data/deep`, one file per topic. See `docs/DESIGN.md`.

## Analysis

`Conclude → Analysis` shows how the ratings are spread, which types of area the review focused on, how deep each topic was reviewed, what the ratings rest on, and where these do not fit together. It is worked out from the answers and is included in the report. See `docs/DESIGN.md`.

The same ratings are also sorted by COSO 2013, ISO 31000:2018, the COSO/ACFE Fraud Risk Management Guide and the IIA (`src/engine/frameworks.ts`). The links are this application's own judgement, and not a statement of conformity.

## Self-assessment by the partner

Optional, and only for full appraisals and amendments. The partner answers up to 36 basic questions and some facts about itself in a form, as Word or fillable PDF, and Lod reads the returned file. The facts fill in the basics after you have checked them. The answers stand beside the controls, show where to start and where the partner's picture differs from yours. They never set a rating.

## Final report and action plan

Each recommendation has a priority, a management response, an agreed action, a responsible function, a deadline, proof of completion and a date for reporting to the donor. The partner answers in a form, as Word or fillable PDF, and Lod reads the returned file into the action plan. Lod makes the final report and an action plan for the partner as Word files, and blank templates of them. They carry your own logo if you add one, and never the one of Lod. Until the assessment is final, they can have a watermark: draft, confidential or both. See `docs/DESIGN.md`.

## Organisation, capacity and the level of practice

Posts and vacancies, six questions on administrative capacity, and a level of practice (Essential, Standard or Advanced) that decides what a control needs to be good enough. See the guide and `docs/DESIGN.md`.

## Slides

A PowerPoint presentation of the findings, before or after the management response. The version for the partner leaves out the donor's own measures, the conclusion, the comments on the answers and any finding where a suspicion is being reported. The version for the user's own organisation has everything and is marked as internal. The design is plain: flat fields in the user's two colours, wide margins, and a small coloured dot for severity. The text, shapes and tables can be changed in PowerPoint, and the whole text is in the speaker notes.

## Appearance

Seven colour schemes, or the two colours of the user's own organisation; text size, typeface, space, light or dark, and logo. The files that Lod makes use the same colours. A small file carries the look to a colleague. Lod adjusts the colours so that text stays readable.

## Password

A single assessment can have a password. It is then stored encrypted in the browser (AES-256-GCM, key from PBKDF2-SHA256 with 600,000 rounds) and locks by itself. A lost password cannot be recovered, and downloaded files are not covered by it.

## Type of organisation and support

Both follow the OECD DAC: the channels of delivery for the organisation and the co-operation modalities for the support. The lists are in `src/engine/dac.ts`.

## Key controls

Each floor and critical control has its own scale for the rules and another for what people do, a list of parts to tick, a real case to ask for, and room for the test: how many there were, how many were tested, how many failed and why. Without the test result it does not count as verified. A part that must hold limits the rating. Assessments made before version 3 keep the questions and scoring they were made with, and an open one can be moved over. See `docs/DESIGN.md`.

## Paper form

The questions can be printed, answered with a pen, scanned and read back (`Fill in from a file`, or the first page). Crosses are read automatically; handwriting is shown beside a field to type in; text typed into the PDF is read exactly. Everything happens in the browser. See `docs/DESIGN.md`.

## Audit reports

Audit reports and management letters (PDF, scan or photo, in English) can be uploaded under `Audits`. Lod finds the opinion, the auditor, the observations and key figures with fixed rules, shows the page and sentence behind each one, and adds only what the user accepts. Everything happens in the browser. See `docs/DESIGN.md`.

## What it does

- **Basic requirements gate.** A failed requirement means rejection, whatever else is found.
- **126 controls in 14 domains**, each tagged with its authority (law, agreement, donor rule, donor guidance, own methodology or good practice) and its source. 19 floor controls, 19 critical, 88 standard; 16 extended controls apply at high or very high context risk, or when the controller chooses.
- **Ratings capped by evidence.** Design and operating effectiveness are rated separately; the effective rating is the lower of the two, capped by the evidence status.
- **Weakest-link conclusions.** A floor or critical control at 1 makes a domain inadequate; averages are shown for information only.
- **Readiness checks** that must all pass before any positive recommendation. Negative conclusions and escalation are possible at any stage.
- **Modules:** forwarding of funds (as a tree, counted once), audits and management letters (recurrence alerts), budget screen, financial health, delivery check, corruption map linked to [The Bestiary](https://ebazine.github.io/bestiary/), and a spot check that starts with a five-minute quiz on where to look, of real items in 19 areas, with a five-minute quiz on where to look, a sample from the ledger (Excel or CSV), working papers in Word, cash counts, assets and payroll tests. It points to [Crookbook](https://ebazine.github.io/crookbook/) for deeper tests of QuickBooks books.
- **Red flags** — every warning sign from the checks needs a recorded decision.
- **Findings in five parts** with several actions each, closed only on verified evidence.
- **Outputs:** conditions precedent, special conditions, dialogue issues, Information Request List, review scope, management-letter points; a printable report; a draft decision summary.
- **Finalising** locks the case and records a SHA-256 fingerprint that can be verified later.

## AI help

The same page can also read the list of payments for a spot check and point out patterns worth a look. The instructions draw on forensic accounting, fraud examination and the Bestiary. Payees become codes before anything is sent, Lod drops patterns that name no payment in the list, and the user chooses what to add. A pattern is never a finding.

Optional. Claude, ChatGPT, Gemini or Mistral reads the partner's manuals and drafts answers, each with a quote and a page. Lod drops answers whose quote is not in the document, and the user accepts the rest one by one or by topic. For each task Lod suggests a model, with a stronger and a cheaper one beside it, and the user can choose any that the account offers. AI help never says that a rule is followed or that evidence is verified, and it takes no part in conclusions.

It can read the donor's own project documents: the agreement, the project document, an earlier appraisal and the budget, also in Excel. It takes out a description of the project, the payments, the budget by type of cost, and what the donor and the partner have promised each other, each with a quote and its place. The user checks every entry. The commitments stand under **Project and agreement**, next to the controls they bear on and in the report. They never change a rating, and it is the user who says whether they are met. It is not legal advice.

It can also read the user's notes from interviews with staff, such as the HR or procurement officer. The drafts cover the sub-topic questions and what people do in practice, say who said what, and point out when people contradict each other. Everything from an interview counts as told and not as proof, so the limit for answers without proof still holds. Names can be taken out before anything is sent.

## Privacy

Everything runs in the browser. Cases are stored in IndexedDB on the user's computer. The Content Security Policy forbids network connections (`connect-src 'none'`). The one exception is the optional AI help on `ai.html`, which may connect to the four AI services and nothing else. It sends the documents the user chooses, with the user's own key, after the user has confirmed. The key is never part of a case, an export or a report. Exports can be encrypted with AES-256-GCM, the key derived with PBKDF2-SHA256 (310,000 iterations).

## Develop

```sh
npm install
npm run dev      # local server
npm test         # decision-engine tests (Vitest)
npm run build    # type-check and build to dist/
bash scripts/release.sh   # build into the folder above, and keep the files of the four releases before
```

The build uses relative paths (`base: './'`), so `dist/` can be served from any folder. On the site it is copied to `/lod/`, and the Bestiary art is loaded from `../bestiary/art/`.

## Structure

```
src/engine/   decision logic, no UI — types, library, assess, modules, decide, steps (the guided process), demo
src/data/     control library and Bestiary extract (JSON)
src/views/    Overview, prepare, Controls, assess (extra checks), conclude, Report, admin
src/slides/   slides: plan.ts decides what goes on them, make.ts draws them
src/look.ts   appearance; src/lock.ts   encryption of one assessment
src/ui/       shared components
tests/        engine tests — each review counter-example is a test
docs/         design notes and the response to the external review
public/       guide page, fonts, licences
```

See [docs/DESIGN.md](docs/DESIGN.md) and [docs/REVIEW-RESPONSE.md](docs/REVIEW-RESPONSE.md).

## Licence

Code: MIT. Fonts: SIL Open Font License 1.1 (Familjen Grotesk, Atkinson Hyperlegible Next).
