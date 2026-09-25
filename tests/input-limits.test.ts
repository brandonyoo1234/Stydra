/**
 * The size checks that stand between a POST body and a paid API call.
 *
 * Every one of these routes costs money per request and is reachable with a
 * valid token and curl, so "the client wouldn't send that" isn't a limit.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkText,
  checkCards,
  checkTopic,
  requestCount,
  MAX_NOTES_CHARS,
  MAX_PACK_TEXT_CHARS,
} from "../lib/input-limits";
import { apiRoutes } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** null means accepted; otherwise the status the caller would return. */
const status = (result: Response | null) => (result === null ? null : result.status);

test("text within the cap is accepted, including exactly at it", () => {
  assert.equal(status(checkText("a".repeat(20_000), MAX_NOTES_CHARS, "notes")), null);
  assert.equal(status(checkText("a".repeat(MAX_NOTES_CHARS), MAX_NOTES_CHARS, "notes")), null);
});

test("one character over the cap is refused", () => {
  assert.equal(status(checkText("a".repeat(MAX_NOTES_CHARS + 1), MAX_NOTES_CHARS, "notes")), 413);
});

test("a pasted textbook is refused rather than sent to the model", () => {
  assert.equal(status(checkText("a".repeat(2_000_000), MAX_NOTES_CHARS, "notes")), 413);
});

test("empty, blank, missing and wrong-typed text are all rejected as bad requests", () => {
  for (const value of ["", "   \n\t ", undefined, null, 12345, {}, []]) {
    assert.equal(
      status(checkText(value, MAX_NOTES_CHARS, "notes")),
      400,
      `expected 400 for ${JSON.stringify(value)}`
    );
  }
});

test("a missing field is named; an oversized one states both sizes", async () => {
  const missing = await checkText(undefined, MAX_NOTES_CHARS, "notes")!.json();
  assert.match(missing.error, /notes/i);

  // Knowing it's 1.2M against a 400k limit is what tells someone to split the
  // upload; the field name adds nothing when the route takes one.
  const oversized = await checkText("a".repeat(MAX_NOTES_CHARS + 1), MAX_NOTES_CHARS, "notes")!.json();
  assert.match(oversized.error, /\d/);
});

test("a topic is bounded at both ends, and anything that isn't one is refused", async () => {
  // The third guard the prompt rule below accepts, so it is held to the same
  // standard as the other two: a size it chose, and a 400 for a non-string.
  assert.equal(status(checkTopic("abc")), null);
  // Two characters is a whole subject in Chinese, Japanese and Korean.
  assert.equal(status(checkTopic("化学")), null);
  assert.equal(status(checkTopic("물리")), null);
  assert.equal(status(checkTopic("a".repeat(200))), null);
  for (const value of ["a", "   a   ", "化", "", "a".repeat(201), "a".repeat(2_000_000), undefined, null, 12345, {}, ["cells"]]) {
    assert.equal(status(checkTopic(value)), 400, `expected 400 for ${JSON.stringify(value)?.slice(0, 20)}`);
  }
  const refused = await checkTopic("a")!.json();
  assert.equal(refused.code, "topic_length");
  assert.deepEqual(refused.vars, { min: 2, max: 200 });
});

const card = { question: "q".repeat(80), answer: "a".repeat(120) };

test("an absent card list is fine — the field is optional", () => {
  assert.equal(status(checkCards(undefined, 200, MAX_PACK_TEXT_CHARS, "flashcards")), null);
  assert.equal(status(checkCards(null, 200, MAX_PACK_TEXT_CHARS, "flashcards")), null);
});

test("a normal pack passes", () => {
  assert.equal(status(checkCards(Array(24).fill(card), 200, MAX_PACK_TEXT_CHARS, "flashcards")), null);
});

test("too many cards is refused", () => {
  assert.equal(status(checkCards(Array(201).fill(card), 200, MAX_PACK_TEXT_CHARS, "flashcards")), 413);
});

test("a small number of enormous cards is refused too", () => {
  // The count check alone would wave this through: one card, half a million
  // characters, straight into the prompt.
  const huge = [{ question: "x".repeat(500_000), answer: "y" }];
  assert.equal(status(checkCards(huge, 200, MAX_PACK_TEXT_CHARS, "flashcards")), 413);
});

test("something that isn't an array is a bad request", () => {
  assert.equal(status(checkCards("nope", 200, MAX_PACK_TEXT_CHARS, "flashcards")), 400);
  assert.equal(status(checkCards({ length: 3 }, 200, MAX_PACK_TEXT_CHARS, "flashcards")), 400);
});

/**
 * `checkText` is not only a size cap — it is the one place a route learns that a
 * field is a string at all. It returns 400 for anything that isn't one, so past
 * that line the value is proven, and treating it as unproven costs something.
 *
 * `/api/quiz` was interpolating `JSON.stringify(flashcards, null, 2)` into its
 * prompt on a field `checkText` had already refused a non-string for. The deck
 * reached the model as a single quoted line with every newline spelled `\n` and
 * every quotation mark inside a card spelled `\"`, instead of as the block of
 * cards the client had joined. The `null, 2` is the tell: an indent argument
 * does nothing to a string, and was written for the array the field looks like
 * and isn't. Every quiz in the app is built from that one prompt, so every quiz
 * paid for the escaping in tokens and asked the model to read through it.
 *
 * The class is wider than the escape sequences — it is a route holding a proof
 * and then not using it — but this is the shape it takes in a prompt, and a
 * prompt is where it costs money.
 */
test("a field a route has proved is a string is not encoded as if it weren't", () => {
  let proven = 0;
  const routes = new Set<string>();

  for (const [path, code] of apiRoutes()) {
    const src = withoutComments(code);
    for (const call of src.matchAll(/\bcheckText\(\s*(\w+)\s*,/g)) {
      const field = call[1];
      proven++;
      routes.add(path);
      // `JSON.stringify({ … })` on a request body is the normal thing and does
      // not match: this is the field on its own, which is the double encoding.
      assert.doesNotMatch(
        src,
        new RegExp(`JSON\\.stringify\\(\\s*${field}\\b`),
        `${path} encodes "${field}" as JSON after checkText proved it is already a string`,
      );
    }
  }

  assert.ok(proven >= 8, `only ${proven} proven string fields found, so this proves nothing`);
  assert.ok(routes.size >= 5, `only ${routes.size} routes checked`);
});

/**
 * What a route sends the model is built from names the route worked out, not
 * from fields it was handed.
 *
 * The test above says a field a guard has proved is a string must not be
 * re-encoded. This is the other half: a field no guard has looked at must not
 * reach the prompt at all. Task #27 capped the fields that look big — notes,
 * flashcards, topics, message — and left the ones that look small, and "looks
 * small" is a property of our client rather than of a request. Every one of
 * these routes takes a valid JWT and curl.
 *
 * What that bought:
 *
 *  - `/api/quiz` capped the deck at 40,000 characters and interpolated `title`
 *    on the line above it, unbounded. Same on `/api/deepdive`, `/api/podcast`
 *    and `/api/study-plan`. A cap with an uncapped field beside it is a cap
 *    only against the client that was already obeying it.
 *  - `/api/quiz-explain` quoted both answers into the prompt AND ranked the
 *    student's deck against them, so an unbounded one was paid for twice.
 *  - `/api/study-plan` guarded one field of ten. The other nine were numbers
 *    our own screen had counted with `.length`, which is exactly why nobody
 *    looked: they cannot be anything else, until the request simply doesn't
 *    send them. Then the prompt read "Total flashcards: undefined" and, on the
 *    line that decides what gets written, "Write a NaN-day study plan" — a
 *    generation the student had already been charged for.
 *
 * So the rule is about where a value came from rather than about how big it
 * looks. A name bound straight off the request body either passed `checkText`,
 * `checkCards` or `checkTopic`, or it does not appear in a template literal.
 * Reading it through something first — `coerceTitle`, `dayKey`,
 * `coerceLocale`, a local that clamps a count — satisfies this by
 * construction, because what gets interpolated is then the name of the
 * reading and not the name of the field.
 */
test("a request field reaches a prompt only through a guard or a reading", () => {
  let fields = 0;
  const routes = new Set<string>();

  for (const [path, code] of apiRoutes()) {
    const src = withoutComments(code);

    // Derived, not assumed to be "body": /api/solve calls its `parsed`, and a
    // guard that only knows one spelling passes that route without looking.
    const parsedAs = /\b(\w+)\s*=\s*await\s+(?:req|request)\.json\(\)/.exec(src)?.[1];
    if (!parsedAs) continue;
    routes.add(path);

    // `checkTopic` takes the field alone, so its name ends at the `)`.
    const guarded = new Set(
      [...src.matchAll(/\bcheck(?:Text|Cards|Topic)\(\s*(\w+)\s*[,)]/g)].map((m) => m[1]),
    );

    const taken = new Set<string>();
    // `const { a, b } = body`, which wraps across lines on the longer routes.
    for (const at of src.matchAll(new RegExp(`\\b(?:const|let)\\s*\\{([^}]*)\\}\\s*=\\s*${parsedAs}\\b`, "g"))) {
      for (const part of at[1].split(",")) {
        // `{ a: b }` binds b; `{ a = 1 }` binds a.
        const name = part.split(":").pop()!.split("=")[0].trim();
        if (/^\w+$/.test(name)) taken.add(name);
      }
    }
    // The same thing one field at a time. Ending at the semicolon is what tells
    // a pass-through from a reading: `body?.stream === true` is a boolean this
    // route worked out, and `coerceTitle(body.title, "")` is a bounded string.
    for (const at of src.matchAll(new RegExp(`\\b(?:const|let)\\s+(\\w+)\\s*=\\s*${parsedAs}\\s*\\??\\.\\s*\\w+\\s*;`, "g"))) {
      taken.add(at[1]);
    }

    // Followed through a rename, to a fixed point. `const { title: raw } =
    // body` and then `const title = raw` is the same field twice, and a guard
    // that only reads the destructure sees a name nothing interpolates and a
    // name nothing took. Whatever proved the first name proves the second.
    for (let again = true; again; ) {
      again = false;
      for (const at of src.matchAll(/\b(?:const|let)\s+(\w+)\s*=\s*(\w+)\s*;/g)) {
        if (!taken.has(at[2]) || taken.has(at[1])) continue;
        taken.add(at[1]);
        if (guarded.has(at[2])) guarded.add(at[1]);
        again = true;
      }
    }

    const unproven = [...taken].filter((name) => !guarded.has(name));
    fields += taken.size;

    // Innermost first, so `${langNote ? `\n\n${langNote}` : ""}` is read as the
    // one value it prints rather than as the condition around it.
    for (const slot of src.matchAll(/\$\{[^{}]*\}/g)) {
      // The body itself, interpolated without ever being given a name.
      assert.doesNotMatch(
        slot[0], new RegExp(`\\b${parsedAs}\\b`),
        `${path} puts the request body straight into ${slot[0].slice(0, 60)}`,
      );
      for (const name of unproven) {
        assert.doesNotMatch(
          slot[0], new RegExp(`\\b${name}\\b`),
          `${path} puts "${name}" into ${slot[0].slice(0, 60)} with nothing having bounded it — guard it with checkText, or read it through something that returns a size you chose`,
        );
      }
    }
  }

  assert.ok(routes.size >= 10, `only ${routes.size} routes read a request body, so this proves nothing`);
  assert.ok(fields >= 25, `only ${fields} body fields found across them`);
});

/**
 * The eight numbers `/api/study-plan` prints into a prompt it pays for.
 *
 * Every one is a `.length` our own screen counted, which is exactly why they
 * went in untouched. The two shapes that matter are the ones a client cannot
 * produce and a request can: a field that isn't sent, and a number below zero.
 */
const notACount: [string, unknown][] = [
  ["an absent field", undefined],
  ["null", null],
  ["an empty string", ""],
  ["a string of spaces", "  "],
  ["an empty array", []],
  ["false", false],
  ["true", true],
  ["an object", {}],
  ["a word", "twelve"],
  ["a number written as text", "12"],
  ["NaN", NaN],
  ["Infinity", Infinity],
];
for (const [name, value] of notACount) {
  test(`${name} is not a count`, () => {
    assert.equal(requestCount(value), 0);
  });
}

test("a count is floored at zero, because an exam date outlives its exam", () => {
  // getDaysUntilExam returns -3 three days after the exam, and the date stays
  // set on the screen with the button beside it. The prompt asked the model for
  // a "-3-day study plan".
  assert.equal(requestCount(-3), 0);
  assert.equal(requestCount(-0.5), 0);
});

test("a count keeps the number it was given", () => {
  assert.equal(requestCount(0), 0);
  assert.equal(requestCount(1), 1);
  assert.equal(requestCount(42), 42);
  // Whole cards and whole days. A fraction is neither, and truncating is the
  // reading that can't invent a card that isn't there.
  assert.equal(requestCount(4.9), 4);
});
