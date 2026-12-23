import { cn } from "@/lib/utils";

/**
 * The growing twig (design/BRIEF.md §5): one leaf per finished tool call, a
 * pulsing bud where the next leaf will grow while Genie works. It shows real
 * progress only. Under reduced motion it is a still drawing.
 */
const LEAVES = [
  "M14 23C8 21 7 14 10 9C16 12 17 18 14 23Z",
  "M25 19.5C27 25.5 33 27.5 37.5 24.5C35.5 19.5 30.5 17.5 25 19.5Z",
  "M36 14.5C31 10.5 32 4.5 36.5 1.5C40.5 5.5 40.5 10.5 36 14.5Z",
];
const BUDS: [number, number][] = [
  [14, 23],
  [25, 19.5],
  [36, 14.5],
  [48, 9],
];

export function Twig({
  leaves,
  growing = false,
  className,
}: {
  leaves: number;
  growing?: boolean;
  className?: string;
}) {
  const n = Math.min(LEAVES.length, Math.max(0, leaves));
  const bud = BUDS[n]!;
  return (
    <svg
      viewBox="0 0 52 30"
      className={cn("twig", growing && "twig-growing", className)}
      aria-hidden
      focusable="false"
    >
      <path className="twig-stem" d="M3 25C16 24 30 19 48 9" />
      {LEAVES.slice(0, n).map((d) => (
        <path key={d} className="twig-leaf" d={d} />
      ))}
      {growing && <circle key={n} className="twig-bud" cx={bud[0]} cy={bud[1]} r="2.6" />}
    </svg>
  );
}
