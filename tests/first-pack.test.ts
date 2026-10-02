/**
 * The one event that says whether a paid click ever reached a real pack.
 *
 * `complete_registration` counts accounts, and an account is not the product.
 * About half of the accounts this app has ever created never made a pack, so a
 * campaign optimised on signups can look healthy while nobody is studying —
 * and at £10–20 a day that difference is the whole decision about whether to
 * keep spending. `first_pack` is the denominator that separates the two, which
 * is why it fires on an insert coming back and never on an auth event.
 *
 * `claim_lost` is its companion and the same kind of number: how many people
 * watched /try build a pack, cared enough to make an account for it, and
 * arrived without it. Neither has a Meta name — an ad account cannot optimise
 * on either, and would only learn to buy clicks that press a free button.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { FIRST_PACK_KEY, REGISTERED_KEY, markRegistered, trackFirstPack } from "../lib/first-pack";
import { CAPI_EVENTS } from "../lib/capi";
import { FUNNEL_EVENTS } from "../lib/funnel";
import { landingFor, signupDestination, safeInternalPath } from "../lib/safe-path";
import { scopedKey } from "../lib/user-scope";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";

// ── the once-per-account guard ────────────────────────────────────────────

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
  g.window = { location: { pathname: "/upload", search: "", href: "https://x/upload" } };
  // Defined rather than assigned: node's own `navigator` is a getter-only
  // property, and this needs to be the browser's for the length of a test.
  Object.defineProperty(g, "navigator", { configurable: true, value: {
    sendBeacon: (_url: string, blob: Blob) => {
      // Recorded synchronously as the JSON it is: the browser's beacon is
      // fire-and-forget, so nothing here can await the body later.
      sent.push((blob as unknown as { __body?: string }).__body ?? "");
      return true;
    },
  } });
  // Blob doesn't expose its bytes synchronously, and the event name is the
  // whole of what these tests read. The stamp survives the constructor.
  const RealBlob = globalThis.Blob;
  g.Blob = class extends RealBlob {
    __body: string;
    constructor(parts: BlobPart[], options?: BlobPropertyBag) {
      super(parts, options);
      this.__body = String(parts[0]);
    }
  };
});

function events(): string[] {
  return sent.map((body) => (JSON.parse(body) as { event: string }).event);
}

test("a first pack is counted once, however many times it is announced", () => {
  trackFirstPack(ALICE);
  trackFirstPack(ALICE);
  trackFirstPack(ALICE);
  assert.deepEqual(events(), ["first_pack"]);
});

test("the mark is one account's, not the browser's", () => {
  // A school computer. The second student's first pack is still their first,
  // and an unscoped mark would swallow the only event that says an advert
  // reached one.
  trackFirstPack(ALICE);
  trackFirstPack(BOB);
  assert.deepEqual(events(), ["first_pack", "first_pack"]);
  assert.ok(storage.map.has(scopedKey(FIRST_PACK_KEY, ALICE)!));
  assert.ok(storage.map.has(scopedKey(FIRST_PACK_KEY, BOB)!));
});

test("no account is no event, rather than an event about nobody", () => {
  for (const nobody of [null, undefined, ""]) trackFirstPack(nobody);
  assert.deepEqual(events(), []);
  assert.equal(storage.map.size, 0);
});

test("a browser that refuses storage still reports the pack", () => {
  // Both directions fail soft. A private mode that can't remember costs a
  // duplicate row, which the readout drops; a private mode that made this
  // return early would cost the event, which nothing gets back.
  storage.block(true);
  trackFirstPack(ALICE);
  trackFirstPack(ALICE);
  assert.deepEqual(events(), ["first_pack", "first_pack"]);
});

// ── the other once-per-account mark, the one that costs money ─────────────
//
// `complete_registration` used to fire in one place, the username save at the
// end of /onboarding, which counts the accounts that *finish* rather than the
// accounts that exist — so a stranger who signed up, claimed their pack and
// closed the tab was a registration the ad account never learned it bought.
// /claim reports it too now, and two reporters seconds apart is exactly how a
// CompleteRegistration gets counted twice and teaches an ad set that half the
// audience converts at double the rate it does.
//
// The ids below are fresh per test on purpose: the latch's first guard is a
// module-level set, which is the whole point of it and does not reset between
// tests in one file any more than it resets between two screens in one
// document.

test("an account is one registration, whichever screen reports it first", () => {
  const claimSaw = "aaaaaaaa-0000-4000-8000-000000000001";
  assert.equal(markRegistered(claimSaw), true, "the first reporter is silenced");
  assert.equal(markRegistered(claimSaw), false, "onboarding reports the same account again");
  assert.ok(storage.map.has(scopedKey(REGISTERED_KEY, claimSaw)!));
});

test("the registration mark is one account's, not the browser's", () => {
  // Same school computer as above. The second student's signup is a real
  // registration and an unscoped mark would eat it.
  assert.equal(markRegistered("aaaaaaaa-0000-4000-8000-000000000002"), true);
  assert.equal(markRegistered("aaaaaaaa-0000-4000-8000-000000000003"), true);
});

test("a browser that already knows this account doesn't report it again", () => {
  // The visit after the one that signed up: the module set is empty, and
  // storage is the half of the latch that outlives the document.
  const returning = "aaaaaaaa-0000-4000-8000-000000000004";
  storage.map.set(scopedKey(REGISTERED_KEY, returning)!, "1");
  assert.equal(markRegistered(returning), false);
});

test("a webview with no storage still reports the account exactly once", () => {
  // This is the browser the funnel actually runs in — an in-app webview with
  // storage partitioned or refused — and it is where the second guard earns
  // its place: /claim replaces to /onboarding client-side, without a reload,
  // so the set is still holding when the second reporter asks.
  const inWebview = "aaaaaaaa-0000-4000-8000-000000000005";
  storage.block(true);
  assert.equal(markRegistered(inWebview), true);
  assert.equal(markRegistered(inWebview), false);
});

test("no account is not one account everybody shares", () => {
  // Unlike first_pack, this fails towards sending: an id-less caller gets a
  // yes every time rather than a latch that swallows the next real signup.
  for (const nobody of [null, undefined, ""]) assert.equal(markRegistered(nobody), true);
  assert.equal(storage.map.size, 0);
});

test("both reporters go through the latch, and neither invents its own", () => {
  for (const file of ["app/claim/page.tsx", "app/onboarding/page.tsx"]) {
    const body = withoutComments(src(file));
    const fires = body.match(/track\("complete_registration"/g) ?? [];
    assert.equal(fires.length, 1, `${file} reports the registration ${fires.length} times`);
    const guard = body.indexOf("markRegistered(");
    assert.ok(guard > 0, `${file} reports a registration nothing counts`);
    assert.ok(guard < body.indexOf('track("complete_registration"'), `${file} fires before it checks`);
  }
});

// ── what the two events are, and are not ──────────────────────────────────

test("neither event is something an ad account can optimise on", () => {
  for (const event of ["first_pack", "claim_lost"]) {
    assert.ok((FUNNEL_EVENTS as readonly string[]).includes(event), `${event} is not in the taxonomy`);
    assert.equal(CAPI_EVENTS[event], undefined, `${event} has a Meta name`);
  }
});

// ── where they fire ───────────────────────────────────────────────────────

test("every place a first pack lands says so, on the insert and not before", () => {
  // Two writes create a first pack of the student's own: the /try pack a new
  // account claims, and a generation from /upload. Both have to fire it,
  // because a funnel that counts only one of them reads as a product half of
  // its users never reached.
  const sites: [string, string][] = [
    ["app/claim/page.tsx", "trackFirstPack(userId);"],
    ["app/upload/page.tsx", "trackFirstPack(uid);"],
  ];
  for (const [file, call] of sites) {
    const body = withoutComments(src(file));
    assert.ok(body.includes(call), `${file} never counts the pack it just wrote`);
    // After the row came back. A pack that streamed and then failed to save is
    // not a pack this account has.
    if (file !== "app/claim/page.tsx") continue;
    const fired = body.indexOf(call);
    const insert = body.indexOf(".insert(");
    assert.ok(insert > 0 && fired > insert, `${file} counts the pack before the insert answers`);
  }
  // /upload lands a pack three ways — the save after a generation, the retry
  // after that save failed, and the mount finding the row an insert left when
  // its answer was lost — and each is somebody's first. Each call sits behind
  // the line that says a row exists: the insert's own answer, the retry's
  // (`savePackOnce`, which inserts or finds), or the id the lookup returned.
  const upload = withoutComments(src("app/upload/page.tsx"));
  const landed = ["} else if (savedData) {", "if (!once.ok) {", "if (arriving.savedAs === null) {"];
  const fires = [...upload.matchAll(/trackFirstPack\(uid\);/g)];
  assert.equal(fires.length, 3, "one of /upload's three save paths doesn't count");
  const behind = fires.map((m) => {
    const before = upload.slice(0, m.index);
    const at = landed.map((mark) => before.lastIndexOf(mark));
    const nearest = Math.max(...at);
    assert.ok(nearest !== -1 && m.index - nearest < 900, "app/upload/page.tsx counts the pack before the insert answers");
    return landed[at.indexOf(nearest)];
  });
  assert.deepEqual([...behind].sort(), [...landed].sort(), "a pack is counted somewhere other than behind a row that exists");
  // Not on an auth event anywhere, and not on the canned sample pack: both are
  // one tap away for everyone, and the event exists to count the accounts that
  // got past them to material of their own.
  for (const file of ["app/auth/page.tsx", "app/onboarding/page.tsx", "components/DemoPackOffer.tsx"]) {
    assert.doesNotMatch(withoutComments(src(file)), /trackFirstPack/, `${file} counts a signup as a pack`);
  }
});

test("the lost carry-over is counted where both routes to it arrive", () => {
  // Two ways in and only one goes through /claim: CARRY_LOST_SIGNUP in
  // app/try/page.tsx sends the visitor straight to /upload when the demo can
  // already see the pack is gone. /upload is where both land.
  const upload = withoutComments(src("app/upload/page.tsx"));
  assert.match(upload, /track\("claim_lost"\)/, "nothing counts the visitors who arrive empty-handed");
  const fire = upload.indexOf('track("claim_lost")');
  const guarded = upload.slice(upload.indexOf("claimLostLogged"), fire);
  assert.match(guarded, /if \(!carryLost \|\| claimLostLogged\.current\) return;/, "it fires for everyone");
  // A ref, because React runs effects twice in development and the log should
  // not be counting how the app was built.
  assert.match(guarded, /claimLostLogged\.current = true;/);
  assert.doesNotMatch(withoutComments(src("app/claim/page.tsx")), /claim_lost/, "counted twice for one visitor");
});

// ── the offer they get instead ────────────────────────────────────────────

test("the empty-handed visitor is offered the same pack signup offers", () => {
  // Not a copy of the button: the same component. A second copy drifts within
  // a release — a different label, a locale story that only one of them keeps,
  // an insert that forgets to count.
  const upload = withoutComments(src("app/upload/page.tsx"));
  const notice = /\{carryLost && \(([\s\S]{0,900}?)\n {12}\)\}/.exec(upload);
  assert.ok(notice, "the carry-lost notice is gone");
  assert.match(notice[1], /<DemoPackOffer userId=\{userId\} \/>/, "they are told what happened and offered nothing");
  assert.match(withoutComments(src("app/onboarding/page.tsx")), /<DemoPackOffer/, "signup makes a different offer now");
});

// ── the advert survives the detour ────────────────────────────────────────

test("the advert's own parameters survive the walk through signup", () => {
  // The attribution this app keeps is captured at first touch and held in
  // storage, so none of this is load-bearing for the readout. It is
  // load-bearing for the pixel: `_fbc` is rebuilt from an fbclid that is still
  // in the URL, and a redirect that drops the query is a click Meta cannot
  // match to the conversion it paid for.
  const landed = "/upload?carry=lost&fbclid=abc123&utm_campaign=launch";
  assert.equal(signupDestination("/claim"), "/claim");
  const viaOnboarding = new URL(`https://x${landingFor(null, landed)}`);
  assert.equal(viaOnboarding.pathname, "/onboarding");
  assert.equal(safeInternalPath(viaOnboarding.searchParams.get("next")), landed);
  // And the account that already has a username goes straight there with the
  // query intact rather than to a bare path.
  assert.equal(landingFor("hana", landed), landed);
  // signupDestination hands anything that isn't /claim to the same builder, so
  // an ad click that signs in from a deep link keeps its parameters too.
  const direct = new URL(`https://x${signupDestination(landed)}`);
  assert.equal(safeInternalPath(direct.searchParams.get("next")), landed);
});
