/**
 * Pressing Generate on /upload is said, and the finished pack is somewhere.
 *
 * Measured at 1280x720 and 390x844 before this, from the keyboard, with the
 * generate route answered by a canned stream in the page: the Generate button
 * leaves with the form, so `document.activeElement` was `<body>` from the
 * press to the end; no live region changed while the banner went through its
 * phases and then said the pack was ready; the finished screen had no h1; the
 * ready heading was 978 px above the screen; and the first Tab landed in the
 * card editor, past the banner that holds Start studying.
 *
 * The rule for where the focus goes is lib/pack-ready-focus.ts, tested here.
 * There is no DOM in this suite, so the page's wiring is checked by reading
 * it. The second half is the Themes pill, which sat on the sticky bar's
 * button from 768 px up.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { inputOf, listenForInput, readyFocus } from "../lib/pack-ready-focus";
import { src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/upload/page.tsx"));
const HOOK = withoutComments(src("lib/pack-ready-focus.ts"));
const BAR = withoutComments(src("components/StartStudyingBar.tsx"));

/** The opening tag that holds `needle`'s line: the nearest `<` before it. */
function tagHolding(needle: string): string {
  const at = PAGE.indexOf(needle);
  assert.notEqual(at, -1, `the page no longer draws ${needle}`);
  assert.equal(PAGE.indexOf(needle, at + 1), -1, `${needle} is drawn twice`);
  const open = PAGE.lastIndexOf("<", at);
  return tag(PAGE, open);
}

// ── The rule ───────────────────────────────────────────────────────────────

test("a pack made from the keyboard takes the focus and the screen back to the banner", () => {
  assert.equal(readyFocus({ putBack: false, lastInput: "keys", focusFree: true }), "scroll");
});

test("a pack made with a mouse or a finger takes the focus and leaves the page where it is", () => {
  assert.equal(readyFocus({ putBack: false, lastInput: "pointer", focusFree: true }), "quiet");
});

// /onboarding's subject is pushed to /upload and started by an effect there
// (`carryOnFire`), so the first pack of every account that takes that road
// lands on a screen where nothing was pressed. It read as a pack put back,
// and nothing said it was ready.
test("a pack this screen started by itself is said, and the page holds still", () => {
  assert.equal(readyFocus({ putBack: false, lastInput: null, focusFree: true }), "quiet");
});

test("a focus somebody holds is left with them", () => {
  for (const lastInput of ["keys", "pointer", null] as const) {
    assert.equal(readyFocus({ putBack: false, lastInput, focusFree: false }), "none", `taken from a student who last used ${lastInput}`);
  }
});

test("a pack put back moves nothing, whatever was pressed while it was looked for", () => {
  for (const lastInput of ["keys", "pointer", null] as const) {
    assert.equal(readyFocus({ putBack: true, lastInput, focusFree: true }), "none", `a put-back pack took the focus after ${lastInput}`);
  }
});

// ── What the rule is told ──────────────────────────────────────────────────

test("a key is the keyboard, a press, a wheel and a touch are a pointer, and nothing else is either", () => {
  assert.equal(inputOf("keydown"), "keys");
  for (const type of ["pointerdown", "wheel", "touchstart"]) assert.equal(inputOf(type), "pointer", type);
  for (const type of ["keyup", "focus", "scroll", "pointermove", ""]) assert.equal(inputOf(type), null, type);
});

test("the listener hears each input as what it was, in order, and stops when told to", () => {
  const page = new EventTarget();
  const heard: string[] = [];
  const stop = listenForInput(page, (input) => heard.push(input));
  for (const type of ["keydown", "pointerdown", "scroll", "keydown", "wheel", "touchstart", "keydown"]) page.dispatchEvent(new Event(type));
  assert.deepEqual(heard, ["keys", "pointer", "keys", "pointer", "pointer", "keys"]);
  stop();
  for (const type of ["keydown", "pointerdown", "wheel", "touchstart"]) page.dispatchEvent(new Event(type));
  assert.equal(heard.length, 6, "still listening after the screen is gone");
});

test("the listener is on the capture phase and never holds a scroll up", () => {
  const asked: [string, unknown][] = [];
  const dropped: [string, unknown][] = [];
  listenForInput({
    addEventListener: (type: string, _on: unknown, options: unknown) => { asked.push([type, options]); },
    removeEventListener: (type: string, _on: unknown, options: unknown) => { dropped.push([type, options]); },
  }, () => {})();
  const quiet = { capture: true, passive: true };
  const all = ["keydown", "pointerdown", "wheel", "touchstart"].map((type) => [type, quiet]);
  assert.deepEqual(asked, all);
  // `capture` is what a removal is matched on.
  assert.deepEqual(dropped, all);
});

test("the hook fires on the change, asks the rule, and scrolls only when the rule says", () => {
  assert.match(HOOK, /const was = useRef\(ready\);/, "true at mount became an arrival");
  assert.match(HOOK, /const justArrived = ready && !was\.current;/);
  assert.match(HOOK, /readyFocus\(\{ putBack: putBack\.current, lastInput: lastInput\.current, focusFree: focusIsFree\(\) \}\)/);
  assert.match(HOOK, /if \(how === "none"\) return;/);
  assert.match(HOOK, /ref\.current\?\.focus\(\{ preventScroll: how === "quiet" \}\)/);
  // What it is told about the student's hands is what the listener heard.
  assert.match(HOOK, /useEffect\(\(\) => listenForInput\(document, \(input\) => \{ lastInput\.current = input; \}\), \[\]\);/);
  assert.equal(HOOK.split("lastInput.current =").length, 2, "something else writes what the student last pressed");
});

test("a pack is called put back by the one thing that puts a saved pack back, and a run takes the word away", () => {
  assert.match(PAGE, /usePackReadyFocus<HTMLHeadingElement>\(packReady, packPutBack\);/);
  assert.match(PAGE, /const packPutBack = useRef\(false\);/, "a run is a put-back until proven otherwise");
  const sets = [...PAGE.matchAll(/packPutBack\.current = (true|false);/g)];
  assert.deepEqual(sets.map((m) => m[1]), ["true", "false"]);
  // True inside `putBack`, on the branch that calls the pack saved.
  const putBack = PAGE.indexOf("const putBack = (pack: UnsavedPack, row: SavedPackRow | null) => {");
  const putBackEnds = PAGE.indexOf("\n      };", putBack);
  assert.ok(putBack !== -1 && sets[0].index > putBack && sets[0].index < putBackEnds, "set outside putBack");
  // Past the early return an unsaved copy takes: that one becomes ready by a
  // pressed Save, which is said.
  const unsavedLeaves = PAGE.indexOf("setPackId(null);\n          return;", putBack);
  const called = PAGE.indexOf("setSaved(true);", putBack);
  assert.ok(unsavedLeaves > putBack && sets[0].index > unsavedLeaves, "an unsaved copy put back is marked too");
  assert.ok(called > sets[0].index && called < putBackEnds, "marked after the pack is called saved, or not on that branch");
  // False where a run clears the screen for its own pack, before it streams.
  const run = PAGE.indexOf("setSaved(false); setPackId(null); setTitle(\"\");");
  const streams = PAGE.indexOf("setStreaming(true);");
  assert.ok(run !== -1 && streams > run);
  assert.match(PAGE.slice(sets[1].index, run + 20), /^packPutBack\.current = false;\s+setSaved\(false\);/);
  // The other two ways a pack becomes saved are a run's save and a pressed
  // save: neither is a put-back, and there is no fourth.
  assert.equal([...PAGE.matchAll(/setSaved\(true\)/g)].length, 3);
});

// ── The page ───────────────────────────────────────────────────────────────

test("the phase line is a status and the counts under it are not", () => {
  const phase = tagHolding('? t("upload.streamConcepts")');
  assert.match(phase, /^<p\b/);
  assert.match(phase, /role="status"/, "a run's phases are drawn and not said");
  // The four other phases are the same paragraph's.
  const line = PAGE.slice(PAGE.indexOf(phase), PAGE.indexOf("</p>", PAGE.indexOf(phase)));
  for (const key of ["upload.streamCards", "upload.streamGuide", "growth.try.stepTopic", "upload.streamReading"]) {
    assert.ok(line.includes(`t("${key}")`), `${key} is said somewhere else, or nowhere`);
  }
  const counts = tagHolding('{t("upload.streamCounts", {');
  assert.match(counts, /^<p\b/);
  assert.doesNotMatch(counts, /role=|aria-live/, "the counts are read out at every card");
});

test("the ready heading is where the focus arrives", () => {
  assert.match(PAGE, /const packReady = Boolean\(saved && packId && !streaming\);/);
  assert.match(PAGE, /const readyHeading = usePackReadyFocus<HTMLHeadingElement>\(packReady, packPutBack\);/, "nothing moves the focus when the pack is ready");
  const heading = tagHolding('{t("upload.readyTitle")}');
  assert.match(heading, /^<h1\b/, "the finished screen has no h1");
  assert.match(heading, /ref=\{readyHeading\}/, "the focus is sent somewhere other than the ready heading");
  assert.match(heading, /tabIndex=\{-1\}/, "a heading without tabIndex cannot take the focus");
  assert.match(heading, /\bscroll-mt-\d+\b/, "the scroll back stops with the heading against the top edge");
});

test("every state of the screen has one h1", () => {
  const all = [...PAGE.matchAll(/<h1\b/g)];
  assert.equal(all.length, 3, "the form's, the ready banner's, and the one that stands in until it");
  const results = PAGE.indexOf("{(hasContent || streaming) && (");
  const form = PAGE.indexOf("{!hasContent && !streaming && (");
  assert.ok(form !== -1 && results > form);
  // The form's is in the form's branch, and that branch and the results' are
  // each other's opposite.
  assert.deepEqual(all.map((m) => m.index > results), [false, true, true]);
  assert.ok(all[0].index > form);
  // In the results, the stand-in is drawn exactly when the banner is not.
  assert.match(PAGE, /\{!packReady && <h1 className="sr-only">\{t\("upload\.heading"\)\}<\/h1>\}/);
  const banner = PAGE.indexOf("{saved && packId && !streaming && (", results);
  assert.ok(banner !== -1 && banner < all[2].index, "the ready heading left the ready banner");
  assert.equal(PAGE.indexOf("&& (", banner + 40) > all[2].index, true, "another condition stands between the banner and its heading");
});

// ── The Themes pill ────────────────────────────────────────────────────────

test("the sticky bar's button is on the right where the Themes pill is on the left", () => {
  const bar = /className="sticky ([^"]*)"/.exec(BAR);
  assert.ok(bar);
  // The pill is `hidden md:block` in the bottom left corner
  // (app/loading-wrapper.tsx), so `md` is where the button has to have moved.
  assert.match(bar[1], /(^| )md:text-right( |$)/);
  assert.match(withoutComments(src("app/loading-wrapper.tsx")), /className="fixed z-50 hidden md:block [^"]*"\s*style=\{\{ left:/, "the pill moved: check the bar against where it is now");
  // Inline from `sm`, which is what `text-right` moves.
  assert.match(BAR, /<Link href=\{href\} className="[^"]*\bsm:inline-block\b[^"]*"/);
});
