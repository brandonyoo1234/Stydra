/**
 * The order the library grid on /dashboard reads in.
 *
 * The rule, and the only thing asserted here: **a pack the student is still
 * counting down to comes before a pack they are not, and among the ones
 * counting down, fewer days left comes first.** Everything else — a pack with
 * no date, a pack whose exam has gone by — has no deadline ahead of it and so
 * has no claim on the front of the grid.
 *
 * "Counting down" is not this file's word. It is `examUrgency`'s, the same
 * function `components/ExamPill.tsx` draws the card's pill from: `"soon"` and
 * `"scheduled"` count down, `"over"` has stopped, `null` never started. So the
 * assertions below never restate the boundary — they ask the pill's own
 * function where it is, which is what makes them catch the order and the pill
 * disagreeing rather than merely both being changed.
 *
 * The defect that prompted them: the grid sorted by the stored date ascending,
 * with every dated pack above every undated one. The oldest date sorts first,
 * so last term's exam sat top-left — ranked most urgent by the queue while the
 * red pill on that same card said it was over.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { bySoonestDeadline, countdown } from "../lib/library-order";
import { examUrgency, getDaysUntilExam } from "../lib/spaced-repetition";
import { dayKey } from "../lib/dates";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** The day the corpus is read from. Local noon, so no offset can walk it into
 *  the neighbouring date on its own. */
const NOW = new Date(2026, 7, 20, 12, 0, 0);

const pad = (n: number) => String(n).padStart(2, "0");
const keyOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** A stored `exam_date` that many days from NOW, built through the calendar so
 *  a month end or a DST change is a real one. */
const dateAt = (offset: number) => keyOf(new Date(2026, 7, 20 + offset));

/** Offsets chosen to land on both sides of every boundary `examUrgency` has:
 *  long over, just over, the day itself, inside the three-day window, and out
 *  past it. */
const OFFSETS = [-400, -31, -7, -2, -1, 0, 1, 2, 3, 4, 10, 60, 400];

/** What a pack's exam column can hold. `null` is no row at all; the last two
 *  are rows the app cannot read a date out of, which `getDaysUntilExam`
 *  answers `0` for — the card says "today", so the grid must rank it today. */
const COLUMNS: (string | null)[] = [null, ...OFFSETS.map(dateAt), "not a date", ""];

type Pack = { id: number; exam: string | null };

/** The one reading of a pack's deadline, exactly as app/dashboard/page.tsx
 *  takes it: no row means no number, and a row is read by `getDaysUntilExam`. */
const daysLeftOf = (p: Pack) => (p.exam === null ? null : getDaysUntilExam(p.exam, NOW));

/** Is this card counting down, in the pill's own vocabulary? */
function countingDown(p: Pack): boolean {
  const urgency = examUrgency(daysLeftOf(p));
  return urgency === "soon" || urgency === "scheduled";
}

const isOver = (p: Pack) => examUrgency(daysLeftOf(p)) === "over";

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** 300 libraries of 1-9 packs, ids unique across the whole corpus so a test
 *  comparing two orderings cannot be fooled by a repeated id. */
function corpus(): Pack[][] {
  const next = rng(20260820);
  const libraries: Pack[][] = [];
  let id = 0;
  for (let i = 0; i < 300; i++) {
    const size = 1 + Math.floor(next() * 9);
    const packs: Pack[] = [];
    for (let j = 0; j < size; j++) {
      packs.push({ id: id++, exam: COLUMNS[Math.floor(next() * COLUMNS.length)] });
    }
    libraries.push(packs);
  }
  return libraries;
}

const LIBRARIES = corpus();
const order = bySoonestDeadline<Pack>(daysLeftOf);
const sorted = (packs: Pack[]) => [...packs].sort(order);

test("the corpus reaches every shape the grid has to order", () => {
  const seen = {
    over: 0,
    today: 0,
    soon: 0,
    scheduled: 0,
    undated: 0,
    unreadable: 0,
    /** The harm itself: input where a card whose exam is over sits above a card
     *  still counting down, so the sort has to move it. */
    overAboveCountdown: 0,
    /** Input where two counting-down cards arrive in the wrong order. */
    inverted: 0,
    /** Two or more cards with nothing counting down, so stability is testable. */
    stoppedPair: 0,
    /** A library where nothing is counting down at all. */
    allStopped: 0,
  };
  for (const packs of LIBRARIES) {
    if (packs.some(isOver)) seen.over++;
    if (packs.some((p) => daysLeftOf(p) === 0 && p.exam !== null)) seen.today++;
    if (packs.some((p) => examUrgency(daysLeftOf(p)) === "soon")) seen.soon++;
    if (packs.some((p) => examUrgency(daysLeftOf(p)) === "scheduled")) seen.scheduled++;
    if (packs.some((p) => p.exam === null)) seen.undated++;
    if (packs.some((p) => p.exam !== null && dayKey(p.exam) === "")) seen.unreadable++;
    if (packs.filter((p) => !countingDown(p)).length >= 2) seen.stoppedPair++;
    if (!packs.some(countingDown)) seen.allStopped++;
    for (let i = 0; i < packs.length; i++) {
      for (let j = i + 1; j < packs.length; j++) {
        if (isOver(packs[i]) && countingDown(packs[j])) seen.overAboveCountdown++;
        const a = daysLeftOf(packs[i]);
        const b = daysLeftOf(packs[j]);
        if (countingDown(packs[i]) && countingDown(packs[j]) && a !== null && b !== null && a > b) {
          seen.inverted++;
        }
      }
    }
  }
  for (const [shape, count] of Object.entries(seen)) {
    assert.ok(count >= 10, `the corpus only reached ${shape} ${count} times; it proves nothing about it`);
  }
});

test("a pack still counting down is never drawn below one that isn't", () => {
  let moved = 0;
  for (const packs of LIBRARIES) {
    const grid = sorted(packs);
    for (let i = 0; i < grid.length; i++) {
      for (let j = i + 1; j < grid.length; j++) {
        assert.ok(
          countingDown(grid[i]) || !countingDown(grid[j]),
          `pack ${grid[j].id} (${grid[j].exam}) is still counting down and was drawn below ` +
            `pack ${grid[i].id} (${grid[i].exam}), which is not`
        );
      }
    }
    // The sort actually had to do this, rather than the input happening to be
    // in order already.
    if (packs.some((p, i) => !countingDown(p) && packs.slice(i + 1).some(countingDown))) moved++;
  }
  assert.ok(moved >= 10, `only ${moved} libraries needed a stopped card moved down`);
});

test("among the cards counting down, fewer days left comes first", () => {
  let compared = 0;
  for (const packs of LIBRARIES) {
    const grid = sorted(packs);
    for (let i = 0; i + 1 < grid.length; i++) {
      const a = grid[i];
      const b = grid[i + 1];
      if (!countingDown(a) || !countingDown(b)) continue;
      const da = daysLeftOf(a);
      const db = daysLeftOf(b);
      assert.ok(da !== null && db !== null);
      assert.ok(
        da <= db,
        `pack ${a.id} has ${da} days left and was drawn above pack ${b.id}, which has ${db}`
      );
      compared++;
    }
  }
  assert.ok(compared >= 100, `only ${compared} adjacent counting-down pairs in the corpus`);
});

test("the grid has no opinion about the difference between a deadline you don't have and one behind you", () => {
  let substituted = 0;
  for (const packs of LIBRARIES) {
    if (!packs.some(isOver)) continue;
    substituted++;
    const undated = packs.map((p) => (isOver(p) ? { id: p.id, exam: null } : p));
    assert.deepEqual(
      sorted(undated).map((p) => p.id),
      sorted(packs).map((p) => p.id),
      "clearing the dates that have gone by changed the order of the library"
    );
  }
  assert.ok(substituted >= 10, `only ${substituted} libraries had a date that had gone by`);
});

test("cards with nothing to separate them keep the order they arrived in", () => {
  let checked = 0;
  for (const packs of LIBRARIES) {
    const grid = sorted(packs);
    const groups = new Map<string, number[]>();
    for (const p of packs) {
      const rank = countdown(daysLeftOf(p));
      const key = rank === null ? "none" : String(rank);
      groups.set(key, [...(groups.get(key) ?? []), p.id]);
    }
    for (const [key, ids] of groups) {
      if (ids.length < 2) continue;
      const drawn = grid.filter((p) => ids.includes(p.id)).map((p) => p.id);
      assert.deepEqual(drawn, ids, `the ${key} cards were reshuffled among themselves`);
      checked++;
    }
  }
  assert.ok(checked >= 50, `only ${checked} groups of tied cards in the corpus`);
});

test("the comparator is an order, so the grid does not depend on which sort ran it", () => {
  let triples = 0;
  for (const packs of LIBRARIES) {
    for (const a of packs) {
      for (const b of packs) {
        // Summed rather than negated: `-Math.sign(0)` is `-0`, and a strict
        // comparison against `0` fails on a pair that is genuinely tied.
        assert.equal(
          Math.sign(order(a, b)) + Math.sign(order(b, a)),
          0,
          `packs ${a.id} and ${b.id} do not agree about which comes first`
        );
        for (const c of packs) {
          if (order(a, b) <= 0 && order(b, c) <= 0) {
            assert.ok(order(a, c) <= 0, `${a.id} <= ${b.id} <= ${c.id} but not ${a.id} <= ${c.id}`);
            triples++;
          }
        }
      }
    }
  }
  assert.ok(triples >= 500, `only ${triples} ordered triples checked`);
});

test("a card stops being ranked on its deadline the same day the pill stops counting", () => {
  let stopped = 0;
  let counting = 0;
  for (const offset of OFFSETS) {
    const stored = dateAt(offset);
    for (let delta = -4; delta <= 4; delta++) {
      const now = new Date(2026, 7, 20 + delta, 12, 0, 0);
      const daysLeft = getDaysUntilExam(stored, now);
      const ranked = countdown(daysLeft);

      // Against the pill: the two answers are the same answer.
      assert.equal(
        ranked === null,
        examUrgency(daysLeft) === "over",
        `on ${keyOf(now)} the grid and the pill disagreed about an exam on ${stored}`
      );

      // Against the calendar, which knows nothing about either: a date is
      // behind you exactly when it is an earlier day than today.
      assert.equal(
        ranked === null,
        stored < keyOf(now),
        `an exam on ${stored} was ranked ${ranked === null ? "as over" : "as ahead"} on ${keyOf(now)}`
      );

      if (ranked === null) stopped++;
      else counting++;
    }
  }
  assert.ok(stopped >= 20 && counting >= 20, `the sweep only saw ${stopped} over and ${counting} ahead`);
});

test("an unreadable exam date is ranked as whatever the card says it is", () => {
  for (const junk of ["not a date", "", "0000", "20260903"]) {
    const daysLeft = getDaysUntilExam(junk, NOW);
    assert.equal(
      countdown(daysLeft) === null,
      examUrgency(daysLeft) === "over",
      `the grid and the pill disagreed about the unreadable date ${JSON.stringify(junk)}`
    );
  }
});

const DASH = withoutComments(src("app/dashboard/page.tsx"));

test("the dashboard orders its library with the shared comparator", () => {
  assert.equal(
    (DASH.match(/bySoonestDeadline\(/g) ?? []).length,
    1,
    "the dashboard should reach for the comparator exactly once"
  );
  assert.match(
    DASH,
    /\.sort\(\s*bySoonestDeadline\(/,
    "the library grid is not sorted with bySoonestDeadline"
  );
  assert.doesNotMatch(
    DASH,
    /exam_date\)?\.localeCompare/,
    "the dashboard is still ordering packs by the stored exam column"
  );
});

test("the number the grid is ordered on is the number the pill is drawn from", () => {
  // One call, so the order and the pill cannot be reading the column
  // differently: there is only one reading on the screen to disagree with.
  assert.equal(
    (DASH.match(/getDaysUntilExam\(/g) ?? []).length,
    1,
    "the dashboard reads the exam column in more than one place"
  );
  const pill = DASH.indexOf("<ExamPill");
  assert.ok(pill > 0, "the dashboard no longer draws an ExamPill");
  const prop = /<ExamPill\s+daysLeft=\{([^}]+)\}/.exec(DASH.slice(pill));
  assert.ok(prop, "the pill is no longer handed a daysLeft");
  const bound = new RegExp(`const\\s+${prop[1].trim()}\\s*=\\s*([^;]+);`).exec(DASH);
  assert.ok(bound, `nothing on the screen assigns ${prop[1].trim()}`);
  const helper = /([A-Za-z_$][\w$]*)\(/.exec(bound[1]);
  assert.ok(helper, "the pill's number is not computed by a call");
  const sort = /\.sort\(\s*bySoonestDeadline\(([\s\S]*?)\)\s*\)/.exec(DASH);
  assert.ok(sort, "the grid's sort could not be read");
  assert.match(
    sort[1],
    new RegExp(`\\b${helper[1]}\\b`),
    `the grid is ordered by something other than ${helper[1]}, which is what the pill is drawn from`
  );
});
