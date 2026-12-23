/**
 * Plain-language view of Genie's tool steps: the "thinking" status line and the
 * "How I did this" list. Pure functions (no React), unit-tested in steps.test.ts.
 * Nothing here decides anything: it only describes what the server already did.
 */
import { plural } from "@/lib/plural";
import { rupees } from "../api";
import { ORDER_STATUS_LABEL } from "../app/format";

/** A dynamic-tool UI part (MCP tools are dynamic tools in the AI SDK). */
export interface ToolPart {
  type: "dynamic-tool";
  toolName: string;
  toolCallId: string;
  state: string;
  input?: unknown;
  output?: unknown;
  errorText?: string;
}

interface McpResult {
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
  content?: { type: string; text?: string }[];
}

export type StepStatus = "running" | "ok" | "needs-yes" | "error";

/** Gate answers that wait for the user's yes: expected steps, not failures (BRIEF §5). */
const NEEDS_YES = new Set(["SECOND_CONFIRMATION_REQUIRED", "ACK_REQUIRED", "USER_NOT_CONFIRMED"]);

export const isRunning = (p: ToolPart) =>
  p.state === "input-streaming" || p.state === "input-available";

/** The tool's error `{code, message}`, if it failed. */
export function toolError(part: ToolPart): { code: string; message: string } | null {
  if (part.state === "output-error") return { code: "TOOL_ERROR", message: part.errorText ?? "" };
  const out = part.output as McpResult | undefined;
  if (part.state !== "output-available" || !out?.isError) return null;
  const text = out.content?.find((c) => c.type === "text")?.text ?? "";
  try {
    const e = JSON.parse(text) as { code?: string; message?: string };
    return { code: e.code ?? "ERROR", message: e.message ?? text };
  } catch {
    return { code: "ERROR", message: text };
  }
}

/** Successful structured output, or null. */
export function toolData<T = Record<string, unknown>>(part: ToolPart): T | null {
  const out = part.output as McpResult | undefined;
  if (part.state !== "output-available" || !out || out.isError) return null;
  return (out.structuredContent as T) ?? null;
}

export function stepStatus(part: ToolPart): StepStatus {
  if (isRunning(part)) return "running";
  const e = toolError(part);
  if (!e) return "ok";
  return NEEDS_YES.has(e.code) ? "needs-yes" : "error";
}

/** Restaurant and dish names seen in earlier tool results, so labels never show raw ids. */
export interface Names {
  restaurants: Map<string, string>;
  dishes: Map<string, string>;
}

interface Named {
  restaurant_id?: string;
  dish_id?: string;
  name?: string;
}

export function nameIndex(parts: readonly ToolPart[]): Names {
  const restaurants = new Map<string, string>();
  const dishes = new Map<string, string>();
  const dish = (d: Named) => d.dish_id && d.name && dishes.set(d.dish_id, d.name);
  for (const p of parts) {
    const d = toolData<{
      restaurants?: (Named & { matching_dishes?: Named[] })[];
      restaurant?: Named | null;
      dishes?: Named[];
      items?: Named[];
    }>(p);
    if (!d) continue;
    for (const r of d.restaurants ?? []) {
      if (r.restaurant_id && r.name) restaurants.set(r.restaurant_id, r.name);
      r.matching_dishes?.forEach(dish);
    }
    if (d.restaurant?.restaurant_id && d.restaurant.name) {
      restaurants.set(d.restaurant.restaurant_id, d.restaurant.name);
    }
    d.dishes?.forEach(dish);
    d.items?.forEach(dish);
  }
  return { restaurants, dishes };
}

type Input = Record<string, unknown>;
const input = (p: ToolPart) => (p.input ?? {}) as Input;
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

const DIET_WORD: Record<string, string> = {
  veg: "veg",
  vegan: "vegan",
  jain: "Jain",
  eggetarian: "eggetarian",
};

/** Words describing a search, from its real filters (and the profile diet when given). */
function searchTerms(i: Input, diet?: string): { adjectives: string[]; rest: string[] } {
  const adjectives: string[] = [];
  const rest: string[] = [];
  const dietWord = diet ? DIET_WORD[diet] : undefined;
  if (dietWord) adjectives.push(dietWord);
  const spiceMin = num(i.spice_min);
  const spiceMax = num(i.spice_max);
  if (spiceMin !== undefined && spiceMin >= 3) adjectives.push("spicy");
  else if (spiceMax !== undefined && spiceMax <= 1) adjectives.push("mild");
  for (const k of ["dish_query", "query", "cuisine"]) {
    const v = str(i[k]);
    if (v) rest.push(v);
  }
  const price = num(i.max_price);
  if (price !== undefined) rest.push(`dishes up to ${rupees(price)}`);
  const eta = num(i.max_eta_min);
  if (eta !== undefined) rest.push(`within ${eta} min`);
  return { adjectives, rest };
}

const dishName = (i: Input, n: Names) => {
  const id = str(i.dish_id);
  return id ? n.dishes.get(id.toUpperCase()) : undefined;
};
const restaurantName = (i: Input, n: Names) => {
  const id = str(i.restaurant_id);
  return id ? n.restaurants.get(id.toUpperCase()) : undefined;
};

/** Present-tense status line while a step runs. */
export function runningLabel(part: ToolPart, names: Names, ctx: { diet?: string } = {}): string {
  const i = input(part);
  switch (part.toolName) {
    case "search_restaurants": {
      const { adjectives, rest } = searchTerms(i, ctx.diet);
      if (rest.length === 0) {
        return adjectives.length
          ? `Finding ${adjectives.join(", ")} places near you…`
          : "Finding places near you…";
      }
      return `Looking for ${[...adjectives, ...rest].join(", ")}…`;
    }
    case "get_menu": {
      const r = restaurantName(i, names);
      return r ? `Checking the menu at ${r}…` : "Checking the menu…";
    }
    case "add_to_cart": {
      const d = dishName(i, names);
      const q = num(i.quantity);
      if (!d) return "Adding a dish to your cart…";
      return `Adding ${q && q > 1 ? `${q}× ` : ""}${d} to your cart…`;
    }
    case "update_cart_item": {
      const d = dishName(i, names) ?? "a dish";
      return num(i.quantity) === 0
        ? `Removing ${d} from your cart…`
        : `Updating ${d} in your cart…`;
    }
    case "clear_cart":
      return "Clearing your cart…";
    case "view_cart":
      return "Checking your cart…";
    case "preview_order":
      return "Preparing your order summary…";
    case "place_order":
      return "Placing your order…";
    case "track_order":
      return "Checking your order status…";
    case "cancel_order":
      return "Cancelling your order…";
    default:
      return "Working on it…";
  }
}

/** Past-tense row title in "How I did this". */
export function doneLabel(part: ToolPart, names: Names, ctx: { diet?: string } = {}): string {
  const i = input(part);
  const failed = toolError(part) !== null;
  switch (part.toolName) {
    case "search_restaurants": {
      const { adjectives, rest } = searchTerms(i, ctx.diet);
      const all = [...adjectives, ...rest];
      return all.length ? `Searched restaurants (${all.join(", ")})` : "Searched restaurants";
    }
    case "get_menu": {
      const r = restaurantName(i, names);
      return r ? `Checked the menu at ${r}` : "Checked a menu";
    }
    case "add_to_cart": {
      const d = dishName(i, names) ?? "a dish";
      return failed ? `Tried to add ${d}` : `Added ${d}`;
    }
    case "update_cart_item": {
      const d = dishName(i, names) ?? "a dish";
      if (failed) return `Tried to change ${d}`;
      return num(i.quantity) === 0 ? `Removed ${d}` : `Updated ${d}`;
    }
    case "clear_cart":
      return "Cleared the cart";
    case "view_cart":
      return "Checked your cart";
    case "preview_order":
      return failed ? "Tried to prepare the order summary" : "Prepared the order summary";
    case "place_order":
      return failed ? "Held the order" : "Placed the order";
    case "track_order":
      return "Checked the order status";
    case "cancel_order":
      return failed ? "Tried to cancel the order" : "Cancelled the order";
    default:
      return part.toolName.replace(/_/g, " ");
  }
}

const ACK_TEXT: Record<string, string> = {
  over_budget: "over your budget",
  high_value: "over ₹2,000",
};

/** "Lemon Rice (D0010) can't be ordered: Contains peanut" → name + reason. */
function blockedParts(message: string): { name?: string; reason: string } {
  const m = /^(.*?) \([A-Z]\d+\) can't be ordered: (.*)$/.exec(message);
  if (!m) return { reason: message };
  const reason = m[2]!;
  return { name: m[1], reason: reason.charAt(0).toLowerCase() + reason.slice(1) };
}

const ERROR_RESULT: Record<string, string> = {
  RESTAURANT_CLOSED: "Restaurant is closed right now",
  ALLERGEN_UNVERIFIED: "Held: checking allergens first",
  CART_RESTAURANT_CONFLICT: "Cart has another restaurant's items",
  CART_CHANGED: "Cart changed after the preview",
  CART_EMPTY: "Cart is empty",
  ACK_REQUIRED: "Needs your OK on the total",
  SECOND_CONFIRMATION_REQUIRED: "Waiting for your second yes",
  PREVIEW_NOT_SHOWN: "Held until you see a preview",
  USER_NOT_CONFIRMED: "Held until you say yes",
  PREVIEW_MISMATCH: "Held: that isn't the preview you saw",
  CONFIRMATION_EXPIRED: "Preview expired",
  CONFIRMATION_NOT_FOUND: "Preview not found",
  DISH_NOT_FOUND: "Dish not found",
  RESTAURANT_NOT_FOUND: "Restaurant not found",
  ORDER_NOT_FOUND: "Order not found",
  CANNOT_CANCEL: "Too late to cancel",
  QUANTITY_LIMIT: "Quantity limit reached",
  VALIDATION_ERROR: "Request didn't make sense to the server",
};

/** Short result for a step row ("Found 4 restaurants", "Blocked: contains peanut"). */
export function stepResult(part: ToolPart): string {
  if (isRunning(part)) return "Working…";
  const e = toolError(part);
  if (e) {
    if (e.code === "ALLERGEN_CONFLICT" || e.code === "DIET_CONFLICT") {
      return `Blocked: ${blockedParts(e.message).reason}`;
    }
    return ERROR_RESULT[e.code] ?? "Didn't work";
  }
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const d = toolData<any>(part);
  if (!d) return "Done";
  switch (part.toolName) {
    case "search_restaurants": {
      const n = d.restaurants?.length ?? 0;
      return n === 0 ? "No matches" : `Found ${plural(n, "restaurant")}`;
    }
    case "get_menu": {
      const allowed = (d.dishes ?? []).filter((x: any) => x.allowed).length;
      return `${plural(allowed, "dish", "dishes")} you can order`;
    }
    case "add_to_cart":
    case "update_cart_item":
    case "clear_cart":
    case "view_cart": {
      const n = d.item_count ?? 0;
      return n === 0 ? "Empty" : `${plural(n, "item")} · ${rupees(d.total_rupees ?? 0)}`;
    }
    case "preview_order": {
      const acks: string[] = d.required_acknowledgements ?? [];
      const needs = acks.length
        ? ` · needs your OK: ${acks.map((a) => ACK_TEXT[a] ?? a).join(" and ")}`
        : "";
      return `${rupees(d.total_rupees)} total · about ${d.eta_min} min${needs}`;
    }
    case "place_order":
    case "track_order":
    case "cancel_order":
      return ORDER_STATUS_LABEL[d.status] ?? String(d.status ?? "Done");
    default:
      return "Done";
  }
  /* eslint-enable @typescript-eslint/no-explicit-any */
}

/**
 * An inline note for errors the user should see in the conversation itself
 * (a dish was skipped, the restaurant is closed). Gate steps return null: the
 * reply and the preview notice already explain them.
 */
export function friendlyNote(part: ToolPart, names: Names): string | null {
  const e = toolError(part);
  if (!e) return null;
  const i = input(part);
  switch (e.code) {
    case "ALLERGEN_CONFLICT":
    case "DIET_CONFLICT": {
      const { name, reason } = blockedParts(e.message);
      const dish = name ?? dishName(i, names) ?? "that dish";
      const why = reason.startsWith("contains ") ? `it ${reason}` : reason;
      return `Skipped ${dish} — ${why.replace(/\.$/, "")}.`;
    }
    case "RESTAURANT_CLOSED": {
      const r = restaurantName(i, names);
      return r ? `${r} is closed right now.` : "That restaurant is closed right now.";
    }
    case "CART_RESTAURANT_CONFLICT":
      return "Your cart already has items from another restaurant.";
    case "CART_CHANGED":
      return "Your cart changed after the summary, so it needs a fresh summary.";
    case "DISH_NOT_FOUND":
      return "That dish isn't on the menu.";
    default:
      return null;
  }
}

/** Does a reply contain any visible text? (Tool-only or whitespace-only replies don't.) */
export function hasReplyText(parts: readonly { type: string; text?: string }[]): boolean {
  return parts.some((p) => p.type === "text" && (p.text ?? "").trim().length > 0);
}

/** Status line while the model thinks after a finished step: what it found, and what's next. */
export function afterStepLabel(part: ToolPart, names: Names): string {
  if (toolError(part)) return "That didn't go through — finding another option…";
  /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
  const d = toolData<any>(part);
  switch (part.toolName) {
    case "search_restaurants": {
      const n = d?.restaurants?.length ?? 0;
      return n === 0
        ? "No matches — trying something else…"
        : `Found ${plural(n, "restaurant")} — choosing…`;
    }
    case "get_menu": {
      const r = restaurantName(input(part), names);
      return r ? `Reading the menu at ${r}…` : "Reading the menu…";
    }
    case "add_to_cart":
    case "update_cart_item":
      return "Cart updated — checking the details…";
    case "preview_order":
      return "Writing up your order summary…";
    case "place_order":
      return "Order placed — confirming the details…";
    default:
      return "Putting your answer together…";
  }
}
