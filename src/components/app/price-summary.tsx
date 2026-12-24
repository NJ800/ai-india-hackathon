import { cn } from "@/lib/utils";
import { RollingNumber } from "./rolling-number";
import { rupees } from "../api";
import { budgetStatus, priceRows, type PriceInput } from "./ticket-model";

/** The budget meter: green under, amber and full when over, with the words saying by how much. */
export function BudgetMeter({ total, budget }: { total: number; budget: number }) {
  const s = budgetStatus(total, budget);
  if (s.kind === "none") return null;
  const over = s.kind === "over";
  return (
    <div className="mt-3" data-testid="budget-bar">
      <div
        className="h-1.5 overflow-hidden rounded-full bg-surface-3"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={budget}
        aria-valuenow={Math.min(total, budget)}
        aria-label="Budget used"
      >
        <div
          className={cn(
            "h-full rounded-full transition-[width] duration-300",
            over ? "bg-warning" : "bg-success",
          )}
          style={{ width: `${s.share * 100}%` }}
        />
      </div>
      <p className={cn("num mt-1 text-xs", over ? "text-warning" : "text-muted-foreground")}>
        {s.text}
      </p>
    </div>
  );
}

/**
 * Item total, ₹20 delivery, 5% GST and the final total, all as the backend sent
 * them, then the budget status. Shown before checkout, in the confirm card and
 * on the receipt, so the fees are never a surprise.
 */
export function PriceSummary({
  price,
  budget,
  totalTestId,
  className,
}: {
  price: PriceInput;
  /** data-testid on the total amount, for tests that read it. */
  totalTestId?: string;
  /** The profile budget; omit to hide the budget line (e.g. a past receipt). */
  budget?: number;
  className?: string;
}) {
  const { lines, total } = priceRows(price);
  return (
    <div className={className} data-testid="price-summary">
      <dl className="space-y-1.5 text-sm">
        {lines.map((l) => (
          <div key={l.label} className="flex justify-between gap-4 text-muted-foreground">
            <dt>{l.label}</dt>
            <dd className="num">{rupees(l.rupees)}</dd>
          </div>
        ))}
        <div className="flex items-baseline justify-between gap-4 border-t border-dashed border-input/60 pt-2">
          <dt className="font-medium text-foreground">Total</dt>
          <dd
            data-testid={totalTestId}
            className="num font-heading text-2xl font-[700] text-foreground"
          >
            <RollingNumber text={rupees(total)} />
          </dd>
        </div>
      </dl>
      {budget !== undefined && <BudgetMeter total={total} budget={budget} />}
    </div>
  );
}
