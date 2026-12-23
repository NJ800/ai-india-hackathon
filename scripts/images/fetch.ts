/**
 * `pnpm images:fetch [--from <folder>]`
 *
 * Downloads every photo in data/images/manifest.json from Wikimedia Commons,
 * checks it against the manifest's SHA-1 prefix, and writes two WebP sizes
 * (1200 and 640 px wide, quality 78, metadata stripped) plus a tiny blur
 * placeholder and the dimensions back into the manifest.
 *
 * Originals are cached in data/images/originals/ (gitignored), so a rerun
 * only processes. `--from <folder>` reads `<folder>/{dishes,restaurants}/<id>.jpg`
 * instead (the 1280 px copies Commons serves): those can't be checked against
 * the original's SHA-1, and the manifest records that per photo.
 */
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { loadManifest, MANIFEST_PATH, type ManifestImage } from "./manifest";

const ORIGINALS = "data/images/originals";
const USER_AGENT =
  "TwiggyHackathon/1.0 (https://github.com/NJ800/twiggy-genie; image fetch script)";
const CONCURRENCY = 2;
const WIDTHS = { large: 1200, small: 640 } as const;
const QUALITY = 78;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sha1 = (buf: Buffer) => createHash("sha1").update(buf).digest("hex");

/** One download with retry and backoff on 429, 5xx and network errors. */
async function download(url: string): Promise<Buffer> {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
      if (res.ok) return Buffer.from(await res.arrayBuffer());
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt >= 5) throw new Error(`HTTP ${res.status} for ${url}`);
    } catch (err) {
      if (attempt >= 5) throw err;
    }
    await sleep(1000 * 2 ** attempt);
  }
}

/** The original bytes, from the cache, the --from folder, or Commons. */
async function source(
  img: ManifestImage,
  from: string | null,
): Promise<{ buf: Buffer; verified: boolean }> {
  if (from) {
    const sub = img.kind === "dish" ? "dishes" : "restaurants";
    return { buf: await readFile(path.join(from, sub, `${img.id}.jpg`)), verified: false };
  }
  const cached = path.join(ORIGINALS, `${img.id}${path.extname(new URL(img.original).pathname)}`);
  const buf = existsSync(cached) ? await readFile(cached) : await download(img.original);
  if (!sha1(buf).startsWith(img.sha1_prefix)) {
    throw new Error(
      `SHA-1 mismatch for ${img.id}: expected ${img.sha1_prefix}…, got ${sha1(buf).slice(0, 10)}…`,
    );
  }
  if (!existsSync(cached)) await writeFile(cached, buf);
  return { buf, verified: true };
}

const smallPath = (file: string) => file.replace(/\.webp$/, "-640.webp");

async function processOne(img: ManifestImage, from: string | null): Promise<ManifestImage> {
  const { buf, verified } = await source(img, from);
  await mkdir(path.dirname(img.file), { recursive: true });
  // Some Commons JPEGs carry harmless warnings ("extraneous bytes before marker");
  // accept those, still fail on real decoding errors.
  const base = () => sharp(buf, { failOn: "error" }).autoOrient();
  const large = await base()
    .resize({ width: WIDTHS.large, withoutEnlargement: true })
    .webp({ quality: QUALITY })
    .toFile(img.file);
  await base()
    .resize({ width: WIDTHS.small, withoutEnlargement: true })
    .webp({ quality: QUALITY })
    .toFile(smallPath(img.file));
  const blur = await base().resize({ width: 12 }).webp({ quality: 40 }).toBuffer();
  return {
    ...img,
    width: large.width,
    height: large.height,
    blur: `data:image/webp;base64,${blur.toString("base64")}`,
    sha1_verified: verified,
  };
}

async function main() {
  const fromArg = process.argv.indexOf("--from");
  const from = fromArg > 0 ? (process.argv[fromArg + 1] ?? null) : null;
  const manifest = await loadManifest();
  await mkdir(ORIGINALS, { recursive: true });

  const out: ManifestImage[] = new Array(manifest.images.length);
  let next = 0;
  let done = 0;
  // At most CONCURRENCY downloads at a time (Wikimedia's guidance for scripts).
  const worker = async () => {
    while (next < manifest.images.length) {
      const i = next++;
      const img = manifest.images[i]!;
      out[i] = await processOne(img, from).catch((err: unknown) => {
        throw new Error(`${img.id}: ${err instanceof Error ? err.message : String(err)}`);
      });
      done++;
      if (done % 10 === 0 || done === manifest.images.length) {
        console.log(`${done}/${manifest.images.length}`);
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const status = from
    ? "downloaded (Commons 1280 px copies, SHA-1 not checked)"
    : "downloaded (originals, SHA-1 checked)";
  await writeFile(MANIFEST_PATH, `${JSON.stringify({ status, images: out }, null, 2)}\n`);
  console.log(`Wrote ${out.length} photos (2 sizes each) and updated ${MANIFEST_PATH}.`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
