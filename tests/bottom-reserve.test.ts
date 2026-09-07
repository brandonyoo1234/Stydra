/**
 * The room held clear at the foot of the page.
 *
 * Two bars are fixed to that corner — the consent question and the install
 * offer — and both must be `position: fixed`, because a bar that reflows the
 * page pushes the paste box on /try under the fold at the moment an advert has
 * just paid to get somebody there. Fixed is also what makes them sit on top of
 * whatever the page's own last control is, so each one reserves its height as
 * padding at the end of the document.
 *
 * There is one `body.style.paddingBottom` and two claimants, which is the whole
 * reason lib/bottom-reserve.ts exists. Written per-component it works until both
 * bars are up at once — and they can be, which components/ConsentStrip.tsx
 * already assumes when it seats itself above the install banner. Then the second
 * to mount overwrites the first's reserve, and the first to unmount clears the
 * second's, leaving a bar over a button with nothing held under it. Neither
 * failure shows up in a type check or on a screen with only one bar.
 *
 * So the arithmetic is checked here directly — there is no DOM in this suite,
 * and the module's only interface with one is `offsetHeight` in and a string
 * out, which is small enough to stand up.
 */
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";

import { holdBottomReserve } from "../lib/bottom-reserve";
import { src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ── Stubs ──────────────────────────────────────────────────────────────────

const originals = new Map<string, PropertyDescriptor | undefined>(
  (["document", "ResizeObserver"] as const).map((n) => [n, Object.getOwnPropertyDescriptor(globalThis, n)]),
);
function stub(name: "document" | "ResizeObserver", value: unknown) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
afterEach(() => {
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete (globalThis as Record<string, unknown>)[name];
  }
});

/** Just enough document for `apply` to write to, and to read back. */
function fakeDocument() {
  const doc = { body: { style: { paddingBottom: "" } } };
  stub("document", doc);
  return () => doc.body.style.paddingBottom;
}

/** A bar of a given height. `offsetHeight` is the only thing read off it. */
const bar = (offsetHeight: number) => ({ offsetHeight }) as HTMLElement;

/** Every live observation, so a test can fire one the way a rotation would. */
function fakeResizeObserver() {
  const live: { fire: () => void }[] = [];
  class Fake {
    #cb: () => void;
    constructor(cb: () => void) { this.#cb = cb; }
    observe() { live.push({ fire: () => this.#cb() }); }
    disconnect() { live.length = 0; }
  }
  stub("ResizeObserver", Fake);
  return live;
}

// ── The arithmetic ─────────────────────────────────────────────────────────

test("two bars at the same corner reserve room for both, not for the last one to arrive", () => {
  const reserved = fakeDocument();
  fakeResizeObserver();
  const consent = holdBottomReserve("consent", bar(56));
  assert.equal(reserved(), "56px");
  const install = holdBottomReserve("install", bar(88));
  assert.equal(reserved(), "144px", "the second bar's reserve replaced the first's");
  consent();
  install();
});

test("releasing one bar leaves the other's room held", () => {
  const reserved = fakeDocument();
  fakeResizeObserver();
  const consent = holdBottomReserve("consent", bar(56));
  const install = holdBottomReserve("install", bar(88));
  install();
  assert.equal(reserved(), "56px", "dismissing one bar dropped the reserve under the one still up");
  consent();
});

test("the last release takes the property off rather than setting it to zero", () => {
  // An inline `padding-bottom: 0px` outranks `.has-bottom-nav`, so a page that
  // reserved and released would lose the room held for the bottom navigation.
  const reserved = fakeDocument();
  fakeResizeObserver();
  holdBottomReserve("consent", bar(56))();
  assert.equal(reserved(), "");
});

test("a bar that grows a line reserves the extra line", () => {
  // Which is why it is measured and not a constant: the height is a sentence's,
  // and German and French run a line longer than English at 375px.
  const reserved = fakeDocument();
  const live = fakeResizeObserver();
  const el = bar(56);
  const release = holdBottomReserve("consent", el);
  (el as { offsetHeight: number }).offsetHeight = 84;
  for (const o of live) o.fire();
  assert.equal(reserved(), "84px");
  release();
});

test("a browser with no ResizeObserver still gets the room, and still gets it back", () => {
  // Safari got it in 13.1, and this app's ad traffic arrives inside Instagram's
  // webview on whatever phone somebody still has. The bar is measured once
  // there; what it must not do is throw out of an effect in the root layout.
  const reserved = fakeDocument();
  delete (globalThis as Record<string, unknown>).ResizeObserver;
  const release = holdBottomReserve("install", bar(72));
  assert.equal(reserved(), "72px");
  release();
  assert.equal(reserved(), "");
});

test("releasing twice does not take a second bar's room away with it", () => {
  // React runs an effect's cleanup once, but a component that unmounts while a
  // release is already held in a closure is a real shape, and the second call
  // deleting a name it does not own would clear the other bar's claim.
  const reserved = fakeDocument();
  fakeResizeObserver();
  const consent = holdBottomReserve("consent", bar(56));
  const install = holdBottomReserve("install", bar(88));
  consent();
  consent();
  assert.equal(reserved(), "88px");
  install();
});

test("the server has no body to write to", () => {
  stub("document", undefined);
  assert.doesNotThrow(() => holdBottomReserve("consent", bar(56))());
});

// ── One writer, and every bar goes through it ──────────────────────────────

test("the body's bottom padding has exactly one writer", () => {
  const offenders = sources()
    .filter(([rel]) => rel !== "lib/bottom-reserve.ts")
    .filter(([, raw]) => /body\.style\.paddingBottom/.test(withoutComments(raw)))
    .map(([rel]) => rel);
  assert.deepEqual(offenders, [], "these set the reserve themselves, so they take turns clearing each other's");
});

test("both bars fixed to the foot of the page hold their room, under names of their own", () => {
  const names = new Set<string>();
  for (const file of ["components/ConsentStrip.tsx", "components/InstallPrompt.tsx"]) {
    const code = withoutComments(src(file));
    assert.match(code, /from "@\/lib\/bottom-reserve"/, `${file} reserves no room under a bar it fixes over the page`);
    const claim = code.match(/holdBottomReserve\("(\w+)",/);
    assert.ok(claim, `${file} imports the reserve and never holds one`);
    names.add(claim[1]);
  }
  // Two claims under one name is the bug this module was written to stop,
  // wearing the module as a fix: the map holds one entry and the taller bar's
  // height is whichever mounted last.
  assert.equal(names.size, 2, "both bars claim the reserve under the same name");
});
