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
import { closeParen, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** The two names a `model:` field is allowed to be given. */
const NAMES = ["AI_MODEL", "AI_GENERATE_MODEL"];

/**
 * Every `model:` field in the tree that is part of a request, as [where, what
 * it was given].
 *
 * Comments come out first, because two files say "the whole model:" in a
 * docblock and a guard that counts those is a guard that reports call sites
 * nobody can edit. That used to be the whole filter, on the reasoning that the
 * only `model` in the app outside prose was the field of an Anthropic request
 * body. It isn't any more: lib/ai-usage.ts and lib/sse-relay.ts carry the model
 * id *back* from a call, as `model: string | null`, and a scan that reports a
 * type annotation as a call site fails a rule about spending money over a piece
 * of punctuation that cannot spend any.
 *
 * So the filter is the shape of a request instead: every one of the twelve is a
 * line inside a `body: JSON.stringify({…})`, which is also the shape a
 * thirteenth arrives in, because a new route is written by copying an old one.
 * A `model:` that means something else has to be outside that call to escape,
 * and a `model:` that is a request cannot be.
 *
 * The value runs to whatever ends it — a comma, a closing brace or paren, or
 * the end of the line. Not just the comma: `{ model: AI_MODEL }` is a perfectly
 * ordinary way to write the last property of an object, and reading `AI_MODEL }`
 * as the name would fail the rule below over a piece of punctuation. Every one
 * of these is one short line, and a value that stopped being one is a value
 * this should report rather than quietly accept.
 */
function modelFields(files: Iterable<[string, string]> = sources()): [string, string][] {
  const found: [string, string][] = [];
  for (const [file, source] of files) {
    const code = withoutComments(source);
    // The spans a request body occupies. Overlapping rather than merged, so a
    // `model:` inside a nested stringify is still counted exactly once below.
    const bodies: [number, number][] = [];
    for (const m of code.matchAll(/JSON\.stringify\(/g)) {
      const open = m.index + m[0].length - 1;
      bodies.push([open, closeParen(code, open)]);
    }
    for (const m of code.matchAll(/\bmodel\s*:\s*([^,\n})]*)/g)) {
      if (!bodies.some(([from, to]) => m.index > from && m.index < to)) continue;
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
      // Two: the health check asks each model for one token, so a retired id
      // on either tier shows up as "down" and not only as a student's error.
      "lib/ai-health.ts: AI_GENERATE_MODEL",
      "lib/ai-health.ts: AI_MODEL",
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
test("only the pack generator, its public demo and the health check reach for the strong model", () => {
  // The demo was added on purpose: it is six cards, capped per visitor and per
  // day, and a demo that shows the cheap model's cards is selling the wrong
  // product. See the docblock at the top of app/api/try/route.ts.
  const strong = modelFields()
    .filter(([, value]) => value === "AI_GENERATE_MODEL")
    .map(([file]) => file)
    .sort();
  // The health check was added on 2026-09-25, and it spends almost nothing on
  // the strong model: `max_tokens: 1`, a one-word message, and at most one
  // probe a minute on each instance. It asks the strong model because the pack
  // generator is the product. A health check that only tried the cheap model
  // would say "up" while every pack failed.
  assert.deepEqual(strong, ["app/api/generate/route.ts", "app/api/try/route.ts", "lib/ai-health.ts"]);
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
    // Nor is a field that carries the id back out of a call. These two are the
    // shapes lib/sse-relay.ts and lib/ai-usage.ts added, and reporting them
    // failed the money rule over a type.
    ["f.ts", `export type RelayResult = { model: string | null };`],
    ["g.ts", `export function log(route: string, model: string | null | undefined) {}`],
  ];
  assert.deepEqual(modelFields(fixture), [
    ["a.ts", `"claude-haiku-4-5-20251001"`],
    ["b.ts", `"claude-sonnet-4-6"`],
    ["c.ts", "MODEL"],
    ["e.ts", "AI_MODEL"],
  ]);
});
