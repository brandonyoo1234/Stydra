/**
 * What a card costs once it is in a prompt.
 *
 * Three small routes read cards the caller chose and print them whole to the
 * model: the quiz explanation (ten cards, a question and two answers), the
 * study plan (twelve card questions) and the free-recall grade (a question and
 * its model answer). Each field is allowed 4,000 characters at the door, which
 * is the right size for a refusal and the wrong size for a prompt: ten cards at
 * the cap is 52,000 characters sent for a 200-token answer, six hundred times a
 * month on a free account.
 *
 * So the prompt clips, and the door stays where it is: nothing here is refused
 * that was accepted before, and a request made of ordinary cards sends the
 * provider the bytes it always did.
 *
 * Driven end to end as tests/ai-void.test.ts is: each route's own POST, a local
 * server standing in for Supabase, and a fetch stub standing in for the
 * provider that keeps the body it was sent. Nothing leaves the process.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import {
  clipCard,
  clipText,
  CONTEXT_CARD_QUESTION_CHARS,
  CONTEXT_CARD_ANSWER_CHARS,
  EXPLAIN_FIELD_CHARS,
  GRADE_FIELD_CHARS,
  EXPLAIN_CARDS,
  STUDY_PLAN_CARDS,
} from "../lib/card-context";
import { EXPLAIN_ASK } from "../lib/explain-prompt";
import { MAX_CARD_TEXT_CHARS, MAX_MESSAGE_CHARS, MAX_PACK_TEXT_CHARS } from "../lib/input-limits";

const STUDENT = "5c5c5c5c-5c5c-4c5c-8c5c-5c5c5c5c5c5c";

let server: Server;
const realFetch = globalThis.fetch;
/** Every body the provider stub was sent, parsed. */
let sent: { system: string; max_tokens: number; model: string; messages: { role: string; content: string }[] }[] = [];
let reply = "A plain answer.";

before(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? "";
    const method = req.method ?? "GET";
    req.on("data", () => {});
    req.on("end", () => {
      const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
        res.writeHead(status, { "Content-Type": "application/json", ...headers });
        res.end(JSON.stringify(body));
      };
      if (url.startsWith("/auth/v1/user")) {
        return json(200, { id: STUDENT, email: "clip@school.test", aud: "authenticated" });
      }
      if (url.startsWith("/rest/v1/profiles")) return json(200, [{ plan: "max" }]);
      if (url.startsWith("/rest/v1/api_usage")) {
        if (method === "HEAD") return json(200, [], { "Content-Range": "0-0/1" });
        if (method === "POST") return json(201, []);
        if (method === "PATCH" || method === "DELETE") return json(204, []);
        return json(200, [{ id: 42 }]);
      }
      return json(200, []);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
  process.env.ANTHROPIC_API_KEY = "test-anthropic-key";

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("http://127.0.0.1:")) return realFetch(input, init);
    if (url.startsWith("https://api.anthropic.com/")) {
      sent.push(JSON.parse(String(init?.body)));
      return Response.json({
        model: "claude-haiku-4-5-20251001",
        stop_reason: "end_turn",
        usage: { input_tokens: 100, output_tokens: 50 },
        content: [{ type: "text", text: reply }],
      });
    }
    throw new Error(`test: blocked request to ${url}`);
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = realFetch;
  server.closeAllConnections();
  server.close();
});

type Post = (req: Request) => Promise<Response>;

/** One request to `route`; the status it answered and the one body the provider got. */
async function ask(route: string, body: Record<string, unknown>, text = "A plain answer.") {
  const { POST } = (await import(`../app/api/${route}/route`)) as { POST: Post };
  sent = [];
  reply = text;
  const res = await POST(
    new Request(`https://stydra.test/api/${route}`, {
      method: "POST",
      headers: { authorization: "Bearer header.payload.signature", "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
  assert.equal(res.status, 200, `${route} answered ${res.status}`);
  assert.equal(sent.length, 1, `${route} called the provider ${sent.length} times`);
  return { provider: sent[0], content: sent[0].messages[0].content };
}

/**
 * `chars` characters of prose that opens with `start`: short sentences of the
 * same filler, so there are boundaries to cut at and the filler says nothing
 * about which card is which.
 */
function long(start: string, chars: number, end = ""): string {
  let text = start;
  while (text.length < chars) text += " Filler sentence about nothing in particular.";
  text = text.slice(0, chars);
  return end ? `${text.slice(0, chars - end.length - 1)} ${end}` : text;
}

const GRADE_REPLY = JSON.stringify({ verdict: "correct", feedback: "You named the membrane." });

// ── The helper ────────────────────────────────────────────────────────────

test("a text under the clip comes back as the same string", () => {
  for (const text of ["", "What is osmosis?", "삼투란 무엇인가?", "x".repeat(CONTEXT_CARD_QUESTION_CHARS)]) {
    assert.equal(clipText(text, CONTEXT_CARD_QUESTION_CHARS), text);
  }
  const card = { question: "What is osmosis?", answer: "Water moving across a membrane." };
  assert.deepEqual(clipCard(card), card);
});

test("a long text is cut at a sentence or a space, and never past the clip", () => {
  const text = long("Osmosis is the movement of water.", 4000);
  const cut = clipText(text, 400);
  assert.ok(cut.length <= 400, `${cut.length} characters`);
  assert.ok(cut.length >= 200, `kept only ${cut.length} of 400`);
  assert.ok(text.startsWith(cut));
  assert.match(cut, /[.!?]$/, "ends on a sentence");
});

test("a card keeps its own fields and is clipped on both sides", () => {
  const card = { question: long("Q start.", 4000), answer: long("A start.", 4000), rating: "hard" };
  const cut = clipCard(card);
  assert.ok(cut.question.length <= CONTEXT_CARD_QUESTION_CHARS);
  assert.ok(cut.answer.length <= CONTEXT_CARD_ANSWER_CHARS);
  assert.ok(cut.answer.length > CONTEXT_CARD_QUESTION_CHARS, "the answer is given more room than the question");
  assert.ok(cut.question.startsWith("Q start."));
  assert.ok(cut.answer.startsWith("A start."));
  assert.equal(cut.rating, "hard");
  // The caller's card is not written to: ranking reads it after this.
  assert.equal(card.question.length, 4000);
});

test("the clip never ends half way through a character: Korean, and an emoji with no space to cut at", () => {
  const lone = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

  // Korean prose has spaces and sentence ends; the cut lands on one.
  const korean = "삼투는 물이 반투막을 지나 용질이 많은 쪽으로 이동하는 현상이다. ".repeat(120);
  const cutKorean = clipText(korean, 400);
  assert.ok(cutKorean.length <= 400 && cutKorean.length >= 200);
  assert.ok(korean.startsWith(cutKorean));
  assert.match(cutKorean, /[다.]$/);
  assert.doesNotMatch(cutKorean, lone);

  // One unbroken run of astral characters, each two UTF-16 units, offset by one
  // so that both an odd and an even clip land inside a pair.
  for (const text of ["🧪".repeat(1000), "a" + "🧪".repeat(1000)]) {
    for (const max of [399, 400, 401]) {
      const cut = clipText(text, max);
      assert.ok(cut.length <= max && cut.length >= max - 1, `${cut.length} for ${max}`);
      assert.doesNotMatch(cut, lone, `a lone surrogate at ${max}`);
      assert.ok(text.startsWith(cut));
    }
  }

  const card = clipCard({ question: "😀".repeat(1000), answer: "가".repeat(3000) });
  assert.doesNotMatch(card.question, lone);
  assert.equal(card.answer, "가".repeat(CONTEXT_CARD_ANSWER_CHARS));
});

test("the clips are far under the door's caps, and the answer is given more than the question", () => {
  assert.ok(CONTEXT_CARD_QUESTION_CHARS < CONTEXT_CARD_ANSWER_CHARS);
  for (const clip of [CONTEXT_CARD_ANSWER_CHARS, EXPLAIN_FIELD_CHARS, GRADE_FIELD_CHARS]) {
    assert.ok(clip >= 400 && clip <= MAX_CARD_TEXT_CHARS / 2, String(clip));
  }
});

// ── quiz-explain ──────────────────────────────────────────────────────────

test("quiz-explain: ten cards and three fields at the door's cap reach the model as under 16,000 characters", async () => {
  const cards = Array.from({ length: EXPLAIN_CARDS }, (_, i) => ({
    question: long(`Card ${i} question opens here.`, 1000),
    answer: long(`Card ${i} answer opens here.`, 2950),
  }));
  // As much card as the door lets through: it counts each card as JSON.
  const size = cards.reduce((n, c) => n + JSON.stringify(c).length, 0);
  assert.ok(size > 39_000 && size <= MAX_PACK_TEXT_CHARS, String(size));
  const { content } = await ask("quiz-explain", {
    question: long("Which membrane does osmosis cross?", MAX_CARD_TEXT_CHARS),
    chosenAnswer: long("The chosen option opens here.", MAX_CARD_TEXT_CHARS),
    correctAnswer: long("The correct option opens here.", MAX_CARD_TEXT_CHARS),
    flashcards: cards,
  });
  assert.ok(content.length < 16_000, `${content.length} characters of user content`);
  // Clipped, not dropped: the start of every field and of every card is there.
  assert.ok(content.startsWith("Question: Which membrane does osmosis cross?"));
  assert.ok(content.includes('Student chose: "The chosen option opens here.'));
  assert.ok(content.includes('Correct answer: "The correct option opens here.'));
  for (let i = 0; i < EXPLAIN_CARDS; i++) {
    assert.ok(content.includes(`Q: Card ${i} question opens here.`), `card ${i} question`);
    assert.ok(content.includes(` | A: Card ${i} answer opens here.`), `card ${i} answer`);
  }
  assert.ok(content.endsWith(EXPLAIN_ASK));
});

test("quiz-explain: the cards are chosen on their whole text and clipped afterwards", async () => {
  // Thirteen cards, so three are left out. The only one about the question
  // says so in its last words, past where the clip cuts it.
  const cards = Array.from({ length: 13 }, (_, i) => ({
    question: `Card ${i} question opens here.`,
    answer: long(`Card ${i} answer opens here.`, 2900, i === 12 ? "Plasmolysis zebrafish." : ""),
  }));
  const { content } = await ask("quiz-explain", {
    question: "What does plasmolysis do to a zebrafish cell?",
    chosenAnswer: "It swells.",
    correctAnswer: "It shrinks.",
    flashcards: cards,
  });
  assert.ok(content.includes("Q: Card 12 question opens here. | A: Card 12 answer opens here."), "the matching card is in");
  assert.ok(!content.includes("zebrafish."), "and is clipped like the others");
  assert.equal(content.split("\nQ: ").length - 1, EXPLAIN_CARDS);
  assert.ok(content.length < 16_000, `${content.length}`);
});

test("quiz-explain: a request made of ordinary cards sends the provider the body it always did", async () => {
  const cards = Array.from({ length: EXPLAIN_CARDS }, (_, i) => ({
    question: `What is the role of organelle number ${i} in a plant cell, in a sentence?`.padEnd(80, "?"),
    answer: `Organelle ${i} moves water across the membrane toward the side holding more solute, which is what keeps the cell turgid.`.padEnd(160, "."),
  }));
  const body = {
    question: "Which way does water move in osmosis?",
    chosenAnswer: "Toward less solute.",
    correctAnswer: "Toward more solute.",
    flashcards: cards,
  };
  const { provider, content } = await ask("quiz-explain", body);
  assert.equal(
    content,
    `Question: ${body.question}
Student chose: "${body.chosenAnswer}"
Correct answer: "${body.correctAnswer}"

Flashcards from their study pack, for context:
${cards.map((f) => `Q: ${f.question} | A: ${f.answer}`).join("\n")}

${EXPLAIN_ASK}`,
  );
  assert.equal(provider.max_tokens, 200);
  assert.equal(provider.messages.length, 1);
  // A field exactly at the clip is not touched either.
  const edge = await ask("quiz-explain", { ...body, question: "q".repeat(EXPLAIN_FIELD_CHARS) });
  assert.ok(edge.content.startsWith(`Question: ${"q".repeat(EXPLAIN_FIELD_CHARS)}\nStudent chose:`));
});

// ── study-plan ────────────────────────────────────────────────────────────

test("study-plan: twelve 3,000-character cards reach the model as under 16,000 characters", async () => {
  const cards = Array.from({ length: STUDY_PLAN_CARDS }, (_, i) => ({
    question: long(`Card ${i} question opens here.`, 3000),
    answer: "Short.",
  }));
  const { content } = await ask(
    "study-plan",
    { flashcards: cards, packTitle: "Osmosis", totalCards: 12, daysLeft: 3, hardCount: 4, unstudied: 8 },
    "Day 1: Monday 5\nGo through the forgotten cards for twenty minutes.",
  );
  assert.ok(content.length < 16_000, `${content.length} characters of user content`);
  for (let i = 0; i < STUDY_PLAN_CARDS; i++) {
    assert.ok(content.includes(`\n${i + 1}. Card ${i} question opens here.`), `card ${i}`);
  }
  assert.ok(content.includes("Write a 3-day study plan."));
});

test("study-plan: ordinary cards are listed exactly as they were", async () => {
  const cards = Array.from({ length: STUDY_PLAN_CARDS }, (_, i) => ({
    question: `What does organelle number ${i} do in a plant cell?`,
    answer: "It moves water.",
  }));
  const { content } = await ask(
    "study-plan",
    { flashcards: cards, packTitle: "Osmosis", totalCards: 12, daysLeft: 3 },
    "Day 1: Monday 5\nGo through the forgotten cards for twenty minutes.",
  );
  assert.ok(
    content.includes(
      `The cards to plan around, most in need of work first:\n${cards.map((f, i) => `${i + 1}. ${f.question}`).join("\n")}\n\nWrite a 3-day study plan.`,
    ),
  );
});

// ── grade ─────────────────────────────────────────────────────────────────

test("grade: a 4,000-character question and model answer are clipped, and the student's answer is sent whole", async () => {
  const userAnswer = long("The student's answer opens here.", MAX_MESSAGE_CHARS, "And it ends here!");
  const { content } = await ask(
    "grade",
    {
      question: long("The question opens here.", MAX_CARD_TEXT_CHARS),
      correctAnswer: long("The model answer opens here.", MAX_CARD_TEXT_CHARS),
      userAnswer,
    },
    GRADE_REPLY,
  );
  assert.ok(content.length < 8_000, `${content.length} characters of user content`);
  assert.ok(content.startsWith("Flashcard question: The question opens here."));
  assert.ok(content.includes("\nCorrect answer: The model answer opens here."));
  assert.ok(content.endsWith(`\nStudent's answer: ${userAnswer}\n\nGrade the student's answer.`));
});

test("grade: an ordinary card is graded on the message it always was", async () => {
  const body = {
    question: "What is osmosis?",
    correctAnswer: "Water moving across a membrane toward more solute.",
    userAnswer: "Water moves.",
  };
  const { provider, content } = await ask("grade", body, GRADE_REPLY);
  assert.equal(
    content,
    `Flashcard question: ${body.question}
Correct answer: ${body.correctAnswer}
Student's answer: ${body.userAnswer}

Grade the student's answer.`,
  );
  assert.equal(provider.max_tokens, 250);
});
