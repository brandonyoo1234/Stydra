/**
 * A scroll this app starts is movement, and movement is something a reader is
 * allowed to turn off.
 *
 * The stylesheet already had the whole answer. `html { scroll-behavior:
 * smooth }` for the landing page's in-page anchors, and inside
 * `@media (prefers-reduced-motion: reduce)` a `scroll-behavior: auto
 * !important` on `*` that takes it back for anyone who asked. Somebody thought
 * this through.
 *
 * Then three places in the app scrolled from JavaScript and wrote
 * `behavior: "smooth"` into the call. That option is not the CSS property. The
 * spec consults `scroll-behavior` only when the option says `"auto"`, so an
 * explicit `"smooth"` from our own code goes past the media query and past
 * every `!important` inside it. The promise was kept exactly where the browser
 * was deciding and broken at all three places where we were.
 *
 * The one that mattered was the tutor conversation. It follows every new
 * message by scrolling the list, so a reader with a vestibular disorder had the
 * panel sliding under them once per turn — for the length of a conversation,
 * on a page they are using precisely because they are trying to concentrate.
 * The other two are on `/try`: the jump down to a freshly generated pack, and
 * the jump back to the top after "Try again".
 *
 * The rule this file holds is not "those three call sites are fixed". It is:
 * **wherever the app scrolls for the reader, it does not decide how the scroll
 * moves — it asks `scrollBehavior()`, the one function that knows whether this
 * reader wants movement.** Written over every source file, so the fourth scroll
 * is covered on the day it is written and nobody has to remember this file.
 *
 * And a second half, because `scrollBehavior()` answers `"auto"` rather than
 * `"instant"`: `"auto"` hands the question back to the CSS, so the helper is
 * only telling the truth while the reduced-motion block keeps taking the
 * smoothing away. A stylesheet that declares smooth scrolling and no longer
 * revokes it turns the helper's careful answer back into a lie. Both halves are
 * checked here, together, because either one alone passes while the reader is
 * still being moved.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { sources, src, closeParen } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";
import { scrollBehavior } from "../lib/reduced-motion";

/** Every way the DOM is asked to scroll something on the reader's behalf. */
const SCROLLERS = /\.(scrollIntoView|scrollTo|scrollBy)\s*\(/g;

/** The one answer a call site is allowed to give for `behavior`. */
const ASKS = /\bbehavior\s*:\s*scrollBehavior\(\s*\)/;

/** A scroll with no movement in it, for any reader. */
const STILL = /\bbehavior\s*:\s*"instant"/;

type Call = { rel: string; line: number; method: string; args: string };

/**
 * Every scroll this app performs, with the arguments it performs it with.
 *
 * The argument list is read by walking to the matching `)` rather than to the
 * first one, because these calls carry object literals and, on `/try`, sit
 * inside a `requestAnimationFrame(() => …)` — anything that stops early reads a
 * fragment and quietly matches nothing.
 */
function scrollCalls(): Call[] {
  const out: Call[] = [];
  for (const [rel, raw] of sources()) {
    const code = withoutComments(raw);
    for (const m of code.matchAll(SCROLLERS)) {
      const open = m.index + m[0].length - 1;
      const shut = closeParen(code, open);
      assert.notEqual(
        shut,
        -1,
        `${rel}: the scan can no longer read the arguments of a ${m[1]} call — it has gone blind`,
      );
      out.push({
        rel,
        line: code.slice(0, m.index).split("\n").length,
        method: m[1],
        args: code.slice(open + 1, shut),
      });
    }
  }
  return out;
}

const CALLS = scrollCalls();

test("the scan is still finding the app's scrolls", () => {
  // A source scan fails by matching nothing: the day `.scrollIntoView(` is
  // wrapped in a helper of its own, or the tree moves, this file goes quiet and
  // reports that every scroll in the app is well-behaved. Both numbers are the
  // scan's own job rather than a remembered tally, so they survive a call site
  // being added or removed and only fail when the scan stops working.
  assert.ok(CALLS.length >= 3, `only ${CALLS.length} scroll calls found — the scan has narrowed`);
  const files = new Set(CALLS.map((c) => c.rel));
  assert.ok(files.size >= 2, `scrolls found in ${files.size} file(s) — the scan has narrowed`);
});

test("no screen decides for itself how a scroll moves", () => {
  const forced: string[] = [];
  for (const call of CALLS) {
    // A call that names no behaviour is already right: the option defaults to
    // `"auto"`, which is the CSS property, which is the media query. It is only
    // an answer written into the call that escapes it.
    if (!/\bbehavior\s*:/.test(call.args)) continue;
    if (ASKS.test(call.args)) continue;
    // `"instant"` is the one answer that moves for nobody: it is the reduced
    // motion reader's scroll given to everyone, so it cannot go past the media
    // query the way `"smooth"` does. lib/hold-still.ts needs it, because its
    // scroll is a correction made before paint and `"auto"` would glide it.
    if (STILL.test(call.args)) continue;
    forced.push(
      `${call.rel}:${call.line} ${call.method} sets behavior itself: ${call.args.replace(/\s+/g, " ").trim()}`,
    );
  }
  assert.deepEqual(
    forced,
    [],
    "a behavior written into a scroll call ignores prefers-reduced-motion entirely",
  );
});

test("a screen that asks imports the one function that knows", () => {
  // The rule above is satisfied by the *text* `scrollBehavior()`. A file with a
  // local one of its own would read as compliant and answer whatever it liked.
  for (const [rel, raw] of sources()) {
    const code = withoutComments(raw);
    if (rel === "lib/reduced-motion.ts") continue;
    if (!/\bscrollBehavior\s*\(/.test(code)) continue;
    assert.match(
      code,
      /import \{[^}]*\bscrollBehavior\b[^}]*\} from "@\/lib\/reduced-motion"/,
      `${rel} calls scrollBehavior() without importing the one everything else asks`,
    );
  }
});

test("the reader who asked gets a scroll that does not animate", () => {
  assert.equal(withReducedMotion(true, () => scrollBehavior()), "auto");
  assert.equal(withReducedMotion(false, () => scrollBehavior()), "smooth");
});

test("a browser that cannot be asked still scrolls the way it always did", () => {
  // No `window` is the server, and a `window` with no `matchMedia` is an engine
  // too old to have the setting. Neither is a reader who asked for less
  // movement, and answering `"auto"` for them would be a quiet regression for
  // everyone in exchange for nothing.
  const globals = globalThis as { window?: unknown };
  const had = "window" in globals;
  const before = globals.window;
  try {
    delete globals.window;
    assert.equal(scrollBehavior(), "smooth", "the server decided the reader wants stillness");
    globals.window = {};
    assert.equal(scrollBehavior(), "smooth", "an engine with no matchMedia was read as a preference");
  } finally {
    if (had) globals.window = before;
    else delete globals.window;
  }
});

test("the stylesheet still takes smooth scrolling back from the reader who asked", () => {
  // The other half of `"auto"`. This test is not about a remembered line in
  // globals.css; it is about the pairing: every smooth scroll the stylesheet
  // declares has to be revoked inside the reduced-motion query, because
  // `scrollBehavior()` sends that reader *to* the stylesheet for the answer.
  // Through the stripper, so a rule that has been commented out cannot pass
  // for one that is still there.
  const css = withoutCssComments(src("app/globals.css"));
  const declares = [...css.matchAll(/scroll-behavior\s*:\s*smooth/g)];
  assert.ok(declares.length > 0, "the scan found no smooth scrolling to check — it has gone blind");

  const at = css.indexOf("@media (prefers-reduced-motion: reduce)");
  assert.notEqual(at, -1, "the reduced-motion block is gone; every scroll in the app now animates");
  const open = css.indexOf("{", at);
  let depth = 0;
  let shut = -1;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) {
      shut = i;
      break;
    }
  }
  assert.notEqual(shut, -1, "the reduced-motion block does not close — the scan cannot read it");
  const block = css.slice(open, shut);

  const revokes = block.search(/scroll-behavior\s*:\s*auto\s*!important/);
  assert.notEqual(
    revokes,
    -1,
    `globals.css declares smooth scrolling ${declares.length} time(s) and no longer revokes it for a reader ` +
      'who asked for less movement — scrollBehavior() answers "auto" and "auto" means "whatever the CSS says"',
  );

  // And it has to revoke it *where it was declared*. A revocation that narrows
  // to some other selector reads as present and leaves the elements that were
  // actually made smooth exactly as smooth as they were — which is the one
  // failure this pairing can have that still looks correct in a diff.
  const revoking = new Set(selectorOf(block, revokes).split(","));
  const outside = css.slice(0, at) + css.slice(shut);
  for (const m of outside.matchAll(/scroll-behavior\s*:\s*smooth/g)) {
    for (const declared of selectorOf(outside, m.index).split(",")) {
      assert.ok(
        revoking.has("*") || revoking.has(declared),
        `globals.css makes \`${declared}\` scroll smoothly and the reduced-motion block does not take it back — ` +
          `it revokes ${[...revoking].join(", ")} instead`,
      );
    }
  }
});

/**
 * The selector of the rule a declaration at `at` sits in, normalised.
 *
 * Crude on purpose: back to the `{` that opened the rule, then back again to
 * whatever closed the last one. That is enough for a stylesheet, and the
 * alternative — a real parser — is a second thing that has to be right.
 */
function selectorOf(css: string, at: number): string {
  const open = css.lastIndexOf("{", at);
  const prev = Math.max(css.lastIndexOf("}", open), css.lastIndexOf("{", open - 1), css.lastIndexOf(";", open));
  return css
    .slice(prev + 1, open)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .join(",");
}

/** Runs `fn` with a `window` that answers the reduced-motion query with `answer`. */
function withReducedMotion<T>(answer: boolean, fn: () => T): T {
  const globals = globalThis as { window?: unknown };
  const had = "window" in globals;
  const before = globals.window;
  const asked: string[] = [];
  globals.window = {
    matchMedia: (query: string) => {
      asked.push(query);
      return { matches: answer };
    },
  };
  try {
    const out = fn();
    assert.deepEqual(
      asked,
      ["(prefers-reduced-motion: reduce)"],
      "scrollBehavior asked the wrong question, or didn't ask",
    );
    return out;
  } finally {
    if (had) globals.window = before;
    else delete globals.window;
  }
}
