/**
 * `pnpm images:check [--write]`
 *
 * Fails when a photo is missing, uncredited or unsafe to show, or when the
 * generated files (photo index, credits, docs/IMAGE_CREDITS.md) are stale.
 * `--write` regenerates those files first. Runs in CI through the unit test
 * `src/lib/photos.test.ts`, which calls `checkImages`.
 */
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { loadDataset } from "../../src/server/data/dataset";
import { photoKey } from "../../src/lib/photo-types";
import { generate } from "./generate";
import { loadManifest } from "./manifest";

export async function checkImages({ write = false } = {}): Promise<string[]> {
  const manifest = await loadManifest();
  const dataset = loadDataset();
  const problems: string[] = [];

  const covered = new Set(manifest.images.filter((i) => i.kind === "dish").map((i) => i.for));
  for (const key of new Set(dataset.dishes.map((d) => photoKey(d.name)))) {
    if (!covered.has(key)) problems.push(`no photo for base dish "${key}"`);
  }

  const ids = new Set<string>();
  for (const i of manifest.images) {
    if (ids.has(i.id)) problems.push(`${i.id}: duplicate id`);
    ids.add(i.id);
    for (const file of [i.file, i.file.replace(/\.webp$/, "-640.webp")]) {
      if (!existsSync(file)) problems.push(`${i.id}: missing ${file}`);
    }
    if (!i.width || !i.height || !i.blur) problems.push(`${i.id}: no size or blur placeholder`);
    // Pool photos stand in for a whole restaurant, so their diet must be stated.
    if (i.kind === "pool" && !i.diet) problems.push(`${i.id}: pool photo without a diet`);
  }

  if (problems.length) return problems;

  for (const [file, content] of Object.entries(generate(manifest, dataset))) {
    if (write) await writeFile(file, content);
    else if (
      !existsSync(file) ||
      (await readFile(file, "utf8")).replace(/\r\n/g, "\n") !== content
    ) {
      problems.push(`${file} is stale: run \`pnpm images:check --write\``);
    }
  }
  return problems;
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/images/check.ts")) {
  checkImages({ write: process.argv.includes("--write") }).then(
    (problems) => {
      if (!problems.length) {
        console.log("Images OK.");
        return;
      }
      console.error(problems.join("\n"));
      process.exit(1);
    },
    (err: unknown) => {
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    },
  );
}
