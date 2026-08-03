/**
 * Which cards answer the question — and the two rules that keep it that way.
 *
 * `cardsFor` exists because three prompts picked the cards they were built from
 * by position in the deck. The behavioural half of this file is its table of
 * cases; the two source-derived tests below are what stop the next prompt from
 * doing it again.
 *
 * The rule the guard derives is the route's own: a route that guards a text
 * field with `checkText` and a card array with `checkCards` is a route holding
 * a question and the material to answer it, and the material it picks has to be
 * picked by the question. Nothing is listed by name. `/api/study-plan` takes
 * cards and no `checkText` field — its prompt calls them "Sample flashcard
 * topics" and a sample is what it wants — so the derivation excludes it, and
 * would stop excluding it the day someone adds a free-text field to it.
 *
 * The second rule is narrower and sits inside the first: a route that also
 * replays a `history` is holding a conversation, and a turn of a conversation
 * is not a question. Ranked on its own words, "explain that more simply" shares
 * no term with any card, which is the no-signal case, which is the first N —
 * so a fix that stopped at the message would have been undone on most turns of
 * the feature it was for. `/api/quiz-explain` has no history and is excluded by
 * the same line.
 *
 * `app/voice-tutor` still takes the first eight card questions, deliberately:
 * "Cover these, in order" is a lecture plan, and deck order is the order.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { cardsFor, turnQuery, TUTOR_CARDS_PER_PACK } from "../lib/card-context";
import { apiRoutes, block, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

type Card = { question: string; answer: string };

/** A deck about one thing, with a single card about another buried in it. */
function deck(size: number, needleAt: number, needle: Card): Card[] {
  const cards: Card[] = [];
  for (let i = 0; i < size; i++) {
    cards.push(
      i === needleAt
        ? needle
        : { question: `What is stage ${i} of mitosis?`, answer: `Stage ${i} divides the cell.` },
    );
  }
  return cards;
}

test("the card the question is about is chosen, wherever it sits", () => {
  const needle = {
    question: "What does the enzyme rubisco catalyse?",
    answer: "Rubisco fixes carbon dioxide during the Calvin cycle.",
  };
  // Card 45 of 60, which is 35 cards past where every one of these prompts
  // used to stop looking.
  const cards = deck(60, 45, needle);
  const picked = cardsFor("why is rubisco important?", cards, 10);
  assert.equal(picked.length, 10);
  assert.ok(picked.includes(needle), "the one card that could answer this was left behind");
});

test("cards come back in deck order, not in score order", () => {
  const first = { question: "Define enthalpy", answer: "Heat content at constant pressure." };
  const last = { question: "Define entropy", answer: "A measure of disorder." };
  const cards = [first, ...deck(8, -1, first).slice(1), last];
  const picked = cardsFor("entropy and enthalpy", cards, 3);
  // `last` outscores everything and still comes last: the context reads as an
  // excerpt of their notes, which is what the prompts call it.
  assert.equal(picked[picked.length - 1], last);
  assert.equal(picked[0], first);
});

test("a word every card shares decides nothing", () => {
  // "mitosis" is in all 30 questions, so a query made only of it has no
  // opinion, and no opinion means the first N — the old behaviour exactly.
  const cards = deck(30, -1, { question: "", answer: "" });
  const picked = cardsFor("mitosis", cards, 5);
  assert.deepEqual(picked, cards.slice(0, 5));
});

test("nothing to rank on is the first N, unchanged", () => {
  const cards = deck(30, -1, { question: "", answer: "" });
  // An empty query: `/api/study-plan`'s case, if it ever routed through here.
  assert.deepEqual(cardsFor("", cards, 6), cards.slice(0, 6));
  // A query with no term in common with any card. This is the important one —
  // it is what "the ranking found nothing" has to degrade to, and the answer
  // has to be the behaviour that shipped before rather than something new.
  assert.deepEqual(cardsFor("zzzz qqqq", cards, 6), cards.slice(0, 6));
  // And a query of nothing but terms too short to be terms.
  assert.deepEqual(cardsFor("is it a", cards, 6), cards.slice(0, 6));
});

test("a rare word outweighs two common ones", () => {
  // The whole reason the score is weighted. Nineteen cards match two of the
  // query's three words; one card matches the third and nothing else. Counting
  // matches would hand back a card that shares only the deck's own vocabulary,
  // which on a chemistry deck is every card and on any deck is the wrong one.
  const cards: Card[] = [];
  for (let i = 0; i < 19; i++) {
    cards.push({ question: `Which mitosis process is step ${i}?`, answer: `Mitosis process ${i}.` });
  }
  const needle = { question: "What does rubisco do?", answer: "It fixes carbon." };
  cards.push(needle);
  assert.deepEqual(cardsFor("mitosis process rubisco", cards, 1), [needle]);
});

test("a three-letter term still counts", () => {
  // The floor on term length throws away grammar, and one character higher
  // throws away DNA, RNA and pH with it — the words a science deck turns on.
  const needle = { question: "What does DNA polymerase do?", answer: "It copies the strand." };
  const cards = deck(40, 30, needle);
  assert.ok(cardsFor("DNA", cards, 5).includes(needle), "a three-letter term was dropped");
});

test("a deck shorter than the limit comes back whole", () => {
  const cards = deck(4, -1, { question: "", answer: "" });
  assert.deepEqual(cardsFor("anything at all", cards, 10), cards);
  assert.deepEqual(cardsFor("", cards, 4), cards);
});

test("matching ignores case", () => {
  const needle = { question: "What is the Krebs cycle?", answer: "The citric acid cycle." };
  const cards = deck(40, 30, needle);
  assert.ok(cardsFor("explain KREBS to me", cards, 5).includes(needle));
});

test("a language without spaces between words still matches", () => {
  // Splitting Japanese on whitespace gives one term per sentence and matches
  // nothing, which would silently make this whole feature a no-op for four of
  // the ten locales. Two-character shingles are why it isn't.
  const jp = { question: "光合成とは何ですか", answer: "植物が光からエネルギーを作る過程です" };
  const jpDeck: Card[] = [];
  for (let i = 0; i < 30; i++) {
    jpDeck.push(i === 22 ? jp : { question: `細胞分裂の第${i}段階は`, answer: `第${i}段階の説明` });
  }
  assert.ok(cardsFor("光合成について教えて", jpDeck, 5).includes(jp), "Japanese matched nothing");

  // Korean has spaces and glues its particles on, so 광합성 and 광합성이 are
  // one word to the student and two to a whitespace split.
  const kr = { question: "광합성이란 무엇인가요", answer: "식물이 빛으로 양분을 만드는 과정" };
  const krDeck: Card[] = [];
  for (let i = 0; i < 30; i++) {
    krDeck.push(i === 17 ? kr : { question: `세포분열 ${i}단계는`, answer: `${i}단계 설명` });
  }
  assert.ok(cardsFor("광합성 설명해줘", krDeck, 5).includes(kr), "Korean matched nothing");
});

test("a two-character word is a whole word, not half of one", () => {
  // Most of the words these decks turn on are exactly two characters — 細胞,
  // 세포, 細胞分裂's halves — and a shingling loop that stops one short gives a
  // run of two no terms at all. Not a worse match: no terms, which reads as
  // "nothing was asked" and hands back the first N. Silent, and only in the
  // four locales that can't be checked by eye.
  const jp = { question: "細胞とは何ですか", answer: "生物をつくる最小の単位です" };
  const jpDeck: Card[] = [];
  for (let i = 0; i < 30; i++) {
    jpDeck.push(i === 19 ? jp : { question: `光合成の第${i}段階は`, answer: `第${i}段階の説明` });
  }
  assert.ok(cardsFor("細胞", jpDeck, 5).includes(jp), "a two-character Japanese word matched nothing");

  const kr = { question: "세포란 무엇인가요", answer: "생물을 이루는 가장 작은 단위" };
  const krDeck: Card[] = [];
  for (let i = 0; i < 30; i++) {
    krDeck.push(i === 11 ? kr : { question: `광합성 ${i}단계는`, answer: `${i}단계 설명` });
  }
  assert.ok(cardsFor("세포", krDeck, 5).includes(kr), "a two-character Korean word matched nothing");
});

test("a follow-up is about what was just being discussed", () => {
  // The turn that decides whether any of this works. The tutor's system prompt
  // ends every answer by asking the student to explain the idea back, so the
  // student's next message is an answer, not a question — it names nothing.
  const needle = {
    question: "What does the enzyme rubisco catalyse?",
    answer: "Rubisco fixes carbon dioxide during the Calvin cycle.",
  };
  const cards = deck(60, 45, needle);
  const history = [
    { role: "user", content: "why is rubisco important?" },
    { role: "assistant", content: "It fixes carbon dioxide. Now you explain it back to me." },
  ];
  // Ranked on its own words this shares nothing with any card, and the first
  // ten come back — the behaviour the whole module exists to remove.
  assert.ok(!cardsFor("can you explain that more simply?", cards, 10).includes(needle));
  assert.ok(
    cardsFor(turnQuery("can you explain that more simply?", history), cards, 10).includes(needle),
    "a follow-up lost the card the exchange before it was about",
  );
});

test("a turn that changes the subject is about the new subject", () => {
  // The other direction, and why the window is two turns rather than the whole
  // thread: a student who moves on has to be followed.
  const krebs = { question: "What is the Krebs cycle?", answer: "The citric acid cycle." };
  const cards = deck(60, 45, krebs);
  const history = [
    { role: "user", content: "what is prophase?" },
    { role: "assistant", content: "Prophase is when the chromosomes condense." },
  ];
  assert.ok(
    cardsFor(turnQuery("ok now tell me about the Krebs cycle", history), cards, 5).includes(krebs),
    "the new subject lost to the old one",
  );
});

test("a turn with nothing behind it is just its own words", () => {
  // The first message of a conversation, and every shape a request body can
  // put where a history should be. This runs on untrusted input: both tutors
  // are reachable without our client.
  assert.equal(turnQuery("what is mitosis?", []), "what is mitosis?");
  for (const junk of [undefined, null, "history", 7, {}, [null], [{}], [{ role: "user" }],
    [{ content: "" }], [{ content: "   " }], [{ content: {} }], [{ content: ["x"] }],
    [{ content: true }], [{ content: Number.NaN }], [{ content: null }]]) {
    assert.equal(
      turnQuery("what is mitosis?", junk), "what is mitosis?",
      `${JSON.stringify(junk)} put something other than the message in the query`,
    );
  }
  // A number is a thing a model or a client can legitimately send.
  assert.equal(turnQuery("go on", [{ content: 1859 }]), "1859 go on");
});

test("only the last exchange comes with the turn", () => {
  const history = [
    { role: "user", content: "alpha" },
    { role: "assistant", content: "beta" },
    { role: "user", content: "gamma" },
    { role: "assistant", content: "delta" },
  ];
  assert.equal(turnQuery("epsilon", history), "gamma delta epsilon");
});

/** Routes holding both a question and a deck, found by how they guard them. */
function routesWithQuestionAndCards(): string[] {
  return apiRoutes()
    .filter(([, code]) => {
      const src = withoutComments(code);
      return src.includes("checkText(") && src.includes("checkCards(");
    })
    .map(([path]) => path);
}

test("a route given both a question and a deck picks the deck by the question", () => {
  const found = routesWithQuestionAndCards();
  // The tutor and the quiz explanation. A floor rather than a list, so adding
  // a fourth route brings it under this rule instead of past it.
  assert.ok(found.length >= 2, `only ${found.length} routes matched, so this proves nothing`);

  let conversations = 0;
  for (const path of found) {
    const code = withoutComments(apiRoutes().find(([p]) => p === path)![1]);
    assert.match(code, /\bcardsFor\(/, `${path} chooses its cards without cardsFor`);
    // The spelling this replaced, in every form it took: `cards.slice(0, 10)`,
    // `coerceCards(x).slice(...)`, `p.flashcards.slice(...)`.
    assert.doesNotMatch(
      code, /(?:[Cc]ards|coerceCards\([^;]*?\))\s*\.slice\(/,
      `${path} still truncates a card list by position`,
    );

    // And the second rule, for the routes that hold a conversation rather than
    // a single question: rank on the turn, not on the message. A route that
    // caps a list against MAX_HISTORY_TURNS is a route that replays one, which
    // is what tells `/api/chat` apart from `/api/quiz-explain` — one wrong
    // answer, no history — without either being named.
    const said = code.match(/checkText\(\s*(\w+)/)![1];
    const replayed = code.match(/checkCards\(\s*(\w+)\s*,\s*MAX_HISTORY_TURNS/);
    if (!replayed) continue;
    conversations++;
    assert.match(
      code, new RegExp(`turnQuery\\(\\s*${said}\\s*,\\s*${replayed[1]}\\s*\\)`),
      `${path} replays "${replayed[1]}" and ranks cards on one turn of it`,
    );
    assert.doesNotMatch(
      code, new RegExp(`cardsFor\\(\\s*${said}\\s*,`),
      `${path} ranks on "${said}" alone, so a follow-up naming nothing gets the first N`,
    );
  }
  assert.ok(conversations >= 1, "no route replays a conversation any more");
});

test("the tutor is given the cards for the message it is sending", () => {
  // Where this one actually bites. The route narrows again, but by then the
  // cards it would have wanted are still on the phone — the browser decides
  // which fifteen leave, so the browser has to decide by what was typed.
  //
  // Derived from the request body itself: whatever identifier is sent as
  // `message` has to appear in what is sent as `packs`.
  const bodies = sources().filter(([, code]) => {
    const src = withoutComments(code);
    return /message:\s*\w+/.test(src) && /packs:\s*\w+\(/.test(src);
  });
  assert.ok(bodies.length >= 1, "nothing posts a tutor turn any more");

  for (const [path, code] of bodies) {
    const src = withoutComments(code);
    const said = src.match(/message:\s*(\w+)/)![1];
    const sent = src.match(/packs:\s*(\w+\([^)]*\))/);
    assert.ok(sent, `${path} sends packs without building them`);
    assert.ok(
      sent[1].includes(said),
      `${path} sends "${said}" as the message and picks its cards with ${sent[1]}`,
    );
    // The message itself is not the query — a follow-up names nothing — and
    // neither is the message with an empty conversation behind it. This is the
    // side where the narrowing can't be undone: what isn't picked isn't sent.
    assert.match(
      sent[1], new RegExp(`\\bturnQuery\\(\\s*${said}\\s*,\\s*\\w+\\s*\\)`),
      `${path} ranks on the message alone, so "explain that again" gets the first N`,
    );

    // …and that the function it hands the message to actually spends it. An
    // argument taken and ignored reads exactly like one that isn't taken.
    const named = sent[1].slice(0, sent[1].indexOf("("));
    const at = src.indexOf(`function ${named}(`);
    assert.ok(at >= 0, `${path} builds packs with ${named}, which isn't declared here`);
    const body = block(src, src.indexOf("{", at));
    assert.match(body, /\bcardsFor\(/, `${named} takes the message and picks cards without it`);
    assert.doesNotMatch(
      body, /(?:[Cc]ards|flashcards)\s*\.slice\(/,
      `${named} still truncates a card list by position`,
    );
  }
});

test("the tutor's card count is one number, not two that must agree", () => {
  // It was declared twice at 15 — once in the browser so the rest is never
  // uploaded, once in the route because the route is reachable without that
  // browser. Two constants that must agree are one edit from not agreeing, and
  // this one decides how much of a student's material the tutor can see.
  const declared = sources().filter(([, code]) =>
    /\bconst\s+TUTOR_CARDS_PER_PACK\b/.test(withoutComments(code)));
  assert.deepEqual(
    declared.map(([path]) => path), ["lib/card-context.ts"],
    "TUTOR_CARDS_PER_PACK is declared somewhere other than the module that owns it",
  );

  const users = sources().filter(([path, code]) =>
    path !== "lib/card-context.ts" && withoutComments(code).includes("TUTOR_CARDS_PER_PACK"));
  assert.ok(users.length >= 2, `only ${users.length} files use it, so this proves nothing`);
  for (const [path, code] of users) {
    assert.match(
      withoutComments(code), /import\s*\{[^}]*TUTOR_CARDS_PER_PACK[^}]*\}\s*from\s*"@\/lib\/card-context"/,
      `${path} names TUTOR_CARDS_PER_PACK without importing it`,
    );
  }
  assert.equal(TUTOR_CARDS_PER_PACK, 15);
});
