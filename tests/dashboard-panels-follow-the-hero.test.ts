/**
 * The dashboard printing a figure and hiding the panel that details it.
 *
 * The hero panel is drawn for `studyPacks.length > 0` — everything the student
 * studies, owned and joined — because every number in it is counted that way,
 * and tests/dashboard-shared-library.test.ts holds it and the empty state to
 * that one question. Two of the numbers it prints are summaries: the strip says
 * "Badges {n}/14", and the streak line says "🔥 {n} days" in the largest type
 * on the screen. Each has a panel below it that is the same fact in full — the
 * achievements row, which is the only place that says *which* badges, and the
 * study-activity calendar, which is the streak drawn day by day.
 *
 * Both of those panels were gated on `packs.length > 0`: did this student make
 * a pack. That is strictly narrower than the hero's question, and the gap is a
 * real student — someone studying out of a class group's or a friend's decks.
 * Three of the fourteen badges need no owned pack at all (`collab` is
 * `sharedJoined`, which is precisely somebody else's library, and the streak
 * badges are `study_sessions` rows that count a shared pack like any other), so
 * that student read a badge tally with no badges under it and a streak with no
 * calendar under it, on every visit forever — joining more packs never moves
 * `packs.length`.
 *
 * The rule this file encodes: a panel that details a figure the hero states is
 * drawn on the hero's own condition, not on a narrower one. The section table
 * below is the enumerable form of that — every gated section of `<main>` has a
 * row naming which library it is allowed to ask about, so the rule cannot be
 * over-applied and a section added later cannot quietly pick a gate.
 *
 * Which badges are lit is a different question and is untouched. `achStats`
 * stays owned-only on purpose — a badge is for building a library and
 * `sharedJoined` is the separate axis that credits joining one. This is only
 * about whether the strip is on the page.
 *
 * Checked two ways: the harm is measured over a seeded corpus of accounts run
 * through the app's own achievement and streak arithmetic, scored for how often
 * the hero actually has something to say that the old gate then hid; and the
 * page is checked by shape, enumerating every gated section so the next one
 * added inherits the rule rather than the defect.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ACHIEVEMENTS,
  isUnlocked,
  unlockedCount,
  type AchievementStats,
} from "../lib/achievements";
import { xpFromCards } from "../lib/gamification";
import { ratedCardsByPack, flattenCards, type QueuePack, type QueueProgress } from "../lib/review-queue";
import { streakFromDays, localDateKey } from "../lib/dates";
import { src, guardsAt } from "./source-scan";
import { withoutComments } from "./strip-comments";

const DASH = withoutComments(src("app/dashboard/page.tsx"));

// ── The harm ───────────────────────────────────────────────────────────────

/**
 * Seeded so a failing account is reproducible from its index alone.
 *
 * Warmed up before the first draw, and not as a superstition: a bare LCG's
 * first output is very nearly a linear function of its seed, so seeding it with
 * 0…239 and reading one number each gave 240 values inside a span of 0.1 — a
 * corpus where the very first branch below went the same way every time. The
 * discarded draws are what decorrelate consecutive seeds.
 */
function lcg(seed: number): () => number {
  let s = (seed ^ 0x5bf03635) >>> 0;
  const next = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
  for (let i = 0; i < 12; i++) next();
  return next;
}

type Account = {
  /** Packs this student made. Empty for the student this rule is about. */
  owned: QueuePack[];
  /** Packs somebody shared with them. */
  shared: QueuePack[];
  /** `card_progress` rows, across both. */
  progress: QueueProgress[];
  /** Days with a `study_sessions` row, newest first from today. */
  days: string[];
};

const DAY_MS = 86_400_000;

/**
 * Accounts across the whole owned/shared spread, with study histories long
 * enough for the streak badges to matter.
 *
 * A generator that only ever made packs would never produce the student this
 * file exists for, and one that only ever joined them would let "draw both
 * panels always" pass as the fix. So roughly a third own nothing, a third join
 * nothing, and the rest hold both. Streaks reach past 30 days because three of
 * the fourteen badges sit at 3, 7, 30 and 100 consecutive days and a corpus of
 * two-day histories would light none of them.
 */
function corpus(count = 240): Account[] {
  const out: Account[] = [];
  for (let seed = 0; seed < count; seed++) {
    const rand = lcg(seed);
    const pick = (n: number) => Math.floor(rand() * n);

    const deck = (id: number): QueuePack => ({
      id,
      title: `pack ${id}`,
      flashcards: Array.from({ length: pick(40) }, (_, i) => ({
        question: `q${id}.${i}`,
        answer: `a${id}.${i}`,
      })),
    });

    // Four kinds of account: joined-only (the student this file is about),
    // built-only, both, and neither — the last so that *hiding* the panels is a
    // case the corpus contains too, and "draw them always" cannot pass as a fix.
    const roll = rand();
    const joinsOnly = roll < 0.3;
    const buildsOnly = roll >= 0.3 && roll < 0.6;
    const empty = roll >= 0.9;
    const ownedCount = joinsOnly || empty ? 0 : 1 + pick(6);
    const sharedCount = buildsOnly || empty ? 0 : 1 + pick(4);

    const owned = Array.from({ length: ownedCount }, (_, i) => deck(100 + i));
    const shared = Array.from({ length: sharedCount }, (_, i) => deck(500 + i));

    const progress: QueueProgress[] = [];
    for (const pack of [...owned, ...shared]) {
      (pack.flashcards as unknown[]).forEach((_, i) => {
        if (rand() >= 0.45) return;
        progress.push({
          pack_id: pack.id,
          card_index: i,
          review_count: 1 + pick(6),
          next_review: null,
          ease: rand() < 0.5 ? "easy" : rand() < 0.5 ? "medium" : "hard",
        });
      });
    }

    // A run of consecutive days ending today (or ending two days ago, so some
    // accounts have history and no current streak). The long tail is not
    // decoration: the streak ladder's top rung is 100 consecutive days, and a
    // corpus that never reached it would leave that badge — one of the three a
    // student can hold without owning a pack — untested.
    const run = rand() < 0.25 ? 90 + pick(120) : pick(40);
    const offset = rand() < 0.8 ? 0 : 2;
    const days = Array.from({ length: run }, (_, i) =>
      localDateKey(new Date(Date.now() - (i + offset) * DAY_MS)));

    out.push({ owned, shared, progress, days });
  }
  return out;
}

const ACCOUNTS = corpus();

/** `achStats` exactly as app/dashboard/page.tsx builds it. */
function statsFor(a: Account): AchievementStats {
  const totalCards = a.owned.reduce((n, p) => n + (p.flashcards as unknown[]).length, 0);
  return {
    packs: a.owned.length,
    totalCards,
    mastered: flattenCards(ratedCardsByPack(a.owned, a.progress, "easy")).length,
    streak: streakFromDays(a.days),
    xp: xpFromCards(totalCards),
    sharedJoined: a.shared.length,
  };
}

/** What the page decides about one account: what it says, and what it shows. */
function screen(a: Account) {
  const stats = statsFor(a);
  return {
    stats,
    /** The hero's own gate, and so the condition every figure below is stated under. */
    heroDrawn: a.owned.length + a.shared.length > 0,
    /** What the hero's strip prints, and the streak beside it. */
    badgesStated: unlockedCount(stats),
    streakStated: stats.streak,
    /** The two panels, under the gate they used to carry. */
    detailShownBefore: a.owned.length > 0,
    /** …and under the hero's. */
    detailShownAfter: a.owned.length + a.shared.length > 0,
  };
}

const SCREENS = ACCOUNTS.map(screen);

test("the corpus contains the student this rule is about", () => {
  // Without these shapes every assertion below is vacuously true and the file
  // would pass over the broken gate. So the generator is scored, not trusted.
  const sharedOnly = SCREENS.filter((s) => s.heroDrawn && !s.detailShownBefore);
  assert.ok(sharedOnly.length >= ACCOUNTS.length / 8,
    `only ${sharedOnly.length} of ${ACCOUNTS.length} accounts study a library they did not build`);

  assert.ok(sharedOnly.filter((s) => s.badgesStated > 0).length >= sharedOnly.length / 3,
    "no shared-only account in the corpus has a badge the hero would print");
  assert.ok(sharedOnly.filter((s) => s.streakStated > 0).length >= sharedOnly.length / 3,
    "no shared-only account in the corpus has a streak the hero would print");

  // The honest half, so "draw both panels unconditionally" cannot pass: owners,
  // and students with no library at all.
  assert.ok(SCREENS.filter((s) => s.detailShownBefore).length >= ACCOUNTS.length / 3,
    "the corpus has almost nobody who built their own library");
  assert.ok(SCREENS.some((s) => !s.heroDrawn),
    "the corpus has nobody with an empty library, so hiding the panels is never tested");

  // And the ladder is actually climbed, or the streak badges prove nothing.
  assert.ok(SCREENS.some((s) => s.stats.streak >= 30),
    "no corpus account reaches the 30-day streak badge");
});

test("a badge the hero counts does not require a pack the student made", () => {
  // The premise the old gate rested on, stated over the achievement set rather
  // than over three hand-picked ids: if every badge needed an owned pack, then
  // `packs.length === 0` would imply a tally of zero and hiding the strip would
  // cost nothing. It does not — and the ones that escape are the collaboration
  // badge and the streak ladder, which is the entire study life of a student
  // working out of somebody else's decks.
  const reachable = ACHIEVEMENTS.filter((a) =>
    isUnlocked(a, { packs: 0, totalCards: 0, mastered: 0, streak: 365, xp: 0, sharedJoined: 50 }));
  assert.ok(reachable.length > 0,
    "no achievement is reachable without an owned pack, which would make the old gate harmless");
  // Not a lucky one-off: the corpus reaches them by ordinary study.
  for (const a of reachable) {
    assert.ok(SCREENS.some((s) => !s.detailShownBefore && isUnlocked(a, s.stats)),
      `no shared-only corpus account ever unlocks ${a.id}, so the corpus cannot see it hidden`);
  }

  // Stronger than "some badge happens to be reachable", and the reason the old
  // gate could never have followed from the strip's own content: the two things
  // a student with no library of their own can actually do — join somebody's
  // pack, and study every day — each move the tally on their own. Were neither
  // an axis, the tally really would be a function of the owned library and
  // hiding the strip would cost that student nothing.
  const floor: AchievementStats =
    { packs: 0, totalCards: 0, mastered: 0, streak: 0, xp: 0, sharedJoined: 0 };
  for (const axis of ["sharedJoined", "streak"] as const) {
    assert.ok(unlockedCount({ ...floor, [axis]: 365 }) > unlockedCount(floor),
      `nothing in the badge tally responds to ${axis} on its own`);
  }
});

test("the old gate hid a panel the hero was still putting a number on", () => {
  // The harm, counted. For every account the hero draws, the badge tally and
  // the streak are on the page; the panels that detail them were on a narrower
  // condition, so the difference is figures stated with nowhere to check them.
  let stranded = 0;
  for (const [i, s] of SCREENS.entries()) {
    if (!s.heroDrawn) {
      assert.equal(s.detailShownAfter, false,
        `account ${i}: a panel is drawn for a student with no library at all`);
      continue;
    }
    assert.equal(s.detailShownAfter, true,
      `account ${i}: the hero states figures the panels below still withhold`);
    if (!s.detailShownBefore && (s.badgesStated > 0 || s.streakStated > 0)) stranded++;
  }
  assert.ok(stranded >= ACCOUNTS.length / 10,
    `only ${stranded} of ${ACCOUNTS.length} accounts were stated a figure and denied its panel`);
});

test("the fix does not change which badges are lit or how long the streak is", () => {
  // The gate is about visibility. If moving it had also moved `achStats` onto
  // the shared library, joining a big deck would unlock "1,000 cards" — so the
  // arithmetic is pinned against the shared packs it now renders beside.
  let sharedMasteryExcluded = 0;
  for (const [i, a] of ACCOUNTS.entries()) {
    const stats = statsFor(a);
    const ownedCards = a.owned.reduce((n, p) => n + (p.flashcards as unknown[]).length, 0);
    assert.equal(stats.packs, a.owned.length, `account ${i}: a shared pack was counted as built`);
    assert.equal(stats.totalCards, ownedCards, `account ${i}: a shared card was counted as created`);
    assert.equal(stats.xp, xpFromCards(ownedCards), `account ${i}: XP moved with the shared library`);
    assert.equal(stats.mastered,
      flattenCards(ratedCardsByPack(a.owned, a.progress, "easy")).length,
      `account ${i}: mastery counted a shared pack`);
    assert.equal(stats.sharedJoined, a.shared.length, `account ${i}: the collab axis lost a pack`);
    if (flattenCards(ratedCardsByPack(a.shared, a.progress, "easy")).length > 0) sharedMasteryExcluded++;
  }
  // The exclusions above are only worth asserting if there was something to
  // exclude: cards actually rated Easy inside a shared pack.
  assert.ok(sharedMasteryExcluded >= ACCOUNTS.length / 4,
    `only ${sharedMasteryExcluded} of ${ACCOUNTS.length} accounts have a mastered card in a shared pack`);
  // And that separation is load-bearing: somewhere in the corpus a shared
  // library would have changed the tally had it been counted.
  assert.ok(ACCOUNTS.some((a) => {
    const s = statsFor(a);
    const both = { ...s, packs: a.owned.length + a.shared.length };
    return unlockedCount(both) !== unlockedCount(s);
  }), "counting shared packs as built never changes a badge, so the separation is untested");
});

// ── The page ───────────────────────────────────────────────────────────────

/**
 * Every top-level section of the dashboard's `<main>`, by its gate.
 *
 * `{!loading && …}` is how this page decides whether a section is on the screen
 * at all, which makes it the enumerable form of "a panel". The closure guard
 * below holds the table to that: a section added without a row here fails
 * rather than quietly picking whichever gate was nearest.
 */
const SECTIONS: [gate: string, library: "studyPacks" | "packs", why: string][] = [
  ["{!loading && studyPacks.length > 0 && (",
    "studyPacks", "the hero, whose every figure is counted across shared packs"],
  ["{!loading && studyPacks.length === 0 && (",
    "studyPacks", "the empty state, the hero's exact complement"],
  // Moved off `packs` after this row first pinned it there. "No packs match"
  // is a claim about the library and it was gated on half of one, so it was
  // printed over a Shared-with-me grid still listing the pack it named — see
  // tests/dashboard-search-reaches-the-whole-library.test.ts, which owns the
  // rest of that rule. What is left here is the part this file is about: the
  // sentence asks the hero's question about whether there is a library at all.
  ["{!loading && studyPacks.length > 0 && sortedFiltered.length === 0 && sharedFiltered.length === 0 && (",
    "studyPacks", "the no-results line, which speaks for every grid the search box feeds"],
  // The way out of an app's browser, under the hero on a day with nothing due
  // (tests/dashboard-return.test.ts owns when). It hands the student back to
  // the day the hero has just named, and that day is counted across shared
  // packs like every other figure in the hero.
  ["{!loading && studyPacks.length > 0 && totalDue === 0 && (",
    "studyPacks", "the all-clear way back, which follows the hero it sits under"],
];

test("every gated section of the dashboard asks about the library it is about", () => {
  const gates = [...DASH.matchAll(/\{!loading && [^\n]*?&& \(/g)].map((m) => m[0]);
  assert.ok(gates.length >= SECTIONS.length,
    `only ${gates.length} gated sections found — the scan stopped finding them`);

  const counts = new Map<string, number>();
  for (const gate of gates) counts.set(gate, (counts.get(gate) ?? 0) + 1);

  for (const gate of counts.keys()) {
    const row = SECTIONS.find(([g]) => g === gate);
    assert.ok(row, `the dashboard gates a section on ${gate}, which no rule in this file covers`);
    assert.ok(gate.includes(`${row[1]}.length`),
      `${row[2]} is gated on the wrong library — expected ${row[1]}`);
  }

  // The achievements strip and the calendar are two of the sections on the
  // hero's gate, so that row has to cover more than the hero alone. Counted
  // rather than merely present: at three, moving either one back to
  // `packs.length` fails here even though the string still occurs.
  assert.equal(counts.get(SECTIONS[0][0]), 3,
    "the sections drawn for a student's whole study library are no longer the hero, the achievements strip and the calendar");

  for (const [gate, , why] of SECTIONS) {
    assert.ok(counts.has(gate), `nothing on the dashboard is gated on ${gate} any more — ${why}`);
  }
});

test("the panel detailing a figure is drawn wherever the hero states it", () => {
  // By where the figure and its detail actually sit, not by counting strings:
  // the tally lives inside the hero and the row of badge tiles below it must be
  // reachable under no stricter a condition.
  for (const [figure, detail, what] of [
    ["${achUnlocked}/${ACHIEVEMENTS.length}", "ACHIEVEMENTS.map(", "the badge tally and the strip that names the badges"],
    ["dashboard.dayUnit", "<StudyHeatmap studiedDates={studiedDates} />", "the streak and the calendar that draws it"],
  ] as const) {
    const stated = DASH.indexOf(figure);
    assert.notEqual(stated, -1, `the hero no longer states ${what.split(" and ")[0]}`);
    const shown = DASH.indexOf(detail);
    assert.notEqual(shown, -1, `${what.split(" and ")[1]} moved or vanished`);

    const statedUnder = guardsAt(DASH, stated);
    const shownUnder = guardsAt(DASH, shown);
    assert.ok(shownUnder.some((g) => /studyPacks\.length > 0/.test(g)),
      `${what}: the detail is not drawn for the student the figure is stated to — guards were ${JSON.stringify(shownUnder)}`);
    assert.ok(statedUnder.some((g) => /studyPacks\.length > 0/.test(g)),
      `${what}: the figure is no longer stated under the hero's gate — guards were ${JSON.stringify(statedUnder)}`);
    assert.ok(!shownUnder.some((g) => /\bpacks\.length > 0/.test(g)),
      `${what}: the detail is back behind "did this student make a pack" — guards were ${JSON.stringify(shownUnder)}`);
  }
});
