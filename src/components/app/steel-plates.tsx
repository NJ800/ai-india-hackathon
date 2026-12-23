import { useId } from "react";
import { cn } from "@/lib/utils";

/** One steel thali seen from above: rim, well and a highlight arc where the light catches it. */
function Plate({ cx, cy }: { cx: number; cy: number }) {
  return (
    <g transform={`translate(${cx} ${cy})`}>
      <circle r="12" strokeWidth="1.6" />
      <circle r="8" strokeWidth="1.1" />
      <path d="M-5.6 -9.6A11 11 0 0 1 4 -10.3" strokeWidth="1.6" />
      <circle cx="3.5" cy="3" r="1.1" fill="currentColor" stroke="none" />
    </g>
  );
}

/**
 * Twiggy's brand texture: rows of steel plates, each row offset by half a plate,
 * like a rack in a mess kitchen. Decorative. `onBand` lightens it for the maroon
 * band; `fade` keeps it at about a quarter strength behind text on the left.
 */
export function SteelPlates({
  className,
  fade = true,
  onBand = false,
}: {
  className?: string;
  fade?: boolean;
  onBand?: boolean;
}) {
  const id = `plates-${useId().replace(/:/g, "")}`;
  return (
    <svg
      aria-hidden
      data-testid="steel-plates"
      className={cn(
        "pointer-events-none absolute inset-0 size-full",
        onBand ? "text-[var(--plate-on-band)]" : "text-[var(--plate)]",
        fade && "plates-fade",
        className,
      )}
    >
      <defs>
        <pattern id={id} width="56" height="48" patternUnits="userSpaceOnUse">
          <g fill="none" stroke="currentColor" strokeLinecap="round">
            <Plate cx={14} cy={12} />
            <Plate cx={42} cy={36} />
          </g>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}
