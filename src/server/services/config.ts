import { eq } from "drizzle-orm";
import { env } from "../../env";
import type { Db } from "../db/client";
import { users } from "../db/schema";
import { AppError } from "../errors";
import { checkDish, type DishCheck } from "./diet";
import type { EtaConfig } from "./eta";

/**
 * Everything time- or config-dependent that the commerce services need.
 * Injected so tests can use a fake clock; production uses serviceCtx().
 */
export interface ServiceCtx {
  now: Date;
  enforceHours: boolean;
  simSpeed: number;
  eta: EtaConfig;
}

export function serviceCtx(over: Partial<ServiceCtx> = {}): ServiceCtx {
  const e = env();
  return {
    now: new Date(),
    enforceHours: e.ENFORCE_OPEN_HOURS,
    simSpeed: e.SIM_SPEED,
    eta: { speedKmph: e.ETA_SPEED_KMPH, pickupBufferMin: e.ETA_PICKUP_BUFFER_MIN },
    ...over,
  };
}

/** A transaction handle (same query API as Db). */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type Q = Db | Tx;

/** The caller's current profile, read fresh (never trusted from the client). */
export async function loadProfile(q: Q, userId: string) {
  const [u] = await q.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!u) throw new AppError("UNAUTHENTICATED", "User not found", 401);
  return u;
}

/** Throw the dish's first blocking reason as a structured error (DIET_CONFLICT / ALLERGEN_CONFLICT). */
export function throwIfBlocked(check: DishCheck, dish: { id: string; name: string }) {
  const first = check.blocked_reasons[0];
  if (!first) return;
  throw new AppError(
    first.code,
    `${dish.name} (${dish.id}) can't be ordered: ${first.message}`,
    409,
    {
      dish_id: dish.id,
      blocked_reasons: check.blocked_reasons,
    },
  );
}

export { checkDish };
