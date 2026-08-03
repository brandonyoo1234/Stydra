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
 * cards and no `checkText` field, so it is outside that rule and inside the
 * next one: what it is planning around is not words the student typed but
 * which of their cards are hard and which they have never opened, so the
 * cards are picked by that instead — see `studyPlanCards` and the test below
 * named for it.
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
 *
 * The third rule is about the other end of the same request. A route caps what
 * it will accept; the client decides what to send; and when those are two
 * numbers rather than one, they are one edit from disagreeing — which is not a
 * 413 in a log but a feature that stops working on a date nobody wrote down.
 * The tutor's was the thirty-first pack. So: a route replaying a conversation
 * may not cap a list at a literal, because a literal is a number the sending
 * side cannot import. That is derived too, from `MAX_HISTORY_TURNS`, which is
 * what a route replaying a conversation guards it with.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cardsFor,
  packsFor,
  studyPlanCards,
  turnQuery,
  STUDY_PLAN_CARDS,
  TUTOR_CARDS_PER_PACK,
  TUTOR_PACKS,
} from "../lib/card-context";
import { TUTOR_HISTORY_TURNS } from "../lib/tutor-history";
import { MAX_HISTORY_TURNS } from "../lib/input-limits";
import { apiRoutes, block, closeParen, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

type Card = { question: string; answer: string };
type Deck = { title: string; flashcards: Card[] };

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

/**
 * A library about one thing, with a single pack about another buried in it.
 *
 * `deck` one size up, and deliberately the same shape: the packs around the
 * needle are all about mitosis, so a question about anything else has exactly
 * one right answer in the library and every wrong answer is a near miss.
 */
function library(size: number, needleAt: number, needle: Deck): Deck[] {
  const packs: Deck[] = [];
  for (let i = 0; i < size; i++) {
    packs.push(
      i === needleAt
        ? needle
        : { title: `Mitosis ${i}`, flashcards: deck(20, -1, { question: "", answer: "" }) },
    );
  }
  return packs;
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

test("the pack the question is about is chosen, wherever it sits", () => {
  const needle = {
    title: "Photosynthesis",
    flashcards: [
      { question: "What does rubisco catalyse?", answer: "Rubisco fixes carbon dioxide." },
      { question: "Where does the Calvin cycle run?", answer: "In the chloroplast stroma." },
    ],
  };
  // Pack 31 of 40 — one past the cap the route used to refuse the whole
  // request at, so a student who owns this library is exactly the student the
  // tutor had stopped answering.
  const picked = packsFor("why is rubisco important?", library(40, 31, needle), TUTOR_PACKS);
  assert.equal(picked.length, TUTOR_PACKS);
  assert.ok(picked.includes(needle), "the one pack that could answer this was left behind");
});

test("a pack is chosen by what it teaches, not by what it is called", () => {
  // Named the way students name packs — after the week they were set, not the
  // subject. Only the cards inside say what it is about.
  const needle = {
    title: "Week 7",
    flashcards: [
      { question: "What does rubisco catalyse?", answer: "Rubisco fixes carbon dioxide." },
    ],
  };
  const picked = packsFor("why is rubisco important?", library(40, 31, needle), TUTOR_PACKS);
  assert.ok(picked.includes(needle), "a pack is only its title, so untitled material is unreachable");
});

test("a pack is chosen by what it is called, not only by what it teaches", () => {
  // The other direction, and the commoner one: the title is where a student
  // writes down the subject, and the cards inside are written in the words of
  // the material. "The enzyme" is what the card says; "rubisco" is what the
  // student called the pack, and what they type at the tutor.
  const needle = {
    title: "Photosynthesis: rubisco and the Calvin cycle",
    flashcards: [
      { question: "What fixes the gas?", answer: "The enzyme does, in the stroma." },
    ],
  };
  const picked = packsFor("why is rubisco important?", library(40, 31, needle), TUTOR_PACKS);
  assert.ok(picked.includes(needle), "a pack the student named after its subject was passed over");
});

test("a pack is ranked on its answers, not only on its questions", () => {
  // A term the question asks around and the answer names outright. Cards are
  // written this way on purpose — that is what makes them cards.
  const needle = {
    title: "Week 7",
    flashcards: [
      { question: "What fixes the gas?", answer: "Rubisco does, during the Calvin cycle." },
    ],
  };
  const picked = packsFor("why is rubisco important?", library(40, 31, needle), TUTOR_PACKS);
  assert.ok(picked.includes(needle), "half of every card is invisible to the ranker");
});

test("nothing to rank on is the first N packs, unchanged", () => {
  // The tutor's own worst case. A turn like "hi" shares no term with anything,
  // and what it gets has to be the packs the student has been working on —
  // which is what the newest-first read on the other side is for.
  const packs = library(40, -1, { title: "", flashcards: [] });
  assert.deepEqual(packsFor("", packs, TUTOR_PACKS), packs.slice(0, TUTOR_PACKS));
  assert.deepEqual(packsFor("...", packs, TUTOR_PACKS), packs.slice(0, TUTOR_PACKS));
});

test("a library smaller than the limit comes back whole", () => {
  const packs = library(TUTOR_PACKS, -1, { title: "", flashcards: [] });
  assert.equal(packsFor("rubisco", packs, TUTOR_PACKS), packs);
});

test("packs come back in library order, not in score order", () => {
  const packs = library(40, 31, {
    title: "Photosynthesis",
    flashcards: [{ question: "What does rubisco catalyse?", answer: "It fixes carbon dioxide." }],
  });
  const picked = packsFor("why is rubisco important?", packs, TUTOR_PACKS);
  const at = picked.map((p) => packs.indexOf(p));
  assert.deepEqual(at, [...at].sort((a, b) => a - b), "the library was reordered on its way to the tutor");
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
    // And the library, not just the decks in it. This is the half that was
    // missing entirely: every pack the student owned went up on every turn,
    // which the route refuses past its own cap.
    assert.match(body, /\bpacksFor\(/, `${named} sends every pack the student owns`);
    assert.doesNotMatch(
      body, /(?:[Cc]ards|flashcards|[Pp]acks)\s*\.slice\(/,
      `${named} still truncates a list by position`,
    );
  }
});

/** Whether an expression chooses cards, itself or through a function here. */
function ranks(source: string, expression: string): boolean {
  if (/\b(?:cardsFor|packsFor|studyPlanCards)\(/.test(expression)) return true;
  // One hop, because one hop is what the code does: the tutor's body reads
  // `packs: trimPacksForTutor(packs, asked)`, and the ranking is in there.
  for (const [, name] of expression.matchAll(/\b(\w+)\(/g)) {
    const at = source.indexOf(`function ${name}(`);
    if (at >= 0 && /\b(?:cardsFor|packsFor|studyPlanCards)\(/.test(block(source, source.indexOf("{", at)))) return true;
  }
  return false;
}

/**
 * The rule the test above states for the tutor, stated for anything that sends
 * a deck to something that ranks one.
 *
 * That test finds its clients by the shape of the body — `message: x` next to
 * `packs: f(…)` — and two screens didn't have that shape. The quiz posted the
 * whole pack on every wrong answer for a route that grounds the explanation in
 * ten cards. The voice tutor posted the whole selected deck on every spoken
 * sentence for a route that keeps fifteen. Neither was wrong on screen: both
 * routes rank what arrives, so the student got the right answer either way, and
 * the only symptom is bytes — uploaded from a phone, once per turn, to be
 * discarded on arrival.
 *
 * So the derivation runs the other way here: a route handed a student's deck
 * is one that reads it with `coerceCards`, its URL is its own path on disk,
 * and every file naming that URL has to build what it sends rather than pass a
 * deck through. Adding a screen that talks to one of these routes brings it
 * under the rule; adding a route that takes a deck brings its callers under it.
 *
 * Derived from `coerceCards` rather than from `cardsFor`, which is the same set
 * plus the one that was missing it. `/api/study-plan` reads a deck and ranks
 * nothing — there is no question to rank on — and it was the last screen still
 * posting `flashcards.slice(0, 15)` for a route that read ten.
 */
test("a deck is narrowed before it is uploaded, not after", () => {
  const ranking = apiRoutes()
    .filter(([, code]) => /\bcoerceCards\(/.test(withoutComments(code)))
    .map(([path]) => `/${path.slice("app/".length, -"/route.ts".length)}`);
  assert.ok(ranking.length >= 3, `only ${ranking.length} routes take a deck, so this proves nothing`);

  let checked = 0;
  for (const url of ranking) {
    const callers = sources().filter(([path, code]) =>
      !path.startsWith("app/api/") && withoutComments(code).includes(`"${url}"`));
    assert.ok(callers.length >= 1, `${url} ranks a deck that nothing in the app sends it`);

    for (const [path, code] of callers) {
      const src = withoutComments(code);
      // Every mention, not the first: a screen may talk to the same route from
      // two places, and the second is the one that gets forgotten.
      for (const at of src.matchAll(new RegExp(`"${url}"`, "g"))) {
        const sent = src.indexOf("JSON.stringify({", at.index!);
        assert.ok(sent >= 0, `${path} names ${url} without posting a body to it`);
        const body = block(src, src.indexOf("{", sent));
        for (const [, field, value] of body.matchAll(/\b(flashcards|packs):\s*(.+)/g)) {
          checked++;
          assert.ok(
            ranks(src, value),
            `${path} sends "${field}" to ${url} as ${value.trim()}, which is the whole deck for a route that keeps part of one`,
          );
        }
      }
    }
  }
  assert.ok(checked >= 3, `only ${checked} decks uploaded, so this proves nothing`);

  // The other half of the same agreement. How many a route keeps is a number
  // the screen sending the deck has to know in order to send that many, so it
  // cannot be spelled as a digit here — a digit is the one form the sender
  // cannot import, and two copies of a number are one edit from being two
  // numbers.
  let limits = 0;
  for (const [path, code] of apiRoutes()) {
    const src = withoutComments(code);
    for (const call of src.matchAll(/\b(cardsFor|packsFor)\(/g)) {
      const args = src.slice(call.index!, closeParen(src, call.index! + call[0].length - 1));
      const kept = args.slice(args.lastIndexOf(",") + 1, -1).trim();
      limits++;
      assert.doesNotMatch(
        kept, /^\d[\d_]*$/,
        `${path} keeps ${kept} ${call[1] === "packsFor" ? "packs" : "cards"}, a number the screen sending them cannot read`,
      );
    }
  }
  assert.ok(limits >= 2, `only ${limits} ranking calls on the server, so this proves nothing`);
});

test("a cap only the server can see is a cap the student will hit", () => {
  // The rule the tutor broke, stated once for every field of the request.
  //
  // `checkCards(packs, 30, …)` was a number written down on the server and
  // nowhere else. The browser read the student's whole library and sent all of
  // it, so at the thirty-first pack every tutor turn came back "That's too big
  // to send in one go. Split it into smaller files — a chapter or a lecture
  // each." to a student who had sent no file, about a limit no screen mentions,
  // with nothing to do about it but delete their own packs. A cap the client
  // has no way to read is not a size guard, it is a date the feature stops
  // working on.
  //
  // A named constant can at least be imported by the side doing the sending.
  // The conversation route is derived the way it is everywhere else in this
  // file — a route that caps a list against MAX_HISTORY_TURNS is a route
  // replaying one — so nothing here names a route or a field.
  const conversations = apiRoutes()
    .map(([path, code]) => [path, withoutComments(code)] as const)
    .filter(([, code]) => /checkCards\(\s*\w+\s*,\s*MAX_HISTORY_TURNS/.test(code));
  assert.ok(conversations.length >= 1, "no route replays a conversation any more");

  let capped = 0;
  for (const [path, code] of conversations) {
    for (const call of code.matchAll(/checkCards\(\s*(\w+)\s*,\s*([^,]+?)\s*,/g)) {
      capped++;
      assert.doesNotMatch(
        call[2], /^\d[\d_]*$/,
        `${path} caps "${call[1]}" at ${call[2]}, a number the browser sending it cannot read`,
      );
    }
  }
  assert.ok(capped >= 2, `only ${capped} capped fields, so this proves nothing`);
});

test("what the browser bounds a conversation at fits what the route takes", () => {
  // The other field of the same request body, checked the way its shape allows:
  // history is bounded in the browser by `recentHistory` and capped again on
  // the server, and those are two different constants in two different modules
  // — so no derivation ties them, and the only honest test is the comparison
  // itself. Twelve turns sent, twenty accepted.
  //
  // `packs` needs no line here, which is the fix: it is one constant now, so
  // there is no pair left to disagree.
  assert.ok(
    TUTOR_HISTORY_TURNS <= MAX_HISTORY_TURNS,
    `the tutor sends ${TUTOR_HISTORY_TURNS} turns of history to a route that takes ${MAX_HISTORY_TURNS}`,
  );
});

const OWNER = "lib/card-context.ts";

test("the tutor's sizes are one number each, not two that must agree", () => {
  // The cards count was declared twice at 15 — once in the browser so the rest
  // is never uploaded, once in the route because the route is reachable without
  // that browser. The packs count was worse: declared once, on the server, as a
  // bare 30, with the browser sending however many the student happened to own.
  //
  // Both are the same shape of mistake, so the test is written against the
  // shape rather than against either name: every number this module exports is
  // a number two sides of one request have to agree on, and the way they agree
  // is that there is only one of it.
  const [, ownSource] = sources().find(([path]) => path === OWNER)!;
  const shared = [...withoutComments(ownSource).matchAll(/export const (\w+)\s*=/g)]
    .map((m) => m[1]);
  assert.ok(shared.length >= 3, `only ${shared.length} exported constants, so this proves nothing`);

  let importers = 0;
  for (const name of shared) {
    const declared = sources().filter(([, code]) =>
      new RegExp(`\\bconst\\s+${name}\\b`).test(withoutComments(code)));
    assert.deepEqual(
      declared.map(([path]) => path), [OWNER],
      `${name} is declared somewhere other than the module that owns it`,
    );

    const users = sources().filter(([path, code]) =>
      path !== OWNER && withoutComments(code).includes(name));
    importers += users.length;
    for (const [path, code] of users) {
      assert.match(
        withoutComments(code),
        new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*"@/lib/card-context"`),
        `${path} names ${name} without importing it`,
      );
    }
  }
  // A floor across the set rather than per name: TURNS_AS_CONTEXT is used only
  // inside this module, and a constant with one user is allowed to have one.
  assert.ok(importers >= 4, `only ${importers} uses across ${shared.length} constants`);

  // The values themselves, because everything above holds equally at zero.
  assert.equal(TUTOR_CARDS_PER_PACK, 15);
  assert.equal(TUTOR_PACKS, 12);
});


/** A deck of `n` cards, each identifiable by its number. */
function plainDeck(n: number): Card[] {
  return Array.from({ length: n }, (_, i) => ({
    question: `Card ${i}?`,
    answer: `Answer ${i}.`,
  }));
}

test("the plan is built from the hard cards first, then the unstudied ones", () => {
  const cards = plainDeck(40);
  const hard = [cards[30], cards[31]];
  const unseen = [cards[35], cards[36], cards[37]];
  assert.deepEqual(
    studyPlanCards(hard, unseen, cards, 6),
    [cards[30], cards[31], cards[35], cards[36], cards[37], cards[0]],
  );
});

test("priority order is kept, unlike the ranked ones", () => {
  // `cardsFor` hands its picks back in deck order because the tutor's context
  // reads as an excerpt of the student's notes. This is a worklist, so the
  // order is the answer: card 30 is the first thing to do because it is hard,
  // and putting it after card 0 would say the opposite.
  const cards = plainDeck(20);
  const picked = studyPlanCards([cards[19]], [cards[10]], cards, 3);
  assert.deepEqual(picked.map((c) => c.question), ["Card 19?", "Card 10?", "Card 0?"]);
});

test("a card that is both hard and in the deck is sent once", () => {
  // The deck is passed whole as the filler, so every hard and unstudied card is
  // in it twice over. Listed twice, two of the four slots below say the same
  // thing and the two cards that would have filled them fall off the end.
  //
  // Which cards matters: a hard card from the back of a thirty-card deck is
  // deduped by a bound that was going to stop long before reaching it again, so
  // these two are at the front where the second pass can still be seen.
  const cards = plainDeck(30);
  const picked = studyPlanCards([cards[1]], [cards[0]], cards, 4);
  assert.deepEqual(picked.map((c) => c.question), ["Card 1?", "Card 0?", "Card 2?", "Card 3?"]);
});

test("nothing hard and nothing new is the first N, which is what shipped before", () => {
  // The floor under the whole change: a student who has studied every card and
  // rated none of them hard gets exactly the old behaviour rather than an empty
  // prompt. `hard` and `unseen` are both empty in that case and the deck fills.
  const cards = plainDeck(30);
  assert.deepEqual(studyPlanCards([], [], cards, STUDY_PLAN_CARDS), cards.slice(0, STUDY_PLAN_CARDS));
});

test("more cards needing work than fit still fills with the ones that need it", () => {
  const cards = plainDeck(60);
  const hard = cards.slice(20, 50);
  const picked = studyPlanCards(hard, [], cards, STUDY_PLAN_CARDS);
  assert.equal(picked.length, STUDY_PLAN_CARDS);
  assert.deepEqual(picked, hard.slice(0, STUDY_PLAN_CARDS).map((c) => ({ ...c })));
});

test("only the two sides of a card are uploaded", () => {
  // `hard` and `unseen` arrive as QueuedCards — a pack id, a pack title and a
  // card index the prompt has no use for, on every card, once per plan.
  const rich = [{ question: "Q", answer: "A", packId: 7, packTitle: "Bio", cardIndex: 3 }];
  assert.deepEqual(studyPlanCards(rich, [], plainDeck(30), 1), [{ question: "Q", answer: "A" }]);
});

test("the plan is planned around the cards its own numbers are about", () => {
  // The defect this closes, stated where it happened rather than as a roster.
  //
  // The screen sent four counts — hard, medium, easy, not yet studied — and
  // the prompt on the other end ends "Prioritise the N hard cards and the M
  // unstudied ones". The cards it was shown to plan those days around were the
  // first fifteen of the deck. Nothing tied the two: a student whose hard
  // cards were all in chapter seven got a plan naming chapter one, confidently,
  // with the right number of hard cards printed above it.
  //
  // So: a body that reports a progress breakdown has to send the cards that
  // breakdown is about, and the hard list has to be the one the count came
  // from. Found by the shape of the body, the way the tutor's test finds its
  // client by `message:` sitting next to `packs:`.
  let checked = 0;
  for (const [path, code] of sources()) {
    const src = withoutComments(code);
    for (const at of src.matchAll(/JSON\.stringify\(\{/g)) {
      const body = block(src, src.indexOf("{", at.index!));
      if (!/\bhardCount:/.test(body) || !/\bunstudied:/.test(body)) continue;
      checked++;

      const call = body.match(/flashcards:\s*(\w+)\(/);
      assert.ok(call, `${path} reports a progress breakdown and sends no cards for it`);
      assert.equal(
        call[1], "studyPlanCards",
        `${path} counts the hard cards and then picks which to send with ${call[1]}`,
      );

      const args = body.slice(call.index!, closeParen(body, body.indexOf("(", call.index!)));
      const named = [...args.matchAll(/\b([\w$]+)\b/g)].map((m) => m[1]);
      const fromHard = new Set(
        named.filter((name) =>
          new RegExp(`\\bconst\\s+${name}\\s*=[^;]*\\bratedCards\\([^;]*"hard"`).test(src),
        ),
      );
      // One of the names, not at least one: `some` would hold just as happily if
      // this stopped reading the file and said yes to `map`, `flashcards` and
      // every other word in the call, which is the shape a weakened guard has.
      assert.equal(
        fromHard.size, 1,
        `${path} plans around cards that are not the hard ones it just counted`,
      );
      assert.match(
        args, /\bunseenCards\(/,
        `${path} plans around cards that are not the unstudied ones it just counted`,
      );
    }
  }
  assert.ok(checked >= 1, "no screen sends a progress breakdown, so this proves nothing");
});

test("no card list is cut to a number the other side cannot read", () => {
  // The same rule as the caps above, for the other way a budget gets written
  // down twice. `/api/study-plan` kept `cards.slice(0, 10)` while the screen
  // sending them kept `flashcards.slice(0, 15)`, so a third of every upload was
  // read past — and neither number could see the other, because a digit is the
  // one form that cannot be imported.
  //
  // Whole-tree and by receiver name, so it covers a deck cut on its way into a
  // prompt as well as one cut on its way into a request.
  let sliced = 0;
  let bounded = 0;
  for (const [path, code] of sources()) {
    for (const [, list, args] of withoutComments(code)
      .matchAll(/\b([\w$]*(?:[Cc]ards|[Dd]eck)[\w$]*)\s*\.slice\(([^)]*)\)/g)) {
      sliced++;
      // `.slice(n)` is a drop, not a budget; only a stated end is one.
      const end = args.includes(",") ? args.slice(args.lastIndexOf(",") + 1).trim() : "";
      if (end) bounded++;
      assert.doesNotMatch(
        end, /^\d[\d_]*$/,
        `${path} keeps ${end} of ${list}, a number the other side of the request cannot read`,
      );
    }
  }
  assert.ok(sliced >= 2, `only ${sliced} card lists sliced, so this proves nothing`);
  // Both of them state one. Counted because the rule above holds trivially for
  // an empty `end`, so a reader that stopped finding the end of a range would
  // report a clean sweep of every slice in the tree.
  assert.equal(bounded, sliced, `${sliced - bounded} card slices had no end to read`);
});

test("a route caps an upload at what it is going to read of it", () => {
  // The other half of the same number. `/api/study-plan` read the first ten
  // cards of what arrived and rejected the body at two hundred, so a caller
  // could upload a whole deck for it to charge for and read a twelfth of.
  //
  // The population is routes that cut a card list to a named constant, which is
  // the shape of a route whose appetite is fixed and knowable — not every route
  // that takes cards. `/api/quiz-explain` caps at a deliberately loose 200 and
  // ranks the whole of what arrives, so a bigger upload there buys a better
  // answer; there is nothing for its cap to agree with, and this does not ask.
  let checked = 0;
  for (const [path, code] of apiRoutes()) {
    const src = withoutComments(code);
    const cut = src.match(/\.slice\(0,\s*([A-Z][A-Z0-9_]*)\s*\)/);
    if (!cut) continue;
    const cap = src.match(/\bcheckCards\([^,]+,\s*([^,]+),/);
    if (!cap) continue;
    checked++;
    assert.equal(
      cap[1].trim(), cut[1],
      `${path} reads ${cut[1]} cards and takes ${cap[1].trim()} of them, so the rest is` +
        " paid for, parsed and thrown away",
    );
  }
  assert.ok(checked >= 1, "no route cuts a card list to a constant, so this proves nothing");
});
