import type { NextRequest, NextResponse } from "next/server";
import { env } from "../env";
import type { Db } from "./db/client";
import { AppError } from "./errors";
import { sessionUser } from "./http";
import { GROUP_TTL_MS, GUEST_COOKIE, type Viewer } from "./services/groups";

/**
 * Who is asking about a group: a guest (their per-group cookie) or a signed-in
 * user (who must be the host; the service checks). Nobody else gets anything.
 */
export async function groupViewer(req: NextRequest, db: Db, groupId: string): Promise<Viewer> {
  const guest = req.cookies.get(GUEST_COOKIE(groupId))?.value;
  if (guest) return { guest };
  const user = await sessionUser(req, db);
  if (user) return { userId: user.id };
  throw new AppError("GROUP_NOT_FOUND", "No such group order", 404);
}

export function withGuestCookie(res: NextResponse, groupId: string, guest: string) {
  res.cookies.set(GUEST_COOKIE(groupId), guest, {
    httpOnly: true,
    secure: env().NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: Math.floor(GROUP_TTL_MS / 1000),
  });
  return res;
}
