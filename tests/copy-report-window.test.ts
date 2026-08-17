/**
 * A copy button's answer is taken off the screen by the press that put it
 * there, and by nothing else.
 *
 * Every copy control in this app reports for two seconds and then goes quiet.
 * Each of them used to write that window out itself — `setState(ok ? "ok" :
 * "failed")` and then a bare `setTimeout(() => setState("idle"), 2000)` — and a
 * bare timeout is owned by nobody. It fires two seconds after its own press and
 * clears whatever the control is saying at that moment, which after a second
 * press is the second press's answer.
 *
 * That needs no bad luck to happen. `copyText` returns false every single time
 * on an origin with no clipboard — plain http, a school network terminating TLS
 * at a proxy, which is what lib/clipboard.ts exists for — and pressing a button
 * again is what a person does when it has just told them the copy failed. So on
 * /try, where the copy is the only way out for a demo pack the browser refused
 * to carry through signup: press, read "Copy failed", press again a second and
 * a half later, read "Copy failed" for a tenth of a second, and then watch the
 * first press's countdown put the button back to its resting label while the
 * clipboard still holds whatever was in it beforehand. The screen stops saying
 * the one thing it knows at the moment it has just learned it again, and the
 * cards go nowhere.
 *
 * So the rule, and both halves are the same rule: a report is withdrawn only by
 * the press that raised it, and a withdrawal cancels the countdown rather than
 * leaving an orphan for the next press to inherit.
 *
 * Checked twice. Once against `reportCopy`, over the states `CopyState`
 * declares rather than the three that exist today, on a clock the test drives
 * so the window is measured and not waited on. And once against the tree, so
 * that a control cannot go back to keeping its own timer — which is how five of
 * them came to share a bug that the sixth, twenty lines away, had already
 * written a comment about.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { reportCopy, COPY_REPORT_MS, type Clock, type CopyState } from "../lib/clipboard";
import { readdirSync } from "node:fs";
import { join } from "node:path";

import { src, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ── The states, read off the union that declares them ──────────────────────

function copyStates(): CopyState[] {
  const code = withoutComments(src("lib/clipboard.ts"));
  const decl = /export type CopyState\s*=([^;]+);/.exec(code);
  assert.ok(decl, "lib/clipboard.ts no longer declares CopyState");
  const states = [...decl[1].matchAll(/"([^"]+)"/g)].map((m) => m[1] as CopyState);
  assert.ok(states.length >= 3, `expected the copy states, found [${states.join(", ")}]`);
  return states;
}

/** The states that say something — everything the control can report but rest. */
const reports = () => copyStates().filter((s) => s !== "idle");

// ── A clock the test moves ─────────────────────────────────────────────────

function testClock() {
  let now = 0;
  let nextId = 1;
  const jobs = new Map<number, { at: number; fn: () => void }>();
  const clock: Clock = {
    setTimeout: (fn, ms) => {
      const id = nextId++;
      jobs.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout: (id) => { jobs.delete(id); },
  };
  return {
    clock,
    /** Run every job due within `ms`, in the order they come due. */
    advance(ms: number) {
      const until = now + ms;
      for (;;) {
        let due: [number, { at: number; fn: () => void }] | null = null;
        for (const job of jobs) if (job[1].at <= until && (!due || job[1].at < due[1].at)) due = job;
        if (!due) break;
        jobs.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = until;
    },
    outstanding: () => jobs.size,
  };
}

/** A control: what it currently reads, and the countdown standing over it. */
function control() {
  const shown: CopyState[] = ["idle"];
  return {
    pending: { current: null as number | null },
    show: (state: CopyState) => { shown.push(state); },
    reads: () => shown[shown.length - 1],
    shown,
  };
}

// ── The rule, on the helper ────────────────────────────────────────────────

test("a press's own report survives the whole window, and then goes", () => {
  for (const state of reports()) {
    const { clock, advance } = testClock();
    const ui = control();
    reportCopy(ui.pending, ui.show, state, clock);
    assert.equal(ui.reads(), state, `"${state}" never reached the screen`);
    advance(COPY_REPORT_MS - 1);
    assert.equal(ui.reads(), state, `"${state}" came off the screen before its window was up`);
    advance(1);
    assert.equal(ui.reads(), "idle", `"${state}" is still on the screen after its window`);
  }
});

test("a second press's report outlives the first press's countdown", () => {
  // The failure itself. On an origin with no clipboard both presses answer
  // "failed", and the second answer is the one that was being erased — a tenth
  // of a second after the student pressed again to check.
  for (const first of reports()) {
    for (const second of reports()) {
      const { clock, advance } = testClock();
      const ui = control();

      reportCopy(ui.pending, ui.show, first, clock);
      advance(COPY_REPORT_MS - 100);
      reportCopy(ui.pending, ui.show, second, clock);

      // The moment the first press's countdown was due.
      advance(100);
      assert.equal(
        ui.reads(), second,
        `pressing "${first}" then "${second}" left the control reading "${ui.reads()}" ` +
        `at the first press's deadline — the answer the student had just asked for again`,
      );

      // And the second press's own window still ends, so nothing sticks.
      advance(COPY_REPORT_MS - 100);
      assert.equal(ui.reads(), "idle", `"${second}" never came off the screen`);
    }
  }
});

test("only one countdown ever stands over a control", () => {
  // The same statement from the other side: an orphan left running is what
  // reaches over a later press, so there must be nothing left to orphan.
  const { clock, outstanding } = testClock();
  const ui = control();
  const presses = [...reports(), ...reports(), ...reports()];
  for (const state of presses) {
    reportCopy(ui.pending, ui.show, state, clock);
    assert.equal(outstanding(), 1, `after ${presses.length} presses more than one countdown is running`);
    assert.notEqual(ui.pending.current, null, "the press did not keep hold of its own countdown");
  }
});

test("withdrawing a report cancels the countdown instead of orphaning it", () => {
  // /pack and /notes withdraw a report when the thing under the button changes:
  // a new invite link replaces the one just copied, a new recording clears the
  // transcript. A withdrawal that only set the label left the old countdown
  // running, and it then fired over whatever the next press had said.
  for (const state of reports()) {
    const { clock, advance, outstanding } = testClock();
    const ui = control();

    reportCopy(ui.pending, ui.show, state, clock);
    reportCopy(ui.pending, ui.show, "idle", clock);
    assert.equal(ui.reads(), "idle", "the report was not withdrawn");
    assert.equal(outstanding(), 0, "withdrawing a report left its countdown running");
    assert.equal(ui.pending.current, null, "the withdrawn countdown is still being held");

    // A press after the withdrawal keeps its answer for a full window.
    advance(COPY_REPORT_MS * 2);
    reportCopy(ui.pending, ui.show, state, clock);
    advance(COPY_REPORT_MS - 1);
    assert.equal(ui.reads(), state, "an orphaned countdown reached over the next press");
  }
});

test("a countdown that has already fired is not held on to", () => {
  // Otherwise the next press clears a dead id and, on a browser that has reused
  // it, somebody else's timer.
  const { clock, advance } = testClock();
  const ui = control();
  reportCopy(ui.pending, ui.show, reports()[0], clock);
  advance(COPY_REPORT_MS);
  assert.equal(ui.reads(), "idle");
  assert.equal(ui.pending.current, null, "the control still holds a countdown that has fired");
});

test("the window is one number, not one per button", () => {
  assert.ok(COPY_REPORT_MS > 0, "the report window is not a length of time");
  const code = withoutComments(src("lib/clipboard.ts"));
  assert.match(code, /COPY_REPORT_MS/, "the window is no longer named");
});

// ── The rule, on the tree ──────────────────────────────────────────────────

/** Every file under app/ and components/, comments already gone. Read once. */
const SCREENS: [string, string][] = (() => {
  const root = join(import.meta.dirname, "..");
  const out: [string, string][] = [];
  for (const dir of ["app", "components"]) {
    for (const rel of readdirSync(join(root, dir), { recursive: true }) as string[]) {
      if (rel.endsWith(".ts") || rel.endsWith(".tsx")) {
        out.push([`${dir}/${rel}`, withoutComments(src(`${dir}/${rel}`))]);
      }
    }
  }
  return out;
})();

/** Every copy control on a screen: the file, its setter, and where it is declared. */
type Control = { file: string; code: string; setter: string; declared: number };

function copyControls(): Control[] {
  const found: Control[] = [];
  for (const [file, code] of SCREENS) {
    for (const m of code.matchAll(/\[\s*\w+\s*,\s*(set\w+)\s*\][\s\S]{0,40}?useState<CopyState>/g)) {
      found.push({ file, code, setter: m[1], declared: m.index + m[0].indexOf(m[1]) });
    }
  }
  // A floor: these exist, and a regex that quietly stopped matching would
  // otherwise report a clean tree forever.
  assert.ok(found.length >= 5, `expected the copy controls, found ${found.length}`);
  return found;
}

/** The `[from, to)` span of every `reportCopy(...)` call in `code`. */
function reportCopyCalls(code: string): [number, number][] {
  const spans: [number, number][] = [];
  for (const call of code.matchAll(/\breportCopy\s*\(/g)) {
    spans.push([call.index, closeParen(code, call.index + call[0].length - 1)]);
  }
  return spans;
}

test("no copy control reaches its own state except through reportCopy", () => {
  // The rule in the form that survives however a control is written. It is not
  // enough to ban `setTimeout` beside the setter: what makes the window safe is
  // that one function owns it, and a setter reachable from anywhere else can
  // raise a report with no countdown, or a countdown nobody cancels. So every
  // mention of the setter but its own declaration has to sit inside a
  // `reportCopy(...)` — whether it is called there or handed over.
  for (const { file, code, setter, declared } of copyControls()) {
    const owned = reportCopyCalls(code);
    const uses = [...code.matchAll(new RegExp(`\\b${setter}\\b`, "g"))]
      .map((m) => m.index)
      .filter((at) => at !== declared);

    assert.ok(uses.length > 0, `${file}: ${setter} is declared and never used`);
    for (const at of uses) {
      assert.ok(
        owned.some(([from, to]) => at >= from && at < to),
        `${file}: ${setter} is reached outside reportCopy, at "` +
        `${code.slice(at, at + 70).split("\n")[0].trim()}" — so its report has a ` +
        `countdown nobody owns, and the answer a second press put on the screen ` +
        `gets erased by the first press's timer`,
      );
    }
  }
});

test("and no control schedules a report of its own", () => {
  // The shape as it was actually written, caught by name as well as by rule:
  // `setTimeout(() => setCopied("idle"), 2000)` beside the press that raised
  // the report. Named separately because it is the one a hurried edit
  // reintroduces, and because it names the file it is in.
  for (const { file, code, setter } of copyControls()) {
    for (const sched of code.matchAll(/\b(?:window\.)?setTimeout\s*\(/g)) {
      const body = code.slice(sched.index, closeParen(code, sched.index + sched[0].length - 1));
      assert.ok(
        !new RegExp(`\\b${setter}\\b`).test(body),
        `${file}: a timeout of its own sets ${setter} — "${body.slice(0, 90)}"`,
      );
    }
  }
});
