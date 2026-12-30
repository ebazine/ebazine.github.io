// Brings the Bestiary up to date. Needs Node, esbuild (through npx) and
// ImageMagick. Usage: node internal/bestiary/update.mjs <clone of github.com/ebazine/fraudsters>
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, mkdirSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
const src = process.argv[2], here = dirname(fileURLToPath(import.meta.url)), tmp = mkdtempSync(join(tmpdir(), "beasts-"));
if (!src) throw new Error("give the folder with the clone");
execFileSync("npx", ["--yes", "esbuild", join(src, "src/data/bestiary.ts"), "--format=esm", `--outfile=${join(tmp, "b.mjs")}`, "--log-level=error"]);
const b = await import(pathToFileURL(join(tmp, "b.mjs")));
const rev = execFileSync("git", ["-C", src, "log", "-1", "--format=%h %cs"]).toString().trim();
const out = {
  source: "https://github.com/ebazine/fraudsters", revision: rev,
  families: b.BESTIARY_FAMILIES.map(f => ({ no: f.numeral, name: f.name, color: f.colorHex })),
  packs: b.COMPOSITES.map(c => ({ id: c.id, name: c.name, beasts: c.actorIds, text: c.summary })),
  beasts: b.BESTIARY_ACTORS.map(a => ({ id: a.id, code: a.cardCode, family: a.familyNumeral, name: a.name, method: a.method, mo: a.mo, tells: a.tells, identify: a.identify, prevent: a.prevent, survives: a.whyItSurvives, first: a.indicatorFirstTest })),
};
writeFileSync(join(here, "bestiary.json"), JSON.stringify(out, null, 1) + "\n");
const cards = join(here, "cards"); rmSync(cards, { recursive: true, force: true }); mkdirSync(cards);
const art = join(src, "src/assets/images"), files = readdirSync(art);
for (const a of b.BESTIARY_ACTORS) {
  let f = a.portraitUrl ? join(src, a.portraitUrl) : "";
  if (!f || !files.includes(f.split("/").pop())) f = join(art, files.find(x => x.startsWith(`bestiary_${a.id.replaceAll("-", "_")}_`)) ?? "missing-" + a.id);
  execFileSync("convert", [f, "-resize", "424x632", "-strip", "-interlace", "none", "-sampling-factor", "4:2:0", "-quality", "74", join(cards, a.id + ".jpg")]);
}
rmSync(tmp, { recursive: true });
console.log(`${out.beasts.length} beasts from ${rev}`);
