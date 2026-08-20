/**
 * A quiz is offered when there is something to write one from — not when a
 * pack happens to have loaded, and not when it happens to have a card count.
 *
 * `/api/quiz` writes every question in the app out of one string: the pack's
 * cards joined into a block of `Q: … / A: …`. So the button that starts a quiz
 * is a claim about that string, and /quiz/[id] used to draw it from something
 * else entirely — whether `pack` was non-null.
 *
 * Two packs make that wrong.
 *
 * A pack with no cards joins to `""`. `checkText` rejects an empty string, so
 * the route answers 400 before the limiter runs and nothing is charged — but
 * the student watched "Generating your quiz questions…", read an error, and
 * was handed a button relabelled "Retry" for a condition no retry can change.
 * Both links to that screen already hide themselves on an empty pack; the
 * screen at the end of both of them offered the generation anyway.
 *
 * A pack whose cards are all blank is worse, and costs money.
 * `coerceStoredCards` turns a malformed jsonb row into `{ question: "",
 * answer: "" }` rather than dropping it — deliberately, so a bad row cannot
 * renumber a deck — so a pack of junk *has* a card count, satisfies every
 * `flashcards.length > 0` guard in the app, and joins to `"Q: \nA: "`
 * repeated. That string is not empty, and `checkText` only rejects one that
 * trims away to nothing. It passes, `enforceRateLimit` writes the usage row,
 * and the model is asked to write ten questions about a page of empty
 * scaffolding. The student pays a generation for a quiz that cannot exist.
 *
 * THE RULE, and what each half of this file holds it to:
 *
 *   Ask the prompt, not the count.
 *
 * `quizSource` is the prompt — one function, so the string the request sends
 * and the string the button is a claim about cannot be two different values.
 * A card with nothing on either side is not material: it is not sent, and it
 * does not count. The tests below drive it over a seeded corpus of decks built
 * from the raw jsonb shapes `coerceStoredCards` actually has to survive, and
 * assert the iff — empty output exactly when nothing in the deck has content —
 * rather than a list of examples.
 *
 * The screen's half is lifted out of app/quiz/[id]/page.tsx rather than
 * restated: both render conditions are read with `guardsAt`, compiled, and
 * driven over the same corpus. What they must satisfy is that they *split* the
 * old condition — every state that reached the start screen before still
 * reaches a screen, and which one it is is decided by the source string. A
 * state that draws both, or neither, is the defect in a new shape.
 *
 * The money claim is measured, not assumed: `checkText` is the real one, run
 * on the real joined strings, and the corpus is asserted to contain decks it
 * accepts that hold no material at all.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { quizSource } from "../lib/quiz-source";
import { coerceStoredCards } from "../lib/pack-shape";
import { checkText, MAX_PACK_TEXT_CHARS } from "../lib/input-limits";
import { guardsAt, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE_PATH = "app/quiz/[id]/page.tsx";
const PAGE = withoutComments(src(PAGE_PATH));

/** Deterministic, so this is the same corpus of decks on every machine. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

// ---------------------------------------------------------------------------
// The corpus: decks as they arrive from the database, before coercion.
// ---------------------------------------------------------------------------

type Card = { question: string; answer: string };

/**
 * The shapes a `flashcards` jsonb cell is known to hold, each labelled by
 * whether it carries material a question could be written from.
 *
 * `blank` here means "coerces to a card with nothing on either side" — the
 * whole point being that several of these are not obviously blank at the call
 * site: `{ question: { a: 1 } }` is an object with a field in it, and a
 * whitespace question is a string with a length.
 */
const RAW: [string, () => unknown, boolean][] = [
  ["both sides", () => ({ question: word(), answer: word() }), true],
  ["question only", () => ({ question: word(), answer: "" }), true],
  ["answer only", () => ({ question: "", answer: word() }), true],
  ["quoted content", () => ({ question: `What is "${word()}"?`, answer: word() }), true],
  ["multiline answer", () => ({ question: word(), answer: `${word()}\n${word()}` }), true],
  ["empty strings", () => ({ question: "", answer: "" }), false],
  ["whitespace only", () => ({ question: "   ", answer: "\n\t " }), false],
  ["missing fields", () => ({}), false],
  ["unshowable types", () => ({ question: { a: 1 }, answer: [1, 2] }), false],
  ["null card", () => null, false],
  ["number card", () => 42, false],
  ["string card", () => "not a card", false],
];

let words = 0;
/** Distinct on every call, so a card's text can never be mistaken for another's. */
function word(): string {
  words += 1;
  return `term${words}`;
}

type Deck = {
  what: string;
  cards: Card[];
  /** How many of the deck's cards carry material. Derived from RAW, not from quizSource. */
  material: number;
};

function deck(what: string, raw: unknown, material: number): Deck {
  return { what, cards: coerceStoredCards(raw), material };
}

/**
 * Dozens of decks, weighted so the interesting shapes are common rather than
 * incidental. The discrimination guards below assert that weighting held.
 */
function corpus(): Deck[] {
  const r = rng(20260818);
  const pick = <T,>(xs: T[]): T => xs[Math.floor(r() * xs.length) % xs.length];
  const out: Deck[] = [];

  // The two ends: nothing at all, and the shapes that are not even a list.
  out.push(deck("no cards", [], 0));
  out.push(deck("null column", null, 0));
  out.push(deck("undefined column", undefined, 0));
  out.push(deck("column is an object", {}, 0));
  out.push(deck("column is a string", "junk", 0));

  const withContent = RAW.filter(([, , has]) => has);
  const withoutContent = RAW.filter(([, , has]) => !has);

  // All blank — the deck that counts, passes checkText, and is charged for.
  for (let n = 1; n <= 12; n++) {
    const raw: unknown[] = [];
    for (let i = 0; i < n; i++) raw.push(pick(withoutContent)[1]());
    out.push(deck(`${n} blank cards`, raw, 0));
  }

  // All content — the ordinary pack, which must be unaffected.
  for (let n = 1; n <= 12; n++) {
    const raw: unknown[] = [];
    for (let i = 0; i < n; i++) raw.push(pick(withContent)[1]());
    out.push(deck(`${n} full cards`, raw, n));
  }

  // Cards handed over without passing through the coercer. `displayText`
  // trims, so a coerced blank is always exactly `""` — which would leave the
  // "nothing but whitespace" half of the rule unexercised, and a card reading
  // a single space would go to the model as material on the day some other
  // screen builds a deck its own way. quizSource's contract is about what a
  // card holds, not about who built it.
  for (let n = 1; n <= 8; n++) {
    const blanks: Card[] = [];
    for (let i = 0; i < n; i++) blanks.push({ question: "   ", answer: "\n\t " });
    out.push({ what: `${n} untrimmed blank cards`, cards: blanks, material: 0 });

    const half: Card[] = [];
    let material = 0;
    for (let i = 0; i < n; i++) {
      if (i % 2 === 0) half.push({ question: " \t", answer: "  \n " });
      else { half.push({ question: word(), answer: word() }); material += 1; }
    }
    out.push({ what: `${n} cards, ${material} untrimmed`, cards: half, material });
  }

  // Mixed, in every proportion — where filtering actually changes the prompt.
  for (let i = 0; i < 40; i++) {
    const n = 2 + Math.floor(r() * 9);
    const raw: unknown[] = [];
    let material = 0;
    for (let k = 0; k < n; k++) {
      const has = r() < 0.5;
      raw.push(pick(has ? withContent : withoutContent)[1]());
      if (has) material += 1;
    }
    out.push(deck(`mixed ${material}/${n}`, raw, material));
  }

  return out;
}

let cached: Deck[] | null = null;
/** `tsx --test` compiles to CJS, so the corpus cannot be built at top level. */
function decks(): Deck[] {
  cached ??= corpus();
  return cached;
}

/** The rule, restated as a predicate over one already-coerced card. */
const hasMaterial = (c: Card) => c.question.trim() !== "" || c.answer.trim() !== "";

// ---------------------------------------------------------------------------
// Discrimination: the corpus exercises the shapes the rule is about.
// ---------------------------------------------------------------------------

test("the corpus holds decks that have cards and no material, and decks where the two agree", () => {
  const all = decks();
  assert.ok(all.length >= 60, `only ${all.length} decks — the corpus stopped generating`);

  // The defect's own shape: a card count above zero and nothing to ask about.
  // If this ever falls to zero the rest of this file degrades into a test that
  // `[]` produces `""`, which was never in doubt.
  const countsButEmpty = all.filter((d) => d.cards.length > 0 && d.material === 0);
  assert.ok(countsButEmpty.length >= 8,
    `only ${countsButEmpty.length} decks that count but hold nothing — the case that costs a generation`);

  const mixed = all.filter((d) => d.material > 0 && d.material < d.cards.length);
  assert.ok(mixed.length >= 8, `only ${mixed.length} decks mixing blank and full cards`);

  const full = all.filter((d) => d.cards.length > 0 && d.material === d.cards.length);
  assert.ok(full.length >= 12, `only ${full.length} ordinary decks — the case that must not change`);

  const none = all.filter((d) => d.cards.length === 0);
  assert.ok(none.length >= 4, `only ${none.length} decks with no cards at all`);

  // Blank-but-not-empty sides, which is the only thing that can tell a
  // trimming rule from a `!== ""` one.
  const untrimmed = all.filter((d) =>
    d.cards.some((c) => (c.question !== "" || c.answer !== "") && !hasMaterial(c)));
  assert.ok(untrimmed.length >= 8,
    `only ${untrimmed.length} decks hold a card that is whitespace rather than empty`);

  // The whole reason the count is the wrong question, counted.
  const disagree = all.filter((d) => (d.cards.length > 0) !== (quizSource(d.cards) !== ""));
  assert.ok(disagree.length >= 8,
    `the card count and the source string disagree on only ${disagree.length} decks — ` +
    `a corpus where they agree everywhere cannot tell the two rules apart`);

  // Every card's text is unique, so "this card's material reached the prompt"
  // cannot be satisfied by another card's identical text.
  const seen = new Set<string>();
  for (const d of all) {
    for (const c of d.cards) {
      for (const side of [c.question, c.answer]) {
        if (side.trim() === "") continue;
        assert.ok(!seen.has(side), `two cards in the corpus both read ${JSON.stringify(side)}`);
        seen.add(side);
      }
    }
  }
});

// ---------------------------------------------------------------------------
// quizSource: the prompt, and the only honest answer to "is there a quiz here".
// ---------------------------------------------------------------------------

test("the source is empty exactly when no card in the deck carries material", () => {
  for (const d of decks()) {
    const empty = quizSource(d.cards) === "";
    assert.equal(empty, d.material === 0,
      `${d.what}: source ${empty ? "empty" : "non-empty"} for a deck holding ${d.material} card(s) of material`);
  }
  assert.equal(quizSource(null), "", "a column that failed to read is not a quiz");
  assert.equal(quizSource(undefined), "", "a pack whose cards were never selected is not a quiz");
});

test("the source carries every card that has material, in order, and no card that has none", () => {
  for (const d of decks()) {
    const kept = d.cards.filter(hasMaterial);
    const source = quizSource(d.cards);
    const segments = source === "" ? [] : source.split("\n\n");

    assert.equal(segments.length, kept.length,
      `${d.what}: ${segments.length} segments in the prompt for ${kept.length} cards of material`);
    kept.forEach((c, i) => {
      assert.equal(segments[i], `Q: ${c.question}\nA: ${c.answer}`,
        `${d.what}: card ${i} did not reach the prompt as itself`);
    });

    // Nothing blank was sent. Every segment that reached the prompt says
    // something on at least one side, so no student pays tokens for empty
    // scaffolding — whether the blank arrived as `""` or as three spaces.
    for (const segment of segments) {
      assert.match(segment, /^Q: ([\s\S]*)\nA: ([\s\S]*)$/,
        `${d.what}: a segment of the prompt is not a card`);
      const [, q, a] = /^Q: ([\s\S]*)\nA: ([\s\S]*)$/.exec(segment)!;
      assert.ok(q.trim() !== "" || a.trim() !== "",
        `${d.what}: a card with nothing on either side was written into the prompt`);
    }
  }
});

test("dropping a blank card leaves the rest of the deck exactly as it was", () => {
  // Filtering must not reword, reorder or renumber anything — the reason
  // `coerceStoredCards` keeps blanks in the first place is that a deck's order
  // is meaningful, and this is the same promise one step later.
  for (const d of decks()) {
    const onlyFull = d.cards.filter(hasMaterial);
    assert.equal(quizSource(d.cards), quizSource(onlyFull),
      `${d.what}: the prompt changed when the blanks were removed by hand`);
  }
});

// ---------------------------------------------------------------------------
// The premise, measured with the real guard rather than believed.
// ---------------------------------------------------------------------------

test("the route's own text guard cannot tell a deck of blank cards from a real one", () => {
  const oldJoin = (cards: Card[]) =>
    cards.map((c) => `Q: ${c.question}\nA: ${c.answer}`).join("\n\n");

  let charged = 0;
  let refused = 0;
  for (const d of decks()) {
    const before = checkText(oldJoin(d.cards), MAX_PACK_TEXT_CHARS, "flashcards");
    const after = checkText(quizSource(d.cards), MAX_PACK_TEXT_CHARS, "flashcards");

    if (d.material > 0) {
      assert.equal(before, null, `${d.what}: a real deck was refused`);
      assert.equal(after, null, `${d.what}: a real deck is refused now`);
      continue;
    }
    // No material. The fix must make every one of these a refusal; before it,
    // a deck of blank cards sailed past and the limiter charged for it.
    assert.notEqual(after, null, `${d.what}: an empty prompt still reaches the model`);
    if (d.cards.length > 0 && before === null) charged += 1;
    if (d.cards.length === 0) refused += 1;
  }

  assert.ok(charged >= 8,
    `only ${charged} decks of blank cards used to pass checkText — ` +
    `if none do, the generation this unit stops was never being paid for`);
  assert.ok(refused >= 4,
    `only ${refused} empty decks used to be refused at 400 — the dead-end "Retry" case`);
});

// ---------------------------------------------------------------------------
// The screen, lifted from its own source.
// ---------------------------------------------------------------------------

/** The name the screen gives the source string. Found, not assumed. */
function binding(): string {
  const m = /\bconst\s+([A-Za-z_$][\w$]*)\s*=\s*quizSource\s*\(/.exec(PAGE);
  assert.ok(m, `${PAGE_PATH} no longer names a quizSource(...) value — ` +
    `the button and the request are free to disagree again`);
  return m[1];
}

/**
 * The condition a JSX block at `at` is drawn under.
 *
 * `guardsAt` hands back each enclosing `{ … && ( <jsx> )}` head with its JSX
 * tail still attached; the render heads are the ones that open a block, so
 * they are cut at the `(` that begins it. A ternary picking a *label* inside
 * the block is not a condition on the block and is dropped.
 */
function renderCondition(at: number, what: string): string {
  const heads = guardsAt(PAGE, at)
    .filter((g) => g.includes("(\n"))
    .map((g) => g.slice(0, g.indexOf("(\n")).replace(/&&\s*$/, "").trim())
    .filter((g) => g !== "");
  assert.ok(heads.length >= 1, `${what} is drawn unconditionally`);
  return heads.map((g) => `(${g})`).join(" && ");
}

type State = {
  loading: boolean;
  pack: object | null;
  questions: unknown[];
  generating: boolean;
  source: string;
};

/** Every identifier the lifted condition reads, property names excluded. */
function freeNames(cond: string): string[] {
  const withoutProps = cond.replace(/\.\s*[A-Za-z_$][\w$]*/g, "");
  const found = withoutProps.match(/[A-Za-z_$][\w$]*/g) ?? [];
  const literals = new Set(["true", "false", "null", "undefined", "typeof"]);
  return [...new Set(found)].filter((n) => !literals.has(n));
}

/** Compile a lifted condition into a predicate over a modelled state. */
function predicate(cond: string, name: string): (s: State) => boolean {
  const modelled = new Set(["loading", "pack", "questions", "generating", name]);
  for (const id of freeNames(cond)) {
    assert.ok(modelled.has(id),
      `the quiz screen now decides this on ${id}, which this test does not model — ` +
      `condition was ${cond}`);
  }
  const fn = new Function("loading", "pack", "questions", "generating", name,
    `return Boolean(${cond});`) as (...a: unknown[]) => boolean;
  return (s) => fn(s.loading, s.pack, s.questions, s.generating, s.source);
}

/** The states the screen can be in, crossed with every deck in the corpus. */
function states(): (State & { deck: Deck })[] {
  const r = rng(20260819);
  const out: (State & { deck: Deck })[] = [];
  for (const d of decks()) {
    const source = quizSource(d.cards);
    for (const [loading, pack, questions, generating] of [
      [false, {}, [], false],
      [true, {}, [], false],
      [false, null, [], false],
      [false, {}, [], true],
      [false, {}, [1, 2, 3], false],
      [true, null, [], true],
      [false, {}, r() < 0.5 ? [] : [1], r() < 0.5],
    ] as [boolean, object | null, unknown[], boolean][]) {
      out.push({ loading, pack, questions, generating, source, deck: d });
    }
  }
  return out;
}

test("the start screen and the empty-pack screen split the condition that used to draw one screen", () => {
  const name = binding();

  const startAt = PAGE.indexOf('t("quiz.startQuiz")');
  assert.notEqual(startAt, -1, "the quiz screen no longer offers to start a quiz");
  const emptyAt = PAGE.indexOf('t("quiz.noCards")');
  assert.notEqual(emptyAt, -1,
    "the quiz screen no longer says anything to a student whose pack holds no cards");

  const start = predicate(renderCondition(startAt, "the start screen"), name);
  const empty = predicate(renderCondition(emptyAt, "the empty-pack screen"), name);

  const offered = new Set<string>();
  const explained = new Set<string>();
  for (const s of states()) {
    const s1 = start(s);
    const s2 = empty(s);

    // Two contradictory claims on one screen is itself the defect.
    assert.ok(!(s1 && s2),
      `${s.deck.what}: the screen both offers a quiz and says there are no cards`);

    // The condition this fix splits: a loaded pack, sitting idle, with no quiz
    // in progress. Every state that reached the start screen before must still
    // reach a screen — a fix that merely hides the button leaves a student
    // staring at an empty page.
    const idle = !s.loading && s.pack !== null && s.questions.length === 0 && !s.generating;
    assert.equal(s1 || s2, idle,
      `${s.deck.what}: ${idle ? "a loaded, idle pack draws neither screen" : "a screen is drawn outside the idle state"}`);

    // And which of the two it is, is decided by the material — not the count,
    // not whether the pack loaded.
    assert.equal(s1, idle && s.source !== "",
      `${s.deck.what}: the start button is offered for ${s.source === "" ? "a pack with nothing to ask about" : "a pack that has material"}`);
    assert.equal(s2, idle && s.source === "",
      `${s.deck.what}: "no cards" is said about a pack that ${s.source === "" ? "has none" : "has material"}`);

    if (s1) offered.add(s.deck.what);
    if (s2) explained.add(s.deck.what);
  }

  // Both arms are actually reached, over many different decks, so neither
  // assertion above is vacuous.
  assert.ok(offered.size >= 20, `the start screen was drawn for only ${offered.size} decks`);
  assert.ok(explained.size >= 15, `the empty-pack screen was drawn for only ${explained.size} decks`);
});

test("the quiz request sends the value the button was a claim about", () => {
  const name = binding();

  // Only the part that is the rule: what `flashcards` is handed. Everything
  // else on that line belongs to whoever edits this screen next.
  assert.match(PAGE, new RegExp(`flashcards:\\s*${name}\\b`),
    `/quiz/[id] posts something other than ${name} as its flashcards — ` +
    `the button and the request would then be claims about different strings`);

  // And there is no second join left behind to drift away from it. The screen
  // built this string inline once; a re-introduced inline join is the defect
  // whether or not the guard above it still reads the right value.
  assert.ok(!/`Q:\s*\$\{/.test(PAGE),
    `${PAGE_PATH} builds a Q:/A: prompt inline again instead of calling quizSource`);
});

test("the guard on the generation itself is the source, not merely the pack", () => {
  const name = binding();
  const at = PAGE.indexOf("async function runStartQuiz");
  assert.notEqual(at, -1, "runStartQuiz was renamed — the paid call moved");
  const head = PAGE.slice(at, at + 600);

  // A click already in flight when the pack changes under it must not reach
  // the model: the render guard stops the button appearing, and this stops the
  // call. Named, because it is the line standing between a blank deck and a
  // charged generation.
  const bail = /if\s*\(([^)]*)\)\s*return;/.exec(head);
  assert.ok(bail, "runStartQuiz no longer refuses anything before it starts generating");
  assert.match(bail[1], new RegExp(`!\\s*${name}\\b`),
    `runStartQuiz starts a paid generation without asking whether ${name} holds anything — ` +
    `its first refusal reads ${JSON.stringify(bail[1])}`);
});
