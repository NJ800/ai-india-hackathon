import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { groupViewer } from "@/server/group-http";
import { handle, json } from "@/server/http";
import { serviceCtx } from "@/server/services/config";
import { groupView } from "@/server/services/groups";

/** GET: the group's live state (members, items, per-person subtotals). Host or guests only. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const db = await getDb();
    return json(await groupView(db, id, await groupViewer(req, db, id), serviceCtx()));
  });
}
