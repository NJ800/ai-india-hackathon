import type { Metadata } from "next";

export const metadata: Metadata = { title: "Offline · Twiggy" };
export const dynamic = "force-static";

/** Shown by the service worker when a page can't load. It holds no user data. */
export default function OfflinePage() {
  return (
    <main className="container-fluid flex min-h-[70vh] max-w-xl flex-col justify-center py-12">
      <p className="text-sm font-medium text-primary">Twiggy</p>
      <h1 className="text-fluid-h1 mt-2 font-medium">You&apos;re offline</h1>
      <p className="mt-3 text-muted-foreground">
        Menus, your cart and orders need a connection, so nothing can be ordered right now. Your
        cart is saved on our side and will be there when you&apos;re back online.
      </p>
      {/* A plain link (full reload), so the browser retries the network. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a full reload is the point here */}
      <a
        href="/"
        className="mt-6 inline-flex h-10 w-fit items-center rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground"
      >
        Try again
      </a>
    </main>
  );
}
