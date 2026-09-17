/**
 * Which model each call asks for, and the one call allowed to ask for the
 * expensive one.
 *
 * There are thirteen calls to api.anthropic.com in this app, and until now each
 * one carried its own copy of the model name as a string literal — twelve of
 * "claude-haiku-4-5-20251001" and one of the pack generator's stronger model.
 * Two things go wrong with thirteen copies and neither one announces itself:
 *
 *  - A model that is renamed, retired or upgraded has to be found by grep, and
 *    the copy that is missed goes on asking for something that no longer
 *    answers. That is a 404 from the provider, which lib/ai-error turns into
 *    `ai_unavailable` — a sentence a student reads as "Stydra is broken", on
 *    whichever one feature nobody thought to change.
 *  - The expensive model is one copy-paste away from a route that doesn't need
 *    it. Building a new feature by copying app/api/generate is the obvious way
 *    to build one, and it brings the strong model along; every request that
 *    route ever serves then costs several times what its job is worth, and
 *    nothing anywhere says so.
 *
 * So the names live in lib/ai-error, beside the deadlines that were already
 * described in terms of them, and this file checks that no call site spells one
 * itself. The scan reads source text, which can be fooled — but the mistake it
 * guards against is a route written by copying the shape of another route, and
 * the shape is what it reads.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { AI_GENERATE_MODEL, AI_MODEL } from "../lib/ai-error";
import { sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** The two names a `model:` field is allowed to be given. */
const NAMES = ["AI_MODEL", "AI_GENERATE_MODEL"];

/**
 * Every `model:` field in the tree, as [where, what it was given].
 *
 * `model:` is unambiguous here — the only `model` in the app that isn't part of
 * the word "model-json" or a sentence of English prose is the field of an
 * Anthropic request body. Comments come out first, because two files say "the
 * whole model:" in a docblock and a guard that counts those is a guard that
 * reports call sites nobody can edit.
 *
 * The value runs to whatever ends it — a comma, a closing brace or paren, or
 * the end of the line. Not just the comma: `{ model: AI_MODEL }` is a perfectly
 * ordinary way to write the last property of an object, and reading `AI_MODEL }`
 * as the name would fail the rule below over a piece of punctuation. Every one
 * of these is one short line inside a `JSON.stringify({…})`, and a value that
 * stopped being one is a value this should report rather than quietly accept.
 */
function modelFields(files: Iterable<[string, string]> = sources()): [string, string][] {
  const found: [string, string][] = [];
  for (const [file, source] of files) {
    const code = withoutComments(source);
    for (const m of code.matchAll(/\bmodel\s*:\s*([^,\n})]*)/g)) {
      found.push([file, m[1].trim()]);
    }
  }
  return found;
}

test("no call site spells a model name — they all ask lib/ai-error for it", () => {
  for (const [file, value] of modelFields()) {
    assert.ok(
      NAMES.includes(value),
      `${file} asks for \`${value}\`. A model name written at the call site is a ` +
        `fourteenth copy to find by grep the day it changes — import AI_MODEL or ` +
        `AI_GENERATE_MODEL from lib/ai-error instead.`,
    );
  }
});

test("every call to the provider is one of the two models, in a known place", () => {
  assert.deepEqual(
    modelFields()
      .map(([file, value]) => `${file}: ${value}`)
      .sort(),
    [
      "app/api/chat/route.ts: AI_MODEL",
      "app/api/deepdive/route.ts: AI_MODEL",
      "app/api/generate/route.ts: AI_GENERATE_MODEL",
      "app/api/grade/route.ts: AI_MODEL",
      "app/api/podcast/route.ts: AI_MODEL",
      "app/api/quiz-explain/route.ts: AI_MODEL",
      "app/api/quiz/route.ts: AI_MODEL",
      // Two: the photo solver reads the image, then answers from what it read.
      "app/api/solve/route.ts: AI_MODEL",
      "app/api/solve/route.ts: AI_MODEL",
      "app/api/study-plan/route.ts: AI_MODEL",
      "app/api/try/route.ts: AI_GENERATE_MODEL",
      "lib/reminders.ts: AI_MODEL",
      "lib/vision-extract.ts: AI_MODEL",
    ],
    "a call to the model appeared, moved, or changed which model it asks for",
  );
});

/**
 * Named as its own rule rather than left to the list above, because it is a
 * rule and not an inventory: the list says what is true today, this says what
 * has to stay true. A second route on the strong model is a decision about
 * money, and it should have to be made here rather than arrived at by paste.
 */
test("only the pack generator and the public demo of it reach for the strong model", () => {
  // The demo was added on purpose: it is six cards, capped per visitor and per
  // day, and a demo that shows the cheap model's cards is selling the wrong
  // product. See the docblock at the top of app/api/try/route.ts.
  const strong = modelFields()
    .filter(([, value]) => value === "AI_GENERATE_MODEL")
    .map(([file]) => file)
    .sort();
  assert.deepEqual(strong, ["app/api/generate/route.ts", "app/api/try/route.ts"]);
});

test("both names are model ids, and they are two different models", () => {
  // Not a check that the id is *current* — nothing here can know that. A check
  // that it is the shape of an id at all, so an empty string, a `undefined`
  // that stringified, or a half-finished edit can't ship as one.
  for (const [name, id] of [["AI_MODEL", AI_MODEL], ["AI_GENERATE_MODEL", AI_GENERATE_MODEL]]) {
    assert.match(id, /^claude-[a-z0-9-]+$/, `${name} is not the shape of a model id`);
  }
  assert.notEqual(
    AI_MODEL,
    AI_GENERATE_MODEL,
    "the two tiers have collapsed into one model — either the short calls just got " +
      "expensive, or the pack generator just got worse at its job",
  );
});

/**
 * The tree passes every rule above, so it can no longer tell whether the scan
 * works or looks at nothing. These are the shapes it no longer has.
 */
test("a model spelled at the call site is found however it is written", () => {
  const fixture: [string, string][] = [
    ["a.ts", `body: JSON.stringify({ model: "claude-haiku-4-5-20251001", max_tokens: 1 })`],
    ["b.ts", `body: JSON.stringify({\n  model:"claude-sonnet-4-6",\n})`],
    ["c.ts", `const MODEL = "claude-x";\nbody: JSON.stringify({ model: MODEL })`],
    // A name in prose is not a call site: this one is the docblock shape that
    // made the first version of this scan report two library files.
    ["d.ts", `/** These two functions are the whole model: one invite each. */\nexport const x = 1;`],
    ["e.ts", `body: JSON.stringify({ model: AI_MODEL, max_tokens: 1 })`],
  ];
  assert.deepEqual(modelFields(fixture), [
    ["a.ts", `"claude-haiku-4-5-20251001"`],
    ["b.ts", `"claude-sonnet-4-6"`],
    ["c.ts", "MODEL"],
    ["e.ts", "AI_MODEL"],
  ]);
});
