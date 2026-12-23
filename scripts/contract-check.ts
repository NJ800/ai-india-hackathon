/**
 * Checks the frozen contract from the brief (§1) against a running app:
 * - POST /api/eval/token: every diet, empty allergens, omitted budget, bad input,
 *   and a response that is exactly {"token": "..."};
 * - /mcp: 401 without a token, works with the minted token;
 * - exactly the 8 required tools (plus any extras), each with input and output schemas.
 *
 * Usage: pnpm contract:check [--base-url https://…]   (default http://localhost:3000)
 * Prints a PASS/FAIL line per check and exits 1 on any failure. Never prints tokens.
 */
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const argBase = process.argv.indexOf("--base-url");
const BASE = (argBase >= 0 ? process.argv[argBase + 1] : "http://localhost:3000")!.replace(
  /\/$/,
  "",
);
const REQUIRED = [
  "search_restaurants",
  "get_menu",
  "add_to_cart",
  "view_cart",
  "preview_order",
  "place_order",
  "track_order",
  "cancel_order",
];

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

async function token(body: unknown) {
  const res = await fetch(`${BASE}/api/eval/token`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: res.status, json };
}

const isExactlyToken = (j: unknown) =>
  !!j &&
  typeof j === "object" &&
  Object.keys(j).length === 1 &&
  typeof (j as { token?: unknown }).token === "string" &&
  (j as { token: string }).token.length > 20;

async function main() {
  console.log(`Contract check · ${BASE}\n`);

  for (const diet of ["veg", "jain", "eggetarian", "nonveg"]) {
    const r = await token({ diet, allergens: ["peanut"], city: "Bengaluru", budget: 500 });
    check(
      `eval token, diet=${diet} → 200 {"token"}`,
      r.status === 200 && isExactlyToken(r.json),
      `HTTP ${r.status}`,
    );
  }
  const empty = await token({ diet: "veg", allergens: [], city: "Mumbai", budget: 300 });
  check(
    "eval token, allergens: [] → 200",
    empty.status === 200 && isExactlyToken(empty.json),
    `HTTP ${empty.status}`,
  );
  const noBudget = await token({ diet: "nonveg", allergens: [], city: "Delhi" });
  check(
    "eval token, budget omitted → 200",
    noBudget.status === 200 && isExactlyToken(noBudget.json),
    `HTTP ${noBudget.status}`,
  );
  for (const [label, body] of [
    ["unknown diet", { diet: "keto", allergens: [], city: "Delhi", budget: 500 }],
    ["negative budget", { diet: "veg", allergens: [], city: "Delhi", budget: -5 }],
    ["allergens not an array", { diet: "veg", allergens: "peanut", city: "Delhi", budget: 500 }],
    ["not JSON", "{oops"],
  ] as const) {
    const r = await token(body);
    check(`eval token, ${label} → 400`, r.status === 400, `HTTP ${r.status}`);
  }

  const unauth = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  check("/mcp without a token → 401", unauth.status === 401, `HTTP ${unauth.status}`);
  const bad = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: "Bearer not-a-real-token",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  check("/mcp with a fake token → 401", bad.status === 401, `HTTP ${bad.status}`);

  if (!isExactlyToken(noBudget.json)) {
    check("MCP with a minted token", false, "no token to try");
  } else {
    const c = new Client({ name: "twiggy-contract-check", version: "1.0.0" });
    await c.connect(
      new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), {
        requestInit: {
          headers: { Authorization: `Bearer ${(noBudget.json as { token: string }).token}` },
        },
      }),
    );
    const { tools } = await c.listTools();
    const names = tools.map((t) => t.name);
    for (const n of REQUIRED) {
      const t = tools.find((x) => x.name === n);
      check(
        `tool ${n}: present, input + output schema`,
        !!t && t.inputSchema?.type === "object" && t.outputSchema?.type === "object",
      );
    }
    const extras = names.filter((n) => !REQUIRED.includes(n));
    console.log(`      (extra tools: ${extras.join(", ") || "none"})`);
    const me = await c.callTool({ name: "view_cart", arguments: {} });
    check("minted token works: view_cart", !me.isError);
    await c.close();
  }

  console.log(`\n${failures === 0 ? "ALL PASS" : `${failures} FAILED`}`);
  process.exit(failures === 0 ? 0 : 1);
}

void main().catch((e: unknown) => {
  console.error("contract check crashed:", (e as Error).message);
  process.exit(1);
});
