/**
 * The revenue event, which is the only one nobody's browser can report.
 *
 * A checkout opens in Lemon Squeezy's tab. Whether the card cleared is decided
 * there, and our JavaScript never finds out — the page the buyer returns to
 * knows only that they left, which is what `initiate_checkout` already says.
 * So the Purchase is sent from the webhook, and everything that makes it right
 * or wrong lives in this file:
 *
 *   - **Exactly once per subscription.** `subscription_updated` arrives every
 *     month. Counting it would tell Meta each subscriber bought twelve times a
 *     year, on the single metric the ad spend is judged by, with the error
 *     growing in proportion to how long people stay.
 *   - **Only when the plan was actually written.** A stale delivery, an
 *     unmatched checkout, a payload whose user_id isn't one — every one of
 *     them answers 200 and none of them is a sale.
 *   - **And never at the cost of the 200.** The webhook's real job is to tell
 *     Lemon Squeezy the payment has been applied. If reporting it to Meta can
 *     turn that into a 500, then a bad afternoon at graph.facebook.com becomes
 *     a redelivery loop against a plan that is already set.
 *
 * The last one is why this file runs the real handler rather than reading it.
 * Supabase is a local HTTP server standing in for PostgREST, Meta is a stub
 * that can be told to fail in each of the ways a network fails, and every
 * assertion is on the status the webhook actually returned.
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { purchaseEventId, metaCookies, reportsPurchase, checkoutUserAgent } from "../lib/purchase";
import { hashName } from "../lib/capi";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ROUTE = withoutComments(src("app/api/webhooks/lemonsqueezy/route.ts"));

const SECRET = "test-webhook-secret";
const USER = "33333333-3333-4333-8333-333333333333";
const SUBSCRIPTION = "sub_9001";

// ── The derived id ─────────────────────────────────────────────────────────

test("the same delivery always derives the same id", () => {
  // A random id would make a redelivery a second sale at Meta. This is the
  // only thing standing between them when our own watermark can't refuse it.
  const once = purchaseEventId(SUBSCRIPTION, "subscription_created");
  assert.equal(purchaseEventId(SUBSCRIPTION, "subscription_created"), once);
  assert.notEqual(purchaseEventId("sub_9002", "subscription_created"), once);
  assert.notEqual(purchaseEventId(SUBSCRIPTION, "subscription_updated"), once);
});

test("the derived id is a uuid, because the column is one", () => {
  // funnel_events.event_id is `uuid`. A hex digest fails the insert outright,
  // and the row is the copy we own.
  const id = purchaseEventId(SUBSCRIPTION, "subscription_created");
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("only the event that happens once reports a purchase", () => {
  assert.equal(reportsPurchase("subscription_created"), true);
  for (const event of [
    "subscription_updated",
    "subscription_plan_changed",
    "subscription_resumed",
    "subscription_unpaused",
    "subscription_expired",
    "order_created",
  ]) {
    assert.equal(reportsPurchase(event), false, `${event} would be counted as a sale`);
  }
});

test("custom data that isn't a short string isn't a cookie", () => {
  assert.deepEqual(metaCookies({ fbp: "fb.1.700.abc", fbc: "fb.1.700.xyz" }),
    { fbp: "fb.1.700.abc", fbc: "fb.1.700.xyz" });
  assert.deepEqual(metaCookies(undefined), { fbp: null, fbc: null });
  assert.deepEqual(metaCookies({ fbp: 42, fbc: { a: 1 } }), { fbp: null, fbc: null });
  assert.deepEqual(metaCookies({ fbp: "x".repeat(5000) }), { fbp: null, fbc: null });
});

// ── The real handler ───────────────────────────────────────────────────────

type MetaAnswer = "ok" | "refused" | "throws";

let metaAnswer: MetaAnswer = "ok";
let metaCalls: Record<string, unknown>[] = [];
let rows: Record<string, unknown>[] = [];
/** Set when the test wants a Supabase without db/funnel-events.sql run yet. */
let logTableMissing = false;
let profileWrites = 0;
/** What a read of the buyer's profile row answers. The default has no click id. */
let profileRow: Record<string, unknown> = { id: "p1" };
let server: Server;
let realFetch: typeof fetch;

before(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? "";
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const read = (then: (body: unknown) => void) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => then(JSON.parse(body || "null")));
    };

    if (url.startsWith("/rest/v1/funnel_events")) {
      if (logTableMissing) {
        return json(404, { code: "42P01", message: 'relation "public.funnel_events" does not exist' });
      }
      return void read((body) => {
        rows.push(body as Record<string, unknown>);
        json(201, {});
      });
    }
    if (url.startsWith("/rest/v1/profiles")) {
      // The guarded update matches the row, which is the applied case.
      if (req.method === "PATCH") {
        profileWrites++;
        return void read(() => json(200, [{ id: "p1" }]));
      }
      return json(200, [profileRow]);
    }
    return json(404, {});
  });
  await new Promise<void>((done) => server.listen(0, done));
  const { port } = server.address() as AddressInfo;

  process.env.LEMONSQUEEZY_WEBHOOK_SECRET = SECRET;
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test-key";
  process.env.META_CAPI_ACCESS_TOKEN = "capi-test-token";
  process.env.NEXT_PUBLIC_META_PIXEL_ID = "1234567890123456";

  // Meta is the only host stubbed; Supabase still goes over a real socket to
  // the server above, because what it does with a 200 is part of what is being
  // tested.
  realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const target = String(input instanceof Request ? input.url : input);
    if (!target.includes("graph.facebook.com")) return realFetch(input, init);
    metaCalls.push(JSON.parse(String(init?.body ?? "null")));
    if (metaAnswer === "throws") throw new TypeError("fetch failed");
    if (metaAnswer === "refused") return new Response("{}", { status: 400 });
    return new Response(JSON.stringify({ events_received: 1 }), { status: 200 });
  }) as typeof fetch;
});

after(async () => {
  globalThis.fetch = realFetch;
  await new Promise<void>((done) => server.close(() => done()));
});

beforeEach(() => {
  metaAnswer = "ok";
  metaCalls = [];
  rows = [];
  logTableMissing = false;
  profileWrites = 0;
  profileRow = { id: "p1" };
});

/** A signed delivery, the way Lemon Squeezy sends one. */
function delivery(event: string, extra: Record<string, unknown> = {}): Request {
  const body = JSON.stringify({
    meta: { event_name: event, custom_data: { user_id: USER, ...(extra.custom as object) } },
    data: {
      id: SUBSCRIPTION,
      attributes: {
        variant_name: "Stydra Pro",
        status: "active",
        user_email: "  Buyer@Example.COM  ",
        user_name: "Jane Q. Buyer",
        updated_at: "2026-08-01T10:00:00.000000Z",
        urls: { customer_portal: "https://app.lemonsqueezy.com/p/abc" },
        ...(extra.attributes as object),
      },
    },
  });
  return new Request("https://stydra.xyz/api/webhooks/lemonsqueezy", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-signature": crypto.createHmac("sha256", SECRET).update(body).digest("hex"),
    },
    body,
  });
}

/** The handler, imported after the env above is in place. */
async function post(request: Request) {
  const { POST } = await import("../app/api/webhooks/lemonsqueezy/route");
  const res = await POST(request);
  return { status: res.status, body: await res.json() };
}

test("a new subscription reports exactly one purchase", async () => {
  const res = await post(delivery("subscription_created"));

  assert.equal(res.status, 200);
  assert.equal(metaCalls.length, 1, "Meta heard about it a number of times that isn't one");
  const data = (metaCalls[0].data as Record<string, unknown>[])[0];
  assert.equal(data.event_name, "Purchase");
  assert.equal((data.custom_data as Record<string, unknown>).value, 7.99, "the price came from somewhere else");
  assert.equal((data.custom_data as Record<string, unknown>).currency, "USD");
  assert.equal(data.event_id, purchaseEventId(SUBSCRIPTION, "subscription_created"));

  // And our own copy, which survives the pixel being turned off entirely.
  const purchase = rows.find((r) => r.event === "purchase");
  assert.ok(purchase, "nothing was written to funnel_events");
  assert.equal(purchase.user_id, USER);
  assert.equal(purchase.event_id, data.event_id, "the two copies are two events");
});

test("the address is hashed from the raw payload, not from the log line", async () => {
  // `buyerEmail` in the route has been through forLog(), which trims and cuts
  // at sixty characters. Hashing that produces a hash of a different address:
  // it does not fail, it matches nobody, forever.
  await post(delivery("subscription_created"));
  const data = (metaCalls[0].data as Record<string, unknown>[])[0];
  const user = data.user_data as Record<string, unknown>;
  const expected = crypto.createHash("sha256").update("buyer@example.com").digest("hex");
  assert.deepEqual(user.em, [expected], "the hash isn't of the trimmed, lowercased address");
  assert.deepEqual(user.external_id, [crypto.createHash("sha256").update(USER).digest("hex")]);
});

test("nothing raw reaches Meta", async () => {
  await post(delivery("subscription_created"));
  const sent = JSON.stringify(metaCalls[0]);
  assert.doesNotMatch(sent, /Buyer@Example\.COM/i, "the address went out in the clear");
  assert.doesNotMatch(sent, new RegExp(USER), "the account id went out unhashed");
});

test("the cookies that came through the checkout are what Meta matches on", async () => {
  await post(delivery("subscription_created", { custom: { fbp: "fb.1.700.abc", fbc: "fb.1.700.xyz" } }));
  const data = (metaCalls[0].data as Record<string, unknown>[])[0];
  const user = data.user_data as Record<string, unknown>;
  assert.equal(user.fbp, "fb.1.700.abc");
  assert.equal(user.fbc, "fb.1.700.xyz", "the ad click this payment came from is now unattributable");
});

test("the name typed at the checkout reaches Meta as two hashes and nothing else", async () => {
  await post(delivery("subscription_created"));
  const data = (metaCalls[0].data as Record<string, unknown>[])[0];
  const user = data.user_data as Record<string, unknown>;
  assert.deepEqual(user.fn, [hashName("jane")]);
  assert.deepEqual(user.ln, [hashName("buyer")]);
  assert.doesNotMatch(JSON.stringify(metaCalls[0]), /Jane|Buyer/, "the name went out in the clear");
});

test("the browser that started the checkout is the one Meta hears about", async () => {
  // The webhook's own request is from Lemon Squeezy's servers. Meta treats a
  // website event without a user agent as barely matched.
  const ua = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";
  await post(delivery("subscription_created", { custom: { ua } }));
  const user = ((metaCalls[0].data as Record<string, unknown>[])[0]).user_data as Record<string, unknown>;
  assert.equal(user.client_user_agent, ua);

  assert.equal(checkoutUserAgent({ ua: "  Safari  " }), "Safari");
  assert.equal(checkoutUserAgent({ ua: "" }), null);
  assert.equal(checkoutUserAgent({ ua: 42 }), null);
  assert.equal(checkoutUserAgent(undefined), null);
  assert.equal(checkoutUserAgent({ ua: "x".repeat(5000) }), null);
});

test("a purchase whose cookie expired is attributed from the click that made the account", async () => {
  // The seven-day case: the student signed up from the advert, the cookie
  // was gone by the time they paid, and the profile still holds the click.
  profileRow = { id: "p1", signup_fbclid: "IwAR9_signup", signup_first_seen: "2026-07-25T09:30:00.000Z" };
  await post(delivery("subscription_created", { custom: { fbp: "fb.1.700.abc" } }));
  const user = ((metaCalls[0].data as Record<string, unknown>[])[0]).user_data as Record<string, unknown>;
  assert.equal(user.fbc, `fb.1.${Date.parse("2026-07-25T09:30:00.000Z")}.IwAR9_signup`);
  assert.equal(user.fbp, "fb.1.700.abc");
});

test("the cookie that came through the checkout outranks the stored click", async () => {
  profileRow = { id: "p1", signup_fbclid: "IwAR9_signup", signup_first_seen: "2026-07-25T09:30:00.000Z" };
  await post(delivery("subscription_created", { custom: { fbc: "fb.1.700.xyz" } }));
  const user = ((metaCalls[0].data as Record<string, unknown>[])[0]).user_data as Record<string, unknown>;
  assert.equal(user.fbc, "fb.1.700.xyz");
});

test("a stored click with no usable time is stamped with now, not with nothing", async () => {
  profileRow = { id: "p1", signup_fbclid: "IwAR9_signup", signup_first_seen: "yesterday-ish" };
  const before = Date.now();
  await post(delivery("subscription_created"));
  const user = ((metaCalls[0].data as Record<string, unknown>[])[0]).user_data as Record<string, unknown>;
  const stamp = Number(String(user.fbc).split(".")[2]);
  assert.ok(stamp >= before && stamp <= Date.now() + 1, String(user.fbc));
});

test("an account with no stored click still reports, with what it has", async () => {
  await post(delivery("subscription_created"));
  const user = ((metaCalls[0].data as Record<string, unknown>[])[0]).user_data as Record<string, unknown>;
  assert.equal("fbc" in user, false);
  assert.ok(Array.isArray(user.em));
});

test("a renewal is not a sale", async () => {
  // The 12× bug. subscription_updated is the monthly renewal event and it
  // reaches the same profile write with the same plan.
  const res = await post(delivery("subscription_updated"));
  assert.equal(res.status, 200);
  assert.equal(metaCalls.length, 0, "every subscriber now buys twelve times a year");
  assert.equal(rows.filter((r) => r.event === "purchase").length, 0);
});

test("a checkout nobody can be matched to reports nothing", async () => {
  const body = JSON.stringify({
    meta: { event_name: "subscription_created", custom_data: {} },
    data: { id: SUBSCRIPTION, attributes: { variant_name: "Stydra Pro", status: "active" } },
  });
  const res = await post(new Request("https://stydra.xyz/api/webhooks/lemonsqueezy", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-signature": crypto.createHmac("sha256", SECRET).update(body).digest("hex"),
    },
    body,
  }));

  assert.equal(res.status, 200);
  assert.equal(res.body.unmatched, true);
  assert.equal(metaCalls.length, 0, "a sale was reported for an account that was never upgraded");
  assert.equal(profileWrites, 0);
});

test("a user_id that isn't one reports nothing either", async () => {
  const body = JSON.stringify({
    meta: { event_name: "subscription_created", custom_data: { user_id: "not-a-uuid" } },
    data: { id: SUBSCRIPTION, attributes: { variant_name: "Stydra Pro", status: "active" } },
  });
  const res = await post(new Request("https://stydra.xyz/api/webhooks/lemonsqueezy", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-signature": crypto.createHmac("sha256", SECRET).update(body).digest("hex"),
    },
    body,
  }));

  assert.equal(res.status, 200);
  assert.equal(metaCalls.length, 0);
});

test("a bad signature never gets as far as reporting anything", async () => {
  const res = await post(new Request("https://stydra.xyz/api/webhooks/lemonsqueezy", {
    method: "POST",
    headers: { "content-type": "application/json", "x-signature": "00" },
    body: JSON.stringify({ meta: { event_name: "subscription_created" } }),
  }));
  assert.equal(res.status, 401);
  assert.equal(metaCalls.length, 0);
});

// ── The 200, under everything Meta can do ──────────────────────────────────

for (const answer of ["refused", "throws"] as const) {
  test(`the webhook still answers 200 when Meta ${answer === "throws" ? "cannot be reached" : "refuses the event"}`, async () => {
    metaAnswer = answer;
    const res = await post(delivery("subscription_created"));

    // The plan is already written by the time any of this runs. A 500 here
    // puts the delivery back in Lemon Squeezy's retry queue, where it will be
    // applied again, and reported again, for as long as Meta stays unhappy.
    assert.equal(res.status, 200, "a bad afternoon at Meta became a redelivery loop");
    assert.deepEqual(res.body, { ok: true, plan: "pro" });
    assert.equal(profileWrites > 0, true, "the thing that actually matters didn't happen");
  });
}

test("a purchase row that can't be written doesn't cost the 200 either", async () => {
  // The table not existing is the ordinary case here: db/funnel-events.sql is
  // a file the owner pastes into Supabase, and a deploy can land before they
  // do. The write fails, Meta is still told, and the person who paid keeps the
  // plan they paid for.
  logTableMissing = true;
  const res = await post(delivery("subscription_created", { attributes: { variant_name: "Stydra Max" } }));

  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ok: true, plan: "max" });
  assert.equal(rows.length, 0);
  assert.equal(metaCalls.length, 1, "our table being absent stopped the report that isn't ours");
  const data = (metaCalls[0].data as Record<string, unknown>[])[0];
  assert.equal((data.custom_data as Record<string, unknown>).value, 24.99, "the Max price came from somewhere else");
});

// ── Where it is wired ──────────────────────────────────────────────────────

test("the report happens after the write, and after the guard that refuses it", () => {
  const write = ROUTE.indexOf("saveProfileIfNewer(admin, userId, fields");
  const stale = ROUTE.indexOf("if (skipped) {");
  const report = ROUTE.indexOf("reportPurchase(");
  assert.ok(write !== -1 && stale !== -1 && report !== -1);
  assert.ok(report > write, "a sale is reported before the plan it sold is written");
  assert.ok(report > stale, "a redelivered event reports a second sale");
});

test("the report cannot be the reason the webhook fails", () => {
  // Not a try/catch here — `reportPurchase` is the one that must not reject,
  // and it is written that way. What this pins is that nothing between the
  // call and the response can turn its result into a status.
  const tail = ROUTE.slice(ROUTE.indexOf("reportPurchase("));
  assert.doesNotMatch(tail, /status: 500/, "something after the report can still answer 500");
  assert.match(tail, /return NextResponse\.json\(\{ ok: true, plan: newPlan \}\)/);
});

test("the log line's address is not the one that gets hashed", () => {
  const call = ROUTE.slice(ROUTE.indexOf("reportPurchase("), ROUTE.indexOf("console.log(`[ls-webhook] ${event}: user"));
  assert.doesNotMatch(call, /buyerEmail/, "the forLog()-truncated address is being hashed for Meta");
  assert.match(call, /payload\.data\?\.attributes\?\.user_email/);
});
