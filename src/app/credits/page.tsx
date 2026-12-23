import type { Metadata } from "next";
import Link from "next/link";
import { LOGIN_CREDIT } from "@/lib/image-credits";
import { PHOTO_CREDITS } from "@/lib/photo-credits.generated";

export const metadata: Metadata = { title: "Photo credits · Twiggy" };

const CREDITS = [...PHOTO_CREDITS, { id: "login", ...LOGIN_CREDIT }];

export default function CreditsPage() {
  return (
    <main className="container-fluid max-w-3xl py-12">
      <Link href="/" className="text-sm text-muted-foreground hover:text-foreground">
        ← Twiggy
      </Link>
      <h1 className="text-fluid-h1 mt-4 font-medium">Photo credits</h1>
      <p className="mt-2 text-muted-foreground">
        Photos are illustrative: they show the named dish, or for a restaurant its cuisine, not that
        kitchen&apos;s own food. All come from Wikimedia Commons under CC0, CC BY or CC BY-SA, and
        were <strong className="font-medium text-foreground">cropped and resized</strong>.
      </p>
      <ul data-testid="credits" className="mt-6 divide-y rounded-xl border bg-card">
        {CREDITS.map((c) => (
          <li key={c.id} className="px-4 py-3 text-sm">
            <p className="font-medium">{c.shownFor}</p>
            <p className="text-muted-foreground">
              <a href={c.source} className="underline underline-offset-2" rel="noreferrer">
                {c.title}
              </a>{" "}
              by {c.author} ·{" "}
              <a href={c.licenceUrl} className="underline underline-offset-2" rel="noreferrer">
                {c.licence}
              </a>{" "}
              · cropped and resized
            </p>
            {c.nearMatch && <p className="text-muted-foreground">Note: {c.nearMatch}.</p>}
          </li>
        ))}
      </ul>
    </main>
  );
}
