/**
 * `pnpm images:scenes`: downloads the scene photos listed in src/lib/scene-photos.ts,
 * crops them to 3:2 and writes 1200 and 640 px WebP (quality 78, metadata stripped)
 * to public/images/scenes/. Originals are not kept.
 */
import { mkdir } from "node:fs/promises";
import sharp from "sharp";
import { SCENES } from "../../src/lib/scene-photos";

const OUT = "public/images/scenes";

async function main() {
  await mkdir(OUT, { recursive: true });
  for (const s of Object.values(SCENES)) {
    const res = await fetch(s.download, { headers: { "User-Agent": "TwiggyHackathon/1.0" } });
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${s.download}`);
    const buf = Buffer.from(await res.arrayBuffer());
    for (const w of [1200, 640] as const) {
      await sharp(buf)
        .rotate()
        .resize(w, Math.round((w * 2) / 3), { fit: "cover", position: "attention" })
        .webp({ quality: 78 })
        .toFile(`${OUT}/${s.id}-${w}.webp`);
    }
    console.log(`ok ${s.id}`);
  }
}

void main();
