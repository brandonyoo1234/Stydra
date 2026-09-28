/**
 * How long /upload keeps a student's place after the stream ends: SETTLE_MS,
 * run for real through the hook that uses it.
 *
 * tests/hold-place.test.ts checks the arithmetic (which row, how far it moved).
 * What it could not check is the clock: that a row growing in the commits right
 * after the stream (the ready banner, the cut-short notice) is still held, and
 * that one growing later — a row the student opened to edit — is not, so it
 * stays under their finger. That lives in `useHoldPlace`'s layout effect, which
 * nothing ran. Here it runs, through tests/hook-host, with `performance.now`
 * on a clock the test moves and a document of one card.
 */
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";

import { hookHost } from "./hook-host";
import { useHoldPlace } from "../lib/use-hold-place";
import { SETTLE_MS, HOLD_ATTR, HOLD_CARD } from "../lib/hold-place";

type Props = { showing: boolean; streaming: boolean; saved: boolean };

/** A page with one card on the screen, `docTop` pixels down the document. */
function page(t: TestContext) {
  const clock = { now: 0 };
  t.mock.method(performance, "now", () => clock.now);
  const scrolls: number[] = [];
  const win = {
    scrollY: 900,
    innerHeight: 844,
    scrollTo(_x: number, y: number) { win.scrollY = y; scrolls.push(y); },
    addEventListener() {},
    removeEventListener() {},
  };
  const card = {
    docTop: 1000,
    isConnected: true,
    getBoundingClientRect() {
      const top = card.docTop - win.scrollY;
      return { top, bottom: top + 200, height: 200 };
    },
  };
  const doc = {
    documentElement: { style: { scrollBehavior: "", overflowAnchor: "" } },
    querySelectorAll: (sel: string) => (sel === `[${HOLD_ATTR}="${HOLD_CARD}"]` ? [card] : []),
  };
  const g = globalThis as Record<string, unknown>;
  const before = { window: g.window, document: g.document };
  g.window = win;
  g.document = doc;
  t.after(() => { g.window = before.window; g.document = before.document; });
  /** Where the card is drawn now: the thing the student sees move, or not. */
  const onScreenAt = () => card.docTop - win.scrollY;
  return { clock, win, card, scrolls, onScreenAt };
}

test("a card that moves within SETTLE_MS of the stream ending is held; one that moves after is left under the finger", (t) => {
  const p = page(t);
  const host = hookHost((props: Props) => useHoldPlace(props));
  const streaming = { showing: true, streaming: true, saved: false };
  const done = { showing: true, streaming: false, saved: false };

  host.render(streaming);
  assert.equal(p.onScreenAt(), 100);
  // Mid-stream, a step above grows by 300: held.
  p.card.docTop += 300;
  host.render(streaming);
  assert.equal(p.onScreenAt(), 100, "mid-stream growth moved the card");

  // The stream ends.
  p.clock.now = 10_000;
  host.render(done);
  // The ready banner lands in the second after: held. (A fixed second, not a
  // fraction of SETTLE_MS, so a settle shortened to nothing is caught here.)
  p.clock.now = 11_000;
  p.card.docTop += 300;
  host.render(done);
  assert.equal(p.onScreenAt(), 100, "the ready banner a second after the stream moved the card");
  // And a moment before the settle runs out: still held.
  p.clock.now = 10_000 + SETTLE_MS - 1;
  p.card.docTop += 300;
  host.render(done);
  assert.equal(p.onScreenAt(), 100, "growth inside SETTLE_MS after the stream moved the card");

  // Past the settle, a row the student opened grows: nothing scrolls.
  const scrolled = p.scrolls.length;
  p.clock.now = 10_000 + SETTLE_MS + 1;
  p.card.docTop += 300;
  host.render(done);
  assert.equal(p.scrolls.length, scrolled, "the page scrolled after SETTLE_MS");
  assert.equal(p.onScreenAt(), 400, "the card was held after SETTLE_MS");
  host.unmount();
});

test("the save landing starts the settle again", (t) => {
  const p = page(t);
  const host = hookHost((props: Props) => useHoldPlace(props));
  host.render({ showing: true, streaming: true, saved: false });
  p.clock.now = 10_000;
  host.render({ showing: true, streaming: false, saved: false });

  // Long after the stream, the save lands and the not-saved panel goes.
  p.clock.now = 60_000;
  host.render({ showing: true, streaming: false, saved: true });
  p.clock.now = 61_000;
  p.card.docTop += 250;
  host.render({ showing: true, streaming: false, saved: true });
  assert.equal(p.onScreenAt(), 100, "growth a second after the save moved the card");
  p.clock.now = 60_000 + SETTLE_MS - 1;
  p.card.docTop += 250;
  host.render({ showing: true, streaming: false, saved: true });
  assert.equal(p.onScreenAt(), 100, "growth inside SETTLE_MS after the save moved the card");

  p.clock.now = 60_000 + SETTLE_MS + 1;
  p.card.docTop += 250;
  host.render({ showing: true, streaming: false, saved: true });
  assert.equal(p.onScreenAt(), 350, "the card was held after SETTLE_MS");
  host.unmount();
});
