/**
 * The handoff: one press in an app's in-app browser that opens the page in the
 * phone's real browser, still signed in (lib/handoff.ts has the whole flow).
 *
 * A sign-in link is a credential for the length of its life, so most of what
 * is held here is where it may and may not go: only after the `#`, never to
 * another origin, never to the clipboard, never spent twice or silently for a
 * different account, and gone from the address before the page's analytics can
 * read it. The escape addresses are held to the exact string, because the apps
 * that honour them match on the exact string. The route's half — who the link
 * is minted for, and what reaches a log — is tests/handoff-route.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import ts from "typescript";

import { block } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { urlWithLangParam } from "../lib/i18n/config";
import { splitAddress } from "../lib/account-address";
import {
  androidIntentUrl,
  checkedHandoffUrl,
  decideArrival,
  escapeKind,
  escapeUrl,
  forgetHandoffFragment,
  HANDOFF_DEFAULT_NEXT,
  HANDOFF_PATH,
  HANDOFF_STRIP_SCRIPT,
  HANDOFF_STUCK_MS,
  handoffDay,
  handoffNext,
  handoffUrl,
  iosEscapeUrl,
  leaveFor,
  parseHandoff,
  readHandoffFragment,
  redeemHandoff,
  type Arrival,
  type ArrivalAuth,
} from "../lib/handoff";
import { signInHref } from "../lib/safe-path";
import { copyLinkFor, ONE_SHOT_PARAMS } from "../lib/return-link";
import { UPGRADED_PARAM, arrivedFromCheckout } from "../lib/plan-refresh";
import { pixelLoadsOn, pixelMaySeeQuery } from "../lib/pixel-boot";
import robots from "../app/robots";

const ROOT = join(__dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const ORIGIN = "https://stydra.xyz";
// The shape GoTrue answers today: 56 hex characters.
const TOKEN = "0f3c9a1be2d47c5a8e6b0d9f1a2c3e4b5d6f708192a3b4c5d6e7f809";
const USER = "7c1e5a2b-3d4f-4a6b-8c9d-0e1f2a3b4c5d";
const OTHER = "11111111-2222-3333-4444-555555555555";

const UA = {
  instagramAndroid:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/128.0.6613.127 Mobile Safari/537.36 Instagram 347.0.0.36.89 Android (34/14; 420dpi; 1080x2400; Google/google; Pixel 8; shiba; shiba; en_US; 634108168)",
  instagramIOS:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 347.0.0.25.108 (iPhone15,3; iOS 17_6; en_US; en; scale=3.00; 1290x2796; 634108168)",
  facebookIOS:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/476.0.0.36.109;FBBV/650000000;FBDV/iPhone15,3;FBMD/iPhone;FBSN/iOS;FBSV/17.6;FBSS/3;FBCR/;FBID/phone;FBLC/en_US;FBOP/5]",
  desktop:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
};

const link = (next = "/pack/abc", day: string | null = "2026-09-28") =>
  handoffUrl(ORIGIN, { token: TOKEN, userId: USER, next, day });

// ── the link ────────────────────────────────────────────────────────────────

test("the token travels only in the fragment, which no server and no Referer sees", () => {
  const url = link();
  assert.ok(url, "a well-formed link was refused");
  const u = new URL(url);
  assert.equal(u.origin, ORIGIN);
  assert.equal(u.pathname, HANDOFF_PATH);
  assert.equal(u.search, "", "anything in the query is in a request log");
  assert.ok(u.hash.includes(TOKEN));
  assert.ok(!url.split("#")[0].includes(TOKEN));
  const h = parseHandoff(u.hash);
  assert.deepEqual(h, { token: TOKEN, userId: USER, next: "/pack/abc", day: "2026-09-28" });
});

test("the link only ever sends a student to a page on this site", () => {
  for (const next of ["//evil.com", "https://evil.com", "/\\evil.com", "javascript:alert(1)", "evil.com", ""]) {
    assert.equal(handoffNext(next), null, `${next} was accepted as a destination`);
    assert.equal(link(next), null, `a link was minted headed for ${next}`);
  }
  // Nor to the handoff page itself: a loop with nothing in it.
  assert.equal(handoffNext("/continue"), null);
  assert.equal(handoffNext("/continue/x"), null);
  assert.equal(handoffNext("/continue?x=1"), null);
  // A fragment on the destination is dropped rather than carried into ours.
  assert.equal(handoffNext("/pack/abc#h=x"), "/pack/abc");
  assert.equal(handoffNext("/pack/abc?study=1"), "/pack/abc?study=1");
  assert.equal(handoffNext("/" + "a".repeat(600)), null);
  assert.equal(handoffNext(42), null);
});

/**
 * Spellings of another host that start with one slash, so `safeInternalPath`
 * passes them as written, and that a browser resolves to the path
 * `//evil.com/x`. /continue's Continue link prefetches its `next` on render,
 * and Next builds that fetch as `new URL(pathname + search, location.origin)`
 * (next/dist/client/components/segment-cache/cache.js), which reads
 * `//evil.com/x` as the host evil.com. The last two have no dot in the host,
 * which is what `isPagePath` alone would let through.
 */
const OTHER_HOSTS = [
  "/..//evil.com/x",
  "/%2e%2e//evil.com/x",
  "/%2E%2E//evil.com/x",
  "/.%2e//evil.com/x",
  "/.//evil.com/x",
  "/./\\evil.com/x",
  "/pack/../..//evil.com/x",
  "/..//3232235777/x",
  "/.//evil/x",
];

test("a destination that resolves to another host is refused, however it is spelled", () => {
  for (const next of OTHER_HOSTS) {
    assert.equal(handoffNext(next), null, `${next} was accepted as a destination`);
    assert.equal(link(next), null, `a link was minted headed for ${next}`);
    assert.equal(parseHandoff(`next=${encodeURIComponent(next)}`).next, HANDOFF_DEFAULT_NEXT, `/continue would go to ${next}`);
  }
  // Nor a route handler, which the Continue link would GET ahead of any press.
  for (const next of ["/api/handoff", "/pack/../api/x", "/%61pi/x", "/_next/static/x"]) {
    assert.equal(handoffNext(next), null, `${next} was accepted as a page`);
  }
  // What comes back is written the one way it resolves, so the link, /auth's
  // `?redirect=` and the calendar event all name the same page.
  assert.equal(handoffNext("/pack/../dashboard"), "/dashboard");
  assert.equal(handoffNext("/%63ontinue"), null, "the handoff page, escaped, is still the handoff page");
});

test("every destination the link accepts is a page on this site the way Next's prefetch reads it", () => {
  const leads = ["/", "/.", "/..", "/%2e", "/%2e%2e", "/.%2e", "/pack/..", "/pack/%2e%2e", "/pack/.", "/a/b/../.."];
  const joins = ["/", "\\", "//", "/\\", "\\/", "%2f", "%5c", ""];
  const tails = ["evil.com/x", "3232235777/x", "evil/x", "pack/abc?study=1", "dashboard"];
  const corpus = [...OTHER_HOSTS, ...leads.flatMap((a) => joins.flatMap((b) => tails.map((c) => `${a}${b}${c}`)))];
  let accepted = 0;
  for (const value of corpus) {
    const next = handoffNext(value);
    if (next === null) continue;
    accepted++;
    const at = new URL(next, `${ORIGIN}${HANDOFF_PATH}`);
    assert.equal(at.origin, ORIGIN, `${value} → ${next} leaves the site`);
    assert.equal(`${at.pathname}${at.search}`, next, `${value} → ${next} is not written the way it resolves`);
    assert.equal(new URL(`${at.pathname}${at.search}`, ORIGIN).origin, ORIGIN, `${value} → ${next} prefetches another host`);
  }
  // The corpus has real pages in it, so this is not a check that passes by
  // refusing everything.
  assert.ok(accepted >= 10, `only ${accepted} of the corpus read as pages`);
});

test("a signed-in browser given only a hostile destination goes to the dashboard", async () => {
  // No token needed: the reviewer's case was a signed-in student opening a
  // link somebody else wrote, with nothing pressed.
  for (const next of OTHER_HOSTS) {
    const a = auth(USER, "ok");
    const out = await decideArrival(`next=${encodeURIComponent(next)}`, a.stand, () => {});
    assert.deepEqual(out, { phase: "ready", userId: USER, email: null, next: HANDOFF_DEFAULT_NEXT, day: null }, next);
  }
});

test("only a token and an account id of the right shape make a link", () => {
  assert.equal(handoffUrl(ORIGIN, { token: "short", userId: USER, next: "/dashboard" }), null);
  assert.equal(handoffUrl(ORIGIN, { token: `${TOKEN}&next=//evil.com`, userId: USER, next: "/dashboard" }), null);
  assert.equal(handoffUrl(ORIGIN, { token: TOKEN, userId: "a b", next: "/dashboard" }), null);
});

test("a review day is a real calendar day or nothing", () => {
  assert.equal(handoffDay("2026-09-28"), "2026-09-28");
  assert.equal(handoffDay("2028-02-29"), "2028-02-29");
  for (const bad of ["2026-02-30", "2026-13-01", "2026-9-28", "2026-09-28T00:00:00Z", "tomorrow", 20260928, null]) {
    assert.equal(handoffDay(bad), null, `${String(bad)} was read as a day`);
  }
  assert.ok(!link("/pack/abc", "2026-02-30")!.includes("d="));
});

test("a fragment that isn't ours reads as no token, headed for the dashboard", () => {
  assert.deepEqual(parseHandoff(""), { token: null, userId: null, next: HANDOFF_DEFAULT_NEXT, day: null });
  assert.deepEqual(parseHandoff("#h=x&next=//evil.com&d=soon"), {
    token: null,
    userId: null,
    next: HANDOFF_DEFAULT_NEXT,
    day: null,
  });
});

test("the press follows only a handoff link on its own origin", () => {
  const url = link()!;
  assert.equal(checkedHandoffUrl(url, ORIGIN), url);
  assert.equal(checkedHandoffUrl(url, "https://stydra.vercel.app"), null, "another origin");
  assert.equal(checkedHandoffUrl(url.replace("/continue", "/dashboard"), ORIGIN), null, "another page");
  assert.equal(checkedHandoffUrl(url.replace("https://", "https://a:b@"), ORIGIN), null, "credentials");
  assert.equal(checkedHandoffUrl(url.split("#")[0], ORIGIN), null, "no token");
  assert.equal(checkedHandoffUrl("javascript:alert(1)", ORIGIN), null);
  assert.equal(checkedHandoffUrl(undefined, ORIGIN), null);
  assert.equal(checkedHandoffUrl({ url }, ORIGIN), null);
});

// ── the way out ─────────────────────────────────────────────────────────────

test("only a phone gets the press, and each gets its own way out", () => {
  assert.equal(escapeKind(UA.instagramAndroid), "android");
  assert.equal(escapeKind(UA.instagramIOS), "ios");
  assert.equal(escapeKind(UA.facebookIOS), "ios");
  assert.equal(escapeKind(UA.desktop), null);
  assert.equal(escapeKind(""), null);
  assert.equal(escapeKind(undefined), null);
});

test("Android asks for Chrome with an intent that keeps the fragment", () => {
  const url = `${ORIGIN}/continue?lang=si#h=${TOKEN}&u=${USER}&next=%2Fdashboard`;
  assert.equal(
    androidIntentUrl(url),
    `intent://stydra.xyz/continue?lang=si#h=${TOKEN}&u=${USER}&next=%2Fdashboard#Intent;scheme=https;package=com.android.chrome;end`,
  );
  assert.equal(escapeUrl("android", url, UA.instagramAndroid), androidIntentUrl(url));
  // No fallback URL: the only page it could name is this webview's, where the
  // token would be spent for nothing.
  assert.ok(!androidIntentUrl(url).includes("browser_fallback_url"));
});

test("iOS asks Instagram for its external browser, and Safari directly everywhere else", () => {
  const url = `${ORIGIN}/continue#h=${TOKEN}&u=${USER}&next=%2Fdashboard`;
  assert.equal(iosEscapeUrl(url, UA.instagramIOS), `instagram://extbrowser/?url=${encodeURIComponent(url)}`);
  assert.equal(iosEscapeUrl(url, UA.facebookIOS), `x-safari-${url}`);
  assert.ok(iosEscapeUrl(url, UA.facebookIOS).startsWith("x-safari-https://stydra.xyz/continue#h="));
  assert.equal(escapeUrl("ios", url, UA.instagramIOS), iosEscapeUrl(url, UA.instagramIOS));
});

/** Enough of a window for `leaveFor`: its listeners, one timer, and where it went. */
function fakeWindow() {
  const on = new Map<string, Set<() => void>>();
  const onDoc = new Map<string, Set<() => void>>();
  const add = (m: Map<string, Set<() => void>>) => (type: string, f: () => void) => {
    if (!m.has(type)) m.set(type, new Set());
    m.get(type)!.add(f);
  };
  const remove = (m: Map<string, Set<() => void>>) => (type: string, f: () => void) => m.get(type)?.delete(f);
  let timer: { f: () => void; ms: number } | null = null;
  const assigned: string[] = [];
  const document = { visibilityState: "visible", addEventListener: add(onDoc), removeEventListener: remove(onDoc) };
  const w = {
    document,
    addEventListener: add(on),
    removeEventListener: remove(on),
    setTimeout: (f: () => void, ms: number) => {
      timer = { f, ms };
      return 1;
    },
    clearTimeout: () => {
      timer = null;
    },
    location: { assign: (to: string) => assigned.push(to) },
  };
  return {
    w: w as unknown as Window,
    assigned,
    timerMs: () => timer?.ms,
    tick: () => timer?.f(),
    fire: (type: string) => on.get(type)?.forEach((f) => f()),
    hide: () => {
      document.visibilityState = "hidden";
      onDoc.get("visibilitychange")?.forEach((f) => f());
    },
    listening: () => [...on.values(), ...onDoc.values()].reduce((n, s) => n + s.size, 0),
  };
}

test("a press the app swallows says so, and one that leaves says nothing", () => {
  // Stuck: nothing hid the page before the wait ran out.
  const stuck = fakeWindow();
  let said = 0;
  leaveFor("intent://x#Intent;end", () => said++, undefined, stuck.w);
  assert.deepEqual(stuck.assigned, ["intent://x#Intent;end"]);
  assert.equal(stuck.timerMs(), HANDOFF_STUCK_MS);
  stuck.tick();
  assert.equal(said, 1);
  assert.equal(stuck.listening(), 0, "the listeners outlived the wait");

  // Each of the three ways a page leaves counts as leaving.
  for (const leave of ["hide", "pagehide", "blur"] as const) {
    const left = fakeWindow();
    let wrong = 0;
    leaveFor("x-safari-https://stydra.xyz/continue", () => wrong++, undefined, left.w);
    if (leave === "hide") left.hide();
    else left.fire(leave);
    left.tick();
    assert.equal(wrong, 0, `a page that went (${leave}) was told it was stuck`);
  }

  // A strip that goes away mid-wait stops waiting.
  const gone = fakeWindow();
  let late = 0;
  const cancel = leaveFor("intent://x", () => late++, undefined, gone.w);
  cancel();
  gone.tick();
  assert.equal(late, 0);
  assert.equal(gone.listening(), 0);
});

// ── the arrival ─────────────────────────────────────────────────────────────

/** A location and history the strip script can run against, as in a parsing document. */
function parsingDocument(hash: string) {
  const replaced: string[] = [];
  const ctx: Record<string, unknown> = {
    location: { hash, pathname: "/continue", search: "?lang=si" },
    history: {
      state: null,
      replaceState(_s: unknown, _t: string, url: string) {
        replaced.push(url);
        (ctx.location as { hash: string }).hash = "";
      },
    },
  };
  ctx.window = ctx;
  return { ctx, replaced };
}

test("the fragment is off the address before anything else on the page runs", () => {
  const fragment = `h=${TOKEN}&u=${USER}&next=%2Fdashboard`;
  const { ctx, replaced } = parsingDocument(`#${fragment}`);
  vm.runInNewContext(HANDOFF_STRIP_SCRIPT, ctx);
  assert.deepEqual(replaced, ["/continue?lang=si"], "the address still carries the token");
  assert.equal(ctx.__stydraHandoff, fragment);

  // The page reads what the script kept, as often as it asks.
  const w = ctx as unknown as Window;
  assert.equal(readHandoffFragment(w), fragment);
  assert.equal(readHandoffFragment(w), fragment);
  forgetHandoffFragment(w);
  assert.equal(readHandoffFragment(w), "");

  // No fragment: nothing touched.
  const bare = parsingDocument("");
  vm.runInNewContext(HANDOFF_STRIP_SCRIPT, bare.ctx);
  assert.deepEqual(bare.replaced, []);
});

test("a page whose strip script didn't run still takes the fragment off itself", () => {
  const fragment = `h=${TOKEN}&u=${USER}`;
  const { ctx, replaced } = parsingDocument(`#${fragment}`);
  const w = ctx as unknown as Window;
  assert.equal(readHandoffFragment(w), fragment);
  assert.deepEqual(replaced, ["/continue?lang=si"]);
  assert.equal(readHandoffFragment(w), fragment, "a second read lost it");
});

test("nothing that reads the address on /continue can see the token", () => {
  // The pixel neither loads there nor fires from a fragment carrying a value.
  assert.equal(pixelLoadsOn(HANDOFF_PATH), false);
  assert.equal(pixelMaySeeQuery(`#h=${TOKEN}&u=${USER}`), false);
  // And crawlers are told twice.
  const rules = robots().rules;
  const disallow = (Array.isArray(rules) ? rules : [rules]).flatMap((r) => r.disallow ?? []);
  assert.ok(disallow.includes(HANDOFF_PATH), "robots.txt no longer disallows /continue");
  const layout = src("app/continue/layout.tsx");
  assert.match(layout, /robots:\s*\{\s*index:\s*false,\s*follow:\s*false\s*\}/);
  assert.match(layout, /referrer:\s*"no-referrer"/);
  assert.match(layout, /__html:\s*HANDOFF_STRIP_SCRIPT/);
});

/** A stand-in for `supabase.auth`: who is signed in here, and how GoTrue answers a token. */
function auth(here: string | null, answer: "ok" | "refused", as = USER, email?: string | null) {
  const calls: string[] = [];
  const stand: ArrivalAuth = {
    async getSession() {
      calls.push("getSession");
      return { data: { session: here ? { user: { id: here, email } } : null } };
    },
    async verifyOtp(p) {
      calls.push(`verifyOtp ${p.type} ${p.token_hash === TOKEN ? "TOKEN" : p.token_hash}`);
      return answer === "ok"
        ? { data: { session: { user: { id: as, email } } }, error: null }
        : { data: { session: null }, error: new Error("Email link is invalid or has expired") };
    },
  };
  return { calls, stand };
}

const fragmentOf = (url: string | null) => new URL(url!).hash.slice(1);

test("a browser with no session is signed in by the token, once", async () => {
  const a = auth(null, "ok");
  let announced = 0;
  const out = await decideArrival(fragmentOf(link()), a.stand, () => announced++);
  assert.deepEqual(out, { phase: "ready", userId: USER, email: null, next: "/pack/abc", day: "2026-09-28" });
  assert.deepEqual(a.calls, ["getSession", "verifyOtp email TOKEN"]);
  assert.equal(announced, 1, "the shell was never told it is signed in now");
});

test("a token GoTrue refuses sends the student to sign in, headed where they were", async () => {
  const a = auth(null, "refused");
  let announced = 0;
  const out = await decideArrival(fragmentOf(link()), a.stand, () => announced++);
  assert.deepEqual(out, { phase: "expired", next: "/pack/abc" });
  assert.equal(announced, 0);
  assert.equal(signInHref("/pack/abc"), "/auth?redirect=%2Fpack%2Fabc");
  assert.match(src("app/continue/page.tsx"), /href=\{signInHref\(state\.next\)\}/);

  // No token at all: nothing is spent and the answer is the same.
  const none = auth(null, "ok");
  assert.deepEqual(await decideArrival("next=%2Fpack%2Fabc", none.stand, () => {}), { phase: "expired", next: "/pack/abc" });
  assert.deepEqual(none.calls, ["getSession"]);
});

test("the same account already signed in here keeps its session and the token goes unspent", async () => {
  const a = auth(USER, "ok");
  const out = await decideArrival(fragmentOf(link()), a.stand, () => {});
  assert.deepEqual(out, { phase: "ready", userId: USER, email: null, next: "/pack/abc", day: "2026-09-28" });
  assert.deepEqual(a.calls, ["getSession"]);
});

test("another account signed in here is asked, never switched silently", async () => {
  const a = auth(OTHER, "ok");
  let announced = 0;
  const out = await decideArrival(fragmentOf(link()), a.stand, () => announced++);
  assert.equal(out.phase, "other");
  assert.deepEqual(a.calls, ["getSession"], "the token was spent without asking");
  assert.equal(announced, 0);

  // The press that says "switch" is what spends it.
  if (out.phase !== "other") return;
  const switched = await redeemHandoff(out.handoff, a.stand, () => announced++);
  assert.deepEqual(switched, { phase: "ready", userId: USER, email: null, next: "/pack/abc", day: "2026-09-28" });
  assert.equal(announced, 1);
});

// ── as whom ─────────────────────────────────────────────────────────────────

const ADDRESS = "sender@example.com";
const emailOf = (a: Arrival) => (a.phase === "ready" ? a.email : `not ready: ${a.phase}`);

test("a browser the token signs in is told whose account that is", async () => {
  const a = auth(null, "ok", USER, ADDRESS);
  const out = await decideArrival(fragmentOf(link()), a.stand, () => {});
  assert.deepEqual(out, { phase: "ready", userId: USER, email: ADDRESS, next: "/pack/abc", day: "2026-09-28" });
  assert.deepEqual(a.calls, ["getSession", "verifyOtp email TOKEN"]);

  // Spent directly, as the press that says "switch" does.
  const direct = await redeemHandoff(parseHandoff(fragmentOf(link())), auth(OTHER, "ok", USER, ADDRESS).stand, () => {});
  assert.equal(emailOf(direct), ADDRESS, "the switch press signs in without saying as whom");
});

test("a session already here is named too, with a token for it or with none", async () => {
  const same = auth(USER, "ok", USER, ADDRESS);
  assert.equal(emailOf(await decideArrival(fragmentOf(link()), same.stand, () => {})), ADDRESS);
  assert.deepEqual(same.calls, ["getSession"]);

  const bare = auth(USER, "ok", USER, ADDRESS);
  assert.equal(emailOf(await decideArrival("next=%2Fpack%2Fabc", bare.stand, () => {})), ADDRESS);
  assert.deepEqual(bare.calls, ["getSession"]);
});

test("an account with no address is null, never undefined and never an empty row", async () => {
  for (const none of [undefined, null, "", "   "]) {
    const spent = await decideArrival(fragmentOf(link()), auth(null, "ok", USER, none).stand, () => {});
    assert.equal(spent.phase, "ready");
    assert.strictEqual(emailOf(spent), null, `spent, ${JSON.stringify(none)}`);
    const here = await decideArrival(fragmentOf(link()), auth(USER, "ok", USER, none).stand, () => {});
    assert.strictEqual(emailOf(here), null, `standing, ${JSON.stringify(none)}`);
  }
  // Something that is not text at all, from a client that changed under us.
  const odd = auth(null, "ok", USER, 42 as unknown as string);
  assert.strictEqual(emailOf(await decideArrival(fragmentOf(link()), odd.stand, () => {})), null);
});

test("the signed-in panel draws the address under the heading, above Continue, and only when there is one", () => {
  const page = withoutComments(src("app/continue/page.tsx"));
  assert.match(page, /<SignedIn userId=\{state\.userId\} email=\{state\.email\} /, "the page no longer hands the address on");
  const panel = page.slice(page.indexOf("function SignedIn("));
  const heading = panel.indexOf('t("growth.handoff.signedIn")');
  const row = panel.indexOf("data-account");
  const body = panel.indexOf('t("growth.handoff.signedInBody")');
  const go = panel.indexOf("data-continue");
  assert.ok(heading > 0 && row > heading, "the address is not under the heading");
  assert.ok(body > row, "the address is not directly under the heading");
  assert.ok(go > row, "the address is below Continue");
  // Drawn only when there is one: the row sits inside `email &&`, so no
  // "undefined" and no empty line.
  const drawn = /\{email && \(\s*<p ([^>]*)>([\s\S]*?)<\/p>\s*\)\}/.exec(panel);
  assert.ok(drawn, "the address row is not guarded by the address");
  // Left-to-right whatever the language, the whole address on hover.
  const attrs = drawn[1];
  assert.match(attrs, /\bdata-account\b/);
  assert.match(attrs, /dir="ltr"/);
  assert.match(attrs, /title=\{email\}/);
  assert.equal(panel.split("{email}").length - 1, 2, "the address is drawn somewhere else as well");
});

test("a long address keeps its domain on a narrow phone: the name is what gets cut", () => {
  // One `truncate` line cut the address at its end, so on a 360px phone the
  // part that says which account this is — the school's domain or a personal
  // one — was the part replaced by "…". The row is a flex line in two spans:
  // the name shrinks and ellipsizes, the "@domain" does not shrink.
  const page = withoutComments(src("app/continue/page.tsx"));
  const row = /<p ([^>]*\bdata-account\b[^>]*)>([\s\S]*?)<\/p>/.exec(page);
  assert.ok(row, "no address row");
  assert.match(row[1], /className="[^"]*\bflex\b/, "the address row is not a flex line");
  assert.match(row[1], /className="[^"]*\bmin-w-0\b/);
  const body = row[2];
  const spans = [...body.matchAll(/<span className="([^"]*)">\s*\{([^}]+)\}\s*<\/span>/g)].map((m) => ({ cls: m[1], text: m[2].trim() }));
  const local = spans.find((s) => /\.local$/.test(s.text));
  const domain = spans.find((s) => /\.domain$/.test(s.text));
  assert.ok(local && domain, `the address is not drawn as a name and a domain: ${JSON.stringify(spans)}`);
  assert.ok(body.indexOf(local.text) < body.indexOf(domain.text), "the domain is drawn before the name");
  assert.match(local.cls, /\bmin-w-0\b/);
  assert.match(local.cls, /\btruncate\b/);
  assert.doesNotMatch(local.cls, /\bshrink-0\b/, "the name cannot shrink, so nothing gives way");
  assert.match(domain.cls, /\bshrink-0\b/, "the domain still shrinks before the name does");
  // A domain longer than the row still has to end somewhere.
  assert.match(domain.cls, /\btruncate\b/);
  assert.match(domain.cls, /\bmax-w-\[\d+%\]/);
  // An address with nothing to split is drawn as one piece, still cut by CSS.
  assert.match(body, /<span className="[^"]*\bmin-w-0\b[^"]*\btruncate\b[^"]*">\s*\{email\}\s*<\/span>/);
  // Cut by CSS, never by JS: the split keeps every character.
  assert.doesNotMatch(page, /email\.(slice|substring|substr)\(/);
  assert.deepEqual(splitAddress("student.with.a.long.name+stydra@university-example.edu"), {
    local: "student.with.a.long.name+stydra",
    domain: "@university-example.edu",
  });
  // At the last "@": a quoted local part may hold one of its own.
  assert.deepEqual(splitAddress('"a@b"@school.edu'), { local: '"a@b"', domain: "@school.edu" });
  for (const odd of ["no-at-sign", "@school.edu", "name@", ""]) assert.equal(splitAddress(odd), null, odd);
  for (const e of ["a@b.co", "x.y+z@sub.uni.ac.uk"]) {
    const p = splitAddress(e)!;
    assert.equal(p.local + p.domain, e);
  }
  // The address goes to the screen and nowhere else.
  assert.doesNotMatch(page, /console\.|track\(|logEvent|sendBeacon/);
});

// ── the strip ───────────────────────────────────────────────────────────────

const HINT = withoutComments(src("components/BrowserHint.tsx"));

test("the copy button copies only an address built from the one the student is on", () => {
  // The copy button copies `href`, and `href` is only ever built from the
  // page's own address, which carries no token. Two branches, chosen by
  // whether this is the signed-in strip: `copyLinkFor` is held below by
  // calling it. The press is held further down by running it.
  const copied = [...HINT.matchAll(/\bcopyText\(([^)]*)\)/g)].map((m) => m[1]);
  assert.deepEqual(copied, ["href"]);
  const hrefs = [...HINT.matchAll(/\bsetHref\(([^;]*)\);/g)].map((m) => m[1]);
  assert.deepEqual(hrefs, ["copyLinkFor(window.location.href, locale, ownDismissal)"]);
  assert.match(HINT, /const ownDismissal = variant === "return";/);
  assert.match(HINT, /import \{ copyLinkFor \} from "@\/lib\/return-link";/);
  // Rebuilt when the language is restored or the strip changes its job.
  const after = HINT.slice(HINT.indexOf("setHref("));
  assert.match(after.slice(0, after.indexOf("useEffect(")), /\}, \[locale, ownDismissal\]\);/);
  // Nothing in the strip writes the clipboard except through `copyText`.
  const code = HINT.replace(/^import\b[^;]*;/gm, "");
  assert.doesNotMatch(code, /\bclipboard\b|\bwriteText\b|\bexecCommand\b|\bClipboardItem\b/);
  // Two ways to the escape. The signed-in one leaves for the server's sign-in
  // link, so it goes through the origin check first; the signed-out one
  // leaves for `href` itself — the address above, which carries no token.
  assert.equal(HINT.match(/\bleaveFor\(/g)?.length, 2);
  const handOffAt = HINT.indexOf("async function handOff(");
  const outsideAt = HINT.indexOf("function openOutside(");
  const signedIn = HINT.slice(handOffAt, outsideAt);
  assert.ok(signedIn.indexOf("checkedHandoffUrl(") < signedIn.indexOf("leaveFor("));
  assert.ok(signedIn.indexOf("checkedHandoffUrl(") !== -1);
  assert.match(HINT.slice(outsideAt), /^function openOutside\(\) \{[^}]*\bleaveFor\(escapeUrl\(kind, href, navigator\.userAgent\),/);
});

test("the signed-in strip copies the sign-in page, returning to where the student is", () => {
  // The finish strip on a pack: "Copy the link to come back in Safari or
  // Chrome". Pasted there with no session, the pack's own address told its
  // owner the pack was somebody else's.
  const link = copyLinkFor(`${ORIGIN}/pack/902`, "en", true);
  assert.equal(link, `${ORIGIN}/auth?redirect=%2Fpack%2F902%3Flang%3Den&lang=en`);

  for (const [here, locale] of [
    ["/pack/902", "en"],
    ["/pack/902?tab=quiz", "ko"],
    ["/pack/902?tab=quiz&lang=si", "en"],
    ["/review", "si"],
    ["/dashboard?utm_source=reminder&utm_medium=email", "ko"],
    ["/quiz/902#results", "hi"],
  ] as const) {
    const url = new URL(copyLinkFor(`${ORIGIN}${here}`, locale, true));
    assert.equal(url.origin, ORIGIN, here);
    // The sign-in page, in login mode: no `mode`, nothing but where to return
    // and the language.
    assert.equal(url.pathname, "/auth", here);
    assert.deepEqual([...url.searchParams.keys()], ["redirect", "lang"], here);
    assert.equal(url.hash, "", here);
    // In the student's language on the form — `lang` on /auth, not only inside
    // the redirect — and still in it on the page behind.
    assert.equal(url.searchParams.get("lang"), locale, here);
    const back = url.searchParams.get("redirect");
    assert.ok(back, here);
    // Through `signInHref`, so what /auth reads back is what it would accept…
    const own = new URL(urlWithLangParam(`${ORIGIN}${here}`, locale));
    assert.equal(url.pathname + url.search, `${signInHref(own.pathname + own.search)}&lang=${locale}`, here);
    // …and it is the page they were on, query kept, the language the one they
    // read in now rather than the one they arrived on.
    const dest = new URL(back, ORIGIN);
    assert.equal(dest.origin, ORIGIN, here);
    assert.equal(dest.pathname, new URL(here, ORIGIN).pathname, here);
    assert.deepEqual(dest.searchParams.getAll("lang"), [locale], here);
    for (const [k, v] of new URL(here, ORIGIN).searchParams) {
      if (k !== "lang") assert.equal(dest.searchParams.get(k), v, `${here} lost ${k}`);
    }
  }
});

test("a visitor with no account still copies the page they are on, tags and language kept", () => {
  for (const here of [
    "/try?utm_source=ig&utm_campaign=w50&lang=ko",
    "/auth?mode=signup&redirect=%2Fclaim&utm_source=ig",
    "/voice-tutor",
    "/pack/902",
  ]) {
    assert.equal(copyLinkFor(`${ORIGIN}${here}`, "ko", false), urlWithLangParam(`${ORIGIN}${here}`, "ko"), here);
  }
  assert.equal(
    copyLinkFor(`${ORIGIN}/try?utm_source=ig&utm_campaign=w50&lang=si`, "en", false),
    `${ORIGIN}/try?utm_source=ig&utm_campaign=w50&lang=en`,
  );
  // The sign-in page does not return to the sign-in page, whoever asks.
  for (const here of ["/auth", "/auth?redirect=%2Fpack%2F902", "/auth/reset?x=1"]) {
    assert.equal(copyLinkFor(`${ORIGIN}${here}`, "en", true), urlWithLangParam(`${ORIGIN}${here}`, "en"), here);
  }
  // Something that is not an address comes back as it was.
  assert.equal(copyLinkFor("not a url", "en", true), "not a url");
});

test("the copied link does not carry a finished checkout's one-shot mark", () => {
  // The buyer who finished Lemon Squeezy's checkout inside an in-app browser
  // lands on /?upgraded=1. The strip reads the address when it mounts, which
  // can be before the home has taken the mark off, and the copied link then
  // signed in to /?upgraded=1 on every later paste.
  const copied = copyLinkFor(`${ORIGIN}/?upgraded=1&lang=ko`, "ko", true);
  assert.equal(copied, `${ORIGIN}/auth?redirect=%2F%3Flang%3Dko&lang=ko`);
  const redirect = new URL(copied).searchParams.get("redirect") ?? "";
  assert.ok(!/upgraded/.test(redirect), `the pasted link signs in to ${redirect}`);
  assert.equal(arrivedFromCheckout(new URL(redirect, ORIGIN).search), false);

  // The name is plan-refresh's own, spelled twice because return-link is in
  // /auth's first chunk and may not import it.
  assert.deepEqual([...ONE_SHOT_PARAMS], [UPGRADED_PARAM]);

  // Wherever the mark sits in the query, and whoever is copying.
  for (const here of [
    "/?upgraded=1",
    "/?upgraded=1&lang=si",
    "/?lang=si&upgraded=1",
    "/?a=1&upgraded=1&b=2",
    "/dashboard?upgraded=1#top",
  ]) {
    for (const signedIn of [true, false]) {
      const link = copyLinkFor(`${ORIGIN}${here}`, "ko", signedIn);
      assert.doesNotMatch(decodeURIComponent(link), /upgraded/, `${here} signedIn=${signedIn}`);
    }
  }
  assert.equal(copyLinkFor(`${ORIGIN}/?upgraded=1&lang=ko`, "ko", false), `${ORIGIN}/?lang=ko`);
  // /auth is copied as itself, never returning to /auth, and without the mark.
  assert.equal(copyLinkFor(`${ORIGIN}/auth?upgraded=1`, "en", true), `${ORIGIN}/auth?lang=en`);

  // A mark that was the whole query leaves no empty query behind it.
  const bare = copyLinkFor(`${ORIGIN}/?upgraded=1`, "en", true);
  assert.equal(new URL(bare).searchParams.get("redirect"), "/?lang=en");
  assert.doesNotMatch(decodeURIComponent(bare), /\?(&|$)|&&|&$/);

  // Everything else is what makes the pasted page the same page, and stays —
  // including a parameter that only looks like the mark.
  const kept = new URL(copyLinkFor(`${ORIGIN}/?study=1&upgraded=1&sample=1&plan=max&upgraded_from=ad`, "en", true));
  assert.equal(kept.searchParams.get("redirect"), "/?study=1&sample=1&plan=max&upgraded_from=ad&lang=en");
  assert.equal(kept.hash, "");
  assert.equal(
    copyLinkFor(`${ORIGIN}/try?study=1&sample=1&upgraded=1`, "en", false),
    `${ORIGIN}/try?study=1&sample=1&lang=en`,
  );
});

test("what the signed-in strip copies never carries a sign-in token", () => {
  // The handoff link's fragment is off the address before the strip mounts
  // (held above); if one were ever still there, the copy drops it.
  const token = "a".repeat(40);
  const link = copyLinkFor(`${ORIGIN}/continue?x=1#h=${token}&u=u1&next=%2Fdashboard`, "en", true);
  assert.doesNotMatch(link, new RegExp(token));
  assert.doesNotMatch(decodeURIComponent(link), /#|h=a/);
  assert.equal(new URL(link).pathname, "/auth");
  // The helper is a path, a query and a language: it reads no session and
  // nothing but its arguments.
  const LINK = withoutComments(src("lib/return-link.ts"));
  assert.doesNotMatch(LINK, /\b(window|document|localStorage|sessionStorage|getSession|access_token|refresh_token|hash)\b/);
  assert.deepEqual(
    [...LINK.matchAll(/^import\b[^;]*from "([^"]+)";/gm)].map((m) => m[1]).sort(),
    ["@/lib/i18n/config", "@/lib/safe-path"],
    "the strip is in /auth's first chunk; this file may import only what it already loads",
  );
});

type Call = { name: string; args: unknown[] };

/**
 * A stand-in that answers anything: every property is another stand-in, every
 * call and every assignment is written down. `known` holds the few values the
 * press needs to be real.
 */
function recorder(name: string, calls: Call[], known: Record<string, unknown> = {}): unknown {
  return new Proxy(function () {}, {
    get(_t, prop) {
      if (typeof prop === "symbol" || prop === "then") return undefined;
      if (prop in known) return known[prop];
      return recorder(`${name}.${prop}`, calls);
    },
    set(_t, prop, value) {
      calls.push({ name: `${name}.${String(prop)} =`, args: [value] });
      return true;
    },
    apply(_t, _this, args) {
      calls.push({ name, args });
      return recorder(`${name}()`, calls);
    },
  });
}

/** Whether `value`, or any string inside it, carries the token. */
function carriesToken(value: unknown, seen = new Set<unknown>()): boolean {
  if (typeof value === "string") return value.includes(TOKEN);
  if (!value || typeof value !== "object" || seen.has(value)) return false;
  seen.add(value);
  return Object.values(value).some((v) => carriesToken(v, seen));
}

/** Names the handler takes from outside itself: the component, the module, the page. */
function freeNames(fn: string): string[] {
  const file = ts.createSourceFile("press.ts", fn, ts.ScriptTarget.ES2020, true, ts.ScriptKind.TS);
  const declared = new Set<string>();
  const used = new Set<string>();
  const inType = (n: ts.Node): boolean => {
    for (let p = n.parent; p; p = p.parent) if (ts.isTypeNode(p)) return true;
    return false;
  };
  const visit = (n: ts.Node) => {
    if ((ts.isVariableDeclaration(n) || ts.isParameter(n) || ts.isFunctionLike(n)) && n.name && ts.isIdentifier(n.name)) {
      declared.add(n.name.text);
    }
    if (ts.isCatchClause(n) && n.variableDeclaration && ts.isIdentifier(n.variableDeclaration.name)) {
      declared.add(n.variableDeclaration.name.text);
    }
    if (ts.isIdentifier(n) && !inType(n)) {
      const p = n.parent;
      const isName =
        (ts.isPropertyAccessExpression(p) && p.name === n) ||
        (ts.isPropertyAssignment(p) && p.name === n) ||
        (ts.isVariableDeclaration(p) && p.name === n) ||
        (ts.isFunctionLike(p) && (p as ts.SignatureDeclaration).name === n);
      if (!isName) used.add(n.text);
    }
    ts.forEachChild(n, visit);
  };
  visit(file);
  return [...used].filter((name) => !declared.has(name)).sort();
}

/** The globals the handler may use as themselves. Anything else it reads is a stand-in. */
const REAL_GLOBALS: Record<string, unknown> = { JSON, undefined, Promise, Object, Array, String, Number, Boolean, Error, URL, URLSearchParams };

/**
 * BrowserHint's `handOff`, compiled out of its source with the real TypeScript
 * transpiler, and pressed once against a server that answers `answer`.
 *
 * Every name it takes from the component, the module or the page is a
 * stand-in that records what it was given — `navigator.clipboard`, `document`,
 * `copyText`, `setHref` and anything a later edit reaches for — except the ones
 * the press needs to be real: the lib/handoff functions and the answers below.
 * So a write of the link anywhere is seen however it is spelled.
 */
async function press(opts: {
  kind: "android" | "ios";
  signedIn?: boolean;
  answer?: { status: number; url?: unknown } | "throws";
  appKeepsPage?: boolean;
}) {
  const at = HINT.indexOf("async function handOff()");
  assert.ok(at > 0, "the press's handler moved");
  const fn = `async function handOff() ${block(HINT, HINT.indexOf("{", at))}`;
  const calls: Call[] = [];
  const ua = opts.kind === "android" ? UA.instagramAndroid : UA.instagramIOS;
  const navigator = recorder("navigator", calls, { userAgent: ua });
  const location = recorder("window.location", calls, {
    origin: ORIGIN,
    pathname: "/pack/abc",
    search: "",
    href: `${ORIGIN}/pack/abc`,
  });
  const states: string[] = [];
  const left: string[] = [];
  const answer = opts.answer ?? { status: 200, url: link() };
  const given: Record<string, unknown> = {
    ...REAL_GLOBALS,
    kind: opts.kind,
    handoff: "idle",
    cancelLeave: { current: null },
    setHandoff: (s: string) => states.push(s),
    loadAuthHeaders: async () => (opts.signedIn === false ? {} : { Authorization: "Bearer session" }),
    fetchWithDeadline: async (url: string, init: unknown) => {
      calls.push({ name: "fetchWithDeadline", args: [url, init] });
      if (answer === "throws") throw new Error("offline");
      return {
        ok: answer.status >= 200 && answer.status < 300,
        status: answer.status,
        json: async () => ({ url: answer.url }),
      };
    },
    next: "/pack/abc",
    reviewDay: "2026-09-28",
    locale: "en",
    window: recorder("window", calls, { location, navigator }),
    navigator,
    leaveSignal: () => undefined,
    checkedHandoffUrl,
    escapeUrl,
    urlWithLangParam,
    leaveFor: (target: string, onStuck: () => void) => {
      left.push(target);
      if (opts.appKeepsPage) onStuck();
      return () => {};
    },
  };
  const names = freeNames(fn);
  const values = names.map((name) => (name in given ? given[name] : recorder(name, calls)));
  const js = ts.transpileModule(`exports.make = (${names.join(", ")}) => (${fn});`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exported: Record<string, unknown> = {};
  new Function("exports", "module", js)(exported, { exports: exported });
  const handOff = (exported.make as (...v: unknown[]) => () => Promise<void>)(...values);
  await handOff();
  // Anything the press gave the token to, other than the way out.
  const leaks = calls.filter((c) => carriesToken(c.args)).map((c) => c.name);
  return { states, left, leaks, calls };
}

test("a sign-in link never goes to the clipboard, or anywhere but the way out", async () => {
  const minted = urlWithLangParam(link()!, "en");

  // It goes: once, to the phone's own way out, and the strip goes quiet.
  const android = await press({ kind: "android" });
  assert.deepEqual(android.left, [escapeUrl("android", minted, UA.instagramAndroid)]);
  assert.deepEqual(android.states, ["busy", "idle"]);
  assert.deepEqual(android.leaks, [], "the press handed the sign-in link to something besides leaveFor");

  // The app keeps the page: the strip says so, and still copies nothing.
  const kept = await press({ kind: "ios", appKeepsPage: true });
  assert.deepEqual(kept.left, [escapeUrl("ios", minted, UA.instagramIOS)]);
  assert.deepEqual(kept.states, ["busy", "idle", "stuck"]);
  assert.deepEqual(kept.leaks, []);

  // Every way it fails ends on the same sentence, with the link, where there
  // was one, going nowhere at all.
  const failures = {
    "signed out": { kind: "android", signedIn: false },
    "rate limited": { kind: "android", answer: { status: 429 } },
    "offline": { kind: "ios", answer: "throws" },
    "another origin": { kind: "android", answer: { status: 200, url: link()!.replace(ORIGIN, "https://evil.example") } },
    "another page": { kind: "ios", answer: { status: 200, url: link()!.replace(HANDOFF_PATH, "/dashboard") } },
  } as const;
  for (const [why, opts] of Object.entries(failures)) {
    const out = await press(opts);
    assert.deepEqual(out.left, [], `${why}: the press left anyway`);
    assert.deepEqual(out.states, ["busy", "stuck"], `${why}: the strip didn't say the press failed`);
    assert.deepEqual(out.leaks, [], `${why}: the sign-in link went to ${out.leaks.join(", ")}`);
  }
  // Signed out, nothing was asked for.
  assert.equal((await press({ kind: "android", signedIn: false })).calls.filter((c) => c.name === "fetchWithDeadline").length, 0);
});
