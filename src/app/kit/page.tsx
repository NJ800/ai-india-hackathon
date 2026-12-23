import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { EmptyState, VegMark } from "@/components/app/bits";
import { CuisineIcon } from "@/components/app/cuisine-icons";
import { SpiceMeter, StageIcon } from "@/components/app/food-icons";
import { Photo, PhotoPlaceholder } from "@/components/app/photo";
import { PriceSummary } from "@/components/app/price-summary";
import { Stamp } from "@/components/app/stamp";
import { SteelPlates } from "@/components/app/steel-plates";
import { Ticket, TicketLine, TicketSkeleton, type TicketVariant } from "@/components/app/ticket";
import { TiffinMark, type TiffinState } from "@/components/app/tiffin-mark";
import { CUISINES } from "@/components/app/cuisine-image";
import { dishPhotos } from "@/lib/photos";

/**
 * Redesign v3 design kit: every shared piece in every state, for review and
 * screenshots. Development only: 404 in production. The sample order uses a
 * real dataset dish (D0001, R001) and the real fee rules (₹20 + 5% GST).
 */
export default function KitPage() {
  if (process.env.NODE_ENV === "production") notFound();
  const dosa = dishPhotos("Mysore Masala Dosa")[0];
  const price = {
    subtotal_rupees: 686,
    delivery_fee_rupees: 20,
    taxes_rupees: 34.3,
    total_rupees: 740.3,
  };
  const line = (variant: TicketVariant) => (
    <TicketLine
      quantity={2}
      name="Mysore Masala Dosa"
      price={686}
      mark={<VegMark type="veg" />}
      reason={variant === "printing" ? "Ready in 25 min, the fastest dosa near you" : undefined}
      photo={dosa ? <Photo photo={dosa} sizes="56px" alt="" className="size-full" /> : undefined}
    />
  );
  const stamps = ["PLACED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED", "CONFIRMED"];
  const states: TiffinState[] = ["idle", "listening", "working", "done"];

  return (
    <main className="mx-auto max-w-6xl space-y-12 bg-surface-1 px-4 py-10 sm:px-8">
      <header>
        <h1 className="font-heading text-4xl font-[750]">Design kit</h1>
        <p className="text-sm text-muted-foreground">Redesign v3 foundations. Development only.</p>
      </header>

      <section aria-labelledby="k-surfaces" className="space-y-3">
        <h2 id="k-surfaces" className="text-2xl">
          Surfaces and bands
        </h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {(
            [
              ["surface-1 · page", "bg-surface-1 ring-1 ring-border"],
              ["surface-2 · one object", "bg-surface-2"],
              ["surface-3 · inset", "bg-surface-3"],
            ] as const
          ).map(([name, cls]) => (
            <div key={name} className={`rounded-photo p-4 text-sm ${cls}`}>
              {name}
            </div>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="relative isolate h-36 overflow-hidden rounded-photo bg-linear-[115deg] from-maroon to-maroon-deep p-5 text-maroon-ink">
            <SteelPlates onBand className="-z-10" />
            <p className="font-heading text-2xl font-[750]">Maroon</p>
            <p className="text-sm">Home, Genie, login</p>
          </div>
          <div className="relative isolate h-36 overflow-hidden rounded-photo bg-linear-[115deg] from-mustard to-mustard-deep p-5 text-mustard-ink">
            <SteelPlates className="-z-10" />
            <p className="font-heading text-2xl font-[750]">Mustard</p>
            <p className="text-sm">Restaurants</p>
          </div>
          <div className="relative isolate h-36 overflow-hidden rounded-photo bg-green-band p-5 text-green-ink">
            <SteelPlates className="-z-10" />
            <p className="font-heading text-2xl font-[750]">Green</p>
            <p className="text-sm">Speed, tracking</p>
          </div>
        </div>
        <Button className="h-11 rounded-[10px] bg-action px-6 text-action-ink hover:bg-action/90">
          Main action (pink, one per view)
        </Button>
      </section>

      <section aria-labelledby="k-tiffin" className="space-y-3">
        <h2 id="k-tiffin" className="text-2xl">
          Genie mark
        </h2>
        <div className="flex flex-wrap gap-8">
          {states.map((s) => (
            <figure key={s} className="flex flex-col items-center gap-2 text-sm">
              <TiffinMark state={s} level={s === "listening" ? 0.6 : 0} className="size-16" />
              <figcaption>{s}</figcaption>
            </figure>
          ))}
        </div>
      </section>

      <section aria-labelledby="k-stamps" className="space-y-3">
        <h2 id="k-stamps" className="text-2xl">
          Status stamps
        </h2>
        <div className="flex flex-wrap gap-4 rounded-photo bg-surface-2 p-5">
          {stamps.map((s) => (
            <Stamp key={s} status={s} className="-rotate-6" />
          ))}
        </div>
      </section>

      <section aria-labelledby="k-tickets" className="space-y-3">
        <h2 id="k-tickets" className="text-2xl">
          Kitchen ticket
        </h2>
        <div className="grid items-start gap-6 md:grid-cols-2 xl:grid-cols-3">
          {(["printing", "editable", "confirmed", "live", "past", "cancelled"] as const).map(
            (v) => (
              <div key={v} className="space-y-1.5">
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  {v}
                </p>
                <Ticket
                  variant={v}
                  title="Chaat Hub 1"
                  meta="#f67e6d25 · 24 Dec, 04:46 IST"
                  stamp={
                    v === "printing" || v === "editable" ? undefined : (
                      <Stamp
                        status={
                          v === "confirmed"
                            ? "CONFIRMED"
                            : v === "live"
                              ? "PREPARING"
                              : v === "past"
                                ? "DELIVERED"
                                : "CANCELLED"
                        }
                      />
                    )
                  }
                  footer={
                    <PriceSummary price={price} budget={v === "editable" ? 500 : undefined} />
                  }
                >
                  {line(v)}
                </Ticket>
              </div>
            ),
          )}
          <div className="space-y-1.5">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              loading
            </p>
            <TicketSkeleton />
          </div>
        </div>
      </section>

      <section aria-labelledby="k-icons" className="space-y-3">
        <h2 id="k-icons" className="text-2xl">
          Icons
        </h2>
        <div className="flex flex-wrap gap-5 rounded-photo bg-surface-2 p-5">
          {["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"].map(
            (s) => (
              <span key={s} className="flex flex-col items-center gap-1 text-xs">
                <StageIcon stage={s} className="size-8" />
                {s.toLowerCase().replaceAll("_", " ")}
              </span>
            ),
          )}
        </div>
        <div className="flex flex-wrap gap-5 rounded-photo bg-surface-2 p-5">
          {CUISINES.map((c) => (
            <span key={c} className="flex flex-col items-center gap-1 text-xs">
              <CuisineIcon cuisine={c} className="size-8" />
              {c}
            </span>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-6 rounded-photo bg-surface-2 p-5 text-sm">
          {[0, 2, 3, 5].map((l) => (
            <span key={l} className="flex items-center gap-2">
              <SpiceMeter level={l} /> {l}/5
            </span>
          ))}
        </div>
      </section>

      <section aria-labelledby="k-photo" className="space-y-3">
        <h2 id="k-photo" className="text-2xl">
          Photo and fallback
        </h2>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {dosa && <Photo photo={dosa} sizes="25vw" className="aspect-4/3 w-full rounded-photo" />}
          <PhotoPlaceholder
            cuisine="South Indian"
            label="Rava Idli"
            className="aspect-4/3 rounded-photo"
          />
          <PhotoPlaceholder
            cuisine="Desserts"
            label="Kesar Rasmalai"
            className="aspect-4/3 rounded-photo"
          />
          <PhotoPlaceholder cuisine="Chinese" className="aspect-4/3 rounded-photo" />
        </div>
      </section>

      <section aria-labelledby="k-price" className="space-y-3">
        <h2 id="k-price" className="text-2xl">
          Price summary
        </h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <PriceSummary price={price} budget={5000} className="rounded-photo bg-surface-2 p-5" />
          <PriceSummary price={price} budget={500} className="rounded-photo bg-surface-2 p-5" />
        </div>
      </section>

      <section aria-labelledby="k-empty" className="space-y-3">
        <h2 id="k-empty" className="text-2xl">
          Empty state
        </h2>
        <EmptyState
          title="No orders yet"
          art={
            <PhotoPlaceholder cuisine="North Indian" className="size-28 rounded-photo sm:size-32" />
          }
          action={
            <>
              <Button className="h-11 rounded-[10px] bg-action px-5 text-action-ink">
                Browse restaurants
              </Button>
              <Button variant="outline" className="h-11 rounded-[10px] px-5">
                Ask Genie
              </Button>
            </>
          }
        >
          Orders you place here or through Genie stack up here, ready to reorder.
        </EmptyState>
      </section>
    </main>
  );
}
