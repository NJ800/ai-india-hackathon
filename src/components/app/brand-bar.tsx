import Link from "next/link";
import { SteelPlates } from "./steel-plates";
import { TiffinMark } from "./tiffin-mark";

/**
 * The slim maroon band for pages outside the signed-in shell (credits, evals,
 * group, offline, not found, errors): same mark, same width, so every page is
 * recognisably Twiggy.
 */
export function BrandBar({ label }: { label?: string }) {
  return (
    <header className="relative isolate overflow-hidden bg-maroon text-maroon-ink">
      <SteelPlates onBand className="-z-10" />
      <div className="container-fluid flex h-14 items-center gap-3">
        <Link
          href="/"
          className="font-heading flex min-h-11 items-center gap-2 text-xl font-[750] tracking-tight"
        >
          <TiffinMark state="idle" decorative className="size-6" />
          Twiggy
        </Link>
        {label && <span className="text-sm opacity-85">{label}</span>}
      </div>
    </header>
  );
}
