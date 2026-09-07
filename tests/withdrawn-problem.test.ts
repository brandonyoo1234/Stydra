/**
 * The hint for the photo the student threw away.
 *
 * Analysing a problem on /solve is two model calls and the better part of a
 * minute, and Clear sits next to the spinner for all of it — enabled on
 * purpose, because a student who photographed the wrong page should not have to
 * wait out the answer to it. Clear emptied the state the screen draws from and
 * stopped there. The request was still out.
 *
 * When it landed, `runAnalyze` wrote as if nothing had happened. The subject
 * pill, the problem line, the hint and the full solution appeared underneath an
 * empty upload zone with no photo above them — the thumbnail is conditional on
 * an image the student had just removed — the save effect wrote them to
 * localStorage, so they were still there the next time the page opened, and
 * focus was thrown down to them because `arrivedThisVisit` was still true. On
 * the failing side it was an error banner, and an upgrade prompt, for a request
 * nobody was waiting for. Picking a new photo mid-analysis did the same thing
 * with the added twist that the old problem's answer arrived over the new one.
 *
 * tests/stale-effect.test.ts is this rule for effects, where React's teardown
 * clears the flag. A click has no teardown, so the controls that end the
 * question clear it themselves. That is the rule here, and it is derived rather
 * than listed: lib/solve-store.ts already names the moments an answer stops
 * being the answer — a new photo, a new analysis, the Clear button — and each
 * of them calls `clearSolve`. Whatever clears the stored answer has to disown
 * the one still in flight, so a fourth such moment is covered the day it is
 * written.
 *
 * Two halves. lib/latest-run.ts is the mechanism, and the part worth generating
 * cases for is which runs own the screen after which sequence of events. The
 * wiring is read off /solve, because there is no renderer here and a perfect
 * mechanism nobody calls looks exactly like a working fix.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { latestRun } from "../lib/latest-run";
import { block, closeParen, skipString, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ── the mechanism ───────────────────────────────────────────────────────────

/** Deterministic, so a failure is the same failure on the next run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

/** A run that has been started, and everything the property needs to judge it. */
type Watched = {
  id: number;
  mine: () => boolean;
  /** Whether it has already been seen to have lost the screen. */
  lost: boolean;
  /** Whether a later `start` has happened since it lost the screen. */
  outlived: boolean;
};

test("only the newest run owns the screen, and a run that has lost it never gets it back", () => {
  // The whole mechanism stated as one property over sequences of the two things
  // that can happen to a screen — somebody presses Analyze, or somebody ends the
  // question — checked against every run ever started, not only the newest.
  // Re-asking a run that lost long ago is the point: a counter that went
  // backwards on `abandon` would look right until a later `start` counted its
  // way up to a number an abandoned run was still holding.
  const next = rng(20260818);
  let kept = 0;
  let lostToStart = 0;
  let lostToAbandon = 0;
  let asked = 0;
  let askedAfterOutliving = 0;
  let widest = 0;

  for (let seq = 0; seq < 240; seq++) {
    const at = latestRun();
    const watched: Watched[] = [];
    // What the sequence so far means, kept independently of the thing under
    // test: the id of the run that owns the screen, or null for nobody.
    let owner: number | null = null;

    const steps = 1 + Math.floor(next() * 10);
    for (let step = 0; step < steps; step++) {
      if (next() < 0.55) {
        if (owner !== null) lostToStart++;
        const id = watched.length;
        watched.push({ id, mine: at.start(), lost: false, outlived: false });
        owner = id;
        for (const r of watched) if (r.lost) r.outlived = true;
      } else {
        if (owner !== null) lostToAbandon++;
        at.abandon();
        owner = null;
      }

      for (const r of watched) {
        const owns = r.mine();
        asked++;
        if (r.outlived) askedAfterOutliving++;
        assert.equal(owns, owner === r.id,
          `after ${step + 1} step(s), run ${r.id} ${owns ? "still owns" : "does not own"} a screen owned by ${owner}`);
        if (r.lost) assert.equal(owns, false, `run ${r.id} took the screen back after losing it`);
        if (!owns) r.lost = true;
      }
    }

    widest = Math.max(widest, watched.length);
    if (owner !== null) kept++;
  }

  // The corpus has to contain all three fates, or a mechanism that always says
  // "yes", always says "no", or only ever notices `start` would pass by never
  // being asked the question it gets wrong.
  assert.ok(kept >= 40, `only ${kept} sequences ended with a run still owning the screen`);
  assert.ok(lostToStart >= 40, `only ${lostToStart} runs were displaced by a later run`);
  assert.ok(lostToAbandon >= 40, `only ${lostToAbandon} runs were displaced by a withdrawal`);
  assert.ok(askedAfterOutliving >= 100,
    `only ${askedAfterOutliving} of ${asked} checks re-asked a run that a later start had outlived`);
  assert.ok(widest >= 5, `no sequence started more than ${widest} runs`);
});

test("a withdrawal before anything is running does not poison the run that follows", () => {
  // Clear is on screen next to a photo that has never been analysed, and Try
  // another problem is on screen after one that finished. Neither has anything
  // in flight to end, and a counter that treated those as "the screen is spent"
  // would silently drop the next real answer.
  const next = rng(20260819);
  for (let seq = 0; seq < 120; seq++) {
    const at = latestRun();
    const before = Math.floor(next() * 6);
    for (let i = 0; i < before; i++) at.abandon();
    const mine = at.start();
    assert.equal(mine(), true, `a run started after ${before} idle withdrawal(s) was born unwanted`);
  }
});

test("one screen's withdrawal is not another's", () => {
  // Module state would be shared by every mount, which on a client-side
  // navigation back into /solve is the same component twice in one session.
  const a = latestRun();
  const b = latestRun();
  const onA = a.start();
  const onB = b.start();
  a.abandon();
  assert.equal(onA(), false);
  assert.equal(onB(), true, "the other screen's run was cancelled too");
});

test("the hook hands one run per mount to the mechanism above", () => {
  // The only join between everything above and React, and the part no assertion
  // here can reach: a hook that built a fresh `latestRun` on every render would
  // leave every test in this file passing and the screen exactly as it was,
  // because the Clear rendered after the click would be ending a different
  // screen's run than the one Analyze started.
  const code = withoutComments(src("lib/latest-run.ts"));
  const hook = block(code, code.indexOf("{", code.indexOf("export function useLatestRun")));
  assert.match(hook, /useRef\(\s*latestRun\(\)\s*\)/, "the run is no longer held across renders");
  assert.match(hook, /\.current\.start\(\)/, "the hook no longer starts a run");
  assert.match(hook, /\.current\.abandon\(\)/, "the hook no longer ends one");
});

// ── the wiring ──────────────────────────────────────────────────────────────

const PAGE = withoutComments(src("app/solve/page.tsx"));

/** Every named function in the file, innermost first, with its body. */
function functions(source: string): { name: string; from: number; to: number; body: string }[] {
  const out: { name: string; from: number; to: number; body: string }[] = [];
  for (const m of source.matchAll(/\b(?:async\s+)?function\s+(\w+)\s*\(/g)) {
    const brace = source.indexOf("{", closeParen(source, m.index + m[0].length - 1));
    if (brace < 0) continue;
    const body = block(source, brace);
    out.push({ name: m[1], from: brace, to: brace + body.length, body });
  }
  // Innermost wins, so a `clearSolve` inside a nested handler is credited to
  // the handler rather than to whatever encloses it.
  return out.sort((x, y) => (y.to - y.from) - (x.to - x.from));
}

const FUNCTIONS = functions(PAGE);

/** The function whose body most tightly encloses `at`. */
function owner(at: number): string {
  const inner = [...FUNCTIONS].reverse().find((f) => at > f.from && at < f.to);
  assert.ok(inner, `nothing encloses offset ${at}`);
  return inner.name;
}

test("whatever ends the answer on screen also disowns the one still being fetched", () => {
  // Derived from lib/solve-store.ts rather than from a list of buttons: the
  // moments that clear the *stored* answer are exactly the moments the question
  // changes, so they are the moments an analysis stops being an answer to it.
  // A fourth one is caught the day it is written.
  const sites = [...PAGE.matchAll(/\bclearSolve\s*\(/g)].map((m) => owner(m.index));
  assert.ok(sites.length >= 3,
    `only ${sites.length} places clear the saved answer — the scan is looking at the wrong file`);

  const deaf = [...new Set(sites)].filter((name) => {
    const fn = FUNCTIONS.find((f) => f.name === name);
    assert.ok(fn, `no function named ${name}`);
    // Starting a run displaces the last one, which is the same disowning by
    // another name — `runAnalyze` clears the store and takes the screen.
    return !/\babandonRun\s*\(\)/.test(fn.body) && !/\bstartRun\s*\(\)/.test(fn.body);
  });
  assert.deepEqual(deaf, [],
    "a control that takes the question away and leaves the analysis free to answer it");
});

/**
 * Brace depth at every offset, with string literals skipped so a `{` inside one
 * cannot open a block.
 *
 * tests/stale-effect.test.ts credits a guard by text order alone and says so:
 * "a guard hidden inside a branch the write isn't in would be credited
 * wrongly". On this function that is not a theoretical weakness but the exact
 * hole — the last `await` before the hint is written sits three branches deep
 * inside the quota refusal, and the guard beside it would otherwise be counted
 * for a write two levels out that it has nothing to do with.
 *
 * Not `guardsAt`, which answers the neighbouring question: which conditions a
 * position is drawn *inside* of. These guards are early returns, so the write
 * they protect is after them rather than within them, and walking out through
 * the braces still open around it would never reach one.
 */
function depths(body: string): number[] {
  const out = new Array<number>(body.length).fill(0);
  let d = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '"' || c === "'" || c === "`") {
      const end = Math.min(skipString(body, i), body.length - 1);
      for (let j = i; j <= end; j++) out[j] = d;
      i = end;
      continue;
    }
    if (c === "{") out[i] = ++d;
    else if (c === "}") out[i] = d--;
    else out[i] = d;
  }
  return out;
}

/**
 * Whether a guard stands between the await at `from` and the write at `at`.
 *
 * Not merely "appears between": it has to be somewhere the write is downstream
 * of. A guard nested deeper than the write belongs to a branch the write is not
 * in, and one whose block has already closed by the time the write happens has
 * stopped covering anything — both show up as the depth dipping below the
 * guard's own on the way to the write.
 */
function guarded(body: string, D: number[], from: number, at: number, flag: string): boolean {
  for (const g of body.matchAll(new RegExp(`\\b${flag}\\(\\)`, "g"))) {
    if (g.index <= from || g.index >= at) continue;
    const own = D[g.index];
    if (own > D[at]) continue;
    let covers = true;
    for (let i = g.index; i < at && covers; i++) if (D[i] < own) covers = false;
    if (covers) return true;
  }
  return false;
}

/** `setTimeout` and friends are not state. Same list as tests/stale-effect.ts. */
const NOT_STATE = /^set(?:Timeout|Interval|Immediate|Item|Attribute|Property)$/;

/**
 * The two writes an abandoned run still owes, and why.
 *
 * Both are claims about the account rather than about the photograph. The
 * request reached the route, the usage row is written and the month's solve is
 * spent whatever the student then did with the screen, so a meter that skipped
 * the spend would be a screen offering a solve that is already gone. `loading`
 * is the flight itself: `useSingleFlight` means there is never a newer run
 * whose spinner this could turn off, and leaving it set would wedge the button.
 */
const OWED = new Map([
  ["setUsage", "the meter counts the account's month, not the problem on screen"],
  ["setLoading", "the button belongs to the request, which is still out"],
]);

test("nothing a withdrawn analysis learned reaches the screen", () => {
  // Text-ordered, like tests/stale-effect.test.ts and for the same reason: a
  // guard counts if it sits between the await and the write. One at the top of
  // the function is checked before the request that makes it stale.
  const fn = FUNCTIONS.find((f) => f.name === "runAnalyze");
  assert.ok(fn, "runAnalyze is gone — this test is checking nothing");
  const body = fn.body;

  const flag = /\bconst\s+(\w+)\s*=\s*startRun\(\)/.exec(body);
  assert.ok(flag, "runAnalyze no longer takes the screen when it starts");
  const D = depths(body);

  const waits = [...body.matchAll(/\bawait\b|\.then\s*\(/g)].map((w) => w.index);
  assert.ok(waits.length >= 4, `only ${waits.length} awaits in runAnalyze — the scan stopped matching`);

  const holes: string[] = [];
  const kept: string[] = [];
  const owed = new Set<string>();
  for (const w of body.matchAll(/\bset[A-Z]\w*(?=\s*\()/g)) {
    if (NOT_STATE.test(w[0])) continue;
    const from = waits.filter((i) => i < w.index).pop();
    if (from === undefined) continue;
    if (OWED.has(w[0])) {
      owed.add(w[0]);
      continue;
    }
    if (guarded(body, D, from, w.index, flag[1])) kept.push(w[0]);
    else holes.push(`${w[0]}() is written after an await with no ${flag[1]}() covering it`);
  }

  assert.deepEqual(holes, [],
    "the answer to a withdrawn question is written onto the screen that withdrew it");
  assert.ok(kept.length >= 8,
    `only ${kept.length} guarded writes found — runAnalyze stopped being read properly`);
  // An exemption for a write that no longer happens after an await is one
  // nobody re-argued, and it would go on excusing whatever lands under that
  // name next.
  const stale = [...OWED.keys()].filter((name) => !owed.has(name));
  assert.deepEqual(stale, [], "an exemption for a write that is no longer raced");
});

test("the failure arm asks the same question the success arm does", () => {
  // This is the half that is easiest to forget, because the fix looks finished
  // without it: the guards on the answer do nothing about a `catch` that puts
  // a banner up for a request the student cancelled, or about the upgrade
  // prompt attached to a refusal they will never read.
  const fn = FUNCTIONS.find((f) => f.name === "runAnalyze");
  assert.ok(fn);
  const flag = /\bconst\s+(\w+)\s*=\s*startRun\(\)/.exec(fn.body);
  assert.ok(flag);
  const check = new RegExp(`\\b${flag[1]}\\(\\)`);

  const arms: string[] = [];
  let seen = 0;
  for (const c of fn.body.matchAll(/\bcatch\s*(?:\([^)]*\))?\s*\{/g)) {
    const arm = block(fn.body, c.index + c[0].length - 1);
    const writes = [...arm.matchAll(/\bset[A-Z]\w*(?=\s*\()/g)]
      .filter((s) => !NOT_STATE.test(s[0]) && !OWED.has(s[0]));
    if (!writes.length) continue;
    seen++;
    // The guard has to come before the first write, not merely appear in the arm.
    if (!check.test(arm.slice(0, writes[0].index))) {
      arms.push(`catch writes ${writes[0][0]}() without asking ${flag[1]}() first`);
    }
  }
  assert.ok(seen >= 1, "no catch in runAnalyze writes to the screen — the scan is looking at nothing");
  assert.deepEqual(arms, [], "a withdrawn request's failure lands on the screen that withdrew it");

  // The refusal branch is upstream of the throw and raises the upgrade prompt
  // on its own, so it needs its own answer to the same question.
  const refusal = fn.body.indexOf("if (!r.ok)");
  assert.ok(refusal > 0, "the refusal branch moved — this check no longer covers it");
  // PREMISE UPDATED — same branch, same question, one statement instead of
  // two. The refusal used to call `setUpsell(kind)` and then throw, leaving
  // the catch to write the words; a spent quota is not a failure, so it is now
  // written on the spot by the one writer that settles both halves at once,
  // `setError(message, kind)`. The offer is still raised inside this branch
  // and still has to be covered by the run check, which is what is asserted.
  //
  // Searched from the branch, not from the top: the reset every run opens with
  // calls `setError(null)`, and finding that one would prove nothing. The
  // second argument is what makes this the write that raises the offer.
  const upsell = fn.body.search(/setError\([^;]*,\s*(?:r\.code|"free"|"plan")/);
  assert.ok(upsell > refusal, "the offer moved out of the refusal branch");
  assert.ok(check.test(fn.body.slice(refusal, upsell)),
    "a withdrawn request's upgrade prompt is raised anyway");
  // And the words go with it: the offer is no longer a second state some other
  // sentence can inherit, so the same call has to carry the message.
  assert.match(
    fn.body.slice(upsell),
    /^setError\(\s*apiErrorMessage\(/,
    "the offer is raised without the sentence it belongs to",
  );
});

test("the screen reaches for the mechanism at all", () => {
  assert.match(PAGE, /useLatestRun\(\)/, "/solve no longer holds a run");
  assert.match(PAGE, /from "@\/lib\/latest-run"/, "/solve no longer imports it");
});
