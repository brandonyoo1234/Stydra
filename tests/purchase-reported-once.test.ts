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
 *   - **Only when the plan is on the account.** A checkout no account matches
 *     by id or by email, a profile write that failed — neither is a sale. A
 *     delivery the profile guard refused can be one: `subscription_created`
 *     arriving behind its own `subscription_updated` is refused as a plan
 *     write and is still the only word of the sale there will be. What keeps
 *     that from counting twice is the read for the event id, not the guard.
 *   - **At the price paid.** A year of Pro is not a month of it.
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

import {
  purchaseEventId,
  metaCookies,
  reportsPurchase,
  checkoutUserAgent,
  checkoutConsent,
  reportsToMeta,
  reportPurchase,
  settledUsd,
} from "../lib/purchase";
import { adminClient } from "../lib/supabase-admin";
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
/** What a *read* of funnel_events answers — the buyer's own newest browser id. */
let logRows: Record<string, unknown>[] = [];
/** The accounts GoTrue's admin list answers, for a checkout matched by email. */
let authUsers: { id: string; email: string }[] = [];
/**
 * The newest `plan_updated_at` a profile write has been applied with. The stub
 * refuses a write that is not newer, which is the guard the real update's
 * filter is (`lt`, so equal is refused): without it every delivery "applies",
 * and the case this file most needs — a refused delivery — cannot happen.
 */
let watermark: string | null = null;
/** Set when the earlier-report read should fail while the table still takes inserts. */
let reportReadFails = false;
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
      // Reads and writes, told apart by the method. Everything used to be
      // treated as an insert, which was fine while the only thing this table
      // ever saw from here was one; the purchase row now reads the buyer's
      // browser id back off it first, and a GET answered as an insert pushes a
      // null into `rows` and answers PostgREST with an object where it expects
      // an array.
      if (req.method === "GET") {
        // Two different reads, told apart by the query: "has this sale been
        // reported" names an event id and is answered from what was actually
        // inserted, so a second delivery sees the first one's row.
        const asked = /[?&]event_id=eq\.([^&]+)/.exec(url);
        if (asked) {
          if (reportReadFails) return json(500, { code: "57014", message: "canceling statement due to statement timeout" });
          const id = decodeURIComponent(asked[1]);
          return json(200, rows.filter((r) => r.event_id === id).map((r) => ({ event_id: r.event_id })));
        }
        return json(200, logRows);
      }
      return void read((body) => {
        rows.push(body as Record<string, unknown>);
        json(201, {});
      });
    }
    if (url.startsWith("/rest/v1/profiles")) {
      // The guarded update matches the row, which is the applied case.
      if (req.method === "PATCH") {
        return void read((body) => {
          const at = (body as Record<string, unknown> | null)?.plan_updated_at;
          if (typeof at === "string" && watermark !== null && !(watermark < at)) return json(200, []);
          if (typeof at === "string") watermark = at;
          profileWrites++;
          json(200, [{ id: "p1" }]);
        });
      }
      // The count updateOrInsert asks for after an update matched nothing: one
      // row exists, so the delivery was refused rather than left to insert.
      if (req.method === "HEAD") {
        res.writeHead(200, { "Content-Type": "application/json", "Content-Range": "0-0/1" });
        return void res.end();
      }
      return json(200, [profileRow]);
    }
    if (url.startsWith("/auth/v1/admin/users") && req.method === "GET") {
      return json(200, { users: authUsers, aud: "authenticated" });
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
  logRows = [];
  authUsers = [];
  watermark = null;
  reportReadFails = false;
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
  // 13.99, not 19.99. The premise changed with the code: every checkout this
  // app opens carries LAUNCH30, so the list price is what nobody pays, and
  // reporting it made ROAS read 43% high on the only month a new campaign has
  // to decide on. This is 30% off 1999 cents, rounded where Lemon Squeezy
  // rounds — the same figure /upgrade prints. Typed rather than recomputed on
  // purpose: a test that re-runs the arithmetic it is checking asserts nothing.
  // It was 5.59 against a $7.99 Pro; the economics audit raised the list price
  // and this number moves with it by hand, which is the point of typing it.
  assert.equal((data.custom_data as Record<string, unknown>).value, 13.99, "the price came from somewhere else");
  assert.equal((data.custom_data as Record<string, unknown>).currency, "USD");
  assert.equal(data.event_id, purchaseEventId(SUBSCRIPTION, "subscription_created"));

  // And our own copy, which survives the pixel being turned off entirely.
  const purchase = rows.find((r) => r.event === "purchase");
  assert.ok(purchase, "nothing was written to funnel_events");
  assert.equal(purchase.user_id, USER);
  assert.equal(purchase.event_id, data.event_id, "the two copies are two events");
});

test("the purchase row names the campaign that paid for it", async () => {
  // META-ADS-RUNBOOK.md's "Checkout → paid" query groups funnel_events by
  // utm_campaign. The initiate_checkout rows carry one because a browser wrote
  // them; the purchase row carried nothing but an event, an id and a user id,
  // because a webhook wrote it — so every checkout counted against the
  // campaign and every purchase counted against "(organic)", and the campaign
  // that was actually producing revenue read as a flat zero conversions.
  //
  // Neither value is in the delivery. The campaign comes off the profile,
  // written once at sign-up and never overwritten; the browser id comes off
  // this buyer's own newest funnel row.
  profileRow = {
    id: "p1",
    signup_utm_source: "meta",
    signup_utm_campaign: "launch-30",
    signup_utm_medium: "paid_social",
  };
  logRows = [{ anon_id: "anon-77" }];

  await post(delivery("subscription_created"));

  const purchase = rows.find((r) => r.event === "purchase");
  assert.ok(purchase, "nothing was written to funnel_events");
  assert.equal(purchase.utm_campaign, "launch-30", "the purchase is still (organic) to the runbook");
  assert.equal(purchase.utm_source, "meta");
  assert.equal(purchase.utm_medium, "paid_social");
  assert.equal(purchase.anon_id, "anon-77", "the purchase cannot be joined to the visit that made it");
  assert.equal(purchase.path, "/upgrade");

  // And the same browser id reaches Meta, which is the half that lets an
  // anonymous Lead and the purchase weeks later be one person.
  const user = (metaCalls[0].data as Record<string, unknown>[])[0].user_data as Record<string, unknown>;
  assert.deepEqual(user.external_id, [
    crypto.createHash("sha256").update(USER).digest("hex"),
    crypto.createHash("sha256").update("anon-77").digest("hex"),
  ]);
});

test("a log this account has no rows in still gets a purchase row", async () => {
  // The ordinary state of an account that paid from a browser the log never
  // saw, and of every account that predates the log. Both reads answer
  // nothing; the row is written anyway, because a purchase row with no
  // campaign on it is worth incomparably more than no purchase row.
  await post(delivery("subscription_created"));
  const purchase = rows.find((r) => r.event === "purchase");
  assert.ok(purchase, "an unattributable purchase went unrecorded");
  assert.equal("utm_campaign" in purchase, false, "a null campaign was written as a value");
  assert.equal("anon_id" in purchase, false);
  assert.equal(purchase.path, "/upgrade");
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

test("a checkout that said no carries nothing Meta could match on", () => {
  // Absent means yes: most deliveries carry no answer at all — a payment link
  // sent by hand, an older checkout URL — and a missing field must not
  // silently stop the reporting this campaign is measured by.
  assert.equal(checkoutConsent(undefined), null);
  assert.equal(checkoutConsent({}), null);
  assert.equal(checkoutConsent({ consent: 42 }), null);
  assert.equal(checkoutConsent({ consent: "   " }), null);
  assert.equal(reportsToMeta(null), true);
  assert.equal(reportsToMeta(undefined), true);
  assert.equal(reportsToMeta("granted"), true);

  // And a no is a no however it is spelled or spaced.
  assert.equal(checkoutConsent({ consent: "  DENIED  " }), "denied");
  assert.equal(reportsToMeta("denied"), false);
  assert.equal(reportsToMeta("unset"), false, "anything that isn't a yes is a no");

  // The cookies and the browser are dropped at the door too. `checkoutUrl`
  // already withholds them, so a URL that carries both is one built before
  // this shipped, or one somebody assembled by hand.
  const said = { consent: "denied", fbp: "fb.1.700.abc", fbc: "fb.1.700.xyz", ua: "Mozilla/5.0 (iPhone)" };
  assert.deepEqual(metaCookies(said), { fbp: null, fbc: null });
  assert.equal(checkoutUserAgent(said), null);
});

test("a purchase the buyer opted out of is recorded by us and not by Meta", async () => {
  // The row and the relay are two different promises. The privacy notice's is
  // about Meta — "we do not load the Meta pixel or send events to Meta" — and
  // says nothing about our own log of a sale we are party to, which is what
  // the revenue query in the runbook counts. So the row survives the opt-out
  // and the relay does not.
  const admin = adminClient("test");
  assert.ok(admin, "the stub Supabase went missing");
  const report = {
    userId: USER,
    email: "buyer@example.com",
    plan: "pro" as const,
    subscriptionId: SUBSCRIPTION,
    eventName: "subscription_created",
    fbp: null,
    fbc: null,
  };

  await reportPurchase({ ...report, consent: "denied" }, admin);
  assert.equal(metaCalls.length, 0, "the opt-out was ignored on the one path that pays");
  const purchase = rows.find((r) => r.event === "purchase");
  assert.ok(purchase, "the sale went unrecorded, which the opt-out never asked for");
  assert.equal(purchase.user_id, USER);

  // The control: the same report with a yes on it is the report it always was.
  // Another subscription's, because this one's sale is now on record and a
  // second report of it is refused whatever the answer on it says.
  metaCalls = [];
  await reportPurchase({ ...report, subscriptionId: "sub_9002", consent: "granted" }, admin);
  assert.equal(metaCalls.length, 1, "a consenting buyer stopped being reported");
});

test("an opted-out delivery is not reported to Meta at all, and is still recorded here", async () => {
  // This was a loop over whatever calls happened, and the comment said why:
  // the webhook route did not read the answer out of its own payload, so the
  // relay fired anyway and only the cookies and the user agent were withheld.
  // That premise is gone — the route now passes
  // `consent: checkoutConsent(payload.meta?.custom_data)` — so the loop is
  // replaced by the count it was written to grow into. Withholding the cookies
  // was never the whole of an opt-out: the email address and the account id
  // are the two strongest keys this relay sends and neither is a cookie.
  const custom = { consent: "denied", fbp: "fb.1.700.abc", fbc: "fb.1.700.xyz", ua: "Mozilla/5.0 (iPhone)" };
  await post(delivery("subscription_created", { custom }));
  assert.equal(metaCalls.length, 0, "an opted-out buyer was reported to Meta");
  // And the other half of `reportsToMeta`'s docblock: the promise is about
  // Meta, not about our own books. The sale is ours to record either way.
  assert.ok(rows.find((r) => r.event === "purchase"), "the sale went unrecorded");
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
  // A 500, so Lemon Squeezy retries and lists the delivery as failed: somebody
  // paid, and a 200 here is how that used to disappear.
  const errors = console.error;
  console.error = () => {};
  try {
    const res = await post(new Request("https://stydra.xyz/api/webhooks/lemonsqueezy", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-signature": crypto.createHmac("sha256", SECRET).update(body).digest("hex"),
      },
      body,
    }));
    assert.equal(res.status, 500);
  } finally {
    console.error = errors;
  }
  assert.equal(metaCalls.length, 0, "a sale was reported for an account that was never upgraded");
  assert.equal(profileWrites, 0);
});

test("a user_id that isn't one, and an email nobody has, reports nothing either", async () => {
  authUsers = [{ id: USER, email: "someone.else@example.com" }];
  const body = JSON.stringify({
    meta: { event_name: "subscription_created", custom_data: { user_id: "not-a-uuid" } },
    data: { id: SUBSCRIPTION, attributes: { variant_name: "Stydra Pro", status: "active", user_email: "buyer@example.com" } },
  });
  const errors = console.error;
  console.error = () => {};
  try {
    const res = await post(new Request("https://stydra.xyz/api/webhooks/lemonsqueezy", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-signature": crypto.createHmac("sha256", SECRET).update(body).digest("hex"),
      },
      body,
    }));
    assert.equal(res.status, 500);
  } finally {
    console.error = errors;
  }
  assert.equal(metaCalls.length, 0);
  assert.equal(profileWrites, 0);
});

test("a checkout without our user_id is matched by the email it was paid with", async () => {
  // The storefront, or a buy link pasted without its query: no custom user_id.
  authUsers = [{ id: "44444444-4444-4444-8444-444444444444", email: "other@example.com" }, { id: USER, email: "buyer@example.com" }];
  const warn = console.warn;
  console.warn = () => {};
  try {
    const res = await post(delivery("subscription_created", { custom: { user_id: undefined } }));
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { ok: true, plan: "pro" });
  } finally {
    console.warn = warn;
  }
  assert.ok(profileWrites > 0, "the buyer's account was found and not upgraded");
  assert.equal(rows.filter((r) => r.event === "purchase").length, 1);
  assert.equal(rows.find((r) => r.event === "purchase")?.user_id, USER);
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
  // 30% off 3999 cents. See the note on the Pro figure above.
  assert.equal((data.custom_data as Record<string, unknown>).value, 27.99, "the Max price came from somewhere else");
});

// ── At the price paid ──────────────────────────────────────────────────────

/** Production's own list: the yearly id sits in LS_VARIANT_PRO, and nothing names it yearly. */
function withProductionVariants<T>(run: () => Promise<T>): Promise<T> {
  const keys = ["LS_VARIANT_PRO", "LS_VARIANT_MAX", "LS_VARIANT_PRO_YEARLY"] as const;
  const held = keys.map((k) => process.env[k]);
  process.env.LS_VARIANT_PRO = "1771486,1771492";
  process.env.LS_VARIANT_MAX = "1771147";
  delete process.env.LS_VARIANT_PRO_YEARLY;
  return run().finally(() => {
    keys.forEach((k, i) => {
      if (held[i] === undefined) delete process.env[k];
      else process.env[k] = held[i];
    });
  });
}

const purchases = () => rows.filter((r) => r.event === "purchase");
const relayedValue = (call: Record<string, unknown>) =>
  ((call.data as Record<string, unknown>[])[0].custom_data as Record<string, unknown>).value;

test("a yearly Pro sale is reported at the yearly price, by the variant's name", async () => {
  // 30% off 14999 cents, the figure CheckoutLink already reported the
  // InitiateCheckout for the same click at. It went out as 13.99: the only
  // thing that said "yearly" was an env list production does not have.
  await withProductionVariants(async () => {
    const res = await post(delivery("subscription_created", {
      attributes: { variant_id: 1771492, variant_name: "Stydra Pro Yearly" },
    }));
    assert.deepEqual(res.body, { ok: true, plan: "pro" });
    assert.equal(metaCalls.length, 1);
    assert.equal(relayedValue(metaCalls[0]), 104.99, "a year of Pro was reported as a month of it");
  });
});

test("the monthly Pro variant beside it is still a month", async () => {
  await withProductionVariants(async () => {
    await post(delivery("subscription_created", {
      attributes: { variant_id: 1771486, variant_name: "Stydra Pro" },
    }));
    assert.equal(relayedValue(metaCalls[0]), 13.99);
  });
});

for (const name of ["Pro first year offer", "Pro – first year offer", "New Year promo", "Back to school year 2026 monthly"]) {
  test(`a monthly variant named "${name}" is still a month`, async () => {
    // A discount on the monthly variant, with a word in its name. The name
    // rule was "a word starting with year", so this sale went to Meta at seven
    // and a half times what was charged.
    await withProductionVariants(async () => {
      const res = await post(delivery("subscription_created", {
        attributes: { variant_id: 1771486, variant_name: name },
      }));
      assert.deepEqual(res.body, { ok: true, plan: "pro" });
      assert.equal(purchases().length, 1);
      assert.equal(metaCalls.length, 1);
      assert.equal(relayedValue(metaCalls[0]), 13.99, "a month of Pro was reported as a year of it");
    });
  });
}

test("a sale of a variant that maps to no plan is not reported as one", async () => {
  // Nobody was upgraded, so as far as the funnel and the ad account are
  // concerned nothing was sold yet: the 500 puts the delivery in Lemon
  // Squeezy's failed list, and the retry that succeeds once the variant is
  // listed is the one that reports.
  await withProductionVariants(async () => {
    const res = await post(delivery("subscription_created", {
      attributes: { variant_id: 999999, variant_name: "Stydra Premium Yearly" },
    }));
    assert.equal(res.status, 500);
    assert.equal(profileWrites, 0, "an unrecognised variant changed a plan");
    assert.equal(purchases().length, 0, "a purchase row was written for a sale that upgraded nobody");
    assert.equal(metaCalls.length, 0, "Meta was told about a sale that upgraded nobody");
  });
});

test("a plan with no yearly price is not given one", () => {
  // Max is sold by the month only. A variant named for a year must not make
  // up a figure nobody is charged.
  assert.equal(settledUsd({ plan: "max", billing: "yearly" }), 27.99);
  assert.equal(settledUsd({ plan: "max", billing: "monthly" }), 27.99);
  assert.equal(settledUsd({ plan: "pro", billing: "yearly" }), 104.99);
});

// ── Once, whatever order the deliveries land in ────────────────────────────

test("a created that lands after its own updated is still the sale", async () => {
  // Lemon Squeezy sends both for a new subscription, with one `updated_at`,
  // and does not promise the order. Updated first sets the plan and the
  // watermark; created is then refused as already applied — and it is the only
  // event allowed to report. The sale reached nobody.
  const first = await post(delivery("subscription_updated"));
  assert.deepEqual(first.body, { ok: true, plan: "pro" });
  assert.equal(purchases().length, 0, "the renewal event reported a sale");

  const second = await post(delivery("subscription_created"));
  assert.equal(second.status, 200);
  assert.deepEqual(second.body, { ok: true, stale: true, event: "subscription_created" });
  assert.equal(profileWrites, 1, "the refused delivery wrote the plan again");
  assert.equal(purchases().length, 1, "the first sale was never recorded");
  assert.equal(metaCalls.length, 1, "the first sale was never reported to Meta");
  assert.equal(purchases()[0].event_id, purchaseEventId(SUBSCRIPTION, "subscription_created"));
});

test("a created delivered a second and a third time is one sale", async () => {
  await post(delivery("subscription_updated"));
  await post(delivery("subscription_created"));
  await post(delivery("subscription_created"));
  await post(delivery("subscription_created"));
  assert.equal(purchases().length, 1, "a redelivery wrote a second purchase row");
  assert.equal(metaCalls.length, 1, "a redelivery told Meta about a second sale");
});

test("created first, then redelivered, is one sale too", async () => {
  const first = await post(delivery("subscription_created"));
  assert.deepEqual(first.body, { ok: true, plan: "pro" });
  assert.equal(purchases().length, 1);
  await post(delivery("subscription_updated"));
  await post(delivery("subscription_created"));
  assert.equal(purchases().length, 1);
  assert.equal(metaCalls.length, 1);
});

test("a redelivery is one sale even when the profile guard cannot refuse it", async () => {
  // No `updated_at`, so the write goes through unordered every time — the gap
  // the derived id was introduced for. The read is what closes it for our own
  // table, which has no unique index on the id.
  const warn = console.warn;
  console.warn = () => {};
  try {
    await post(delivery("subscription_created", { attributes: { updated_at: undefined } }));
    await post(delivery("subscription_created", { attributes: { updated_at: undefined } }));
  } finally {
    console.warn = warn;
  }
  assert.equal(profileWrites, 2, "the stub refused a write it had no timestamp to order");
  assert.equal(purchases().length, 1, "an applied redelivery wrote a second purchase row");
  assert.equal(metaCalls.length, 1);
});

test("a refused renewal reports nothing", async () => {
  await post(delivery("subscription_updated"));
  const again = await post(delivery("subscription_updated"));
  assert.equal(again.body.stale, true);
  assert.equal(purchases().length, 0);
  assert.equal(metaCalls.length, 0, "every redelivered renewal is now a sale");
});

test("a refused delivery reports nothing when the log cannot say whether it already did", async () => {
  // It may be the first report or the fifth, and only the read can tell. A
  // missed sale is in Lemon Squeezy either way; a doubled one is in the ad
  // account's return-on-spend.
  await post(delivery("subscription_updated"));
  reportReadFails = true;
  const errors = console.error;
  console.error = () => {};
  try {
    const res = await post(delivery("subscription_created"));
    assert.equal(res.status, 200);
  } finally {
    console.error = errors;
  }
  assert.equal(purchases().length, 0);
  assert.equal(metaCalls.length, 0);
});

test("an applied delivery still reports when that read fails", async () => {
  reportReadFails = true;
  const errors = console.error;
  console.error = () => {};
  try {
    const res = await post(delivery("subscription_created"));
    assert.deepEqual(res.body, { ok: true, plan: "pro" });
  } finally {
    console.error = errors;
  }
  assert.equal(purchases().length, 1, "a failed read cost the sale its only report");
  assert.equal(metaCalls.length, 1);
});

// ── Where it is wired ──────────────────────────────────────────────────────

test("the report is made after the write on both sides of the guard, and never on its error path", () => {
  // The old rule was "after the guard that refuses it", and that rule is the
  // defect: the refused delivery can be the sale. What stops a second report
  // is the event-id read in lib/purchase.ts, exercised by the tests above.
  const write = ROUTE.indexOf("saveProfileIfNewer(admin, userId, fields");
  const failed = ROUTE.indexOf('{ error: "Profile update failed" }');
  const stale = ROUTE.indexOf("if (skipped) {");
  const answered = ROUTE.indexOf("return NextResponse.json({ ok: true, stale: true, event })");
  const report = ROUTE.indexOf("reportPurchase(");
  assert.ok(write !== -1 && failed !== -1 && stale !== -1 && answered !== -1 && report !== -1);
  assert.ok(report > write, "a sale is reported before the plan it sold is written");
  assert.ok(report > failed, "a sale can be reported for a plan write that failed");

  const refused = ROUTE.slice(stale, answered);
  assert.match(refused, /await reportSale\("skip"\)/, "a refused subscription_created reports nothing");
  const applied = ROUTE.slice(answered);
  assert.match(applied, /await reportSale\("report"\)/);
  assert.equal(ROUTE.match(/reportSale\(/g)?.length, 2, "the sale is reported from somewhere this test does not know");
  assert.match(ROUTE, /if \(!reportsPurchase\(event\) \|\| newPlan === "free"\) return;/);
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
