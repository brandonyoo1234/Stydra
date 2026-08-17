/**
 * The ring that fills when the schedule doesn't arrive.
 *
 * The dashboard's daily goal is `dailyGoal(reviewedToday, scheduledToday(...))`,
 * and `scheduledToday` counts `card_progress` rows that are due. The read those
 * rows come from can land short — `fetchAllRows` says `complete: false` for a
 * paged read that stopped, `error` for one that never landed, and the loader's
 * own `catch` leaves the list empty altogether. Every one of those is a smaller
 * queue than the student has, and `dailyGoal` scores the day as work done over
 * work asked for, so a shorter queue is a fuller ring. At the limit — no rows —
 * it is a queue with nothing left in it, which is the definition of the day
 * being finished.
 *
 * So the run where the schedule dropped was the run the dashboard threw a
 * party: ring at 100%, 🎉 in place of 🎯, "Daily goal smashed" — beside a review
 * button still offering the hundred cards it had just called finished, because
 * that button counts through `buildReviewQueue`, which reads the packs and
 * finds every unseen card. Two numbers from two reads, one of which failed, and
 * only one of them admitted it.
 *
 * The home screen had already arrived at the honest answer by hiding its ring
 * on a failed read. The rule is the same one and belongs to the ring: a
 * fraction whose denominator nobody counted is not a fraction, and it does not
 * get drawn — not as a ring, and not as the "12/20" its children write out.
 *
 * Which is a rule about the whole domain, so it is tested over the whole
 * domain. `null` is only the spelling the dashboard's loader happens to reach
 * for; `undefined` is the state nobody set, `NaN` is what the arithmetic
 * upstream leaves when its own denominator went missing, an infinity and a
 * negative are not the size of any list, and a rejected read can arrive as the
 * error itself. Each of those used to become 0, and 0 left to do is a day
 * finished. The two below are therefore partitions, not example lists: every
 * value is either a count or it is not, and the answer follows from which.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { dailyGoal, MIN_DAILY_GOAL, type Queue } from "../lib/daily";
import { ProgressRing } from "../components/ProgressRing";
import { src, sources, tag, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";

const DASH = withoutComments(src("app/dashboard/page.tsx"));

/** Amounts of work a student may have done before the read failed. */
const REVIEWED = [0, 1, 3, 7, 12, 40, 999];

/**
 * Every way today's queue can reach the goal without having been counted.
 *
 * Typed as `Queue` where TypeScript allows it and cast where it does not: the
 * last three are what a loader hands over at runtime when its read rejected,
 * and the types are gone by then. That is the case this whole file is about,
 * so it is checked rather than assumed away.
 */
const UNCOUNTED: Queue[] = [
  null,
  undefined,
  NaN,
  Infinity,
  -Infinity,
  -1,
  -0.5,
  -9999,
  ...([new Error("card_progress read failed"), "17", {}] as unknown as Queue[]),
];

/** And every way it can reach it having been counted. Zero is a count. */
const COUNTED = [0, 1, 2, 3, 7, 20, 99, 1000, 2.7];

// ── The arithmetic ─────────────────────────────────────────────────────────

test("a queue nobody counted has no goal, no fraction and no celebration", () => {
  for (const due of UNCOUNTED) {
    for (const reviewed of REVIEWED) {
      const g = dailyGoal(reviewed, due);
      const what = `${String(due)} due, ${reviewed} reviewed`;
      assert.equal(g.goal, null, `${what}: a denominator arrived from nowhere`);
      assert.equal(g.progress, null, `${what}: a fraction arrived from nowhere`);
      assert.equal(g.met, false, `${what}: an unread queue was called cleared`);
      // What the student did is the half of it we do know, and the screen still
      // has it — the counter is local and did not depend on the read at all.
      assert.equal(g.done, reviewed, `${what}: the day's own count moved`);
    }
  }
});

test("a queue somebody counted always gets a ring, and zero is counted", () => {
  // The other half of the partition, so that "no ring" cannot creep outwards
  // into the ordinary day. A real empty queue is a finished one and still says
  // so; a real 0% is a student who has not started and has to see the ring
  // waiting for them.
  for (const due of COUNTED) {
    for (const reviewed of REVIEWED) {
      const g = dailyGoal(reviewed, due);
      const what = `${due} due, ${reviewed} reviewed`;
      assert.ok(typeof g.goal === "number" && Number.isInteger(g.goal) && g.goal > 0,
        `${what}: a counted queue lost its target — ${g.goal}`);
      assert.ok(typeof g.progress === "number" && Number.isInteger(g.progress)
        && g.progress >= 0 && g.progress <= 100,
        `${what}: a counted queue lost its fraction — ${g.progress}`);
      assert.equal(g.met, Math.floor(due) === 0 && reviewed > 0, `${what}: wrong reading of the day`);
    }
  }
});

test("the two nulls are one answer and arrive together", () => {
  // A goal without a fraction is a "12/" with nothing after it, and a fraction
  // without a goal is a ring drawn over a number the screen refuses to print.
  // Whichever way round, the screen would be half-telling the story, so the
  // pair is the unit: either the queue was counted or nothing about it is said.
  for (const due of [...UNCOUNTED, ...COUNTED]) {
    for (const reviewed of REVIEWED) {
      const g = dailyGoal(reviewed, due);
      assert.equal(g.goal === null, g.progress === null,
        `${String(due)} due: the goal and the fraction disagree about being known`);
      if (g.goal === null) {
        assert.equal(g.met, false, `${String(due)} due: a day nobody measured was closed`);
      }
    }
  }
});

test("an unread queue never borrows the arithmetic of a queue that was read", () => {
  // The defect in one line: an empty queue is a finished day, and a queue that
  // failed to load used to arrive as an empty one. Whatever a counted queue
  // scores, the uncounted one must score none of it — there is no number of
  // due cards whose answer it may reuse, and least of all the flattering one it
  // used to land on.
  for (const reviewed of REVIEWED) {
    for (const due of UNCOUNTED) {
      const unknown = dailyGoal(reviewed, due);
      for (const counted of COUNTED) {
        const real = dailyGoal(reviewed, counted);
        assert.notEqual(unknown.progress, real.progress,
          `${reviewed} reviewed: ${String(due)} scored as if ${counted} were due`);
        assert.notEqual(unknown.goal, real.goal,
          `${reviewed} reviewed: ${String(due)} was given the target of ${counted} due`);
      }
      // Specifically not the empty queue, which is where it used to land, and
      // not the floor either — 0 of 10 is a claim that today asked for ten.
      assert.equal(dailyGoal(reviewed, 0).met, reviewed > 0, `${reviewed} reviewed, queue clear`);
      assert.equal(unknown.met, false, `${reviewed} reviewed: ${String(due)} read as cleared`);
      assert.notEqual(unknown.goal, MIN_DAILY_GOAL,
        `${reviewed} reviewed: ${String(due)} was handed the empty-day floor as a target`);
    }
  }
});

// ── The ring ───────────────────────────────────────────────────────────────

test("the ring refuses to draw a fraction nobody computed", () => {
  // Including the children, which are that same fraction in words — "12/20"
  // over a 20 nobody counted, and the 🎉 above it. And including NaN, which is
  // the one that looks like it draws nothing and doesn't: it reaches the DOM as
  // `stroke-dashoffset="NaN"`, an SVG engine reads that as 0, and no offset is
  // the whole circumference — a completely full ring.
  for (const p of [null, undefined, NaN, Infinity, -Infinity]) {
    assert.equal(ProgressRing({ progress: p }), null, `${String(p)} drew a ring`);
    assert.equal(ProgressRing({ progress: p, children: "12/20", size: 128, stroke: 11 }), null,
      `${String(p)} drew a ring with a fraction in it`);
  }
});

test("a fraction that was computed is still drawn, all the way down to zero", () => {
  // The rule is about the unknown, not about small numbers, and not about
  // numbers that need clamping: an out-of-range percentage came from a real
  // division and still has a ring to draw.
  for (const p of [0, 1, 50, 99, 100, -20, 150]) {
    const el = ProgressRing({ progress: p, children: "x" });
    assert.ok(el && typeof el === "object", `${p}% drew nothing`);
  }
});

test("what the goal cannot compute, the ring does not draw", () => {
  // The two ends of the same wire: the dashboard hands one straight to the
  // other, so agreeing here is the whole of what keeps the screen honest.
  for (const due of UNCOUNTED) {
    for (const reviewed of REVIEWED) {
      const { progress, goal } = dailyGoal(reviewed, due);
      assert.equal(ProgressRing({ progress, children: `${reviewed}/${goal}` }), null,
        `${String(due)} due, ${reviewed} reviewed: the ring drew an uncounted queue`);
    }
  }
  for (const due of COUNTED) {
    const { progress } = dailyGoal(6, due);
    assert.ok(ProgressRing({ progress, children: "6" }), `${due} due: the ring vanished on a counted queue`);
  }
});

// ── The screen ─────────────────────────────────────────────────────────────

test("the dashboard scores the day only against a queue it counted in full", () => {
  const calls = [...DASH.matchAll(/setQueueWhole\(([^;]*)\);/g)].map((m) => m[1]);
  assert.equal(calls.length, 2,
    `the dashboard sets its queue-counted flag ${calls.length} times, not once per outcome of the read`);
  const [loaded] = calls;
  // Both lists, and both ways each of them can come back short: a page that
  // stopped and a read that never landed. The queue is counted across the
  // packs and the schedule together, so a prefix of either is a shorter queue.
  for (const term of ["packsRes.complete", "!packsRes.error", "progressRes.complete", "!progressRes.error"]) {
    assert.ok(loaded.includes(term),
      `the ring's denominator is trusted without checking ${term}: ${loaded}`);
  }
});

test("a load that threw counted nothing", () => {
  // The throw is the loudest version of the same read failing: the library is
  // already in state, the schedule never got there, and that pair is exactly
  // the arrangement that fills the ring.
  const at = DASH.indexOf("loadAll().catch(");
  assert.ok(at > 0, "the dashboard's loader no longer has a catch to answer for");
  const handler = DASH.slice(at, closeParen(DASH, DASH.indexOf("(", at + "loadAll().catch".length)));
  assert.match(handler, /setQueueWhole\(false\)/,
    "a dashboard load that threw leaves the ring scoring against an empty schedule");
});

test("the goal is handed the gated queue, not the raw count", () => {
  const calls = [...DASH.matchAll(/dailyGoal\(([\s\S]{0,400}?)\);/g)].map((m) => m[1]);
  assert.equal(calls.length, 1, `the dashboard computes its daily goal in ${calls.length} places`);
  assert.match(calls[0], /queueWhole \?[\s\S]{0,200}?scheduledToday\([\s\S]{0,120}?\)[\s\S]{0,40}?: null/,
    `the dashboard scores the day against whatever arrived: ${calls[0]}`);
});

test("the flag starts trusting, so nothing may read it before the load lands", () => {
  // `useState(true)` is only safe while the panel holding the ring is behind
  // `loading` — otherwise the first paint of every visit is a ring drawn from
  // a read that has not happened. The `?mock` preview is why it cannot simply
  // start false: that branch fills the screen itself and never reaches the read.
  assert.match(DASH, /const \[queueWhole, setQueueWhole\] = useState\(true\);/,
    "the queue-counted flag changed shape; the gate below is about `true`");
  const ring = DASH.indexOf("<ProgressRing");
  assert.ok(ring > 0, "the dashboard stopped drawing a ring");
  const panel = DASH.lastIndexOf("{!loading && studyPacks.length > 0 && (", ring);
  assert.ok(panel > 0, "the daily-goal panel is no longer gated on the load having finished");
});

test("no screen launders an uncounted queue into a zero on its way to the ring", () => {
  // The rule lives in the component so the next screen to draw a ring inherits
  // it. It inherits nothing if the call site fills the hole first: `?? 0` and
  // `|| 0` are both "we could not count it, so draw it as done".
  let rings = 0;
  for (const [path, text] of sources()) {
    const code = withoutComments(text);
    for (const m of code.matchAll(/<ProgressRing\b/g)) {
      rings++;
      const el = tag(code, m.index);
      const attr = /progress=\{([^}]*)\}/.exec(el);
      assert.ok(attr, `${path}: a ring drawn with no progress at all`);
      assert.doesNotMatch(attr[1], /\?\?|\|\|/,
        `${path}: an unknown fraction is substituted before the ring can refuse it — ${attr[1]}`);
    }
  }
  assert.ok(rings >= 2, `only ${rings} progress rings found; the scan has stopped looking at the screens`);
});
