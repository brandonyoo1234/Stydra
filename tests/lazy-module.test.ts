/**
 * The chunk that failed once and could never be asked for again.
 *
 * `lib/supabase-lazy.ts` exists so the auth SDK isn't in front of first paint on
 * the marketing pages, and it caches the fetch so the eight places that want the
 * client share one request instead of starting eight. It cached the failures
 * too: `pending ??= import("./supabase")` leaves a rejected promise in the
 * variable, and every later caller got that same rejection handed straight back
 * without a request going out.
 *
 * A dynamic import is a file fetched over the network, and it fails the way file
 * fetches fail — a phone in a lift, a proxy that dropped it, a tab left open
 * across a deploy that took the old chunk off the CDN. None of those is
 * permanent, and all of them were, for the life of the tab.
 *
 * What that cost is the recovery this app is otherwise careful about. The
 * tutor's failure card has a Retry button and it calls this. The plan refresh
 * re-reads on the tab switch back from checkout and it calls this. The sign-out
 * button on the signed-in home calls this. The shell's own session check calls
 * this, and a shell that never finds out whether anyone is signed in shows a
 * subscriber the signed-out chrome and leaves a signed-out visitor sitting on a
 * protected route with no redirect.
 *
 * So this is about the cache, not the client: the tests below use a loader that
 * counts its calls, which is the only way to see the difference between "cached"
 * and "asked again" at all.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { cachedWhileItWorks } from "../lib/supabase-lazy";
import { authEventVerdict } from "../lib/shell-session";
import { withoutComments } from "./strip-comments";
import { block, src } from "./source-scan";

/** A loader that answers from a script and records how often it was called. */
function loader(...answers: ("ok" | "fail")[]) {
  let calls = 0;
  const load = async () => {
    const answer = answers[Math.min(calls, answers.length - 1)];
    calls++;
    if (answer === "fail") throw new Error(`attempt ${calls} failed`);
    return `module ${calls}`;
  };
  return { load, calls: () => calls };
}

test("everyone who asks while it is in flight shares one request", async () => {
  const { load, calls } = loader("ok");
  const get = cachedWhileItWorks(load);
  const [a, b, c] = await Promise.all([get(), get(), get()]);
  assert.equal(calls(), 1, "the whole reason this is cached at all");
  assert.deepEqual([a, b, c], ["module 1", "module 1", "module 1"]);
});

test("a module that loaded is never loaded again", async () => {
  const { load, calls } = loader("ok");
  const get = cachedWhileItWorks(load);
  assert.equal(await get(), "module 1");
  assert.equal(await get(), "module 1");
  assert.equal(calls(), 1);
});

test("a failure still reaches whoever was waiting on it", async () => {
  // The cache is not allowed to turn a failed fetch into a quiet one. Every
  // caller has its own answer to "the client didn't arrive" — the shell settles
  // the gate, the landing page shows the marketing copy — and none of them can
  // give it if the rejection stops here.
  const { load } = loader("fail");
  const get = cachedWhileItWorks(load);
  await assert.rejects(get(), /attempt 1 failed/);
});

test("everyone waiting on the failed attempt hears about it", async () => {
  const { load, calls } = loader("fail");
  const get = cachedWhileItWorks(load);
  const results = await Promise.allSettled([get(), get(), get()]);
  assert.deepEqual(results.map((r) => r.status), ["rejected", "rejected", "rejected"]);
  assert.equal(calls(), 1, "one failed fetch, not three");
});

test("the next caller after a failure gets a real request, and it can work", async () => {
  // The whole unit, in one test. Before this, `calls()` stayed at 1 forever and
  // the second await rejected with the first attempt's error — which is a Retry
  // button that cannot succeed however many times it is pressed.
  const { load, calls } = loader("fail", "ok");
  const get = cachedWhileItWorks(load);
  await assert.rejects(get(), /attempt 1 failed/);
  assert.equal(await get(), "module 2");
  assert.equal(calls(), 2);
});

test("and it keeps retrying for as long as it keeps failing", async () => {
  const { load, calls } = loader("fail", "fail", "fail", "ok");
  const get = cachedWhileItWorks(load);
  for (const attempt of [1, 2, 3]) {
    await assert.rejects(get(), new RegExp(`attempt ${attempt} failed`));
  }
  assert.equal(await get(), "module 4");
  assert.equal(calls(), 4, "a cache that gives up after one retry is the same bug, later");
});

test("there is one fetch of the module, not one per export", () => {
  const code = withoutComments(src("lib/supabase-lazy.ts"));
  // `loadAuthHeaders` used to write its own `import("./supabase")`, uncached —
  // so the two exports of one file disagreed about whether a failed fetch was
  // permanent, and the rule above had a second place to be got right.
  assert.equal(code.match(/import\("\.\/supabase"\)/g)?.length, 1,
    "a second import is a second cache, and only one of them has this rule");
  assert.match(code, /cachedWhileItWorks\(\(\) => import\("\.\/supabase"\)\)/,
    "and the one that exists has to go through the cache to be worth anything");
});

// ── the shell, which had nowhere for that rejection to go ───────────────────

test("the shell's session check has somewhere to land that is not a sign-out", () => {
  const code = withoutComments(src("app/loading-wrapper.tsx"));
  // An unhandled rejection here once left `auth` at "unknown": signed-out
  // chrome for a subscriber, and no redirect for anyone. The fix for that
  // settled every rejection as "out", and "out" is what the gate bounces on.
  // /auth found the session and sent the student straight back, the shell had
  // latched, and the gate bounced again: 74 trips in 15 seconds, set off by a
  // plan read that threw. So the rejection is gone. lib/shell-session never
  // rejects, and it says what the read proved: "in", "out", or don't know.
  const chain = /void readShellSession\(loadSupabase, authHint\)\.then\(/.exec(code);
  assert.ok(chain, "the shell's session check moved — this test is about that chain");
  const end = code.indexOf("readSessionRef.current = readSession;", chain.index);
  assert.ok(end > chain.index, "the read's end moved");
  const read = code.slice(chain.index, end);
  assert.doesNotMatch(read, /\.catch\(/,
    "a .catch here is a failure with one thing it can say, and that thing is `out`");
  // Don't know: say so, settle nothing, and let the next navigation ask.
  assert.match(read,
    /if \(verdict === null\) \{\s*console\.error\("\[shell\] couldn't check the session:", error\);\s*asked = false;\s*\}/,
    "a read with no answer has to leave the gate unverified and the read re-armed");
  // Only a verdict verifies.
  //
  // PREMISE CHANGED (w22): a verdict of "in" used to verify here, beside its
  // own setAuth("in"). It goes through lib/shell-session's signedInSettle now,
  // which the listener's TOKEN_REFRESHED reaches too, and that settle's
  // every-time half is where it verifies. So one here for "out", one in the
  // settle for "in", and none anywhere else.
  assert.equal(read.match(/setVerified\(true\)/g)?.length, 1,
    "`verified` is set by an answer, one per answer");
  assert.match(read, /else if \(verdict === "out"\) \{\s*setVerified\(true\);\s*settleSignedOut\(\);/,
    "the one path to a verified `out` is a verdict of `out`");
  assert.match(read, /else if \(client && user\) \{\s*settle\.in\(user, client\);\s*\}/,
    "a verdict of `in` has to settle through the signed-in settle, which is what verifies it");
  const settleDef = /signedInSettle<[^(]*>\(\s*\(user\) => \{\s*setVerified\(true\);/.exec(code);
  assert.ok(settleDef, "the signed-in settle's every-time half has to verify, first thing");
  assert.equal(code.match(/setVerified\(true\)/g)?.length, 2,
    "`verified` is set somewhere other than the two answers");
  assert.doesNotMatch(
    code.slice(0, chain.index).slice(-4000).replace(settleDef[0], ""),
    /setVerified\(true\)/,
    "nothing on the way into the read may verify on its own",
  );
});

test("the shell's listener doesn't take INITIAL_SESSION as a sign-out", () => {
  const code = withoutComments(src("app/loading-wrapper.tsx"));
  // supabase-js emits INITIAL_SESSION to every new subscriber, and after a
  // session read that failed it emits it with no session at all. The listener
  // is attached after a read with no answer too, so that it hears the refresh
  // that does answer, and taking that event at its word would settle "out"
  // from a failure again.
  const listener = /client\.auth\.onAuthStateChange\(\(event, session\) => \{/.exec(code);
  assert.ok(listener, "the shell's listener moved — this test is about it");
  const body = code.slice(listener.index, listener.index + 400);
  // PREMISE CHANGED (w22): the listener used to test the event's name itself.
  // It asks lib/shell-session's authEventVerdict now, and returns on a null,
  // so the skip is checked in two halves: that is still the listener's first
  // move, and INITIAL_SESSION is what answers null, with a session or without.
  assert.match(body,
    /^[^]*?\{\s*const verdict = authEventVerdict\(event, Boolean\(session\?\.user\)\);\s*if \(verdict === null\) return;/,
    "the first thing the listener does has to be skipping the event the read already answered");
  assert.equal(authEventVerdict("INITIAL_SESSION", false), null,
    "INITIAL_SESSION with no session reads as a sign-out");
  assert.equal(authEventVerdict("INITIAL_SESSION", true), null,
    "INITIAL_SESSION settles what the read already settled");
  // One listener for the wrapper's life, however many times the read runs.
  assert.match(code, /if \(client && !listening\) \{\s*listening = true;/,
    "a read that runs again must not attach a second listener nothing unsubscribes");
});

test("a plan read that throws stops at the plan", () => {
  const code = withoutComments(src("app/loading-wrapper.tsx"));
  // readProfile reduces the rows it gets back, so a 200 whose body is not an
  // array throws rather than answering null. That throw is what reached the
  // shell's old `.catch` and started the loop.
  assert.match(code,
    /readPlan\(client, user\.id\)\.then\(\s*\(p\) => \{ if \(p && !gone\) setPlan\(p\); \},\s*\(planError\) => console\.error\("\[shell\] couldn't read the plan:", planError\),\s*\);/,
    "a plan read's failure has to end at the plan, with its own rejection handler");
});

test("the shell asks the hint before it asks the network", () => {
  // The SDK chunk is the thing this whole file exists to keep off the first
  // paint, and until the hint gate landed every visitor from an ad downloaded
  // it to be told the thing the hint already knew: that they have no session.
  // Nothing pinned either half of that gate, so this is the pin.
  const code = withoutComments(src("app/loading-wrapper.tsx"));
  assert.match(code, /if \(authHint\(\) === "out" && !finishingSignIn\)/,
    "every ad visitor was fetching the auth chunk to be told they have no session");
});

test("the gate bounces on an answer and never on the guess", () => {
  // The loop this is about, end to end. supabase-js, when localStorage is
  // present but not writable — storage full, blocked site data, some in-app
  // webviews — swaps in a memory store without saying so. The sign-up succeeds
  // and no `sb-*-auth-token` key is written, so lib/auth-hint says "out" for as
  // long as the tab lives. The shell believed it, never loaded the SDK, and
  // bounced /onboarding to /auth; /auth asked the SDK, found the session in
  // memory, and replaced back. Nothing in the circuit wrote the key or verified
  // anything, so it did not terminate: a real account, no pack, and the student
  // gave up inside it.
  //
  // Three things hold the fix, and each one alone is the loop again.
  const code = withoutComments(src("app/loading-wrapper.tsx"));
  const open = code.indexOf('if (auth !== "out" || !pathname || !needsSession(pathname)) return;');
  assert.ok(open > 0, "the gate moved — this test is about that effect");
  const close = code.indexOf("}, [auth, pathname, router", open);
  assert.ok(close > open, "the gate's dependencies moved");
  const gate = code.slice(open, close);

  // One: it asks. The hint is a guess and this screen is behind a session, so
  // the SDK was always going to load here — the pages an advert pays for are
  // not, which is the whole reason the hint exists.
  assert.match(gate, /if \(!verified\) readSessionRef\.current\(\);/,
    "the gate acts on a guess nobody has checked, on the one screen where checking is free");
  // Two: it waits. A guessed "out" and a verified "out" are the same value, so
  // nothing else on this path can tell them apart.
  const bounce = gate.indexOf("router.replace(signInHref(");
  assert.ok(bounce > 0, "the gate stopped sending a signed-out visitor anywhere");
  assert.match(gate.slice(0, bounce), /if \(!verified\) return;/,
    "the bounce happens before the answer it is waiting for");
  // Three: it runs again when the answer lands. `verified` has to be state and
  // has to be a dependency — as a ref it was neither, and the wait above would
  // simply never end for the visitor it is written for.
  assert.match(code, /const \[verified, setVerified\] = useState\(false\);/,
    "a ref cannot re-run the effect that is waiting on it");
  assert.match(code.slice(close, close + 40), /^\}, \[auth, pathname, router, verified\]\);/,
    "the gate waits on a value it does not depend on, which is a wait with no end");
  // And the guess decides nothing here any more.
  assert.equal(/authHint\(\)/.test(gate), false, "the gate is reading the guess again");
});

test("nothing in the shell reads a third auth state", () => {
  const code = withoutComments(src("app/loading-wrapper.tsx"));
  // The claim the test above depends on: there is no branch that renders
  // "unknown" as its own thing, so leaving it there is never the honest answer.
  assert.equal(/auth === "unknown"/.test(code), false,
    "if the shell grows a real waiting state, the catch above should set that instead");
});

// ── the other two root readers, which asked the SDK on every visit ──────────

/** The language provider's mount effect, braces balanced. */
function languageSync(): string {
  const code = withoutComments(src("app/language-provider.tsx"));
  const open = code.indexOf("useEffect(() => {");
  assert.ok(open > 0, "the provider's mount effect moved — these tests are about it");
  const effect = block(code, code.indexOf("{", open));
  assert.match(effect, /let chosen: Locale = DEFAULT_LOCALE;/, "that is not the mount effect");
  return effect;
}

/** The homepage's `readSession`, braces balanced. */
function homepageRead(): string {
  const code = withoutComments(src("app/landing-page.tsx"));
  const open = code.indexOf("const readSession = useCallback(async () => {");
  assert.ok(open > 0, "the homepage's session read moved — these tests are about it");
  return block(code, code.indexOf("{", open));
}

/**
 * `?code=`, or a recovery fragment: a sign-in not in storage yet. Asked of
 * lib/auth-hint's one copy, which has its own tests in tests/auth-hint.test.ts.
 */
const FINISHING = /const finishingSignIn = addressCarriesSignIn\(\);/;

/** Everything that skips the SDK on the hint's "out", and so owes a sign-in link the exception. */
const HINT_READERS = ["app/loading-wrapper.tsx", "app/language-provider.tsx", "app/landing-page.tsx", "app/try/page.tsx"];

test("every reader that trusts the hint makes the same exception for a sign-in link", () => {
  // It was written out four times, and a copy that drifted — one that forgot
  // the fragment, or read it after an await — would be the page a sign-in link
  // lands signed out on, with nothing else on that page to create the client
  // that would have finished it.
  for (const rel of HINT_READERS) {
    const code = withoutComments(src(rel));
    const decided = FINISHING.exec(code);
    assert.ok(decided, `${rel}: the gate's exception is no longer lib/auth-hint's addressCarriesSignIn`);
    const gate = code.indexOf('authHint() === "out" && !finishingSignIn', decided.index);
    assert.ok(gate > decided.index, `${rel}: the gate reads a value it has not computed, or stopped reading it`);
    assert.doesNotMatch(code, /\.has\("code"\)|hasRecoveryCredentials\(/,
      `${rel}: spells the check out again beside the one it shares`);
  }
});

test("the language sync asks the hint before it asks the network", () => {
  // The provider is in the root layout, so this was every page an advert can
  // land on: the dictionary applied, and then the auth chunk and a `getUser()`
  // round trip to find there was no account to sync a language for.
  const effect = languageSync();
  // The gate returns before the read; what it leaves behind for a later
  // sign-in (tests/account-language-on-sign-in.test.ts) loads nothing itself.
  const gate = effect.indexOf('if (authHint() === "out" && !finishingSignIn) {');
  assert.ok(gate > 0, "every signed-out visitor is downloading the auth SDK to sync nobody's language");
  const load = effect.indexOf("await loadSupabase()");
  assert.ok(load > 0, "the sync stopped loading the client — this test is about that load");
  assert.ok(gate < load, "a gate after the download skips nothing");
});

test("the language sync reads the sign-in off the address before its first await", () => {
  // The client that exchanges a `?code=` or a recovery fragment strips it from
  // the URL on its way through, and the shell starts that exchange at mount.
  // Read after the dictionary's await, the evidence can be gone while the
  // token it becomes is not yet in storage — "out", for the one visitor whose
  // account this sync exists for.
  const effect = languageSync();
  const decided = FINISHING.exec(effect);
  assert.ok(decided, "a sign-in arriving by link has to still reach the sync");
  assert.ok(decided.index < effect.indexOf("(async () => {"),
    "read inside the async sync, the address may already have been cleaned");
});

test("the homepage settles a signed-out visitor without the SDK", () => {
  // `page_view` on `/` fires on `loggedIn === false`, so the landing count for
  // every advert click waited on a 58 KB chunk and an auth round trip.
  const read = homepageRead();
  const decided = FINISHING.exec(read);
  assert.ok(decided, "a sign-in arriving by link has to still reach `getUser()`");
  const gate = /if \(authHint\(\) === "out" && !finishingSignIn\) \{\s*setLoggedIn\(false\);\s*return;\s*\}/.exec(read);
  assert.ok(gate, "a signed-out visitor is downloading the auth SDK to be told so — or is never settled, and never counted");
  assert.ok(decided.index < gate.index, "the gate reads a value it has not computed");
  const load = read.indexOf("loadSupabase()");
  assert.ok(load > 0, "the read stopped loading the client — this test is about that load");
  assert.ok(gate.index < load, "a gate after the download skips nothing");
});

test("the homepage hears a sign-in in another tab, as the shell around it does", () => {
  // Settled from storage, nothing on this page created the client, so nothing
  // is listening. app/loading-wrapper.tsx re-reads on the same event, and
  // without this the chrome would say signed in over a marketing page.
  const code = withoutComments(src("app/landing-page.tsx"));
  assert.match(code,
    /void readSession\(\);\s*return subscribeAuthHint\(\(\) => \{\s*if \(authHint\(\) === "in"\) void readSession\(\);\s*\}\);\s*\}, \[readSession\]\);/,
    "a student who signs in elsewhere keeps the sales pitch in this tab, under signed-in chrome");
});
