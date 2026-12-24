"use client";

import { AlertCircle, Minus, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { ORDER_STATUS_LABEL } from "./format";

/**
 * The Indian veg / non-veg mark: a square outline with a dot (veg, green) or
 * triangle (non-veg, brown-red). Egg uses an amber dot. Labelled for screen readers.
 */
/**
 * Diet mark (BRIEF §5): veg = green circle in a square, egg = amber circle plus
 * the word "Egg", non-veg = brown-red triangle. Shape carries the meaning, not
 * colour alone, and there is always a text alternative.
 */
export function VegMark({ type, className }: { type: string; className?: string }) {
  if (type === "egg") {
    return (
      <span className={cn("inline-flex shrink-0 items-center gap-1 text-egg", className)}>
        <DietSquare type="egg" />
        <span className="text-[11px] leading-none font-[650]" aria-hidden>
          Egg
        </span>
      </span>
    );
  }
  return <DietSquare type={type} className={className} />;
}

function DietSquare({ type, className }: { type: string; className?: string }) {
  const color = type === "veg" ? "text-veg" : type === "egg" ? "text-egg" : "text-nonveg";
  const label = type === "veg" ? "Vegetarian" : type === "egg" ? "Contains egg" : "Non-vegetarian";
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex size-3.5 shrink-0 items-center justify-center rounded-[2px] border-[1.5px] border-current",
        color,
        className,
      )}
    >
      {type === "nonveg" ? (
        <svg viewBox="0 0 10 10" className="size-2" aria-hidden>
          <path d="M5 1.5 9 8.5H1z" fill="currentColor" />
        </svg>
      ) : (
        <span className="size-1.5 rounded-full bg-current" aria-hidden />
      )}
    </span>
  );
}

const STATUS_TONE: Record<string, string> = {
  PLACED: "bg-muted text-foreground",
  ACCEPTED: "bg-muted text-foreground",
  PREPARING: "bg-warning-soft text-warning",
  OUT_FOR_DELIVERY: "bg-warning-soft text-warning",
  DELIVERED: "bg-success-soft text-success",
  CANCELLED: "bg-muted text-muted-foreground line-through decoration-1",
};

export function StatusBadge({ status, ...rest }: { status: string; "data-testid"?: string }) {
  return (
    <span
      {...rest}
      className={cn(
        "inline-flex h-6 items-center rounded-full px-2.5 text-xs font-medium whitespace-nowrap",
        STATUS_TONE[status] ?? "bg-muted",
      )}
    >
      {ORDER_STATUS_LABEL[status] ?? status}
    </span>
  );
}

export function OpenBadge({ open }: { open: boolean }) {
  return (
    <span
      data-testid="open-badge"
      className={cn(
        "inline-flex h-5 items-center gap-1.5 rounded-full px-2 text-xs font-medium whitespace-nowrap",
        open ? "bg-success-soft text-success" : "bg-muted text-muted-foreground",
      )}
    >
      <span
        className={cn("size-1.5 rounded-full", open ? "bg-success" : "bg-muted-foreground")}
        aria-hidden
      />
      {open ? "Open" : "Closed"}
    </span>
  );
}

export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 pb-5">
      <div className="min-w-0">
        <h1 className="text-3xl leading-tight font-medium">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  );
}

/**
 * An empty state with something to look at and somewhere to go (redesign v3):
 * optional art (a licensed photo or an icon on the plate pattern), a short
 * title, one line, and the actions. Sits on the page by tone, not a dashed box.
 */
export function EmptyState({
  title,
  children,
  action,
  art,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  /** A photo or icon block, shown first; sized by the caller. */
  art?: ReactNode;
}) {
  return (
    <div
      data-testid="empty-state"
      className="flex flex-col items-center gap-5 rounded-photo bg-surface-2 px-6 py-10 text-center sm:flex-row sm:items-center sm:gap-8 sm:px-10 sm:text-left"
    >
      {art && <div className="shrink-0">{art}</div>}
      <div className="min-w-0">
        <p className="font-heading text-xl font-[700] text-balance">{title}</p>
        {children && <p className="mt-1 max-w-md text-sm text-muted-foreground">{children}</p>}
        {action && (
          <div className="mt-4 flex flex-wrap justify-center gap-2 sm:justify-start">{action}</div>
        )}
      </div>
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-danger-soft px-4 py-3 text-sm"
    >
      <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
      <p className="flex-1 text-foreground">{message}</p>
      {onRetry && (
        <Button size="sm" variant="outline" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

/** Rows of placeholder lines shaped like the list that is loading. */
export function ListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading"
      className="divide-y rounded-lg border bg-card"
    >
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 px-4 py-4">
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
          <Skeleton className="h-8 w-16" />
        </div>
      ))}
    </div>
  );
}

export function QuantityStepper({
  name,
  quantity,
  onChange,
  disabled,
  max = 20,
}: {
  name: string;
  quantity: number;
  onChange: (q: number) => void;
  disabled?: boolean;
  max?: number;
}) {
  return (
    <div
      role="group"
      aria-label={`Quantity of ${name}`}
      className="inline-flex h-10 items-center rounded-[10px] bg-surface-3 pointer-coarse:h-11"
    >
      <Button
        size="icon-sm"
        variant="ghost"
        className="size-10 text-foreground hover:bg-surface-2 pointer-coarse:size-11"
        aria-label={quantity === 1 ? `Remove ${name}` : `One less ${name}`}
        disabled={disabled}
        onClick={() => onChange(quantity - 1)}
      >
        <Minus />
      </Button>
      <span className="num w-6 text-center text-sm font-medium" aria-live="polite">
        {quantity}
      </span>
      <Button
        size="icon-sm"
        variant="ghost"
        className="size-10 text-foreground hover:bg-surface-2 pointer-coarse:size-11"
        aria-label={`One more ${name}`}
        disabled={disabled || quantity >= max}
        onClick={() => onChange(quantity + 1)}
      >
        <Plus />
      </Button>
    </div>
  );
}

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = "Keep it",
  destructive,
  busy,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false}>
        <DialogHeader>
          <DialogTitle className="font-heading text-lg font-medium">{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button
            variant={destructive ? "destructive" : "default"}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? "Please wait…" : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
