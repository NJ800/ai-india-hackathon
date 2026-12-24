import type { Metadata } from "next";
import { BrandBar } from "@/components/app/brand-bar";

export const metadata: Metadata = { title: "Offline · Twiggy" };
export const dynamic = "force-static";

/** Shown by the service worker when a page can't load. It holds no user data. */
export default function OfflinePage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <BrandBar />
      <main className="container-fluid flex max-w-xl flex-1 flex-col justify-center py-12">
        <h1 className="text-fluid-h1 font-heading font-[700]">You&apos;re offline</h1>
        <p className="mt-3 text-muted-foreground">
          Menus, your cart and orders need a connection, so nothing can be ordered right now. Your
          cart is saved on our side and will be there when you&apos;re back online.
        </p>
        {/* A plain link (full reload), so the browser retries the network. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a full reload is the point here */}
        <a
          href="/"
          className="mt-6 inline-flex h-11 w-fit items-center rounded-full bg-action px-5 text-sm font-medium text-action-ink"
        >
          Try again
        </a>
      </main>
    </div>
  );
}
