/**
 * A YouTube import that fails is still an import that was made.
 *
 * POST /api/extract-youtube counts the attempt (LIMITS.youtube: four a minute,
 * ten a month free), then asks up to three transcript providers — Supadata on
 * a paid key first. Every way of ending without a transcript used to call
 * `refundRateLimit`, which deletes the api_usage row. A deleted row is on no
 * meter, so a request that fails was never counted by anything, and a request
 * can be made to fail on purpose: any eleven characters that are not a video.
 * One free account looping the route reached the paid provider on every turn.
 * Measured on main with this file's own stub: twelve POSTs, twelve 400s,
 * twelve Supadata calls, 96 requests out, no row left.
 *
 * The route voids instead (`voidRateLimit`): the row is renamed `youtube:void`
 * and stays on the minute's count, which reads the whole family. What is held
 * here is the whole of that, against a database that keeps its rows: how many
 * times the provider was reached, what each answer was, and what is left in
 * the table afterwards.
 *
 * The month is the other half, and it goes the other way. This route has no
 * plan quota of its own, so its only monthly count is the fair-use one — ten
 * imports for a free account — and for one wave the voided rows sat on it:
 * ten failures of any kind, ours included, closed YouTube import until the
 * 1st. The month now counts the imports that worked and nothing else
 * (`MONTH_FORGIVES_FAILURE` in lib/rate-limit.ts), and the three tests on the
 * month below hold both sides of that.
 *
 * Nothing leaves the process. NEXT_PUBLIC_SUPABASE_URL is the local server
 * below before the route is imported, the keys are placeholders, and
 * `globalThis.fetch` answers every other address itself — Supadata, InnerTube
 * and the youtube-transcript library all go through it.
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { LIMITS, MONTH_FORGIVES_FAILURE, voidRoute } from "../lib/rate-limit";
import { monthStartIso } from "../lib/usage-month";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const USER = "5d2c9e17-4b3a-4f8e-9a6d-1c0b7e5f3a29";
const VOID = voidRoute("youtube");

/**
 * One api_usage row. `earlier` stands for "this month, but not this minute":
 * the stub tells the two windows apart by which one a count asks for, so no
 * test here depends on what the clock says or how near the 1st it is.
 */
type Row = { id: number; route: string; earlier: boolean };
let rows: Row[] = [];
let nextId = 1;
let plan = "free";

/** The values a PostgREST filter on `route` admits, or null for no filter. */
function routesAsked(params: URLSearchParams): string[] | null {
  const f = params.get("route");
  if (f === null) return null;
  if (f.startsWith("eq.")) return [f.slice(3)];
  const list = /^in\.\((.*)\)$/.exec(f);
  assert.ok(list, `the stub cannot read the route filter ${f}`);
  return list[1].split(",").map((v) => v.replace(/^"|"$/g, ""));
}

function matching(params: URLSearchParams): Row[] {
  const asked = routesAsked(params);
  const since = params.get("created_at");
  // The month's count asks from the 1st; everything else asks from a moment
  // ago (the minute's count, and the refund's own short look back).
  const month = since === `gte.${monthStartIso()}`;
  return rows.filter((r) => (asked === null || asked.includes(r.route)) && (month || !r.earlier));
}

const server: Server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://stub");
  const method = req.method ?? "GET";
  const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { "Content-Type": "application/json", ...headers });
    res.end(body === undefined ? "" : JSON.stringify(body));
  };
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    if (url.pathname === "/auth/v1/user") {
      return json(200, { id: USER, email: "yt@example.test", aud: "authenticated", role: "authenticated" });
    }
    if (url.pathname === "/rest/v1/api_usage") {
      const hit = matching(url.searchParams);
      const id = Number(/^eq\.(\d+)$/.exec(url.searchParams.get("id") ?? "")?.[1]);
      if (method === "HEAD") return json(200, undefined, { "Content-Range": `*/${hit.length}` });
      if (method === "GET") {
        const newest = hit[hit.length - 1];
        return json(200, newest ? [{ id: newest.id }] : []);
      }
      if (method === "POST") {
        rows.push({ id: nextId++, route: (JSON.parse(raw) as { route: string }).route, earlier: false });
        return json(201, undefined);
      }
      if (method === "DELETE") {
        rows = rows.filter((r) => r.id !== id);
        return json(204, undefined);
      }
      if (method === "PATCH") {
        const to = (JSON.parse(raw) as { route: string }).route;
        for (const r of rows) if (r.id === id) r.route = to;
        return json(204, undefined);
      }
    }
    if (url.pathname === "/rest/v1/profiles") return json(200, [{ plan }]);
    json(404, { message: `the stub has no ${method} ${url.pathname}` });
  });
});

/** What the stubbed transcript providers do. */
let captions: "none" | "supadata" = "none";
let supadata = 0;
let outbound = 0;
let POST: typeof import("../app/api/extract-youtube/route").POST;
const realFetch = globalThis.fetch;
const realKey = process.env.SUPADATA_API_KEY;

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  // Set before the import: the clients read these when they are built.
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "stub-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "stub-service-key";
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const to = String(input instanceof Request ? input.url : input);
    if (to.startsWith(`http://127.0.0.1:${port}/`)) return realFetch(input as never, init);
    outbound++;
    if (to.includes("supadata")) {
      supadata++;
      return captions === "supadata"
        ? new Response(JSON.stringify({ content: "the whole lecture, as text", lang: "en" }), { status: 200 })
        : new Response(JSON.stringify({ error: "transcript-unavailable" }), { status: 404 });
    }
    if (to.includes("youtubei")) return new Response("{}", { status: 200 });
    return new Response("", { status: 404 });
  }) as typeof fetch;
  ({ POST } = await import("../app/api/extract-youtube/route"));
});

after(() => {
  globalThis.fetch = realFetch;
  if (realKey === undefined) delete process.env.SUPADATA_API_KEY;
  else process.env.SUPADATA_API_KEY = realKey;
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  rows = [];
  plan = "free";
  captions = "none";
  supadata = 0;
  outbound = 0;
  process.env.SUPADATA_API_KEY = "stub-supadata-key";
});

/** One pasted link, with the route's own logging kept off the test output. */
async function paste(link = "https://youtu.be/aaaaaaaaaaa") {
  const kept = { log: console.log, info: console.info, warn: console.warn, error: console.error };
  console.log = console.info = console.warn = console.error = () => {};
  try {
    const res = await POST(
      new Request("http://localhost/api/extract-youtube", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer good-jwt" },
        body: JSON.stringify({ url: link }),
      }),
    );
    const body = (await res.json()) as { code?: string; text?: string };
    return { status: res.status, code: body.code, text: body.text };
  } finally {
    Object.assign(console, kept);
  }
}

const named = (route: string) => rows.filter((r) => r.route === route).length;

test("a link that never yields a transcript cannot reach the paid provider past the minute's cap", async () => {
  const answers: string[] = [];
  for (let i = 0; i < 12; i++) {
    const a = await paste();
    answers.push(`${a.status} ${a.code}`);
  }

  const cap = LIMITS.youtube.perMinute;
  assert.deepEqual(
    answers,
    [...Array(cap).fill("400 transcript_failed"), ...Array(12 - cap).fill("429 rate_burst")],
    "a failed import is still handed back whole, so the limiter never sees the loop",
  );
  assert.equal(supadata, cap, `the paid provider was reached ${supadata} times in one minute`);
  assert.equal(named(VOID), cap, "each failed import that asked a provider leaves one voided row");
  assert.equal(named("youtube"), 0, "a failed import is not a `youtube` row, and a refused one leaves no row");
  assert.equal(rows.length, cap, "the refusals were counted with their own row in and must hand it back");
});

test("a failed import with no Supadata key still went to YouTube, and is still counted", async () => {
  // The key is optional; InnerTube and the library are not. An address that is
  // blocked sooner is the other thing the loop costs.
  delete process.env.SUPADATA_API_KEY;
  const a = await paste();
  assert.equal(`${a.status} ${a.code}`, "400 transcript_failed");
  assert.equal(supadata, 0);
  assert.ok(outbound > 0, "nothing was asked, so this is not the case the test is about");
  assert.deepEqual(rows.map((r) => r.route), [VOID]);
});

test("an import that works is one `youtube` row, as before", async () => {
  captions = "supadata";
  const a = await paste();
  assert.equal(a.status, 200);
  assert.equal(a.text, "the whole lecture, as text");
  assert.deepEqual(rows.map((r) => r.route), ["youtube"]);
});

test("ten failed imports this month do not refuse a free student's next import", async () => {
  // Ten earlier failures this month is the free ceiling exactly. An outage on
  // our side is ten honest retries; captions off is ten unlucky links. Neither
  // delivered anything, and neither is what the month is counting.
  for (let i = 0; i < LIMITS.youtube.perMonth; i++) rows.push({ id: nextId++, route: VOID, earlier: true });
  captions = "supadata";

  const a = await paste();
  assert.equal(`${a.status} ${a.code ?? "ok"}`, "200 ok", "failures alone used up the month");
  assert.equal(a.text, "the whole lecture, as text");
  assert.equal(named("youtube"), 1, "the import that worked is the month's first");
  assert.equal(named(VOID), LIMITS.youtube.perMonth, "the failures are still in the table for the minute to read");
});

test("failures given back by the month are still on the minute", async () => {
  // The same ten, and now four more inside this minute. What the month forgave
  // the minute did not: the fifth paste is refused before any provider is asked.
  for (let i = 0; i < LIMITS.youtube.perMonth; i++) rows.push({ id: nextId++, route: VOID, earlier: true });
  const answers: string[] = [];
  for (let i = 0; i < 6; i++) answers.push(String((await paste()).code));

  const cap = LIMITS.youtube.perMinute;
  assert.deepEqual(answers, [...Array(cap).fill("transcript_failed"), ...Array(6 - cap).fill("rate_burst")]);
  assert.equal(supadata, cap, "a refused paste reached the paid provider");
  assert.equal(named(VOID), LIMITS.youtube.perMonth + cap);
});

test("ten imports that worked are still the free month, and the refusal asks nobody", async () => {
  // The ceiling itself has not moved: it bounds what was delivered.
  for (let i = 0; i < LIMITS.youtube.perMonth; i++) rows.push({ id: nextId++, route: "youtube", earlier: true });
  captions = "supadata";

  const a = await paste();
  assert.equal(`${a.status} ${a.code}`, "429 rate_month");
  assert.equal(outbound, 0, "a refused import must not reach a provider");
  assert.equal(rows.length, LIMITS.youtube.perMonth, "the refused paste's own row is handed back");

  // And a subscriber is not held to the free ceiling.
  plan = "pro";
  const b = await paste();
  assert.equal(`${b.status} ${b.code ?? "ok"}`, "200 ok");
  assert.equal(named("youtube"), LIMITS.youtube.perMonth + 1);
});

test("the month forgives a failure on this route and on no route that spends tokens", () => {
  assert.deepEqual([...MONTH_FORGIVES_FAILURE], ["youtube"]);
});

test("a refused or malformed paste is still free", async () => {
  // Neither reaches the limiter, let alone a provider: nothing to void.
  const bad = await paste("https://example.com/not-a-video");
  assert.equal(`${bad.status} ${bad.code}`, "400 bad_youtube_url");
  assert.equal(outbound, 0);
  assert.deepEqual(rows, []);
});

test("every request the route sends is counted where it is sent", () => {
  // The void is chosen on `outbound.sent`, so a provider request that forgets
  // to count itself is a failed import that goes back to being free. And the
  // plain refund is only for the import that sent nothing — the branch is
  // unreachable while InnerTube is unconditional, which is why it is read here
  // rather than driven.
  const route = withoutComments(src("app/api/extract-youtube/route.ts"));
  const sends = [...route.matchAll(/await (?:fetchWithDeadline|raceDeadline)\(/g)];
  assert.equal(sends.length, 4, "a provider request was added or removed — recount them");
  for (const m of sends) {
    const line = route.lastIndexOf("\n", m.index);
    const above = route.slice(route.lastIndexOf("\n", line - 1) + 1, line).trim();
    assert.equal(above, "outbound.sent++;", `the request at "${route.slice(line, m.index + m[0].length).trim()}" is sent uncounted`);
  }
  assert.match(
    route,
    /if \(outbound\.sent > 0\) await voidRateLimit\(user\.id, "youtube"\);\s*else await refundRateLimit\(user\.id, "youtube"\);/,
    "the fall-through no longer voids what was sent and refunds only what was not",
  );
});
