"use client";

import { Check, ChevronDown, Hourglass, Info, LoaderCircle, X } from "lucide-react";
import Link from "next/link";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { plural } from "@/lib/plural";
import { cn } from "@/lib/utils";
import { rupees } from "../api";
import { formatRupeesInText } from "./money-text";
import { Twig } from "./twig";
import {
  doneLabel,
  friendlyNote,
  stepResult,
  stepStatus,
  toolData,
  toolError,
  type Names,
  type ToolPart,
} from "./steps";

export type StepTimes = Record<string, { start?: number; end?: number }>;

/**
 * One friendly line while Genie works ("Checking the menu at Chaat Hub 1…"), led
 * by the growing twig: one leaf per finished step (BRIEF §5). Elapsed seconds
 * appear after 2 s, "Taking longer than usual" after 12 s. It fades once the
 * reply starts streaming. role=status is polite; the seconds sit outside it so
 * screen readers don't hear every tick.
 */
export function ThinkingStatus({
  label,
  fading,
  leaves = 0,
  seconds = 0,
}: {
  label: string;
  fading: boolean;
  leaves?: number;
  seconds?: number;
}) {
  return (
    <div
      aria-hidden={fading || undefined}
      className={cn(
        "flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm transition-opacity duration-300 motion-reduce:transition-none",
        fading ? "opacity-0" : "opacity-100",
      )}
    >
      <Twig leaves={leaves} growing />
      <div role="status" aria-live="polite" data-testid="genie-status">
        <span className="text-shimmer">{label}</span>
      </div>
      {seconds >= 2 && (
        <span className="num text-xs text-muted-foreground" data-testid="genie-elapsed">
          {seconds} s{seconds >= 12 ? " · Taking longer than usual" : ""}
        </span>
      )}
    </div>
  );
}

/** A dish was skipped, a restaurant is closed…: said plainly, inside the conversation. */
export function StepNote({ part, names }: { part: ToolPart; names: Names }) {
  const note = friendlyNote(part, names);
  if (!note) return null;
  return (
    <p
      role="note"
      data-testid="step-note"
      className="my-1.5 flex items-start gap-2 rounded-md bg-muted/70 px-3 py-2 text-xs text-foreground"
    >
      <Info className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      {formatRupeesInText(note)}
    </p>
  );
}

const short = (v: unknown) => {
  const s = JSON.stringify(v, null, 2) ?? "";
  return s.length > 4000 ? `${s.slice(0, 4000)}\n…` : s;
};

function duration(t: { start?: number; end?: number } | undefined): string | null {
  if (!t?.start || !t.end || t.end < t.start) return null;
  const s = (t.end - t.start) / 1000;
  if (s < 0.1) return "<0.1 s";
  return s < 10 ? `${s.toFixed(1)} s` : `${Math.round(s)} s`;
}

function StepRow({
  part,
  names,
  diet,
  time,
}: {
  part: ToolPart;
  names: Names;
  diet?: string;
  time?: { start?: number; end?: number };
}) {
  const [open, setOpen] = useState(false);
  const detailsId = useId();
  const status = stepStatus(part);
  const err = toolError(part);
  const out = part.output as { structuredContent?: unknown } | undefined;
  const took = duration(time);
  return (
    <li
      data-testid="tool-call"
      data-tool={part.toolName}
      data-status={status}
      className="py-2 first:pt-0 last:pb-0"
    >
      <div className="flex items-start gap-2.5">
        <span
          className={cn(
            "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full",
            status === "ok" && "bg-success-soft text-success",
            status === "needs-yes" && "bg-warning-soft text-warning",
            status === "error" && "bg-danger-soft text-destructive",
            status === "running" && "text-live",
          )}
        >
          {status === "ok" ? (
            <Check className="size-3" aria-label="Done" />
          ) : status === "needs-yes" ? (
            <Hourglass className="size-3" aria-label="Needs your yes" />
          ) : status === "error" ? (
            <X className="size-3" aria-label="Didn't go through" />
          ) : (
            <LoaderCircle
              className="size-3 animate-spin motion-reduce:animate-none"
              aria-label="Running"
            />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="text-foreground">
              {doneLabel(part, names, { diet })}{" "}
              <code className="font-mono text-[11px] text-muted-foreground">{part.toolName}</code>
            </span>
            {took && <span className="num text-muted-foreground">{took}</span>}
          </div>
          <div className={status === "needs-yes" ? "text-warning" : "text-muted-foreground"}>
            {status === "needs-yes" ? `Needs your yes · ${stepResult(part)}` : stepResult(part)}
          </div>
          <button
            type="button"
            className="mt-0.5 text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            aria-expanded={open}
            aria-controls={detailsId}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? "Hide details" : "Show details"}
          </button>
          {/* Raw tool call for the curious; kept in the DOM so its text is findable. */}
          <div id={detailsId} hidden={!open} className="mt-1 space-y-1 font-mono">
            <div className="text-muted-foreground">tool · {part.toolName}</div>
            <pre className="overflow-x-auto rounded bg-muted/60 p-2 whitespace-pre-wrap">
              {short(part.input ?? {})}
            </pre>
            {status !== "running" && (
              <pre className="max-h-64 overflow-auto rounded bg-muted/60 p-2 whitespace-pre-wrap">
                {short(err ?? out?.structuredContent ?? part.output ?? part.errorText)}
              </pre>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}

/** Wall time from the first step's start to the last step's end, if the server sent times. */
function totalTime(parts: ToolPart[], times?: StepTimes): string | null {
  const ts = parts.map((p) => times?.[p.toolCallId]).filter(Boolean);
  const starts = ts.map((t) => t!.start).filter((n): n is number => typeof n === "number");
  const ends = ts.map((t) => t!.end).filter((n): n is number => typeof n === "number");
  if (starts.length === 0 || ends.length === 0) return null;
  return duration({ start: Math.min(...starts), end: Math.max(...ends) });
}

/** "How I did this · 3 steps in 5.3 s": the tool trace, collapsed by default (BRIEF §5). */
export function StepsDisclosure({
  parts,
  names,
  diet,
  times,
}: {
  parts: ToolPart[];
  names: Names;
  diet?: string;
  times?: StepTimes;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  if (parts.length === 0) return null;
  const blocked = parts.filter((p) => stepStatus(p) === "error").length;
  const waiting = parts.filter((p) => stepStatus(p) === "needs-yes").length;
  const done = parts.filter((p) => stepStatus(p) === "ok").length;
  const took = totalTime(parts, times);
  return (
    <div className="mt-2 text-xs" data-testid="steps">
      <button
        type="button"
        className="inline-flex items-center gap-1.5 rounded-full py-0.5 pr-2 text-muted-foreground hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((o) => !o)}
      >
        <Twig leaves={done} className="h-4 w-7" />
        <span className="num">
          How I did this · {plural(parts.length, "step")}
          {took && ` in ${took}`}
        </span>
        {waiting > 0 && <span className="text-warning"> · needs your yes</span>}
        {blocked > 0 && <span> · {blocked} didn&apos;t go through</span>}
        <ChevronDown
          className={cn("size-3.5 transition-transform", open && "rotate-180")}
          aria-hidden
        />
      </button>
      <ol
        id={listId}
        hidden={!open}
        className="mt-2 divide-y rounded-lg border bg-background/60 px-3 py-2"
      >
        {parts.map((p) => (
          <StepRow
            key={p.toolCallId}
            part={p}
            names={names}
            diet={diet}
            time={times?.[p.toolCallId]}
          />
        ))}
      </ol>
    </div>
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

/**
 * The payment choice under the newest order summary that hasn't been placed yet.
 * Shown once per preview (never per tool call or step). "Cash on delivery" sends
 * a plain confirmation that still goes through the place_order gate (a second
 * OK is still required over budget or over ₹2,000). Online payment happens on
 * the checkout page (Razorpay test mode), never inside the chat.
 */
export function PaymentChoice({
  onCod,
  onlineEnabled,
  disabled,
}: {
  onCod: () => void;
  onlineEnabled: boolean;
  disabled: boolean;
}) {
  return (
    <div
      className="my-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
      data-testid="payment-choice"
    >
      <span>Place this order:</span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        className="h-8 rounded-full"
        onClick={onCod}
        disabled={disabled}
      >
        Cash on delivery
      </Button>
      {onlineEnabled && (
        <Button asChild size="sm" variant="ghost" className="h-8 rounded-full">
          <Link href="/cart" data-testid="pay-online-hint">
            Pay online (test mode)
          </Link>
        </Button>
      )}
    </div>
  );
}

export { toolData, type ToolPart };
