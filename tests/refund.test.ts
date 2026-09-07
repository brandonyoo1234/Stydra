/**
 * refundRateLimit and voidRateLimit — the two ways of not charging for a failure.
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

type Call = { method: string; path: string; auth: string; body: string };
let calls: Call[] = [];
/** Rows the stub answers the "find the newest" select with. */
let rows: { id: number }[] = [{ id: 42 }];
let mode: "ok" | "select-fails" | "delete-fails" | "update-fails" = "ok";

const server: Server = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on("data", (c: Buffer) => chunks.push(c));
  req.on("end", () => {
    const call = {
      method: req.method ?? "",
      path: req.url ?? "",
      auth: req.headers.authorization ?? "",
      body: Buffer.concat(chunks).toString("utf8"),
    };
    calls.push(call);

    const failing =
      (mode === "select-fails" && call.method === "GET") ||
      (mode === "delete-fails" && call.method === "DELETE") ||
      (mode === "update-fails" && call.method === "PATCH");
    if (failing) {
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end('{"message":"boom"}');
      return;
    }

    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(call.method === "GET" ? JSON.stringify(rows) : "[]");
  });
});

type Limiter = typeof import("../lib/rate-limit");
let refundRateLimit: Limiter["refundRateLimit"];
let voidRateLimit: Limiter["voidRateLimit"];
let voidRoute: Limiter["voidRoute"];

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "stub-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "stub-service-key";
  ({ refundRateLimit, voidRateLimit, voidRoute } = await import("../lib/rate-limit"));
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

/*
 * voidRateLimit — the other handback.
 *
 * A refund deletes the row, and the row is three meters at once: the plan's
 * monthly packs, the per-minute burst cap, and the monthly fair-use ceiling.
 * Deleting it is honest where nothing was spent — our missing API key, an
 * upstream refusal — and dishonest where the model ran and only its answer was
 * unusable, because "hand the attempt back when the output was empty" is then a
 * lever a caller can pull with the source material they choose. So the row is
 * renamed instead: the student's pack count goes back, the spend stays counted.
 */

test("a void renames the newest attempt rather than deleting it", async () => {
  reset();
  await voidRateLimit("user-1", "generate");

  const [find, rename] = calls;
  assert.equal(find.method, "GET", "finds the row the same way the refund does");
  assert.match(find.path, /user_id=eq\.user-1/);
  assert.match(find.path, /route=eq\.generate/);
  assert.match(find.path, /limit=1/, "one attempt, not the whole month");

  assert.equal(rename.method, "PATCH", "the row is still there — that is the point");
  assert.match(rename.path, /id=eq\.42/, "targets the row it just found");
  assert.match(rename.path, /user_id=eq\.user-1/, "and says whose row it is in the write itself");
  assert.deepEqual(JSON.parse(rename.body), { route: voidRoute("generate") });
  assert.equal(calls.length, 2, "no other writes");
  assert.ok(!calls.some((c) => c.method === "DELETE"), "a void that deletes is a refund");
});

test("a void that the database refuses falls back to the refund", async () => {
  // Better to give a student back more than they are owed than to charge them a
  // pack they never received. `api_usage.route` is a text column today, so this
  // is the unknown check constraint or the RLS change nobody remembered.
  reset();
  mode = "update-fails";
  await quiet(() => voidRateLimit("user-1", "generate"));
  assert.ok(calls.some((c) => c.method === "PATCH"), "it tried to rename first");
  assert.ok(calls.some((c) => c.method === "DELETE"), "and handed the attempt back when it couldn't");
});

test("with nothing to void it writes nothing", async () => {
  reset();
  rows = [];
  await voidRateLimit("user-1", "generate");
  assert.equal(calls.length, 1, "the select happened");
  assert.ok(!calls.some((c) => c.method !== "GET"), "and nothing followed it");
});

test("a select that fails voids nothing, and does not fall through to a delete", async () => {
  // The fallback above is for a refused write, not for a database that couldn't
  // answer. Deleting a row we failed to identify is how a refund reaches some
  // unrelated attempt from earlier in the month.
  reset();
  mode = "select-fails";
  await quiet(() => voidRateLimit("user-1", "generate"));
  assert.ok(!calls.some((c) => c.method === "DELETE" || c.method === "PATCH"), "nothing was written");
});

test("the void is signed by the service role, and is a no-op without it", async () => {
  reset();
  await voidRateLimit("user-1", "solve");
  assert.ok(calls.every((c) => c.auth === "Bearer stub-service-key"), "every call carries the service key");

  reset();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  try {
    await voidRateLimit("user-1", "generate");
    assert.equal(calls.length, 0, "nothing was sent at all");
  } finally {
    process.env.SUPABASE_SERVICE_ROLE_KEY = key;
  }
});
