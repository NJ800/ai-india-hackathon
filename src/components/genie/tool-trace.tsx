"use client";

import { Check, ChevronDown, Hourglass, Info, LoaderCircle, X } from "lucide-react";
import { useId, useState } from "react";
import { plural } from "@/lib/plural";
import { cn } from "@/lib/utils";
import { formatRupeesInText } from "./money-text";
import { TiffinMark } from "../app/tiffin-mark";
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

/** One real step of the turn in progress: its words and where it is. Never invented. */
export interface LiveStep {
  id: string;
  label: string;
  status: "running" | "ok" | "needs-yes" | "error";
}

/**
 * Genie at work (redesign v3 §7.4): the tiffin's tiers slide, each real tool
 * step appears as it starts, runs, then ticks off. Elapsed seconds after 2 s,
 * "Taking longer than usual" after 12 s; Stop is in the input bar. The current
 * step is announced politely (role=status); the seconds sit outside it so
 * screen readers don't hear every tick. It fades once the reply text streams.
 */
export function ThinkingStatus({
  label,
  fading,
  steps = [],
  seconds = 0,
}: {
  label: string;
  fading: boolean;
  steps?: LiveStep[];
  seconds?: number;
}) {
  return (
    <div
      aria-hidden={fading || undefined}
      data-testid="work-steps"
      className={cn(
        "max-w-md rounded-photo bg-surface-3/70 px-3.5 py-3 text-sm transition-opacity duration-300 motion-reduce:transition-none",
        fading ? "opacity-0" : "opacity-100",
      )}
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <TiffinMark state="working" decorative className="size-7 text-foreground" />
        <div role="status" aria-live="polite" data-testid="genie-status" className="min-w-0 flex-1">
          {label}
        </div>
        {seconds >= 2 && (
          <span className="num text-xs text-muted-foreground" data-testid="genie-elapsed">
            {seconds} s{seconds >= 12 ? " · Taking longer than usual" : ""}
          </span>
        )}
      </div>
      {steps.length > 0 && (
        <ol className="mt-2 space-y-1 pl-1" aria-label="Steps so far">
          {steps.map((st) => (
            <li
              key={st.id}
              data-testid="live-step"
              data-status={st.status}
              className="step-in flex items-start gap-2 text-xs"
            >
              <span
                className={cn(
                  "mt-px flex size-4 shrink-0 items-center justify-center rounded-full",
                  st.status === "ok" && "bg-success-soft text-success",
                  st.status === "needs-yes" && "bg-warning-soft text-warning",
                  st.status === "error" && "bg-danger-soft text-destructive",
                  st.status === "running" && "text-live",
                )}
              >
                {st.status === "ok" ? (
                  <Check className="size-3" aria-label="Done" />
                ) : st.status === "needs-yes" ? (
                  <Hourglass className="size-3" aria-label="Needs your yes" />
                ) : st.status === "error" ? (
                  <X className="size-3" aria-label="Didn't go through" />
                ) : (
                  <LoaderCircle
                    className="size-3 animate-spin motion-reduce:animate-none"
                    aria-label="Running"
                  />
                )}
              </span>
              <span
                className={st.status === "running" ? "text-foreground" : "text-muted-foreground"}
              >
                {formatRupeesInText(st.label)}
              </span>
            </li>
          ))}
        </ol>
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
        <TiffinMark state="done" decorative className="size-4" />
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

export { toolData, type ToolPart };
