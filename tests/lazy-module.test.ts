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
import { withoutComments } from "./strip-comments";
import { src } from "./source-scan";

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

test("the shell settles its own gate when the session check never lands", () => {
  const code = withoutComments(src("app/loading-wrapper.tsx"));
  // `auth` has three values and the shell renders two of them: "in" draws the
  // signed-in chrome, "out" sends a visitor on a protected route to sign in.
  // "unknown" is the state before the answer, and an unhandled rejection left
  // it there — signed-out chrome for a subscriber, and no redirect for anyone.
  const chain = /void loadSupabase\(\)\s*\.then\(/.exec(code);
  assert.ok(chain, "the shell's session check moved — this test is about that chain");
  const after = code.slice(chain.index);
  assert.match(after, /\.catch\(\(error\) => \{[\s\S]{0,200}?setAuth\("out"\)/,
    "a session check that failed has verified nothing, and nothing is what `out` means here");
  assert.match(after, /console\.error\("\[shell\] couldn't check the session:"/,
    "the one place this failure is visible at all");
});

test("the shell asks the hint before it asks the network", () => {
  // The SDK chunk is the thing this whole file exists to keep off the first
  // paint, and until the hint gate landed every visitor from an ad downloaded
  // it to be told the thing the hint already knew: that they have no session.
  // Nothing pinned either half of that gate, so this is the pin.
  const code = withoutComments(src("app/loading-wrapper.tsx"));
  assert.match(code, /if \(authHint\(\) === "out" && !finishingSignIn\)/,
    "every ad visitor was fetching the auth chunk to be told they have no session");
  assert.match(code, /if \(!verified\.current && authHint\(\) === "in"\) return;/,
    "signing in is a same-tab write, and the gate bouncing on the stale guess is a loop back to /auth");
});

test("nothing in the shell reads a third auth state", () => {
  const code = withoutComments(src("app/loading-wrapper.tsx"));
  // The claim the test above depends on: there is no branch that renders
  // "unknown" as its own thing, so leaving it there is never the honest answer.
  assert.equal(/auth === "unknown"/.test(code), false,
    "if the shell grows a real waiting state, the catch above should set that instead");
});
