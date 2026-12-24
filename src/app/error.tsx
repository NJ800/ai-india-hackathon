"use client";

import Link from "next/link";
import { useEffect } from "react";
import { BrandBar } from "@/components/app/brand-bar";
import { Button } from "@/components/ui/button";

/** A page that failed to render: say so plainly, offer a retry. Nothing about the error leaks. */
export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    document.title = "Something went wrong · Twiggy";
  }, []);
  return (
    <div className="flex min-h-dvh flex-col">
      <BrandBar />
      <main className="container-fluid flex max-w-xl flex-1 flex-col justify-center py-12">
        <h1 className="text-fluid-h1 font-heading font-[700]">Something went wrong</h1>
        <p className="mt-2 text-muted-foreground">
          This page couldn&apos;t load. Nothing was ordered or changed. Try again, or go back to the
          restaurants.
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          <Button
            size="pill"
            className="h-11 bg-action text-action-ink hover:bg-action/90"
            onClick={reset}
          >
            Try again
          </Button>
          <Button asChild size="pill" variant="outline" className="h-11">
            <Link href="/">Restaurants</Link>
          </Button>
        </div>
      </main>
    </div>
  );
}
