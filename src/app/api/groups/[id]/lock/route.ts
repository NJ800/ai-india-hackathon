import type { NextRequest } from "next/server";
import { z } from "zod";
import { getDb } from "@/server/db/client";
import { parseOrThrow } from "@/server/errors";
import { groupViewer } from "@/server/group-http";
import { handle, json, readJson } from "@/server/http";
import { serviceCtx } from "@/server/services/config";
import { groupView, setGroupLocked } from "@/server/services/groups";

/** POST { locked }: host only. A locked group takes no joins or guest changes. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const db = await getDb();
    const viewer = await groupViewer(req, db, id);
    const { locked } = parseOrThrow(
      z.object({ locked: z.boolean() }),
      await readJson(req, { requireJsonType: true }),
    );
    await setGroupLocked(db, id, viewer, locked);
    return json(await groupView(db, id, viewer, serviceCtx()));
  });
}
