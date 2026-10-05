/**
 * A sign-in link that was never handed over costs the student nothing.
 *
 * POST /api/handoff counts the attempt before it asks GoTrue for the link
 * (LIMITS.handoff, per account), and has three ways to end without one: GoTrue
 * refused or answered with nothing usable or with somebody else's account; the
 * link could not be built from what it sent; or the mint threw. Each hands the
 * attempt back with `refundRateLimit`, which deletes the api_usage row.
 *
 * tests/handoff-route.test.ts holds the first of the three to "a DELETE was
 * sent", against a stub that refuses a PATCH. That cannot tell a refund from
 * `voidRateLimit`: a void the database refuses falls back to the delete
 * (tests/refund.test.ts), so the swap reads the same there. And it never
 * reaches the other two endings at all. Here the stub accepts a PATCH and
 * records it, each ending is driven on its own and named by the line the
 * route logs for it, and what is asserted is the whole of what was written:
 * one delete, no rename.
 *
 * A refund and not a void, because nothing was spent: there is no provider
 * bill behind this meter. A `handoff:void` row would stay on the per-minute
 * burst count, and a student whose link failed twice would be told to slow
 * down on the third press of "Open in Safari".
 *
 * Nothing leaves the process: NEXT_PUBLIC_SUPABASE_URL is the local server
 * below before the route is imported, and the service key is a placeholder.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

const USER = "5d2c9e17-4b3a-4f8e-9a6d-1c0b7e5f3a29";
const OTHER = "99999999-8888-4777-8666-555555555555";
const EMAIL = "handoff-refund@example.test";
const TOKEN = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c";

/** How the stub GoTrue answers the mint, per case. */
type Mint = "ok" | "refuses" | "no-token" | "other-user" | "unbuildable" | "throws";
let mint: Mint = "ok";
let mints = 0;
/** Every write to api_usage, in order. */
let writes: { method: string; body: string }[] = [];

const server: Server = createServer((req, res) => {
  const path = req.url ?? "";
  const method = req.method ?? "GET";
  const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { "Content-Type": "application/json", ...headers });
    res.end(body === undefined ? "" : JSON.stringify(body));
  };
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    if (path.startsWith("/auth/v1/user")) {
      return json(200, { id: USER, email: EMAIL, aud: "authenticated", role: "authenticated" });
    }
    if (path.startsWith("/auth/v1/admin/generate_link")) {
      mints++;
      if (mint === "refuses") return json(500, { code: 500, error_code: "unexpected_failure", msg: "boom" });
      // A 200 whose JSON is `null`: auth-js reads the link's parts off it
      // outside anything that would make the failure an AuthError, so
      // `generateLink` throws rather than answering `{ error }`.
      if (mint === "throws") return json(200, null);
      return json(200, {
        id: mint === "other-user" ? OTHER : USER,
        email: EMAIL,
        aud: "authenticated",
        action_link: `http://127.0.0.1/auth/v1/verify?token=${TOKEN}&type=magiclink`,
        email_otp: "123456",
        // "unbuildable": a token GoTrue did send, in a shape lib/handoff.ts
        // will not put in a link.
        hashed_token: mint === "no-token" ? "" : mint === "unbuildable" ? "not a token" : TOKEN,
        redirect_to: "http://localhost:3000",
        verification_type: "magiclink",
      });
    }
    if (path.startsWith("/rest/v1/api_usage")) {
      if (method === "HEAD") return json(200, undefined, { "Content-Range": "0-0/0" });
      if (method === "GET") return json(200, [{ id: 7 }], { "Content-Range": "0-0/1" });
      writes.push({ method, body: raw });
      return json(method === "POST" ? 201 : 204, undefined);
    }
    if (path.startsWith("/rest/v1/profiles")) return json(200, [{ plan: "free" }]);
    json(404, { message: `the stub has no ${method} ${path}` });
  });
});

let POST: typeof import("../app/api/handoff/route").POST;

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  // Set before the import: the clients read these when they are built.
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "stub-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "stub-service-key";
  ({ POST } = await import("../app/api/handoff/route"));
});

after(() => {
  server.closeAllConnections();
  server.close();
});

/** One press of "Open in my browser" against `how`, and what it did to the meter. */
async function press(how: Mint) {
  mint = how;
  mints = 0;
  writes = [];
  const kept = { log: console.log, info: console.info, warn: console.warn, error: console.error };
  const lines: string[] = [];
  const keep = (...args: unknown[]) => {
    lines.push(args.map((a) => (a instanceof Error ? `${a.name} ${a.message}` : String(a))).join(" "));
  };
  console.log = console.info = console.warn = console.error = keep;
  try {
    const res = await POST(
      new Request("http://localhost/api/handoff", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer good-jwt" },
        body: JSON.stringify({ next: "/pack/abc" }),
      }),
    );
    const body = (await res.json()) as { code?: string; url?: string };
    return {
      status: res.status,
      code: body.code,
      url: body.url,
      mints,
      charged: writes.filter((w) => w.method === "POST").length,
      refunded: writes.filter((w) => w.method === "DELETE").length,
      voided: writes.filter((w) => w.method === "PATCH").length,
      renamed: writes.filter((w) => w.body.includes("handoff:void")).length,
      log: lines.join("\n"),
    };
  } finally {
    Object.assign(console, kept);
  }
}

/** The three endings, each with the stub answers that reach it and the line the route logs there. */
const ENDINGS: [label: string, how: Mint[], logged: RegExp, notLogged: RegExp | null][] = [
  ["a mint GoTrue refuses, leaves empty or makes for someone else", ["refuses", "no-token", "other-user"], /couldn't mint a link/, /minting threw/],
  // The one ending the route does not log: told apart by the other two staying silent.
  ["a token the link cannot be built from", ["unbuildable"], /^$/, /couldn't mint a link|minting threw/],
  ["a mint that throws", ["throws"], /minting threw/, /couldn't mint a link/],
];

for (const [label, hows, logged, notLogged] of ENDINGS) {
  for (const how of hows) {
    test(`${label} (${how}) hands the whole attempt back: deleted, not voided`, async () => {
      const r = await press(how);
      assert.equal(r.mints, 1, "GoTrue was not asked exactly once");
      assert.deepEqual([r.status, r.code, r.url], [503, "server_error", undefined]);
      // Which of the three endings this was. Without it a stub answer that
      // drifted into a neighbouring branch would keep this case green while
      // the branch it is named for went untested.
      assert.match(r.log, logged, "the request ended somewhere other than the branch this case is for");
      if (notLogged) assert.doesNotMatch(r.log, notLogged, "the request ended in a neighbouring branch");
      assert.equal(r.charged, 1, "the attempt was not counted before the mint");
      assert.equal(r.refunded, 1, "the student paid an attempt for a link they never got");
      assert.equal(r.voided, 0, "a failed mint was kept on the per-minute meter");
      assert.equal(r.renamed, 0, "the row was moved to handoff:void instead of deleted");
      assert.ok(!r.log.includes(TOKEN) && !r.log.includes(EMAIL), "a log line carries the token or the email");
    });
  }
}

test("a link that was handed over keeps its attempt counted", async () => {
  // The control for everything above: the same stub, the same press, and a
  // mint that works writes the one row and nothing after it.
  const r = await press("ok");
  assert.equal(r.status, 200);
  assert.ok(r.url?.includes(TOKEN), "no link came back");
  assert.deepEqual([r.charged, r.refunded, r.voided], [1, 0, 0]);
});
