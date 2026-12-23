import { cn } from "@/lib/utils";
import { stampFor, type StampTone } from "./ticket-model";

const TONE: Record<StampTone, string> = {
  live: "text-live",
  done: "text-success",
  void: "text-muted-foreground",
  action: "text-action",
  neutral: "text-foreground",
};

/**
 * A rubber stamp for an order's status, inked onto the ticket. The words are the
 * real status (stampFor). `land` plays the stamp landing once, when the status
 * changes live; never on a status that was already there when the page opened.
 */
export function Stamp({
  status,
  land = false,
  className,
  ...rest
}: {
  status: string;
  land?: boolean;
  className?: string;
  "data-testid"?: string;
}) {
  const { label, tone } = stampFor(status);
  return (
    <span
      data-testid={rest["data-testid"] ?? "stamp"}
      data-status={status}
      className={cn(
        "stamp inline-flex items-center rounded-[6px] border-2 border-current px-2 py-0.5",
        "font-heading text-[0.8rem] leading-none font-[750] tracking-[0.08em] whitespace-nowrap uppercase",
        "shadow-[inset_0_0_0_2px_var(--surface-2),inset_0_0_0_3px_currentColor]",
        TONE[tone],
        land && "stamp-land",
        className,
      )}
    >
      {label}
    </span>
  );
}
