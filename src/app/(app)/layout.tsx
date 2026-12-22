import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app/app-shell";
import { SessionProvider } from "@/components/app/session";
import { SESSION_COOKIE } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { userFromSessionCookie } from "@/server/http";

/** Every signed-in page. The session is checked on the server; signed-out visitors go to /login. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Reading the cookie marks these pages as per-request, so `next build` never
  // prerenders them (and never needs runtime env or the DB).
  const cookie = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = await userFromSessionCookie(await getDb(), cookie);
  if (!user) redirect("/login");

  return (
    <SessionProvider
      profile={{
        email: user.email ?? "",
        diet: user.diet,
        allergens: user.allergens,
        city: user.city,
        budget: user.budgetPaise / 100,
      }}
    >
      <AppShell>{children}</AppShell>
    </SessionProvider>
  );
}
