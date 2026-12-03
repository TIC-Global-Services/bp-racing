// Builds the scroll sequence from public/frames: fewer frames where nothing moves,
// cropped to the subject. Originals are not modified. Requires `cwebp`.
import { execFileSync } from "node:child_process";
import { readFileSync, mkdirSync } from "node:fs";

const { frames } = JSON.parse(readFileSync("app/components/frames.json", "utf8"));
const sets = [
  { dir: "public/seq/d", width: 1100, quality: "80" },
  { dir: "public/seq/m", width: 660, quality: "76" },
];

for (const { dir, width, quality } of sets) {
  mkdirSync(dir, { recursive: true });
  for (const n of frames) {
    const name = String(n).padStart(4, "0") + ".webp";
    execFileSync("cwebp", [
      "-quiet", "-q", quality, "-alpha_q", "90",
      "-crop", "380", "0", "1100", "1080",
      "-resize", String(width), "0",
      `public/frames/${name}`, "-o", `${dir}/${name}`,
    ]);
  }
}
console.log(`${frames.length} frames x ${sets.length} sets`);
