/**
 * The dashboard's hero panel, contradicting itself in one column.
 *
 * Every figure on that panel is counted over rows the loader fetched, and both
 * of its reads can come back short: `fetchAllRows` reports `complete: false`
 * for a page that stopped and `error` for a read that never landed, and the
 * loader's own `catch` leaves the lists empty. The panel already knows this in
 * three places — the streak draws "—" rather than a zero, the goal ring stands
 * down rather than divide by a queue nobody counted, and the "{n} total" pill
 * beside the pack list does not appear until `packTotal` is a number.
 *
 * The quick-stats strip and the level block did not. They print
 * `studyPacks.length`, `libraryCards`, `libraryMastered` and
 * `xpFromCards(totalCards)` straight out of whatever arrived. So the run where
 * the library read was capped or dropped drew "Packs 0 · Mastered 0 · Total
 * cards 0" and a "🌱 Curious · 0 XP" badge with an empty bar — a demotion
 * rendered as confidently as a real one — an inch from the dash that was
 * admitting, about the same read, that nobody had counted anything. The
 * signed-in home had already arrived at the honest answer for its own copy of
 * both, in those words.
 *
 * The rule is the panel's own, applied to the figures that were left out of it:
 * a count is drawn only when the read it was counted over is known to have
 * landed in full, and stands down to a dash when it is not. Which read is not
 * one question — the two library totals come from the pack read alone, while
 * Mastered is a join of a rating row with the pack that still holds the card
 * and so needs both — so each figure is checked against the flag for its own
 * read rather than against a single "did anything fail".
 *
 * The badge count is deliberately outside the rule. `unlockedCount` reads a
 * short library as fewer achievements, and under-claiming is the direction this
 * screen has already chosen where `achStats` is built: an unlocked badge cannot
 * be taken back, so an unknown one waits for the next load. That choice is
 * pinned here too, so this rule is not later "finished" by dashing it.
 *
 * Checked two ways. The harm is measured — over a seeded corpus of libraries
 * and cut-off points, run through the app's own counting, scored for how far
 * each figure falls and how often the rung under it actually moves down. The
 * panel is then checked by shape, so the next figure added to it inherits the
 * rule rather than the defect.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { coerceStoredPacks } from "../lib/pack-shape";
import { xpFromCards, levelStanding } from "../lib/gamification";
import {
  flattenCards,
  ratedCardsByPack,
  type QueuePack,
  type QueueProgress,
} from "../lib/review-queue";
import type { Ease } from "../lib/spaced-repetition";
import { src, guardsAt, blockEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";

const DASH = withoutComments(src("app/dashboard/page.tsx"));

// ── The harm ───────────────────────────────────────────────────────────────

/** A generator, not a fixture list: seeded so a failure is reproducible. */
function lcg(seed: number): () => number {
  let s = (seed ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

type Account = {
  /** The pack read's whole answer, in the order `fetchAllRows` pages it. */
  packs: QueuePack[];
  /** The `card_progress` read's whole answer, likewise. */
  progress: QueueProgress[];
  /** How much of each read arrived. */
  packsCut: number;
  progressCut: number;
};

const EASES: Ease[] = ["easy", "medium", "hard"];

/**
 * Libraries big enough for the rung to move, and cut-off points everywhere in
 * them.
 *
 * Deck sizes reach into the hundreds because XP is ten a card and the ladder's
 * rungs are at 100/300/600/1000/1500 — a corpus of ten-card packs would never
 * demote anybody and would agree with a broken screen about everything. Cards
 * edited down to one side are in the mix, because `ratedCardsByPack` drops
 * those and `flashcards.length` does not, which is the difference between the
 * two library totals.
 */
function corpus(count = 200): Account[] {
  const out: Account[] = [];
  for (let seed = 0; seed < count; seed++) {
    const rand = lcg(seed);
    const pick = (n: number) => Math.floor(rand() * n);

    const packs: QueuePack[] = [];
    const packCount = 1 + pick(9);
    for (let p = 0; p < packCount; p++) {
      const cards = pick(60);
      packs.push({
        id: 100 + p,
        title: `pack ${p}`,
        flashcards: Array.from({ length: cards }, (_, i) => ({
          question: rand() < 0.07 ? "" : `q${p}.${i}`,
          answer: rand() < 0.07 ? "" : `a${p}.${i}`,
        })),
      });
    }

    const progress: QueueProgress[] = [];
    for (const pack of packs) {
      (pack.flashcards as unknown[]).forEach((_, i) => {
        if (rand() >= 0.5) return;
        progress.push({
          pack_id: pack.id,
          card_index: i,
          review_count: pick(9),
          next_review: null,
          ease: EASES[pick(EASES.length)],
        });
      });
    }

    out.push({
      packs,
      progress,
      packsCut: rand() < 0.15 ? 0 : 1 + pick(packs.length),
      progressCut: rand() < 0.15 ? 0 : 1 + pick(progress.length + 1),
    });
  }
  return out;
}

const ACCOUNTS = corpus();

/** `libraryCards` as the screen derives it, over whatever packs are in hand. */
function cardsIn(packs: readonly QueuePack[]): number {
  return coerceStoredPacks(packs).reduce((sum, p) => sum + p.flashcards.length, 0);
}

/** `libraryMastered`, through the one function that decides what a row is worth. */
function masteredIn(packs: readonly QueuePack[], progress: readonly QueueProgress[]): number {
  return flattenCards(ratedCardsByPack(packs, progress, "easy")).length;
}

/** The three figures and the rung, as counted over a read that stopped at `cut`. */
function figures(a: Account, packsCut: number, progressCut: number) {
  const packs = a.packs.slice(0, packsCut);
  const progress = a.progress.slice(0, progressCut);
  const cards = cardsIn(packs);
  return {
    packs: packs.length,
    cards,
    mastered: masteredIn(packs, progress),
    rung: levelStanding(xpFromCards(cards)).name,
  };
}

const WHOLE = ACCOUNTS.map((a) => figures(a, a.packs.length, a.progress.length));
const SHORT = ACCOUNTS.map((a) => figures(a, a.packsCut, a.progressCut));

test("the corpus contains the libraries this rule exists for", () => {
  // A generator that drifted into emitting only tiny libraries, or only reads
  // that happened to arrive whole, would agree with the broken screen on every
  // account and pass in silence. So each of the three figures is scored for how
  // often a prefix actually changes it, and the ladder for how often the change
  // is one a student would see.
  const moved = (key: "packs" | "cards" | "mastered") =>
    WHOLE.filter((w, i) => SHORT[i][key] !== w[key]).length;
  for (const key of ["packs", "cards", "mastered"] as const) {
    assert.ok(moved(key) >= ACCOUNTS.length / 4,
      `only ${moved(key)} of ${ACCOUNTS.length} accounts have a short read that changes ${key}`);
  }

  const demoted = WHOLE.filter((w, i) => SHORT[i].rung !== w.rung);
  assert.ok(demoted.length >= ACCOUNTS.length / 5,
    `only ${demoted.length} of ${ACCOUNTS.length} accounts change rung on a short read`);
  // And the worst of it: a read that landed nothing puts a student on the
  // bottom rung with an empty bar, which is the badge the block draws.
  assert.ok(
    WHOLE.some((w, i) => w.rung !== "Curious" && SHORT[i].rung === "Curious"),
    "no corpus account is knocked to the bottom rung by a read that came back short");

  // The honest half, so "print nothing, ever" cannot pass as a fix: accounts
  // with a library worth stating.
  assert.ok(WHOLE.filter((w) => w.cards > 0 && w.mastered > 0).length >= ACCOUNTS.length / 3,
    "the corpus has almost nothing to count even when the read succeeds");
});

test("a figure counted over a prefix understates the library it names", () => {
  // Which is what makes it dangerous rather than obviously broken. Every one of
  // these reads shorter than the truth and none of them reads longer, so the
  // number lands in the range a student would believe: a smaller library, fewer
  // cards mastered, a lower rung. Nothing on the panel marks it as a guess.
  let strictly = 0;
  for (const [i, whole] of WHOLE.entries()) {
    const short = SHORT[i];
    for (const key of ["packs", "cards", "mastered"] as const) {
      assert.ok(short[key] <= whole[key],
        `account ${i}: a prefix counted ${short[key]} ${key} against a true ${whole[key]}`);
      if (short[key] < whole[key]) strictly++;
    }
    assert.ok(levelStanding(xpFromCards(short.cards)).index <= levelStanding(xpFromCards(whole.cards)).index,
      `account ${i}: a prefix promoted the student`);
  }
  assert.ok(strictly > ACCOUNTS.length,
    `only ${strictly} figures across ${ACCOUNTS.length} accounts were understated`);
});

test("a read that landed in full still counts everything it holds", () => {
  // The rule is about knowledge, not about silence. A panel that answered every
  // read with a dash would satisfy the guards above and tell a student with a
  // hundred packs nothing at all.
  for (const [i, a] of ACCOUNTS.entries()) {
    const whole = figures(a, a.packs.length, a.progress.length);
    assert.deepEqual(whole, WHOLE[i], `account ${i}: a complete read is not stable`);
    assert.equal(whole.packs, a.packs.length, `account ${i}: a complete read lost a pack`);
  }
  assert.ok(WHOLE.some((w) => w.mastered > 0 && w.rung !== "Curious"),
    "no corpus account has both a mastered card and a rung above the bottom");
});

// ── The panel ──────────────────────────────────────────────────────────────

/** The hero panel, as one region of source: `{!loading && studyPacks…}`. */
function hero(): { text: string; at: number } {
  const at = DASH.indexOf("{!loading && studyPacks.length > 0 && (");
  assert.notEqual(at, -1, "the hero panel's gate moved or vanished");
  return { text: DASH.slice(at, blockEnd(DASH, at)), at };
}

/**
 * Every figure the panel prints, and the flag that says its read landed.
 *
 * `formatNumber` is how a number reaches a reader on this screen — the library
 * totals were the last two written in bare ASCII digits and stopped being so —
 * which makes it the enumerable form of "a figure the panel states". The
 * closure guard below holds the table to that: a figure added to the hero
 * without a row here fails, rather than quietly joining the ungated ones.
 */
const FIGURES: [argument: string, guard: RegExp, read: string][] = [
  ["streak", /\bstreak === null\b/, "the study-session read"],
  ["studyPacks.length", /\blibraryWhole\b/, "the pack read"],
  ["libraryCards", /\blibraryWhole\b/, "the pack read"],
  ["xp", /\blibraryWhole\b/, "the pack read the XP is multiplied from"],
  // Both reads: a mastered card is a rating row joined to a pack that still
  // holds the card, so either coming back short subtracts from it.
  ["libraryMastered", /\bqueueWhole\b/, "the pack read and the schedule read"],
];

test("every figure the hero states is drawn under the read it was counted from", () => {
  const { text, at } = hero();
  const printed = [...text.matchAll(/formatNumber\(locale, ([^)]*(?:\([^)]*\))?[^)]*)\)/g)];
  assert.ok(printed.length >= FIGURES.length,
    `only ${printed.length} figures found in the hero — the scan stopped finding them`);

  for (const m of printed) {
    const arg = m[1].trim();
    const row = FIGURES.find(([a]) => a === arg);
    assert.ok(row, `the hero prints ${arg}, which no rule in this file covers`);
    const guards = guardsAt(DASH, at + (m.index ?? 0));
    assert.ok(guards.some((g) => row[1].test(g)),
      `the hero states ${arg} without knowing ${row[2]} landed — guards were ${JSON.stringify(guards)}`);
  }

  // And each of them is actually reached, so a table row cannot go stale by
  // naming a figure the panel stopped printing.
  for (const [arg] of FIGURES) {
    assert.ok(printed.some((m) => m[1].trim() === arg), `the hero no longer prints ${arg}`);
  }
});

test("the strip stands down to a dash rather than to a smaller number", () => {
  const { text } = hero();
  const start = text.indexOf('t("dashboard.statPacks")');
  assert.notEqual(start, -1, "the quick-stats strip moved or vanished");
  const strip = text.slice(start, text.indexOf("]", start));

  // The whole ternary, not just the guard. A figure whose else-branch is the
  // same count is guarded in form only, and reads to a student exactly as it
  // did before.
  for (const [arg, guard] of [
    ["studyPacks.length", "libraryWhole"],
    ["libraryMastered", "queueWhole"],
    ["libraryCards", "libraryWhole"],
  ] as const) {
    const escaped = arg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    assert.match(strip,
      new RegExp(`value: ${guard} \\? formatNumber\\(locale, ${escaped}\\) : "—"`),
      `the ${arg} stat does not stand down to a dash on ${guard}`);
  }

  // The badge count is the deliberate exception — see this file's head. Pinned
  // so the rule above is not later "completed" by taking it too.
  assert.match(strip, /value: `\$\{achUnlocked\}\/\$\{ACHIEVEMENTS\.length\}`/,
    "the badge count was gated, which un-does the choice `achStats` is built on");
});

test("the flags a figure stands down on are facts the loader recorded", () => {
  // A guard is only worth the state behind it. `libraryWhole` is read off
  // `packTotal` rather than kept as a second flag, precisely so the strip and
  // the "{n} total" pill below it cannot answer differently about one read.
  assert.match(DASH, /const libraryWhole = packTotal !== null;/,
    "libraryWhole is no longer the same fact the total pill stands down on");
  assert.match(DASH,
    /setPackTotal\(packsRes\.complete && !packsRes\.error \? owned\.length : null\);/,
    "packTotal is set from something other than the pack read's own completeness");
  assert.match(DASH,
    /setQueueWhole\(packsRes\.complete && !packsRes\.error && progressRes\.complete && !progressRes\.error\);/,
    "queueWhole no longer stands for both reads");
  // And the loader's own throw has to put the flags back, or a crash partway
  // through leaves the library counted from whatever had already been written.
  assert.match(DASH, /setQueueWhole\(false\);/,
    "a throw inside the loader leaves the queue flag as it found it");
});

test("the level block is not drawn for a library nobody finished reading", () => {
  const { text } = hero();
  const rung = text.indexOf("levelName(t, level)");
  assert.notEqual(rung, -1, "the level block moved or vanished");
  const guards = guardsAt(DASH, hero().at + rung);
  assert.ok(guards.some((g) => /\blibraryWhole\b/.test(g)),
    `the rung is drawn without knowing the library was read — guards were ${JSON.stringify(guards)}`);
  // The bar's width comes off the same standing, so it cannot be left behind
  // when the badge above it goes.
  const bar = text.indexOf("${level.progress}%");
  assert.notEqual(bar, -1, "the level bar moved or vanished");
  assert.ok(guardsAt(DASH, hero().at + bar).some((g) => /\blibraryWhole\b/.test(g)),
    "the level bar is drawn under a different condition from the rung above it");
});
