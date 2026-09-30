/**
 * Which of a card's duplicate `card_progress` rows the app answers with.
 *
 * Two tabs rating the same card in the same instant leave two rows wherever
 * db/one-row-per-key.sql has not been run, and the two rows disagree: one says
 * the card comes back tomorrow, the other says in a month. Something has to
 * decide which of them is the card's history, and until now nothing did — the
 * rows were walked in the order they arrived and the first one won.
 *
 * Arrival order is not one order and it is not a fact about the card. The pack
 * screen reads this table with no ORDER BY at all, so its rows come back in
 * whatever order the heap holds them, and an UPDATE moves a row to the end of
 * the heap; the paged reads order by `id`, which answers with the copy written
 * first — the stale one. So the same card was printed "Last rated Easy" off one
 * copy while the counts under the same chart were taken off another, and
 * `rateCard` graded the next interval from a `review_count` nobody chose.
 *
 * db/one-row-per-key.sql already settles this, for the day it is run: it keeps
 * the row that brings the card back soonest, and among equal dates the one
 * claiming the least progress, because showing a card early costs seconds and
 * showing it late is what spaced repetition exists to prevent.
 *
 * The rule checked here is not "duplicates are ranked by date". It is:
 *
 *   **whichever rows come back for a card, and in whatever order, the row the
 *   app answers with is decided by what is in the rows — and it is the row
 *   db/one-row-per-key.sql keeps when the duplicates are collapsed.**
 *
 * So the migration's ORDER BY is read out of the file and run against the same
 * corpus, and the two have to agree wherever the SQL is decisive. Its last
 * term, `ctid`, is the one part that is deliberately not ported: a physical row
 * position is in no select list, it is not stable across an UPDATE, and it is
 * the very thing this rule exists to stop being consulted.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  compareProgressRows,
  dueCardsByPack,
  flattenCards,
  isDue,
  oneRowPerCard,
  progressForCard,
  type QueuePack,
} from "../lib/review-queue";
import { EASES, type Ease } from "../lib/spaced-repetition";
import { src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

const TODAY = "2026-07-01";

/** Seeded, so a failure names the same pair of rows every time it is run. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Row = {
  pack_id: number;
  card_index: number;
  next_review?: string | null;
  review_count?: number | null;
  ease?: Ease | null;
};

// ── the column lists the app actually reads this table with ─────────────────

/**
 * Every `card_progress` select in the app, as its list of columns.
 *
 * Taken from the source rather than written down here, because the shapes are
 * half the problem: most reads select only some of the columns, and the
 * profile's mastery count sees neither a date nor a count. (/weak-spots used to
 * see no date either; it reads `next_review` now, to grade with it.) A rule
 * about "the soonest date" has to hold for the screens that cannot see one, and
 * a screen that changes its select has to bring its new shape into this corpus
 * rather than out of it.
 */
function readShapes(): string[][] {
  const out: string[][] = [];
  for (const [, text] of sources()) {
    for (const m of withoutComments(text).matchAll(/from\("card_progress"\)[^;]{0,300}?\.select\("([^"]+)"\)/g)) {
      const cols = m[1].split(",").map((c) => c.trim()).filter((c) => c !== "user_id");
      if (cols.includes("card_index")) out.push(cols);
    }
  }
  return out;
}

const SHAPES = readShapes();

// `pack_id` is on every row here even when the read left it out: the pack
// screen's two entry points put it back (`scopeTo`) because the row it read is
// scoped to one pack already.
const withPackId = (cols: string[]) => (cols.includes("pack_id") ? cols : ["pack_id", ...cols]);

/** Values a column of a real row can hold, and the ones a column can be read back as. */
const STORABLE = {
  next_review: [undefined, null, "2026-06-01", "2026-07-01", "2026-07-02", "2026-12-01"],
  review_count: [undefined, null, 0, 1, 4, 12],
  ease: [...EASES, null],
} as const;

/**
 * Values that are not a stored date or count but arrive as one anyway.
 *
 * `next_review` is read through `dayKey` because the repo cannot say whether
 * the column is a date or text — a timestamp, a padded string and a value
 * nothing can read all have to land somewhere, and "no readable date" is the
 * end of the queue rather than the front of it.
 */
const ODD = {
  next_review: ["", "not a date", "2026-07-02T09:30:00Z", "  2026-06-01  "],
  review_count: [Number.NaN],
} as const;

type Case = { shape: string[]; rows: Row[]; storable: boolean };

/** One card's rows, plus sometimes a second card's, as one read hands them over. */
function duplicates(rnd: () => number): Case {
  const shape = withPackId(SHAPES[Math.floor(rnd() * SHAPES.length)]);
  const storable = rnd() < 0.6;
  const pick = <T,>(pool: readonly T[]) => pool[Math.floor(rnd() * pool.length)];

  const value = (col: string): unknown => {
    if (col === "next_review") {
      return !storable && rnd() < 0.5 ? pick(ODD.next_review) : pick(STORABLE.next_review);
    }
    if (col === "review_count") {
      return !storable && rnd() < 0.25 ? pick(ODD.review_count) : pick(STORABLE.review_count);
    }
    if (col === "ease") return pick(STORABLE.ease);
    return undefined;
  };

  const rowFor = (cardIndex: number): Row => {
    const row: Row = { pack_id: 1, card_index: cardIndex };
    for (const col of shape) {
      if (col === "pack_id" || col === "card_index") continue;
      (row as Record<string, unknown>)[col] = value(col);
    }
    return row;
  };

  const rows: Row[] = [];
  const copies = 2 + Math.floor(rnd() * 3);
  for (let i = 0; i < copies; i++) rows.push(rowFor(0));
  if (rnd() < 0.4) for (let i = 0; i < 1 + Math.floor(rnd() * 2); i++) rows.push(rowFor(2));

  // Interleaved rather than appended: a read hands back one list, and grouping
  // by card is this side's job.
  for (let i = rows.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [rows[i], rows[j]] = [rows[j], rows[i]];
  }
  return { shape, rows, storable };
}

const corpus = (() => {
  const rnd = rng(20260818);
  // 320 rather than 240 since /weak-spots began selecting `next_review`: one
  // fewer date-blind read to draw shapes from, so more cases to keep the
  // coverage floors in the last test of this file where they were.
  return Array.from({ length: 320 }, () => duplicates(rnd));
})();

/** The rows for one card, in the order they arrived. */
const copiesOf = (c: Case, cardIndex: number) => c.rows.filter((r) => r.card_index === cardIndex);

const cardsIn = (c: Case) => [...new Set(c.rows.map((r) => r.card_index))];

/** What the app answers with for every card of a case, keyed by card. */
function answers(rows: readonly Row[]): Record<number, Row | undefined> {
  const out: Record<number, Row | undefined> = {};
  for (const row of oneRowPerCard(rows)) out[row.card_index] = row;
  return out;
}

// ── the order the migration collapses duplicates in ─────────────────────────

const SQL = src("db/one-row-per-key.sql");

/** `order by next_review asc nulls last, review_count asc nulls first, ctid` */
const ORDER_BY = (() => {
  const m = /partition by user_id, pack_id, card_index\s*\n\s*order by ([^\n]+)\n/.exec(SQL);
  assert.ok(m, "db/one-row-per-key.sql no longer collapses card_progress the way this test reads it");
  return m[1].split(",").map((term) => term.trim());
})();

type Term = { col: string; desc: boolean; nullsLast: boolean };

const TERMS: Term[] = ORDER_BY.map((term) => {
  const m = /^(\w+)(?:\s+(asc|desc))?(?:\s+nulls\s+(first|last))?$/.exec(term);
  assert.ok(m, `can't read the migration's sort term: ${term}`);
  const desc = m[2] === "desc";
  return { col: m[1], desc, nullsLast: m[3] ? m[3] === "last" : !desc };
});

/**
 * The migration's own answer, or null when it comes down to `ctid`.
 *
 * Run only over rows a `date`/`integer` column could actually hold: the app
 * reads `next_review` through `dayKey` and Postgres would never have stored the
 * strings that needs, so comparing the two over those would be comparing this
 * side against a row the other side cannot have.
 */
function migrationKeeps(rows: readonly Row[]): Row | null {
  const rank = (row: Row, t: Term): number | string | null => {
    const v = (row as Record<string, unknown>)[t.col];
    return v === undefined || v === null ? null : (v as number | string);
  };
  const cmp = (a: Row, b: Row): number => {
    for (const t of TERMS) {
      if (t.col === "ctid") return 0;
      const va = rank(a, t);
      const vb = rank(b, t);
      if (va === null || vb === null) {
        if (va === vb) continue;
        return (va === null ? 1 : -1) * (t.nullsLast ? 1 : -1);
      }
      if (va !== vb) return (va < vb ? -1 : 1) * (t.desc ? -1 : 1);
    }
    return 0;
  };
  const best = rows.reduce((a, b) => (cmp(b, a) < 0 ? b : a));
  // Decisive only if nothing else ties with it — otherwise `ctid` decides, and
  // `ctid` is exactly what this side refuses to have an opinion about.
  return rows.every((r) => r === best || cmp(r, best) > 0) ? best : null;
}

test("the migration still hands its last word to a physical row position", () => {
  // Which is why the app cannot simply run the same ORDER BY: `ctid` is in no
  // select list, and an UPDATE moves the row it points at.
  assert.equal(TERMS[TERMS.length - 1].col, "ctid");
  assert.deepEqual(
    TERMS.slice(0, -1).map((t) => t.col),
    ["next_review", "review_count"],
    "the app ports these two by name; a new one has to be ported too",
  );
});

// ── the rule ────────────────────────────────────────────────────────────────

test("the row a card answers with is the same whatever order the rows arrive in", () => {
  const rnd = rng(4152026);
  for (const c of corpus) {
    const settled = JSON.stringify(answers(c.rows));
    for (let k = 0; k < 6; k++) {
      const shuffled = [...c.rows];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      assert.equal(JSON.stringify(answers(shuffled)), settled,
        `a re-ordered read changed the card's history: ${JSON.stringify(c.rows)}`);
      for (const cardIndex of cardsIn(c)) {
        assert.deepEqual(progressForCard(shuffled, cardIndex), progressForCard(c.rows, cardIndex),
          `the pack screen's row for card ${cardIndex} moved with the read order`);
      }
    }
  }
});

test("the answer is the row db/one-row-per-key.sql keeps", () => {
  let decisive = 0;
  for (const c of corpus) {
    if (!c.storable) continue;
    for (const cardIndex of cardsIn(c)) {
      const copies = copiesOf(c, cardIndex);
      const kept = migrationKeeps(copies);
      if (!kept) continue;
      decisive++;
      assert.deepEqual(progressForCard(c.rows, cardIndex), kept,
        `the app answers with a row the database is about to delete: ${JSON.stringify(copies)}`);
      assert.deepEqual(answers(c.rows)[cardIndex], kept);
    }
  }
  assert.ok(decisive >= 90, `only ${decisive} cases where the migration itself is decisive`);
});

test("no copy of the card brings it back sooner than the row the app answers with", () => {
  // The half of the migration's note that is about the student: a card shown a
  // few days early costs seconds, a card shown late is the thing the schedule
  // exists to prevent. So the soonest date any copy holds is the one that wins.
  const day = (row: Row | undefined) => /^(\d{4}-\d{2}-\d{2})/.exec(String(row?.next_review ?? "").trim())?.[1] ?? "";
  for (const c of corpus) {
    for (const cardIndex of cardsIn(c)) {
      const best = day(progressForCard(c.rows, cardIndex));
      for (const copy of copiesOf(c, cardIndex)) {
        const other = day(copy);
        if (other === "") continue;
        assert.ok(best !== "" && best <= other,
          `a copy brings card ${cardIndex} back on ${other}, the app answered with ${best || "no date"}`);
      }
    }
  }
});

test("no copy sharing that date claims less progress than the row the app answers with", () => {
  // `review_count` is what `gradeCard` grades the next interval from, so the
  // copy claiming the most progress is the one that schedules a contested card
  // a month out. Among the copies that come back on the same day, the least
  // claim wins — and a copy claiming nothing readable claims the least.
  const day = (row: Row | undefined) => /^(\d{4}-\d{2}-\d{2})/.exec(String(row?.next_review ?? "").trim())?.[1] ?? "";
  const claim = (row: Row) =>
    typeof row.review_count === "number" && Number.isFinite(row.review_count) ? row.review_count : -Infinity;
  for (const c of corpus) {
    for (const cardIndex of cardsIn(c)) {
      const best = progressForCard(c.rows, cardIndex);
      assert.ok(best, "a card with rows has a row");
      for (const copy of copiesOf(c, cardIndex)) {
        if (day(copy) !== day(best)) continue;
        assert.ok(claim(best) <= claim(copy),
          `card ${cardIndex} was graded from a copy claiming ${claim(best)} over one claiming ${claim(copy)}`);
      }
    }
  }
});

test("a card is still due if any of its rows says so", () => {
  // De-duplicating before the date is checked would drop the copy that answered
  // yes. Under this order the two agree — the soonest date is the copy that
  // answers yes if any does — and that has to keep being true.
  const deck: QueuePack = {
    id: 1,
    title: "Deck",
    flashcards: Array.from({ length: 4 }, (_, i) => ({ question: `q${i}`, answer: `a${i}` })),
  };
  for (const c of corpus) {
    const due = flattenCards(dueCardsByPack([deck], c.rows, TODAY)).map((card) => card.cardIndex);
    const expected = cardsIn(c).filter((i) => copiesOf(c, i).some((r) => isDue(r.next_review, TODAY)));
    assert.deepEqual(due.sort(), expected.sort(), `due changed for ${JSON.stringify(c.rows)}`);
  }
});

test("one entry per card, in the order the cards were first seen", () => {
  for (const c of corpus) {
    const kept = oneRowPerCard(c.rows);
    assert.deepEqual(kept.map((r) => r.card_index), cardsIn(c),
      "the list a screen renders is not re-ordered by whichever copy won");
    assert.equal(new Set(kept.map((r) => `${r.pack_id}:${r.card_index}`)).size, kept.length);
    for (const row of kept) assert.ok(copiesOf(c, row.card_index).includes(row), "and it is one of the rows read");
  }
});

test("the comparison is an order, not a preference", () => {
  const rows = corpus.flatMap((c) => c.rows).slice(0, 300);
  for (let i = 0; i < rows.length; i++) {
    const a = rows[i];
    const b = rows[(i * 7 + 3) % rows.length];
    const forward = compareProgressRows(a, b);
    const back = compareProgressRows(b, a);
    assert.ok(!Number.isNaN(forward), `NaN comparing ${JSON.stringify(a)} with ${JSON.stringify(b)}`);
    assert.equal(forward + back, 0, "one row cannot be both the answer and not the answer");
    assert.equal(compareProgressRows(a, a), 0, "a row is not preferred to itself");
    const c = rows[(i * 13 + 5) % rows.length];
    if (forward <= 0 && compareProgressRows(b, c) <= 0) {
      assert.ok(compareProgressRows(a, c) <= 0, "the order is not transitive");
    }
  }
});

// ── the screens that ask ────────────────────────────────────────────────────

test("the pack screen asks the question rather than taking the first row", () => {
  // Three asks on that screen, all of them off a read with no ORDER BY: the
  // "last rated" badge under a card, the history a filtered session carries,
  // and the count `rateCard` grades the next interval from.
  const PACK = withoutComments(src("app/pack/[id]/page.tsx"));
  assert.doesNotMatch(PACK, /cardProgress\.find\(/, "a first-row answer is back on the pack screen");
  assert.equal([...PACK.matchAll(/progressForCard\(cardProgress,/g)].length, 3,
    "all three asks go through the shared rule");
  // (Unless a correction in the study deal hands over the row the deal
  // found — which that deal read through this same rule.)
  assert.match(PACK, /const existing = from === undefined \? progressForCard\(cardProgress, cardIndex\) : from \?\? undefined;/,
    "including the one the interval is graded from");

  // And nowhere else either. `.find` over the rows a read handed back is the
  // shape of the whole defect, and it is one line to write again.
  const byHand: string[] = [];
  for (const [path, text] of sources()) {
    if (/\bcardProgress\.find\(/.test(withoutComments(text))) byHand.push(path);
  }
  assert.deepEqual(byHand, [], "a screen is picking a card's row out of the list by hand again");
});

// ── the corpus is about what it says it is ──────────────────────────────────

test("the duplicate rows being checked still catch the answer that read them in order", () => {
  const day = (row: Row | undefined) => /^(\d{4}-\d{2}-\d{2})/.exec(String(row?.next_review ?? "").trim())?.[1] ?? "";
  let notFirst = 0;
  let tiedOnDate = 0;
  let noReadableDate = 0;
  let blindToDates = 0;
  let threeOrMore = 0;
  let oddValues = 0;
  let decidedByDate = 0;

  for (const c of corpus) {
    if (!c.shape.includes("next_review")) blindToDates++;
    for (const cardIndex of cardsIn(c)) {
      const copies = copiesOf(c, cardIndex);
      const best = progressForCard(c.rows, cardIndex);
      if (copies.length < 2) continue;
      if (best !== copies[0]) notFirst++;
      if (copies.length >= 3) threeOrMore++;
      if (copies.every((r) => day(r) === "")) noReadableDate++;
      if (copies.filter((r) => day(r) === day(best)).length > 1) tiedOnDate++;
      else decidedByDate++;
      if (copies.some((r) => r.next_review === "" || r.next_review === "not a date" || Number.isNaN(r.review_count))) {
        oddValues++;
      }
    }
  }

  assert.ok(notFirst >= 70, `only ${notFirst} cards where the first row read is not the answer`);
  assert.ok(decidedByDate >= 100, `only ${decidedByDate} cards settled by which copy comes back soonest`);
  assert.ok(tiedOnDate >= 130, `only ${tiedOnDate} cards decided by the claim rather than the date`);
  assert.ok(noReadableDate >= 110, `only ${noReadableDate} cards where no copy holds a date at all`);
  assert.ok(blindToDates >= 85, `only ${blindToDates} cases read by a screen that selects no date`);
  assert.ok(threeOrMore >= 110, `only ${threeOrMore} cards with three or more copies`);
  assert.ok(oddValues >= 30, `only ${oddValues} cards carrying a value nothing can read`);
  assert.ok(corpus.filter((c) => c.storable).length >= 100, "too few cases the database could hold");
  assert.ok(SHAPES.length >= 5, `only ${SHAPES.length} reads of card_progress found to draw shapes from`);
});
