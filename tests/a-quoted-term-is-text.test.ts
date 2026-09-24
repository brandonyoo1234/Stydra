/**
 * A term the model put in quotes is part of the sentence, not the end of it.
 *
 * In Chinese the model marks a term with a straight `"` and doesn't escape it —
 * `"answer":"强调的是"选择"——…"` — and every reader of a model's JSON used
 * `JSON.parse`, which ends the string at that quote and throws the whole object
 * away. Measured on production's prompts with claude-sonnet-4-6: a Chinese pack
 * the model wrote with 8 steps, 11 terms and 26 cards reached the screen as 1, 9
 * and 17, and on a second run 7 / 12 / 23 reached it as 0 / 11 / 18. The
 * signed-out demo wrote 6 cards and showed 1, and on the next run 0 — which the
 * route read as a generation that produced nothing, and voided. One of two
 * Chinese deep dives came back unreadable. Japanese, Korean and Sinhala were
 * whole everywhere: 「」, or quotes the model did escape.
 *
 * Every reader goes through `parseModelJson` now (lib/model-json.ts; its own
 * contract is in tests/model-json.test.ts), and this file holds each place that
 * reads to the same three things. The quoted terms arrive — every item, with the
 * quotes where the model put them. A reply the ceiling cut is still cut: the
 * second reading never turns half an item into a whole one. And a line that
 * already parsed reads exactly as it did.
 *
 * The demo reply below is the real one, from the run that showed 0 of 6. The
 * quiz's own version of all this is in tests/quiz-order.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { readDeepDive } from "../lib/deepdive-answer";
import { readGrade } from "../lib/grade-answer";
import { createJsonObjectStream } from "../lib/jsonl-stream";
import { parseModelJson } from "../lib/model-json";
import { UNTITLED_PACK } from "../lib/pack-name";
import { coercePack } from "../lib/pack-shape";
import { TRUNCATED_LINE, isKeptItem } from "../lib/pack-stream";
import { relayTextDeltas } from "../lib/sse-relay";
import { sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** /try's reply on the run the visitor saw 0 cards of, as the model wrote it. */
const DEMO_LINES = [
  '{"t":"title","title":"稀缺性、机会成本与市场"}',
  '{"t":"card","question":"罗宾斯对经济学的经典定义强调的核心是什么，而不是金钱？","answer":"强调的是"选择"——经济学研究人类行为如何在目的与具有不同用途的稀缺手段之间做出取舍。"}',
  '{"t":"card","question":"机会成本为什么只算"次优选择"的价值，而不是把所有放弃的选项加总？","answer":"因为机会成本衡量的是做出某一选择时所放弃的最高价值替代方案，而非全部被放弃选项的总和；只有最优的那个被舍弃，才构成真正的代价。"}',
  '{"t":"card","question":"理性决策为什么应该忽略沉没成本？","answer":"沉没成本是已经发生且无法收回的支出，与未来的决策结果无关；理性决策应"向前看"，只考虑未来可改变的成本与收益。"}',
  '{"t":"card","question":"PPF（生产可能性边界）通常向外凸出，这一形状反映了什么经济规律？","answer":"反映了"机会成本递增"规律——资源并非同样适合生产所有商品，随着某种商品产量不断增加，每多生产一单位所放弃的另一种商品数量会越来越多。"}',
  '{"t":"card","question":"亚当·斯密提出"看不见的手"时，他是否认为市场永远完美？","answer":"不是。斯密同样关注垄断和商人合谋抬高价格的危险，"看不见的手"描述的是个人自利行为在一般情况下促进社会整体利益的机制，而非对市场的无条件背书。"}',
  '{"t":"card","question":""绝对优势"与"比较优势"的本质区别是什么？","answer":"绝对优势指一国在某商品上的生产效率更高；比较优势指一国生产该商品的机会成本更低。即使一国在所有商品上都具有绝对优势，各国仍应按比较优势进行专业化分工和贸易。"}',
];
const DEMO = DEMO_LINES.join("\n");

type Item = { t?: unknown; question?: unknown; answer?: unknown };

/** What a screen reading the stream receives, fed `size` characters at a time. */
function items(text: string, size: number): Item[] {
  const out: Item[] = [];
  const scan = createJsonObjectStream((o) => out.push(o as Item));
  for (let i = 0; i < text.length; i += size) scan.push(text.slice(i, i + size));
  scan.flush();
  return out;
}

const cardsIn = (xs: Item[]) => xs.filter((x) => x.t === "card");

/** One Anthropic SSE frame. */
function frame(obj: unknown): string {
  return `event: x\ndata: ${JSON.stringify(obj)}\n\n`;
}
const delta = (text: string) => frame({ type: "content_block_delta", delta: { type: "text_delta", text } });
const CEILING = frame({ type: "message_delta", delta: { stop_reason: "max_tokens" } });

/** Run the relay the way /try and /api/generate run it, collecting what it emitted. */
async function relay(text: string, size: number, ...after: string[]) {
  const chunks: string[] = [];
  for (let i = 0; i < text.length; i += size) chunks.push(delta(text.slice(i, i + size)));
  chunks.push(...after);
  const encoder = new TextEncoder();
  let i = 0;
  const reader = {
    async read() {
      if (i < chunks.length) return { done: false, value: encoder.encode(chunks[i++]) };
      return { done: true, value: undefined };
    },
  } as unknown as ReadableStreamDefaultReader<Uint8Array>;
  const out: string[] = [];
  const result = await relayTextDeltas(reader, (t) => out.push(t), isKeptItem);
  return { ...result, text: out.join("") };
}

/** A Messages response carrying `text`, stopped for `stop`. */
function answer(text: string, stop = "end_turn"): unknown {
  return { content: [{ type: "text", text }], stop_reason: stop };
}

// ── The stream every pack screen reads ─────────────────────────────────────

test("every card of the Chinese demo reaches the screen, with its quotes", () => {
  for (const line of DEMO_LINES.slice(1)) {
    assert.throws(() => JSON.parse(line), SyntaxError, `the premise is gone — this card parses strictly: ${line}`);
  }
  // A token at a time, a few characters at a time, and all at once: where the
  // chunks fall can't decide which cards survive.
  for (const size of [1, 7, 64, DEMO.length]) {
    const got = items(DEMO, size);
    assert.equal(got.length, DEMO_LINES.length, `fed ${size} at a time`);
    assert.equal(cardsIn(got).length, 6, `fed ${size} at a time`);
    // Written back out with its quotes left bare, each item is the line the
    // model wrote, to the byte: nothing dropped, added or moved, and every
    // quote is where the model put it.
    got.forEach((item, i) => {
      assert.equal(JSON.stringify(item).replaceAll('\\"', '"'), DEMO_LINES[i], `item ${i}, fed ${size} at a time`);
    });
  }
  assert.equal(cardsIn(items(DEMO, 7))[5].question, '"绝对优势"与"比较优势"的本质区别是什么？');
});

test("the route keeps the Chinese demo it used to void", async () => {
  // `kept` is what /try releases the visitor's demo on and what /api/generate
  // hands a student's pack back on. On this reply it was false: the scan the
  // relay runs threw every card away, the route called six cards nothing, and
  // the page — reading the same bytes the same way — showed none.
  for (const size of [3, 40]) {
    const r = await relay(DEMO, size);
    assert.equal(r.kept, true, `delivered ${size} at a time`);
    // The relay reads the text; it doesn't rewrite it. What the browser gets
    // is what the model wrote, bare quotes and all.
    assert.equal(r.text, DEMO);
  }
});

test("a card the ceiling cut is still not a card", () => {
  // Every place the last card can be cut, followed by what the route appends
  // when the model ran out of room. The five whole cards arrive, the notice
  // arrives, and the half card doesn't — however its quotes happen to pair up.
  const whole = items(DEMO, 7);
  const lastOpen = DEMO.lastIndexOf("\n{") + 1;
  const lastClose = DEMO.lastIndexOf("}");
  for (let cut = lastOpen; cut < lastClose; cut++) {
    const got = items(DEMO.slice(0, cut) + TRUNCATED_LINE, 7);
    assert.deepEqual(got, [...whole.slice(0, 6), { t: "truncated" }], `cut at ${cut - lastOpen} of the last card`);
  }
});

test("a demo cut inside its first card is still nothing, and still released", async () => {
  const firstOpen = DEMO.indexOf("\n{") + 1;
  const firstClose = DEMO.indexOf("}", firstOpen);
  for (let cut = firstOpen; cut < firstClose; cut++) {
    const r = await relay(DEMO.slice(0, cut), 9, CEILING);
    assert.equal(r.ceiling, true);
    assert.equal(r.kept, false, `cut at ${cut - firstOpen} of the first card`);
  }
});

test("a line that already parsed comes out exactly as JSON.parse reads it", () => {
  const valid = [
    '{"t":"card","question":"什么是\\"机会成本\\"？","answer":"放弃的最优选项。"}',
    '{"t":"card","question":"路径 C:\\\\ 与 \\u0022引号\\u0022","answer":"反斜杠\\\\\\"再引号"}',
    '{"t":"concept","term":"機会費用","definition":"「選ばなかった」最善の選択肢。"}',
    '{"t":"step","step":2,"heading":"희소성","content":"\\"기회비용\\"은 포기한 것 중 최선이다."}',
    '{"t":"card","question":"What is \\"scarcity\\"?","answer":"Wants, \\"unlimited\\"; means, not."}',
  ];
  assert.deepEqual(items(valid.join("\n"), 5), valid.map((l) => JSON.parse(l)));
});

// ── Deep dive ──────────────────────────────────────────────────────────────

/** Shaped like the Chinese article that failed: fenced, pretty-printed, bare quotes. */
const ARTICLE_REPLY =
  '```json\n{\n  "title": "稀缺性与机会成本",\n  "content": "那么，"已买好的电影票"是沉没成本还是机会成本？\\n\\n很多学生为已花的钱"计较"，做出糟糕决策。"\n}\n```';
const ARTICLE = '那么，"已买好的电影票"是沉没成本还是机会成本？\n\n很多学生为已花的钱"计较"，做出糟糕决策。';

test("a Chinese deep dive with quoted terms is an article, not an unreadable one", () => {
  assert.throws(() => JSON.parse(ARTICLE_REPLY.replace(/```json|```/g, "")), SyntaxError);
  assert.deepEqual(readDeepDive(answer(ARTICLE_REPLY), "FALLBACK"), {
    ok: true,
    title: "稀缺性与机会成本",
    content: ARTICLE,
  });
  // The same article with its quotes escaped reads the same, as it always did.
  const escaped = JSON.stringify({ title: "稀缺性与机会成本", content: ARTICLE });
  assert.deepEqual(readDeepDive(answer(escaped), "FALLBACK"), readDeepDive(answer(ARTICLE_REPLY), "FALLBACK"));
});

test("a Chinese deep dive the ceiling cut is reported as cut, wherever it was cut", () => {
  for (let cut = 1; cut < ARTICLE_REPLY.length; cut++) {
    assert.deepEqual(
      readDeepDive(answer(ARTICLE_REPLY.slice(0, cut), "max_tokens"), "FALLBACK"),
      { ok: false, reason: "truncated" },
      `cut at ${cut}: ${JSON.stringify(ARTICLE_REPLY.slice(0, cut))}`,
    );
  }
  // The cut that would fool the second reading: stopped just after a quoted
  // `{"a"}`, which reads as a closed wrapper whose article is `空集写成 {"a`.
  const fooled = '{"title":"空集","content":"空集写成 {"a"}';
  assert.deepEqual(readDeepDive(answer(fooled, "max_tokens"), "FALLBACK"), { ok: false, reason: "truncated" });
});

// ── Grade ──────────────────────────────────────────────────────────────────

/**
 * Written to hold the case rather than taken from a run: the Chinese grades
 * measured quoted with `'` and parsed. The feedback prompt is the deep dive's
 * model and the same language, so the day it quotes with `"` is not far off.
 */
const GRADE_REPLY =
  '```json\n{\n  "verdict": "partial",\n  "feedback": "你抓住了"机会成本"的核心，但还要说明为什么只计入"最高价值"的放弃项。"\n}\n```';

test("a Chinese grade with quoted terms is a grade, not nobody's", () => {
  assert.throws(() => JSON.parse(GRADE_REPLY.replace(/```json|```/g, "")), SyntaxError);
  assert.deepEqual(readGrade(answer(GRADE_REPLY)), {
    verdict: "partial",
    feedback: '你抓住了"机会成本"的核心，但还要说明为什么只计入"最高价值"的放弃项。',
  });
  const escaped = JSON.stringify({ verdict: "partial", feedback: "说明\"最高价值\"。" });
  assert.deepEqual(readGrade(answer(escaped)), { verdict: "partial", feedback: '说明"最高价值"。' });
});

test("a Chinese grade the ceiling cut is still nobody's", () => {
  for (let cut = 1; cut < GRADE_REPLY.length; cut++) {
    assert.equal(readGrade(answer(GRADE_REPLY.slice(0, cut), "max_tokens")), null, `cut at ${cut}`);
  }
});

// ── /api/generate without a stream ─────────────────────────────────────────

test("a Chinese pack read whole keeps every step, term and card", () => {
  // The route's non-streaming reading, as the route writes it. Its own guard
  // below holds the route to this line; a reply that hit the ceiling never
  // reaches it, so there is no cut case to read here.
  const reply =
    '{"title":"稀缺性","study_guide":[{"step":1,"heading":"什么是"稀缺性"","content":"经济学的一切问题都源于"稀缺性"：资源有限。"}],' +
    '"key_concepts":[{"term":"机会成本","definition":"所放弃的"次优选择"的价值。"}],' +
    '"flashcards":[{"question":"理性决策应如何对待沉没成本？","answer":"应"向前看"，忽略它。"},{"question":""看不见的手"是什么？","answer":"自利促进整体利益的机制。"}]}';
  assert.throws(() => JSON.parse(reply), SyntaxError);
  assert.deepEqual(coercePack(parseModelJson(reply), UNTITLED_PACK), {
    title: "稀缺性",
    study_guide: [{ step: 1, heading: '什么是"稀缺性"', content: '经济学的一切问题都源于"稀缺性"：资源有限。' }],
    key_concepts: [{ term: "机会成本", definition: '所放弃的"次优选择"的价值。' }],
    flashcards: [
      { question: "理性决策应如何对待沉没成本？", answer: '应"向前看"，忽略它。' },
      { question: '"看不见的手"是什么？', answer: "自利促进整体利益的机制。" },
    ],
  });
});

// ── That nothing reading a model goes back to JSON.parse ───────────────────

test("no reader of a model's reply parses it with JSON.parse", () => {
  // `proseText` and `readProse` are how a file gets at what a model wrote, so a
  // file calling one is a file reading a model. `JSON.parse` there is the bug
  // this file is about, back again — in a reader nobody has measured in Chinese.
  const readers = sources()
    .filter(([rel]) => rel !== "lib/model-json.ts")
    .map(([rel, raw]) => [rel, withoutComments(raw)] as const)
    .filter(([, code]) => /\b(?:proseText|readProse)\(/.test(code));
  assert.ok(readers.length >= 8, `only ${readers.length} readers found — the scan stopped finding them`);
  const strict = readers.filter(([, code]) => /\bJSON\.parse\(/.test(code)).map(([rel]) => rel);
  assert.deepEqual(strict, [], "these read a model's JSON strictly, and lose every item a Chinese quote is in");

  // The stream never calls `proseText` — it is fed text — so it is named here.
  const stream = withoutComments(src("lib/jsonl-stream.ts"));
  assert.doesNotMatch(stream, /\bJSON\.parse\(/, "the pack stream parses strictly again");
  assert.match(stream, /\bparseModelJson\(/);

  const callers = sources()
    .filter(([, raw]) => /\bparseModelJson\(/.test(withoutComments(raw)))
    .map(([rel]) => rel);
  for (const rel of [
    "app/api/generate/route.ts",
    "lib/deepdive-answer.ts",
    "lib/grade-answer.ts",
    "lib/jsonl-stream.ts",
    "lib/quiz-answer.ts",
  ]) {
    assert.ok(callers.includes(rel), `${rel} no longer reads through parseModelJson`);
  }
  assert.match(
    withoutComments(src("app/api/generate/route.ts")),
    /coercePack\(parseModelJson\(/,
    "the non-streaming pack is no longer read the way the stream is",
  );
});
