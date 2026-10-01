/**
 * A demo the provider may have written is not free to ask for again.
 *
 * PREMISE ADDED 2026-10-02. /api/try is the one route that calls a paid model
 * with no account behind it, and three counters on one table are all that
 * stands between a script and the credit production runs on: one demo per
 * visitor, a ceiling per address per hour and per day, and a ceiling on the
 * whole day. A row in `anon_try_usage` is all of them at once.
 *
 * `refundDemo` deletes that row, which is honest only where nothing was spent.
 * The route called it for every answer that was not a 2xx — and the 504
 * `anthropicFetch` reports for a call that never came back is one of those. A
 * deadline or a dropped socket says nothing about whether the provider wrote
 * the answer we stopped waiting for, and a caller can produce one at will by
 * hanging up. So a client that aborts each request left no row anywhere, and
 * the ceilings never counted it. w36 closed this on /api/generate and
 * /api/try/photo (tests/generate-void.test.ts, tests/vision-void.test.ts); the
 * text demo was missed.
 *
 * The fork now is lib/ai-billed.ts's: refund what the provider refused,
 * *release* what it may have billed. `releaseDemo` clears the visitor's id off
 * the row and leaves the row, so the honest visitor whose demo timed out can
 * press again and the address and day ceilings still count the call.
 *
 * Driven end to end: the route's own POST, a local server standing in for
 * PostgREST that keeps the rows it is sent and counts them the way the real
 * one would, and a fetch stub standing in for the provider. Nothing leaves the
 * process. The statuses and codes the page reads are pinned alongside, because
 * the change is in the bookkeeping and must not show.
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { ANON_TRY_COOKIE, signAnonId } from "../lib/anon-cookie";

const SECRET = "test-cookie-secret";

type Row = { id: number; ip_hash: string; anon_id: string | null; created_at: string };
/** The table. Emptied before every test. */
let rows: Row[] = [];
let nextId = 1;
/** Every PATCH and DELETE on the table, in order. */
let writes: { method: string; body: string }[] = [];

type Provider = "timeout" | "500" | "401" | "529" | "locked";
let provider: Provider = "timeout";
/** How many times the provider was asked. */
let calls = 0;
/** Called when the provider has the request in hand — where a caller hangs up. */
let onAsked: () => void = () => {};

let server: Server;
const realFetch = globalThis.fetch;
type Post = (request: Request) => Promise<Response>;
let POST: Post;

/** The rows a PostgREST query string selects. */
function matching(url: string): Row[] {
  const query = new URL(url, "http://local").searchParams;
  let out = rows;
  for (const [key, value] of query) {
    if (key === "select" || key === "columns") continue;
    const dot = value.indexOf(".");
    const op = value.slice(0, dot);
    const operand = value.slice(dot + 1);
    const field = key as keyof Row;
    if (op === "eq") out = out.filter((row) => String(row[field]) === operand);
    else if (op === "gte") out = out.filter((row) => String(row[field]) >= operand);
    else throw new Error(`test: the fake does not read ${key}=${value}`);
  }
  return out;
}

function errorBody(type: string, status: number): Response {
  return Response.json({ type: "error", error: { type, message: "said the provider" } }, {
    status,
    // No wait before the one retry a 529 gets, so the test does not sleep.
    headers: { "retry-after": "0" },
  });
}

function ask(init: RequestInit | undefined): Promise<Response> {
  switch (provider) {
    case "500":
      return Promise.resolve(errorBody("api_error", 500));
    case "401":
      return Promise.resolve(errorBody("authentication_error", 401));
    case "529":
      return Promise.resolve(errorBody("overloaded_error", 529));
    case "locked": {
      // A 200 whose body cannot be read: the provider answered, so it billed,
      // and the route throws on its way to the stream.
      const res = new Response("data: {}\n\n", { status: 200 });
      res.body!.getReader();
      return Promise.resolve(res);
    }
    case "timeout":
      // The call that never comes back. It ends the way a real one does: the
      // signal anthropicFetch holds fires — its deadline, or the caller's own
      // hang-up relayed — and fetch rejects with the abort. Not a thrown
      // socket error: a connection that never opened is a different event,
      // and one nothing was billed for.
      return new Promise((_, reject) => {
        const signal = init?.signal;
        const fail = () => reject(new DOMException("This operation was aborted", "AbortError"));
        if (signal?.aborted) return fail();
        signal?.addEventListener("abort", fail, { once: true });
        onAsked();
      });
  }
}

before(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? "";
    const method = req.method ?? "GET";
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
        // Closed after every answer: see tests/vision-void.test.ts.
        res.writeHead(status, { "Content-Type": "application/json", Connection: "close", ...headers });
        res.end(status === 204 ? undefined : JSON.stringify(body));
      };
      if (!url.startsWith("/rest/v1/anon_try_usage")) return json(200, []);
      if (method === "HEAD") {
        const n = matching(url).length;
        return json(200, [], { "Content-Range": `${n === 0 ? "*" : `0-${n - 1}`}/${n}` });
      }
      if (method === "POST") {
        const sent = JSON.parse(raw) as { ip_hash: string; anon_id?: string };
        const row: Row = {
          id: nextId++,
          ip_hash: sent.ip_hash,
          anon_id: sent.anon_id ?? null,
          created_at: new Date().toISOString(),
        };
        rows.push(row);
        return json(201, [{ id: row.id }]);
      }
      if (method === "PATCH") {
        writes.push({ method, body: raw });
        const patch = JSON.parse(raw) as Partial<Row>;
        for (const row of matching(url)) Object.assign(row, patch);
        return json(204, null);
      }
      if (method === "DELETE") {
        writes.push({ method, body: raw });
        const gone = new Set(matching(url).map((row) => row.id));
        rows = rows.filter((row) => !gone.has(row.id));
        return json(204, null);
      }
      return json(200, matching(url));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
  process.env.ANTHROPIC_API_KEY = "test-anthropic-key";
  // The ceilings are read once, when lib/anon-quota is first loaded. Unset, so
  // what is counted against is the default the file names: five an hour.
  delete process.env.ANON_TRY_IP_PER_HOUR;
  delete process.env.ANON_TRY_IP_PER_DAY;
  delete process.env.ANON_TRY_GLOBAL_PER_DAY;

  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("http://127.0.0.1:")) return realFetch(input, init);
    if (url.startsWith("https://api.anthropic.com/")) {
      calls++;
      return ask(init);
    }
    return Promise.reject(new Error(`test: blocked request to ${url}`));
  }) as typeof fetch;

  ({ POST } = (await import("../app/api/try/route")) as { POST: Post });
});

after(() => {
  globalThis.fetch = realFetch;
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  rows = [];
  writes = [];
  calls = 0;
  onAsked = () => {};
  provider = "timeout";
  process.env.ANON_COOKIE_SECRET = SECRET;
  process.env.ANTHROPIC_API_KEY = "test-anthropic-key";
});

// ── What the route is sent ────────────────────────────────────────────────

const NOTES =
  "Osmosis is the movement of water across a semi-permeable membrane, from a dilute solution " +
  "to a concentrated one. It needs no energy from the cell, which is what makes it passive transport.";

const VISITOR = "7a7a7a7a-7a7a-4a7a-8a7a-7a7a7a7a7a7a";

/**
 * One press of the demo's button. With `visitor`, by somebody who already holds
 * the cap cookie; without, by somebody new, who is minted one.
 *
 * `hangUp` is the caller dropping the socket once the provider has the request,
 * which is the timeout anybody can produce on demand.
 */
async function press(
  opts: { ip?: string; visitor?: string; hangUp?: boolean } = {},
): Promise<{ status: number; code: string }> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "x-forwarded-for": opts.ip ?? "203.0.113.7",
  };
  if (opts.visitor) headers.cookie = `${ANON_TRY_COOKIE}=${signAnonId(opts.visitor, SECRET)}`;
  const caller = new AbortController();
  if (opts.hangUp) onAsked = () => caller.abort();
  const res = await POST(
    new Request("http://localhost/api/try", {
      method: "POST",
      headers,
      body: JSON.stringify({ notes: NOTES, language: "en" }),
      signal: caller.signal,
    }),
  );
  const body = (await res.json()) as { code?: unknown };
  return { status: res.status, code: String(body.code) };
}

const deletes = () => writes.filter((write) => write.method === "DELETE");
const patches = () => writes.filter((write) => write.method === "PATCH");

// ── A call that never came back ───────────────────────────────────────────

test("a model call that timed out keeps its row: released, not refunded", async () => {
  const answer = await press({ visitor: VISITOR, hangUp: true });

  assert.equal(calls, 1, "the provider was never asked, so this is not the timeout under test");
  // What the page reads is what it read before.
  assert.deepEqual(answer, { status: 502, code: "ai_unavailable" });

  assert.equal(deletes().length, 0, "the row was deleted: a call the provider may have billed left every ceiling");
  assert.deepEqual(
    patches().map((write) => JSON.parse(write.body)),
    [{ anon_id: null }],
    "the visitor's id was not cleared off the row, so their own retry is refused as a demo already used",
  );
  assert.equal(rows.length, 1, "the attempt is not on the table");
  assert.equal(rows[0].anon_id, null);
});

test("five timed-out calls from one address are five on the hourly ceiling, and the sixth is not made", async () => {
  // Five different visitors behind one address, or one script that throws its
  // cookie away each time: the ceiling on the address cannot tell and need not.
  for (let i = 0; i < 5; i++) await press({ hangUp: true });
  assert.equal(calls, 5);

  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const counted = rows.filter((row) => row.created_at >= hourAgo);
  assert.equal(counted.length, 5, `the hourly ceiling counts ${counted.length} of five calls the provider may have billed`);
  assert.equal(new Set(counted.map((row) => row.ip_hash)).size, 1);

  const sixth = await press({ hangUp: true });
  assert.equal(calls, 5, "a sixth call reached the provider past an hourly ceiling of five");
  assert.deepEqual(sixth, { status: 429, code: "demo_day_global" });
  assert.equal(rows.length, 5, "the refused sixth press left a row behind");
});

test("the visitor whose demo timed out can press again", async () => {
  await press({ visitor: VISITOR, hangUp: true });
  const again = await press({ visitor: VISITOR, hangUp: true });

  assert.notEqual(again.code, "demo_ip_used", "the retry was refused as a demo already used");
  assert.equal(calls, 2, "the retry never reached the provider");
  assert.equal(rows.length, 2, "both attempts stay on the address and day ceilings");
});

test("a provider answer that could not be opened is kept too", async () => {
  // A 2xx was billed whatever went wrong after it. This is the route's catch,
  // which used to delete the row on any throw.
  provider = "locked";
  const answer = await press({ visitor: VISITOR });

  assert.deepEqual(answer, { status: 500, code: "server_error" });
  assert.equal(deletes().length, 0, "a 200 the route could not read was refunded");
  assert.deepEqual(patches().map((write) => JSON.parse(write.body)), [{ anon_id: null }]);
  assert.equal(rows.length, 1);
});

test("without the cap cookie a timed-out call still keeps its row", async () => {
  // The lifetime cap is on the address here and there is no id to clear, so
  // `releaseDemo` writes nothing. The point is that nothing is deleted either.
  delete process.env.ANON_COOKIE_SECRET;
  await press({ hangUp: true });

  assert.equal(calls, 1);
  assert.equal(writes.length, 0, `expected no write at all, saw ${JSON.stringify(writes)}`);
  assert.equal(rows.length, 1);
});

// ── A call the provider refused ───────────────────────────────────────────

for (const refusal of ["500", "401", "529"] as const) {
  test(`a provider ${refusal} bills nothing, so the attempt is given back whole`, async () => {
    provider = refusal;
    const answer = await press({ visitor: VISITOR });

    // A 529 is asked once more before it is believed (lib/ai-error.ts).
    assert.equal(calls, refusal === "529" ? 2 : 1);
    assert.deepEqual(answer, { status: 502, code: "ai_unavailable" });
    assert.equal(deletes().length, 1, "a refused call was not refunded");
    assert.equal(patches().length, 0);
    assert.equal(rows.length, 0, "a call that cost nothing is still on the ceilings");
  });
}

test("a missing key is refunded: the provider was never asked", async () => {
  delete process.env.ANTHROPIC_API_KEY;
  const answer = await press({ visitor: VISITOR });

  assert.equal(calls, 0);
  assert.deepEqual(answer, { status: 503, code: "demo_unavailable" });
  assert.equal(deletes().length, 1);
  assert.equal(rows.length, 0);
});

test("a refused call costs the visitor nothing: they can press again", async () => {
  provider = "500";
  await press({ visitor: VISITOR });
  const again = await press({ visitor: VISITOR });

  assert.equal(again.code, "ai_unavailable");
  assert.equal(calls, 2);
  assert.equal(rows.length, 0);
});
