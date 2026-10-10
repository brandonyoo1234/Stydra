import { NextResponse } from "next/server";
import { adminClient } from "@/lib/supabase-admin";
import {
  CONSENT_COOKIE,
  consentFrom,
  consentRequiredIn,
  FUNNEL_EVENTS,
  redactPath,
  REGION_CONSENT_REQUIRED,
  SERVER_ONLY_EVENTS,
  SIGNED_IN_EVENTS,
  type FunnelEvent,
} from "@/lib/funnel";
import { requireAuth } from "@/lib/auth-api";
import { capiConfigured, metaEventName, mintFbp, relayToMeta, sourceUrlFromPath, synthesizeFbc } from "@/lib/capi";
import { clientIp } from "@/lib/anon-quota";
import { isUuid } from "@/lib/uuid";
import { isCrawler } from "@/lib/crawler";

/**
 * The funnel log's ingest, and the browser's only way into `funnel_events`.
 *
 * **This route fails soft, and it is the one place in this app that does.**
 * Its neighbour /api/try fails CLOSED on purpose — it spends money with no
 * account behind it, so a limiter it cannot read is a reason to refuse. This
 * one spends nothing and can refuse nobody: it is told what already happened.
 * A missing row costs a slightly wrong denominator in a readout; anything this
 * route did to the student to avoid that would cost more. So every outcome
 * here — a body that won't parse, an event name nobody recognises, a database
 * that is down, a table that was never created — is the same 204, and the
 * differences live in the server log where they belong.
 *
 * That also means it never returns an `error` sentence, which is why it needs
 * no entry in the CODE_KEYS table: there is nothing for a student to read,
 * because the caller is `navigator.sendBeacon` and sendBeacon cannot read a
 * response at all. A route that answered it with a translated message would be
 * writing for nobody.
 *
 * Unauthenticated by necessity: most of these events happen before there is an
 * account, and the first one happens before the visitor has decided whether
 * there will be. What stands in for a credential is that there is nothing to
 * steal — the table is service-role-only, this route only ever inserts, and
 * the worst a stranger can do with it is put wrong numbers in our own readout.
 * The caps below are sized against that: they exist to stop a loop filling the
 * table, not to stop a determined liar, because the prize for lying is a graph.
 *
 * **Except where the prize is an ad account.** A forged `purchase` row is
 * revenue in the readout and a forged `complete_registration` or
 * `initiate_checkout` is a conversion Meta optimises on, for any account id
 * the sender cares to type. So `purchase` is not taken from a browser at all —
 * only the Lemon Squeezy webhook knows a payment settled (lib/purchase.ts) —
 * and the two conversions an account makes are kept only with a session token,
 * whose user is the one the row and the relay name. Still a 204 either way.
 *
 * **The one thing it does refuse is a robot**, and that is not a hole in the
 * paragraph above but the same reasoning applied to the other direction. A
 * student's event is worth recording even when something about it is wrong; a
 * crawler's is worth less than nothing, because `relayEvent` would report it to
 * Meta and an ad set would learn from it. lib/crawler.ts has the visit that
 * made the case.
 */

/**
 * The body cap, in bytes.
 *
 * Small on purpose. Every legitimate body is a few hundred bytes of short
 * strings, so this is roughly an order of magnitude of headroom and still far
 * below anything worth parsing twice. Checked before `JSON.parse` runs, so an
 * oversized body costs a read and a length, not a parse.
 */
const MAX_BODY_BYTES = 4_000;

/** Per-field ceiling. A campaign name is short; anything longer is noise. */
const MAX_FIELD_CHARS = 500;

/**
 * How many events one browser may log in a window, and how many the whole
 * deployment may log in a day.
 *
 * Both are held in memory, and both are therefore per-instance and reset when
 * a serverless instance is recycled. That is a real limitation and it is the
 * right trade here: a shared counter would mean a database round trip on every
 * event — doubling the cost of the cheapest thing this app does — to defend a
 * table whose worst case is a large table. What these actually stop is the
 * thing that actually happens: a client stuck in a render loop, or a crawler
 * walking the site with JavaScript on, filling the log with thousands of
 * identical rows a minute. A distributed flood gets through, and the answer to
 * that is the periodic delete of old rows in the runbook, not a limiter that
 * taxes every honest event.
 */
const PER_ANON_WINDOW_MS = 60_000;
const PER_ANON_PER_WINDOW = 60;
const EVENTS_PER_DAY = 200_000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Past this many live windows it is not a population of browsers. */
const MAX_TRACKED_BROWSERS = 5_000;

type Window = { count: number; resetAt: number };
const perAnon = new Map<string, Window>();
let globalWindow: Window = { count: 0, resetAt: 0 };

/**
 * Whether this event is within both ceilings, counting it if so.
 *
 * Exported for the test, because the interesting property is not any single
 * answer but that the map cannot grow without bound: someone sending a fresh
 * anon_id per request would otherwise turn a rate limiter into a memory leak,
 * which is a worse outcome than the rows it was defending against.
 */
export function withinCaps(anon: string | null, now: number): boolean {
  if (now >= globalWindow.resetAt) globalWindow = { count: 0, resetAt: now + DAY_MS };
  if (globalWindow.count >= EVENTS_PER_DAY) return false;

  if (anon) {
    // Swept before the insert rather than on a timer: every expired entry is
    // one whose window has passed, so a sweep bounded by the map's own size
    // keeps it proportional to the browsers actually sending right now.
    const tracked = perAnon.size;
    if (tracked > MAX_TRACKED_BROWSERS) {
      for (const [key, seen] of perAnon) if (now >= seen.resetAt) perAnon.delete(key);
      // Still full of live windows: stop counting them individually and let
      // the global ceiling be the only one that applies.
      const live = perAnon.size;
      if (live > MAX_TRACKED_BROWSERS) perAnon.clear();
    }
    const seen = perAnon.get(anon);
    if (!seen || now >= seen.resetAt) {
      perAnon.set(anon, { count: 1, resetAt: now + PER_ANON_WINDOW_MS });
    } else {
      if (seen.count >= PER_ANON_PER_WINDOW) return false;
      seen.count += 1;
    }
  }

  globalWindow.count += 1;
  return true;
}

/** Reset the in-memory counters. Tests only; the runtime never calls it. */
export function resetCaps(): void {
  perAnon.clear();
  globalWindow = { count: 0, resetAt: 0 };
}

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, MAX_FIELD_CHARS);
}

function isFunnelEvent(value: unknown): value is FunnelEvent {
  return typeof value === "string" && (FUNNEL_EVENTS as readonly string[]).includes(value);
}

/**
 * The row to insert, from a parsed body.
 *
 * Pure, and exported, because this is where the allowlist is enforced and an
 * allowlist exercised only through a live route is one nobody can put the
 * interesting inputs to. Everything the client sends that is not a column —
 * the `_fbp`/`_fbc` cookies, the address for hashing — is dropped here: the
 * relay reads those from the body directly, and none of them belongs in a
 * table this app queries by hand.
 */
export function rowFrom(body: unknown): Record<string, unknown> | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  if (!isFunnelEvent(b.event)) return null;
  if (SERVER_ONLY_EVENTS.includes(b.event)) return null;

  const row: Record<string, unknown> = { event: b.event };
  const put = (column: string, value: string | null) => {
    if (value !== null) row[column] = value;
  };
  // event_id and user_id are uuid columns: a malformed one fails the whole
  // insert, so a value that isn't one is dropped rather than sent. The row is
  // worth more than the id.
  const eventId = text(b.event_id);
  if (isUuid(eventId)) row.event_id = eventId;
  const userId = text(b.user_id);
  if (isUuid(userId)) row.user_id = userId;

  put("anon_id", text(b.anon_id));
  // Redacted again here even though `currentPath` already did it: the client
  // is not a trusted narrator, and this is the last point before an id could
  // reach either our table or, through the relay below, Meta.
  const path = text(b.path);
  put("path", path === null ? null : redactPath(path));
  put("locale", text(b.locale));
  put("utm_source", text(b.utm_source));
  put("utm_medium", text(b.utm_medium));
  put("utm_campaign", text(b.utm_campaign));
  put("utm_content", text(b.utm_content));
  put("utm_term", text(b.utm_term));
  put("fbclid", text(b.fbclid));
  put("refusal_code", text(b.refusal_code));
  if (typeof b.webview === "boolean") row.webview = b.webview;
  return row;
}

/**
 * Meta's two cookies, re-issued from the server so they outlive the pixel's.
 *
 * The pixel writes `_fbp` and `_fbc` with `document.cookie`, and Safari caps
 * every cookie written that way at seven days — on iOS, in every browser,
 * since every iOS browser is Safari underneath. A student who taps an advert,
 * runs the demo, and pays on the eighth day is, to Meta, a purchase from
 * nowhere. A cookie set by an HTTP response is not capped, so this route —
 * which every beacon already reaches, carrying both values in its body — sets
 * them again with a year to live. Where the pixel wrote a value, that value is
 * used unchanged and only the expiry is ours.
 *
 * Both are also *created* here when the pixel never made one, by two different
 * routes. `_fbc` is rebuilt when the body has a click id and no cookie: the
 * pixel never ran (blocked, or a webview that refused it), but the URL said
 * which advert this was, and the cookie is how that fact survives to the next
 * page. Meta documents this exact rebuild. `_fbp` has nothing to rebuild from
 * and is minted outright (see `mintFbp` in lib/capi.ts) when neither the body
 * nor the browser's own jar holds one — otherwise a visitor whose fbevents.js
 * was blocked never acquires the key at all, for the whole life of the visit.
 *
 * The values are checked against the shapes Meta specifies before they go
 * into a header, because a body is something anyone can send and a
 * `Set-Cookie` is something the browser will obey.
 */
const FBP_SHAPE = /^fb\.[0-9]\.[0-9]{1,16}\.[0-9]{1,24}$/;
const FBC_SHAPE = /^fb\.[0-9]\.[0-9]{1,16}\.[A-Za-z0-9_-]{1,400}$/;
const FBCLID_SHAPE = /^[A-Za-z0-9_-]{1,400}$/;
const META_COOKIE_MAX_AGE_S = 365 * 24 * 60 * 60;

/**
 * The click's own time out of a beacon body, or null.
 *
 * Bounded by `now` on purpose: a browser clock ahead of ours is a worse
 * identifier than our own, and a timestamp in the future is what a broken one
 * looks like. Null means "this body did not carry one" - a page cached from
 * before the field shipped, or a store written before it - and the callers
 * fall back to now, which is the answer they were already giving.
 */
export function clickTimeFromBody(body: Record<string, unknown>, now: number): number | null {
  const ms = body.fbclid_seen_at;
  return typeof ms === "number" && Number.isFinite(ms) && ms > 0 && ms <= now ? ms : null;
}

/**
 * One cookie's value out of the request's own jar, or `""`.
 *
 * The jar, not the body: the body is what a stranger can write, and the point
 * of reading it here is to know whether *this browser* already holds a cookie
 * before minting one over the top of it.
 */
function fromJar(jar: string, name: string): string {
  const found = jar
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`));
  return found ? found.slice(name.length + 1) : "";
}

export function keepMetaCookies(
  body: Record<string, unknown>,
  now: number,
  jar = "",
): { name: string; value: string }[] {
  const out: { name: string; value: string }[] = [];
  // `_fbp` in order of preference: the pixel's own, then whatever this browser
  // is already holding, then a fresh one.
  //
  // The third case is the one that was missing. This function only ever
  // re-issued a value it was handed, so a browser where fbevents.js never ran
  // — blocked, or still loading when the visitor tapped through — had no
  // `_fbp` on the first beacon and no way to ever acquire one: every event for
  // the rest of that visit, and the purchase weeks later, went to Meta without
  // the highest-weight match key that costs the visitor nothing. Minting it
  // here fixes the whole visit at once, because the pixel reads this cookie
  // back and sends the same value if it later loads.
  //
  // The jar is what makes this safe to do on every beacon: a browser that
  // already has one keeps it, so a second event never renames the visitor
  // halfway through. See `mintFbp` in lib/capi.ts for why the browser does not
  // do this for itself.
  const fbp = typeof body.fbp === "string" ? body.fbp.trim() : "";
  const held = fromJar(jar, "_fbp");
  out.push({
    name: "_fbp",
    value: FBP_SHAPE.test(fbp) ? fbp : FBP_SHAPE.test(held) ? held : mintFbp(now),
  });

  const fbc = typeof body.fbc === "string" ? body.fbc.trim() : "";
  if (FBC_SHAPE.test(fbc)) {
    out.push({ name: "_fbc", value: fbc });
    return out;
  }
  const fbclid = typeof body.fbclid === "string" ? body.fbclid.trim() : "";
  if (FBCLID_SHAPE.test(fbclid)) {
    // The click's own time, not the moment this request arrived: the cookie
    // written here is read back and relayed for months afterwards.
    const rebuilt = synthesizeFbc(fbclid, clickTimeFromBody(body, now) ?? now);
    if (rebuilt) out.push({ name: "_fbc", value: rebuilt });
  }
  return out;
}

/**
 * The same consent rule as lib/funnel.ts, answered from the request itself.
 *
 * The client already refuses to send anything without consent, so in normal
 * operation this decides nothing. It is here for the cases where that is not
 * true and where the cost of being wrong is a report to Meta that cannot be
 * withdrawn: a page cached from before the strip shipped, a hand-made POST, a
 * browser whose stored answer was lost between the head script and the beacon.
 *
 * Nothing the *body* claims is consulted — a client that says "I consented" is
 * saying nothing. The three inputs are the request's own: the cookie the
 * browser sends back, the `Sec-GPC` header, and `x-vercel-ip-country` read
 * fresh rather than through the region cookie proxy.ts writes, because the
 * header is the platform's and the cookie is the client's to withhold. That
 * last difference is the one that matters: an EEA visitor whose browser drops
 * cookies has no region cookie and no stored answer, and the header is the
 * only thing left that knows to treat them as pending.
 */
function requestConsent(request: Request): "granted" | "denied" | "pending" {
  const jar = request.headers.get("cookie") ?? "";
  const found = jar
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${CONSENT_COOKIE}=`));
  return consentFrom({
    stored: found ? found.slice(CONSENT_COOKIE.length + 1) : null,
    region: consentRequiredIn(request.headers.get("x-vercel-ip-country"))
      ? REGION_CONSENT_REQUIRED
      : null,
    // The header spelling of `navigator.globalPrivacyControl`. Only "1".
    gpc: request.headers.get("sec-gpc") === "1",
  });
}

/** Always 204, for every outcome. See the note at the top of this file. */
const NOTED = (cookies: { name: string; value: string }[] = [], secure = true) => {
  const res = new NextResponse(null, { status: 204 });
  for (const { name, value } of cookies) {
    // Not HttpOnly: the pixel reads both back with `document.cookie`, and a
    // cookie it cannot read is one it will overwrite with a seven-day copy.
    res.cookies.set(name, value, {
      path: "/",
      maxAge: META_COOKIE_MAX_AGE_S,
      sameSite: "lax",
      secure,
      httpOnly: false,
    });
  }
  return res;
};

export async function POST(request: Request) {
  // Before the body is even read. A robot's event is not a small inaccuracy to
  // be cleaned up later: `relayEvent` below would report it to Meta, and a
  // conversion sent to the Conversions API cannot be taken back. See the
  // header of lib/crawler.ts for the visit that produced four phantom
  // `view_content` rows against one real one.
  if (isCrawler(request.headers.get("user-agent"))) return NOTED();

  // And before it too: an event this visitor has not agreed to is not a row to
  // be kept quietly and left out of the relay. The whole beacon is dropped —
  // no `funnel_events` row, no Meta report, and none of the `_fbp`/`_fbc`
  // cookies `NOTED` would otherwise re-issue, which is the half of this that
  // sets tracking state rather than reading it.
  if (requestConsent(request) !== "granted") return NOTED();

  let raw: string;
  try {
    raw = await request.text();
  } catch {
    return NOTED();
  }
  // Measured in bytes rather than characters: a string's `.length` counts
  // UTF-16 units, and a body of astral-plane characters weighs up to four
  // times what that number claims. The count is taken first and compared
  // second so the comparison reads in the unit the cap is named in.
  const bytes = new TextEncoder().encode(raw).length;
  if (bytes > MAX_BODY_BYTES) {
    console.error("[events] body over the cap, dropped");
    return NOTED();
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NOTED();
  }

  const row = rowFrom(body);
  if (!row) return NOTED();
  if (!withinCaps(typeof row.anon_id === "string" ? row.anon_id : null, Date.now())) return NOTED();

  // After the caps, so a loop of forgeries costs a map lookup rather than a
  // round trip to GoTrue each. The account is the token's, never the body's.
  const claimedEmail = (body as Record<string, unknown>).email;
  let email = typeof claimedEmail === "string" ? claimedEmail : null;
  if (SIGNED_IN_EVENTS.includes(row.event as FunnelEvent)) {
    const account = await signedInAccount(request);
    if (!account) return NOTED();
    row.user_id = account.id;
    email = account.email;
  }

  // The cookies are decided before the relay, not after it, because the relay
  // has to send the same `_fbp` this response is about to set. A value minted
  // here and not relayed would be a key Meta learns about one event late — and
  // the first event of a visit is the one this campaign optimises on.
  const cookies = keepMetaCookies(body as Record<string, unknown>, Date.now(), request.headers.get("cookie") ?? "");
  const fbp = cookies.find((c) => c.name === "_fbp")?.value ?? null;

  // The relay is started before the insert and awaited after it: telling Meta
  // and writing our own row are independent, and neither is a reason to wait
  // on the other. Both are best-effort, and neither can fail the response.
  const relay = relayEvent(request, body as Record<string, unknown>, row, fbp, email);

  const db = adminClient("events");
  if (db) {
    let { error } = await db.from("funnel_events").insert(row);
    // The one failure this route answers rather than reports: a name the
    // table's event check was created before. Asked once more, under a name it
    // does take. See `underAnAdmittedName`.
    const renamed = error ? underAnAdmittedName(row, error) : null;
    if (renamed) ({ error } = await db.from("funnel_events").insert(renamed));
    // Named rather than swallowed: the two failures that matter are the table
    // not existing (db/funnel-events.sql never run — 42P01) and a value the
    // check constraint refuses, and both are silent forever otherwise. The
    // event's own name is on the line because after a rename the row no longer
    // says it.
    if (error) console.error("[events] row dropped:", error.code, error.message, `(${String(row.event)})`);
  }

  await relay;
  // `Secure` everywhere but plain-http development, where the browser would
  // refuse to store it and the pixel's own copy would be the only one.
  const secure = new URL(request.url).protocol === "https:";
  return NOTED(cookies, secure);
}

/** The name every version of the table's event check has admitted. */
const ADMITTED_EVERYWHERE: FunnelEvent = "page_view";

/** What marks a `page_view` row as another event kept under that name. */
const KEPT_EVENT_PREFIX = "ev_";

/**
 * The same row under a name the table takes, when the table refused it for its
 * name and for nothing else. Null for every other failure.
 *
 * `funnel_events.event` is a closed list in a check constraint, and a table
 * that already exists keeps the list it was created with until somebody
 * re-runs db/funnel-events.sql against it. Production's was made before seven
 * of today's names — demo_sample, signup_submitted, share_created,
 * share_saved, first_study, return_visit, checkout_intent — so each of those
 * was refused with 23514, answered 204, and left one line in a log that is
 * kept for about an hour. Two of them cannot be sent again afterwards:
 * `first_study` fires once per account, ever, and `return_visit` is the only
 * row that says a reminder brought somebody back.
 *
 * So the row is kept as a `page_view` whose `refusal_code` says what it really
 * was: `ev_first_study`, or `ev_checkout_intent:pricing_page` where the event
 * had a label of its own. Everything else on it is unchanged — the same
 * `event_id`, browser, account, path, language, campaign — so it is the row
 * the event would have been, findable with
 * `event = '<name>' or refusal_code like 'ev\_<name>%'`. The price is paid by
 * every page-view count, which now has to leave these out; lib/funnel.ts and
 * db/funnel-events.sql both say so beside the column.
 *
 * It heals itself. This is only ever reached behind a refusal, so the day the
 * list is widened the first insert succeeds and the rows land under their own
 * names with no deploy.
 *
 * Deliberately narrow, because a second insert is a second round trip on the
 * cheapest request this app serves:
 *
 *  - 23514 only. A missing table (42P01) refuses any name, and a database that
 *    is down is not helped by being asked again.
 *  - The event check only, by the name Postgres gives it. A check on another
 *    column would refuse the renamed row for the same value.
 *  - Never for a row that already is a `page_view`: there is no other name.
 *
 * Meta hears nothing different. The relay is keyed on the name the browser
 * sent and none of the seven has a Conversions API name
 * (tests/funnel-log.test.ts holds that).
 */
function underAnAdmittedName(
  row: Record<string, unknown>,
  error: { code?: string; message?: string },
): Record<string, unknown> | null {
  if (error.code !== "23514") return null;
  if (!/\bfunnel_events_event_check\b/.test(error.message ?? "")) return null;
  if (row.event === ADMITTED_EVERYWHERE) return null;
  const own = typeof row.refusal_code === "string" && row.refusal_code ? `:${row.refusal_code}` : "";
  return {
    ...row,
    event: ADMITTED_EVERYWHERE,
    refusal_code: `${KEPT_EVENT_PREFIX}${String(row.event)}${own}`.slice(0, MAX_FIELD_CHARS),
  };
}

/**
 * The account behind a signed-in event's bearer token, or null.
 *
 * `requireAuth` answers with a response to send; this route sends 204 whatever
 * happens, so only the verdict is kept. A token GoTrue refused and a GoTrue
 * that couldn't be reached both drop the event — the second one is logged by
 * `requireAuth` itself.
 */
async function signedInAccount(request: Request): Promise<{ id: string; email: string | null } | null> {
  try {
    const { user } = await requireAuth(request);
    return user ? { id: user.id, email: user.email ?? null } : null;
  } catch (error) {
    console.error("[events] couldn't verify a signed-in event:", error);
    return null;
  }
}

/**
 * Forward to Meta, when this event is one of the three that go and the
 * environment has the keys. Resolves either way.
 *
 * The identity is assembled from the request the browser just made — its IP
 * and user agent are the real ones, which is the whole reason this relay runs
 * on the beacon rather than on a sweep over the table afterwards.
 */
async function relayEvent(
  request: Request,
  body: Record<string, unknown>,
  row: Record<string, unknown>,
  fbp: string | null,
  /** The verified account's address on a signed-in event, the body's otherwise. */
  email: string | null,
): Promise<void> {
  if (!capiConfigured()) return;
  if (!metaEventName(String(row.event))) return;
  try {
    await relayToMeta({
      event: String(row.event),
      eventId: typeof row.event_id === "string" ? row.event_id : null,
      value: typeof body.value === "number" ? body.value : null,
      currency: typeof body.currency === "string" ? body.currency : null,
      // The row holds a redacted pathname; Meta wants the page's absolute
      // address and reads anything else as no address at all.
      sourceUrl: sourceUrlFromPath(row.path),
      identity: {
        ip: clientIp(request),
        userAgent: request.headers.get("user-agent"),
        // The cookie this response is setting, which is the body's own value
        // whenever there was one and a server-minted one when there was not.
        fbp,
        fbc: typeof body.fbc === "string" ? body.fbc : null,
        fbclid: typeof row.fbclid === "string" ? row.fbclid : null,
        fbclidSeenAt: clickTimeFromBody(body, Date.now()),
        email,
        userId: typeof row.user_id === "string" ? row.user_id : null,
        // The browser's own id, and the only external_id a Lead can ever
        // carry. `reportLead` in app/try/page.tsx fires only for a visitor
        // with no account, so `row.user_id` is null on every single Lead —
        // which meant the one event this campaign optimises on reached Meta
        // with no external_id at all, and no way to be joined to the
        // registration or the purchase the same browser produced later.
        anonId: typeof row.anon_id === "string" ? row.anon_id : null,
      },
    });
  } catch (error) {
    // relayToMeta already resolves rather than rejecting; this is the belt for
    // the braces, because the one thing this route must never do is throw.
    console.error("[events] relay threw", error);
  }
}
