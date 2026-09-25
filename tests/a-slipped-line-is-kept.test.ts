/**
 * A card the model wrote whole, with one slip in its punctuation, reaches the
 * student — and nothing that is not a whole card gets in behind it.
 *
 * A live Korean topic pack (w20, 광합성) wrote its sixth card as
 * `{"t":"t":"card",…}`. Its braces balance, so the scan found it; JSON.parse
 * refused it, the stray-quote reading had nothing to change, and the line was
 * dropped with no sign. The student got 24 of the 25 cards they were promised
 * and nothing said so. A live English pack (w18, World War I) did the same with
 * its first card. Both lines are below exactly as the model sent them.
 *
 * lib/jsonl-stream now undoes two slips whose meaning is not in doubt, a key
 * written twice and a comma before a closing brace, and keeps what that
 * produces only if it is a whole pack item. Everything else a repair could
 * produce is refused and counted in `unreadable`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { createJsonObjectStream } from "../lib/jsonl-stream";
import { coerceCard } from "../lib/pack-shape";
import { isKeptItem } from "../lib/pack-stream";

/** Everything a fresh stream emits for `chunks`, and how many it could not read. */
function run(...chunks: string[]): { items: unknown[]; unreadable: number } {
  const items: unknown[] = [];
  const s = createJsonObjectStream((o) => items.push(o));
  for (const c of chunks) s.push(c);
  s.flush();
  return { items, unreadable: s.unreadable };
}

/** w20 live, ko 광합성, the card the student never got. Verbatim. */
const KO_DOUBLED =
  '{"t":"t":"card","question":"광합성의 전체 반응식을 완성하시오: 6CO₂ + 6H₂O + 빛에너지 → ?","answer":"C₆H₁₂O₆ + 6O₂"}';
const KO_CARD = { t: "card", question: "광합성의 전체 반응식을 완성하시오: 6CO₂ + 6H₂O + 빛에너지 → ?", answer: "C₆H₁₂O₆ + 6O₂" };
/** The card after it in the same stream, which was always read. Verbatim. */
const KO_NEXT =
  '{"t":"card","question":"광합성에서 방출되는 O₂는 CO₂와 H₂O 중 어디에서 유래하는가?","answer":"H₂O(물)에서 유래한다. 명반응의 광분해 과정에서 물이 분해될 때 O₂가 방출된다."}';

/** w18 live, en World War I, the pack's first card. Verbatim. */
const EN_DOUBLED =
  '{"t":"t":"card","question":"What are the four long-term causes of World War I captured by the acronym MAIN?","answer":"Militarism, Alliance systems, Imperialism, and Nationalism."}';

/**
 * w20 live, zh 化学: a card whose question quotes a phrase with bare `"`s.
 * Strict JSON refuses it and the stray-quote reading has always kept it.
 * Verbatim.
 */
const ZH_BARE_QUOTES =
  '{"t":"card","question":"勒夏特列原理中，"平衡向减弱改变的方向移动"是否意味着能完全抵消外部改变？","answer":"不能完全抵消。平衡移动只能减弱（部分抵消）外部改变的影响，不能完全消除，体系最终在新的平衡位置稳定下来。"}';

test("the live Korean card with its key written twice reaches the screen", () => {
  assert.throws(() => JSON.parse(KO_DOUBLED), "the fixture is no longer the line JSON.parse refused");
  assert.deepEqual(run(`${KO_DOUBLED}\n`), { items: [KO_CARD], unreadable: 0 });
  // And in the stream it arrived in: in order, with its neighbour, whole.
  const { items } = run(`${KO_DOUBLED}\n${KO_NEXT}\n`);
  assert.deepEqual(items, [KO_CARD, JSON.parse(KO_NEXT)]);
});

test("the live English card with its key written twice reaches the screen", () => {
  const { items, unreadable } = run(`\`\`\`json\n${EN_DOUBLED}\n\`\`\`\n`);
  assert.equal(unreadable, 0);
  assert.deepEqual(items, [
    {
      t: "card",
      question: "What are the four long-term causes of World War I captured by the acronym MAIN?",
      answer: "Militarism, Alliance systems, Imperialism, and Nationalism.",
    },
  ]);
});

test("a repaired card arrives however the stream is cut up", () => {
  const whole = `${KO_DOUBLED}\n${KO_NEXT}\n`;
  const expected = run(whole).items;
  const oneAtATime = run(...Array.from(whole)).items;
  assert.deepEqual(oneAtATime, expected);
  for (let cut = 1; cut < KO_DOUBLED.length; cut += 7) {
    assert.deepEqual(run(whole.slice(0, cut), whole.slice(cut)).items, expected, `cut at ${cut}`);
  }
});

test("a trailing comma before the closing brace costs nothing", () => {
  // No live line had one in the w18–w20 logs; this is the live Korean card
  // with its key written once and a comma where the model sometimes puts one.
  const trailing = KO_DOUBLED.replace('"t":"t":', '"t":').replace(/}$/, ",}");
  assert.throws(() => JSON.parse(trailing));
  assert.deepEqual(run(`${trailing}\n`), { items: [KO_CARD], unreadable: 0 });
  // Whitespace between them is still the same slip.
  assert.deepEqual(run(`${trailing.replace(",}", ", \n}")}\n`).items, [KO_CARD]);
  // And both slips on one line are both undone.
  assert.deepEqual(run(`${KO_DOUBLED.replace(/}$/, ",}")}\n`).items, [KO_CARD]);
});

test("a doubled key on a line with bare Chinese quotes is read the way the quotes are", () => {
  // The repair finds strings the way the stray-quote reading does, so a bare
  // quote in the question does not make it lose its place.
  const doubled = ZH_BARE_QUOTES.replace('"t":', '"t":"t":');
  const { items, unreadable } = run(`${ZH_BARE_QUOTES}\n${doubled}\n`);
  assert.equal(unreadable, 0);
  assert.equal(items.length, 2);
  assert.deepEqual(items[1], items[0], "the repaired line is not the card the unrepaired one is");
  assert.match(coerceCard(items[1])?.question ?? "", /，"平衡向减弱改变的方向移动"是否/, "the quoted phrase changed");
});

test("half a card is never kept, repaired or not", () => {
  // The live line with its answer gone: the key repair works and what it
  // produces is not a card.
  const noAnswer = KO_DOUBLED.replace(/,"answer":"[^"]*"/, "");
  const emptyAnswer = KO_DOUBLED.replace(/"answer":"[^"]*"/, '"answer":"  "');
  const noQuestion = KO_DOUBLED.replace(/"question":"[^"]*",/, "");
  const trailingHalf = '{"t":"card","question":"광합성이란?",}';
  const objectAnswer = '{"t":"t":"card","question":"광합성이란?","answer":{"a":1}}';
  for (const half of [noAnswer, emptyAnswer, noQuestion, trailingHalf, objectAnswer]) {
    assert.throws(() => JSON.parse(half));
    assert.deepEqual(run(`${half}\n${KO_NEXT}\n`), { items: [JSON.parse(KO_NEXT)], unreadable: 1 }, half);
  }
});

test("a repair that produces something other than a pack item is refused", () => {
  const notItems = [
    '{"a":"a":1}',
    '{"t":"t":"quiz","question":"Q","answer":"A"}',
    '{"question":"question":"Q","answer":"A"}',
    '{"t":"t":"truncated"}',
    '{"t":"title","title":"",}',
    '{"t":"step","step":1,"heading":"H","content":"",}',
    '{"t":"concept","term":"T","definition":"",}',
  ];
  for (const line of notItems) {
    assert.deepEqual(run(`${line}\n`), { items: [], unreadable: 1 }, line);
  }
  // The other three kinds come through whole when they are whole.
  const title = run('{"t":"t":"title","title":"광합성"}\n').items;
  assert.deepEqual(title, [{ t: "title", title: "광합성" }]);
  const step = run('{"t":"step","step":1,"heading":"빛","content":"빛에너지를 흡수한다.",}\n').items;
  assert.deepEqual(step, [{ t: "step", step: 1, heading: "빛", content: "빛에너지를 흡수한다." }]);
  const concept = run('{"t":"concept","term":"term":"엽록체","definition":"광합성이 일어나는 곳"}\n').items;
  assert.deepEqual(concept, [{ t: "concept", term: "엽록체", definition: "광합성이 일어나는 곳" }]);
});

test("a slip whose meaning is in doubt is left unread", () => {
  const doubtful = [
    // Two different strings: "t" is "x" or "card", and nothing says which.
    '{"t":"x":"card","question":"Q","answer":"A"}',
    // Three commas are not a slip of one.
    '{"t":"card","question":"Q","answer":"A",,,}',
    // A missing comma between fields is not one of the two slips.
    '{"t":"card","question":"Q" "answer":"A"}',
    // A value doubled rather than a key.
    '{"t":"card":"card","question":"Q","answer":"A"}',
  ];
  for (const line of doubtful) {
    assert.deepEqual(run(`${line}\n`), { items: [], unreadable: 1 }, line);
  }
});

test("nothing inside a string is repaired", () => {
  // The doubled-key and trailing-comma shapes as text in an answer: the line
  // is repaired for its real trailing comma and the answer comes out as sent.
  const line = '{"t":"card","question":"What does \\"t\\":\\"t\\": mean?","answer":"A key twice, as in {\\"a\\":1,}",}';
  const { items, unreadable } = run(`${line}\n`);
  assert.equal(unreadable, 0);
  assert.deepEqual(items, [{ t: "card", question: 'What does "t":"t": mean?', answer: 'A key twice, as in {"a":1,}' }]);
  // The same between bare Chinese quotes, which ordinary JSON tokenising
  // reads as outside the string: the comma before `]` is the student's list,
  // not a slip, and only the one before the closing brace goes.
  const zh = '{"t":"card","question":"Python 中列表"[1, 2,]"末尾的逗号合法吗？","answer":"合法。",}';
  assert.deepEqual(run(`${zh}\n`), {
    items: [{ t: "card", question: 'Python 中列表"[1, 2,]"末尾的逗号合法吗？', answer: "合法。" }],
    unreadable: 0,
  });
});

test("a line that already parses is passed on exactly as before", () => {
  // The coercers are for repaired lines only. A parsed half card still goes
  // to the screen, whose own coercers drop it, as it always has.
  const half = '{"t":"card","question":"Q"}';
  assert.deepEqual(run(`${half}\n{}\n`), { items: [{ t: "card", question: "Q" }, {}], unreadable: 0 });
  // Bare quotes, as always, through the second reading and not the repair.
  assert.deepEqual(run(`${ZH_BARE_QUOTES}\n`).unreadable, 0);
});

test("unreadable counts what the model wrote, not prose or a cut-off tail", () => {
  // PREMISE CHANGED (w22): this was "closed objects only", and the flush could
  // not tell a tail the ceiling cut from one the model left open and walked
  // away from, so it counted neither. It is told now. A cut is the cut's to
  // report — TRUNCATED_LINE says so to the student — and an object still open
  // when the model said it was done is one it wrote and nobody can read.
  const prose = "Use {curly braces} for a set, and {see below} for the rest.\n";
  const cut = '{"t":"card","question":"What happens when';
  const cutRun = (...chunks: string[]) => {
    const items: unknown[] = [];
    const s = createJsonObjectStream((o) => items.push(o));
    for (const c of chunks) s.push(c);
    s.flush({ cutOff: true });
    return { items, unreadable: s.unreadable };
  };
  assert.deepEqual(cutRun(prose, `${KO_NEXT}\n`, cut), { items: [JSON.parse(KO_NEXT)], unreadable: 0 });
  assert.deepEqual(run(prose, `${KO_NEXT}\n`, cut), { items: [JSON.parse(KO_NEXT)], unreadable: 1 });
  assert.deepEqual(run(prose, `${KO_NEXT}\n`), { items: [JSON.parse(KO_NEXT)], unreadable: 0 });
  assert.equal(run('{"t":"card",,,}\n{"t":"x":"card"}\n').unreadable, 2);
});

test("the route bills a pack whose only card needed the repair, because the screen shows it", () => {
  // /api/generate and /api/try decide on the same scan the screen runs, so a
  // card the screen now keeps is a card the route now counts.
  let kept = false;
  const scan = createJsonObjectStream((o) => {
    if (isKeptItem(o)) kept = true;
  });
  scan.push('{"t":"title","title":"광합성"}\n');
  scan.push(`${KO_DOUBLED}\n`);
  scan.flush();
  assert.equal(kept, true);
  // And a half card it refused is not.
  let halfKept = false;
  const half = createJsonObjectStream((o) => {
    if (isKeptItem(o)) halfKept = true;
  });
  half.push(`${KO_DOUBLED.replace(/,"answer":"[^"]*"/, "")}\n`);
  half.flush();
  assert.equal(halfKept, false);
});
