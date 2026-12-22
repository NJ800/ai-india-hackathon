import type { Metadata } from "next";
import { AuthForm } from "@/components/auth-form";

export const metadata: Metadata = { title: "Sign in · Twiggy" };

export default function LoginPage() {
  return (
    <main className="mx-auto grid min-h-screen max-w-5xl items-center gap-10 px-4 py-10 md:grid-cols-[1fr_400px] md:px-8">
      <section className="max-w-md">
        <p className="font-heading text-2xl font-semibold">Twiggy</p>
        <h1 className="mt-6 text-4xl leading-[1.1] font-medium md:text-5xl">
          Food from 120 kitchens in six cities.
        </h1>
        <p className="mt-4 text-muted-foreground">
          Browse menus and order yourself, or ask Genie. Genie uses the same tools as any MCP client
          and orders only after you see a preview and say yes.
        </p>
        <ul className="mt-6 space-y-2 text-sm">
          <li className="flex gap-2">
            <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-success" aria-hidden />
            Dishes that break your diet or allergies can&apos;t be added.
          </li>
          <li className="flex gap-2">
            <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-warning" aria-hidden />
            Orders over your budget or ₹2,000 need your explicit OK.
          </li>
        </ul>
      </section>
      <section className="rounded-xl border bg-card p-6">
        <AuthForm />
      </section>
    </main>
  );
}
