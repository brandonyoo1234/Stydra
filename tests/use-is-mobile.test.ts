/**
 * The media-query store behind useIsMobile.
 *
 * The version this replaces read `window.innerWidth` once inside a mount effect
 * and kept the answer forever. Two things follow from that, and both are what
 * these tests are pinning: it never noticed a rotation, and it always rendered
 * the desktop branch once before correcting itself — on the landing page, where
 * nearly every section is wrapped in a component that consults it.
 *
 * The React binding is two lines over these functions, so testing them is
 * testing the behaviour without needing a renderer.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { subscribeToMobile, isMobileNow } from "../lib/use-is-mobile";

type Listener = () => void;

/** A fake matchMedia whose result can be flipped, notifying its listeners. */
function fakeWindow(initial: boolean) {
  const listeners = new Set<Listener>();
  let matches = initial;
  const queries: string[] = [];

  const win = {
    matchMedia(q: string) {
      queries.push(q);
      return {
        get matches() {
          return matches;
        },
        addEventListener(type: string, fn: Listener) {
          assert.equal(type, "change");
          listeners.add(fn);
        },
        removeEventListener(_type: string, fn: Listener) {
          listeners.delete(fn);
        },
      };
    },
  };

  return {
    install() {
      (globalThis as { window?: unknown }).window = win;
    },
    uninstall() {
      delete (globalThis as { window?: unknown }).window;
    },
    resize(next: boolean) {
      matches = next;
      for (const fn of listeners) fn();
    },
    listenerCount: () => listeners.size,
    queries,
  };
}

test("without a window the answer is desktop, and subscribing is a no-op", () => {
  // Server render and any environment without matchMedia. It must not throw,
  // and it must agree with the server snapshot or hydration flickers.
  assert.equal(isMobileNow(), false);
  const unsubscribe = subscribeToMobile(() => {
    throw new Error("should never fire");
  });
  assert.equal(typeof unsubscribe, "function");
  unsubscribe();
});

test("the first read is already correct — no render on the wrong branch", () => {
  // The whole point over useState(false) + useEffect: a phone got the desktop
  // layout for one render, every time, on every Reveal on the landing page.
  const w = fakeWindow(true);
  w.install();
  try {
    assert.equal(isMobileNow(), true);
    assert.deepEqual(w.queries, ["(max-width: 767.98px)"], "asks for the md breakpoint");
  } finally {
    w.uninstall();
  }
});

test("a viewport change notifies subscribers and moves the answer", () => {
  // Rotating a phone to landscape. The old code never heard about this.
  const w = fakeWindow(true);
  w.install();
  try {
    let notified = 0;
    const unsubscribe = subscribeToMobile(() => notified++);

    assert.equal(isMobileNow(), true);
    w.resize(false);
    assert.equal(notified, 1);
    assert.equal(isMobileNow(), false);

    w.resize(true);
    assert.equal(notified, 2);
    assert.equal(isMobileNow(), true);

    unsubscribe();
  } finally {
    w.uninstall();
  }
});

test("unsubscribing detaches the listener", () => {
  // Every Reveal on the page subscribes; leaking one listener per mount would
  // accumulate across navigations.
  const w = fakeWindow(false);
  w.install();
  try {
    const unsubscribe = subscribeToMobile(() => {});
    assert.equal(w.listenerCount(), 1);
    unsubscribe();
    assert.equal(w.listenerCount(), 0);
  } finally {
    w.uninstall();
  }
});
