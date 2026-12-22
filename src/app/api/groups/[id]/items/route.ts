import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { groupViewer } from "@/server/group-http";
import { clientIp, handle, json, limiter, readJson } from "@/server/http";
import { serviceCtx } from "@/server/services/config";
import { setGroupItem } from "@/server/services/groups";

const checkRate = limiter({ limit: 120, windowMs: 60_000 });

/** POST { dish_id, quantity, member_id? }: set a line (0 removes). Guests: own lines only. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    checkRate(`group-items:${clientIp(req)}`);
    const db = await getDb();
    const viewer = await groupViewer(req, db, id);
    const input = await readJson(req, { requireJsonType: true });
    return json(await setGroupItem(db, id, viewer, input, serviceCtx()));
  });
}
