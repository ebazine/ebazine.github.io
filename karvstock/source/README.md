# Karvstock

**Find, test and document fraud in QuickBooks. Built for people who follow up grants.**

*Karvstock* is Swedish for a tally stick. Two parties cut notches across a stick, split it, and each kept a half. If the halves did not match, somebody had cheated. Here the two halves are the sealed copy of the books and the signed receipt.

Author: Elies Bazine. Version 2.0. Website, download and guide: <https://ebazine.github.io/karvstock/>

It was called LedgerTrace up to version 1.2. Cases and evidence packages from then still open.

**Status.** Tested on invented books only. Try it on a QuickBooks file that you know before you use it in a real case. The programs are not code-signed.

QuickBooks is a trademark of Intuit Inc. Karvstock is not affiliated with Intuit or with the Association of Certified Fraud Examiners.

Two programs that share one engine:

- **Collector** (`cmd/collector`) runs from a USB drive on Windows, macOS and Linux. It records consent, finds QuickBooks files, copies, hashes and seals them.
- **Analyst** (`cmd/analyst`) checks a package, reads QuickBooks exports and runs 94 fraud and corruption tests, sorts them by type of fraud, and joins the findings into case theories.
- **Reader** (`reader`) is a small Rust program that reads a company file with the qbw library. The Analyst starts it as a separate process and checks its hash first.

The two Go programs use only the standard library. The reader uses qbw 202611.24.0 (MIT) and serde_json. The interface is a local page served on 127.0.0.1 with a session token.

| Folder | Content |
|---|---|
| `internal/core` | File identification, search, hashing, AES-256-GCM encryption, custody log, seal |
| `internal/ledger` | Importers for Journal, General Ledger, Audit Trail, lists, IIF, bank feeds |
| `internal/fraud` | Tests (`tests.go`, `tests_cso.go`), scoring (`engine.go`), fraud map (`acfe.go`) and case theories (`theory.go`) |
| `internal/report` | PDF reports (`pdf.go`), what is missing (`form.go`) and Excel workpapers (`report.go`) |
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

## Licences

No licence has been chosen for Karvstock itself yet, so all rights are reserved. You may read the code and use the programs.

The Archivo and Grenze typefaces are under the SIL Open Font License, see `scripts/ARCHIVO-LICENSE.txt` and `scripts/GRENZE-LICENSE.txt`. The reader's components are listed in `scripts/LICENCES.txt`.
