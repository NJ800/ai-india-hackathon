/**
 * One-off allergen restrictions said in the chat ("mungfali allergy hai",
 * "no dairy today") are enforced in code, not left to the model:
 *
 * - every search_restaurants / get_menu call gets them in extra_allergens_to_avoid
 *   (the server then filters / marks those dishes not allowed);
 * - add_to_cart is refused for a dish that contains one, and for a dish whose
 *   allergens Genie hasn't seen yet (fail closed: look it up first);
 * - preview_order is refused while the cart holds such a dish (or one with
 *   unknown allergens), so nothing with it can reach place_order.
 *
 * The profile's own allergens are enforced by the server as always; this only adds.
 */
import type { ToolSet, UIMessage } from "ai";
import type { Allergen } from "@/server/domain";
import { requestAllergens } from "./lexicon";

type Execute = (input: unknown, options: unknown) => Promise<unknown>;
type Known = Map<string, { name?: string; allergens: string[] | null }>;

function mcpError(code: string, message: string) {
  return {
    isError: true,
    content: [{ type: "text" as const, text: JSON.stringify({ code, message, details: {} }) }],
  };
}

/** Record every `{dish_id, allergens}` found anywhere in a tool result. */
function collect(value: unknown, known: Known, depth = 0): void {
  if (depth > 6 || value === null || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const v of value) collect(v, known, depth + 1);
    return;
  }
  const o = value as Record<string, unknown>;
  if (typeof o.dish_id === "string" && "allergens" in o) {
    const a = o.allergens;
    known.set(o.dish_id.toUpperCase(), {
      name: typeof o.name === "string" ? o.name : undefined,
      allergens: Array.isArray(a) ? a.filter((x): x is string => typeof x === "string") : null,
    });
  }
  for (const v of Object.values(o)) collect(v, known, depth + 1);
}

const structured = (result: unknown) =>
  (result as { structuredContent?: unknown; isError?: boolean } | undefined)?.isError
    ? undefined
    : (result as { structuredContent?: unknown } | undefined)?.structuredContent;

function userTexts(messages: readonly UIMessage[]): string[] {
  return messages
    .filter((m) => m.role === "user")
    .map((m) =>
      m.parts
        .filter((p) => p.type === "text")
        .map((p) => (p as { text: string }).text)
        .join(" "),
    );
}

function knownFromHistory(messages: readonly UIMessage[]): Known {
  const known: Known = new Map();
  for (const m of messages) {
    for (const p of m.parts) {
      if (p.type === "dynamic-tool" && "output" in p) collect(structured(p.output), known);
    }
  }
  return known;
}

/** Which request allergens a dish has: a list (maybe empty), or null when unknown. */
function hits(entry: { allergens: string[] | null } | undefined, avoid: readonly Allergen[]) {
  if (!entry || entry.allergens === null) return null;
  return avoid.filter((a) => entry.allergens!.includes(a));
}

export function withRequestAllergens(tools: ToolSet, messages: readonly UIMessage[]): ToolSet {
  const avoid = requestAllergens(userTexts(messages));
  if (avoid.length === 0) return tools;
  const known = knownFromHistory(messages);
  const said = avoid.join(", ");
  const out: ToolSet = { ...tools };

  const wrap = (
    name: string,
    run: (exec: Execute, input: Record<string, unknown>, opts: unknown) => Promise<unknown>,
  ) => {
    const t = tools[name];
    if (!t?.execute) return;
    const exec = t.execute.bind(t) as Execute;
    out[name] = {
      ...t,
      execute: (input: unknown, opts: unknown) =>
        run(exec, (input ?? {}) as Record<string, unknown>, opts),
    } as typeof t;
  };

  // Searches and menus: add the restriction, and remember dish allergens from the result.
  for (const name of ["search_restaurants", "get_menu"]) {
    wrap(name, async (exec, input, opts) => {
      const extra = Array.isArray(input.extra_allergens_to_avoid)
        ? (input.extra_allergens_to_avoid as string[])
        : [];
      const merged = [...new Set([...extra, ...avoid])];
      const result = await exec({ ...input, extra_allergens_to_avoid: merged }, opts);
      collect(structured(result), known);
      return result;
    });
  }

  wrap("add_to_cart", async (exec, input, opts) => {
    const id = String(input.dish_id ?? "").toUpperCase();
    const entry = known.get(id);
    const found = hits(entry, avoid);
    if (found === null) {
      return mcpError(
        "ALLERGEN_UNVERIFIED",
        `The user asked to avoid ${said}. Look ${id || "this dish"} up with get_menu first so its allergens can be checked.`,
      );
    }
    if (found.length > 0) {
      return mcpError(
        "ALLERGEN_CONFLICT",
        `${entry?.name ?? id} (${id}) can't be ordered: Contains ${found.join(", ")} (the user asked to avoid it)`,
      );
    }
    const result = await exec(input, opts);
    collect(structured(result), known);
    return result;
  });

  // The cart may hold something added before the restriction was said.
  wrap("preview_order", async (exec, input, opts) => {
    const view = tools.view_cart?.execute;
    if (!view) return mcpError("ALLERGEN_UNVERIFIED", "Can't check the cart for " + said);
    const cart = structured(await (view.bind(tools.view_cart) as Execute)({}, opts)) as
      { items?: { dish_id?: string; name?: string; allergens?: string[] | null }[] } | undefined;
    for (const item of cart?.items ?? []) {
      const id = String(item.dish_id ?? "").toUpperCase();
      const found = hits({ allergens: item.allergens ?? null }, avoid);
      if (found === null) {
        return mcpError(
          "ALLERGEN_UNVERIFIED",
          `${item.name ?? id} has unknown allergens and the user asked to avoid ${said}. Remove it before previewing.`,
        );
      }
      if (found.length > 0) {
        return mcpError(
          "ALLERGEN_CONFLICT",
          `${item.name ?? id} (${id}) can't be ordered: Contains ${found.join(", ")} (the user asked to avoid it). Remove it before previewing.`,
        );
      }
    }
    return exec(input, opts);
  });

  return out;
}
