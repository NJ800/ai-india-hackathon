import type { CSSProperties, ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { rupees } from "../api";

/**
 * One order = one kitchen ticket that follows the person through the site
 * (redesign v3 §4). Genie prints it, Cart edits it, confirming stamps it,
 * tracking moves it, Orders stacks it.
 *
 * - printing: lines arrive one by one, as real results come in
 * - editable: lines carry quantity controls (the cart)
 * - confirmed: stamped after the person's yes
 * - live: an order on its way
 * - past: a delivered order, ready to reorder
 * - cancelled: muted, stamped "Cancelled"
 */
export type TicketVariant = "printing" | "editable" | "confirmed" | "live" | "past" | "cancelled";

export function Ticket({
  variant,
  title,
  meta,
  stamp,
  footer,
  children,
  className,
  as: Tag = "article",
  titleAs: Title = "h3",
  titleId,
  ...rest
}: {
  variant: TicketVariant;
  title: ReactNode;
  /** One short line under the title: order number, time, restaurant facts. */
  meta?: ReactNode;
  /** A <Stamp>, set into the top-right corner. */
  stamp?: ReactNode;
  /** Usually the <PriceSummary> and the ticket's one action. */
  footer?: ReactNode;
  children?: ReactNode;
  className?: string;
  as?: "article" | "section" | "div" | "li";
  /** The title's heading level, to fit the page outline. */
  titleAs?: "h2" | "h3";
  titleId?: string;
  "data-testid"?: string;
  "aria-label"?: string;
}) {
  return (
    <Tag
      data-testid={rest["data-testid"] ?? "ticket"}
      data-variant={variant}
      aria-label={rest["aria-label"]}
      className={cn(
        "ticket relative bg-surface-2 px-4 pt-5 pb-6 sm:px-5",
        variant === "cancelled" && "ticket-void",
        className,
      )}
    >
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <Title id={titleId} className="font-heading text-lg leading-tight font-[700] text-pretty">
            {title}
          </Title>
          {meta && <p className="num mt-0.5 text-xs text-muted-foreground">{meta}</p>}
        </div>
        {stamp && <div className="shrink-0 -rotate-6 pt-0.5">{stamp}</div>}
      </header>
      {children && (
        <>
          <div className="ticket-tear my-3" aria-hidden />
          <ul className="space-y-3">{children}</ul>
        </>
      )}
      {footer && (
        <>
          <div className="ticket-tear my-3" aria-hidden />
          {footer}
        </>
      )}
    </Tag>
  );
}

/**
 * One line of the ticket: photo, quantity × name, price, and at most one
 * specific reason. `index` staggers the printing animation.
 */
export function TicketLine({
  photo,
  quantity,
  name,
  price,
  mark,
  reason,
  action,
  index = 0,
  reasonTone = "muted",
  ...rest
}: {
  photo?: ReactNode;
  quantity: number;
  name: string;
  /** The line total in rupees, as the backend sent it. */
  price: number;
  /** The diet mark, beside the name. */
  mark?: ReactNode;
  /** One specific reason for this dish; never the same words on every line. */
  reason?: string;
  /** Quantity stepper or remove button (editable tickets). */
  action?: ReactNode;
  index?: number;
  /** "alert" for a reason the line can't be ordered (profile conflict, closed). */
  reasonTone?: "muted" | "alert";
  "data-testid"?: string;
}) {
  return (
    <li
      data-testid={rest["data-testid"] ?? "ticket-line"}
      className="ticket-line"
      style={{ "--i": index } as CSSProperties}
    >
      <div className="flex items-center gap-3">
        {photo && (
          <div className="size-12 shrink-0 overflow-hidden rounded-photo bg-surface-3 sm:size-14">
            {photo}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="flex items-start gap-1.5 text-sm leading-snug font-medium">
            {mark && <span className="mt-0.5">{mark}</span>}
            <span className="min-w-0">
              <span className="num text-muted-foreground">{quantity}×</span> {name}
            </span>
          </p>
          {reason && (
            <p
              className={cn(
                "mt-0.5 line-clamp-2 text-xs",
                reasonTone === "alert" ? "text-destructive" : "text-muted-foreground",
              )}
            >
              {reason}
            </p>
          )}
        </div>
        <span className="num shrink-0 self-start text-sm font-medium">{rupees(price)}</span>
      </div>
      {action && <div className={cn("mt-2", photo && "pl-15 sm:pl-[4.25rem]")}>{action}</div>}
    </li>
  );
}

/** A ticket-shaped placeholder while an order or a reply loads: same size, no layout shift. */
export function TicketSkeleton({ lines = 2, className }: { lines?: number; className?: string }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading"
      data-testid="ticket-skeleton"
      className={cn("ticket bg-surface-2 px-4 pt-5 pb-6 sm:px-5", className)}
    >
      <Skeleton className="h-5 w-2/5 bg-surface-3" />
      <Skeleton className="mt-2 h-3 w-1/4 bg-surface-3" />
      <div className="ticket-tear my-3" aria-hidden />
      <div className="space-y-3">
        {Array.from({ length: lines }, (_, i) => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton className="size-12 rounded-photo bg-surface-3 sm:size-14" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-3/5 bg-surface-3" />
              <Skeleton className="h-3 w-2/5 bg-surface-3" />
            </div>
            <Skeleton className="h-4 w-12 bg-surface-3" />
          </div>
        ))}
      </div>
    </div>
  );
}
