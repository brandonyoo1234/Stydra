/**
 * A study plan is an offer about cards, so it is only offered where there are
 * cards.
 *
 * Two halves of one rule, and the pack screen had neither.
 *
 * The screen already withholds Study and Recall on the deck dealt through
 * `isStudyable` — the app's one answer to "is there anything to ask here" — and
 * withholds the tutor and the quiz on the deck being non-empty. Three sections
 * further down it offered "Generate plan" unconditionally. `/api/study-plan` is
 * a metered model call: it counts against the student's month, it is charged
 * before it spends anything, and what comes back is kept for seven days by
 * lib/study-plan-store.ts. So a pack whose cards had all been edited to nothing
 * hid Study and hid Recall and, in the same view, sold a week of revision
 * planned around no cards at all.
 *
 * The other half is one level down. `studyPlanCards` is handed three lists and
 * filtered none of them. Two arrive filtered — `hard` and `unseen` are built by
 * lib/review-queue.ts, which drops a card with a side missing — and the third
 * is the raw stored deck, which by design does not: `coerceStoredCards` keeps a
 * blank card in its slot because `card_progress` addresses a card by index. So
 * a card edited to nothing was refused a place as an unstudied card and then
 * let straight back in as filler, and the route prints it as a numbered line
 * with nothing after the number, under the heading "most in need of work
 * first". The walk stops at `limit` either way, so the line it took was a real
 * topic that did not get planned.
 *
 * The rule is derived rather than listed. The module half is checked against a
 * declarative restatement — every studyable card of the three lists, first
 * occurrence wins, capped — which is a different construction from the single
 * early-stopping loop it is checking. The screen half never names a button or a
 * piece of state: the planner is whichever function fetches the route, its
 * handler is whatever `useSingleFlight` wrapped it in, and the deck is whatever
 * binding holds `pairsOf(studyableCards(…))`. Rename any of the three and this
 * still asks the same question.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { block, closeParen, guardsAt, src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { STUDY_PLAN_CARDS, studyPlanCards } from "../lib/card-context";
import {
  isStudyable,
  ratedCards,
  studyableCards,
  unseenCards,
  type QueuePack,
  type QueueProgress,
} from "../lib/review-queue";
import { coerceStoredCards, type Flashcard } from "../lib/pack-shape";
import { EASES, type Ease } from "../lib/spaced-repetition";

const PAGE = withoutComments(src("app/pack/[id]/page.tsx"));
const ROUTE_SRC = withoutComments(src("app/api/study-plan/route.ts"));

/** The path the paid call goes to. The one string this file has to name. */
const ROUTE = "/api/study-plan";

/* ------------------------------------------------------------- the rule */

const keyOf = (c: Flashcard) => `${c.question}\u0000${c.answer}`;
const strip = (c: Flashcard): Flashcard => ({ question: c.question, answer: c.answer });

/**
 * What a plan's card list is, said as a rule rather than as a walk.
 *
 * Every studyable card of the three lists in priority order, one entry per
 * distinct card with the earliest occurrence winning, capped at `limit`.
 * Written filter-then-dedupe-then-slice on purpose: the implementation is one
 * loop that stops early, so agreeing here is two constructions agreeing rather
 * than one transcribed twice.
 */
function planRule(
  hard: readonly Flashcard[],
  unseen: readonly Flashcard[],
  deck: readonly Flashcard[],
  limit: number,
): Flashcard[] {
  const byKey = new Map<string, Flashcard>();
  for (const card of [...hard, ...unseen, ...deck]) {
    if (!isStudyable(card)) continue;
    const only = strip(card);
    if (!byKey.has(keyOf(only))) byKey.set(keyOf(only), only);
  }
  return [...byKey.values()].slice(0, Math.max(0, limit));
}

/** The same selection with the studyable question never asked — what shipped. */
function planUnfiltered(
  hard: readonly Flashcard[],
  unseen: readonly Flashcard[],
  deck: readonly Flashcard[],
  limit: number,
): Flashcard[] {
  const byKey = new Map<string, Flashcard>();
  for (const card of [...hard, ...unseen, ...deck]) {
    const only = strip(card);
    if (!byKey.has(keyOf(only))) byKey.set(keyOf(only), only);
  }
  return [...byKey.values()].slice(0, Math.max(0, limit));
}

/* ----------------------------------------------------------- the corpus */

/** Deterministic, so a failure is the same failure tomorrow. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The shapes a stored card can actually have, as jsonb rather than as cards.
 *
 * Which of them come out studyable is measured by running the real
 * `coerceStoredCards` and the real `isStudyable` over them, not declared here.
 * A change to either coercion shows up below as a corpus that has stopped
 * discriminating, rather than as a test that quietly agrees with itself.
 */
const FULL_SHAPES: ((tag: string) => unknown)[] = [
  (tag) => ({ question: `What is ${tag}?`, answer: `${tag} is the whole answer.` }),
  (tag) => ({ question: `In what year did ${tag} happen?`, answer: 1859 }),
  (tag) => ({ question: `  ${tag} padded  `, answer: `  answered ${tag}  ` }),
];

/** Half a card: one side survives coercion and the other does not. */
const HALF_SHAPES: ((tag: string) => unknown)[] = [
  (tag) => ({ question: `Cleared answer for ${tag}`, answer: "" }),
  (tag) => ({ question: "", answer: `Cleared question for ${tag}` }),
  (tag) => ({ question: `Unrenderable answer for ${tag}`, answer: { a: tag } }),
  (tag) => ({ question: [tag], answer: `Unrenderable question for ${tag}` }),
  (tag) => ({ question: `Null answer for ${tag}`, answer: null }),
  (tag) => ({ question: `   `, answer: `Whitespace question for ${tag}` }),
];

/** Nothing on either side once coerced. These all collapse to one key. */
const BLANK_SHAPES: ((tag: string) => unknown)[] = [
  () => ({ question: "", answer: "" }),
  () => ({ question: "   ", answer: "\n\t " }),
  (tag) => ({ question: { a: tag }, answer: [tag] }),
  () => null,
  (tag) => `not a card at all: ${tag}`,
  () => 7,
];

const NOTHING_SHAPES = [...HALF_SHAPES, ...BLANK_SHAPES];

type Row = Omit<QueueProgress, "pack_id">;

type Case = {
  name: string;
  pack: QueuePack;
  progress: Row[];
  /** The deck as every screen reads it: slots kept, blanks and all. */
  deck: Flashcard[];
  studyable: Flashcard[];
  hard: Flashcard[];
  unseen: Flashcard[];
  plan: Flashcard[];
  before: Flashcard[];
};

let CACHE: Case[] | null = null;

/**
 * Packs a student can actually be looking at, six flavours deep.
 *
 * Memoised behind a function rather than built at module scope: `tsx --test`
 * compiles this to CJS, and a corpus that costs anything to build is better not
 * built twice.
 */
function cases(): Case[] {
  if (CACHE) return CACHE;
  const rng = mulberry32(0x51_7d_1a);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)];
  const built: Case[] = [];

  for (let d = 0; d < 72; d++) {
    const flavour = d % 6;
    const tag = (i: number) => `d${d}c${i}`;
    let flashcards: unknown = [];
    const rows: Row[] = [];
    const row = (i: number, ease: Ease): Row => ({
      card_index: i,
      review_count: 1 + Math.floor(rng() * 5),
      next_review: "2026-08-25",
      ease,
    });
    let name = "";

    if (flavour === 0) {
      name = "cards in every slot and nothing to study in any of them";
      const len = 3 + Math.floor(rng() * 7);
      flashcards = Array.from({ length: len }, (_, i) => pick(NOTHING_SHAPES)(tag(i)));
      for (let i = 0; i < len; i++) if (rng() < 0.4) rows.push(row(i, pick(EASES)));
    } else if (flavour === 1) {
      name = "a fresh pack, every card whole and none of them seen";
      const len = 2 + Math.floor(rng() * 9);
      flashcards = Array.from({ length: len }, (_, i) => pick(FULL_SHAPES)(tag(i)));
    } else if (flavour === 2) {
      name = "a deck part edited away, part studied";
      const len = 4 + Math.floor(rng() * 9);
      flashcards = Array.from({ length: len }, (_, i) =>
        rng() < 0.55 ? pick(FULL_SHAPES)(tag(i)) : pick(NOTHING_SHAPES)(tag(i)),
      );
      for (let i = 0; i < len; i++) {
        if (rng() < 0.5) rows.push(row(i, pick(EASES)));
        if (rng() < 0.15) rows.push(row(i, pick(EASES)));
      }
    } else if (flavour === 3) {
      name = "a pack with no deck at all";
      flashcards = rng() < 0.5 ? [] : rng() < 0.5 ? null : "not a deck";
    } else if (flavour === 4) {
      // The case the fix is about: nothing is hard and nothing is unseen, so
      // the plan is filled from the deck, and the deck has blanks near the top.
      name = "every card rated, blanks sitting inside the first twelve";
      const len = 14;
      const blanks = new Set<number>();
      while (blanks.size < 3) blanks.add(Math.floor(rng() * 8));
      flashcards = Array.from({ length: len }, (_, i) =>
        blanks.has(i) ? pick(HALF_SHAPES)(tag(i)) : pick(FULL_SHAPES)(tag(i)),
      );
      for (let i = 0; i < len; i++) rows.push(row(i, rng() < 0.5 ? "medium" : "easy"));
    } else {
      name = "a deck longer than a plan, mixed and mostly studied";
      const len = 16 + Math.floor(rng() * 5);
      flashcards = Array.from({ length: len }, (_, i) =>
        rng() < 0.7 ? pick(FULL_SHAPES)(tag(i)) : pick(NOTHING_SHAPES)(tag(i)),
      );
      for (let i = 0; i < len; i++) {
        if (rng() < 0.65) rows.push(row(i, pick(EASES)));
        if (rng() < 0.2) rows.push(row(i, pick(EASES)));
      }
    }

    const pack: QueuePack = { id: 1000 + d, title: `Pack ${d}`, flashcards };
    const deck = coerceStoredCards(flashcards);
    const hard = ratedCards(pack, rows, "hard").map(strip);
    const unseen = unseenCards(pack, rows).map(strip);
    built.push({
      name: `#${d} ${name}`,
      pack,
      progress: rows,
      deck,
      studyable: studyableCards(pack).map(strip),
      hard,
      unseen,
      plan: studyPlanCards(hard, unseen, deck, STUDY_PLAN_CARDS),
      before: planUnfiltered(hard, unseen, deck, STUDY_PLAN_CARDS),
    });
  }

  CACHE = built;
  return built;
}

/* ----------------------------------------------------------- the screen */

/** The innermost function in `source` that spends a study-plan generation. */
function planner(source: string): { name: string; body: string } | null {
  let best: { name: string; body: string } | null = null;
  for (const m of source.matchAll(/(?:async\s+)?function (\w+)\s*\(/g)) {
    const open = source.indexOf("{", closeParen(source, m.index + m[0].length - 1));
    if (open < 0) continue;
    const body = block(source, open);
    if (!body.includes(ROUTE)) continue;
    if (!best || body.length < best.body.length) best = { name: m[1], body };
  }
  return best;
}

/**
 * Why this screen would offer a plan on a pack there is nothing to plan
 * around, or null if it would not.
 *
 * Nothing here is named but the route. The deck is whichever binding is built
 * from `studyableCards`, the planner is whichever function reaches the route,
 * and the buttons are whichever ones call what `useSingleFlight` made of it.
 * Hand this comment-free source: a commented-out branch is text like any other
 * to a brace walk, and a comment above the fix is exactly the shape that would
 * answer for the code it explains.
 */
function planFault(source: string): string | null {
  const bound = source.match(/const (\w+) = pairsOf\(studyableCards\(/);
  if (!bound) return "no binding on this screen holds the deck dealt through isStudyable";
  const deck = bound[1];
  const offered = new RegExp(`\\b${deck}\\.length\\s*(?:>\\s*0|!==?\\s*0)`);
  const withheld = new RegExp(`\\b${deck}\\.length\\s*===?\\s*0|!\\s*${deck}\\.length\\b`);

  const spender = planner(source);
  if (!spender) return `nothing in this file reaches ${ROUTE}`;
  const stops = spender.body.search(withheld);
  const spends = spender.body.indexOf(ROUTE);
  if (stops < 0 || stops > spends) {
    return `${spender.name} spends a generation without first asking whether ${deck} holds anything`;
  }

  const wrapped = source.match(new RegExp(`const (\\w+) = useSingleFlight\\(${spender.name}\\)`));
  const handler = wrapped ? wrapped[1] : spender.name;
  const marker = `onClick={${handler}}`;
  let buttons = 0;
  for (let at = source.indexOf(marker); at >= 0; at = source.indexOf(marker, at + 1)) {
    buttons++;
    if (!guardsAt(source, at).some((g) => offered.test(g))) {
      return `a button calling ${handler} is drawn without ${deck} being asked whether it holds anything`;
    }
  }
  if (buttons === 0) return `no button on this screen calls ${handler}`;
  return null;
}

/* --------------------------------------------- screens that are not ours */

const GUARDED_GEN = `      {studyPairs.length > 0 && !studyPlan && !generatingPlan && (
        <button onClick={generateStudyPlan}>Generate</button>
      )}`;
const GUARDED_REGEN = `      {studyPairs.length > 0 && (
        <button onClick={generateStudyPlan}>Regenerate</button>
      )}`;

/** A pack screen in miniature, with only the parts of it this rule is about. */
function screen(o: {
  bind?: string;
  before?: string;
  after?: string;
  gen?: string;
  regen?: string;
}): string {
  const bind = o.bind ?? "  const studyPairs = pairsOf(studyableCards(packRow));";
  const before = o.before ?? "    if (!examDate || studyPairs.length === 0) return;";
  return `function PackScreen({ id }: { id: string }) {
  const packRow = usePack(id);
${bind}
  const generateStudyPlan = useSingleFlight(runGenerateStudyPlan);

  async function runGenerateStudyPlan() {
${before}
    const res = await fetchWithDeadline("${ROUTE}", {
      method: "POST",
      body: JSON.stringify({
        flashcards: studyPlanCards(hardCardPairs.map((p) => p.card), unseenCards(packRow, cardProgress), flashcards, STUDY_PLAN_CARDS),
      }),
    });
${o.after ?? ""}
    setStudyPlan(await res.text());
  }

  return (
    <div>
${o.gen ?? GUARDED_GEN}
${o.regen ?? GUARDED_REGEN}
    </div>
  );
}`;
}

/* ------------------------------------------------------------- the tests */

test("the corpus holds the packs this rule is about", () => {
  const all = cases();
  const counting = (label: string, n: number, want: number) =>
    assert.ok(n >= want, `only ${n} of ${all.length} decks are ${label}; wanted ${want}`);

  assert.ok(all.length >= 60, `only ${all.length} decks`);
  counting("empty packs", all.filter((c) => c.deck.length === 0).length, 4);
  counting(
    "full of slots with nothing studyable in any of them",
    all.filter((c) => c.deck.length > 0 && c.studyable.length === 0).length,
    8,
  );
  counting(
    "part studyable",
    all.filter((c) => c.studyable.length > 0 && c.studyable.length < c.deck.length).length,
    8,
  );
  counting(
    "studyable all the way through",
    all.filter((c) => c.deck.length > 0 && c.studyable.length === c.deck.length).length,
    12,
  );
  counting(
    "holding a card with exactly one side left",
    all.filter((c) => c.deck.some((k) => !!k.question !== !!k.answer)).length,
    8,
  );
  counting("longer than a plan", all.filter((c) => c.deck.length > STUDY_PLAN_CARDS).length, 8);
  counting("holding a card rated hard", all.filter((c) => c.hard.length > 0).length, 8);
  counting("holding a card never studied", all.filter((c) => c.unseen.length > 0).length, 8);

  // The premise. Without decks where the old walk really did plan around a
  // blank, every claim below about the fix is true of code that never ran.
  counting(
    "decks the old walk planned a blank card into",
    all.filter((c) => c.before.some((k) => !isStudyable(k))).length,
    8,
  );

  // Two cards with the same text are one card to the dedupe, so a corpus that
  // repeated itself would make `plan.length` say less than it looks like it says.
  for (const c of all) {
    const keys = new Set(c.studyable.map(keyOf));
    assert.equal(keys.size, c.studyable.length, `${c.name} repeats a studyable card`);
  }
});

test("a plan is the studyable cards of the three lists, in order, capped", () => {
  for (const c of cases()) {
    for (const limit of [-1, 0, 1, 3, STUDY_PLAN_CARDS, 100]) {
      assert.deepEqual(
        studyPlanCards(c.hard, c.unseen, c.deck, limit),
        planRule(c.hard, c.unseen, c.deck, limit),
        `${c.name} at limit ${limit}`,
      );
    }
  }
});

test("nothing reaches a plan that a student could not be asked", () => {
  for (const c of cases()) {
    for (const card of c.plan) {
      assert.ok(
        isStudyable(card),
        `${c.name} plans around ${JSON.stringify(card)}, which has a side missing`,
      );
    }
  }
});

test("a plan has cards in it exactly when the pack has something to study", () => {
  for (const c of cases()) {
    assert.equal(
      c.plan.length > 0,
      c.studyable.length > 0,
      `${c.name}: ${c.studyable.length} studyable cards, ${c.plan.length} planned`,
    );
    assert.equal(c.plan.length, Math.min(c.studyable.length, STUDY_PLAN_CARDS), c.name);
  }
});

test("the raw deck is dealt exactly as the two lists that arrive filtered are", () => {
  for (const c of cases()) {
    for (const limit of [1, 5, STUDY_PLAN_CARDS]) {
      assert.deepEqual(
        studyPlanCards(c.hard, c.unseen, c.deck, limit),
        studyPlanCards(
          c.hard.filter(isStudyable),
          c.unseen.filter(isStudyable),
          c.deck.filter(isStudyable),
          limit,
        ),
        `${c.name} at limit ${limit}: the deck is still being trusted where the other two are not`,
      );
    }
  }
});

test("dropping the blanks costs the plan no topic it used to have", () => {
  for (const c of cases()) {
    const kept = c.before.filter(isStudyable);
    assert.deepEqual(
      c.plan.slice(0, kept.length),
      kept,
      `${c.name} lost a topic the old walk had planned`,
    );
    assert.ok(
      c.plan.length >= kept.length,
      `${c.name} plans ${c.plan.length} cards where the old walk managed ${kept.length}`,
    );
  }
});

test("the prompt prints a side of every card it is handed, and never an empty one", () => {
  const capped = ROUTE_SRC.indexOf(".slice(0, STUDY_PLAN_CARDS)");
  assert.ok(capped > 0, "the study-plan route no longer caps its card list at STUDY_PLAN_CARDS");
  const map = ROUTE_SRC.indexOf(".map(", capped);
  assert.ok(map > capped, "the study-plan route no longer prints its capped card list");
  const printer = ROUTE_SRC.slice(map, closeParen(ROUTE_SRC, ROUTE_SRC.indexOf("(", map)));
  assert.match(printer, /\+ 1/, "the plan's card list is no longer numbered");

  const named = printer.match(/\$\{(\w+)\.(\w+)\}/);
  assert.ok(named, `nothing of the form \${card.field} is printed: ${printer}`);
  const sides: Record<string, (c: Flashcard) => string> = {
    question: (c) => c.question,
    answer: (c) => c.answer,
  };
  const read = sides[named[2]];
  assert.ok(read, `the plan prompt prints \`${named[2]}\`, which is not a side of a card`);

  for (const c of cases()) {
    for (const [i, card] of c.plan.entries()) {
      assert.ok(
        read(card),
        `${c.name} would print "${i + 1}. " with nothing after the number`,
      );
    }
  }
});

test("the pack screen offers no plan on a pack with nothing to study", () => {
  assert.equal(planFault(PAGE), null);
});

test("a screen that offered one would be caught", () => {
  // The screen as it stands, in miniature. If this one is faulted the
  // counterexamples below prove nothing, because everything is faulted.
  assert.equal(planFault(screen({})), null, "the miniature of the real screen reads as broken");
  assert.equal(
    planFault(
      screen({ before: "    if (!examDate) return;\n    if (!studyPairs.length) return;" }),
    ),
    null,
    "the refusal is only recognised written one way",
  );
  assert.equal(
    planFault(
      screen({
        bind: "  const readyCards = pairsOf(studyableCards(packRow));",
        before: "    if (!examDate || readyCards.length === 0) return;",
        gen: GUARDED_GEN.replaceAll("studyPairs", "readyCards"),
        regen: GUARDED_REGEN.replaceAll("studyPairs", "readyCards"),
      }),
    ),
    null,
    "the rule is being read off the name of the binding rather than off the binding",
  );

  const broken: [string, string][] = [
    [
      "the Generate button drawn with no deck behind it",
      screen({ gen: `      {!studyPlan && !generatingPlan && (\n        <button onClick={generateStudyPlan}>Generate</button>\n      )}` }),
    ],
    [
      "the Regenerate button drawn with no deck behind it",
      screen({ regen: `      <button onClick={generateStudyPlan}>Regenerate</button>` }),
    ],
    [
      "the Generate button gated on the raw deck instead of the studyable one",
      screen({ gen: GUARDED_GEN.replace("studyPairs.length > 0", "flashcards.length > 0") }),
    ],
    [
      "the handler refusing on the exam date alone",
      screen({ before: "    if (!examDate) return;" }),
    ],
    [
      "the handler refusing only after it has already paid",
      screen({
        before: "    if (!examDate) return;",
        after: "    if (studyPairs.length === 0) return;",
      }),
    ],
    [
      "the guards left behind on a binding that was renamed",
      screen({ bind: "  const readyCards = pairsOf(studyableCards(packRow));" }),
    ],
    [
      "the screen no longer dealing its deck through isStudyable at all",
      screen({ bind: "  const studyPairs = pairsOf(coerceStoredCards(packRow.flashcards));" }),
    ],
    [
      "no button offering a plan but the handler still there to press",
      screen({ gen: "", regen: "" }),
    ],
  ];

  for (const [what, source] of broken) {
    assert.notEqual(planFault(source), null, `${what} was not caught`);
  }
});
