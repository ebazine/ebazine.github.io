#!/bin/bash
# Builds Lod and puts it in the folder above. Run it before you commit a release.
# The files of the four releases before stay. A browser can hold an old start page for a while, and without its files that page is blank.
set -eo pipefail; cd "$(dirname "$0")/.."; npx tsc --noEmit; npx vite build >/dev/null 2>&1; cd ..
rm -rf assets fonts licences pdf ocr index.html ai.html guide.html; cp -r source/dist/* .; rm -rf source/dist
v=$(node -p "require('./source/package.json').version")
sed -i "s|<span id=\"version\"></span>|version $v|" guide.html; sed -i -E "s|(<dt>Version</dt><dd>)[0-9.]+(, tested on an invented partner)|\1$v\2|" ../index.html
now=$(grep -o 'assets/main-[^"]*\.js' index.html); kept=0
for c in $(git log --format=%H -12 -- index.html); do
  was=$(git show "$c:./index.html" | grep -o 'assets/main-[^"]*\.js') || continue
  [ "$was" = "$now" ] && continue
  git ls-tree -r --name-only "$c" assets/ | while read -r f; do [ -e "$f" ] || { git show "$c:./$f" > "$f"; }; done
  kept=$((kept + 1)); [ $kept -ge 4 ] && break
done
ls; ls assets | wc -l
