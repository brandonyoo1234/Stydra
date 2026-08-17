/**
 * Where the model put the envelope is not something a student's article may
 * depend on.
 *
 * /api/deepdive asks for "ONLY the article in this exact JSON format, nothing
 * else", and models mostly comply. Mostly: the same model, on the same account,
 * writes "Sure — here's your deep dive:" in front of the JSON often enough that
 * lib/grade-answer.ts already cuts its object out by braces for exactly that
 * reason. The deep-dive reading did not, and one introductory sentence was
 * enough to turn every branch below it inside out.
 *
 * `JSON.parse` threw, because a sentence and an object is not JSON. Nothing was
 * readable, so the stop-reason branch was asked and said end_turn. The
 * "is this still the wrapper we asked for" check looked at character zero, found
 * a letter, and concluded prose — so the reply went back as the article, and the
 * client wrote it into `deepdives`. What the student opened, then and on every
 * visit afterwards, was
 *
 *   Sure — here's your deep dive:
 *   ```json
 *   {"title":"The empty set is not nothing","content":"A set is a box…
 *
 * with the month's Pro count spent on it and no way to tell the screen it was
 * wrong. The article was in there the whole time.
 *
 * So the rule this file holds, in both directions:
 *
 *   1. A whole envelope is the article inside it, whatever the model wrote
 *      around it — before, after, fenced, or all three.
 *   2. Nothing that comes back as an article is ever the envelope's own source,
 *      wherever in the reply that envelope sat.
 *
 * The fixtures are a cross product rather than a list, because the bug was not
 * any one reply — it was that the reading's answer depended on an offset. The
 * article the fixtures carry is about set notation, so it is full of braces: a
 * real article that says `{1, 2, 3}` must survive a reading that hunts for
 * braces, and the outermost pair has to be the envelope's rather than the
 * prose's.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { readDeepDive } from "../lib/deepdive-answer";

/** The title the route offers when the model didn't write one. */
const FALLBACK = "Deep dive: Sets";

const TITLE = "The empty set is not nothing";
const ARTICLE =
  "A set is a box, and the box is not the things in it.\n\n" +
  "Write the empty set {} and you have written a box with nothing inside — which is itself a thing, and can go inside another box. {{}} is a box holding an empty box, and it is not empty.\n\n" +
  "Key takeaway: {1, 2, 3} and {3, 2, 1} are the same set, because a box has no order.";

/** The envelope the prompt asks for, holding a whole article. */
const WRAPPER = JSON.stringify({ title: TITLE, content: ARTICLE });

/** A Messages response carrying `text`, stopped for `stop`. */
function answer(text: string, stop = "end_turn"): unknown {
  return {
    id: "msg_01",
    type: "message",
    role: "assistant",
    model: "claude-sonnet-4-6",
    content: [{ type: "text", text }],
    stop_reason: stop,
    usage: { input_tokens: 940, output_tokens: 1180 },
  };
}

/**
 * What a model puts around JSON it was told to put nothing around.
 *
 * Every one of these has been seen from a model asked for a bare object. They
 * are the whole point: the reading's answer must be the same under all of them.
 */
const AROUND: Record<string, (json: string) => string> = {
  "nothing around it": (json) => json,
  "a code fence": (json) => "```json\n" + json + "\n```",
  "a sentence in front": (json) => `Sure — here's your deep dive:\n\n${json}`,
  "a sentence in front of a fence": (json) =>
    "Sure — here's your deep dive:\n\n```json\n" + json + "\n```",
  "a sentence after": (json) => `${json}\n\nLet me know if you'd like this in more depth.`,
  "a sentence either side": (json) =>
    `Here's the article you asked for:\n\n${json}\n\nHope that helps!`,
};

// ── 1. A whole envelope is the article inside it ───────────────────────────

for (const [where, wrap] of Object.entries(AROUND)) {
  test(`a whole wrapper with ${where} is still the article`, () => {
    assert.deepEqual(readDeepDive(answer(wrap(WRAPPER)), FALLBACK), {
      ok: true,
      title: TITLE,
      content: ARTICLE,
    });
  });
}

test("a whole wrapper introduced by a sentence is the article at the ceiling too", () => {
  // A wrapper that parsed is a wrapper that closed, and that does not stop being
  // true because the model said hello first.
  assert.deepEqual(readDeepDive(answer(AROUND["a sentence in front"](WRAPPER), "max_tokens"), FALLBACK), {
    ok: true,
    title: TITLE,
    content: ARTICLE,
  });
});

test("an article that is genuinely full of braces is prose, not a broken wrapper", () => {
  // The other side of the rule. Cutting an object out by its outermost braces
  // finds a pair in any article about set notation, and a reading that called
  // that a broken envelope would refuse the very article it was asked for.
  assert.deepEqual(readDeepDive(answer(ARTICLE), FALLBACK), {
    ok: true,
    title: FALLBACK,
    content: ARTICLE,
  });
});

// ── 2. Nothing that comes back as an article is the envelope's source ──────

/**
 * Envelopes that hold no readable article — cut off, broken, or empty.
 *
 * Each is a real ending: a `max_tokens` stop mid-string, an unescaped quote in
 * the prose, a `content` that arrived as an object, a wrapper with the field
 * missing entirely.
 */
const NOT_AN_ARTICLE: Record<string, string> = {
  "cut mid-article": '{"title":"The empty set is not nothing","content":"A set is a box, and the box is not the th',
  "cut mid-title": '{"title":"The empty set is not n',
  // The prompt names `title` first and the model usually writes it first, but
  // not always — and a cut wrapper that never reached `title` is the same
  // failure. Both orders are here because a reading that recognises the envelope
  // by one of its two field names recognises half the envelopes there are.
  "cut mid-article, with content written first":
    '{"content":"A set is a box, and the box is not the th',
  "cut on the opening brace": "{",
  "broken by an unescaped quote": `{"title":"${TITLE}","content":"He called it "the empty box", and the name stuck."}`,
  "pretty-printed and broken by an unescaped quote":
    `{\n  "title": "${TITLE}",\n  "content": "He called it "the empty box", and the name stuck."\n}`,
  "a content field that came back as an object": JSON.stringify({ title: TITLE, content: { intro: "…" } }),
  "no content field at all": JSON.stringify({ title: TITLE }),
  "an empty content field": '{"content":""}',
  "an empty object": "{}",
};

/** Does this look like the JSON the route asked for rather than an article? */
function looksLikeSource(content: string): string | null {
  if (content.trimStart().startsWith("{")) return "it starts with the opening brace of the wrapper";
  const key = /"(title|content)"\s*:/.exec(content);
  if (key) return `it carries the wrapper's own ${key[0]} field`;
  return null;
}

for (const [what, json] of Object.entries(NOT_AN_ARTICLE)) {
  for (const [where, wrap] of Object.entries(AROUND)) {
    test(`a wrapper ${what}, with ${where}, is never saved as an article`, () => {
      for (const stop of ["end_turn", "max_tokens", "stop_sequence"]) {
        const r = readDeepDive(answer(wrap(json), stop), FALLBACK);
        if (!r.ok) continue;
        const why = looksLikeSource(r.content);
        assert.equal(
          why,
          null,
          `saved as the student's article on a ${stop} stop, but ${why}: ${JSON.stringify(r.content.slice(0, 90))}`,
        );
      }
    });
  }
}

test("a wrapper the ceiling cut, introduced by a sentence, is a ceiling and says so", () => {
  // "truncated" is the one reason the student can act on — a narrower topic fits
  // — so a real ceiling hit must not be demoted to "try again" just because the
  // model wrote a line of greeting first.
  for (const cut of [
    "cut mid-article",
    "cut mid-title",
    "cut mid-article, with content written first",
    "cut on the opening brace",
  ]) {
    assert.deepEqual(
      readDeepDive(answer(AROUND["a sentence in front"](NOT_AN_ARTICLE[cut]), "max_tokens"), FALLBACK),
      { ok: false, reason: "truncated" },
      cut,
    );
  }
});

test("a broken wrapper introduced by a sentence is a retry, not an article", () => {
  // The whole bug in one assertion. Every word of the article is in there and
  // none of it is extractable without guessing, so the honest answer is the same
  // one the reading already gave when the model skipped the greeting.
  for (const broken of [
    "cut mid-title",
    "cut mid-article, with content written first",
    "broken by an unescaped quote",
    "pretty-printed and broken by an unescaped quote",
    "a content field that came back as an object",
    "no content field at all",
    "an empty content field",
    "an empty object",
  ]) {
    assert.deepEqual(
      readDeepDive(answer(AROUND["a sentence in front"](NOT_AN_ARTICLE[broken]), "end_turn"), FALLBACK),
      { ok: false, reason: "unreadable" },
      broken,
    );
  }
});
