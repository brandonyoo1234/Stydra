/**
 * A returning student's home starts downloading when `/`'s script is
 * evaluated, not after the hidden marketing page has hydrated.
 *
 * The signed-in home's chunk, the auth client and lib/home-reads were asked for
 * inside `readSession`, which a mount effect runs — after React has hydrated a
 * whole page this student never sees. Measured on a production build with the
 * CPU held four times slower and slow mobile data: the page's own scripts had
 * all arrived by 4.2 s and these were first requested at 5.8 s, a second and a
 * half of idle connection on the screen a student opens most.
 *
 * What is pinned here is the shape, because the thing itself is a side effect
 * of evaluating a module in a browser: that the start is at module scope, that
 * it is only for a browser holding a token (a first-time visitor must never be
 * sent the 52 kB auth client for it — tests/lazy-module.test.ts is that rule),
 * that it starts exactly what `readSession` goes on to ask for, and that the
 * pieces it leans on to make that one download each still hold.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { cachedWhileItWorks } from "../lib/supabase-lazy";
import { block, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const page = withoutComments(src("app/landing-page.tsx"));
const GUARD = `if (typeof window !== "undefined" && authHint() === "in") {`;

test("a browser holding a token starts the home's three downloads at module scope", () => {
  const at = page.indexOf(GUARD);
  assert.ok(at >= 0, "nothing is started early, or it is no longer only for a browser holding a token");
  assert.equal(page.split(GUARD).length, 2, "the early start is written twice");
  // Module scope: at the start of a line, and above every component and hook.
  assert.equal(page[at - 1], "\n", "the early start is nested inside something");
  assert.ok(at < page.indexOf("\nfunction "), "the early start is below a function, so it may be inside one");
  assert.ok(at > page.indexOf("const warmHome = "), "the early start runs before warmHome exists");

  const body = block(page, at + GUARD.length - 1);
  assert.deepEqual(
    body.split("\n").map((l) => l.trim()).filter((l) => l && l !== "{" && l !== "}"),
    [
      "void warmHome();",
      "void loadSupabase().catch(() => {});",
      'void import("@/lib/home-reads").catch(() => {});',
    ],
    "the early start asks for something readSession does not, or lets a failure go unhandled",
  );
  // The session itself is still asked for once, by readSession.
  assert.equal(page.match(/\.auth\.getUser\(\)/g)?.length, 1);
});

test("readSession still asks for the same three, so it joins those downloads", () => {
  assert.match(page, /const warm = early \? warmHome\(\) : null;/);
  assert.match(page, /await Promise\.all\(\[\s*loadSupabase\(\),\s*early \? import\("@\/lib\/home-reads"\)/);
  // One download of the home, kept; and forgotten when it fails, so the check
  // that follows asks again rather than waiting on a chunk that never came.
  assert.match(page, /const warmHome = \(\) => \(homeWarm \?\?= loadHome\(\)\);/);
  assert.match(page, /\(\) => \{ homeWarm = null; return null; \}/);
  // A signed-out visitor is settled from storage before any of it.
  assert.ok(page.indexOf('if (authHint() === "out" && !finishingSignIn) {') < page.indexOf("const warm = early ?"));
});

test("two callers of the auth client's loader share one download, and a failed one is asked for again", async () => {
  let calls = 0;
  let fail = true;
  const load = cachedWhileItWorks(async () => {
    calls++;
    if (fail) throw new Error("ChunkLoadError");
    return "client";
  });
  // The early start, which swallows the failure, and then the session check.
  const early = load();
  void early.catch(() => {});
  assert.equal(load(), early, "the session check started a second download beside the early one");
  await assert.rejects(early);
  assert.equal(calls, 1);
  fail = false;
  assert.equal(await load(), "client", "a failed early start left the session check with nothing to ask again");
  assert.equal(calls, 2);
  assert.equal(load(), load());
  assert.equal(calls, 2);
});
