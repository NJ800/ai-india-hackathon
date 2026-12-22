import type { NextRequest } from "next/server";
import { getDb } from "@/server/db/client";
import { handle, json, readJson, requireUser } from "@/server/http";
import { serviceCtx } from "@/server/services/config";
import { createGroup } from "@/server/services/groups";

/** POST { restaurant_id }: start a group order (the caller is the host). */
export async function POST(req: NextRequest) {
  return handle(async () => {
    const db = await getDb();
    const me = await requireUser(req, db);
    const input = await readJson(req, { requireJsonType: true });
    return json(await createGroup(db, me.id, input, serviceCtx()), 201);
  });
}
