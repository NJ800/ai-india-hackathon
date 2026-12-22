import type { Metadata } from "next";
import Link from "next/link";
import { IMAGE_CREDITS } from "@/lib/image-credits";

export const metadata: Metadata = { title: "Photo credits · Twiggy" };

export default function CreditsPage() {
  return (
    <main className="container-fluid max-w-3xl py-12">
      <Link href="/" className="text-sm text-muted-foreground hover:text-foreground">
        ← Twiggy
      </Link>
      <h1 className="text-fluid-h1 mt-4 font-medium">Photo credits</h1>
      <p className="mt-2 text-muted-foreground">
        Illustrative cuisine photos from Wikimedia Commons, used under their licences. They show a
        cuisine, not a particular restaurant&apos;s dishes.
      </p>
      <ul className="mt-6 divide-y rounded-xl border bg-card">
        {IMAGE_CREDITS.map((c) => (
          <li key={c.slug} className="px-4 py-3 text-sm">
            <a
              href={c.source}
              className="font-medium underline underline-offset-2"
              rel="noreferrer"
            >
              {c.title}
            </a>{" "}
            by {c.author} ·{" "}
            <a href={c.licenceUrl} className="underline underline-offset-2" rel="noreferrer">
              {c.licence}
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}
