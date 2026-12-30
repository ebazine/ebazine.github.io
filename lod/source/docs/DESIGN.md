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

Lod borrows Crookbook's condensed display type and dark frame, Varde's calm working layout (queue and detail side by side), and the Bestiary's art.

## Look

- **Palette:** slate (`#17202a`) for the frame, warm paper ground, brass (`#b9802c`) as the single accent, from the plumb bob. Rating colours run red → amber → green and are always paired with a number or glyph, never colour alone.
- **Type:** Barlow Condensed for headings and figures; Atkinson Hyperlegible Next for text, chosen for reading long control descriptions. Both OFL.
- **Pills** carry a glyph (`✓ ! ✕ ○`) so status reads without colour.
- **Dark theme** follows the system or a toggle.
- **Responsive:** sidebar collapses to a menu below 980 px.
- **Print:** the report page prints as an A4 document with the classification line.

## Structure

The sidebar follows the work: **Prepare** (engagement and gate, context, evidence) → **Assess** (controls and modules) → **Conclude** (exceptions, findings, risks, disbursement, conclusions, outputs, report) → **Case** (methodology, audit trail).

Counters in the sidebar show what still needs attention: open exceptions, open findings, failed readiness checks.

## Engine

The engine (`src/engine`) has no UI code and is tested on its own.

- `assess.ts` — context result, control states, domain conclusions, overall conclusion.
- `modules.ts` — forwarding tree, audit alerts, testing statistics, sampling, financial indicators, delivery check, corruption map, disbursement.
- `decide.ts` — exceptions, readiness checks, verdict, follow-up intensity, outputs, KPIs, decision summary.
- `newCase.ts` — case creation, normalisation of older files, fingerprint.

Verdict order: not started → reject (gate) → escalate → not recommended / unsatisfactory → incomplete → cannot conclude → conditional / satisfactory with actions → approve / satisfactory.

## Data and integrity

- IndexedDB store `lod/cases`; no server.
- CSP: `connect-src 'none'`, scripts only from the page's own origin.
- Export as JSON, optionally encrypted (AES-256-GCM, PBKDF2-SHA256, 310,000 iterations, random salt and IV).
- A file opened with an ID that already exists becomes a copy with a new ID; nothing is overwritten.
- Finalising locks editing and records a SHA-256 fingerprint of the case content (excluding the log, timestamps and ID). Reopening needs a reason that goes into the trail.
- Methodology changes are logged with old and new values. Integrity rules cannot be switched off.
