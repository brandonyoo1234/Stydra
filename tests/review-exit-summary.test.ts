/**
 * The daily review and /weak-spots pause on a summary at the first Exit or
 * Back.
 *
 * Their only summary was the one after the last card, and that panel is where
 * the return day, the calendar link and the app's one notification ask are
 * drawn. The screen had no Exit, and the phone's Back went straight past the
 * session to the dashboard, so a student who stopped after a few cards — the
 * usual way to stop — saw none of it. The pack overlay had already solved this
 * (lib/session-back-guard.ts, `exitDecision` in lib/study-deck.ts); this is the
 * same rule, fed from the review's own state (`reviewExit`), and the same
 * guard, wired into components/ReviewSession.tsx.
 *
 * The first half is the decision and the guard against a stand-in history; the
 * second reads the component, because what matters most there — that the push
 * happens inside the rating's press, and that the pause is the panel holding
 * the push ask — is wiring.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { START, armsBackGuard, rateCard, reviewExit, type SessionState } from "../lib/review-session";
import { backGuard, type HistoryLike } from "../lib/session-back-guard";
import { block, closeParen, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const NONE = { paused: false, pausedOnce: false, summaryShown: false };

/** `n` cards rated Got it, from the start of a `total`-card session. */
function rated(n: number, total: number): SessionState {
  let s = START;
  for (let i = 0; i < n; i++) s = rateCard({ ...s, flipped: true }, "medium", total)!;
  return s;
}

// ── The decision ────────────────────────────────────────────────────────────

test("nothing rated leaves at once: there is nothing for a pause to say", () => {
  assert.equal(reviewExit(START, NONE), "leave");
});

test("the first Exit or Back after a rating pauses, and the next one leaves", () => {
  const s = rated(2, 5);
  assert.equal(reviewExit(s, NONE), "pause");
  // The pause is on screen: this press is the answer to it.
  assert.equal(reviewExit(s, { ...NONE, paused: true, pausedOnce: true }), "leave");
  // Keep studying, a card more, Exit again: the pause has been shown once.
  assert.equal(reviewExit(rated(3, 5), { ...NONE, pausedOnce: true }), "leave");
});

test("a finished session is its own summary; Exit there only leaves", () => {
  const done = rated(5, 5);
  assert.equal(done.finished, true);
  assert.equal(reviewExit(done, NONE), "leave");
});

test("every card rated with second looks owed is the finished pass's summary, owed once", () => {
  // Four Got it and a Forgot on the last: the lap begins on that card.
  let s = rated(4, 5);
  s = rateCard({ ...s, flipped: true }, "hard", 5)!;
  assert.equal(s.lap && !s.finished, true);
  assert.equal(reviewExit(s, NONE), "summary");
  // Owed even after an earlier pause — the pack's lesson (lib/study-deck.ts).
  assert.equal(reviewExit(s, { ...NONE, pausedOnce: true }), "summary");
  assert.equal(reviewExit(s, { ...NONE, pausedOnce: true, summaryShown: true }), "leave");
});

test("the guard is pushed by the first rating only", () => {
  assert.equal(armsBackGuard(START), true);
  assert.equal(armsBackGuard(rated(1, 5)), false);
  assert.equal(armsBackGuard(rated(5, 5)), false);
});

// ── Against a history ───────────────────────────────────────────────────────

function stack() {
  const entries: unknown[] = ["/dashboard", { __NA: true }];
  let at = 1;
  const listeners: ((state: unknown) => void)[] = [];
  const pop = () => { for (const l of listeners) l(entries[at]); };
  const h: HistoryLike & { at: () => number; length: () => number; onPop(l: (s: unknown) => void): void } = {
    get state() { return entries[at]; },
    pushState(state: unknown) { entries.splice(at + 1, Infinity, state); at++; },
    back() { if (at > 0) { at--; pop(); } },
    at: () => at,
    length: () => entries.length,
    onPop(l) { listeners.push(l); },
  };
  return h;
}

/**
 * The component's session, reduced to its history: `rate` arms on the first
 * rating and releases on the last, and a pop the guard calls Back runs the
 * same decision as Exit — leaving by one more step back.
 */
function review(total: number) {
  const h = stack();
  const guard = backGuard(h);
  let s = START;
  let paused = false;
  let pausedOnce = false;
  let summaryShown = false;
  const decide = () => {
    const d = reviewExit(s, { paused, pausedOnce, summaryShown });
    if (d === "pause") pausedOnce = true;
    if (d === "summary") summaryShown = true;
    if (d !== "leave") paused = true;
    return d;
  };
  h.onPop((state) => { if (guard.popped(state) && decide() === "leave") h.back(); });
  return {
    h,
    rate() {
      const next = rateCard({ ...s, flipped: true }, "medium", total)!;
      if (armsBackGuard(s)) guard.arm();
      s = next;
      if (next.finished) guard.release();
    },
    resume() { paused = false; },
    exit: decide,
    get paused() { return paused; },
  };
}

test("rate two, Back: the pause, still on the review; Back again leaves", () => {
  const r = review(5);
  r.rate(); r.rate();
  assert.equal(r.h.length(), 3, "one entry, pushed by the first rating");
  r.h.back();
  assert.equal(r.paused, true);
  assert.equal(r.h.at(), 1, "still on the review");
  r.h.back();
  assert.equal(r.h.at(), 0, "the second Back leaves");
});

test("Exit pauses with the guard still standing, and Back from the pause leaves in one press", () => {
  const r = review(5);
  r.rate(); r.rate();
  assert.equal(r.exit(), "pause");
  assert.equal(r.h.at(), 2);
  r.h.back();
  assert.equal(r.h.at(), 0, "off the guard, and off the review with it");
});

test("finishing every card leaves one entry behind and the next Back leaves", () => {
  const r = review(5);
  for (let i = 0; i < 5; i++) r.rate();
  assert.equal(r.h.length(), 3, "one guard entry for the whole session");
  assert.equal(r.h.at(), 1, "stepped off it by the last rating");
  r.h.back();
  assert.equal(r.h.at(), 0);
  assert.equal(r.paused, false, "no pause over a finished session");
});

test("nothing rated: no entry, and Back leaves", () => {
  const r = review(5);
  assert.equal(r.h.length(), 2);
  r.h.back();
  assert.equal(r.h.at(), 0);
  assert.equal(r.paused, false);
});

// ── The component ───────────────────────────────────────────────────────────

const SESSION = withoutComments(src("components/ReviewSession.tsx"));

function callback(name: string): string {
  const at = SESSION.indexOf(`const ${name} = useCallback(`);
  assert.notEqual(at, -1, `${name} is gone`);
  return block(SESSION, SESSION.indexOf("{", SESSION.indexOf("=>", at)));
}

function effects(): string[] {
  const out: string[] = [];
  for (let at = SESSION.indexOf("useEffect("); at !== -1; at = SESSION.indexOf("useEffect(", at + 1)) {
    out.push(SESSION.slice(at, closeParen(SESSION, SESSION.indexOf("(", at))));
  }
  return out;
}

test("the review holds a Back guard, armed in the rating's press on the first card", () => {
  assert.match(SESSION, /import \{ useBackGuard, useBackGuardPop \} from "@\/lib\/session-back-guard";/);
  assert.match(SESSION, /const backGuard = useBackGuard\(\);/);
  const rate = callback("rate");
  assert.match(rate, /if \(armsBackGuard\(session\)\) backGuard\.arm\(\);/);
  // Before the state moves, so it reads the state the rating was made in.
  assert.ok(rate.indexOf("backGuard.arm()") < rate.indexOf("setSession(next)"));
  assert.equal(SESSION.split(".arm(").length - 1, 1, "armed in one place");
  for (const effect of effects()) assert.doesNotMatch(effect, /\.arm\(|pushState/, "pushed from an effect");
  // The finished panel is the summary: the last rating steps off the guard.
  assert.match(rate, /if \(next\.finished\) backGuard\.release\(\);/);
});

test("Back is Exit: the pop runs the same decision, and the pause is the summary panel", () => {
  assert.match(SESSION, /useBackGuardPop\(backGuard, onBack\);/);
  assert.match(callback("onBack"), /decideExit\(\)/);
  assert.match(callback("onExitClick"), /decideExit\(\)/);
  assert.match(callback("decideExit"), /reviewExit\(session,/);
  assert.match(callback("decideExit"), /setPaused\(true\)/);
  // The pause draws the finished branch — the one with the return day, the
  // calendar link and the push ask — not a panel of its own.
  assert.match(SESSION, /const finished = ended \|\| paused;/);
  const summary = SESSION.slice(SESSION.indexOf("if (finished) {"), SESSION.indexOf("return (\n    <div>"));
  for (const part of ["<PushAsk", "{upcoming && (", "{calendar && !inApp && (", 't("pack.keepStudying")']) {
    assert.ok(summary.includes(part), `the paused summary lacks ${part}`);
  }
  assert.match(summary, /pausedEarly\s*\? t\("pack\.ratedSoFar", \{ done: session\.rated, total \}\)/);
  assert.match(SESSION, /const completionTitle = pausedEarly\s*\? t\("pack\.sessionPaused"\)/);
  assert.match(SESSION, /const pausedEarly = paused && !ended && !session\.lap;/);
  // No confetti for a pause: it is only fired by the rating that finishes.
  assert.equal(SESSION.split("setConfetti(true)").length - 1, 1);
  assert.match(callback("rate"), /if \(next\.finished\) setConfetti\(true\);/);
});

test("Exit sits in the header once a card is rated, and the second press leaves through leave", () => {
  const at = SESSION.indexOf('{t("pack.exit")}');
  assert.notEqual(at, -1, "no Exit on the review");
  const open = SESSION.lastIndexOf("<a ", at);
  const anchor = SESSION.slice(open, at);
  assert.match(anchor, /href="\/dashboard"/);
  assert.match(anchor, /onClick=\{onExitClick\}/);
  assert.match(SESSION.slice(open - 40, open), /\{session\.rated > 0 && \(\s*$/);
  assert.match(callback("onExitClick"), /leave\(e\)/);
});
