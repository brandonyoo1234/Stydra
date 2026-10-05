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

import { START, armsBackGuard, followsInTab, leaveBy, pressExit, rateCard, replacesGuard, reviewExit, type ExitShown, type SessionState } from "../lib/review-session";
import { GUARD_KEY, backGuard, type HistoryLike } from "../lib/session-back-guard";
import { takeGuardsPlace } from "../lib/guard-nav";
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

test("a press moves the flags: a pause is spent once, the pass's summary once, and leaving moves nothing", () => {
  const s = rated(2, 5);
  const first = pressExit(s, NONE);
  assert.deepEqual(first, { decision: "pause", shown: { paused: true, pausedOnce: true, summaryShown: false } });
  // Keep studying clears `paused` only; the next press must leave.
  const again = pressExit(rated(3, 5), { ...first.shown, paused: false });
  assert.equal(again.decision, "leave");
  assert.deepEqual(again.shown, { paused: false, pausedOnce: true, summaryShown: false });
  let lap = rated(4, 5);
  lap = rateCard({ ...lap, flipped: true }, "hard", 5)!;
  const summary = pressExit(lap, { paused: false, pausedOnce: true, summaryShown: false });
  assert.deepEqual(summary, { decision: "summary", shown: { paused: true, pausedOnce: true, summaryShown: true } });
});

test("a button leaves by replacing the guard's entry, and by an ordinary navigation off it", () => {
  assert.equal(leaveBy({ __NA: true, [GUARD_KEY]: 17 }), "replace");
  assert.equal(leaveBy({ __NA: true }), "assign");
  assert.equal(leaveBy(null), "assign");
  assert.equal(leaveBy("/review"), "assign");
  const click = { defaultPrevented: false, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, preventDefault() {} };
  assert.equal(followsInTab(click), true);
  for (const k of ["metaKey", "ctrlKey", "shiftKey", "altKey", "defaultPrevented"] as const) {
    assert.equal(followsInTab({ ...click, [k]: true }), false, `${k} is the browser's`);
  }
  assert.equal(followsInTab({ ...click, button: 1 }), false, "a middle click opens a tab");
});

test("the guard is pushed by the first rating only", () => {
  assert.equal(armsBackGuard(START), true);
  assert.equal(armsBackGuard(rated(1, 5)), false);
  assert.equal(armsBackGuard(rated(5, 5)), false);
});

// ── Against a history ───────────────────────────────────────────────────────

function stack() {
  const entries: unknown[] = ["/previous", { __NA: true }];
  let at = 1;
  const listeners: ((state: unknown) => void)[] = [];
  const pop = () => { for (const l of listeners) l(entries[at]); };
  const h: HistoryLike & {
    at: () => number; length: () => number; onPop(l: (s: unknown) => void): void;
    /** A navigation to another document: `location.assign` or `location.replace`. */
    go(url: string, by: "assign" | "replace"): void;
    entry: () => unknown;
  } = {
    get state() { return entries[at]; },
    pushState(state: unknown) { entries.splice(at + 1, Infinity, state); at++; },
    go(url, by) {
      if (by === "replace") entries.splice(at, Infinity, url);
      else { entries.splice(at + 1, Infinity, url); at++; }
      // A new document: nothing of this page's is listening any more.
      listeners.length = 0;
    },
    entry: () => entries[at],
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
  let shown: ExitShown = NONE;
  const decide = () => {
    const press = pressExit(s, shown);
    shown = press.shown;
    return press.decision;
  };
  // The component's `leave`: the dashboard, by whichever way `leaveBy` says.
  const leave = () => h.go("/dashboard", leaveBy(h.state));
  h.onPop((state) => { if (guard.popped(state) && decide() === "leave") h.back(); });
  return {
    h,
    /** Exit in the header: a pause, or out through `leave`. */
    exitButton() { if (decide() === "leave") leave(); },
    /** "Back to dashboard" on the panel. */
    leave,
    rate() {
      const next = rateCard({ ...s, flipped: true }, "medium", total)!;
      if (armsBackGuard(s)) guard.arm();
      s = next;
      if (next.finished) guard.release();
    },
    resume() { shown = { ...shown, paused: false }; },
    exit: decide,
    get paused() { return shown.paused; },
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

/**
 * Back from the dashboard, after leaving by a button: the review once, then
 * wherever the student came from — what it did before the guard existed. A
 * guard left standing under the dashboard was a Back that changed nothing.
 */
function backFromDashboard(r: ReturnType<typeof review>) {
  assert.equal(r.h.entry(), "/dashboard");
  r.h.back();
  assert.ok(typeof r.h.entry() === "object" && !(GUARD_KEY in (r.h.entry() as object)), "Back lands on the review, not its guard");
  r.h.back();
  assert.equal(r.h.entry(), "/previous", "and the next Back leaves it");
}

test("Exit, then Back to dashboard on the pause: Back from the dashboard is never a dead press", () => {
  const r = review(5);
  r.rate(); r.rate();
  r.exitButton();
  assert.equal(r.paused, true);
  r.leave();
  backFromDashboard(r);
});

test("Exit, Keep studying, a card, Exit again: out to the dashboard, and Back works from there", () => {
  const r = review(5);
  r.rate(); r.rate();
  r.exitButton();
  r.resume();
  r.rate();
  r.exitButton();
  backFromDashboard(r);
});

test("a pause by Back, then Back to dashboard: an ordinary navigation keeps the review under it", () => {
  const r = review(5);
  r.rate(); r.rate();
  r.h.back();
  assert.equal(r.paused, true);
  r.leave();
  backFromDashboard(r);
});

test("a finished session's Back to dashboard: the guard is already down", () => {
  const r = review(5);
  for (let i = 0; i < 5; i++) r.rate();
  r.leave();
  backFromDashboard(r);
});

// ── The page's own nav links ────────────────────────────────────────────────
//
// The logo and "← Dashboard" above the session (components/SessionNavLink.tsx)
// were plain pushes: rate a card, tap Dashboard, and the dashboard sat on the
// guard — Back, then a Back that changed nothing, then out.

const CLICK = { defaultPrevented: false, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, preventDefault() {} };

test("a nav link replaces the guard on a plain click, and pushes off it or for the browser's clicks", () => {
  const onGuard = { __NA: true, [GUARD_KEY]: 17 };
  assert.equal(replacesGuard(CLICK, onGuard), true);
  assert.equal(replacesGuard(CLICK, { __NA: true }), false, "no guard: the link pushes");
  assert.equal(replacesGuard(CLICK, null), false);
  for (const k of ["metaKey", "ctrlKey", "shiftKey", "altKey", "defaultPrevented"] as const) {
    assert.equal(replacesGuard({ ...CLICK, [k]: true }, onGuard), false, `${k} is the browser's`);
  }
  assert.equal(replacesGuard({ ...CLICK, button: 1 }, onGuard), false, "a middle click opens a tab");
});

/** A nav link: a client navigation that replaces when `replacesGuard` says so. */
function navLink(r: ReturnType<typeof review>, href: string) {
  r.h.go(href, replacesGuard(CLICK, r.h.state) ? "replace" : "assign");
}

for (const href of ["/dashboard", "/"]) {
  test(`rate one, then the nav's ${href}: Back lands on the review, and the next Back leaves`, () => {
    const r = review(5);
    r.rate();
    navLink(r, href);
    assert.equal(r.h.entry(), href);
    r.h.back();
    assert.ok(typeof r.h.entry() === "object" && !(GUARD_KEY in (r.h.entry() as object)), "Back lands on the review, not its guard");
    r.h.back();
    assert.equal(r.h.entry(), "/previous", "and the next Back leaves it");
  });
}

test("Exit's pause, then the nav's Dashboard: one Back to the review, one out", () => {
  const r = review(5);
  r.rate();
  r.exitButton();
  assert.equal(r.paused, true);
  navLink(r, "/dashboard");
  backFromDashboard(r);
});

test("nothing rated: the nav's Dashboard is the push it always was", () => {
  const r = review(5);
  navLink(r, "/dashboard");
  assert.equal(r.h.length(), 3, "pushed over the review");
  backFromDashboard(r);
});

// ── The phone's tab bar ─────────────────────────────────────────────────────
//
// Drawn over /review and /weak-spots like every signed-in screen
// (app/loading-wrapper.tsx), and its tabs were the same plain pushes: rate a
// card, tap Upload, and Back needed three presses, the second changing nothing.
// The tab's click is `takeGuardsPlace` (lib/guard-nav.ts), run here as written.

/**
 * A tab pressed: the handler, and then the Link's own push unless the handler
 * kept the click. Says which way it went.
 */
function tab(r: ReturnType<typeof review>, href: string, click = CLICK): "replace" | "push" | "the browser's" {
  let prevented = false;
  let replaced = 0;
  takeGuardsPlace({ ...click, preventDefault() { prevented = true; } }, r.h.state, () => { replaced++; r.h.go(href, "replace"); });
  assert.equal(replaced, prevented ? 1 : 0, "a click is kept exactly when the tab navigates by itself");
  if (prevented) return "replace";
  // A new tab or window: this page's history does not move.
  if (!followsInTab(click)) return "the browser's";
  r.h.go(href, "assign");
  return "push";
}

/** Back presses until off the app, and how many of them changed nothing on screen. */
function backsOut(r: ReturnType<typeof review>) {
  let presses = 0;
  let dead = 0;
  while (r.h.entry() !== "/previous") {
    const from = r.h.entry();
    const wasPaused = r.paused;
    r.h.back();
    presses++;
    const to = r.h.entry();
    // Two entries of the review's own address, and no pause drawn between them.
    if (typeof from === "object" && typeof to === "object" && r.paused === wasPaused) dead++;
    assert.ok(presses < 10, "Back never leaves");
  }
  return { presses, dead };
}

for (const href of ["/upload", "/dashboard", "/quiz", "/voice-tutor", "/upgrade"]) {
  test(`rate one, then the tab bar's ${href}: two Backs leave the app and neither is a dead press`, () => {
    const r = review(5);
    r.rate();
    assert.equal(r.h.length(), 3, "the guard is standing");
    assert.equal(tab(r, href), "replace");
    assert.equal(r.h.entry(), href);
    assert.equal(r.h.length(), 3, "the tab's screen took the guard's entry; nothing was added");
    assert.deepEqual(backsOut(r), { presses: 2, dead: 0 });
  });
}

test("a tab pushed over the guard is the dead press this replaces: three Backs, the second changing nothing", () => {
  // What the bar did: the Link's push, whatever history held.
  const r = review(5);
  r.rate();
  r.h.go("/upload", "assign");
  assert.deepEqual(backsOut(r), { presses: 3, dead: 1 });
});

test("nothing rated: a tab is the push it always was", () => {
  const r = review(5);
  assert.equal(tab(r, "/upload"), "push");
  assert.equal(r.h.length(), 3, "pushed over the review");
  assert.deepEqual(backsOut(r), { presses: 2, dead: 0 });
});

test("a finished session, and a pause reached by Back: the guard is not under the student, so a tab pushes", () => {
  const done = review(5);
  for (let i = 0; i < 5; i++) done.rate();
  assert.equal(tab(done, "/upload"), "push");
  assert.deepEqual(backsOut(done), { presses: 2, dead: 0 });

  const paused = review(5);
  paused.rate();
  paused.h.back();
  assert.equal(paused.paused, true);
  assert.equal(tab(paused, "/upload"), "push");
  assert.deepEqual(backsOut(paused), { presses: 2, dead: 0 });
});

test("Exit's pause with the guard still standing, then a tab: it takes the guard's place", () => {
  const r = review(5);
  r.rate();
  r.exitButton();
  assert.equal(r.paused, true);
  assert.equal(tab(r, "/dashboard"), "replace");
  backFromDashboard(r);
});

test("a tab opened in a new tab or window, or a click something else kept, is left alone on the guard", () => {
  for (const k of ["metaKey", "ctrlKey", "shiftKey", "altKey", "defaultPrevented"] as const) {
    const r = review(5);
    r.rate();
    assert.equal(tab(r, "/upload", { ...CLICK, [k]: true }), "the browser's", k);
    assert.equal(r.h.length(), 3, `${k}: this page's history moved`);
  }
  const r = review(5);
  r.rate();
  assert.equal(tab(r, "/upload", { ...CLICK, button: 1 }), "the browser's", "a middle click");
});

test("every tab in the phone's bar carries the guard-aware click, and replaces rather than pushes", () => {
  const wrapper = withoutComments(src("app/loading-wrapper.tsx"));
  const at = wrapper.indexOf("function BottomNav(");
  assert.notEqual(at, -1, "BottomNav is gone from app/loading-wrapper.tsx");
  const end = wrapper.indexOf("\nfunction ", at + 1);
  const nav = wrapper.slice(at, end === -1 ? undefined : end);
  assert.match(wrapper, /import \{ takeGuardsPlace \} from "@\/lib\/guard-nav";/);
  // One Link, drawn by the loop over every tab — the four, and the fifth.
  assert.equal(nav.split("<Link").length - 1, 1, "a tab drawn outside the loop is a tab without the handler");
  assert.match(nav, /\{items\.map\(\(item\) => \{/);
  assert.match(
    nav,
    /<Link key=\{item\.href\} href=\{item\.href\} prefetch=\{prefetch\}\s*aria-label=\{t\(item\.labelKey\)\}\s*aria-current=\{active \? "page" : undefined\}\s*onClick=\{\(e\) => takeGuardsPlace\(e, window\.history\.state, \(\) => router\.replace\(item\.href\)\)\}\s*className=/,
    "a tab pressed on the review's Back guard goes on top of it again",
  );
  // The router is the hook's, read before the early return, and used for nothing else here.
  assert.match(nav, /const router = useRouter\(\);[\s\S]*if \(!showsBottomNav\(loggedIn, pathname\)\) return null;/);
  assert.equal(nav.split("router.").length - 1, 1, "the bar navigates in one place");
  assert.doesNotMatch(nav, /router\.push|location\.(assign|replace|href)/, "a tab is a soft navigation: a rating's write still out has to land");
  // The handler itself: on the guard, in this tab, keep the click and replace — in that order.
  const helper = withoutComments(src("lib/guard-nav.ts"));
  assert.match(helper, /if \(!replacesGuard\(click, state\)\) return;\s*click\.preventDefault\(\);\s*replace\(\);/);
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
  // The flags move exactly as `pressExit` moves them — the function the
  // history tests above run.
  const decide = callback("decideExit");
  assert.match(decide, /const \{ decision, shown \} = pressExit\(session, \{\s*paused, pausedOnce: pausedOnce\.current, summaryShown: summaryOnce\.current,\s*\}\);/);
  assert.match(decide, /pausedOnce\.current = shown\.pausedOnce;/);
  assert.match(decide, /summaryOnce\.current = shown\.summaryShown;/);
  assert.match(decide, /setPaused\(shown\.paused\);/);
  assert.match(decide, /return decision;/);
  // Exit stops on the pause: the link's own navigation is cancelled unless
  // the decision is to leave.
  assert.match(callback("onExitClick"), /if \(decideExit\(\) === "leave"\) \{ leave\(e\); return; \}\s*e\.preventDefault\(\);/);
  // Back has stepped off the guard already; leaving is one more step back,
  // after the ratings in flight.
  assert.match(callback("onBack"), /if \(decideExit\(\) !== "leave"\) return;\s*(?:trackSave\(saves\.current, flushOutbox\(\)\);\s*)?void settleWithin\(saves\.current, EXIT_WAIT_MS\)\.then\(\(\) => window\.history\.back\(\)\);/);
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
  // In the layout from the first card, hidden until a rating: drawn late it
  // took its width from the title, which wrapped and pushed the card down.
  assert.doesNotMatch(SESSION.slice(open - 40, open), /&&\s*\(\s*$/, "the Exit is mounted on the first rating again");
  assert.match(anchor, /className=\{`[^`]*\$\{session\.rated > 0 \? "" : " invisible"\}`\}/);
  assert.match(anchor, /aria-hidden=\{session\.rated > 0 \? undefined : true\}/);
  assert.match(anchor, /tabIndex=\{session\.rated > 0 \? undefined : -1\}/);
  assert.match(callback("onExitClick"), /leave\(e\)/);
});

test("leaving by a button takes the guard's entry with it", () => {
  const leave = callback("leave");
  assert.match(leave, /const by = leaveBy\(window\.history\.state\);/);
  assert.match(leave, /by === "replace"\s*\? \(\) => window\.location\.replace\("\/dashboard"\)\s*: \(\) => window\.location\.assign\("\/dashboard"\)/);
  assert.match(leave, /holdExit\(e, saves\.current, \{ leaving, go \}\)/);
  // With nothing in flight holdExit lets the link through, and the link pushes.
  assert.match(leave, /else if \(exit === "through" && by === "replace" && followsInTab\(e\)\) \{ e\.preventDefault\(\); go\(\); \}/);
  // Both of the review's ways to the dashboard by a button go through it.
  assert.equal(SESSION.split('href="/dashboard"').length - 1, 2);
  assert.match(SESSION, /<a href="\/dashboard" onClick=\{leave\}/);
});

test("both pages' logo and Dashboard links carry the guard-aware handler", () => {
  for (const page of ["app/review/page.tsx", "app/weak-spots/page.tsx"]) {
    const code = withoutComments(src(page));
    const nav = code.slice(code.indexOf("<nav"), code.indexOf("</nav>"));
    assert.ok(nav.length > 0, `${page} has no nav`);
    assert.match(nav, /<SessionNavLink href="\/" /, `${page}: the logo`);
    assert.match(nav, /<SessionNavLink href="\/dashboard" /, `${page}: Dashboard`);
    assert.doesNotMatch(nav, /<Link\b/, `${page}: a plain push left in the nav`);
  }
  const link = withoutComments(src("components/SessionNavLink.tsx"));
  assert.match(link, /if \(!replacesGuard\(e, window\.history\.state\)\) return;\s*e\.preventDefault\(\);\s*router\.replace\(href\);/);
  // The caller's own onClick still runs, first, and can keep the click.
  assert.ok(link.indexOf("onClick?.(e)") !== -1 && link.indexOf("onClick?.(e)") < link.indexOf("replacesGuard(e"));
});
