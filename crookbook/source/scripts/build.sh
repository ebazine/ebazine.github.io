#!/bin/sh
# Builds every program into dist/.
set -e
cd "$(dirname "$0")/.."
U="dist/usb"; A="dist/analyst"
rm -rf dist; mkdir -p "$U/Programs" "$A"
b() { CGO_ENABLED=0 GOOS=$1 GOARCH=$2 go build -trimpath -ldflags "-s -w $5" -o "$4" "./cmd/$3"; }
b windows amd64 collector "$U/Records Collector.exe" "-H windowsgui"
b windows 386 collector "$U/Programs/collector-windows-32bit.exe" "-H windowsgui"
b darwin arm64 collector "$U/Programs/collector-mac-apple-silicon"
b darwin amd64 collector "$U/Programs/collector-mac-intel"
b linux amd64 collector "$U/Programs/collector-linux-x64"
b linux arm64 collector "$U/Programs/collector-linux-arm64"
# The reader. Set READER_BUILD_STD=1 where rustup has no Windows target.
export CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER=x86_64-w64-mingw32-gcc RUSTFLAGS="-C target-feature=+crt-static"
if [ -n "$READER_BUILD_STD" ]; then
  (cd reader && RUSTC_BOOTSTRAP=1 cargo build -q --release --locked -Z build-std=std,panic_unwind --target x86_64-pc-windows-gnu)
else
  (cd reader && cargo build -q --release --locked --target x86_64-pc-windows-gnu)
fi
cp reader/target/x86_64-pc-windows-gnu/release/qbwread.exe "$A/"
H=$(sha256sum "$A/qbwread.exe" | cut -d' ' -f1)
b windows amd64 analyst "$A/Crookbook.exe" "-H windowsgui -X crookbook/internal/qbwread.SHA256=$H"
# The drive is used in front of the partner, so its guide covers collection only.
cp "scripts/Start on Mac.command" scripts/start-on-linux.sh "scripts/Collection guide.html" "$U/"
cp scripts/Guide.html scripts/LICENCES.txt scripts/ARCHIVO-LICENSE.txt scripts/BARLOW-LICENSE.txt "$A/"
chmod +x "$U/Start on Mac.command" "$U/start-on-linux.sh"
(cd "$U" && find . -type f ! -name SHA256SUMS.txt -exec sha256sum {} + > SHA256SUMS.txt)
(cd "$A" && find . -type f ! -name SHA256SUMS.txt -exec sha256sum {} + > SHA256SUMS.txt)
