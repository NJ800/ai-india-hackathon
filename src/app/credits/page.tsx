import type { Metadata } from "next";
import { BrandBar } from "@/components/app/brand-bar";
import { SCENES } from "@/lib/scene-photos";
import { LOGIN_CREDIT } from "@/lib/image-credits";
import { PHOTO_CREDITS } from "@/lib/photo-credits.generated";

export const metadata: Metadata = { title: "Photo credits · Twiggy" };

const SCENE_CREDITS = Object.values(SCENES).map((s) => ({
  id: `scene-${s.id}`,
  shownFor: s.shownFor,
  title: s.title,
  author: s.author,
  source: s.source,
  licence: s.licence as string,
  licenceUrl: s.licenceUrl as string,
  nearMatch: undefined as string | undefined,
}));

const CREDITS = [...PHOTO_CREDITS, { id: "login", ...LOGIN_CREDIT }, ...SCENE_CREDITS];

export default function CreditsPage() {
  return (
    <div className="min-h-dvh">
      <BrandBar label="Photo credits" />
      <main className="container-fluid max-w-3xl py-10">
        <h1 className="text-fluid-h1 font-heading font-[700]">Photo credits</h1>
        <p className="mt-2 text-muted-foreground">
          Photos are illustrative: they show the named dish, or for a restaurant its cuisine, not
          that kitchen&apos;s own food. Dish and restaurant photos come from Wikimedia Commons under
          CC0, CC BY or CC BY-SA; the scene photos on empty and error pages come from Pexels. All
          were <strong className="font-medium text-foreground">cropped and resized</strong>.
        </p>
        <ul
          data-testid="credits"
          className="mt-6 divide-y divide-border/60 rounded-photo bg-surface-2"
        >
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
    </div>
  );
}
