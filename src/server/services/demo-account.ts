import { eq } from "drizzle-orm";
import { DEMO_ACCOUNT } from "@/lib/demo-account";
import type { Db } from "@/server/db/client";
import { users } from "@/server/db/schema";
import { signup, updateProfile } from "./auth";

/**
 * Creates the public demo account, or resets its profile if it exists
 * (visitors share it and may change the profile). Never touches other users.
 */
export async function ensureDemoAccount(db: Db): Promise<{ status: "created" | "reset" }> {
  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, DEMO_ACCOUNT.email))
    .limit(1);

  if (!existing) {
    await signup(db, {
      email: DEMO_ACCOUNT.email,
      password: DEMO_ACCOUNT.password,
      ...DEMO_ACCOUNT.profile,
    });
    return { status: "created" };
  }
  await updateProfile(db, existing.id, DEMO_ACCOUNT.profile);
  return { status: "reset" };
}
