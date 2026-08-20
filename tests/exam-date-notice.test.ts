/**
 * The dashboard's exam-date editor, and the one thing it is allowed to claim.
 *
 * Every pack card on /dashboard carries a small editor — a date box, Save, and
 * a ✕ — and behind it were three loose pieces of `useState`: which pack's
 * editor was open, what the box held, and which pack's save had been refused.
 * The third was raised by the save handler and cleared by nothing except the
 * next save, so it outlived every fact it was about:
 *
 *   - Reopening. A refused save, then ✕, then the same editor opened again an
 *     hour later, came up with `role="alert"` and "we couldn't save that exam
 *     date" already on it. A screen must not state what it does not know, and
 *     it knows nothing about a save nobody has asked for.
 *   - Retyping. A refused save of the 3rd, then the 10th typed into the box,
 *     left the red line standing — now a sentence about a date the box no
 *     longer holds. A message that describes an input has to be about that
 *     input.
 *   - Landing late. `setExamError(packId)` was unconditional, so a refusal
 *     from a write started ten seconds ago attached itself to whatever the
 *     editor was showing when it arrived: a different date, a different pack,
 *     or an editor the student had closed and reopened. A promise made before
 *     an async write settles is a claim made without knowledge.
 *
 * lib/exam-editor.ts makes the editor one value with one rule:
 *
 *   **The notice is up exactly when the last thing that happened was a live
 *   refusal.**
 *
 * This file tests that sentence, not a list of examples. It drives a seeded
 * corpus of interleaved event logs — opening, closing, typing, submitting, and
 * settling saves at arbitrary later points, including out of order — through
 * the module, and beside it an oracle that answers the same questions from the
 * LOG rather than from the module's tokens.
 *
 * The oracle is the independent half, so it is worth saying what makes it
 * independent: it never looks at `attempt`. It asks whether any event that
 * changed what is on screen occurred between a save being sent and its answer
 * arriving, which is the rule's own words — "live" — expressed over the
 * student's actions. If the module's token arithmetic and that reading of the
 * log ever disagree, one of them is wrong, and the test says which case split
 * them.
 */

import test from "node:test";
import assert from "node:assert/strict";
import {
  NO_EDITOR, openEditor, closeEditor, typeDate, submitEditor, refuseSave, acceptSave,
  canSubmit, isOpen, showsFailure, type ExamEditor,
} from "../lib/exam-editor";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ── the corpus ────────────────────────────────────────────────────────────

/** Seeded, so a failure names the same event log every time it is run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const PACKS = [1, 2, 3];
/** A blank is in the pool because an emptied date box is what `canSubmit` is about. */
const DATES = ["", "2026-09-03", "2026-09-10", "2026-11-24", "2027-01-15"];

type Event =
  | { kind: "open"; pack: number; date: string }
  | { kind: "close" }
  | { kind: "type"; date: string }
  | { kind: "submit" }
  /** `at` is the index of the `submit` this answer belongs to. */
  | { kind: "settle"; at: number; ok: boolean };

function log(next: () => number, length: number): Event[] {
  const events: Event[] = [];
  /** Submits whose answer has not been generated yet — the in-flight writes. */
  const sent: number[] = [];
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)];
  for (let i = 0; i < length; i++) {
    // Weighted so that answers pile up and land out of order: a settle is only
    // offered when something is in flight, and submits are common enough that
    // two are usually in flight at once.
    const roll = next();
    if (sent.length > 0 && roll < 0.34) {
      // Half the answers come back before the student has done anything else,
      // which is the ordinary case and the only way a refusal is ever live;
      // the rest arrive out of order, which is the case the tokens are for.
      const which = next() < 0.5 ? sent.length - 1 : Math.floor(next() * sent.length);
      const at = sent[which];
      // Half the time the attempt stays in the pool, so the same token can be
      // answered twice — which the module permits after a refusal and which
      // the oracle therefore has to model rather than assume away.
      if (next() < 0.5) sent.splice(which, 1);
      events.push({ kind: "settle", at, ok: next() < 0.45 });
    } else if (roll < 0.55) {
      events.push({ kind: "submit" });
      sent.push(events.length - 1);
    } else if (roll < 0.75) {
      events.push({ kind: "type", date: pick(DATES) });
    } else if (roll < 0.9) {
      events.push({ kind: "open", pack: pick(PACKS), date: pick(DATES) });
    } else {
      events.push({ kind: "close" });
    }
  }
  return events;
}

// ── the oracle: the rule, read off the log, with no reference to `attempt` ──

type Screen = {
  /** The pack whose editor is open. */
  pack: number | null;
  /** What the box holds. */
  date: string;
  /** The pack the failure notice is on, or null when no notice is up. */
  notice: number | null;
};

type Step = {
  event: Event;
  /** What the module answered after this event. */
  actual: ExamEditor;
  /** What the rule says the screen is after this event. */
  expected: Screen;
  /** Whether the event changed anything a student could see or act on. */
  heard: boolean;
  /**
   * For a `settle`: whether the rule says its answer was still live. A live
   * refusal is not a screen change — the box and the open pack are what they
   * were — so `heard` cannot stand in for this.
   */
  live: boolean;
};

/**
 * Replays a log twice — once through the module, once through the rule — and
 * returns the two answers side by side at every step.
 */
function replay(events: Event[]): Step[] {
  let state = NO_EDITOR;
  const screen: Screen = { pack: null, date: "", notice: null };
  /**
   * The index of the last event that changed what is on screen. A save sent at
   * index `i` is still live exactly while this is still `i`: nothing the
   * student did has moved the editor out from under the answer. That is "live"
   * stated over the log, and it is the whole of the oracle's independence from
   * the module's token counter.
   */
  let lastChange = -1;
  /** Attempts that have been sent, with the pack and date each carries. */
  const tokens = new Map<number, number>();

  const steps: Step[] = [];
  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    let heard = false;
    let live = false;
    switch (event.kind) {
      case "open":
        state = openEditor(state, event.pack, event.date);
        screen.pack = event.pack; screen.date = event.date; screen.notice = null;
        heard = true;
        break;
      case "close":
        state = closeEditor(state);
        screen.pack = null; screen.date = ""; screen.notice = null;
        heard = true;
        break;
      case "type":
        state = typeDate(state, event.date);
        if (screen.pack !== null) {
          screen.date = event.date; screen.notice = null;
          heard = true;
        }
        break;
      case "submit":
        state = submitEditor(state);
        if (screen.pack !== null && screen.date !== "") {
          screen.notice = null;
          heard = true;
          // The dashboard captures the token the same way: off the value
          // `submitEditor` returned, before it awaits.
          tokens.set(i, state.attempt);
        }
        break;
      case "settle": {
        const token = tokens.get(event.at);
        // An answer to a press that started nothing has no token and cannot be
        // heard; an answer whose send has been superseded is not live.
        live = token !== undefined && lastChange === event.at && screen.pack !== null;
        state = event.ok
          ? acceptSave(state, token ?? -1)
          : refuseSave(state, token ?? -1);
        if (live) {
          if (event.ok) {
            screen.pack = null; screen.date = ""; screen.notice = null;
            // Accepting closes the editor, so it moves the screen on and
            // retires the token. A refusal changes no field the student can
            // act on, so it does not.
            heard = true;
          } else {
            screen.notice = screen.pack;
          }
        }
        break;
      }
    }
    if (heard) lastChange = i;
    steps.push({ event, actual: state, expected: { ...screen }, heard, live });
  }
  return steps;
}

let built: Step[][] | null = null;
/** Memoised: `tsx --test` compiles to CJS, so there is no top-level await here. */
function corpus(): Step[][] {
  if (built === null) {
    const next = rng(20260820);
    built = [];
    for (let i = 0; i < 240; i++) built.push(replay(log(next, 4 + Math.floor(next() * 14))));
  }
  return built;
}

/** Names one run and one step, so a failure points at the event that split them. */
function where(run: number, at: number, steps: Step[]): string {
  const upTo = steps.slice(0, at + 1).map((s) => JSON.stringify(s.event)).join(" → ");
  return `run ${run}, step ${at}: ${upTo}`;
}

// ── the corpus exercises the shapes the rule is about ─────────────────────

test("the corpus reaches every shape the rule is about", () => {
  const runs = corpus();
  const counts = {
    reopenedAfterRefusal: 0,
    typedAfterRefusal: 0,
    closedAfterRefusal: 0,
    supersededAnswer: 0,
    liveRefusal: 0,
    liveAcceptance: 0,
    pressWithNothingToSave: 0,
    answerOnAnotherPacksEditor: 0,
  };
  for (const steps of runs) {
    for (let i = 0; i < steps.length; i++) {
      const s = steps[i];
      const before = i === 0 ? null : steps[i - 1];
      const noticeWasUp = before !== null && before.expected.notice !== null;
      if (noticeWasUp && s.event.kind === "open") counts.reopenedAfterRefusal++;
      if (noticeWasUp && s.event.kind === "type" && s.heard) counts.typedAfterRefusal++;
      if (noticeWasUp && s.event.kind === "close") counts.closedAfterRefusal++;
      if (s.event.kind === "settle") {
        if (!s.live) counts.supersededAnswer++;
        if (s.live && !s.event.ok) counts.liveRefusal++;
        if (s.live && s.event.ok) counts.liveAcceptance++;
        // An answer arriving while a DIFFERENT pack's editor is the open one is
        // the shape `showsFailure` exists to refuse, so the corpus must hold it.
        const sentPack = steps[s.event.at].expected.pack;
        if (sentPack !== null && s.expected.pack !== null && sentPack !== s.expected.pack) {
          counts.answerOnAnotherPacksEditor++;
        }
      }
      if (s.event.kind === "submit" && !s.heard) counts.pressWithNothingToSave++;
    }
  }
  for (const [shape, n] of Object.entries(counts)) {
    assert.ok(n >= 5, `the corpus only reached ${shape} ${n} times — it is no longer exercising the rule`);
  }
});

test("the corpus does not settle for one pack, which would make the pack test vacuous", () => {
  const seen = new Set<number>();
  for (const steps of corpus()) for (const s of steps) if (s.expected.pack !== null) seen.add(s.expected.pack);
  assert.deepEqual([...seen].sort(), PACKS, "every pack must be reachable or `showsFailure(state, pack)` proves nothing");
});

// ── the rule ──────────────────────────────────────────────────────────────

test("the notice is up exactly when the last thing that happened was a live refusal", () => {
  const runs = corpus();
  for (let r = 0; r < runs.length; r++) {
    const steps = runs[r];
    for (let i = 0; i < steps.length; i++) {
      const { actual, expected } = steps[i];
      for (const pack of PACKS) {
        assert.equal(
          showsFailure(actual, pack), expected.notice === pack,
          `${where(r, i, steps)} — the failure notice on pack ${pack} disagrees with the rule`,
        );
      }
    }
  }
});

test("a notice never survives an event that changes what is on screen", () => {
  const runs = corpus();
  for (let r = 0; r < runs.length; r++) {
    const steps = runs[r];
    for (let i = 1; i < steps.length; i++) {
      const { event, actual, heard } = steps[i];
      const before = steps[i - 1].actual;
      if (!before.failed) continue;
      // Opening, closing and typing are the three ways the student changes the
      // editor without asking for anything. None of them may leave the claim up.
      if (event.kind === "open" || event.kind === "close" || (event.kind === "type" && heard)) {
        assert.equal(actual.failed, false,
          `${where(r, i, steps)} — a "${event.kind}" left the refusal notice standing`);
      }
      if (event.kind === "submit" && heard) {
        assert.equal(actual.failed, false,
          `${where(r, i, steps)} — a fresh save is in flight under the last save's refusal`);
      }
    }
  }
});

test("the notice is only ever raised by a refusal, and only on the editor that asked", () => {
  const runs = corpus();
  for (let r = 0; r < runs.length; r++) {
    const steps = runs[r];
    for (let i = 0; i < steps.length; i++) {
      const { event, actual } = steps[i];
      const before = i === 0 ? NO_EDITOR : steps[i - 1].actual;
      if (actual.failed && !before.failed) {
        assert.equal(event.kind, "settle", `${where(r, i, steps)} — something other than an answer raised the notice`);
        assert.equal(event.kind === "settle" && event.ok, false,
          `${where(r, i, steps)} — a save that SUCCEEDED raised the failure notice`);
      }
      if (actual.failed) {
        assert.notEqual(actual.pack, null, `${where(r, i, steps)} — a notice is up with no editor open to carry it`);
        assert.equal(showsFailure(actual, actual.pack as number), true);
        for (const pack of PACKS) {
          if (pack !== actual.pack) {
            assert.equal(showsFailure(actual, pack), false,
              `${where(r, i, steps)} — the notice is drawn on pack ${pack}, whose editor is not the open one`);
          }
        }
      }
    }
  }
});

test("a superseded answer changes nothing at all", () => {
  const runs = corpus();
  let checked = 0;
  for (let r = 0; r < runs.length; r++) {
    const steps = runs[r];
    for (let i = 0; i < steps.length; i++) {
      const { event, actual, live } = steps[i];
      if (event.kind !== "settle" || live) continue;
      const before = i === 0 ? NO_EDITOR : steps[i - 1].actual;
      assert.deepEqual(actual, before,
        `${where(r, i, steps)} — an answer to a superseded save moved the editor`);
      checked++;
    }
  }
  assert.ok(checked >= 40, `only ${checked} superseded answers were reached; the guard is not being exercised`);
});

test("the box and the open editor track the student, not the answers in flight", () => {
  const runs = corpus();
  for (let r = 0; r < runs.length; r++) {
    const steps = runs[r];
    for (let i = 0; i < steps.length; i++) {
      const { actual, expected } = steps[i];
      assert.equal(actual.date, expected.date, `${where(r, i, steps)} — the date box does not hold what was typed into it`);
      for (const pack of PACKS) {
        assert.equal(isOpen(actual, pack), expected.pack === pack,
          `${where(r, i, steps)} — the wrong pack's editor is open`);
      }
      assert.equal(canSubmit(actual), expected.pack !== null && expected.date !== "",
        `${where(r, i, steps)} — Save is offered over nothing to save, or refused over something`);
    }
  }
});

test("tokens are strictly increasing, so a retired one can never come back into force", () => {
  const runs = corpus();
  for (let r = 0; r < runs.length; r++) {
    const steps = runs[r];
    for (let i = 0; i < steps.length; i++) {
      const before = i === 0 ? NO_EDITOR : steps[i - 1].actual;
      const { actual, event, heard } = steps[i];
      if (heard) {
        assert.ok(actual.attempt > before.attempt,
          `${where(r, i, steps)} — the screen changed without minting a token, so a stale answer can still land on it`);
      } else if (event.kind !== "settle") {
        assert.equal(actual.attempt, before.attempt,
          `${where(r, i, steps)} — an event that did nothing burned a token`);
      }
    }
  }
});

test("no editor is open with a date left over from the last one", () => {
  for (const steps of corpus()) {
    for (const { actual } of steps) {
      if (actual.pack === null) {
        assert.equal(actual.date, "", "a closed editor is holding a date");
        assert.equal(actual.failed, false, "a closed editor is holding a refusal");
      }
    }
  }
});

// ── the dashboard is the caller ───────────────────────────────────────────

const DASH = withoutComments(src("app/dashboard/page.tsx"));

test("the dashboard's exam editor is that one value and not three loose ones", () => {
  // Named only where the name IS the rule: the three separate pieces of state
  // ARE the defect, so their absence is the fix, and the module being imported
  // is what makes the screen the thing under test rather than a library nobody
  // calls.
  assert.match(DASH, /from "@\/lib\/exam-editor"/, "the dashboard no longer uses the exam editor module");
  for (const gone of ["setSettingExam", "setExamInput", "setExamError"]) {
    assert.doesNotMatch(DASH, new RegExp(gone),
      `${gone} is back — a piece of the editor that can be set without the others is the whole bug`);
  }
});

test("the notice on a card is drawn from the editor's own answer about that card", () => {
  // The alert element, lifted with its guard. `showsFailure` is the only thing
  // allowed to decide it, because it is the only reading that asks about a pack
  // rather than about a boolean.
  // Found by the sentence it prints, not by the element: `role="alert"` is on
  // several banners on this page and the exam one is not the first.
  const said = DASH.indexOf("dashboard.examDateFailed");
  assert.ok(said > 0, "the refused-save notice is gone from the dashboard entirely");
  const guard = DASH.lastIndexOf("showsFailure(examEditor, pack.id)", said);
  assert.ok(guard > 0,
    "the notice is decided by something other than the editor's answer about this pack");
  const announced = DASH.indexOf('role="alert"', guard);
  assert.ok(announced > guard && announced < said,
    "the sentence is no longer inside the element the editor's answer guards, or is no longer announced");
});

test("every event that changes the editor goes through the module", () => {
  // A `setExamEditor` given a plain object literal is a fourth way to change
  // the editor, outside the rule — and it is exactly how the notice got its
  // second life the first time.
  for (const m of DASH.matchAll(/setExamEditor\(/g)) {
    const call = DASH.slice(m.index, m.index + 160);
    assert.doesNotMatch(call.slice(0, call.indexOf(")") + 1), /\{\s*pack:/,
      "the dashboard builds an editor state by hand, outside the rule the module holds");
  }
  const raises = [...DASH.matchAll(/refuseSave\(/g)].length;
  assert.equal(raises, 1, "the notice is raised somewhere other than the one place the save settles");
});

test("a settled save is checked against the token it was sent with, not the one it landed on", () => {
  // The token is the whole mechanism, and there is exactly one way to defeat it
  // without deleting it: hand the settling call the attempt off the state it is
  // about to be applied to. `refuseSave(s, s.attempt)` type-checks, reads
  // plausibly, and is unconditional — it is the original defect with a
  // ceremony around it.
  //
  // So the rule named here is only that: the two arguments cannot come from the
  // same value. What that value is called, and what the handler around it looks
  // like, belongs to whoever owns this file next.
  const settles = [...DASH.matchAll(/(refuseSave|acceptSave)\(\s*([A-Za-z_$][\w$]*)\s*,\s*([^)]+?)\)/g)];
  assert.equal(settles.length, 2, "the two ways a save can settle are no longer both going through the module");
  for (const [, fn, applied, token] of settles) {
    assert.ok(!token.trim().startsWith(`${applied}.`),
      `${fn} is checking the answer against the very state it is being applied to, which is no check at all`);
    assert.match(token, /\.attempt\b/, `${fn} is not being given a token at all`);
  }
});
