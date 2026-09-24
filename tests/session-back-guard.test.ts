/**
 * The phone's Back button, inside a study or recall session.
 *
 * Both overlays are state on the pack page, so the platform Back — Android's
 * button, the iOS edge swipe, an in-app browser's arrow — used to go straight
 * past them to whatever came before the pack, skipping the paused summary that
 * says when the cards are next due and the notification ask under it. The fix
 * is one history entry per session (lib/session-back-guard.ts): pushed by the
 * first rating, popped into the same `exit` the Exit button calls, taken down
 * by the button that closes the session.
 *
 * There is no browser in this suite, so the first half drives the guard
 * against a stand-in history that keeps entries and fires `popstate` the way
 * a traverse does. The second half reads the pack page, because the parts
 * that matter most — that the push happens inside the rating's click and
 * nowhere else, and which buttons take the guard down — are wiring.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { GUARD_KEY, backGuard, guardPop, type HistoryLike } from "../lib/session-back-guard";
import { block, closeParen, sources, src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ── A history to push onto ───────────────────────────────────────────────────

/** What Next's app router keeps in every entry it owns. */
const NEXT_STATE = { __NA: true, __PRIVATE_NEXTJS_INTERNALS_TREE: { tree: "pack" } };

type Stack = HistoryLike & {
  /** Where the student is, as an index into `entries`. */
  readonly at: number;
  readonly entries: unknown[];
  /** Every `pushState` call's arguments, as they were passed. */
  readonly pushes: unknown[][];
  forward(): void;
  /** Something other than the guard rewriting the current entry's state. */
  replace(state: unknown): void;
  /** Follow a link: a new entry, the forward ones dropped. */
  navigate(state: unknown): void;
  onPop(listener: (state: unknown) => void): void;
};

function stack(start: unknown = NEXT_STATE): Stack {
  const entries: unknown[] = ["before the pack", start];
  const pushes: unknown[][] = [];
  const listeners: ((state: unknown) => void)[] = [];
  let at = 1;
  const pop = () => { for (const l of listeners) l(entries[at]); };
  return {
    get state() { return entries[at]; },
    get at() { return at; },
    entries,
    pushes,
    pushState(...args: unknown[]) {
      pushes.push(args);
      entries.splice(at + 1, Infinity, args[0]);
      at++;
    },
    back() { if (at > 0) { at--; pop(); } },
    forward() { if (at < entries.length - 1) { at++; pop(); } },
    replace(state) { entries[at] = state; },
    navigate(state) { entries.splice(at + 1, Infinity, state); at++; },
    onPop(listener) { listeners.push(listener); },
  };
}

/** A session on `h`: its guard, wired to a count of the times Back meant Exit. */
function session(h: Stack) {
  const guard = backGuard(h);
  let exits = 0;
  h.onPop((state) => { if (guard.popped(state)) exits++; });
  return { guard, exits: () => exits };
}

// ── What a popstate means ───────────────────────────────────────────────────

test("a pop off the guard is Back, and anything without this guard's id is off it", () => {
  const held = { id: 7, onTop: true };
  assert.equal(guardPop(held, NEXT_STATE), "dismiss");
  assert.equal(guardPop(held, null), "dismiss");
  assert.equal(guardPop(held, "not an object"), "dismiss");
  // Another session's guard, left behind by a link — not this one.
  assert.equal(guardPop(held, { ...NEXT_STATE, [GUARD_KEY]: 6 }), "dismiss");
  // Still on it: some other traverse, nothing to do.
  assert.equal(guardPop(held, { ...NEXT_STATE, [GUARD_KEY]: 7 }), "ignore");
});

test("off the guard, only Forward back onto it means anything", () => {
  const off = { id: 7, onTop: false };
  assert.equal(guardPop(off, { ...NEXT_STATE, [GUARD_KEY]: 7 }), "rearm");
  // The second Back, leaving the pack: none of the session's business.
  assert.equal(guardPop(off, "before the pack"), "ignore");
  assert.equal(guardPop(off, NEXT_STATE), "ignore");
  // And a session that rated nothing has no guard to pop.
  assert.equal(guardPop(null, NEXT_STATE), "ignore");
});

// ── Against a history ───────────────────────────────────────────────────────

test("the first rating pushes one entry at the same address, carrying Next's state", () => {
  const h = stack();
  const { guard } = session(h);
  guard.arm();
  guard.arm(); // the second rating — one guard per session
  assert.equal(h.pushes.length, 1);
  const [state, unused, ...url] = h.pushes[0];
  // No URL: with one, Next's patched pushState dispatches a navigation.
  assert.deepEqual(url, []);
  assert.equal(unused, "");
  const pushed = state as Record<string, unknown>;
  assert.equal(pushed.__NA, true);
  assert.deepEqual(pushed.__PRIVATE_NEXTJS_INTERNALS_TREE, NEXT_STATE.__PRIVATE_NEXTJS_INTERNALS_TREE);
  assert.equal(typeof pushed[GUARD_KEY], "number");
  // The pack's own entry is untouched underneath it.
  assert.equal(h.entries[1], NEXT_STATE);
});

test("Back pauses once, and the second Back leaves the pack", () => {
  const h = stack();
  const s = session(h);
  s.guard.arm();
  h.back();
  assert.equal(s.exits(), 1);
  assert.equal(h.state, NEXT_STATE, "still on the pack, looking at the paused summary");
  h.back();
  assert.equal(s.exits(), 1, "the second Back is not another Exit");
  assert.equal(h.state, "before the pack");
  assert.equal(h.pushes.length, 1, "and nothing was pushed back on the way");
});

test("Done after a Back that paused does not step back again", () => {
  // The Back already took the student off the guard. A `back()` now would take
  // them off the pack too — from a button that only said Done.
  const h = stack();
  const s = session(h);
  s.guard.arm();
  h.back();
  s.guard.release();
  assert.equal(h.state, NEXT_STATE);
  assert.equal(h.at, 1);
});

test("Done while on the guard steps off it, and the step is not read as Back", () => {
  const h = stack();
  const s = session(h);
  s.guard.arm();
  s.guard.release();
  assert.equal(h.at, 1, "back on the pack's own entry, so the next Back leaves");
  assert.equal(s.exits(), 0, "releasing is not an Exit");
  h.back();
  assert.equal(h.state, "before the pack");
  assert.equal(s.exits(), 0);
});

test("a restarted run pushes a guard of its own after the old one comes down", () => {
  const h = stack();
  const s = session(h);
  s.guard.arm();
  s.guard.release();
  s.guard.arm();
  assert.equal(h.pushes.length, 2);
  assert.equal(h.entries.length, 3, "the old guard's entry was replaced, not stacked");
  h.back();
  assert.equal(s.exits(), 1);
});

test("a guard whose state was rewritten under it is left alone rather than guessed at", () => {
  const h = stack();
  const s = session(h);
  s.guard.arm();
  h.replace(NEXT_STATE);
  s.guard.release();
  assert.equal(h.at, 2, "no back() off an entry that can't be shown to be the guard");
});

test("Forward onto the guard after a pause puts the student back on it", () => {
  const h = stack();
  const s = session(h);
  s.guard.arm();
  h.back();
  h.forward();
  assert.equal(s.exits(), 1, "Forward is not an Exit");
  s.guard.release();
  assert.equal(h.at, 1, "and Done steps off it again");
});

test("a guard left behind by the paused panel's link is not mistaken for a new one", () => {
  // The paused Done is a link to `/`, and does not release: its guard stays in
  // history. Back from `/` lands on it, and a new session there pushes its own
  // guard over state that already carries a marker.
  const h = stack();
  const first = session(h);
  first.guard.arm();
  h.navigate({ ...NEXT_STATE, tree: "home" });
  h.back();
  assert.equal(first.exits(), 0);

  const second = session(h);
  second.guard.arm();
  h.back();
  assert.equal(second.exits(), 1, "popping onto the stale guard is still Back");
});

test("a pack entry with no state still gets a guard", () => {
  const h = stack(null);
  const s = session(h);
  s.guard.arm();
  assert.equal(typeof (h.state as Record<string, unknown>)[GUARD_KEY], "number");
  h.back();
  assert.equal(s.exits(), 1);
});

// ── The wiring on the pack page ─────────────────────────────────────────────

const page = withoutComments(src("app/pack/[id]/page.tsx"));
const lib = withoutComments(src("lib/session-back-guard.ts"));

/** One component of the page, from its `function` line to the next one's. */
function component(name: string): string {
  const at = page.indexOf(`function ${name}(`);
  assert.notEqual(at, -1, `${name} is gone`);
  const end = page.indexOf("\nfunction ", at + 1);
  return page.slice(at, end === -1 ? undefined : end);
}

/** The body of `function name(…) {…}` in `source`. */
function fn(source: string, name: string): string {
  const at = source.indexOf(`function ${name}(`);
  assert.notEqual(at, -1, `${name} is gone`);
  const params = closeParen(source, source.indexOf("(", at));
  return block(source, source.indexOf("{", params));
}

/** The body of `const name = useCallback(…)`'s function. */
function callback(source: string, name: string): string {
  const at = source.indexOf(`const ${name} = useCallback(`);
  assert.notEqual(at, -1, `${name} is gone`);
  return block(source, source.indexOf("{", source.indexOf("=>", at)));
}

/** Every `useEffect(…)` call in `source`, whole. */
function effects(source: string): string[] {
  const out: string[] = [];
  for (let at = source.indexOf("useEffect("); at !== -1; at = source.indexOf("useEffect(", at + 1)) {
    out.push(source.slice(at, closeParen(source, source.indexOf("(", at))));
  }
  return out;
}

/** The opening `<button` or `<Link` tag of the control labelled with `key`. */
function control(source: string, key: string): string {
  const label = source.indexOf(`{t("${key}")}`);
  assert.notEqual(label, -1, `${key} is gone`);
  const start = Math.max(source.lastIndexOf("<button", label), source.lastIndexOf("<Link", label));
  return tag(source, start);
}

const study = component("StudyMode");
const recall = component("RecallMode");

test("the push lives in the rating's click, on the first card, and nowhere else", () => {
  assert.match(callback(study, "handleRate"), /if \(deck\.done === 0\) backGuard\.arm\(\);/);
  assert.match(fn(recall, "record"), /if \(answered === 0\) backGuard\.arm\(\);/);
  for (const [name, body] of [["StudyMode", study], ["RecallMode", recall]]) {
    assert.equal(body.split(".arm(").length - 1, 1, `${name} arms the guard in one place`);
    for (const effect of effects(body)) {
      assert.doesNotMatch(effect, /\.arm\(|pushState/, `${name} pushes from an effect`);
    }
  }
});

test("only the guard pushes history, and never from an effect", () => {
  const pushers = sources()
    .filter(([, code]) => /\.pushState\(/.test(withoutComments(code)))
    .map(([rel]) => rel);
  assert.deepEqual(pushers, ["lib/session-back-guard.ts"]);
  const factory = fn(lib, "backGuard");
  assert.equal(factory.split(".pushState(").length - 1, 1);
  assert.match(block(factory, factory.indexOf("{", factory.indexOf("arm() {"))), /\.pushState\(/);
  for (const effect of effects(lib)) assert.doesNotMatch(effect, /pushState|\.arm\(/);
  // The shared dialog hook stays out of it — the dashboard's modal uses it too.
  assert.doesNotMatch(withoutComments(src("lib/use-fullscreen-dialog.ts")), /pushState|popstate|history\./);
});

test("Back is the Exit button, in both sessions", () => {
  for (const [name, body] of [["StudyMode", study], ["RecallMode", recall]]) {
    assert.match(body, /useBackGuardPop\(backGuard, exit\);/, `${name} listens with its own exit`);
    const leave = callback(body, "leave");
    assert.match(leave, /backGuard\.release\(\);\s*onExit\(\);/, `${name}'s leave takes the guard down`);
    const exit = callback(body, "exit");
    assert.match(exit, /leave\(\);/, `${name}'s exit leaves through leave`);
    assert.doesNotMatch(exit, /onExit\(/, `${name}'s exit skips the guard`);
    assert.match(fn(body, "restart"), /backGuard\.release\(\);/, `${name}'s restart keeps the old guard`);
  }
});

test("Done steps off the guard; the paused panel's link to `/` does not", () => {
  assert.match(control(study, "pack.done"), /onClick=\{leave\}/);
  assert.match(control(recall, "pack.done"), /onClick=\{leave\}/);
  // It is already navigating. A back() in the same click races the push.
  const link = control(study, "pack.doneSeeToday");
  assert.match(link, /^<Link href="\/" onClick=\{onExit\}/);
});
