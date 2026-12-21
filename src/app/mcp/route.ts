import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/server";
import { getDb } from "@/server/db/client";
import { createMcpServer } from "@/server/mcp/server";
import { createRateLimiter } from "@/server/rate-limit";
import { resolveMcpToken } from "@/server/services/tokens";

/**
 * Remote MCP endpoint: Streamable HTTP, stateless (a fresh server + transport per
 * request, nothing kept in memory between requests, so it is serverless-safe).
 * Auth: `Authorization: Bearer <token>` from /api/eval/token or /api/tokens.
 * The user id comes only from the token and is fixed for every tool call.
 */

/** Per user: every JSON-RPC message counts (a batch can't multiply the budget). */
const userLimiter = createRateLimiter({ limit: 600, windowMs: 60_000 });
/** Per IP: failed token lookups, so random tokens can't flood the DB. */
const badTokenLimiter = createRateLimiter({ limit: 60, windowMs: 60_000 });

const MAX_BODY_BYTES = 64 * 1024;
const MAX_BATCH = 20;

const jsonError = (
  status: number,
  code: string,
  message: string,
  details: Record<string, unknown> = {},
  headers: Record<string, string> = {},
) =>
  Response.json(
    { code, message, details },
    { status, headers: { "Cache-Control": "no-store", ...headers } },
  );

const unauthorized = (message: string) =>
  jsonError(
    401,
    "UNAUTHENTICATED",
    message,
    {},
    {
      "WWW-Authenticate": 'Bearer error="invalid_token"',
    },
  );

const rateLimited = (retryAfterS: number) =>
  jsonError(
    429,
    "RATE_LIMITED",
    "Too many requests",
    { retry_after_s: retryAfterS },
    {
      "Retry-After": String(retryAfterS),
    },
  );

function clientIp(req: Request): string {
  return (
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip") ||
    "unknown"
  );
}

async function handle(req: Request): Promise<Response> {
  const ip = clientIp(req);
  const match = /^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "");
  if (!match?.[1]) return unauthorized("Missing bearer token");

  let db, userId;
  try {
    db = await getDb();
    userId = await resolveMcpToken(db, match[1]);
  } catch (e) {
    console.error("[mcp] auth error:", e instanceof Error ? e.name : typeof e);
    return jsonError(500, "INTERNAL_ERROR", "Internal error");
  }
  if (!userId) {
    const rl = badTokenLimiter.hit(`badtoken:${ip}`);
    return rl.ok ? unauthorized("Invalid or expired token") : rateLimited(rl.retryAfterS);
  }

  // Stateless server: there is no session to resume and nothing to push, so a GET
  // SSE stream would just sit open (tying up a function). Only POST is served.
  if (req.method !== "POST") {
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  }

  const text = await req.text();
  if (Buffer.byteLength(text, "utf8") > MAX_BODY_BYTES) {
    return jsonError(413, "PAYLOAD_TOO_LARGE", "Request body too large");
  }
  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(text);
  } catch {
    return Response.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
      { status: 400 },
    );
  }
  const messages = Array.isArray(parsedBody) ? parsedBody.length : 1;
  if (messages > MAX_BATCH) {
    return jsonError(400, "BATCH_TOO_LARGE", `At most ${MAX_BATCH} messages per request`);
  }
  for (let i = 0; i < messages; i++) {
    const rl = userLimiter.hit(`mcp:${userId}`);
    if (!rl.ok) return rateLimited(rl.retryAfterS);
  }

  const server = createMcpServer({ db, userId });
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  // The token itself never travels further than this function.
  return transport.handleRequest(req, {
    parsedBody,
    authInfo: { token: "[redacted]", clientId: userId, scopes: [], extra: { userId } },
  });
}

export const GET = handle;
export const POST = handle;
export const DELETE = handle;
