import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { AuthForm } from "@/components/auth-form";
import { DEMO_ACCOUNT } from "@/lib/demo-account";
import { SteelPlates } from "@/components/app/steel-plates";
import { TiffinMark } from "@/components/app/tiffin-mark";

export const metadata: Metadata = { title: "Sign in · Twiggy" };

const PHOTO_ALT = "A vegetarian thali: rice, rotis, dal, curries and sweets on a steel plate";

function Guardrails() {
  return (
    <ul className="space-y-2 text-sm">
      <li className="flex gap-2">
        <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-current opacity-70" aria-hidden />
        Dishes that break your diet or allergies can&apos;t be added.
      </li>
      <li className="flex gap-2">
        <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-current opacity-70" aria-hidden />
        Orders over your budget or ₹2,000 need your explicit OK.
      </li>
    </ul>
  );
}

/** Shared test login for reviewers (text only: they type it, or press Try the demo). */
function DemoAccountHint() {
  return (
    <div data-testid="demo-account" className="mt-4 rounded-xl bg-surface-2 px-4 py-3 text-sm">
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
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      {/* Maroon steel-plate panel with the round thali: a band on mobile, the left half on large screens. */}
      <aside className="relative isolate overflow-hidden bg-maroon text-maroon-ink lg:sticky lg:top-0 lg:h-dvh">
        <SteelPlates onBand className="-z-10" />
        <div className="flex h-full items-center gap-5 p-5 sm:p-8 lg:flex-col lg:items-start lg:justify-between lg:p-12">
          <div className="flex min-w-0 flex-1 flex-col gap-3 lg:flex-none">
            <p className="font-heading flex items-center gap-2 text-2xl font-[750] tracking-tight">
              <TiffinMark state="idle" decorative className="size-7" />
              Twiggy
            </p>
            <p className="text-sm opacity-90 lg:hidden">
              Tell Genie what you crave. You approve every order.
            </p>
          </div>
          <div className="relative aspect-square w-24 shrink-0 overflow-hidden rounded-full shadow-[0_24px_50px_-20px_rgb(0_0_0/0.6)] ring-4 ring-maroon-ink/15 sm:w-32 lg:w-[min(24rem,70%)] lg:self-center">
            <Image
              src="/images/login.jpg"
              alt={PHOTO_ALT}
              fill
              preload
              fetchPriority="high"
              sizes="(min-width: 1024px) 384px, 128px"
              className="object-cover"
            />
          </div>
          <div className="hidden max-w-lg lg:block">
            <p className="text-fluid-h1 font-heading font-[700] text-balance">
              Food from 120 kitchens in six cities.
            </p>
            <p className="mt-4 opacity-90">Tell Genie what you crave. You approve every order.</p>
            <div className="mt-6 opacity-90">
              <Guardrails />
            </div>
          </div>
        </div>
      </aside>

      <main className="flex flex-col justify-center px-[clamp(1.25rem,5vw,4rem)] py-10">
        <div className="mx-auto w-full max-w-md">
          <h1 className="text-fluid-h1 font-heading font-[700]">Welcome to Twiggy</h1>
          <p className="mt-2 text-muted-foreground">
            Sign in, or create an account with your diet and allergies.
          </p>
          <div className="ticket mt-6 bg-surface-2 px-5 pt-6 pb-8 sm:px-7">
            <AuthForm />
          </div>
          <DemoAccountHint />
          <div className="mt-6 text-muted-foreground lg:hidden">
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
