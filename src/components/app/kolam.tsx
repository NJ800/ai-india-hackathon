import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * The kolam: the dot-and-loop floor drawing of South India, as a repeating
 * pattern. Decorative. `fade` keeps it at about a quarter strength behind text
 * on the left and full strength on the right.
 */
export function Kolam({ className, fade = true }: { className?: string; fade?: boolean }) {
  const id = `kolam-${useId().replace(/:/g, "")}`;
  const corners = [
    [28, 28],
    [0, 0],
    [56, 0],
    [0, 56],
    [56, 56],
  ];
  return (
    <svg
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-0 size-full text-[var(--kolam)]",
        fade && "kolam-fade",
        className,
      )}
    >
      <defs>
        <pattern id={id} width="56" height="56" patternUnits="userSpaceOnUse">
          <g fill="none" stroke="currentColor" strokeWidth="2">
            {corners.map(([x, y]) => (
              <circle key={`r${x}-${y}`} cx={x} cy={y} r="20" />
            ))}
          </g>
          <g fill="currentColor">
            {corners.map(([x, y]) => (
              <circle key={`d${x}-${y}`} cx={x} cy={y} r="3" />
            ))}
          </g>
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}
