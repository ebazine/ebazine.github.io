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

Lod borrows Crookbook's condensed display type and dark frame, Varde's calm working layout (one task on the page, help beside it), and the Bestiary's art.

## Look

- **Palette:** slate (`#17202a`) for the frame, warm paper ground, brass (`#b9802c`) as the single accent, from the plumb bob. Rating colours run red → amber → green and are always paired with a number or glyph, never colour alone.
- **Type:** Barlow Condensed for headings and figures; Atkinson Hyperlegible Next for text, chosen for reading long control descriptions. Both OFL.
- **Pills** carry a glyph (`✓ ! ✕ ○`) so status reads without colour.
- **Dark theme** follows the system or a toggle.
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
7. *Calm forms.* A gold edge marks what still needs an answer. Red is kept for real problems.
8. *Undo instead of warnings.* Removing something offers Undo until the next change. Only deleting a whole assessment asks first.
9. *Suggest, never fill in.* Context answers that follow from the figures are marked "Fits your figures"; the controller still chooses.

Documents, the control library, method settings and the audit trail sit in the top bar, because they serve every step.

## Engine

The engine (`src/engine`) has no UI code and is tested on its own.

- `assess.ts` — context result, control states, domain conclusions, overall conclusion.
- `modules.ts` — forwarding tree, audit alerts, testing statistics, sampling, financial indicators, delivery check, corruption map, disbursement.
- `decide.ts` — exceptions, readiness checks, verdict, follow-up intensity, outputs, KPIs, decision summary.
- `steps.ts` — the five steps, the next thing to do and suggestions for the context questions. Reads the evaluation and changes nothing.
- `newCase.ts` — case creation, normalisation of older files, fingerprint.

Verdict order: not started → reject (gate) → escalate → not recommended / unsatisfactory → incomplete → cannot conclude → conditional / satisfactory with actions → approve / satisfactory.

## Data and integrity

- IndexedDB store `lod/cases`; no server.
- CSP: `connect-src 'none'`, scripts only from the page's own origin.
- Export as JSON, optionally encrypted (AES-256-GCM, PBKDF2-SHA256, 310,000 iterations, random salt and IV).
- A file opened with an ID that already exists becomes a copy with a new ID; nothing is overwritten.
- Finalising locks editing and records a SHA-256 fingerprint of the case content (excluding the log, timestamps and ID). Reopening needs a reason that goes into the trail.
- Methodology changes are logged with old and new values. Integrity rules cannot be switched off.
