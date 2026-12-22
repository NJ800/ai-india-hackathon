import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { groupViewer } from "@/server/group-http";
import { handle, json } from "@/server/http";
import { serviceCtx } from "@/server/services/config";
import { groupMenu } from "@/server/services/groups";

/** GET: the group restaurant's menu, `allowed` for this person (their profile and the host's). */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const db = await getDb();
    return json(await groupMenu(db, id, await groupViewer(req, db, id), serviceCtx()));
  });
}
