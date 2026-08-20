/**
 * What a generated lecture or article is told the pack is about.
 *
 * Two prompts in this app introduce a pack out loud: the voice tutor's
 * `?mode=lecture`, which speaks it, and the deep dive, which writes an article
 * about it. Both opened by naming the first eight questions of the deck, and
 * both read the deck as an array of cards when it is an array of *slots* —
 * `coerceStoredCards` keeps a card it could not parse in its place as
 * `{ question: "", answer: "" }` rather than dropping it, deliberately, because
 * the ratings in `card_progress` address a card by index and closing the gap
 * re-points every one of them at the wrong card.
 *
 * So a deck whose first eight slots are junk asked the model to "Cover these,
 * in order: , , , , , , , " and to write an article "covering these topics: ,
 * , , , , , , " — a spoken lecture and a Pro generation, charged for, about
 * nothing, while the thirty-two cards that could have been taught sat further
 * down the same array and were never looked at. The student hears a fluent
 * lecture from general knowledge and believes it is being taught their notes,
 * which is the exact failure the tutor was fixed for once already.
 *
 * The rule this file holds:
 *
 *  - a topic list names cards, not slots: every entry is something a card
 *    actually says, in deck order, and the count is a count of topics rather
 *    than of positions read past;
 *  - a pack that names nothing gets no prompt at all. Neither screen may start
 *    a lecture or spend a generation on an empty list — it says so instead.
 *
 * The corpus below is generated from a seed, out of the raw jsonb shapes a
 * `flashcards` column can really hold, and runs through `coerceStoredCards`
 * first, so it is the deck as a screen receives it rather than a tidy array of
 * cards nobody's database contains.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { PROMPT_TOPICS, topicsFrom } from "../lib/card-context";
import { coerceStoredCards } from "../lib/pack-shape";
import { LOCALES } from "../lib/i18n";
import en from "../lib/i18n/dictionaries/en";
import si from "../lib/i18n/dictionaries/si";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import pt from "../lib/i18n/dictionaries/pt";
import de from "../lib/i18n/dictionaries/de";
import hi from "../lib/i18n/dictionaries/hi";
import zh from "../lib/i18n/dictionaries/zh";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** A deterministic corpus: the same decks on every machine and every run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * One entry of a stored `flashcards` array, and what — if anything — it names.
 *
 * `names` is the test's own model of the rule, written out by hand next to the
 * shape it describes rather than computed, so that a coercion which stopped
 * salvaging one of these would be visible here as a disagreement.
 */
type Slot = { raw: unknown; names: string | null };

/** Slots that name a topic, including the ones only just salvageable. */
const NAMING: ((n: number) => Slot)[] = [
  (n) => ({ raw: { question: `What is process ${n}?`, answer: `It is ${n}.` }, names: `What is process ${n}?` }),
  // A question the student left an answer off. It still names something to
  // teach, so it is still a topic.
  (n) => ({ raw: { question: `Half card ${n}`, answer: "" }, names: `Half card ${n}` }),
  (n) => ({ raw: { question: `Half card ${n}`, answer: { note: n } }, names: `Half card ${n}` }),
  // A model that answered with a number answered correctly; `displayText`
  // stringifies it, and a card reading "1859" is a real card.
  (n) => ({ raw: { question: 1859 + n, answer: "A date." }, names: String(1859 + n) }),
  // Padding is not content: what reaches the prompt is trimmed.
  (n) => ({ raw: { question: `   Padded ${n}\n`, answer: `A${n}` }, names: `Padded ${n}` }),
];

/** Slots that name nothing — the blanks the deck keeps for the sake of index. */
const BLANK: ((n: number) => Slot)[] = [
  () => ({ raw: null, names: null }),
  () => ({ raw: 7, names: null }),
  () => ({ raw: "a card", names: null }),
  () => ({ raw: [], names: null }),
  () => ({ raw: {}, names: null }),
  (n) => ({ raw: { question: { text: n }, answer: { text: n } }, names: null }),
  (n) => ({ raw: { question: [], answer: `Only an answer ${n}.` }, names: null }),
  (n) => ({ raw: { question: null, answer: `Only an answer ${n}.` }, names: null }),
  (n) => ({ raw: { question: "   ", answer: `Only an answer ${n}.` }, names: null }),
  () => ({ raw: { question: "", answer: "" }, names: null }),
];

type Case = { deck: unknown; named: string[]; limit: number };

/** Decks of every mix, from all-blank to all-good, at every useful limit. */
function corpus(): Case[] {
  const next = rng(20260818);
  const cases: Case[] = [];
  const limits = [0, 1, 2, 3, PROMPT_TOPICS, 20];
  for (let i = 0; i < 240; i++) {
    const length = Math.floor(next() * 26);
    // Swept rather than fixed: a deck that is 5% readable and a deck that is
    // 95% readable are different bugs, and the middle is where a filter that
    // runs after the slice still looks right.
    const goodness = next();
    const slots: Slot[] = [];
    for (let at = 0; at < length; at++) {
      const pool = next() < goodness ? NAMING : BLANK;
      slots.push(pool[Math.floor(next() * pool.length)](at));
    }
    cases.push({
      deck: slots.map((s) => s.raw),
      named: slots.map((s) => s.names).filter((s): s is string => s !== null),
      limit: limits[Math.floor(next() * limits.length)],
    });
  }
  return cases;
}

test("a topic list is what the deck names, in deck order, up to the limit", () => {
  for (const { deck, named, limit } of corpus()) {
    const cards = coerceStoredCards(deck);
    const topics = topicsFrom(cards, limit);

    // The rule, stated as the two independent halves of it: which entries, and
    // how many. `named` is the hand-written model above; the slice is the
    // limit applied to topics rather than to positions.
    assert.deepEqual(topics, named.slice(0, limit));
    assert.equal(topics.length, Math.min(limit, named.length));

    for (const topic of topics) {
      assert.notEqual(topic, "", "a blank slot is not a topic");
      assert.equal(topic, topic.trim(), "a topic reaches the prompt trimmed");
    }

    // Every topic is a card of this deck, and they arrive in the order the
    // deck holds them — a lecture teaches a pack in the order it was written.
    let at = -1;
    for (const topic of topics) {
      const found = cards.findIndex((c, i) => i > at && c.question.trim() === topic);
      assert.ok(found > at, `"${topic}" is not the next card of this deck`);
      at = found;
    }

    // The discrimination that matters: as long as the deck names anything at
    // all and there is room for it, something comes back. A filter applied
    // after the slice passes every assertion above and fails this one.
    if (named.length > 0 && limit > 0) assert.ok(topics.length > 0, "a deck that names something got no topics");
    if (named.length === 0) assert.deepEqual(topics, [], "a deck that names nothing has no topics");
  }
});

test("blanks at the front of a deck do not become the lecture", () => {
  // The shape of the bug, at the size it shipped: eight unreadable slots, then
  // the pack. Reading positions gives eight empty strings and teaches nothing.
  const deck = [
    ...Array.from({ length: PROMPT_TOPICS }, () => ({ question: { bad: true }, answer: null })),
    ...Array.from({ length: 12 }, (_, i) => ({ question: `Real topic ${i}`, answer: `Real answer ${i}` })),
  ];
  const topics = topicsFrom(coerceStoredCards(deck), PROMPT_TOPICS);
  assert.equal(topics.length, PROMPT_TOPICS);
  assert.deepEqual(topics, Array.from({ length: PROMPT_TOPICS }, (_, i) => `Real topic ${i}`));
});

test("a pack of nothing names nothing, at any size", () => {
  for (const length of [0, 1, 8, 9, 30]) {
    const deck = Array.from({ length }, () => ({ question: "", answer: "" }));
    assert.deepEqual(topicsFrom(coerceStoredCards(deck), PROMPT_TOPICS), []);
  }
  // Which is the state both screens have to refuse in, so it must be
  // reachable: a lecture is named by at least one card or it is not given.
  assert.ok(PROMPT_TOPICS > 0, "a prompt that names no cards is the bug, not the fix");
});

test("a full deck stops at the limit and keeps its order", () => {
  const deck = Array.from({ length: 40 }, (_, i) => ({ question: `Q${i}`, answer: `A${i}` }));
  const cards = coerceStoredCards(deck);
  assert.equal(topicsFrom(cards, PROMPT_TOPICS).length, PROMPT_TOPICS);
  assert.deepEqual(topicsFrom(cards, 3), ["Q0", "Q1", "Q2"]);
  assert.deepEqual(topicsFrom(cards, 1), ["Q0"]);
  assert.deepEqual(topicsFrom(cards, 0), []);
  // Interleaved, so a sort or a reverse cannot pass by accident.
  const mixed = coerceStoredCards([
    { question: "First", answer: "" }, { question: "", answer: "orphan" },
    { question: "Second", answer: "b" }, null,
    { question: "Third", answer: "c" },
  ]);
  assert.deepEqual(topicsFrom(mixed, PROMPT_TOPICS), ["First", "Second", "Third"]);
});

test("whitespace is not a name", () => {
  // Not every deck this is handed came out of `coerceStoredCards` — a card
  // being edited on the pack screen is a `Flashcard` the student is halfway
  // through typing — and a question of three spaces names nothing while being
  // perfectly truthy. What does reach a prompt reaches it without its padding.
  const cards = [
    { question: "   ", answer: "An answer." },
    { question: " \n Real topic \t ", answer: "Another." },
    { question: "\n\t", answer: "" },
  ];
  assert.deepEqual(topicsFrom(cards, PROMPT_TOPICS), ["Real topic"]);
});

/** The lecture effect in app/voice-tutor/page.tsx, comments stripped. */
function lectureEffect(): string {
  const code = withoutComments(src("app/voice-tutor/page.tsx"));
  const at = code.indexOf("packCards(pack.id).then(");
  assert.ok(at > 0, "the lecture no longer loads its pack where this guard looks");
  return code.slice(at);
}

test("the voice tutor builds its lecture from cards, and refuses a pack with none", () => {
  const effect = lectureEffect();

  const built = effect.search(/const topics = topicsFrom\(\s*content\s*,\s*PROMPT_TOPICS\s*\)/);
  assert.ok(built >= 0, "the lecture reads the deck's slots instead of asking topicsFrom");

  // The refusal, and where it sits. Ordered rather than merely present: a
  // guard after the send is a lecture already paid for.
  const guard = effect.search(/if\s*\(\s*topics\.length === 0\s*\)\s*\{[\s\S]{0,400}?setIdleKey\("voiceTutor\.lectureUnavailable"\)[\s\S]{0,200}?return;[\s\S]{0,20}?\}/);
  assert.ok(guard > built, "an empty topic list does not stop the lecture");

  const started = effect.indexOf("setActive(true)");
  const sent = effect.indexOf("sendToAI(lecturePrompt");
  assert.ok(started > guard, "the session is opened before the lecture is known to have anything to teach");
  assert.ok(sent > guard, "the lecture is sent before the topic list is checked");

  // And the prompt carries the topics themselves, not the array's toString.
  assert.match(effect, /Cover these, in order: \$\{topics\.join\(", "\)\}/);
});

test("a deep dive is written about topics, and refuses a pack with none", () => {
  const code = withoutComments(src("app/deepdive/page.tsx"));

  const built = code.search(/const topics = topicsFrom\(\s*cards\s*,\s*PROMPT_TOPICS\s*\)/);
  assert.ok(built >= 0, "the dive reads the deck's slots instead of asking topicsFrom");

  const guard = code.search(/if\s*\(\s*topics\.length === 0\s*\)\s*\{[\s\S]{0,400}?setError\(t\("deepdive\.noTopics"\)\)[\s\S]{0,200}?return false;[\s\S]{0,20}?\}/);
  assert.ok(guard > built, "an empty topic list still spends a generation");

  const posted = code.indexOf('"/api/deepdive"');
  assert.ok(posted > guard, "the request leaves before the topic list is checked");
  assert.match(code, /topics: topics\.join\(", "\)/, "the route is sent a list of topics, not an array");
});

/** The ten dictionaries, named — a locale left out is a locale nothing checks. */
const DICTS = { en, si, es, fr, pt, de, hi, zh, ja, ko };

test("the sentence a refused deep dive shows is its own sentence", () => {
  assert.deepEqual(Object.keys(DICTS).sort(), [...LOCALES].sort(), "every locale, not a list that drifted");
  for (const [locale, dict] of Object.entries(DICTS)) {
    const { noTopics, failed } = dict.deepdive;
    assert.ok(noTopics.trim().length > 0, `${locale} has nothing to say about a pack with no topics`);
    // "Please try again in a moment" is false here: no retry re-reads a deck
    // that has nothing in it. The two states are two sentences.
    assert.notEqual(noTopics, failed, `${locale} says the same thing to both failures`);
  }
});
