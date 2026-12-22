import { and, eq, lt } from "drizzle-orm";
import type { Db } from "../db/client";
import { users } from "../db/schema";

/** Eval-token users (graders, `pnpm eval`) are throwaway; keep them a week for debugging. */
export const EVAL_USER_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Delete eval users created more than 7 days before `now`. Their tokens, cart,
 * previews and orders go with them (ON DELETE CASCADE). Real users are never touched.
 * Returns how many users were deleted.
 */
export async function deleteStaleEvalUsers(db: Db, now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - EVAL_USER_MAX_AGE_MS);
  const rows = await db
    .delete(users)
    .where(and(eq(users.isEval, true), lt(users.createdAt, cutoff)))
    .returning({ id: users.id });
  return rows.length;
}
