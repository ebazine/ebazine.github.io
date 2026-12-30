#!/bin/sh
# Builds the demo company file from the invented books. Needs Go, Rust and git.
set -e
here="$(cd "$(dirname "$0")" && pwd)"; root="$here/../.."
work="${QBW_SRC:-$(mktemp -d)/qbw}"
[ -d "$work" ] || git clone https://github.com/2xf-org/qbw "$work"
cd "$work" && git checkout -q -f 6d2b35fd02e50274496fe5faa8fcded60d29de28 -- rust/qbw-synthetic
s=rust/qbw-synthetic
cp "$here/demo.rs" $s/src/company/books/demo.rs
printf '\nmod demo;\n\n/// Karvstock demo books, from JSON rows.\n#[must_use]\npub fn from_json(json: &str) -> SyntheticDatabase {\n    write(demo::tables(tables(), json))\n}\n' >> $s/src/company/books.rs
sed -i 's/pub use books::{books,/pub use books::{books, from_json,/' $s/src/company.rs
sed -i 's/^flate2.workspace = true/flate2.workspace = true\nserde_json.workspace = true/' $s/Cargo.toml
cat > $s/examples/from_json.rs <<'RS'
//! Writes a company file from JSON rows on standard input.
fn main() {
    let json = std::io::read_to_string(std::io::stdin()).expect("input");
    let to = std::env::args().nth(1).expect("usage: from_json <file.qbw>");
    std::fs::write(to, qbw_synthetic::company::from_json(&json).build()).expect("write");
}
RS
RUSTUP_TOOLCHAIN=stable cargo build --release -q -p qbw-synthetic --example from_json
(cd "$root" && go run ./cmd/mkdemo $2) | target/release/examples/from_json "$1"
