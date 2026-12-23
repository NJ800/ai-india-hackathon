import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { AuthForm } from "@/components/auth-form";
import { DEMO_ACCOUNT } from "@/lib/demo-account";

export const metadata: Metadata = { title: "Sign in · Twiggy" };

const PHOTO_ALT = "A vegetarian thali: rice, rotis, dal, curries and sweets on a steel plate";

function Guardrails({ dark }: { dark?: boolean }) {
  return (
    <ul className={dark ? "space-y-2 text-sm text-white/90" : "space-y-2 text-sm"}>
      <li className="flex gap-2">
        <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-success" aria-hidden />
        Dishes that break your diet or allergies can&apos;t be added.
      </li>
      <li className="flex gap-2">
        <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-warning" aria-hidden />
        Orders over your budget or ₹2,000 need your explicit OK.
      </li>
    </ul>
  );
}

/** Shared test login for reviewers (text only: they type it into the form). */
function DemoAccountHint() {
  return (
    <div
      data-testid="demo-account"
      className="mt-4 rounded-xl border border-dashed px-4 py-3 text-sm"
    >
      <p className="font-medium">Just looking? Use the demo account</p>
      <p className="mt-1 text-muted-foreground">
        Email <code className="font-mono text-foreground">{DEMO_ACCOUNT.email}</code> · Password{" "}
        <code className="font-mono text-foreground">{DEMO_ACCOUNT.password}</code>
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        Vegetarian, peanut allergy, Bengaluru, ₹500 budget. Shared by everyone; test orders only, no
        real money.
      </p>
    </div>
  );
}

export default function LoginPage() {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      {/* Photo: a banner on mobile, the left half on large screens. */}
      <aside className="relative isolate h-48 overflow-hidden sm:h-60 lg:sticky lg:top-0 lg:h-dvh">
        <div className="absolute inset-0 -z-10">
          <Image
            src="/images/login.jpg"
            alt={PHOTO_ALT}
            fill
            preload
            fetchPriority="high"
            sizes="(min-width: 1024px) 55vw, 100vw"
            className="object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-black/35" />
        </div>
        <div className="flex h-full flex-col justify-between p-5 text-white sm:p-8 lg:p-12">
          <p className="font-heading text-2xl font-semibold tracking-tight">Twiggy</p>
          <div className="hidden max-w-lg lg:block">
            <p className="text-fluid-h1 font-heading font-medium">
              Food from 120 kitchens in six cities.
            </p>
            <p className="mt-4 text-white/85">
              Browse menus and order yourself, or ask Genie. Genie uses the same tools as any MCP
              client and orders only after you see a preview and say yes.
            </p>
            <div className="mt-6">
              <Guardrails dark />
            </div>
          </div>
        </div>
      </aside>

      <main className="flex flex-col justify-center px-[clamp(1.25rem,5vw,4rem)] py-10">
        <div className="mx-auto w-full max-w-md">
          <h1 className="text-fluid-h1 font-medium">Welcome to Twiggy</h1>
          <p className="mt-2 text-muted-foreground lg:hidden">
            Order from 120 kitchens yourself, or ask Genie.
          </p>
          <p className="mt-2 hidden text-muted-foreground lg:block">
            Sign in, or create an account with your diet and allergies.
          </p>
          <div className="mt-6 rounded-2xl border bg-card p-6 shadow-sm sm:p-7">
            <AuthForm />
          </div>
          <DemoAccountHint />
          <div className="mt-6 lg:hidden">
            <Guardrails />
          </div>
          <p className="mt-8 text-xs text-muted-foreground">
            Photos are illustrative.{" "}
            <Link href="/evals" className="underline underline-offset-2 hover:text-foreground">
              How Genie scores
            </Link>
            {" · "}
            <Link href="/credits" className="underline underline-offset-2 hover:text-foreground">
              Photo credits
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
