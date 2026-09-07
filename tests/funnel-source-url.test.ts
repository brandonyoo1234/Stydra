/**
 * The page an event happened on, in the one form Meta reads it in.
 *
 * The browser sends /api/events a redacted pathname — "/try", "/pack/*" —
 * because that is what lib/funnel.ts is allowed to know and what the table's
 * `path` column holds. Meta's Conversions API wants `event_source_url` to be
 * the page's absolute address, and reads a bare path as no address at all:
 * the relay had been sending "/try" for weeks, and Events Manager showed every
 * server event with an empty URL while the pixel's twin carried the full one,
 * which is one more field Meta could not match the pair on. `sourceUrlFromPath`
 * in lib/capi.ts turns the path back into "https://stydra.xyz/try" on the
 * server, from the canonical origin — never from the request's own Host,
 * which a client chooses.
 *
 * tests/funnel-log.test.ts already covers `capiPayload` (the field is dropped
 * when the value is not http(s)) and `relayToMeta` in isolation; this file
 * covers the conversion itself, its refusals, and the address arriving at
 * graph.facebook.com through the whole route.
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { capiPayload, sourceUrlFromPath } from "../lib/capi";
import { SITE_ORIGIN } from "../lib/public-pages";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

test("a redacted pathname becomes this site's absolute address", () => {
  assert.equal(sourceUrlFromPath("/try"), `${SITE_ORIGIN}/try`);
  assert.equal(sourceUrlFromPath("/upgrade"), `${SITE_ORIGIN}/upgrade`);
  // The landing page is the origin itself, not "https://stydra.xyz/": the
  // canonical form the rest of the site publishes, so the two agree.
  assert.equal(sourceUrlFromPath("/"), SITE_ORIGIN);
  assert.equal(sourceUrlFromPath("/try/"), `${SITE_ORIGIN}/try`);
  // The redaction survives the trip: a pack's id was stripped in the browser
  // and again in `rowFrom`, and the address must not reintroduce it.
  assert.equal(sourceUrlFromPath("/pack/*"), `${SITE_ORIGIN}/pack/*`);
  for (const path of ["/", "/try", "/pack/*"]) {
    assert.match(sourceUrlFromPath(path) ?? "", /^https:\/\//, `${path} did not become an https address`);
  }
});

test("anything that is not one of our paths gets no address at all", () => {
  // The browser only ever sends a redacted pathname, so a value of any other
  // shape is a client that is not ours. Refused rather than passed along:
  // "//evil.example/x" would resolve to another host, and a scheme that is not
  // http(s) is either meaningless to Meta or an injection into their tooling.
  const refused: unknown[] = [
    "https://stydra.xyz/try",
    "http://stydra.xyz/try",
    "//evil.example/x",
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "",
    "try",
    " /try",
    null,
    undefined,
    17,
    {},
    ["/try"],
    true,
  ];
  for (const value of refused) {
    assert.equal(sourceUrlFromPath(value), null, `${JSON.stringify(value)} was turned into an address`);
  }
});

test("the payload carries an absolute http(s) address through and nothing else", () => {
  // `sourceUrlFromPath` never produces an absolute URL from one — the only
  // place one enters is lib/purchase.ts, which builds it with `canonicalUrl`
  // itself — so pass-through is `capiPayload`'s property to hold, alongside
  // the drop that tests/funnel-log.test.ts already asserts for a bare path.
  const at = (sourceUrl: string | null | undefined) =>
    (capiPayload({ event: "lead", sourceUrl }, 1_700_000_000_000).data as Record<string, unknown>[])[0].event_source_url;
  assert.equal(at("https://stydra.xyz/try"), "https://stydra.xyz/try");
  assert.equal(at("http://stydra.xyz/try"), "http://stydra.xyz/try");
  assert.equal(at(sourceUrlFromPath("/try")), `${SITE_ORIGIN}/try`);
  for (const value of ["/try", "javascript:alert(1)", "", null, undefined]) {
    assert.equal(at(value), undefined, `${JSON.stringify(value)} reached the payload`);
  }
});

test("both relays build the address on the server, from the canonical origin", () => {
  // The events route has a redacted path and must convert it; the purchase
  // relay knows the page (the webhook fires for /upgrade) and names it with
  // `canonicalUrl`. Neither may forward what a client sent as the URL, and
  // neither may read the request's Host to build one.
  const events = withoutComments(src("app/api/events/route.ts"));
  assert.ok(events.includes("sourceUrl: sourceUrlFromPath(row.path)"), "the events relay stopped converting the row's path");
  assert.doesNotMatch(events, /sourceUrl:\s*(?:row|body|b)\.path\b/, "the events relay forwards the client's path as the URL");
  assert.doesNotMatch(events, /headers\.get\(["']host["']\)/i, "the events relay reads the request's Host");
  const purchase = withoutComments(src("lib/purchase.ts"));
  // The premise changed with the code, not the property being asserted. The
  // path used to be a literal here and is now `PURCHASE_PATH`, because the
  // purchase row gained a `path` column and the two must be the same page —
  // an address in the payload that disagrees with the one in our own log is a
  // discrepancy nobody would ever think to look for. So this checks both
  // halves of what the literal used to say in one place: still built with
  // `canonicalUrl` on the server, and still /upgrade.
  assert.ok(purchase.includes("sourceUrl: canonicalUrl(PURCHASE_PATH)"), "the purchase relay stopped naming its page canonically");
  assert.match(purchase, /const PURCHASE_PATH = "\/upgrade";/, "the purchase relay stopped pointing at /upgrade");
});

/*
 * End to end: a beacon posted to /api/events, the row taken by a PostgREST
 * stub, and the relay's request to graph.facebook.com caught by a fetch stub.
 * Set before the import: adminClient reads the Supabase variables when it
 * builds a client, and the route reads the CAPI pair per request.
 */
let inserted: Record<string, unknown>[] = [];
let metaCalls: { data: Record<string, unknown>[] }[] = [];

const server: Server = createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const body = JSON.parse(raw || "[]");
    for (const row of Array.isArray(body) ? body : [body]) inserted.push(row);
    res.writeHead(201, { "Content-Type": "application/json" });
    res.end("[]");
  });
});

type Route = typeof import("../app/api/events/route");
let POST: Route["POST"];
let resetCaps: Route["resetCaps"];
const realFetch = globalThis.fetch;
const savedEnv = {
  META_CAPI_ACCESS_TOKEN: process.env.META_CAPI_ACCESS_TOKEN,
  NEXT_PUBLIC_META_PIXEL_ID: process.env.NEXT_PUBLIC_META_PIXEL_ID,
};

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "stub-service-key";
  process.env.META_CAPI_ACCESS_TOKEN = "capi-test-token";
  process.env.NEXT_PUBLIC_META_PIXEL_ID = "1234567890123456";
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target = String(input instanceof Request ? input.url : input);
    if (!target.includes("graph.facebook.com")) return realFetch(input, init);
    metaCalls.push(JSON.parse(String(init?.body ?? "null")));
    return new Response(JSON.stringify({ events_received: 1 }), { status: 200 });
  }) as typeof fetch;
  ({ POST, resetCaps } = await import("../app/api/events/route"));
});

after(() => {
  globalThis.fetch = realFetch;
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  server.close();
});

beforeEach(() => {
  inserted = [];
  metaCalls = [];
  resetCaps();
});

const post = (body: unknown) =>
  POST(
    new Request("http://localhost/api/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  );

test("a lead from /try reaches Meta under the page's full https address", async () => {
  const id = "22222222-2222-4222-8222-222222222222";
  const res = await post({ event: "lead", event_id: id, anon_id: "anon-1", path: "/try" });
  assert.equal(res.status, 204);
  assert.equal(metaCalls.length, 1, "the relay did not reach graph.facebook.com");
  const [sent] = metaCalls[0].data;
  assert.equal(sent.event_id, id);
  assert.equal(sent.event_source_url, `${SITE_ORIGIN}/try`);
  // Our own row keeps the pathname: the column is a path, and the address is
  // the relay's translation, not a second thing to store.
  assert.equal(inserted[0]?.path, "/try");
});

test("a pack's id stays out of the address Meta receives", async () => {
  // Nothing that relays fires from a pack page today: the page view there is
  // ViewContent, which CAPI_EVENTS keeps off the relay on purpose, so posting
  // one here would prove only that nothing was sent. The client is not a
  // trusted narrator, though, and a Lead is the event the campaign buys — so
  // a Lead is posted with an id-bearing path, and the address Meta receives
  // must be the redacted one whatever the beacon claimed.
  const id = "9d1e6f40-3c2b-4d9a-8e7f-0a1b2c3d4e5f";
  const res = await post({ event: "lead", anon_id: "anon-2", path: `/pack/${id}` });
  assert.equal(res.status, 204);
  assert.equal(metaCalls.length, 1, "the relay did not reach graph.facebook.com");
  assert.equal(metaCalls[0].data[0].event_source_url, `${SITE_ORIGIN}/pack/*`);
  assert.ok(!JSON.stringify(metaCalls[0]).includes(id), "the pack id reached Meta");
  // Our own table is the first place a leak would land, and the row is what
  // the relay reads its path from: it holds the same redaction.
  assert.equal(inserted[0]?.path, "/pack/*");
});

test("a client that sends an address instead of a path gives Meta none", async () => {
  // Someone else's host in our `event_source_url` would attribute their page
  // to our pixel. The row is still taken — the event may well be real — but
  // the field is simply absent from the relay.
  const res = await post({ event: "lead", anon_id: "anon-3", path: "https://evil.example/x" });
  assert.equal(res.status, 204);
  assert.equal(metaCalls.length, 1);
  assert.equal(metaCalls[0].data[0].event_source_url, undefined);
  assert.ok(!JSON.stringify(metaCalls[0]).includes("evil.example"), "another host reached Meta");
});
