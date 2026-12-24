import { cn } from "@/lib/utils";

/**
 * A number whose digits roll to the new value (redesign v3 §12): each digit is
 * a 0–9 strip drawn in CSS and moved with transform only. The real text sits
 * in a visually hidden span, so screen readers, copy and tests read the value
 * itself; the strips are decoration. Under reduced motion the digits snap.
 */
export function RollingNumber({ text, className }: { text: string; className?: string }) {
  return (
    <span className={cn("roll-num", className)}>
      <span className="sr-only">{text}</span>
      <span aria-hidden className="roll-visual">
        {[...text].map((ch, i) =>
          /\d/.test(ch) ? (
            <span key={i} className="roll-d" style={{ "--d": Number(ch) } as React.CSSProperties} />
          ) : (
            <span key={i} className="roll-ch" data-ch={ch} />
          ),
        )}
      </span>
    </span>
  );
}
