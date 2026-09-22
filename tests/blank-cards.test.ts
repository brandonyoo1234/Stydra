/**
 * A card with nothing on one side is not a card you can be asked.
 *
 * `coerceStoredCards` keeps such a card in its slot on purpose: `card_progress`
 * rows address a card by index, so closing the gap would re-point a student's
 * whole rating history by one. Everything that deals cards is expected to skip
 * it instead — the daily review, the weak spots and the due list all do. The
 * pack screen's own Study and Recall dealt the stored array straight, so a card
 * edited to nothing came up blank with three rating buttons under it, was
 * written into the spaced-repetition schedule as though it had been answered,
 * and was counted in "you reviewed all N cards". In Recall it also spent a
 * model call grading an empty question.
 *
 * The rule is derived twice over rather than listed: the overlays are whatever
 * components in the file take a deck and hand ratings back, and the functions
 * their decks come from are then run against a pack with blank cards in it. A
 * fourth overlay, or a new queue function, is caught by both halves.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { blockEnd, src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { dueCards, ratedCards, studyableCards, type QueuePack, type QueueProgress } from "../lib/review-queue";

const PAGE = withoutComments(src("app/pack/[id]/page.tsx"));

/**
 * The study overlays: components that are handed a deck and hand ratings back.
 *
 * Named by what they take, not by what they are called, so the next one is in
 * this sweep on the day it is written.
 */
function overlays(source: string): string[] {
  const names: string[] = [];
  for (const m of source.matchAll(/\bfunction (\w+)\(\{/g)) {
    const afterDestructure = blockEnd(source, m.index + m[0].length - 1);
    if (source.slice(afterDestructure).trimStart()[0] !== ":") continue;
    const open = source.indexOf("{", afterDestructure);
    const props = source.slice(open, blockEnd(source, open));
    if (/\bflashcards\s*:/.test(props) && /\bonRate\s*:/.test(props)) names.push(m[1]);
  }
  return names;
}

/** The `{…}` value of `prop` on an opening tag, braces balanced. */
function propValue(element: string, prop: string): string | null {
  const at = element.indexOf(`${prop}={`);
  if (at < 0) return null;
  const open = element.indexOf("{", at);
  return element.slice(open + 1, blockEnd(element, open) - 1);
}

/**
 * The review-queue function a deck came out of, following the one hop the
 * screen makes through state.
 *
 * Weak spots and due are snapshotted into `useState` when the button is pressed
 * so the deck can't change under a running session, so the binding the overlay
 * names is not the binding the queue filled.
 */
function deckOrigin(source: string, ident: string, seen = new Set<string>()): string | null {
  if (seen.has(ident)) return null;
  seen.add(ident);
  const direct = new RegExp(`\\b${ident} = pairsOf\\((\\w+)\\(`).exec(source);
  if (direct) return direct[1];
  const held = new RegExp(`\\[${ident}, (set\\w+)\\] = useState`).exec(source);
  if (!held) return null;
  for (const call of source.matchAll(new RegExp(`\\b${held[1]}\\(([^)]*)`, "g"))) {
    for (const named of call[1].matchAll(/\b[A-Za-z_$][\w$]*\b/g)) {
      const from = deckOrigin(source, named[0], seen);
      if (from) return from;
    }
  }
  return null;
}

/**
 * The queue functions behind every `… .length > 0 &&` block enclosing `at`.
 *
 * Containment, not proximity: the `{` has to be one the character is actually
 * inside. Conditions holding a `||` are skipped — a block that opens when
 * *either* of two decks has cards guarantees nothing about one of them.
 *
 * The gate is read down to the root of whatever it counts, so a deck held in a
 * state object — `studyDeal.pairs`, one binding for the deck and the label that
 * names it — is gated by `studyDeal.pairs.length > 0` and still answers to
 * `studyDeal`. It is the root that gets traced, so a gate counting somebody
 * else's cards is no more accepted than it was: the origin still has to be the
 * queue function the overlay's own deck came out of.
 */
function gateOrigins(source: string, at: number): Set<string> {
  const out = new Set<string>();
  for (const m of source.matchAll(/\{[^{}|]{0,120}?\b(\w+)(?:\.\w+)*\.length > 0 &&/g)) {
    if (m.index >= at || blockEnd(source, m.index) <= at) continue;
    const from = deckOrigin(source, m[1]);
    if (from) out.add(from);
  }
  return out;
}

/**
 * What is wrong with how this screen deals its decks, or null.
 *
 * A pure predicate with its own counterexamples below, because a rule that only
 * ever meets the source it was written against is a rule that can be weakened
 * without anything noticing.
 */
function deckFault(source: string): string | null {
  for (const name of overlays(source)) {
    for (const m of source.matchAll(new RegExp(`<${name}\\b`, "g"))) {
      const element = tag(source, m.index);
      const deck = propValue(element, "flashcards");
      if (deck === null) return `<${name}> is rendered without a deck`;
      const ident = /^\s*(\w+)/.exec(deck)?.[1];
      if (!ident) return `<${name}> is dealt an expression nothing in the file names`;
      const from = deckOrigin(source, ident);
      if (!from) return `<${name}> is dealt \`${ident}\`, which is not a deck the review queue built`;
      if (!gateOrigins(source, m.index).has(from)) return `<${name}> can open over an empty \`${ident}\``;
      const mode = /^\{(\w+) &&/.exec(source.slice(source.lastIndexOf("{", m.index), m.index))?.[1];
      if (mode) {
        const opener = `set${mode[0].toUpperCase()}${mode.slice(1)}(true)`;
        for (const press of source.matchAll(new RegExp(opener.replace(/[()]/g, "\\$&"), "g"))) {
          if (!gateOrigins(source, press.index).has(from)) return `a button opens <${name}> when \`${ident}\` is empty`;
        }
      }
    }
  }
  return null;
}

/** The review-queue functions this screen's study decks come from. */
function deckSources(source: string): string[] {
  const names = new Set<string>();
  for (const name of overlays(source)) {
    for (const m of source.matchAll(new RegExp(`<${name}\\b`, "g"))) {
      const deck = propValue(tag(source, m.index), "flashcards") ?? "";
      const ident = /^\s*(\w+)/.exec(deck)?.[1] ?? "";
      const from = ident && deckOrigin(source, ident);
      if (from) names.add(from);
    }
  }
  return [...names];
}

/** A synthetic pack screen, one knob per way of getting this wrong. */
function screen({
  deck = "studyPairs.map((p) => p.card)",
  binding = "const studyPairs = pairsOf(studyableCards(packRow));",
  gate = "studyPairs.length > 0 &&",
  button = "{studyPairs.length > 0 && (<button onClick={() => setStudyMode(true)}>Study</button>)}",
} = {}): string {
  return `
function Deal({ flashcards, onRate }: { flashcards: Flashcard[]; onRate: (i: number, e: Ease) => void }) {
  return null;
}
function Screen() {
  const packRow = { id: 1, title, flashcards };
  ${binding}
  return (<div>
    ${button}
    {studyMode && ${gate} (
      <Deal flashcards={${deck}} onRate={(i, e) => rateCard(i, e)} />
    )}
  </div>);
}
`;
}

const TODAY = "2026-08-13";

/** A pack a student has edited two cards down to nothing in. */
const EDITED: QueuePack = {
  id: 1,
  title: "Cell biology",
  flashcards: [
    { question: "What is ATP?", answer: "The cell's energy currency" },
    { question: "", answer: "Left over from a deleted question" },
    { question: "Where does glycolysis happen?", answer: "" },
    { question: "What is a ribosome?", answer: "Where protein is assembled" },
  ],
};

/** Rated hard and long overdue, so nothing but the blanks can be filtered out. */
const PROGRESS: Omit<QueueProgress, "pack_id">[] = [0, 1, 2, 3].map((card_index) => ({
  card_index,
  ease: "hard" as const,
  review_count: 3,
  next_review: "2026-01-01",
}));

/** How to ask each queue function for everything it has. */
const ASK: Record<string, (pack: QueuePack) => { cardIndex: number; question: string; answer: string }[]> = {
  studyableCards: (pack) => studyableCards(pack),
  ratedCards: (pack) => ratedCards(pack, PROGRESS, "hard"),
  dueCards: (pack) => dueCards(pack, PROGRESS, TODAY),
};

/**
 * The deck sources this file has no way of asking about a blank card.
 *
 * Its own test below, because the answer against today's screen is the empty
 * list either way — the check that matters is the one that fires the day
 * someone deals a deck from a fourth function, and that day is not today.
 */
function unasked(sources: readonly string[]): string[] {
  return sources.filter((name) => !(name in ASK));
}

test("the rule can tell a deck that skips blanks from one dealt the raw array", () => {
  assert.equal(deckFault(screen()), null);

  assert.match(
    deckFault(screen({ deck: "flashcards", binding: "" })) ?? "",
    /not a deck the review queue built/,
    "an overlay handed the stored array is what this whole test is about"
  );
  assert.match(
    deckFault(screen({ binding: "const studyPairs = flashcards.map((c, idx) => ({ card: c, idx }));" })) ?? "",
    /not a deck the review queue built/,
    "pairing the raw array up by hand skips nothing — it only looks like the safe shape"
  );
  assert.equal(
    deckFault(screen({
      binding: "const [studyPairs, setStudyPairs] = useState([]);\n  const snapshot = pairsOf(studyableCards(packRow));",
      button: "{snapshot.length > 0 && (<button onClick={() => { setStudyPairs([...snapshot]); setStudyMode(true); }}>Study</button>)}",
    })),
    null,
    "weak spots and due snapshot the deck into state on the press, and that is a deck from the queue"
  );
  assert.match(
    deckFault(screen({
      binding: "const [studyPairs, setStudyPairs] = useState([]);\n  const snapshot = flashcards.map((c, idx) => ({ card: c, idx }));",
      button: "{snapshot.length > 0 && (<button onClick={() => { setStudyPairs([...snapshot]); setStudyMode(true); }}>Study</button>)}",
    })) ?? "",
    /not a deck the review queue built/,
    "a snapshot only hides where the deck came from — the raw array is the raw array either side of the state"
  );
  assert.match(
    deckFault(screen({ gate: "" })) ?? "",
    /can open over an empty/,
    "a deck that filtered everything out leaves the overlay with no card to draw"
  );
  assert.equal(
    deckFault(screen({
      binding: "const [studyDeal, setStudyDeal] = useState(null);\n  const snapshot = pairsOf(studyableCards(packRow));",
      deck: "studyDeal.pairs.map((p) => p.card)",
      gate: "studyDeal.pairs.length > 0 &&",
      button: "{snapshot.length > 0 && (<button onClick={() => setStudyDeal({ pairs: [...snapshot], kind: 'all' })}>Study</button>)}",
    })),
    null,
    "a deck held in a state object beside the label that names it is still a deck from the queue"
  );
  assert.match(
    deckFault(screen({
      binding: "const [studyDeal, setStudyDeal] = useState(null);\n  const snapshot = pairsOf(studyableCards(packRow));\n  const other = flashcards.map((c, idx) => ({ card: c, idx }));",
      deck: "studyDeal.pairs.map((p) => p.card)",
      gate: "other.length > 0 &&",
      button: "{snapshot.length > 0 && (<button onClick={() => setStudyDeal({ pairs: [...snapshot], kind: 'all' })}>Study</button>)}",
    })) ?? "",
    /can open over an empty/,
    "counting a different array is not a gate on this one, however deep the deck is held"
  );
  assert.match(
    deckFault(screen({ button: "<button onClick={() => setStudyMode(true)}>Study</button>" })) ?? "",
    /a button opens .* when .* is empty/,
    "a button that opens nothing is a button the student presses twice and then stops trusting"
  );
});

test("every study overlay on the pack screen is dealt a deck the review queue built", () => {
  const found = overlays(PAGE);
  assert.ok(found.length >= 2, `expected the pack screen's study overlays, found ${found.join(", ") || "none"}`);
  assert.equal(deckFault(PAGE), null);
});

test("nothing deals a study deck without this file knowing how to ask it for one", () => {
  assert.deepEqual(
    unasked(["studyableCards", "practiceCards"]),
    ["practiceCards"],
    "a queue function nothing here can call is a deck this test silently stops covering"
  );
  assert.deepEqual(unasked(deckSources(PAGE)), []);
});

test("no deck the pack screen studies contains a card with a side missing", () => {
  const sources = deckSources(PAGE);
  assert.ok(sources.length > 0, "no study deck on the pack screen comes from the review queue");
  for (const name of sources) {
    const dealt = ASK[name](EDITED);
    assert.ok(dealt.length > 0, `${name} dealt nothing at all — this pack has two good cards in it`);
    for (const card of dealt) {
      assert.ok(card.question.trim(), `${name} deals a card with no question (slot ${card.cardIndex})`);
      assert.ok(card.answer.trim(), `${name} deals a card with no answer (slot ${card.cardIndex})`);
    }
  }
});

test("a card that survives keeps the slot its rating history is written against", () => {
  for (const name of deckSources(PAGE)) {
    const dealt = ASK[name](EDITED);
    assert.deepEqual(
      dealt.map((c) => c.cardIndex),
      [0, 3],
      `${name} closed the gap the blank cards left, so every rating after it lands on the wrong card`
    );
  }
});
