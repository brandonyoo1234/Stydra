/**
 * The three primitives every AI route now reads its own response through, and
 * the parse in front of them.
 *
 * The rule they encode: a field is usable if a student could read it, and a
 * field that reaches React unusable is not a bad render but a thrown error.
 * The parse's rule is narrower: it reads what `JSON.parse` reads, exactly as
 * `JSON.parse` reads it, and has a second reading only for text `JSON.parse`
 * refused — see tests/a-quoted-term-is-text.test.ts for the screens that ride
 * on it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { arrayItems, displayText, objectFields, parseModelJson } from "../lib/model-json";

test("a string is itself, trimmed", () => {
  assert.equal(displayText("  hello  "), "hello");
});

test("whitespace is nothing", () => {
  assert.equal(displayText(""), null);
  assert.equal(displayText("   \n\t "), null);
});

test("a finite number is readable, an infinite one isn't", () => {
  assert.equal(displayText(1859), "1859");
  assert.equal(displayText(0), "0");
  assert.equal(displayText(-2.5), "-2.5");
  assert.equal(displayText(NaN), null);
  assert.equal(displayText(Infinity), null);
});

test("nothing else is text", () => {
  // `String({})` is "[object Object]", which is worse in front of a student
  // than the field being absent.
  for (const junk of [null, undefined, {}, [], true, false, () => "x"]) {
    assert.equal(displayText(junk), null, String(junk));
  }
});

test("objectFields accepts only plain objects", () => {
  assert.deepEqual(objectFields({ a: 1 }), { a: 1 });
  assert.equal(objectFields([1, 2]), null);
  assert.equal(objectFields(null), null);
  assert.equal(objectFields("{}"), null);
  assert.equal(objectFields(7), null);
});

test("arrayItems turns a non-list into an empty list rather than throwing", () => {
  assert.deepEqual(arrayItems([1, 2]), [1, 2]);
  assert.deepEqual(arrayItems(undefined), []);
  assert.deepEqual(arrayItems({ length: 2 }), []);
  assert.deepEqual(arrayItems("ab"), []);
});

// ── parseModelJson ─────────────────────────────────────────────────────────

/** What `JSON.parse` throws for `text` — the error `parseModelJson` must hand on. */
function refusal(text: string): Error {
  try {
    JSON.parse(text);
  } catch (e) {
    return e as Error;
  }
  throw new Error(`the fixture parses: ${text}`);
}

test("JSON that parses is read exactly as JSON.parse reads it", () => {
  const valid = [
    '{"t":"card","question":"What is \\"opportunity cost\\"?","answer":"The next-best option."}',
    '{"a":"C:\\\\","b":"\\\\\\"","c":"\\u0022quoted\\u0022","d":"tab\\tnewline\\n"}',
    '{"t":"concept","term":"「機会費用」","definition":"選ばなかった最善の選択肢。"}',
    '{\n  "questions": [ { "q": "희소성", "o": ["a", "b"], "n": 1.5e3 } ]\n}',
    JSON.stringify({ answer: 'He wrote "C:\\" and then \\"x\\"', list: ['"', "\\", '","', '":"'] }),
    "[]",
    "7",
    "null",
  ];
  for (const text of valid) assert.deepEqual(parseModelJson(text), JSON.parse(text), text);
});

test("a string that parses on its own is not reread", () => {
  // The case that tells "strict first" from "repair first": nothing follows the
  // closing quote, so the second reading would take it for a quote inside the
  // string and leave the string open.
  assert.equal(parseModelJson('"稀缺性"'), "稀缺性");
  assert.equal(parseModelJson('"稀缺性"', { cutOff: true }), "稀缺性");
});

test("a term quoted with a bare quote is read as text, where the model put it", () => {
  assert.deepEqual(
    parseModelJson('{"t":"card","question":"罗宾斯强调什么？","answer":"强调的是"选择"——而不是金钱。"}'),
    { t: "card", question: "罗宾斯强调什么？", answer: '强调的是"选择"——而不是金钱。' },
  );
  // Opening the string, and right before the next quote: `""绝对优势"与…"`.
  assert.deepEqual(
    parseModelJson('{"question":""绝对优势"与"比较优势"的区别？"}'),
    { question: '"绝对优势"与"比较优势"的区别？' },
  );
});

test("a fullwidth comma or colon after a quoted term is text, not the end of the string", () => {
  // What Chinese punctuates with. Only the ASCII four end a string.
  assert.deepEqual(
    parseModelJson('{"a":"所谓"机会成本"，即"次优"：代价。"}'),
    { a: '所谓"机会成本"，即"次优"：代价。' },
  );
});

test("an escape the model did write stays one quote", () => {
  // Mixed in one string with quotes it didn't escape. Read again as a bare
  // quote, `\"` would become a backslash and a string that ends.
  assert.deepEqual(
    parseModelJson('{"a":"他说\\"好\\"，又说"行"。"}'),
    { a: '他说"好"，又说"行"。' },
  );
});

test("when neither reading works, what JSON.parse threw is what is thrown", () => {
  // A quoted term followed by an ASCII comma reads as the end of its string —
  // the case the second reading gets wrong — and prose was never JSON at all.
  // A caller's catch still means "not JSON" and nothing else.
  for (const text of [
    '{"a":"分为"甲", "乙"两派"}',
    "Sure — here are your cards.",
    '{"a":1,}',
    "",
  ]) {
    const expected = refusal(text);
    assert.throws(() => parseModelJson(text), (e: unknown) => {
      assert.ok(e instanceof SyntaxError, `threw ${String(e)}`);
      assert.equal(e.message, expected.message, text);
      return true;
    });
  }
});

test("a reply cut at the ceiling is only ever read strictly", () => {
  // Cut after `写成 {"a"}`, the second reading finds a string end and a closing
  // brace the model never wrote — `{"a` as the whole article. Half an answer
  // passed off as a whole one.
  const cut = '{"title":"空集","content":"空集写成 {"a"}';
  assert.deepEqual(
    parseModelJson(cut),
    { title: "空集", content: '空集写成 {"a' },
    "the fixture no longer shows the hazard the flag exists for",
  );
  assert.throws(() => parseModelJson(cut, { cutOff: true }), (e: unknown) => {
    assert.equal((e as Error).message, refusal(cut).message);
    return true;
  });
  // A reply that wasn't cut is read both ways, flag or no flag.
  assert.deepEqual(parseModelJson('{"a":"称"选择"。"}', { cutOff: false }), { a: '称"选择"。' });
});
