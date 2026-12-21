import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { GenieApp } from "@/components/genie/genie-app";
import { SESSION_COOKIE } from "@/server/auth/session";
import { getDb } from "@/server/db/client";
import { userFromSessionCookie } from "@/server/http";

export default async function HomePage() {
  // Read the cookie first: it marks the page as per-request, so `next build`
  // never prerenders it (and never needs runtime env or the DB).
  const cookie = (await cookies()).get(SESSION_COOKIE)?.value;
  const user = await userFromSessionCookie(await getDb(), cookie);
  if (!user) redirect("/login");

  return (
    <GenieApp
      profile={{
        email: user.email ?? "",
        diet: user.diet,
        allergens: user.allergens,
        city: user.city,
        budget: user.budgetPaise / 100,
      }}
    />
  );
}
