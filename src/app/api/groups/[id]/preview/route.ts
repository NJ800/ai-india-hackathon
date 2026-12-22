import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { groupViewer } from "@/server/group-http";
import { handle, json, readJson } from "@/server/http";
import { serviceCtx } from "@/server/services/config";
import { previewGroup } from "@/server/services/groups";

/** POST { replace_cart? }: host only. Puts the group in the host's cart and previews it. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const db = await getDb();
    const viewer = await groupViewer(req, db, id);
    const input = await readJson(req, { requireJsonType: true });
    return json(await previewGroup(db, id, viewer, input, serviceCtx()));
  });
}
