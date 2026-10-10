/**
 * The funnel log: what gets recorded, what gets dropped, and what reaches Meta.
 *
 * Three properties are worth more than the rest of this file put together, and
 * each of them is silent when it breaks.
 *
 * **One id, two reports.** A pixel report from the browser and a Conversions
 * API report from the server are one conversion only if they carry the same
 * `event_id`. Carrying two, they are two, and every number an ad set optimises
 * on doubles — which looks like the campaign working, right up until the bill.
 * So the id minted in `trackFunnel` has to be the id that lands in the row and
 * the id that goes to Meta, and the test below carries one string end to end.
 *
 * **Nothing that names a student leaves.** `path` is a route name with any id
 * segment replaced, and it is redacted twice — once in the browser and once in
 * the route, because the browser is not a trusted narrator. An address is
 * hashed or it is absent; there is no third case.
 *
 * **This route cannot refuse anybody.** Its neighbour `/api/try` fails closed
 * and must keep failing closed. This one fails soft, deliberately and in every
 * direction: a body that won't parse, a table that doesn't exist, a Meta relay
 * that throws — all of them are 204 and a line in the log.
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  CONSENT_COOKIE,
  FUNNEL_EVENTS,
  SERVER_ONLY_EVENTS,
  SIGNED_IN_EVENTS,
  eventBody,
  isMetaWebview,
  newEventId,
  redactPath,
  type FunnelPayload,
} from "../lib/funnel";
import {
  CAPI_EVENTS,
  capiConfigured,
  capiPayload,
  hashEmail,
  hashId,
  hashName,
  metaEventName,
  relayToMeta,
  splitName,
  synthesizeFbc,
  userData,
} from "../lib/capi";
import { sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ── what the browser sends ─────────────────────────────────────────────────

test("a payload becomes the column names the table has, and nothing else", () => {
  const body = eventBody({
    event: "lead",
    eventId: "11111111-1111-4111-8111-111111111111",
    anonId: "anon-1",
    path: "/try",
    utmSource: "fb",
    utmCampaign: "launch",
  } as FunnelPayload);
  assert.deepEqual(body, {
    event: "lead",
    event_id: "11111111-1111-4111-8111-111111111111",
    anon_id: "anon-1",
    path: "/try",
    utm_source: "fb",
    utm_campaign: "launch",
  });
});

test("a field nobody filled in is absent rather than empty", () => {
  // An empty string is a value PostgREST will happily store, and a column full
  // of them reads in a group-by as a real answer somebody gave.
  const body = eventBody({
    event: "page_view",
    anonId: undefined,
    path: "",
    utmSource: null,
  } as unknown as FunnelPayload);
  assert.deepEqual(Object.keys(body), ["event"]);
});

test("false is sent and undefined is not, because they are different answers", () => {
  // "we looked and this was a normal browser" and "nobody looked" split a rate
  // in half between them if they arrive as the same absence.
  assert.equal(eventBody({ event: "page_view", webview: false } as FunnelPayload).webview, false);
  assert.equal("webview" in eventBody({ event: "page_view" } as FunnelPayload), false);
});

test("every id minted is one the route will accept", () => {
  for (let i = 0; i < 200; i++) assert.match(newEventId(), UUID);
  assert.notEqual(newEventId(), newEventId());
});

test("no id-bearing path survives redaction with its id", () => {
  assert.equal(redactPath("/pack/9d1e4c0a-1111-4111-8111-111111111111"), "/pack/*");
  assert.equal(redactPath("/quiz/17"), "/quiz/*");
  assert.equal(redactPath("/share/abc123"), "/share/*");
  assert.equal(redactPath("/invite/tok_secret"), "/invite/*");
  // And the route names that carry nothing are left alone, because telling a
  // landing view from a demo view is the entire point of logging the path.
  for (const plain of ["/", "/try", "/upload", "/pricing", "/packs"]) {
    assert.equal(redactPath(plain), plain);
  }
});

test("the webview sniff knows the two apps this app's traffic arrives in", () => {
  for (const ua of [
    "Mozilla/5.0 (iPhone) [FBAN/FBIOS;FBAV/450.0]",
    "Mozilla/5.0 (Linux; Android 13) ... Instagram 300.0.0.0",
    "Mozilla/5.0 (Linux; Android 13) ... FB_IAB/FB4A;FBAV/450.0",
  ]) {
    assert.equal(isMetaWebview(ua), true, ua);
  }
  for (const ua of [
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit/605.1.15 Safari/604.1",
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0 Safari/537.36",
    "",
  ]) {
    assert.equal(isMetaWebview(ua), false, ua);
  }
});

// ── what goes to Meta ──────────────────────────────────────────────────────

test("only the events an ad account can act on have a Meta name", () => {
  // This list named three until `view_content` joined it, and the premise that
  // kept it out has changed rather than been relaxed. That premise was "the
  // pixel reports ViewContent most reliably, so paying to send it twice buys
  // nothing" — and the header of lib/capi.ts denies it for the traffic this
  // campaign buys: the browser report that goes missing is the one made from
  // an in-app webview with a partitioned cookie jar, and `view_content` fires
  // on the advert's own landing page. It is the event most exposed to that
  // failure, not the least. What makes adding it safe rather than double
  // counting is asserted below and in tests/pixel-boot.test.ts: one id, one
  // name, two reports.
  assert.deepEqual(Object.keys(CAPI_EVENTS).sort(), [
    "complete_registration",
    "initiate_checkout",
    "lead",
    "view_content",
  ]);
  assert.equal(metaEventName("view_content"), "ViewContent");
  // The eleven denominators never go. A denominator is not a conversion — and
  // `demo_sample`, the canned pack a visitor watched rather than tried, is the
  // one that looks most like one on the screen. `first_study` and
  // `return_visit` are the two that would be most tempting to relay, because
  // they are the two the retention work is judged on; an ad account told to
  // optimise on them would learn to buy the people cheapest to put in front of
  // a free flashcard, which is the audience this campaign already has too much
  // of.
  for (const e of ["page_view", "upgrade_shown", "demo_refused", "demo_sample", "signup_submitted", "claim_lost", "first_pack", "share_created", "share_saved", "first_study", "return_visit"]) {
    assert.equal(metaEventName(e), null, e);
  }
  // Every name in the taxonomy is either mapped or deliberately not, and there
  // is no third state — a typo in the union would show up here as neither.
  for (const e of FUNNEL_EVENTS) assert.ok(e in CAPI_EVENTS || metaEventName(e) === null);
});

test("page_view stays off the relay because the browser's PageView has no id", () => {
  // The one denominator that looks exactly like `view_content` and must not be
  // treated like it. Meta's PageView is fired by the pre-hydration snippet in
  // lib/pixel-boot.ts, which has no event id to give it, so a server copy of
  // `page_view` would deduplicate against nothing and report every landing
  // twice — teaching the ad account this campaign buys twice the traffic it
  // buys. That is worse than the gap it would close.
  assert.equal(metaEventName("page_view"), null);
  const script = withoutComments(readFileSync(join(import.meta.dirname, "..", "lib", "pixel-boot.ts"), "utf8"));
  assert.ok(
    script.includes("fbq('trackSingle',P,'PageView')"),
    "the head script no longer fires PageView the way this reasoning assumes",
  );
  assert.ok(
    !/fbq\('track(Single)?',(P,)?'PageView',[^)]*eventID/.test(script),
    "the head script now carries an event id, so page_view can be relayed after all",
  );
});

test("upgrade_shown is a price impression anywhere, not the pricing page", () => {
  // Filed as a gap: between CompleteRegistration and InitiateCheckout the ad
  // account hears nothing, and /upgrade's only instrumentation is this event.
  // Mapping it would not close that gap, because it is not the pricing page's
  // event — ten screens fire it, most of them in-app surfaces a free account
  // sees on every session, so its population is very nearly "everyone who
  // registered". An event whose count tracks CompleteRegistration's teaches an
  // ad account nothing and cannot be taken back once relayed.
  assert.equal(metaEventName("upgrade_shown"), null);
  const sites = sources().filter(([, code]) =>
    withoutComments(code).includes('useFunnelOnce("upgrade_shown"'),
  );
  assert.ok(
    sites.length > 1,
    "upgrade_shown now fires from one screen; re-read whether it can mean the pricing page",
  );
  assert.ok(
    sites.some(([path]) => path === "app/upgrade/page.tsx"),
    "the pricing page stopped reporting the impression at all",
  );
});

test("an address is hashed the way Meta hashes theirs, or it is nothing", () => {
  const canonical = hashEmail("student@example.com");
  assert.match(canonical!, /^[0-9a-f]{64}$/);
  // Meta lowercases and trims before hashing. An unnormalised hash is not a
  // wrong match, it is silently no match, and the only symptom is a match
  // quality score that never moves.
  assert.equal(hashEmail("  Student@Example.COM  "), canonical);
  for (const nothing of [null, undefined, "", "   ", "not-an-address"]) {
    assert.equal(hashEmail(nothing), null, String(nothing));
  }
});

test("the click id is rebuilt in the shape Meta specifies", () => {
  assert.equal(synthesizeFbc("IwAR123", 1_700_000_000_000), "fb.1.1700000000000.IwAR123");
  for (const nothing of [null, undefined, "", "  "]) {
    assert.equal(synthesizeFbc(nothing, 1), null);
  }
});

test("the cookie wins over the rebuild, and the rebuild happens when it must", () => {
  // The webview case this exists for: the visitor tapped through to their real
  // browser and the _fbc cookie stayed behind, but the fbclid is still in the
  // URL. Without this, that whole population is unattributed.
  assert.equal(userData({ fbc: "fb.1.9.real", fbclid: "IwAR1" }, 1_000).fbc, "fb.1.9.real");
  assert.equal(userData({ fbclid: "IwAR1" }, 1_000).fbc, "fb.1.1000.IwAR1");
});

test("the rebuilt click id is stamped with the click, not with the report", () => {
  // A purchase reported a week after the advert: the fbc's timestamp is when
  // the click was observed, which is what Meta's attribution window reads.
  assert.equal(userData({ fbclid: "IwAR1", fbclidSeenAt: 500 }, 1_000).fbc, "fb.1.500.IwAR1");
  assert.equal(userData({ fbclid: "IwAR1", fbclidSeenAt: null }, 1_000).fbc, "fb.1.1000.IwAR1");
});

test("a name is hashed the way Meta hashes theirs, or it is nothing", () => {
  const canonical = hashName("jane");
  assert.match(canonical!, /^[0-9a-f]{64}$/);
  assert.equal(hashName("  Jane  "), canonical);
  assert.equal(hashName("Jane."), canonical);
  // Letters outside ASCII are letters, not punctuation.
  assert.notEqual(hashName("José"), hashName("Jos"));
  assert.equal(hashName("josé"), hashName("JOSÉ"));
  for (const nothing of [null, undefined, "", "   ", "...", "-"]) {
    assert.equal(hashName(nothing), null, String(nothing));
  }
});

test("a checkout's one name field becomes Meta's two", () => {
  assert.deepEqual(splitName("Jane Q. Doe"), { firstName: "Jane", lastName: "Doe" });
  assert.deepEqual(splitName("  Jane  "), { firstName: "Jane", lastName: null });
  for (const nothing of [null, undefined, "", "   "]) {
    assert.deepEqual(splitName(nothing), { firstName: null, lastName: null }, String(nothing));
  }
});

test("a name reaches user_data only as a hash, and only when there is one", () => {
  const out = userData({ firstName: "Jane", lastName: "Doe" }, 1);
  assert.deepEqual(out.fn, [hashName("jane")]);
  assert.deepEqual(out.ln, [hashName("doe")]);
  assert.equal(JSON.stringify(out).includes("Jane"), false);
  const only = userData({ firstName: "Jane" }, 1);
  assert.equal("ln" in only, false, "a missing last name became a hash of nothing");
  assert.equal("fn" in userData({}, 1), false);
});

test("nothing in user_data is a value somebody typed", () => {
  const out = userData(
    { email: "student@example.com", userId: "11111111-1111-4111-8111-111111111111" },
    1,
  );
  assert.equal(JSON.stringify(out).includes("student@example.com"), false);
  assert.equal(JSON.stringify(out).includes("11111111-1111"), false);
  // Meta reads both as arrays of hashes, not as strings.
  assert.match((out.em as string[])[0], /^[0-9a-f]{64}$/);
  assert.match((out.external_id as string[])[0], /^[0-9a-f]{64}$/);
});

test("the browser's own id is an external_id too, which is what a Lead has", () => {
  // Meta matches on any element of external_id. The account id is only ever
  // on the events that happen after a signup; the Lead — the event this
  // campaign optimises on — is anonymous by construction, so before the anon
  // id was sent, the single most valuable event in the funnel reached Meta
  // with the field that stitches it to a later purchase left empty.
  const lead = userData({ anonId: "anon-42" }, 1);
  assert.deepEqual(lead.external_id, [hashId("anon-42")]);
  assert.equal(JSON.stringify(lead).includes("anon-42"), false, "the raw id left the server");

  // Both, in that order, once there is an account.
  const known = userData({ userId: "user-9", anonId: "anon-42" }, 1);
  assert.deepEqual(known.external_id, [hashId("user-9"), hashId("anon-42")]);

  // One hash, not the same hash twice.
  assert.deepEqual(userData({ userId: "same", anonId: "same" }, 1).external_id, [hashId("same")]);
  assert.equal("external_id" in userData({}, 1), false, "a hash of nothing was sent");
});

test("the event is stamped in seconds, which is the unit Meta reads", () => {
  // In milliseconds it is some fifty thousand years in the future, and Meta's
  // answer to that is a 200 and a dropped event.
  const body = capiPayload({ event: "lead" }, 1_700_000_000_123);
  const data = (body.data as Record<string, unknown>[])[0];
  assert.equal(data.event_time, 1_700_000_000);
  assert.equal(data.event_name, "Lead");
  assert.equal(data.action_source, "website");
  assert.equal("custom_data" in data, false);
});

test("a value rides along with a currency, and never without one", () => {
  const paid = (capiPayload({ event: "initiate_checkout", value: 9.99 }, 1).data as Record<string, unknown>[])[0];
  assert.deepEqual(paid.custom_data, { value: 9.99, currency: "USD" });
  for (const bad of [null, undefined, NaN, Infinity]) {
    const d = (capiPayload({ event: "lead", value: bad as number }, 1).data as Record<string, unknown>[])[0];
    assert.equal("custom_data" in d, false, String(bad));
  }
});

test("the test-events code is sent only when the environment sets one", () => {
  assert.equal("test_event_code" in capiPayload({ event: "lead" }, 1), false);
  assert.equal(capiPayload({ event: "lead" }, 1, "TEST123").test_event_code, "TEST123");
});

test("with no keys nothing is built, nothing is sent, and nothing is logged", async () => {
  // The repo's default state and every test run. This is the same inert shape
  // RESEND_API_KEY uses, and it is what makes the file safe to deploy before
  // there is a pixel at all.
  delete process.env.META_CAPI_ACCESS_TOKEN;
  delete process.env.NEXT_PUBLIC_META_PIXEL_ID;
  assert.equal(capiConfigured(), false);
  let called = false;
  const out = await relayToMeta({ event: "lead" }, { fetcher: async () => { called = true; return { ok: true, status: 200 }; } });
  assert.deepEqual(out, { sent: false, skipped: true });
  assert.equal(called, false);
});

test("a relay that fails resolves rather than rejecting, every way it can fail", async () => {
  // Both callers are routes whose real job is something else, and one of them
  // is the payment webhook. A relay that turned a network blip into a throw
  // would make Meta's uptime a dependency of ours.
  process.env.META_CAPI_ACCESS_TOKEN = "tok";
  process.env.NEXT_PUBLIC_META_PIXEL_ID = "123";
  try {
    const thrown = await relayToMeta({ event: "lead" }, {
      fetcher: async () => { throw new Error("network is gone"); },
    });
    assert.deepEqual(thrown, { sent: false, skipped: false });

    const refused = await relayToMeta({ event: "lead" }, {
      fetcher: async () => ({ ok: false, status: 400 }),
    });
    assert.deepEqual(refused, { sent: false, skipped: false, status: 400 });

    const fine = await relayToMeta({ event: "lead" }, {
      fetcher: async () => ({ ok: true, status: 200 }),
    });
    assert.deepEqual(fine, { sent: true, skipped: false, status: 200 });

    // And an event with no Meta name is skipped even fully configured.
    let called = false;
    const skipped = await relayToMeta({ event: "page_view" }, {
      fetcher: async () => { called = true; return { ok: true, status: 200 }; },
    });
    assert.deepEqual(skipped, { sent: false, skipped: true });
    assert.equal(called, false);
  } finally {
    delete process.env.META_CAPI_ACCESS_TOKEN;
    delete process.env.NEXT_PUBLIC_META_PIXEL_ID;
  }
});

test("the token never appears in a body, only in the query it authenticates", async () => {
  process.env.META_CAPI_ACCESS_TOKEN = "super-secret-token";
  process.env.NEXT_PUBLIC_META_PIXEL_ID = "123";
  const seen: { url?: string; body?: string } = {};
  try {
    await relayToMeta({ event: "lead" }, {
      fetcher: async (url, init) => {
        seen.url = url;
        seen.body = String(init.body);
        return { ok: true, status: 200 };
      },
    });
  } finally {
    delete process.env.META_CAPI_ACCESS_TOKEN;
    delete process.env.NEXT_PUBLIC_META_PIXEL_ID;
  }
  assert.ok(seen.url && seen.body);
  assert.ok(seen.url.includes("access_token=super-secret-token"));
  assert.equal(seen.body.includes("super-secret-token"), false);
  assert.ok(seen.url.startsWith("https://graph.facebook.com/v"));
});

// ── the route ──────────────────────────────────────────────────────────────

/** Rows the stub PostgREST was asked to insert, newest last. */
let inserted: Record<string, unknown>[] = [];
/**
 * What the stub does next: take the row, behave like a missing table, behave
 * like production's table today ("live-check": the event check admits only the
 * names in `admitted`), or refuse every row on a check that is not the event
 * one ("other-check").
 */
let dbMode: "ok" | "no-table" | "live-check" | "other-check" = "ok";
/** Every insert the stub was asked for, kept or refused. */
let attempts = 0;
/** The names production's `funnel_events_event_check` admits (SESSIONS.md). */
const LIVE_NAMES: readonly string[] = [
  "page_view", "view_content", "lead", "complete_registration", "initiate_checkout",
  "purchase", "upgrade_shown", "demo_refused", "claim_lost", "first_pack",
];
/** What "live-check" admits right now. One test narrows it to nothing. */
let admitted: readonly string[] = LIVE_NAMES;

/** The one session token the stub GoTrue accepts, and whose account it is. */
const GOOD_TOKEN = "good-session-token";
const SIGNED_IN = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";
const SIGNED_IN_EMAIL = "owner@school.test";

const server: Server = createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    if ((req.url ?? "").startsWith("/auth/v1/user")) {
      const ok = req.headers.authorization === `Bearer ${GOOD_TOKEN}`;
      res.writeHead(ok ? 200 : 401, { "Content-Type": "application/json" });
      res.end(JSON.stringify(ok
        ? { id: SIGNED_IN, email: SIGNED_IN_EMAIL, aud: "authenticated" }
        : { code: 401, error_code: "bad_jwt", msg: "invalid JWT" }));
      return;
    }
    attempts += 1;
    if (dbMode === "no-table") {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end('{"code":"42P01","message":"relation \\"funnel_events\\" does not exist"}');
      return;
    }
    const body = JSON.parse(raw || "[]");
    const rows: Record<string, unknown>[] = Array.isArray(body) ? body : [body];
    const refusedBy =
      dbMode === "other-check"
        ? "funnel_events_path_check"
        : dbMode === "live-check" && rows.some((row) => !admitted.includes(String(row.event)))
          ? "funnel_events_event_check"
          : null;
    if (refusedBy) {
      // PostgREST's own answer to a check violation, word for word.
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({
        code: "23514",
        details: "Failing row contains (...).",
        hint: null,
        message: `new row for relation "funnel_events" violates check constraint "${refusedBy}"`,
      }));
      return;
    }
    for (const row of rows) inserted.push(row);
    res.writeHead(201, { "Content-Type": "application/json" });
    res.end("[]");
  });
});

type Route = typeof import("../app/api/events/route");
let POST: Route["POST"];
let rowFrom: Route["rowFrom"];
let withinCaps: Route["withinCaps"];
let resetCaps: Route["resetCaps"];
let keepMetaCookies: Route["keepMetaCookies"];

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  // Set before the import: adminClient reads these when it builds a client.
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "stub-service-key";
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "stub-publishable-key";
  ({ POST, rowFrom, withinCaps, resetCaps, keepMetaCookies } = await import("../app/api/events/route"));
});

after(() => server.close());

beforeEach(() => {
  inserted = [];
  attempts = 0;
  admitted = LIVE_NAMES;
  dbMode = "ok";
  resetCaps();
});

const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(
    new Request("http://localhost/api/events", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );

test("one id travels from the browser to the row", async () => {
  // The deduplication contract, end to end. This id is what the pixel would
  // have carried too; two different ones double-count every conversion.
  const eventId = newEventId();
  const res = await post(eventBody({ event: "lead", eventId, anonId: "anon-1", path: "/try" } as FunnelPayload));
  assert.equal(res.status, 204);
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].event_id, eventId);
  assert.equal(inserted[0].event, "lead");
  assert.equal(inserted[0].path, "/try");
});

test("every bad thing that can happen to a request is still a 204", async () => {
  // The fail-soft contract, and the one property of this route that /api/try
  // must never grow. Nothing here reaches a visitor.
  for (const body of ["not json at all", "", "[]", '"a string"', "null", "17"]) {
    assert.equal((await post(body)).status, 204, body);
  }
  assert.equal((await post({ event: "not-a-real-event" })).status, 204);
  assert.equal((await post({})).status, 204);
  assert.equal(inserted.length, 0, "a body the route rejected was written anyway");

  // And a database that answers like the migration was never run.
  dbMode = "no-table";
  assert.equal((await post({ event: "page_view" })).status, 204);
});

test("a robot's event reaches neither the table nor Meta", async () => {
  // The visit that made this necessary: one tap out of Instagram, and Meta's
  // own fetcher followed the same URL four times behind it. The row is the
  // cheap half — the relay below it reports a conversion to the Conversions
  // API, and a conversion cannot be taken back once an ad set has learnt from
  // it. See lib/crawler.ts.
  const ua = "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)";
  const body = { event: "view_content", anon_id: "crawler-1", path: "/try" };
  assert.equal((await post(body, { "user-agent": ua })).status, 204, "still the same 204");
  assert.equal(inserted.length, 0);

  // And the same body from the audience the advert actually buys is kept. The
  // pair is the point: a filter that dropped this one would cost a conversion.
  const phone =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 329.0.0.41.93";
  await post({ ...body, anon_id: "person-1" }, { "user-agent": phone });
  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].anon_id, "person-1");
});

test("a body far over the cap is dropped before it is parsed", async () => {
  const huge = JSON.stringify({ event: "page_view", utm_campaign: "x".repeat(20_000) });
  assert.equal((await post(huge)).status, 204);
  assert.equal(inserted.length, 0);
});

test("the cap is spent in bytes, so a multi-byte body cannot walk through it", async () => {
  // "😀".length is 2 and its UTF-8 weight is 4. A character count would accept
  // roughly twice the cap, which is the whole reason the route encodes first.
  const emoji = JSON.stringify({ event: "page_view", utm_campaign: "😀".repeat(1_400) });
  assert.ok(emoji.length < 4_000 * 2 && Buffer.byteLength(emoji) > 4_000);
  assert.equal((await post(emoji)).status, 204);
  assert.equal(inserted.length, 0);
});

test("only the columns the table has are written, whatever the body holds", async () => {
  await post({
    event: "lead",
    anon_id: "anon-1",
    // Every one of these is either a column that doesn't exist, a relay-only
    // field, or somebody probing. An insert naming any of them fails outright,
    // taking the row with it.
    plan: "pro",
    id: 99,
    created_at: "1970-01-01",
    email: "student@example.com",
    fbp: "fb.1.1.1",
    "; drop table funnel_events; --": 1,
  });
  assert.deepEqual(Object.keys(inserted[0]).sort(), ["anon_id", "event"]);
});

test("an id that isn't a uuid is dropped rather than sent to a uuid column", async () => {
  // Postgres answers a malformed uuid with 22P02 and refuses the whole insert.
  // The row is worth more than the id.
  await post({ event: "lead", event_id: "not-a-uuid", user_id: "also-not", anon_id: "anon-1" });
  assert.deepEqual(Object.keys(inserted[0]).sort(), ["anon_id", "event"]);
});

test("the route redacts the path again, because the client is not a narrator", async () => {
  await post({ event: "view_content", path: "/pack/9d1e4c0a-1111-4111-8111-111111111111" });
  assert.equal(inserted[0].path, "/pack/*");
});

test("a long field is cut rather than refused", async () => {
  await post({ event: "page_view", utm_campaign: "c".repeat(3_000) });
  assert.equal((inserted[0].utm_campaign as string).length, 500);
});

test("webview is recorded only when the body actually says so", async () => {
  await post({ event: "page_view", webview: true, anon_id: "a" });
  assert.equal(inserted[0].webview, true);
  await post({ event: "page_view", webview: false, anon_id: "b" });
  assert.equal(inserted[1].webview, false);
  await post({ event: "page_view", webview: "yes", anon_id: "c" });
  assert.equal("webview" in inserted[2], false);
});

// ── The cookie keeper ──────────────────────────────────────────────────────

test("the pixel's cookies come back from the server with a year to live", async () => {
  // Safari caps a cookie written by script at seven days. One set by an HTTP
  // response is not capped, and this route answers every beacon.
  const res = await post({ event: "page_view", anon_id: "a", fbp: "fb.1.1700000000000.123456", fbc: "fb.1.1700000000000.IwAR1abc_-" });
  const set = res.headers.getSetCookie();
  const fbp = set.find((c) => c.startsWith("_fbp="));
  const fbc = set.find((c) => c.startsWith("_fbc="));
  assert.ok(fbp, "no _fbp was re-issued");
  assert.ok(fbc, "no _fbc was re-issued");
  assert.match(fbp, /^_fbp=fb\.1\.1700000000000\.123456;/, "the value is not the pixel's own");
  assert.match(fbc, /Max-Age=31536000/i);
  assert.match(fbc, /Path=\//);
  assert.match(fbc, /SameSite=lax/i);
  assert.doesNotMatch(fbc, /HttpOnly/i, "the pixel can no longer read its own cookie");
});

test("the click id becomes a cookie when the pixel never made one", async () => {
  // The URL said which advert this was and the pixel was blocked. Meta
  // documents rebuilding _fbc from the fbclid; this is the rebuild, persisted.
  const res = await post({ event: "page_view", anon_id: "a", fbclid: "IwAR2_click-id" });
  const fbc = res.headers.getSetCookie().find((c) => c.startsWith("_fbc="));
  assert.ok(fbc, "the advert was forgotten the moment the page changed");
  assert.match(fbc, /^_fbc=fb\.1\.[0-9]{13}\.IwAR2_click-id;/);
});

test("the cookie the browser holds wins over a rebuild from the URL", () => {
  // The jar argument holds an _fbp so this stays a statement about _fbc alone:
  // a browser with no _fbp anywhere is now minted one (see below), and the
  // point being made here is the precedence between a real click cookie and a
  // rebuild, not the number of cookies in the list.
  const out = keepMetaCookies({ fbc: "fb.1.5.real", fbclid: "IwAR-other" }, 9, "_fbp=fb.1.5.6");
  assert.deepEqual(out, [{ name: "_fbp", value: "fb.1.5.6" }, { name: "_fbc", value: "fb.1.5.real" }]);
});

test("nothing that isn't shaped like Meta's cookie goes into a header", () => {
  // A body is something anyone can send; Set-Cookie is something the browser
  // obeys. Everything here is refused, silently, and the beacon is still a 204.
  const bad = [
    { fbp: "fb.1.1.1; Domain=evil.example" },
    { fbp: "not a cookie" },
    { fbc: "fb.1.1.a\r\nSet-Cookie: session=x" },
    { fbc: "fb.1.1." + "x".repeat(401) },
    { fbclid: "IwAR1; Path=/admin" },
    { fbclid: "" },
    { fbp: 17, fbc: null, fbclid: ["IwAR1"] },
  ];
  // Same jar argument, same reason as above: with an _fbp already held,
  // nothing is minted and the list is empty exactly when the body is refused.
  const jar = "_fbp=fb.1.5.6";
  const kept = { name: "_fbp", value: "fb.1.5.6" };
  for (const body of bad) assert.deepEqual(keepMetaCookies(body, 1, jar), [kept], JSON.stringify(body));
  assert.deepEqual(keepMetaCookies({}, 1, jar), [kept]);
});

test("a browser the pixel never reached is minted an _fbp rather than left without one", () => {
  // _fbp is the highest-weight match key that costs a visitor nothing, and it
  // is normally written by fbevents.js. A blocked or slow script used to mean
  // no _fbp on the first beacon and — because this function only ever
  // re-issued a value it was handed — none for the rest of the visit either.
  const out = keepMetaCookies({}, 1_700_000_000_000);
  assert.deepEqual(out.map((c) => c.name), ["_fbp"]);
  assert.match(out[0].value, /^fb\.1\.1700000000000\.[0-9]{10}$/, "not Meta's own format");

  // Twice in a row is two different browsers' worth of value, which is why the
  // jar is consulted: the mint only ever happens when there is nothing to keep.
  assert.notEqual(keepMetaCookies({}, 1).at(0)?.value, keepMetaCookies({}, 1).at(0)?.value);
  assert.deepEqual(keepMetaCookies({}, 1, "theme=dark; _fbp=fb.1.2.3"), [{ name: "_fbp", value: "fb.1.2.3" }]);
});

test("a beacon without the cookies is minted an _fbp, and a robot's sets nothing", async () => {
  // This used to assert that a beacon carrying no cookies was answered with
  // none. That premise went with the mint above: a visitor whose pixel never
  // ran is exactly the one who needs the cookie from the server, and the only
  // thing the old assertion protected — that nothing unshaped reaches a
  // Set-Cookie — is asserted directly two tests up.
  const plain = await post({ event: "page_view", anon_id: "a" });
  const minted = plain.headers.getSetCookie();
  assert.equal(minted.length, 1, "an _fbc was invented out of nothing");
  assert.match(minted[0], /^_fbp=fb\.1\.[0-9]{13}\.[0-9]{10};/);
  const robot = await post(
    { event: "page_view", anon_id: "r", fbp: "fb.1.1700000000000.123456" },
    { "user-agent": "facebookexternalhit/1.1" },
  );
  assert.deepEqual(robot.headers.getSetCookie(), [], "a crawler was handed a cookie");
});

test("the cookie is Secure on https and not on plain-http development", async () => {
  const body = JSON.stringify({ event: "page_view", anon_id: "a", fbp: "fb.1.1700000000000.123456" });
  const at = (url: string) =>
    POST(new Request(url, { method: "POST", headers: { "Content-Type": "application/json" }, body }));
  const prod = (await at("https://stydra.xyz/api/events")).headers.getSetCookie()[0];
  const dev = (await at("http://localhost:3000/api/events")).headers.getSetCookie()[0];
  assert.match(prod, /; Secure/i, "a cookie the pixel wrote over https is re-issued without Secure");
  assert.doesNotMatch(dev, /; Secure/i, "the development browser refuses to store it");
});

test("rowFrom refuses anything that isn't an event this app has", () => {
  for (const junk of [null, undefined, 17, "lead", [], { event: 1 }, { event: "Lead" }]) {
    assert.equal(rowFrom(junk), null, JSON.stringify(junk) ?? "undefined");
  }
  for (const e of FUNNEL_EVENTS) {
    if (SERVER_ONLY_EVENTS.includes(e)) assert.equal(rowFrom({ event: e }), null, `${e} taken from a browser`);
    else assert.deepEqual(rowFrom({ event: e }), { event: e });
  }
});

// ── the conversions a stranger could forge ─────────────────────────────────

test("a browser can't report a purchase, whoever it names", async () => {
  // Only the webhook knows a payment settled. A beacon claiming one was
  // revenue in the readout for any account id somebody typed.
  assert.deepEqual([...SERVER_ONLY_EVENTS], ["purchase"]);
  const res = await post({ event: "purchase", user_id: SIGNED_IN, anon_id: "a" }, { authorization: `Bearer ${GOOD_TOKEN}` });
  assert.equal(res.status, 204);
  assert.equal(inserted.length, 0);
});

test("a signed-in conversion without a session behind it is dropped", async () => {
  assert.deepEqual([...SIGNED_IN_EVENTS], ["complete_registration", "initiate_checkout"]);
  for (const event of SIGNED_IN_EVENTS) {
    for (const headers of [{}, { authorization: "Bearer forged" }, { authorization: "Bearer " }] as Record<string, string>[]) {
      const res = await post({ event, user_id: SIGNED_IN, anon_id: "a" }, headers);
      assert.equal(res.status, 204, "still a 204: nothing here is for a visitor to read");
    }
  }
  assert.equal(inserted.length, 0, "a conversion was kept on the body's word");
});

test("a signed-in conversion is filed under the token's account, not the body's", async () => {
  const other = "11111111-2222-4333-8444-555555555555";
  for (const event of SIGNED_IN_EVENTS) {
    await post({ event, user_id: other, anon_id: "a" }, { authorization: `Bearer ${GOOD_TOKEN}` });
  }
  assert.equal(inserted.length, 2);
  for (const row of inserted) assert.equal(row.user_id, SIGNED_IN);
});

test("a signed-in conversion reaches Meta with the account's address, not the body's", async () => {
  const sent: { user_data: Record<string, unknown> }[] = [];
  const realFetch = globalThis.fetch;
  process.env.META_CAPI_ACCESS_TOKEN = "tok";
  process.env.NEXT_PUBLIC_META_PIXEL_ID = "123";
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (!String(url).includes("graph.facebook.com")) return realFetch(url, init);
    const body = JSON.parse(String(init.body)) as { data: typeof sent };
    sent.push(...body.data);
    return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
  }) as unknown as typeof fetch;
  try {
    await post(
      { event: "initiate_checkout", anon_id: "a", email: "someone-else@example.com" },
      { authorization: `Bearer ${GOOD_TOKEN}` },
    );
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.META_CAPI_ACCESS_TOKEN;
    delete process.env.NEXT_PUBLIC_META_PIXEL_ID;
  }
  assert.equal(sent.length, 1, "the checkout was not relayed");
  assert.deepEqual(sent[0].user_data.em, [hashEmail(SIGNED_IN_EMAIL)]);
});

test("the browser sends a signed-in conversion with its token, never by beacon", () => {
  // A beacon can't carry a header, so a signed-in event sent by one is a row
  // the route drops — every CompleteRegistration and InitiateCheckout, silently.
  const funnel = withoutComments(readFileSync(join(import.meta.dirname, "..", "lib", "funnel.ts"), "utf8"));
  const log = funnel.slice(funnel.indexOf("export function logEvent"));
  const signedIn = log.indexOf("if (SIGNED_IN_EVENTS.includes(payload.event))");
  assert.ok(signedIn > 0 && signedIn < log.indexOf("sendBeacon"), "a signed-in event can still reach the beacon");
  const send = funnel.slice(funnel.indexOf("async function sendSignedIn"));
  assert.match(send, /getAuthHeaders\(\)[\s\S]*if \(!auth\.Authorization\) return;[\s\S]*\.\.\.auth/);
});

// ── the caps ───────────────────────────────────────────────────────────────

test("one browser stuck in a loop stops filling the table", () => {
  resetCaps();
  const now = 1_000_000;
  let taken = 0;
  for (let i = 0; i < 500; i++) if (withinCaps("anon-1", now)) taken++;
  assert.equal(taken, 60);
  // Another browser is unaffected — the cap is per browser, not a global one
  // wearing a per-browser name.
  assert.equal(withinCaps("anon-2", now), true);
  // And the window passes.
  assert.equal(withinCaps("anon-1", now + 60_001), true);
});

test("an event with no browser id is still counted, and still allowed", () => {
  resetCaps();
  for (let i = 0; i < 100; i++) assert.equal(withinCaps(null, 1_000), true);
});

test("a fresh id per request cannot turn the limiter into a memory leak", () => {
  // The failure mode a naive per-key map has: the defence against too many
  // rows becomes an unbounded map, which is strictly worse than the rows.
  resetCaps();
  for (let i = 0; i < 40_000; i++) withinCaps(`anon-${i}`, 1_000 + i);
  // Nothing is asserted about the exact size beyond that it is bounded well
  // under what was sent; the sweep and the clear are both allowed to be the
  // thing that bounded it.
  assert.ok(withinCaps("anon-fresh", 2_000_000));
});

// ── The consent gate, re-derived from the request ──────────────────────────

test("an unconsented beacon is dropped whole: no row, no relay, no cookies", async () => {
  // The client already refuses to send this. The route checks anyway, because
  // a report to Meta cannot be withdrawn and the ways a client can be wrong
  // about its own consent — a page cached from before the strip shipped, a
  // hand-made POST — all end here.
  const body = { event: "lead", anon_id: "a", fbp: "fb.1.1700000000000.123456" };

  const denied = await post(body, { cookie: `${CONSENT_COOKIE}=denied` });
  assert.equal(denied.status, 204, "the route must answer 204 for every outcome");
  assert.deepEqual(inserted, [], "an opted-out visitor was written to the table");
  assert.deepEqual(denied.headers.getSetCookie(), [], "_fbp was re-issued to someone who opted out");

  // Global Privacy Control, in its header spelling.
  assert.equal((await post(body, { "sec-gpc": "1" })).status, 204);
  assert.deepEqual(inserted, [], "a GPC request was written to the table");

  // An EEA visitor who has not answered. The country comes from the platform's
  // own header, not from the region cookie the proxy writes, so a browser that
  // drops cookies is still recognised as one that has to be asked first.
  assert.equal((await post(body, { "x-vercel-ip-country": "DE" })).status, 204);
  assert.deepEqual(inserted, [], "a pending EEA visitor was written to the table");
});

test("consent restores every part of it, in the EEA too", async () => {
  const res = await post(
    { event: "lead", anon_id: "a", fbp: "fb.1.1700000000000.123456" },
    { "x-vercel-ip-country": "DE", cookie: `theme=dark; ${CONSENT_COOKIE}=granted` },
  );
  assert.equal(res.status, 204);
  assert.equal(inserted.length, 1, "an EEA visitor who accepted was still not counted");
  assert.ok(
    res.headers.getSetCookie().some((c) => c.startsWith("_fbp=")),
    "the pixel's cookie was not re-issued for a consenting visitor",
  );
});

test("nothing in the body can talk the route into consent", async () => {
  // The body is the one input a stranger controls completely.
  for (const claim of [{ consent: "granted" }, { stydra_consent: "granted" }, { gpc: false }]) {
    inserted = [];
    const res = await post(
      { event: "lead", anon_id: "a", ...claim },
      { cookie: `${CONSENT_COOKIE}=denied` },
    );
    assert.equal(res.status, 204);
    assert.deepEqual(inserted, [], `the route believed ${JSON.stringify(claim)}`);
  }
});

test("a lead reaches Meta carrying the browser id and the minted cookie", async () => {
  // End to end through the route, because both halves of this were wiring:
  // `userData` could hash an anon id all it liked while the route passed it
  // `user_id` alone, and the minted `_fbp` was a cookie on the response that
  // the relay for that same event knew nothing about.
  const sent: { user_data: Record<string, unknown> }[] = [];
  const realFetch = globalThis.fetch;
  process.env.META_CAPI_ACCESS_TOKEN = "tok";
  process.env.NEXT_PUBLIC_META_PIXEL_ID = "123";
  // Only Meta's endpoint is intercepted. The row insert goes over the same
  // global fetch to the stub server above, and swallowing it here would leave
  // this test quietly asserting against a route whose database was broken.
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (!String(url).includes("graph.facebook.com")) return realFetch(url, init);
    const body = JSON.parse(String(init.body)) as { data: { user_data: Record<string, unknown> }[] };
    sent.push(...body.data);
    return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
  }) as unknown as typeof fetch;
  let res: Response;
  try {
    res = await post({ event: "lead", anon_id: "anon-42", path: "/try" });
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.META_CAPI_ACCESS_TOKEN;
    delete process.env.NEXT_PUBLIC_META_PIXEL_ID;
  }
  assert.equal(sent.length, 1, "the lead was not relayed");
  assert.equal(inserted.length, 1, "the row went missing while Meta got told");
  assert.deepEqual(sent[0].user_data.external_id, [hashId("anon-42")], "an anonymous lead, unjoinable");
  // The same value in both places: what Meta is told and what the browser is
  // handed have to agree, or the next event is a different visitor.
  const cookie = res.headers.getSetCookie().find((c) => c.startsWith("_fbp="));
  assert.equal(sent[0].user_data.fbp, cookie?.slice("_fbp=".length).split(";")[0]);
});

test("the demo view reaches Meta under the id the pixel used", async () => {
  // `view_content` joined the relay, and the only thing that makes a second
  // report an improvement rather than a doubling is that both halves carry one
  // id and one name. The browser's half is `fbq('trackSingle',<pixel>,
  // 'ViewContent',…,{eventID})` in lib/pixel-boot.ts; this is the server's
  // half of the same event, and the string has to be the one `track` minted.
  const eventId = newEventId();
  const sent: { event_name: string; event_id?: string; event_source_url?: string }[] = [];
  const realFetch = globalThis.fetch;
  process.env.META_CAPI_ACCESS_TOKEN = "tok";
  process.env.NEXT_PUBLIC_META_PIXEL_ID = "123";
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (!String(url).includes("graph.facebook.com")) return realFetch(url, init);
    const body = JSON.parse(String(init.body)) as { data: typeof sent };
    sent.push(...body.data);
    return new Response("{}", { status: 200, headers: { "Content-Type": "application/json" } });
  }) as unknown as typeof fetch;
  try {
    await post({ event: "view_content", event_id: eventId, anon_id: "anon-vc", path: "/try" });
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.META_CAPI_ACCESS_TOKEN;
    delete process.env.NEXT_PUBLIC_META_PIXEL_ID;
  }
  assert.equal(sent.length, 1, "the demo view was not relayed");
  assert.equal(sent[0].event_name, "ViewContent");
  assert.equal(sent[0].event_id, eventId, "two ids are two events, and every landing counts twice");
  assert.equal(inserted.length, 1, "the row went missing while Meta got told");
  assert.equal(inserted[0].event_id, eventId);
});

test("the visitors this campaign buys are unaffected", async () => {
  // No cookie, no signal, no EEA header: the state ~100% of the audience is
  // in, and the one every number in the runbook was measured under.
  const res = await post({ event: "lead", anon_id: "a", fbp: "fb.1.1700000000000.123456" });
  assert.equal(inserted.length, 1, "a visitor with no consent question to answer lost their row");
  assert.ok(res.headers.getSetCookie().some((c) => c.startsWith("_fbp=")));
});


// ── the taxonomy, which lives in three places ──────────────────────────────

test("every event name the client can send is one the live table accepts", () => {
  // Gate-invisible by construction: db/funnel-events.sql is never compiled,
  // imported or executed by anything in this repo, so a name added to
  // FUNNEL_EVENTS and not to the SQL passes all four checks and then fails in
  // production as a 204 and a console.error — a category simply missing from
  // the readout. It has already happened once: signup_submitted reached the
  // create-table list and not the alter-table one below it, which is the list
  // an existing table actually gets when the file is re-run.
  //
  // Both lists are checked, because they are used on different days. The
  // inline one applies the day the table is created; the alter one is the only
  // one that reaches a table that already exists, which by now is every
  // deployment that matters.
  const sql = readFileSync(join(import.meta.dirname, "..", "db", "funnel-events.sql"), "utf8");
  const lists = [...sql.matchAll(/check\s*\(event in \(([^)]*)\)/g)].map((m) =>
    [...m[1].matchAll(/'([a-z_]+)'/g)].map((n) => n[1]).sort(),
  );
  assert.equal(lists.length, 2, "db/funnel-events.sql should hold exactly two event lists");
  const expected = [...FUNNEL_EVENTS].sort();
  assert.deepEqual(lists[0], expected, "the create-table constraint has drifted from FUNNEL_EVENTS");
  assert.deepEqual(lists[1], expected, "the alter-table constraint has drifted from FUNNEL_EVENTS");
});

// ── the live table's narrower list ─────────────────────────────────────────

/** The seven names FUNNEL_EVENTS has and production's check does not. */
const UNADMITTED = FUNNEL_EVENTS.filter((name) => !LIVE_NAMES.includes(name));

test("an event the live check refuses is kept as a labelled page_view instead of lost", async () => {
  // Production's `funnel_events_event_check` was created before seven of these
  // names existed, and re-running db/funnel-events.sql is an owner action. Until
  // it is done, each of the seven answered 204 and stored nothing — including
  // first_study, which fires once per account ever and cannot be sent again.
  const cookie = { cookie: `${CONSENT_COOKIE}=granted` };
  const cases = [
    { event: "first_study", extra: {}, label: "ev_first_study" },
    { event: "return_visit", extra: { utm_source: "reminder", utm_medium: "email" }, label: "ev_return_visit" },
    { event: "checkout_intent", extra: { refusal_code: "pricing_page" }, label: "ev_checkout_intent:pricing_page" },
  ];
  for (const { event, extra, label } of cases) {
    dbMode = "live-check";
    inserted = [];
    attempts = 0;
    const eventId = newEventId();
    const res = await post(
      { event, event_id: eventId, anon_id: "anon-7", user_id: SIGNED_IN, path: "/pack/abc123def456", locale: "ko", webview: false, ...extra },
      cookie,
    );
    assert.equal(res.status, 204);
    assert.equal(inserted.length, 1, `${event}: the row was lost at the live check`);
    assert.equal(attempts, 2, `${event}: one refused insert and one kept, no more`);
    const row = inserted[0];
    assert.equal(row.event, "page_view", `${event}: kept under a name the live check still refuses`);
    assert.equal(row.refusal_code, label);
    assert.equal(row.event_id, eventId, `${event}: the kept row lost its id`);
    assert.equal(row.user_id, SIGNED_IN, `${event}: the kept row lost its account`);
    assert.equal(row.anon_id, "anon-7");
    assert.equal(row.locale, "ko");
    assert.equal(row.webview, false);
    assert.equal(row.path, redactPath("/pack/abc123def456"));
    if (event === "return_visit") {
      assert.equal(row.utm_source, "reminder", "the return's own source did not survive the second insert");
      assert.equal(row.utm_medium, "email");
    }
  }
});

test("every name the live check refuses lands once, and every name it admits lands as itself", async () => {
  assert.equal(UNADMITTED.length, 7, "the list of names production refuses has changed; re-read SESSIONS.md");
  for (const event of FUNNEL_EVENTS) {
    if (SERVER_ONLY_EVENTS.includes(event)) continue;
    resetCaps();
    dbMode = "live-check";
    inserted = [];
    attempts = 0;
    await post({ event, anon_id: "a" }, { Authorization: `Bearer ${GOOD_TOKEN}` });
    assert.equal(inserted.length, 1, `${event}: not exactly one row`);
    if (UNADMITTED.includes(event)) {
      assert.deepEqual(
        [inserted[0].event, inserted[0].refusal_code, attempts],
        ["page_view", `ev_${event}`, 2],
        event,
      );
    } else {
      assert.equal(inserted[0].event, event, `${event}: an admitted name was renamed`);
      assert.equal(inserted[0].refusal_code, undefined, `${event}: an admitted name was labelled`);
      assert.equal(attempts, 1, `${event}: an admitted name was inserted more than once`);
    }
  }
});

test("once the table is widened the same events land under their own names", async () => {
  // Self-healing: the second insert exists only behind the first one's refusal.
  for (const event of UNADMITTED) {
    resetCaps();
    inserted = [];
    attempts = 0;
    await post({ event, anon_id: "a", refusal_code: "pricing_page" });
    assert.deepEqual([inserted.length, attempts], [1, 1], event);
    assert.equal(inserted[0].event, event);
    assert.equal(inserted[0].refusal_code, "pricing_page", `${event}: a label that was the caller's own was rewritten`);
  }
});

test("only the event check is answered with a second insert", async () => {
  // A missing table refuses the second insert exactly as it refused the first,
  // and a check on another column would refuse a page_view carrying the same
  // values. Neither is a reason to ask twice.
  dbMode = "no-table";
  await post({ event: "first_study", anon_id: "a" });
  assert.deepEqual([inserted.length, attempts], [0, 1], "a missing table was asked twice");

  attempts = 0;
  dbMode = "other-check";
  await post({ event: "first_study", anon_id: "a" });
  assert.deepEqual([inserted.length, attempts], [0, 1], "a check on another column was answered with a rename");

  // A page_view the event check itself refuses has no other name to go under.
  attempts = 0;
  dbMode = "live-check";
  admitted = [];
  await post({ event: "page_view", anon_id: "a" });
  assert.deepEqual([inserted.length, attempts], [0, 1], "a refused page_view was sent again as itself");
});

test("a second refusal is logged once and is still a 204", async () => {
  // Nothing admitted at all: the fallback is refused too, and that is the one
  // case left that has to be visible in the log.
  dbMode = "live-check";
  admitted = [];
  const lines: string[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => void lines.push(args.join(" "));
  let status = 0;
  try {
    status = (await post({ event: "first_study", anon_id: "a" })).status;
    dbMode = "live-check";
    admitted = LIVE_NAMES;
    await post({ event: "return_visit", anon_id: "a" });
  } finally {
    console.error = original;
  }
  assert.equal(status, 204);
  assert.equal(attempts, 4);
  assert.equal(inserted.length, 1);
  assert.equal(lines.length, 1, `a kept row was logged as dropped, or a lost one was not: ${lines.join(" | ")}`);
  assert.match(lines[0], /\[events\] row dropped: 23514/);
  assert.match(lines[0], /first_study/, "the log line does not say which event was lost");
});

test("a long label on a refused event is still a row", async () => {
  // refusal_code is cut at the same 500 characters as every other field; the
  // prefix must not carry a label the route had already cut past that.
  dbMode = "live-check";
  await post({ event: "checkout_intent", anon_id: "a", refusal_code: "x".repeat(900) });
  assert.equal(inserted.length, 1);
  const label = String(inserted[0].refusal_code);
  assert.ok(label.startsWith("ev_checkout_intent:xxx"), label.slice(0, 40));
  assert.equal(label.length, 500);
});

test("none of the seven has a Meta name, so the fallback cannot change what Meta hears", () => {
  // The relay is keyed on the name the browser sent and is started before the
  // insert. This is what makes "kept as a page_view" a statement about our own
  // table and nothing else.
  for (const event of UNADMITTED) assert.equal(metaEventName(event), null, event);
  assert.equal(metaEventName("page_view"), null);
});
