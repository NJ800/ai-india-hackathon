/** data/images/manifest.json: one entry per licensed photo (dish photos and the cuisine pool). */
import { readFile } from "node:fs/promises";
import { z } from "zod";

export const MANIFEST_PATH = "data/images/manifest.json";

const image = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  kind: z.enum(["dish", "pool"]),
  /** Base dish slug for `dish`, cuisine slug for `pool`. */
  for: z.string().regex(/^[a-z0-9-]+$/),
  file: z.string().regex(/^public\/images\/(dishes|restaurants)\/[a-z0-9-]+\.webp$/),
  title: z.string().min(1),
  source: z.url(),
  original: z.url(),
  thumb: z.url().optional(),
  author: z.string().min(1),
  licence: z.string().min(1),
  licence_url: z.url(),
  photo_date: z.string().nullish(),
  sha1_prefix: z.string().regex(/^[0-9a-f]{10}$/),
  checked: z.string(),
  /** Pool photos only: what the photo shows, so a veg user never sees meat. */
  diet: z.enum(["veg", "egg", "nonveg"]).optional(),
  /** Set when the photo shows a close cousin of the named dish. */
  near_match: z.string().optional(),
  alt: z.string().min(1),
  dish_name: z.string().optional(),
  // Written by `pnpm images:fetch`.
  width: z.number().int().positive().optional(),
  height: z.number().int().positive().optional(),
  blur: z.string().startsWith("data:image/webp;base64,").optional(),
  sha1_verified: z.boolean().optional(),
});

const manifest = z.object({ status: z.string(), images: z.array(image) });

export type ManifestImage = z.infer<typeof image>;
export type Manifest = z.infer<typeof manifest>;

export async function loadManifest(file = MANIFEST_PATH): Promise<Manifest> {
  return manifest.parse(JSON.parse(await readFile(file, "utf8")));
}
