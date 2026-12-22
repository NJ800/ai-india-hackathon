"use client";

import { rupees } from "../api";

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

/* eslint-disable @typescript-eslint/no-explicit-any */
function summarize(part: ToolPart): string {
  if (part.state === "input-streaming" || part.state === "input-available") return "running…";
  const err = toolError(part);
  if (err) return `${err.code}: ${err.message}`;
  const d = toolData<any>(part);
  if (!d) return "done";
  switch (part.toolName) {
    case "search_restaurants":
      return `${d.restaurants?.length ?? 0} restaurants`;
    case "get_menu":
      return `${d.restaurant?.name ?? ""}: ${d.dishes?.length ?? 0} dishes`;
    case "add_to_cart":
    case "update_cart_item":
    case "clear_cart":
    case "view_cart":
      return `${d.item_count ?? 0} items · ${rupees(d.total_rupees ?? 0)}`;
    case "preview_order":
      return `${rupees(d.total_rupees)} · ${d.eta_min} min${d.required_acknowledgements?.length ? ` · needs ${d.required_acknowledgements.join(", ")}` : ""}`;
    case "place_order":
    case "track_order":
    case "cancel_order":
      return `${d.status} · ${String(d.order_id).slice(0, 8)}`;
    default:
      return "done";
  }
}
/* eslint-enable @typescript-eslint/no-explicit-any */

const short = (v: unknown) => {
  const s = JSON.stringify(v, null, 2) ?? "";
  return s.length > 4000 ? `${s.slice(0, 4000)}\n…` : s;
};

/** Collapsible trace row: tool name, args and a short result. */
export function ToolCall({ part }: { part: ToolPart }) {
  const err = toolError(part);
  const running = part.state === "input-streaming" || part.state === "input-available";
  const out = part.output as McpResult | undefined;
  return (
    <details
      className={`my-1.5 rounded-md border text-xs ${err ? "border-destructive/30 bg-danger-soft" : "bg-muted/50"}`}
      data-testid="tool-call"
      data-tool={part.toolName}
      data-status={running ? "running" : err ? "error" : "ok"}
    >
      <summary className="cursor-pointer px-2.5 py-1.5 font-mono">
        <span
          className={err ? "text-destructive" : running ? "text-muted-foreground" : "text-success"}
        >
          {err ? "✕" : running ? "…" : "✓"}
        </span>{" "}
        <span className="font-semibold">{part.toolName}</span>{" "}
        <span className="text-muted-foreground">{summarize(part)}</span>
      </summary>
      <div className="space-y-1 border-t px-2.5 py-1.5">
        <div className="text-muted-foreground">args</div>
        <pre className="overflow-x-auto whitespace-pre-wrap">{short(part.input ?? {})}</pre>
        {!running && (
          <>
            <div className="text-muted-foreground">result</div>
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap">
              {short(err ?? out?.structuredContent ?? out ?? part.errorText)}
            </pre>
          </>
        )}
      </div>
    </details>
  );
}

const ACK_TEXT: Record<string, string> = {
  over_budget: "over your budget",
  high_value: "over ₹2,000",
};

/**
 * Shown under a successful preview that needs acknowledgements, straight from
 * the preview data, so the user sees the warning even if the model omits it.
 */
export function PreviewNotice({ part }: { part: ToolPart }) {
  if (part.toolName !== "preview_order") return null;
  const d = toolData<{ total_rupees: number; required_acknowledgements?: string[] }>(part);
  const acks = d?.required_acknowledgements ?? [];
  if (!d || acks.length === 0) return null;
  return (
    <p
      role="note"
      data-testid="ack-notice"
      className="my-1.5 rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-xs text-foreground"
    >
      This order ({rupees(d.total_rupees)}) is {acks.map((a) => ACK_TEXT[a] ?? a).join(" and ")}.
      You&apos;ll be asked to confirm twice before it is placed.
    </p>
  );
}
