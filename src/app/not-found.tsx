import type { Metadata } from "next";
import Link from "next/link";
import { BrandBar } from "@/components/app/brand-bar";
import { ScenePhoto } from "@/components/app/scene-photo";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Not found · Twiggy" };

export default function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col">
      <BrandBar />
      <main className="container-fluid flex max-w-5xl flex-1 items-center py-10">
        <div className="grid w-full items-center gap-8 overflow-hidden rounded-photo bg-surface-2 md:grid-cols-2">
          <ScenePhoto
            id="stall"
            sizes="(min-width: 768px) 50vw, 100vw"
            eager
            className="size-full"
          />
          <div className="p-6 md:p-8">
            <h1 className="text-fluid-h1 font-heading font-[700]">
              This page isn&apos;t on the menu
            </h1>
            <p className="mt-2 text-muted-foreground">
              The link may be old or mistyped. Restaurants and your orders are a tap away.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button
                asChild
                size="pill"
                className="h-11 bg-action text-action-ink hover:bg-action/90"
              >
                <Link href="/">Browse restaurants</Link>
              </Button>
              <Button asChild size="pill" variant="outline" className="h-11">
                <Link href="/orders">Your orders</Link>
              </Button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
