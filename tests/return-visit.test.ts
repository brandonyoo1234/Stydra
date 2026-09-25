/**
 * The event the rest of Wave 2 is judged against.
 *
 * Every retention change this wave ships — the reminder, the streak, the
 * countdown, the push that follows — is an argument that somebody comes back
 * who otherwise wouldn't, and until now the log could not see a return at all.
 * `page_view` fires for everybody on every page, so "came back" had to be
 * reconstructed by grouping a month of them by account and by day, which is a
 * query nobody runs.
 *
 * Two things make it a real event rather than a second page view, and both are
 * pinned here:
 *
 *   1. A day, not a visit. The hour a new student spends signing up, building a
 *      a pack and studying it is one day and zero returns.
 *   2. This visit's campaign, not the first touch. Every other event in the
 *      taxonomy answers "which advert bought this account"; if this one did
 *      too, every return by every student Meta ever sold us would be filed
 *      under that advert forever and the reminder channel would measure zero
 *      however well it worked.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { RETURN_VISIT_KEY, trackReturnVisit } from "../lib/return-visit";
import { ATTRIBUTION_KEY } from "../lib/attribution";
import { CAPI_EVENTS } from "../lib/capi";
import { CONSENT_COOKIE, CONSENT_KEY, FUNNEL_EVENTS } from "../lib/funnel";
import { scopedKey } from "../lib/user-scope";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";

const TODAY = "2026-09-18";
const YESTERDAY = "2026-09-17";
/** A sign-up instant on `YESTERDAY`, local. Midday, so no timezone moves it. */
const SIGNED_UP_YESTERDAY = new Date(2026, 8, 17, 12, 0, 0).toISOString();
const SIGNED_UP_TODAY = new Date(2026, 8, 18, 9, 0, 0).toISOString();

/** A localStorage that behaves, plus the switch that makes it a private mode. */
function fakeStorage() {
  const map = new Map<string, string>();
  let blocked = false;
  return {
    map,
    block: (on: boolean) => { blocked = on; },
    store: {
      getItem(k: string) { if (blocked) throw new Error("SecurityError"); return map.get(k) ?? null; },
      setItem(k: string, v: string) { if (blocked) throw new Error("QuotaExceededError"); map.set(k, v); },
      removeItem(k: string) { if (blocked) throw new Error("SecurityError"); map.delete(k); },
      key(i: number) { if (blocked) throw new Error("SecurityError"); return [...map.keys()][i] ?? null; },
      get length() { if (blocked) throw new Error("SecurityError"); return map.size; },
    },
  };
}

let storage: ReturnType<typeof fakeStorage>;
let sent: string[];

beforeEach(() => {
  storage = fakeStorage();
  sent = [];
  const g = globalThis as Record<string, unknown>;
  g.localStorage = storage.store;
  g.document = { cookie: "" };
  // `window.localStorage` and the bare global are two different reads in
  // lib/funnel.ts, and only one of them is the one consent and the stored
  // first touch go through. Both point at the same store here, or a test
  // that seeds either would pass by reaching neither.
  g.window = { location: { pathname: "/dashboard", search: "", href: "https://x/dashboard" }, localStorage: storage.store };
  Object.defineProperty(g, "navigator", { configurable: true, value: {
    sendBeacon: (_url: string, blob: Blob) => {
      sent.push((blob as unknown as { __body?: string }).__body ?? "");
      return true;
    },
  } });
  const RealBlob = globalThis.Blob;
  g.Blob = class extends RealBlob {
    __body: string;
    constructor(parts: BlobPart[], options?: BlobPropertyBag) {
      super(parts, options);
      this.__body = String(parts[0]);
    }
  };
});

/** The bodies that reached the beacon, parsed. */
function bodies(): Record<string, unknown>[] {
  return sent.map((b) => JSON.parse(b) as Record<string, unknown>);
}

function events(): string[] {
  return bodies().map((b) => String(b.event));
}

test("the day the account was made is not a day it came back", () => {
  // The whole hour of signing up, building a pack and studying it: one day,
  // zero returns. Counting it would make the number this wave is measured on
  // start at one for everybody.
  trackReturnVisit({ id: ALICE, created_at: SIGNED_UP_TODAY }, "", TODAY);
  assert.deepEqual(events(), []);
});

test("a student who signed up yesterday and opened the app today came back", () => {
  trackReturnVisit({ id: ALICE, created_at: SIGNED_UP_YESTERDAY }, "", TODAY);
  assert.deepEqual(events(), ["return_visit"]);
});

test("a return is counted once a day, however many pages are opened", () => {
  const user = { id: ALICE, created_at: SIGNED_UP_YESTERDAY };
  trackReturnVisit(user, "", TODAY);
  trackReturnVisit(user, "", TODAY);
  trackReturnVisit(user, "", TODAY);
  assert.deepEqual(events(), ["return_visit"]);
  assert.equal(storage.map.get(scopedKey(RETURN_VISIT_KEY, ALICE)!), TODAY);
});

test("the day after that is another return", () => {
  const user = { id: ALICE, created_at: SIGNED_UP_YESTERDAY };
  trackReturnVisit(user, "", YESTERDAY);
  trackReturnVisit(user, "", TODAY);
  assert.deepEqual(events(), ["return_visit"]);
  // Yesterday was the sign-up day and reported nothing; today is the first
  // return, and the mark yesterday left is what made it one.
  assert.equal(storage.map.get(scopedKey(RETURN_VISIT_KEY, ALICE)!), TODAY);
});

test("the mark is one account's, not the browser's", () => {
  // A school computer, where the second student's first morning back would
  // otherwise be swallowed by the first student having already been here today.
  trackReturnVisit({ id: ALICE, created_at: SIGNED_UP_YESTERDAY }, "", TODAY);
  trackReturnVisit({ id: BOB, created_at: SIGNED_UP_YESTERDAY }, "", TODAY);
  assert.deepEqual(events(), ["return_visit", "return_visit"]);
});

test("an account with no sign-up day is recorded silently and reported tomorrow", () => {
  // Nothing to compare against, so nothing is claimed — but the visit still
  // leaves the mark that makes the next day a return.
  const user = { id: ALICE };
  trackReturnVisit(user, "", YESTERDAY);
  assert.deepEqual(events(), []);
  trackReturnVisit(user, "", TODAY);
  assert.deepEqual(events(), ["return_visit"]);
});

// ── what brought them back, which is the point of the event ────────────────

test("the return carries the campaign of the visit that is happening now", () => {
  trackReturnVisit(
    { id: ALICE, created_at: SIGNED_UP_YESTERDAY },
    "?utm_source=reminder&utm_medium=push&utm_campaign=due-today",
    TODAY,
  );
  const body = bodies()[0];
  assert.equal(body.utm_source, "reminder");
  assert.equal(body.utm_medium, "push");
  assert.equal(body.utm_campaign, "due-today");
});

test("the advert that bought the account six weeks ago is not what brought them back", () => {
  // The defect this event is built to avoid, and it is silent: `trackFunnel`
  // fills every other event's campaign columns from the stored first touch, so
  // left alone every return by every student the campaign ever bought would be
  // reported as Meta's, and the reminder this wave is building would measure
  // zero however well it worked.
  storage.map.set(ATTRIBUTION_KEY, JSON.stringify({
    utm_source: "meta", utm_medium: "paid", utm_campaign: "adset-broad-en-t1",
    fbclid: "IwAR-old", landing_path: "/try", first_seen: "2026-08-01T00:00:00.000Z",
  }));
  trackReturnVisit({ id: ALICE, created_at: SIGNED_UP_YESTERDAY }, "", TODAY);
  const body = bodies()[0];
  assert.equal(body.event, "return_visit");
  for (const field of ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid"]) {
    assert.ok(!(field in body), `an untagged return reported ${field} from the first touch`);
  }
});

test("the first touch is still the first touch for everything else", () => {
  // The override is this one event's, not a change to the module. Asserted
  // through the same beacon so it is the shipped path and not a re-reading of
  // the source.
  storage.map.set(ATTRIBUTION_KEY, JSON.stringify({ utm_source: "meta", utm_medium: "paid" }));
  trackReturnVisit({ id: ALICE, created_at: SIGNED_UP_YESTERDAY }, "?utm_source=reminder", TODAY);
  assert.equal(bodies()[0].utm_source, "reminder");
  assert.equal(storage.map.get(ATTRIBUTION_KEY), JSON.stringify({ utm_source: "meta", utm_medium: "paid" }));
});

test("a visitor who refused the pixel produces nothing", () => {
  storage.map.set(CONSENT_KEY, "denied");
  (globalThis as Record<string, unknown>).document = { cookie: `${CONSENT_COOKIE}=denied` };
  trackReturnVisit({ id: ALICE, created_at: SIGNED_UP_YESTERDAY }, "?utm_source=pwa", TODAY);
  assert.deepEqual(events(), []);
});

test("return_visit is a denominator and never reaches Meta", () => {
  assert.ok((FUNNEL_EVENTS as readonly string[]).includes("return_visit"));
  assert.ok(!("return_visit" in CAPI_EVENTS), "an ad account cannot optimise on this");
});

test("the wrapper reads the query before it awaits the session", () => {
  // The one ordering that matters in the call site, and it is invisible: by the
  // time the auth SDK has answered, a signed-in student can already have been
  // replaced onto another route with a bare URL — and the query is the entire
  // answer to what brought them back.
  const code = withoutComments(src("app/loading-wrapper.tsx"));
  const read = code.indexOf("window.location.search");
  // The session is asked for inside lib/shell-session, and this is the call
  // that hands the wrapper's read to it.
  const session = code.indexOf("readShellSession(loadSupabase");
  const call = code.indexOf("trackReturnVisit(");
  assert.ok(read !== -1 && session !== -1 && call !== -1, "the return-visit wiring moved");
  assert.ok(read < session, "the query is read after the session is asked for, so it may be gone");
  // PREMISE CHANGED (w22): the report sits in lib/shell-session's
  // signedInSettle now, in the half that runs once per account, so that the
  // listener's TOKEN_REFRESHED reports a return too. It is written above the
  // read but runs only from `settle.in`, which is handed a user. So what is
  // checked is that the report is in that half, after the query is read, and
  // that nothing enters the settle before the session is asked for.
  const settle = code.indexOf("signedInSettle<");
  const once = code.indexOf("(user, client) => {", settle);
  const signedOut = code.indexOf("const settleSignedOut");
  assert.ok(settle !== -1 && once !== -1 && signedOut !== -1, "the signed-in settle moved");
  assert.ok(read < settle, "the settle that reports the return is made before the query is read");
  assert.ok(once < call && call < signedOut,
    "the return is reported from somewhere other than the settle's once-per-account half");
  const entered = code.indexOf("settle.in(");
  assert.ok(entered > session, "the return is reported before there is a user to report it for");
});
