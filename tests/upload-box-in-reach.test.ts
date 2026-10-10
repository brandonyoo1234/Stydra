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
import * as React from "react";
import { bringIntoReach, tabPress, useBelowSm, BELOW_SM_QUERY } from "../lib/upload-box-reach";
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
  const generate = UPLOAD.indexOf("onClick={handleGenerate} disabled={starting || streaming || !canGenerate(notes)}");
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

// ── useBelowSm, run ───────────────────────────────────────────────────────
//
// The two places the offer can go are chosen by this hook alone, so a hook
// that answers "no" on every phone, answers the opposite question, or stops
// listening after the first read puts the offer back over the box — and every
// source pin above still passes. So the real hook is called, under a stand-in
// for React's dispatcher that hands back the store it was given, and that
// store is driven against a window whose width we set.

type Store = { subscribe: (cb: () => void) => () => void; get: () => boolean; server: () => boolean };

function storeOfUseBelowSm(): Store {
  const internals = (React as unknown as {
    __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: unknown };
  }).__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
  let store: Store | null = null;
  const was = internals.H;
  internals.H = {
    useSyncExternalStore: (subscribe: Store["subscribe"], get: () => boolean, server: () => boolean) => {
      store = { subscribe, get, server };
      return get();
    },
  };
  // Called outside a component on purpose: the dispatcher above is what makes
  // the call legal, and it is the store, not a render, that is under test.
  const hook: () => boolean = useBelowSm;
  try { hook(); } finally { internals.H = was; }
  assert.ok(store, "useBelowSm no longer reads an external store");
  return store;
}

/** A window of a given width whose media queries answer, and fire `change`, the way a browser's do. */
function phoneWindow(width: number) {
  const lists: Array<{ media: string; matches: boolean; listeners: Set<() => void>; test: (w: number) => boolean }> = [];
  let w = width;
  const parse = (q: string): ((w: number) => boolean) => {
    const m = /^\((max|min)-width:\s*([\d.]+)px\)$/.exec(q);
    if (!m) throw new Error(`phoneWindow: a query it cannot answer: ${q}`);
    const px = Number(m[2]);
    return m[1] === "max" ? (x) => x <= px : (x) => x >= px;
  };
  const win = {
    matchMedia(media: string) {
      const test = parse(media);
      const listeners = new Set<() => void>();
      const list = {
        media, listeners, test,
        get matches() { return test(w); },
        addEventListener: (type: string, cb: () => void) => { if (type === "change") listeners.add(cb); },
        removeEventListener: (type: string, cb: () => void) => { if (type === "change") listeners.delete(cb); },
      };
      lists.push(list as (typeof lists)[number]);
      return list;
    },
  };
  return {
    win,
    /** Rotate: a new width, and `change` on every list whose answer flipped. */
    resize(next: number) {
      const before = lists.map((l) => l.test(w));
      w = next;
      lists.forEach((l, k) => { if (l.test(w) !== before[k]) for (const cb of [...l.listeners]) cb(); });
    },
    listening: () => lists.reduce((n, l) => n + l.listeners.size, 0),
  };
}

function inWindow<T>(win: unknown, fn: () => T): T {
  const g = globalThis as { window?: unknown };
  const had = "window" in g;
  const before = g.window;
  g.window = win;
  try { return fn(); } finally { if (had) g.window = before; else delete g.window; }
}

test("useBelowSm answers yes on a phone and no from sm up", () => {
  for (const [width, below] of [[320, true], [360, true], [639, true], [640, false], [768, false], [1280, false]] as const) {
    const { win } = phoneWindow(width);
    const store = inWindow(win, storeOfUseBelowSm);
    assert.equal(inWindow(win, store.get), below, `at ${width}px the offer would be drawn ${below ? "above" : "under"} the box`);
  }
});

test("useBelowSm follows a rotation across sm, and lets go when unmounted", () => {
  const phone = phoneWindow(568);
  const store = inWindow(phone.win, storeOfUseBelowSm);
  let told = 0;
  const unsubscribe = inWindow(phone.win, () => store.subscribe(() => { told++; }));
  assert.equal(phone.listening(), 1, "useBelowSm does not listen for the width to change");
  assert.equal(inWindow(phone.win, store.get), true);
  phone.resize(800);
  assert.equal(told, 1, "turning the phone past sm did not tell React");
  assert.equal(inWindow(phone.win, store.get), false, "after the turn the offer is still drawn for a phone");
  phone.resize(400);
  assert.equal(told, 2);
  assert.equal(inWindow(phone.win, store.get), true);
  unsubscribe();
  assert.equal(phone.listening(), 0, "useBelowSm keeps listening after unmount");
});

test("useBelowSm draws the sm-up order where there is no window, on the server and without matchMedia", () => {
  const store = inWindow({}, storeOfUseBelowSm);
  assert.equal(store.server(), false, "the server's answer would mismatch the sm-up markup it draws");
  assert.equal(inWindow({}, store.get), false);
  assert.doesNotThrow(() => inWindow({}, () => store.subscribe(() => {}))());
  const g = globalThis as { window?: unknown };
  const had = "window" in g;
  const before = g.window;
  delete g.window;
  try { assert.equal(store.get(), false); } finally { if (had) g.window = before; }
});
