/**
 * The quiz stops giving its answers away.
 *
 * The ww1 deck through the real quiz model put the right answer at option B in
 * nine questions of ten, and made it the longest option in all ten. The prompt
 * had asked for both to be spread out and nothing checked either. A student who
 * picks B, or the longest one, scores 9/10 without reading a question — and the
 * score is what the result screen shows and the Story card shares.
 *
 * Position is now dealt in code (lib/quiz-order.ts), once, by the route that
 * generated the quiz. These pin that the deal keeps every answer right, that it
 * reaches every position, that it happens where a quiz is born and nowhere a
 * quiz is read back, and that the prompt asks for options a student can't tell
 * apart by length. And, last, that a quiz written in Chinese reads at all: the
 * model quotes a term there with a bare `"`, which no quiz survived before.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { answerLengthRatio, shuffleOptions } from "../lib/quiz-order";
import { readQuizAnswer } from "../lib/quiz-answer";
import { coerceQuizQuestions, type QuizQuestion } from "../lib/quiz-shape";
import { blockEnd, sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const good: QuizQuestion = {
  question: "Why did Italy not fight beside its Triple Alliance partners in 1914?",
  options: [
    "The alliance was defensive, and Austria-Hungary had not been attacked",
    "Italy had already signed a secret treaty to join the Entente",
    "Italy's army was still demobilised after the Balkan Wars",
    "Germany asked Italy to stay neutral to guard the Alps",
  ],
  correct: 0,
};

/** mulberry32: a seeded `Math.random`, so every order below is reproducible. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SEEDS = 400;

/** The same question with its answer at `at`, the other options in turn. */
function answeredAt(at: number): QuizQuestion {
  const wrong = good.options.slice(1);
  const options = [...wrong.slice(0, at), good.options[0], ...wrong.slice(at)];
  return { ...good, options, correct: at };
}

test("the right answer is still the right answer after the shuffle", () => {
  for (let at = 0; at < 4; at++) {
    const q = answeredAt(at);
    for (let seed = 1; seed <= SEEDS; seed++) {
      const dealt = shuffleOptions(q, seeded(seed));
      assert.equal(
        dealt.options[dealt.correct],
        q.options[q.correct],
        `seed ${seed}, answer dealt from ${at}: \`correct\` points at a different option than the one that was right`,
      );
      assert.deepEqual([...dealt.options].sort(), [...q.options].sort(), `seed ${seed}: an option was lost or copied`);
      assert.equal(dealt.question, q.question);
    }
  }
});

test("the question the route read keeps its own order", () => {
  // A copy is dealt, not the original. Shuffled in place, a caller that still
  // held the question — a log line, a retry — would read its `correct` against
  // options that had moved under it.
  const q = answeredAt(2);
  const before = structuredClone(q);
  shuffleOptions(q, seeded(7));
  assert.deepEqual(q, before);
});

test("every position gets the right answer, and none gets it most of the time", () => {
  // From every starting place, so a shuffle that never leaves an option where
  // it was (Sattolo's, one character away from Fisher-Yates) is caught: it
  // would never deal the answer back to the position the model put it in.
  for (let at = 0; at < 4; at++) {
    const q = answeredAt(at);
    const landed = [0, 0, 0, 0];
    for (let seed = 1; seed <= SEEDS; seed++) landed[shuffleOptions(q, seeded(seed)).correct]++;
    for (const [position, n] of landed.entries()) {
      // A quarter is 100. The bounds are about four standard deviations out,
      // and the seeds are fixed, so this is a check on the deal and not a coin.
      assert.ok(
        n >= 60 && n <= 140,
        `answer dealt from ${at}: position ${position} got it ${n} times of ${SEEDS} (${JSON.stringify(landed)})`,
      );
    }
  }
});

test("a random number at either end of its range still deals four options", () => {
  // `Math.random` is [0, 1): 0 exactly, and the largest double under 1, are
  // both values it returns. Either one indexing past the array would lose an
  // option and leave `correct` at -1.
  for (const edge of [() => 0, () => 1 - Number.EPSILON]) {
    for (let at = 0; at < 4; at++) {
      const q = answeredAt(at);
      const dealt = shuffleOptions(q, edge);
      assert.equal(dealt.options.length, 4);
      assert.deepEqual([...dealt.options].sort(), [...q.options].sort());
      assert.equal(dealt.options[dealt.correct], q.options[q.correct]);
    }
  }
});

test("the length tell is measured the same wherever the answer sits", () => {
  const long: QuizQuestion = { question: "q", options: ["a much longer right answer", "short", "tiny", "brief one"], correct: 0 };
  assert.ok(answerLengthRatio(long) > 1, "the longest option is the answer, and the ratio says so");
  assert.equal(answerLengthRatio(long), "a much longer right answer".length / "brief one".length);
  for (let seed = 1; seed <= 20; seed++) {
    assert.equal(answerLengthRatio(shuffleOptions(long, seeded(seed))), answerLengthRatio(long));
  }
  assert.ok(answerLengthRatio({ ...long, correct: 1 }) < 1, "a short answer beside long wrong ones reads under 1");
});

// ── Where the deal happens ─────────────────────────────────────────────────

const ROUTE = "app/api/quiz/route.ts";

test("the route deals the options after it has read and checked the quiz", () => {
  const code = withoutComments(src(ROUTE));
  const read = code.indexOf("readQuizAnswer(");
  assert.notEqual(read, -1, "the route no longer reads the model's answer through readQuizAnswer");
  const failed = code.search(/if \(!answer\.ok\)/);
  assert.notEqual(failed, -1, "the route no longer turns a failed read away");
  const failedEnds = blockEnd(code, code.indexOf("{", failed));

  // `questions` is every question the model wrote with its LaTeX written out
  // (tests/math-plain.test.ts), one for one, and it is that list which is dealt.
  assert.match(code, /const questions = answer\.questions\.map\(\(q\) => plainQuizQuestion\(q\)\);/);
  const handed = /NextResponse\.json\(\{\s*questions:\s*questions\.map\(\s*\(?(\w+)\)?\s*=>\s*shuffleOptions\(\1\)\s*\)\s*\}\)/.exec(code);
  assert.ok(handed, "the quiz the student is handed is no longer every question, dealt by shuffleOptions");
  assert.ok(read < handed.index, "the options are dealt before the model's answer has been read");
  assert.ok(failedEnds <= handed.index, "the options are dealt inside the branch that hands no quiz over");
  assert.doesNotMatch(
    code,
    /questions:\s*(?:answer\.)?questions\s*\}/,
    "somewhere the route still hands over the questions in the order the model wrote them",
  );
});

test("a quiz is dealt once, where it is born, and never where it is read back", () => {
  // lib/quiz-run-store.ts reads a saved quiz back through coerceQuizQuestions,
  // and a saved quiz pairs the student's answers with option indexes. Dealt
  // again on resume, answer 2 would point at whatever moved to C — a right
  // answer marked wrong. So the only caller is the route that generated it.
  const callers = sources()
    .filter(([, text]) => /\bshuffleOptions\(/.test(withoutComments(text)))
    .map(([rel]) => rel)
    .filter((rel) => rel !== "lib/quiz-order.ts");
  assert.deepEqual(callers, [ROUTE]);
});

test("reading questions back keeps them in the order they were written", () => {
  // The other half of the rule above, on the function itself rather than on
  // who calls what: the order it was handed is the order it returns, every
  // time. tests/quiz-run-store.test.ts depends on this for the round trip.
  const written = [answeredAt(3), answeredAt(1), answeredAt(2)];
  for (let i = 0; i < 5; i++) assert.deepEqual(coerceQuizQuestions(written), written);
});

// ── What the model is asked for ────────────────────────────────────────────

/** The system prompt, as the route builds it, comments out. */
function systemPrompt(): string {
  const m = /const system = `([\s\S]*?)`;/.exec(withoutComments(src(ROUTE)));
  assert.ok(m, "the quiz route's system prompt has moved");
  return m[1];
}

test("the model is asked for the answer first, and never to spread it", () => {
  // Asking it to spread answers was the old fix and it did nothing: nine of
  // ten at B. It is asked for the answer first now, which would be the same
  // tell if it reached a student. It doesn't — the route deals every question
  // again — and first is about the order of writing: the wrong options are
  // written to the answer's length, so the answer has to be written first.
  const prompt = systemPrompt();
  assert.doesNotMatch(prompt, /spread correct answers/i);
  assert.doesNotMatch(prompt, /\(0, 1, 2, 3\)|more than 3 times/);
  assert.match(
    prompt,
    /Put the correct answer first in "options" and set "correct" to 0; the options are shuffled before a student sees them\./,
  );
});

test("the answer is found by `correct`, not assumed to be first", () => {
  // Asked for index 0 on 150 questions, the model put the answer somewhere
  // else once. Assuming 0 because the prompt asks for it would mark that
  // question's right answer wrong, so `correct` goes from the reply to the
  // deal as the model wrote it — and the `words` field beside it is ignored.
  const q = answeredAt(2);
  const reply = {
    content: [{ type: "text", text: JSON.stringify({ questions: [{ ...q, words: 9 }] }) }],
    stop_reason: "end_turn",
  };
  // One question is under the floor a ten-question quiz is held to, so this
  // reads as a quiz that was asked for one.
  const read = readQuizAnswer(reply, 1);
  assert.ok(read.ok, "a well-formed quiz with a `words` field on it no longer reads");
  assert.deepEqual(read.questions, [q]);
  const code = withoutComments(src(ROUTE)).replace(/const system = `[\s\S]*?`;/, "");
  assert.doesNotMatch(code, /\bcorrect\s*:\s*0\b|\.correct\s*=\s*0\b/, "the route pins `correct` to 0 somewhere");
});

test("no option may point at the others, because the others will have moved", () => {
  // "Both A and C" after a shuffle names two different options, and "All of
  // the above" dealt to A sits above nothing.
  const prompt = systemPrompt();
  assert.match(prompt, /never write one that refers to other options by letter or position/);
  assert.match(prompt, /"All of the above"/);
  assert.match(prompt, /"Both A and C"/);
});

test("the answer is written first and every wrong option to its word count", () => {
  // The answer was the card's own two sentences beside three short guesses,
  // and "similar length and detail", the rule this replaced, didn't move it:
  // still the longest in ten of ten. Writing the answer first and every wrong
  // option to its word count did, measured on three decks — see
  // answerLengthRatio in lib/quiz-order.ts. Each clause below was added
  // because a run without it measured worse.
  const prompt = systemPrompt();
  assert.match(prompt, /Write the correct answer first, in your own words as one short phrase\./);
  assert.match(prompt, /Do not copy a flashcard's answer\./);
  assert.match(
    prompt,
    /Then write each wrong option to match it: the same number of words give or take one, in the same grammatical form, with the same amount of detail\./,
  );
  // Matching counts alone, it padded 22% of wrong options with a trailing
  // "always" — an absolute word, which students are taught to cross out.
  assert.match(prompt, /never with filler such as a trailing "always" or "completely", and never cut a phrase short to fit/);
  // A cap on all four, so the answer can't win its length back as detail.
  assert.match(prompt, /Every option, the correct one included, is 15 words or fewer\./);
  // One length, picked before any option is written. Nothing reads the field
  // back; taken out, the answer went back to the longest in 43% of questions.
  assert.match(prompt, /"words":\d+,"options":\["Correct answer","Wrong option","Wrong option","Wrong option"\],"correct":0\}/);
  assert.match(prompt, /"words" is the length you choose for this question's options before writing any of them/);
  // And not by making the answer the short one, which is the same tell
  // pointing the other way: "pick the shortest" scores just as well.
  assert.doesNotMatch(prompt, /must not be the longest|shorter than the/i);
});

// ── A quiz written in Chinese ──────────────────────────────────────────────

/**
 * A Chinese reply as the model writes one: pretty-printed, with terms quoted
 * in straight marks it didn't escape, and once in marks it did. The first
 * question is a real one from the Chinese ww1 deck, whose every run failed to
 * parse on exactly this. The `topic` nobody asked for is there so one string
 * ends its object, as it would the day the model adds a field. See
 * parseModelJson in lib/model-json.ts.
 */
const QUOTED = `{
  "questions": [
    {
      "question": "德国的"空白支票"对七月危机的升级产生了什么影响？",
      "words": 6,
      "options": [
        "解除了对奥匈帝国的约束",
        "迫使俄国立即全面动员",
        "说服英国保持严格中立",
        "促使意大利退出三国同盟"
      ],
      "correct": 0
    },
    {
      "question": "为什么无畏号被称为\\"双刃剑\\"？",
      "words": 8,
      "options": [
        "它让英国拥有了"永久"的海军优势",
        "它让所有旧战舰过时，竞赛从零开始",
        "它使德国放弃了建造战列舰的计划",
        "它迫使法国扩建地中海的舰队"
      ],
      "correct": 1,
      "topic": "海军竞赛"
    }
  ]
}`;

function reply(text: string, stop = "end_turn") {
  return { content: [{ type: "text", text }], stop_reason: stop };
}

test("a term the model quoted in Chinese doesn't cost the student the quiz", () => {
  assert.throws(() => JSON.parse(QUOTED), SyntaxError, "the fixture no longer has the quotes that broke the parse");
  // The fixture is two questions; read as a quiz that was asked for two, since
  // two of ten is under the floor (tests/quiz-answer-wrapped.test.ts).
  const read = readQuizAnswer(reply(QUOTED), 2);
  assert.ok(read.ok, "a Chinese quiz with a quoted term in it is refused again");
  // The quotes are text the student reads, kept where the model put them —
  // in a question, in an option, and escaped already, which stays one quote.
  assert.deepEqual(
    read.questions.map((q) => q.question),
    ['德国的"空白支票"对七月危机的升级产生了什么影响？', '为什么无畏号被称为"双刃剑"？'],
  );
  assert.equal(read.questions[1].options[0], '它让英国拥有了"永久"的海军优势');
  assert.deepEqual(read.questions.map((q) => q.correct), [0, 1]);
});

test("a Chinese quiz cut off at the ceiling is still called cut off", () => {
  // A reply the ceiling cut gets only the strict reading, and a cut one never
  // parses. Wherever the ceiling falls it must still be the ceiling, and never
  // a shorter quiz read out of what came before the cut.
  for (let at = 0; at < QUOTED.length; at++) {
    assert.deepEqual(
      readQuizAnswer(reply(QUOTED.slice(0, at), "max_tokens")),
      { ok: false, reason: "truncated" },
      `cut after ${at} characters`,
    );
  }
  // The cut that would fool the second reading: stopped just after a question
  // that writes out `{"a"}]}`, which it reads as the second question, the
  // array and the wrapper all closing — question one, as a finished quiz.
  const second = QUOTED.indexOf("{", QUOTED.indexOf("},"));
  const fooled = `${QUOTED.slice(0, second)}{\n      "question": "空集写成 {"a"}]}`;
  assert.ok(readQuizAnswer(reply(fooled), 2).ok, "the fixture no longer fools the second reading");
  assert.deepEqual(readQuizAnswer(reply(fooled, "max_tokens"), 2), { ok: false, reason: "truncated" });
});

test("a quoted term the second reading gets wrong costs its question, not the quiz", () => {
  // A quote followed by an ASCII comma reads as the end of its string, so
  // "甲", "乙" is two options where the model meant one. Five options is not a
  // question, and coerceQuizQuestion drops it; the rest of the quiz reads.
  const split = QUOTED.replace('"它让英国拥有了"永久"的海军优势"', '"分为"甲", "乙"两派"');
  assert.throws(() => JSON.parse(split), SyntaxError);
  const read = readQuizAnswer(reply(split), 2);
  assert.ok(read.ok, "one misread question took the whole quiz with it");
  assert.deepEqual(read.questions.map((q) => q.question), ['德国的"空白支票"对七月危机的升级产生了什么影响？']);
});
