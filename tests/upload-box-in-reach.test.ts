/**
 * /upload's notes box, within reach of a new account on a small phone (w41).
 *
 * Onboarding sends every new account to /upload. At 320x568 the box sat wholly
 * under the bottom nav (en 604–812, si 700–908, ko 560–768 against a nav top
 * of 503): between the tab row and the box were the photo line, the topic line
 * and, for an account that owns no pack, the no-notes sentence and the
 * ready-made pack button. The brightest control on the screen, the green
 * "Paste notes" tab, was the active one, and pressing it left focus on the
 * tab and the page where it was.
 *
 * Two answers, held here:
 * - the active notes tab puts the caret in the box and brings it on screen,
 *   clearing nothing (`tabPress`, `bringIntoReach` in lib/upload-box-reach.ts);
 * - below `sm` the ready-made pack offer is drawn under the box and its
 *   Generate row, and only one copy of it is ever mounted.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { bringIntoReach, tabPress, BELOW_SM_QUERY } from "../lib/upload-box-reach";
import { block, blockEnd, src } from "./source-scan";
import { withoutComments, withoutCssComments } from "./strip-comments";

const UPLOAD = withoutComments(src("app/upload/page.tsx"));

// ── the tab press ──────────────────────────────────────────────────────────

test("the notes tab, pressed while it is showing the box, focuses the box", () => {
  assert.equal(tabPress("text", "text", false), "focus");
});

test("the notes tab, pressed while the topic entry is open, does what the entry's way back does", () => {
  assert.equal(tabPress("text", "text", true), "closeTopic");
});

test("every other press is a switch, as tabs always were", () => {
  for (const topicOpen of [false, true]) {
    assert.equal(tabPress("text", "pdf", topicOpen), "switch");
    assert.equal(tabPress("text", "youtube", topicOpen), "switch");
    assert.equal(tabPress("pdf", "text", topicOpen), "switch", "leaving the photo tab for notes stopped switching");
    assert.equal(tabPress("youtube", "text", topicOpen), "switch");
  }
  // The active photo and YouTube tabs keep what they did: there is no box
  // under them to focus.
  assert.equal(tabPress("pdf", "pdf", false), "switch");
  assert.equal(tabPress("youtube", "youtube", false), "switch");
});

test("the tab row asks tabPress, and the focus press clears nothing", () => {
  assert.ok(UPLOAD.includes("onClick={() => pressTab(m.key)}"), "the tabs no longer go through pressTab");
  const at = UPLOAD.indexOf("function pressTab(");
  assert.ok(at > 0, "pressTab is gone");
  const body = block(UPLOAD, UPLOAD.indexOf("{", at));
  assert.match(body, /const press = tabPress\(mode, key, topicOpen\);/);
  const focus = /if \(press === "focus"\) (.*);\n/.exec(body);
  assert.ok(focus, "the focus press is gone");
  assert.equal(focus[1], "return bringIntoReach(notesBox.current)",
    "the focus press does something besides bringing the box into reach — it must not clear the input or switch");
  // The topic case: the entry's own way back, word for word, then the box.
  assert.ok(UPLOAD.includes("onClick={() => { setTopicOpen(false); clearForNewInput(); }}"), "the topic entry's way back changed");
  const close = block(body, body.indexOf("{", body.indexOf('if (press === "closeTopic")')));
  assert.match(close, /notesBoxNext\.current = true;\s*setTopicOpen\(false\); clearForNewInput\(\);\s*return;/);
});

test("the box is focused once the closed topic entry has given it back", () => {
  assert.match(UPLOAD, /<textarea id="upload-notes" ref=\{notesBox\}/, "the box lost its ref");
  const effect = /useEffect\(\(\) => \{\s*if \(topicOpen \|\| !notesBoxNext\.current\) return;\s*notesBoxNext\.current = false;\s*bringIntoReach\(notesBox\.current\);\s*\}, \[topicOpen\]\);/;
  assert.match(UPLOAD, effect, "nothing focuses the box after the tab closed the topic entry");
});

// ── bringIntoReach ────────────────────────────────────────────────────────

function withWindow<T>(reduce: boolean, fn: () => T): T {
  const g = globalThis as { window?: unknown };
  const had = "window" in g;
  const before = g.window;
  g.window = { matchMedia: (q: string) => ({ matches: reduce && q === "(prefers-reduced-motion: reduce)" }) };
  try { return fn(); } finally { if (had) g.window = before; else delete g.window; }
}

function fakeBox() {
  const calls: Array<[string, unknown]> = [];
  const el = {
    focus: (o: unknown) => calls.push(["focus", o]),
    scrollIntoView: (o: unknown) => calls.push(["scroll", o]),
  };
  return { el: el as unknown as HTMLElement, calls };
}

test("the caret goes in without the browser's own scroll, then the box comes to the middle", () => {
  const { el, calls } = fakeBox();
  withWindow(false, () => bringIntoReach(el));
  assert.deepEqual(calls, [
    ["focus", { preventScroll: true }],
    ["scroll", { behavior: "smooth", block: "center" }],
  ]);
});

test("a reader who asked for less movement gets a scroll that does not animate", () => {
  const { el, calls } = fakeBox();
  withWindow(true, () => bringIntoReach(el));
  assert.deepEqual(calls[1], ["scroll", { behavior: "auto", block: "center" }]);
});

test("no box, no throw", () => {
  assert.doesNotThrow(() => bringIntoReach(null));
});

// ── the offer's place ─────────────────────────────────────────────────────

test("below sm is Tailwind's sm, which this stylesheet does not move", () => {
  assert.equal(BELOW_SM_QUERY, "(max-width: 639.98px)");
  assert.ok(!/--breakpoint-sm/.test(withoutCssComments(src("app/globals.css"))), "sm was redefined; the query no longer matches the sm: classes");
});

test("on a phone the offer comes after the notes box and its Generate row", () => {
  const box = UPLOAD.indexOf('id="upload-notes"');
  const generate = UPLOAD.indexOf("onClick={handleGenerate} disabled={streaming || !canGenerate(notes)}");
  const textBlock = UPLOAD.indexOf("{mode === \"text\" && !topicOpen && (\n");
  const youtube = UPLOAD.indexOf('{mode === "youtube" && (');
  const below = UPLOAD.indexOf("{offerAfterBox && noNotesOffer}");
  assert.ok(box > 0 && generate > box && textBlock > 0 && youtube > 0, "an anchor is gone");
  assert.ok(below > blockEnd(UPLOAD, textBlock), "on a phone the offer is still above the notes box");
  assert.ok(below > generate, "on a phone the offer is above Generate");
  assert.ok(below > blockEnd(UPLOAD, youtube), "on a phone the offer is above a tab's input");
  assert.match(UPLOAD, /const offerAfterBox = useBelowSm\(\);/);
});

test("from sm up the offer stays above the box, and one copy is mounted at any width", () => {
  const above = UPLOAD.indexOf("{!offerAfterBox && noNotesOffer}");
  const box = UPLOAD.indexOf('id="upload-notes"');
  assert.ok(above > 0 && above < box, "from sm up the offer moved");
  // One declaration, one component, drawn on opposite answers to one question
  // — never one shown and one hidden by CSS, since the button writes a pack.
  const decl = UPLOAD.indexOf("const noNotesOffer = ownsPack === false && !carryLost && !carryNotYours ? (");
  assert.ok(decl > 0, "the offer's gate changed");
  const declText = UPLOAD.slice(decl, UPLOAD.indexOf(") : null;", decl));
  assert.equal(declText.split("<DemoPackOffer").length - 1, 1);
  assert.equal(UPLOAD.split("noNotesOffer}").length - 1, 2, "the offer is drawn in a third place");
  assert.ok(!/(?:sm:hidden|hidden sm:block)[^\n]*\n[^\n]*noNotesOffer/.test(UPLOAD), "the offer is hidden by CSS instead of not drawn");
  // Outside the carry=lost notice, the component appears exactly once.
  assert.equal(UPLOAD.split("<DemoPackOffer userId={userId} />").length - 1, 2);
  // The margin faces the box it sits beside.
  assert.match(declText, /className=\{offerAfterBox \? "mt-6" : "mb-6"\}/);
});
