/**
 * refundRateLimit — handing back an attempt that bought nothing.
 *
 * The counter has to move before the expensive call, or two requests in flight
 * both read a count that hasn't caught up. The price of that ordering is that
 * a request we then fail ourselves — a missing API key, an upstream 500 — has
 * already been charged. On the free plan a month is three packs, so our own
 * outage taking a third of someone's allowance is not a rounding error.
 *
 * These run against a stub PostgREST, so what's asserted is the request the
 * refund actually sends: which credential signs it, which row it targets, and
 * that a failure to refund is swallowed rather than thrown at a student whose
 * response has already gone out.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";

type Call = { method: string; path: string; auth: string };
let calls: Call[] = [];
/** Rows the stub answers the "find the newest" select with. */
let rows: { id: number }[] = [{ id: 42 }];
let mode: "ok" | "select-fails" | "delete-fails" = "ok";

const server: Server = createServer((req, res) => {
  const call = {
    method: req.method ?? "",
    path: req.url ?? "",
    auth: req.headers.authorization ?? "",
  };
  calls.push(call);

  const failing =
    (mode === "select-fails" && call.method === "GET") ||
    (mode === "delete-fails" && call.method === "DELETE");
  if (failing) {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end('{"message":"boom"}');
    return;
  }

  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(call.method === "GET" ? JSON.stringify(rows) : "[]");
});

type Limiter = typeof import("../lib/rate-limit");
let refundRateLimit: Limiter["refundRateLimit"];

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "stub-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "stub-service-key";
  ({ refundRateLimit } = await import("../lib/rate-limit"));
});

after(() => server.close());

function reset() {
  calls = [];
  rows = [{ id: 42 }];
  mode = "ok";
}

/** Console noise from the deliberate failures below, kept out of the report. */
function quiet<T>(run: () => Promise<T>): Promise<T> {
  const original = console.error;
  console.error = () => {};
  return run().finally(() => {
    console.error = original;
  });
}

test("it deletes exactly the newest attempt on that route", async () => {
  reset();
  await refundRateLimit("user-1", "generate");

  const [find, remove] = calls;
  assert.equal(find.method, "GET", "finds the row before deleting it");
  assert.match(find.path, /api_usage/);
  assert.match(find.path, /user_id=eq\.user-1/);
  assert.match(find.path, /route=eq\.generate/);
  assert.match(find.path, /order=created_at\.desc/, "newest first");
  assert.match(find.path, /limit=1/, "one attempt back, not the whole month");

  assert.equal(remove.method, "DELETE");
  assert.match(remove.path, /id=eq\.42/, "targets the row it just found");
  assert.equal(calls.length, 2, "no other writes");
});

test("it only looks at attempts recent enough to be this request's", async () => {
  // enforceRateLimit fails open, so its insert can silently not have happened.
  // Without a lower bound the refund would then claw back some unrelated
  // attempt from earlier in the month — a free pack quietly handed out.
  reset();
  await refundRateLimit("user-1", "generate");

  const bound = /created_at=gte\.([^&]+)/.exec(calls[0].path);
  assert.ok(bound, "the select is bounded in time");
  const since = new Date(decodeURIComponent(bound[1])).getTime();
  const ago = Date.now() - since;
  assert.ok(ago > 0, "the bound is in the past");
  assert.ok(ago < 60 * 60_000, "but within the hour — not the whole month");
});

test("it signs the refund with the service role, not the caller", async () => {
  // api_usage deliberately has no DELETE policy: a user must not be able to
  // clear their own counter. The refund is a server decision about a request
  // the server knows cost nothing, which is why it needs the service role.
  reset();
  await refundRateLimit("user-1", "solve");
  assert.ok(
    calls.every((c) => c.auth === "Bearer stub-service-key"),
    "every call carries the service key",
  );
});

test("with nothing to refund it writes nothing", async () => {
  reset();
  rows = [];
  await refundRateLimit("user-1", "podcast");
  assert.equal(calls.length, 1, "the select happened");
  assert.ok(!calls.some((c) => c.method === "DELETE"), "and no delete followed");
});

test("a refund that fails is swallowed, not thrown", async () => {
  // The student's response has already been sent by the time this runs.
  // Throwing here would turn a handled error into an unhandled rejection and
  // fix nothing.
  for (const failure of ["select-fails", "delete-fails"] as const) {
    reset();
    mode = failure;
    await quiet(() => refundRateLimit("user-1", "generate"));
  }
});

test("without a service key it is a no-op rather than a caller-signed delete", async () => {
  // Local dev has no service key. Silently falling back to the caller's own
  // credential would be a delete that RLS refuses anyway — and if RLS ever
  // slipped, it would be exactly the tampering the table is shaped to prevent.
  reset();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  try {
    await refundRateLimit("user-1", "generate");
    assert.equal(calls.length, 0, "nothing was sent at all");
  } finally {
    process.env.SUPABASE_SERVICE_ROLE_KEY = key;
  }
});
