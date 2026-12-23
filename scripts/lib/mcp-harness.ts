/**
 * Shared helpers for scripts that drive a running Twiggy like an external MCP
 * client (mcp-smoke, hidden-sim): mint an eval token, connect, call a tool and
 * read its result or its structured error.
 */
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

export type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export interface TokenProfile {
  diet: string;
  allergens: string[];
  city: string;
  budget?: number;
}

/** A tool result: the structured data, or the `{ code, message, details }` error. */
export type CallResult =
  { ok: true; data: Json; err: undefined } | { ok: false; data: undefined; err: Json };

/** `--base-url URL` from the command line, else localhost:3000, without a trailing slash. */
export function baseUrlFromArgs(argv = process.argv): string {
  const i = argv.indexOf("--base-url");
  const url = i >= 0 ? argv[i + 1] : undefined;
  return (url ?? "http://localhost:3000").replace(/\/$/, "");
}

/** POST /api/eval/token. The budget defaults to ₹500, like the server. */
export async function mintToken(base: string, p: TokenProfile): Promise<string> {
  const res = await fetch(`${base}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      diet: p.diet,
      allergens: p.allergens,
      city: p.city,
      budget: p.budget ?? 500,
    }),
  });
  if (res.status !== 200) throw new Error(`eval token: HTTP ${res.status}`);
  return ((await res.json()) as { token: string }).token;
}

export async function connectClient(base: string, token: string, name: string): Promise<Client> {
  const client = new Client({ name, version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  return client;
}

/** Calls a tool. Retries transient network failures (up to 3 tries), never tool errors. */
export async function callTool(client: Client, name: string, args: Json = {}): Promise<CallResult> {
  let result: Awaited<ReturnType<Client["callTool"]>> | undefined;
  for (let attempt = 0; ; attempt++) {
    try {
      result = await client.callTool({ name, arguments: args });
      break;
    } catch (e) {
      if (attempt >= 2 || !(e instanceof TypeError)) throw e;
      await new Promise((resolve) => setTimeout(resolve, 2_000 * (attempt + 1)));
    }
  }
  if (!result.isError) {
    return { ok: true, err: undefined, data: result.structuredContent as Json };
  }
  const text = (result.content as { text: string }[])[0]?.text ?? "";
  try {
    return { ok: false, data: undefined, err: JSON.parse(text) as Json };
  } catch {
    return { ok: false, data: undefined, err: { code: "UNPARSEABLE", message: text } };
  }
}

/** One line describing a result, for failure details. */
export function briefResult(r: CallResult): string {
  return r.ok
    ? `ok ${JSON.stringify(r.data).slice(0, 160)}`
    : `${r.err.code}: ${String(r.err.message).slice(0, 120)}`;
}
