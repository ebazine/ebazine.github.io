# Lod — design notes

## Name and idea

*Lod* is Swedish for plumb line: the simplest tool for checking whether something stands straight. The app holds the partner's controls against the donor's requirements and shows where they lean. Tagline: *Hold a plumb line to the partner.*

## Family

Lod sits beside three of my other oversight tools and links to them where the work continues:

| App | Role | Link from Lod |
|---|---|---|
| The Bestiary | Corruption archetypes as cards | Each corruption locus and many controls show the beasts they guard against |
| Crookbook | Forensic tests on QuickBooks data | Suggested from financial and procurement controls |
| Varde | Sanctions screening | Suggested from screening controls and forwarding recipients |

Lod borrows Varde's calm working layout (one task on the page, help beside it), and the Bestiary's art.

## Look

- **Logo:** the L is a wall and a floor, and a plumb hangs true beside it. `src/ui/Logo.tsx` draws it: `LodName` is the whole name, `Plumb` the plumb alone. On aubergine the letters are white and the plumb lime; on white the letters are aubergine and the plumb plum. Never set the name in another typeface beside the mark. Word and PDF files use `src/word/lod-mark.png`, drawn from the same shapes.
- **Palette:** aubergine (`#35122f`) for the frame, plum (`#8a3a7c`) for choices and links, and lime (`#d9ef4f`) for the plumb and the one thing to do next. Lime stands on dark ground only. Rating colours run red, amber, green and are always paired with a number or glyph, never colour alone.
- **Type:** Familjen Grotesk for headings and figures, as on the front page of the site; Atkinson Hyperlegible Next for text, chosen for reading long control descriptions. Both OFL.
- **Pills** carry a glyph (`✓ ! ✕ ○`) so status reads without colour.
- **Dark theme** follows the system or a toggle.
- **The user's own look** (`src/look.ts`): two colours, a main one and one for highlights. The rest of the palette is worked out from them in OKLCH. It keeps the lightness of Lod's own palette and moves it where the contrast would fall below 4.5:1, which a test checks for any pair of colours. Rating colours stay. Text size works through `rem`. The look is kept in local storage and not in the case. The paper form does not follow it, because the reader of scans expects fixed places and tones.
- **Responsive:** down to phone width; the steps shrink to their numbers and the help moves below the question.
- **Print:** the report page prints as an A4 document with the classification line.

## Structure

Version 2.0 replaced a sidebar with 21 equal entries by a guided process. The decision rules and the file format did not change.

**Principles**

1. *One thing to do next.* `nextStep()` turns the readiness checks into a single instruction with a button, on the Overview and on the first page.
2. *Five steps, always visible:* Set up → Rate controls → Extra checks → Decide what to do → Conclude. Each shows how far it has come. Nothing is locked; any step can be opened at any time.
3. *One question at a time.* A control is a full page: the question, what you saw, one table where the level is marked on paper and in practice, and what it is based on. The bar at the foot says what the rating counts as, and why.
4. *Key controls first.* A floor or critical control at 1 decides its topic, so rating those first shows the outcome earliest.
5. *Detail on demand.* Sources, frameworks, optional fields and method settings are folded away, never removed.
6. *Plain words, with the term of art beside them* ("I saw some of the evidence — partly verified"), so the report and the guide still match.
7. *Calm forms.* A coloured edge marks what still needs an answer. Red is kept for real problems.
8. *Undo instead of warnings.* Removing something offers Undo until the next change. Only deleting a whole assessment asks first.
9. *Suggest, never fill in.* Context answers that follow from the figures are marked "Fits your figures"; the controller still chooses.

Version 4.0 gave the later features a place of their own. The decision rules and the file format did not change.

- *The rail* (`src/ui/Shell.tsx`) holds the steps on a line, with the pages of the open step under it. The plumb hangs at the step of `nextStep()`, not at the page that is open. Below 1080 px the rail becomes a bar, a row of steps and a menu.
- *With the partner* and *Fill in from a file* (`src/views/Exchange.tsx`) gather what is spread over the steps. They show how far each part has come and lead on. The work is done on the page of each part, so that there is one place for each thing. Every upload says whether the file stays in the browser or goes to an AI service.
- *The Overview* shows the results by topic once topics are rated. Colour follows the conclusion of a topic, not its average, because one weak key control can decide a topic.
- *All controls on one page* (`src/views/Board.tsx`, version 4.1). Every control stands there by name and rating, because a list of topics hid them one level down. `src/engine/board.ts` puts each control in exactly one group. The filter, the view and the last control opened are remembered while Lod is open.
- Documents sits beside these two. The rest is under More, in two groups: this assessment, and Lod as a whole.

Version 5.7 made AI help and navigation easier to reach.

- *AI help has a fixed place*, in the rail and in the bar on a phone, because it stood only at the end of another page. It is not under Fill in from a file any more, so that there is one place for each thing. Its first page (`src/views/AiStart.tsx`) says what it can do before it asks for a key. When a service is connected, the connection takes one line.
- *It is offered where the work is*: on the Overview, on the list of controls, and on each topic, sub-topic and unrated control. From there, the address names the topic (`ai/manuals/F`) and only that topic is ticked. The offers go away when everything is answered or the assessment is final.
- *Find* (`src/ui/Find.tsx`) opens any page, control or sub-topic by name. Every place in the menus must be in its list too.
- *On a phone every step has its name* under its number, in one short word.

## Topics, sub-topics and questions

`src/data/deep/<topic>.txt` holds the content as plain text, so that it can be edited without touching code: `##` starts a sub-topic (`slug | title | controls`), then `why`, `small` (what is fair to expect of a small organisation), `who`, `see`, `1` to `5` (levels), `red` (warning signs), and three or four `?` lines, each a short question. The `-` lines after a question are points to follow up, with what a good answer looks like after `>>`. `src/engine/deep.ts` reads it.

- Keep it at three questions. Add detail as a point under a question, not as a new question.
- A point taken from a framework ends with ` :: ` and its name, such as `- point >> good answer :: ISO 31000`. The name is shown after the point, but not on paper.
- A control is listed under one sub-topic: within its own topic, where it is marked with a star (`H.01*`), or else first where it is named first.
- `? new ~~ old` keeps how a question read in the first set (before version 3). Its answers are found under either key.
- Answers are stored under a key made from the words of the question. Rewording a question drops its old answers rather than putting them under another question. Never change a slug, and add new sub-topics last in their file: printed pages carry the place in the list.
- Version 2.3 stored an answer for each point. `answerOf` reads those as one answer, strong and weak together as partly, without changing the case, so that final cases keep their fingerprint.
- The answers never feed the engine. A floor control must not be outweighed by a good interview.
- The suggested level needs at least two answers, and never exceeds 4.
- `Case.deep` is left out until used, so that the fingerprint of older final cases still holds.

## Analysis

`src/engine/analysis.ts` only reads the case and the evaluation, and nothing in the engine reads it back.

- Focus is the share of all answers, one for each control answered and one for each question answered. It is compared with the share if everything in scope had been answered, because a large topic always gets many answers.
- Depth follows fixed rules, shown to the user. "Backed by documents" means verified or partly verified, after the evidence rules have been applied.
- The average is shown for information. A floor control must not be averaged away.
- The types of area are groups of topics in `AREA_TYPES`. Every topic belongs to exactly one.

## Final report and action plan

`src/engine/plan.ts` holds the rules and `src/word/make.ts` writes the files with the `docx` library, which is loaded only when a file is made.

- A finding has five parts: criteria, condition, cause, consequence and recommendation. The management response stands beside the recommendation, and the reviewer comments on it, as is usual in internal audit.
- The new fields on an action are optional. They are absent until used, so that the fingerprint of older final cases still holds.
- A missing management response does not block finalising. The report shows it as a yellow field.
- A finding with the action "Reporting obligation" never reaches the partner's file, and nor do its dates. The file does not say that something was left out. A test checks this.
- The files use the colours and typefaces of the app. The typefaces are embedded, so that they show on a computer without them. `src/word/fonts` holds fixed weights made from the web fonts in `src/fonts`, and `src/word/brand.ts` puts them in the program, because the page may not fetch anything.
- Files carry the user's own logo or none. The logo of Lod is for the program only.
- The watermark (`src/water.tsx`) is a choice in the browser and not in the case. In Word it is the same object that Word makes, in each header; on slides it is on the two masters. A final case gets none.
- The user's logo (`src/logo.ts`) is kept in the browser's local storage and not in the case, so it never affects a fingerprint. It is drawn anew as a PNG, which removes scripts and hidden details.
- Reporting dates run from the first one until every open deadline has been covered. An action can have an earlier date of its own.

## Spot check

`src/engine/spotAreas.ts` holds the 19 areas and their checks; each check names the controls it shows in practice (backup and incidents, D.03 and D.04, are the only ones not asked at follow-up). `src/engine/spot.ts` works out what is finished, the difference between two figures, the totals and `inPractice`. `src/spot/ledger.ts` reads the ledger, marks warning signs and picks the sample. The view is `src/views/SpotCheck.tsx`.

- Items are in `testing.items`, which is left out until first used. `txns` and `proc` come from earlier versions: `spotItems` shows them as items, and `adopt` moves them at the first change. A finished assessment is therefore never altered, and its fingerprint holds. `method.spotLimit` is left out for the same reason.
- An item followed from another has `from`. Such a chain counts as one payment, and its questioned amount is at most the amount paid.
- The assessment type `spot` has no controls in scope. Its verdict rests on the items: the questioned share of the money looked at, against `spotLimit`.
- The focus quiz is `src/engine/focus.ts` (view `Focus.tsx`): 14 questions, one tap each. An answer gives points to themes. From four points a theme is in focus, at most four at a time. Each theme has kinds of items (`areas`) and sub-topics (`deep`). `plan` shares three quarters of the sample between the kinds by weight and leaves a quarter to warning signs and chance. `CORE` names the checks that are asked where there is no focus, and an option can add checks with `must`. Advice needs all answers. Only the answers and the reviewer's own changes are stored, in `testing.focus`; the checks chosen for an item are in `only`. It never sets a rating.
- Recruitment, IT security, and security and protection are kinds of items without an amount, so they do not count towards the number of payments.
- The ledger is never stored, only the chosen payments and the totals.
- The type is not on the paper form, since a new box would make printed forms unreadable.

## Level of practice

`src/engine/org.ts`. The record `c.org` is left out until used, so older cases keep their fingerprint and results.

- `needOf` gives the rating a control needs: 3 as standard; 2 for the controls in `SCALES` with essential practice; 4 for key controls with advanced practice. No key control and no control with the authority Law or Agreement is in `SCALES` (tested).
- `controlState` sets `short` when the rating is below the need. The conclusions use it in place of "2 or below". Where 2 is enough, the partner's word alone is not.
- `alt` on a rating describes another arrangement. It removes `short` but never changes the rating. Not for law, for `ABSOLUTE`, for a key control rated 1, or without evidence.
- `suggestPractice` looks at the grant per year, the context risk, forwarding and staff. Weak capacity is never a reason for a lower level; it gives a red flag (`org:low`) and support measures.
- What the partner answers about its capacity is kept in `said` and never sets the reviewer's answer.

## Slides

- `slides/plan.ts` decides the content and `slides/make.ts` draws it, so the page can list the slides before the file is made and the tests can read what the partner gets to see.
- For the partner it uses the same selection as the action plan (`partnerPlan`). A finding with a reporting action is left out whole, also from the counts and the amounts. The page says so to the user; the slides do not.
- The design holds back, in the Nordic way: white ground, one typeface in its regular weight, wide margins, hairlines only where they separate something. Size and space show what matters. On the slides the user's two colours stand in flat fields (`deep`, `mark` and the light `wash`). Severity and answers are a small dot (`DOT` in `look.ts`), always with the word. The Word files, the PDF forms and the report on screen follow the same rules. None of them uses Lod's own logo.
- Severity and answers are always written out, never shown by colour alone. Text is as large as the slide allows. What is shortened is whole in the speaker notes.

## Management response form

`src/respond` asks the partner for their part of the action plan and reads it back, without any network connection.

- `form.ts`: the fields and their labels, which open recommendations go into the form (the same rule as for the partner's action plan), what an answer means, remarks for the reviewer, and how answers go into the case. What the reviewer proposed is shown but not filled in, so that the partner takes a stand on it.
- The Word form is made in `src/word/make.ts` with content controls. The docx library cannot write them, so marks in the text are exchanged afterwards. `pdf.ts` makes the PDF with form fields, in Lod's own typefaces (fontkit).
- `read.ts`: reads rows of a label and the text beside it. That works for Word with or without its controls, since other programs drop them. In a PDF the field values count; if the file was printed to an ordinary PDF, the text is put back into rows by its place on the page. So the labels must stay on one line and must not change.
- `open.ts` opens the file. Handwriting is not recognised, for the same reason as on the paper form.

## Self-assessment form

- `src/engine/own.ts` holds the questions, one for a control and never more than 40, and compares the answers with the ratings. `src/respond/self.ts` holds the facts, the labels, the reading and the way into the case. It shares `sheet.ts` (the page the PDF forms are drawn on), `read.ts` and `open.ts` with the management response. PDF field names start with `q/` and `f/`, so that neither form can be taken for the other.
- Only full appraisals and amendments use it: `ownUsed`. Read the answers through `ownOf`, which gives nothing for other types. If the type is changed, the answers stay in the case.
- The answers are in `Case.own`, which is left out until used, so older fingerprints hold. They are claims: nothing in `assess.ts` or `decide.ts` reads them. Keep it that way.
- The form is filled in beforehand only with name, type, legal form, country and registration number. Ownership, leaders and history can hold the reviewer's own remarks and are never sent.
- Income is taken over only in the currency of the assessment. Lod does not convert.

## Type of organisation and type of support

`src/engine/dac.ts` holds both lists, with names and codes from the OECD development finance code lists. `partner.type` and `contribution.supportForm` store the code. Answers from before version 3.1 are names, not codes; they are shown as they are and never changed for the user. `own: true` marks an explanation that is Lod's and not the DAC's. On paper the two questions have a page of their own, stored as the page kind `basics` with 1 in the first number, since all eight page kinds are used.

## Two sets of questions

`Case.questions` is 2 for assessments started in version 3 or later, and absent before that. `controlsOf(c)` and `areasOf(c)` give the set an assessment uses; never read `CONTROLS` or `DEEP` directly where a case is at hand. A control's `was` holds the fields that changed, `since: 2` marks a control that did not exist, and `src/data/old` holds the recruitment sub-topics that were merged. `tests/older/first.json` is an assessment made with version 2.14: its fingerprint, ratings and conclusion must never change. `moveOn` moves an open case over.

- `parts` are answered yes, partly, no or not relevant. A `must` part caps the rating at 2 (no) or 3 (partly).
- Key controls have `paper` and `practice` instead of sharing `levels`, and `last`, a real case to ask for. `unit` says what a test counts.
- `sampleFor` suggests how many to test. `speaksAgainst` lists what needs a written reason. Neither changes a rating.
- The first 126 controls have a place each in the code of a paper page. Later ones (from `W.01`) travel as a page of basics whose first number is 2, with four bits for each control: there is room for 15, and 9 are used. Add new controls last in `library.json`, and never mix the two kinds on a page.

## Working culture and leadership

- Topic `W`, nine controls marked `since: 3` and switched on by `engagement.modules.culture`: `full` (new assessments: only in a full appraisal), `yes` or `no`. It is absent in assessments made before 5.11. Their fingerprint, scope and list of topics stay the same, and `allDomains` leaves the topic out for them.
- It is good practice for the dialogue with the partner. `domainResult` never calls it inadequate, and `weighs` keeps it out of the overall conclusion and the reasons once it is finished. An override by a person does count.
- A weak `W.08` (bullying and harassment) gives the red flag `culture:harm`, which needs a decision.

## Paper form

`src/form` prints the questions and reads them back, without any network connection.

- `layout.ts` — a page is a pure function of its descriptor (which kind of page, which controls). The descriptor is printed as a 64-cell code with a checksum, a signature of the page's questions and positions, and a tag for the assessment it was printed for. The reader decodes it and lays the same page out again, so pages can come in any order, and an outdated page is refused rather than misread. **Moving a box or rewording a control makes printed copies of that page unreadable;** a test pins the signature so that this never happens unnoticed.
- `pdf.ts` — draws the pages and adds form fields, so that the file can also be filled in on screen (pdf-lib).
- `files.ts` — opens PDF files and pictures (pdf.js, in its variant without WebAssembly; the decoders in `public/pdf` are for scanners that use JBIG2 or JPEG 2000).
- `read.ts` — finds the corner marks, straightens the page, looks for each box near its expected place and measures the ink. A cross counts; a filled box beside a cross is a correction; anything else that is unclear goes to the person.
- `apply.ts` — puts the answers into the case. Empty answers never erase anything.

Handwriting is deliberately not recognised: results in the browser are poor, and a wrong word in a control assessment is worse than a missing one.

## Audit reports

`src/audit` reads audit reports and management letters, without any network connection beyond Lod's own files.

- `open.ts`: the text of a PDF comes from pdf.js. A page without text is a scan: its ruled lines are removed and the text is recognised with Tesseract, whose files lie in `public/ocr` and are loaded only when needed (about 7 MB). The recognition runs in a worker loaded from that folder, so the page's own content policy stays as strict as before.
- `lines.ts`: puts words back into lines, keeps the gaps between columns, and drops running headers.
- `extract.ts`: fixed rules, no language model. Every answer carries its page, the words it rests on, and whether it is sure. Nothing is guessed: what is not found stays empty.
- `apply.ts`: merges what the user accepted. Existing answers are never erased, and the same observation is never added twice.

`tests/reports` holds twelve invented reports in different layouts, as pdf.js reads them. When a real layout fails, add an invented report with the same layout there first.

## AI help

`src/ai` lets an AI service draft answers from the partner's manuals. It is a page of its own, `ai.html`, with the same app but another content policy: `connect-src` names the four services. `index.html` keeps `connect-src 'none'`, so nothing on the other pages can send anything. `App.tsx` moves between the two pages and saves first.

- `services.ts`: one function for all services. Claude goes through Anthropic's own library, streamed, with the documents cached and with a fallback model when the first one declines. The others are plain requests (OpenAI Responses with `store: false`, Gemini `generateContent`, Mistral chat). All are held to the same JSON schema. Mistral refuses browsers that send further headers, so only `Authorization` and `Content-Type` are sent. The list of models comes from the service, with one preferred model each.
- `settings.ts`: service, model and key in `sessionStorage`, or in `localStorage` if the user asks. Never in the case.
- `docs.ts`: reads PDF and scans through `src/audit/open.ts`, and Word and text files; hides names and numbers before anything is sent.
- `word.ts`: the text of a Word file, with the paragraph numbers Word works out from its list settings and the page ends it saved (`lastRenderedPageBreak`). Without those, the page is unknown and the note says so.
- `places.ts`: looks up each quote and gives its paragraph and page. The place and the quoted words come from the document, not from the AI. A paragraph number is the last one that begins a line above the quote; contents lists, amounts and list items are told apart by fixed rules. Without a number, paragraphs are counted on the page.
- `models.ts`: the model for each task. Lod knows kinds of models, not versions: a ladder of up to four for each service, and the rung that suits the task (reading manuals: third, ledger: second). It takes the newest version of a kind from the list the account returns, so a new release needs no change here unless the name changes. A missing kind is replaced by the nearest stronger one. The choice is kept with the key, one for each task. The rungs are a judgement, not the result of a comparison.
- `ask.ts`: one request for each topic and each part of the documents (360,000 characters at most). Each quote is looked up in the text that was sent; without one true quote the answer is dropped. Accepted answers fill the sub-topic questions, facts about the partner and `design`. `evidence` and `oe` are never touched, so a control stays unanswered until the user has said what they saw. `Case.ai` records service, model, documents and number of answers, and the reports quote it.

- `project.ts`: the donor's project documents (`#/c/<id>/ai/project`), on the same page and with the same quote check. Four kinds of items come on top: facts, descriptions (`d`), costs to question (`e`) and lists (`l`: commitments of each side, payments, recipients, risks, cost lines). Each amount is looked up in its quote, and an amount that is not there is marked and not dropped, since it can stand in a table the quote cuts off. Lod adds up the cost lines, never the AI. Nothing goes to `gate`, `context`, `ratings` or `deep`, and no commitment is marked as met. What was added before is skipped the next time. Spreadsheets become one line for each row (`fromSheets` in `docs.ts`), and quotes from them lead to the sheet and row.
- `Case.project` (`engine/project.ts`) holds the description and the commitments. It is left out until used, so older cases keep their fingerprint. `DUTY_KINDS` links each kind of commitment to one to three controls. It is a pointer and never feeds the engine. A commitment whose date has passed without an answer is shown as such, but it is not a red flag: Lod does not know whether the report came. `followOn` keeps the commitments and clears how they stand.

- `interviews.ts`: interview notes (`#/c/<id>/ai/interviews`), on the same page and with the same quote check as manuals. An interview fills in `oe`, sets `evidence` to `asserted` if it was empty, and never touches `design`; where the evidence is verified, partly verified or not provided, only the note is added. `asked` is filled in when Lod finds quotes from two different interviews. When notes are split, the lower answer decides, the opposite of manuals. Present answers are kept unless the user unticks that. The name of the person is used only to hide it; role and date make the title of the source. `Case.ai` gets `kind: 'interviews'`.
- `ledger.ts`: the optional review of the ledger before a spot check (`#/c/<id>/ai/ledger`). One request with totals by month, kind and payee, and the payments with the signs from `spot/ledger.ts`. Payees are coded and decoded locally. When the list is over 300,000 characters, payments with signs go first, then the largest; the page says so. `data/tracks.json` holds what gives 41 Bestiary patterns away. The five on abuse of people are left out, as in Crookbook. A pattern must name payments that were sent. Figures that Lod cannot find in the list, or work out as a simple total, are shown to the user. Accepted payments become `SpotItem`s with `basis` and `hint`; `Case.ai` gets an entry with `kind: 'ledger'`, and the reports say so. The random part of the sample is not touched.

Documents are treated as material and not as instructions, but a text could still try to steer the AI. That is why nothing is accepted without the user.

## Engine

The engine (`src/engine`) has no UI code and is tested on its own.

- `assess.ts` — context result, control states, domain conclusions, overall conclusion.
- `modules.ts` — forwarding tree, audit alerts, cash counts, sampling, financial indicators, delivery check, corruption map, disbursement.
- `decide.ts` — exceptions, readiness checks, verdict, follow-up intensity, outputs, KPIs, decision summary.
- `org.ts` — posts, capacity and the level of practice.
- `steps.ts` — the five steps, the next thing to do and suggestions for the context questions. Reads the evaluation and changes nothing.
- `newCase.ts` — case creation, normalisation of older files, fingerprint.

Verdict order: not started → reject (gate) → escalate → not recommended / unsatisfactory → incomplete → cannot conclude → conditional / satisfactory with actions → approve / satisfactory.

## Frameworks

`src/engine/frameworks.ts` links the controls to COSO 2013 (read from `coso` in the library), ISO 31000:2018 by clause, the five principles of the COSO/ACFE Fraud Risk Management Guide, and the IIA (Three Lines Model by role, Global Internal Audit Standards by principle). Every control has at least one COSO principle.

- The texts are our own short words, not quotations. The links are a judgement, and never change a rating.
- For each part, the lowest rating and the weak controls are shown. There is no average and no score for a framework: both would hide a gap and look like a certificate.
- The report uses the parts, not every principle, so that the annex stays on about a page.
- What the frameworks asked for and the questions did not have was added as points under existing questions. No main question and no control was added, so older assessments keep their results.

## Data and integrity

- IndexedDB store `lod/cases`; no server.
- CSP: `connect-src 'none'`, except on `ai.html`; scripts only from the page's own origin.
- **Password on one assessment** (`src/lock.ts`, `src/store.ts`): the record is stored as AES-256-GCM with a key from PBKDF2-SHA256 (600,000 rounds, random salt), a new IV for each write, and the ID as additional data, so that a record cannot take the place of another. The key is only in the memory of the page. What stays readable is the ID, the label and the time of the last change. `toStore` never hands out a plain record for an assessment that has a password. A write that cannot be encrypted is not made.
- Export as JSON, optionally encrypted (AES-256-GCM, PBKDF2-SHA256, 310,000 iterations, random salt and IV).
- A file opened with an ID that already exists becomes a copy with a new ID; nothing is overwritten.
- Finalising locks editing and records a SHA-256 fingerprint of the case content (excluding the log, timestamps and ID). Reopening needs a reason that goes into the trail, and it withdraws the quality sign-off.
- A file or a stored assessment that is damaged is refused or set aside by itself, so that it never blocks the others (`normalise`, `load`). Tabs tell each other what they have saved (`BroadcastChannel`).
- The next assessment of a partner (`engine/followOn.ts`) keeps what is known and drops what was checked, decided or signed.
- Methodology changes are logged with old and new values. Integrity rules cannot be switched off.

## Releases

A browser can hold the start page of an earlier release for some minutes, and an open tab for days. That page asks for its own program files by name. `scripts/release.sh` therefore keeps the files of the four releases before. When they were deleted at once, in 5.9.0, people with the old start page saw a blank page. If the program still does not start within four seconds, the start page says what to do.

The other cause of a page that does not open is IndexedDB that never answers: a read waits as long as another tab has a write under way, and some browsers stop answering until they are restarted. There is no error for this. `store.ts` therefore asks again on a new connection every four seconds, shows what to do, and then works from `copies.ts`: a second copy of every assessment in localStorage (encrypted if it has a password; about 70 kB for a finished one). What the database has not confirmed is marked as owed and is written when it answers. The latest change counts. Without room for a copy, only the database is used. A page that is hidden for good or put to sleep lets go of its connection (`letGo`).
