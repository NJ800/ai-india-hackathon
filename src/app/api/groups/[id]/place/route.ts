import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { groupViewer } from "@/server/group-http";
import { handle, json, readJson } from "@/server/http";
import { serviceCtx } from "@/server/services/config";
import { placeGroup } from "@/server/services/groups";

/** POST { confirmation_id, acknowledgements? }: host only; CART_CHANGED if the group changed. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const db = await getDb();
    const viewer = await groupViewer(req, db, id);
    const input = await readJson(req, { requireJsonType: true });
    return json(await placeGroup(db, id, viewer, input, serviceCtx()), 201);
  });
}
