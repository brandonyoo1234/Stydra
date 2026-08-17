/**
 * The number on the review button is a promise about the session behind it.
 *
 * Half of that number is counted from rows that arrived — cards with a
 * `card_progress` row whose date has come. The other half is counted from an
 * *absence*: a card with no row at all is a card nobody has ever seen, and the
 * daily review introduces up to twenty of them. That second half is an
 * inference, and it only holds if the read reached the end of the table.
 * `fetchAllRows` says `complete: false` for a page that stopped and for a read
 * that never landed, and past that break a missing row means nothing at all —
 * it is as likely to be a card studied for six weeks as a card never opened.
 *
 * So `buildReviewQueue` takes `progressComplete` and introduces never-seen
 * cards only when it is true. /review passes it. The two screens that print the
 * count did not: they took the builder's trusting default, counted twenty cards
 * out of a prefix, and put the total on a button — "Daily review (29)" opening a
 * session of nine, on the same paint where the banner overhead was already
 * admitting the schedule hadn't all arrived.
 *
 * The rule, then, is about knowledge rather than about failure: a screen that
 * advertises how big today's session is has to build that count with the same
 * knowledge of its own read that the session will be built with. Rows that
 * arrived may still be counted; only the inference from silence needs the
 * whole table. And the fact handed over has to be a fact the loader recorded —
 * a completeness flag, or a conjunction of them, never a literal and never a
 * disjunction, because every term of an `&&` narrows a claim and an `||` can
 * only talk it back into being true.
 *
 * Checked two ways, because the defect had two halves. The arithmetic is
 * checked against a re-implementation of what a session actually deals, over a
 * generated corpus of libraries and truncated reads, and the corpus is scored
 * to prove it contains the case at all. The call sites are checked by shape,
 * so the next screen to put this number in front of a student inherits it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  buildReviewQueue,
  NEW_CARDS_PER_SESSION,
  type QueuePack,
  type QueueProgress,
} from "../lib/review-queue";
import { sources, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";

const TODAY = "2026-08-17";
/** Pinned so the shuffle is a permutation and nothing else. */
const FIXED = { random: () => 0 };

type Case = {
  packs: QueuePack[];
  /** The rows that made it back — a prefix of the table, by construction. */
  arrived: QueueProgress[];
  /** Whether that prefix is the whole of it. */
  complete: boolean;
};

/** A generator, not a fixture list: seeded so a failure is reproducible. */
function lcg(seed: number): () => number {
  let s = (seed ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

/** A YYYY-MM-DD key `offset` days from TODAY. */
function day(offset: number): string {
  const d = new Date(Date.UTC(2026, 7, 17));
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

/**
 * Libraries, histories, and reads that stopped somewhere in them.
 *
 * Shapes rather than examples: several packs so the per-session cap is reached
 * across pack boundaries, cards with a side edited to nothing so the blanks the
 * session skips are in the count's way, rows dated on both sides of today, and
 * cut-offs everywhere from "nothing arrived" to "all of it did".
 */
function corpus(count = 240): Case[] {
  const cases: Case[] = [];
  for (let seed = 0; seed < count; seed++) {
    const rand = lcg(seed);
    const pick = (n: number) => Math.floor(rand() * n);

    const packs: QueuePack[] = [];
    const packCount = 1 + pick(4);
    for (let p = 0; p < packCount; p++) {
      const cards = pick(34);
      packs.push({
        id: 100 + p,
        title: `pack ${p}`,
        flashcards: Array.from({ length: cards }, (_, i) => ({
          // A card the student edited down to one side. It is in the deck, it
          // holds its index, and nothing may offer it to be studied.
          question: rand() < 0.08 ? "" : `q${p}.${i}`,
          answer: rand() < 0.08 ? "" : `a${p}.${i}`,
        })),
      });
    }

    // The whole table, in the order `fetchAllRows` pages it.
    const table: QueueProgress[] = [];
    for (const pack of packs) {
      (pack.flashcards as { question: string }[]).forEach((_, i) => {
        if (rand() >= 0.45) return;
        table.push({
          pack_id: pack.id,
          card_index: i,
          review_count: pick(9),
          next_review: rand() < 0.15 ? null : day(pick(11) - 6),
        });
      });
    }

    // Where the read stopped. `complete` is the flag the loader would report,
    // and a full-length prefix that still reported false is the read that came
    // back whole and could not prove it — the rule is about the flag.
    const cut = rand() < 0.2 ? 0 : 1 + pick(table.length + 1);
    const complete = rand() < 0.35;
    cases.push({ packs, arrived: table.slice(0, complete ? table.length : cut), complete });
  }
  return cases;
}

/**
 * What a session actually deals, written out from the rule rather than from the
 * builder: every card of every pack, with both sides, counted as due when a row
 * that arrived says its date has come — and counted as never-seen, up to the
 * per-session cap, only when the read is known to have reached the end.
 */
function dealt(c: Case, complete: boolean, newLimit = NEW_CARDS_PER_SESSION): number {
  const rows = new Map<string, QueueProgress>();
  for (const row of c.arrived) {
    const key = `${row.pack_id}:${row.card_index}`;
    if (!rows.has(key)) rows.set(key, row);
  }
  let due = 0;
  let fresh = 0;
  for (const pack of c.packs) {
    (pack.flashcards as { question: string; answer: string }[]).forEach((card, i) => {
      if (!card.question || !card.answer) return;
      const row = rows.get(`${pack.id}:${i}`);
      if (!row) {
        if (complete) fresh++;
        return;
      }
      const date = (row.next_review ?? "").slice(0, 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(date) && date <= TODAY) due++;
    });
  }
  return due + Math.min(fresh, newLimit);
}

const CASES = corpus();

// ── The corpus ─────────────────────────────────────────────────────────────

test("the corpus contains the case it exists to discriminate", () => {
  // A generator that drifted into emitting only complete reads, or only
  // libraries with nothing left unseen, would agree with a broken builder on
  // every case and pass in silence. So the interesting case is counted, not
  // assumed: reads that stopped short, and among them the ones where trusting
  // the prefix would have added cards to the count.
  const short = CASES.filter((c) => !c.complete);
  assert.ok(short.length >= CASES.length / 5,
    `only ${short.length} of ${CASES.length} corpus reads stopped short`);

  const gaps = short.map((c) => dealt(c, true) - dealt(c, false));
  const overpromised = gaps.filter((g) => g > 0);
  assert.ok(overpromised.length >= short.length / 2,
    `only ${overpromised.length} of ${short.length} short reads had a card to over-promise`);
  assert.ok(Math.max(...gaps) === NEW_CARDS_PER_SESSION,
    `the corpus never reaches the per-session cap — widest over-promise was ${Math.max(...gaps)}`);

  // And the honest cases, so "never introduce anything" cannot pass as a fix:
  // reads that finished, with real never-seen cards behind them.
  const whole = CASES.filter((c) => c.complete && dealt(c, true) > 0);
  assert.ok(whole.length >= CASES.length / 5,
    `only ${whole.length} of ${CASES.length} corpus reads finished with a session in them`);
  assert.ok(whole.some((c) => dealt(c, true) > dealt(c, false)),
    "no corpus read finished holding a card the student has never seen");
});

// ── The arithmetic ─────────────────────────────────────────────────────────

test("a card nobody has a row for is a new card only once the read has ended", () => {
  for (const [i, c] of CASES.entries()) {
    for (const complete of [true, false]) {
      const queue = buildReviewQueue(c.packs, c.arrived, TODAY, { ...FIXED, progressComplete: complete });
      assert.equal(queue.length, dealt(c, complete),
        `case ${i}, read ${complete ? "complete" : "short"}: the session is not the size the rule gives it`);
      if (!complete) {
        assert.equal(queue.some((card) => card.isNew), false,
          `case ${i}: a short read introduced a card on the strength of a row it never read`);
      }
    }
  }
});

test("the count a screen shows is the count of the session it opens", () => {
  // The defect in one line. `buildReviewQueue` without the flag is what both
  // screens used to call — its default trusts the prefix — and the session
  // /review builds is the one that was told. Where those two differ, the
  // difference is cards on a button that the session will refuse to deal.
  let worst = 0;
  for (const [i, c] of CASES.entries()) {
    // The session /review will deal, which is the thing being advertised.
    const session = dealt(c, c.complete);
    assert.equal(
      buildReviewQueue(c.packs, c.arrived, TODAY, { ...FIXED, progressComplete: c.complete }).length,
      session,
      `case ${i}: the button and the session disagree`);

    // What the screens printed before: the builder's trusting default, which
    // reads an absent row as never-seen no matter where the read stopped.
    const asAdvertisedBefore = buildReviewQueue(c.packs, c.arrived, TODAY, FIXED).length;
    assert.ok(asAdvertisedBefore >= session,
      `case ${i}: the old count was under the session, which is not the defect this is about`);
    if (!c.complete) worst = Math.max(worst, asAdvertisedBefore - session);
  }
  assert.ok(worst > 0,
    "the corpus proved nothing: no short read was ever advertised larger than its session");
});

test("rows that did arrive are still counted, so the honest read loses nothing", () => {
  // The rule is about the inference from silence, not about the rows. A screen
  // that answered a short read by showing nothing would pass the test above and
  // send a student with fifty cards due away for the day.
  const withDue = CASES.filter((c) => !c.complete && dealt(c, false) > 0);
  assert.ok(withDue.length >= 20, `only ${withDue.length} short reads had anything due in them`);
  for (const [i, c] of withDue.entries()) {
    const queue = buildReviewQueue(c.packs, c.arrived, TODAY, { ...FIXED, progressComplete: false });
    assert.equal(queue.length, dealt(c, false), `case ${i}: a due card that arrived was dropped`);
    assert.ok(queue.every((card) => card.reviewCount >= 0),
      `case ${i}: a card that arrived lost the count its next interval is graded from`);
  }
});

// ── The screens ────────────────────────────────────────────────────────────

test("every screen that counts a session tells the builder about its own read", () => {
  const calls = sources()
    .filter(([path]) => path.startsWith("app/"))
    .flatMap(([path, body]) => {
      const code = withoutComments(body);
      return [...code.matchAll(/buildReviewQueue\s*\(/g)].map((m) => {
        const open = code.indexOf("(", m.index);
        return [path, code.slice(open, closeParen(code, open))] as const;
      });
    });

  // Three screens count one, and a scan that stopped finding them would pass
  // this file with nothing behind it.
  assert.ok(calls.length >= 3, `only ${calls.length} screens build a review queue`);

  for (const [path, args] of calls) {
    const flag = /progressComplete:\s*([^,}]+)/.exec(args);
    assert.ok(flag, `${path}: a session is counted without saying whether its history was read — ${args}`);
    const value = flag[1].trim();

    // A conjunction of flags the loader recorded, and nothing else. Every term
    // of an `&&` can only narrow the claim; a literal asserts it outright and an
    // `||` argues it back, which is the same promise made without the knowledge.
    const terms = value.split("&&").map((term) => term.trim());
    for (const term of terms) {
      assert.match(term, /^!?[A-Za-z_$][\w$.]*$/,
        `${path}: the history's completeness is argued rather than read — ${value}`);
      assert.doesNotMatch(term, /^!?(true|false)$/,
        `${path}: a session is counted over a read it asserts finished — ${value}`);
    }
    // And one of them has to be the completeness itself, asserted rather than
    // negated. `!x.complete` is a well-formed term that names a read and says
    // the opposite of it — the screen that wrote it would introduce new cards
    // on exactly the reads that cannot support them.
    const named = terms.filter((term) => /complete|whole/i.test(term));
    assert.ok(named.length > 0, `${path}: the flag names no read at all — ${value}`);
    for (const term of named) {
      assert.doesNotMatch(term, /^!/,
        `${path}: the read's completeness is passed inverted — ${value}`);
    }
  }
});
