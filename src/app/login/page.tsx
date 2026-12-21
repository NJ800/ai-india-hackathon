import type { Metadata } from "next";
import { AuthForm } from "@/components/auth-form";

export const metadata: Metadata = { title: "Sign in · Twiggy" };

export default function LoginPage() {
  return (
    <main className="mx-auto max-w-md px-6 py-12">
      <h1 className="text-3xl font-semibold">Twiggy</h1>
      <p className="mt-2 text-sm text-neutral-600">
        Order food across six cities with Genie, an assistant that uses the same MCP tools as any
        external client.
      </p>
      <AuthForm />
    </main>
  );
}
