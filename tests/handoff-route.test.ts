/**
 * POST /api/handoff against a stub GoTrue and PostgREST.
 *
 * The route hands back a live sign-in link, so what is held here is whose it
 * is and where it goes: minted only for the account the bearer proved, never
 * for an address the body names; checked against that account on the way
 * back; charged against a per-account meter and refunded when nothing came of
 * the charge; and never written to a log — neither the token nor the email.
 *
 * Nothing here reaches a real project: NEXT_PUBLIC_SUPABASE_URL points at the
 * local server below before the route is imported, and the service key is a
 * placeholder the stub never checks.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";

const USER = "7c1e5a2b-3d4f-4a6b-8c9d-0e1f2a3b4c5d";
const OTHER = "11111111-2222-3333-4444-555555555555";
const EMAIL = "student@example.test";
const TOKEN = "0f3c9a1be2d47c5a8e6b0d9f1a2c3e4b5d6f708192a3b4c5d6e7f809";

let usageCount = 0;
let mint: "ok" | "fails" | "other-user" | "no-token" = "ok";
/** Every request the stub answered, as "METHOD path". */
const calls: string[] = [];
/** The email each generate_link call asked for. */
const minted: string[] = [];

const server: Server = createServer((req, res) => {
  const path = req.url ?? "";
  calls.push(`${req.method} ${path.split("?")[0]}`);
  const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { "Content-Type": "application/json", ...headers });
    res.end(body === undefined ? "" : JSON.stringify(body));
  };
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    if (path.startsWith("/auth/v1/user")) {
      // GoTrue's answer to the bearer: the account it belongs to, or a 401.
      return req.headers.authorization === "Bearer good-jwt"
        ? json(200, { id: USER, email: EMAIL, aud: "authenticated", role: "authenticated" })
        : json(401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT: unable to parse or verify signature" });
    }
    if (path.startsWith("/auth/v1/admin/generate_link")) {
      minted.push(JSON.parse(raw || "{}").email);
      if (mint === "fails") return json(500, { code: 500, error_code: "unexpected_failure", msg: "boom" });
      // Flat, as GoTrue sends it: the user's fields beside the link's parts.
      return json(200, {
        id: mint === "other-user" ? OTHER : USER,
        email: EMAIL,
        aud: "authenticated",
        action_link: `http://127.0.0.1/auth/v1/verify?token=${TOKEN}&type=magiclink`,
        email_otp: "123456",
        hashed_token: mint === "no-token" ? "" : TOKEN,
        redirect_to: "http://localhost:3000",
        verification_type: "magiclink",
      });
    }
    if (path.startsWith("/rest/v1/api_usage")) {
      // An exact head-count: PostgREST puts the total in Content-Range.
      if (req.method === "HEAD") return json(200, undefined, { "Content-Range": `0-0/${usageCount}` });
      if (req.method === "POST") return json(201, undefined);
      if (req.method === "GET") return json(200, [{ id: 7 }], { "Content-Range": "0-0/1" });
      if (req.method === "DELETE") return json(204, undefined);
    }
    if (path.startsWith("/rest/v1/profiles")) return json(200, [{ plan: "free" }]);
    json(404, { message: `the stub has no ${req.method} ${path}` });
  });
});

let POST: typeof import("../app/api/handoff/route").POST;

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  // Set before the import: the clients read these when they are built.
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "stub-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "stub-service-key";
  ({ POST } = await import("../app/api/handoff/route"));
});

after(() => server.close());

/** Everything the route and its helpers print while `fn` runs. */
async function printed<T>(fn: () => Promise<T>): Promise<{ out: T; lines: string }> {
  const kept = { log: console.log, info: console.info, warn: console.warn, error: console.error };
  const lines: string[] = [];
  const keep = (...args: unknown[]) =>
    lines.push(args.map((a) => (a instanceof Error ? `${a.name} ${a.message} ${a.stack}` : typeof a === "string" ? a : JSON.stringify(a))).join(" "));
  console.log = console.info = console.warn = console.error = keep;
  try {
    return { out: await fn(), lines: lines.join("\n") };
  } finally {
    Object.assign(console, kept);
  }
}

function reset() {
  usageCount = 0;
  mint = "ok";
  calls.length = 0;
  minted.length = 0;
}

const ask = (body: unknown, bearer: string | null = "good-jwt") =>
  POST(
    new Request("http://localhost/api/handoff", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

const charged = () => calls.filter((c) => c === "POST /rest/v1/api_usage").length;
const refunded = () => calls.filter((c) => c === "DELETE /rest/v1/api_usage").length;

test("no bearer, or one GoTrue refuses, is a 401 and mints nothing", async () => {
  reset();
  for (const bearer of [null, "forged-jwt"]) {
    const res = await ask({ next: "/pack/abc" }, bearer);
    assert.equal(res.status, 401);
    assert.equal((await res.json()).code, "unauthenticated");
  }
  assert.deepEqual(minted, []);
  assert.equal(charged(), 0);
});

test("a destination off this site is refused before anything is charged or minted", async () => {
  reset();
  for (const body of [{ next: "//evil.com" }, { next: "https://evil.com/x" }, { next: "/continue" }, "not json", [1], "x".repeat(3000)]) {
    const res = await ask(body);
    assert.equal(res.status, 400, `${JSON.stringify(body).slice(0, 40)} was accepted`);
    assert.equal((await res.json()).code, "bad_request");
  }
  assert.deepEqual(minted, []);
  assert.equal(charged(), 0);
});

test("the link is minted for the account the bearer proved, whatever the body names", async () => {
  reset();
  const { out: res, lines } = await printed(() =>
    ask({ next: "/pack/abc", day: "2026-09-28", email: "someone-else@example.test", userId: OTHER }),
  );
  assert.equal(res.status, 200);
  assert.deepEqual(minted, [EMAIL]);
  assert.equal(charged(), 1);
  assert.equal(refunded(), 0);

  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.equal(res.headers.get("Referrer-Policy"), "no-referrer");
  const { url } = (await res.json()) as { url: string };
  const u = new URL(url);
  assert.equal(u.origin, "http://localhost", "the link left the origin it was asked from");
  assert.equal(u.pathname, "/continue");
  assert.equal(u.search, "", "the token reached a query string");
  const h = new URLSearchParams(u.hash.slice(1));
  assert.equal(h.get("h"), TOKEN);
  assert.equal(h.get("u"), USER, "the link names an account other than the caller's");
  assert.equal(h.get("next"), "/pack/abc");
  assert.equal(h.get("d"), "2026-09-28");
  assert.ok(!lines.includes(TOKEN) && !lines.includes(EMAIL), "a log line carries the token or the email");
});

test("with no destination it heads for the dashboard, and a day that isn't one is dropped", async () => {
  reset();
  const res = await ask({ day: "2026-02-30" });
  assert.equal(res.status, 200);
  const h = new URLSearchParams(new URL(((await res.json()) as { url: string }).url).hash.slice(1));
  assert.equal(h.get("next"), "/dashboard");
  assert.equal(h.get("d"), null);
});

test("a caller past the per-minute cap is refused without a mint", async () => {
  reset();
  usageCount = 99;
  const res = await ask({ next: "/pack/abc" });
  assert.equal(res.status, 429);
  assert.equal((await res.json()).code, "rate_burst");
  assert.deepEqual(minted, []);
});

test("a mint that fails, comes back empty or belongs to someone else is refunded and never returned", async () => {
  for (const how of ["fails", "no-token", "other-user"] as const) {
    reset();
    mint = how;
    const { out: res, lines } = await printed(() => ask({ next: "/pack/abc" }));
    assert.equal(res.status, 503, how);
    const body = await res.json();
    assert.equal(body.code, "server_error", how);
    assert.equal(body.url, undefined, how);
    assert.equal(charged(), 1, how);
    assert.equal(refunded(), 1, `${how}: the attempt stayed on the meter`);
    assert.ok(!lines.includes(TOKEN) && !lines.includes(EMAIL), `${how}: a log line carries the token or the email`);
  }
});
