# Crookbook

**Review the finances of an organisation, and find, test and document fraud in QuickBooks. Built for people who follow up grants.**

A crook, a book, and two eyes that look back at you. Crookbook holds a partner's books against 110 tests and against [The Bestiary](https://ebazine.github.io/bestiary/), 70 patterns of corruption in development cooperation that are drawn as animals.

Author: Elies Bazine. Version 4.1. Website, download and guide: <https://ebazine.github.io/crookbook/>

It was called LedgerTrace up to version 1.2 and Karvstock in version 2.0. Cases and evidence packages from then still open.

**Status.** Tested on invented books only. Try it on a QuickBooks file that you know before you use it in a real case. The programs are not code-signed.

QuickBooks is a trademark of Intuit Inc. Crookbook is not affiliated with Intuit or with the Association of Certified Fraud Examiners.

Two programs that share one engine:

- **Records Collector** (`cmd/collector`) runs from a USB drive on Windows, macOS and Linux. It records consent, finds QuickBooks files, copies, hashes and seals them. The partner sees this program, so it carries no other name and no word about fraud.
- **Crookbook** (`cmd/analyst`) checks a package, reads QuickBooks files and exports, runs 110 fraud and corruption tests, sorts them by type of fraud, joins the findings into case theories, and compares them with the Bestiary. It also analyses financial health, projects against budget, and how well the books are kept and the money is managed. It checks the books against donor reports, a sample of vouchers, the bank statement, the payroll register and time records, and adds up the costs that are not accepted.
- **Reader** (`reader`) is a small Rust program that reads a company file with the qbw library. Crookbook starts it as a separate process and checks its hash first.

The two Go programs use only the standard library. The reader uses qbw 202611.24.0 (MIT) and serde_json. The interface is a local page served on 127.0.0.1 with a session token.

| Folder | Content |
|---|---|
| `internal/core` | File identification, search, hashing, AES-256-GCM encryption, custody log, seal |
| `internal/ledger` | Importers for Journal, General Ledger, Audit Trail, lists, IIF, bank feeds |
| `internal/fraud` | Tests (`tests.go`, `tests_cso.go`, `tests_beasts.go`), scoring (`engine.go`), fraud map (`acfe.go`), case theories (`theory.go`) and the signs of each beast (`beasts.go`) |
| `internal/finance` | Financial analysis: statements, ratios and forecast (`finance.go`), projects and budgets (`projects.go`), measures (`measures.go`, `score.go`), checklist (`checklist.go`) and the user's own rating system (`rating.go`). The program has no ratings of its own. The severity of findings is also the user's (`internal/fraud/grading.go`) |
| `internal/verify` | Donor reports against the books (`donor.go`), voucher samples and error rates (`voucher.go`), bank reconciliation (`bank.go`), payroll and time records (`payroll.go`, `payread.go`) and costs not accepted (`claim.go`) |
| `internal/bestiary` | Text and art of the 70 cards, taken from [ebazine/fraudsters](https://github.com/ebazine/fraudsters) |
| `internal/report` | PDF reports (`pdf.go`), what is missing (`form.go`), the financial review (`review.go`), the checks and the claim (`verify.go`) and Excel workpapers (`report.go`) |
| `internal/pdf` | PDF writer with embedded fonts, tables, pictures, links and attachments |
| `internal/demo` | Invented books with planted problems |
| `internal/webui` | Local window server |
| `internal/qbwread` | Starts the reader |
| `reader` | Company file reader (Rust) |
| `reader/mkqbw` | Builds the demo company file |

## Build

Go 1.27 and Rust 1.94 or later. For the Windows reader, add the Rust target `x86_64-pc-windows-gnu` and a mingw-w64 linker.

    go test ./...
    sh scripts/build.sh

## Add a test

Some tests need the built reader and are skipped without it.

Add one entry to `Tests` in `internal/fraud/tests.go`, plant a case in `internal/demo/demo.go`, name it in `exp`, and place it on the map in `internal/fraud/acfe.go`. The test suite fails if a planted case is missed, if clean books raise a high indicator, or if more than one in ten of 40 random honest sets of books does.

## Update the Bestiary

    git clone https://github.com/ebazine/fraudsters
    node internal/bestiary/update.mjs fraudsters

This takes over new text and art. A new card counts as one that books cannot show until its signs are listed in `hunts` in `internal/fraud/beasts.go`.

## Licences

No licence has been chosen for Crookbook itself yet, so all rights are reserved. You may read the code and use the programs.

The Archivo and Barlow Condensed typefaces are under the SIL Open Font License, see `scripts/ARCHIVO-LICENSE.txt` and `scripts/BARLOW-LICENSE.txt`. The reader's components are listed in `scripts/LICENCES.txt`.
