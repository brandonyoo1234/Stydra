/**
 * Every ceiling on how much the model may write, and the script it writes in.
 *
 * Thirteen calls to the provider carry a `max_tokens`, and each one was chosen
 * by somebody reading the output and deciding it was enough: 250 for a sentence
 * of feedback, 1200 for a study plan, 8000 for a whole pack. All of those
 * numbers were read in English. All of those calls also append
 * `languageInstruction`, which tells the model to answer in something else.
 *
 * A token is a piece of a vocabulary fitted mostly to English, so the same
 * content costs a different number of them per script. Measured on
 * lib/demo-packs — the same study pack professionally translated into all ten
 * locales, which is the one identical-content corpus this app has — Sinhala is
 * 3.19x English and Hindi 2.47x. So the Sinhala student, who is the first
 * audience this product was taken to, was being handed English's ceiling: a
 * 40-card pack needs about 9,300 tokens and was allowed 8,000.
 *
 * And nothing catches it. `max_tokens` doesn't fail the request — the model
 * stops mid-object and says so in `stop_reason`, which none of these routes
 * read. lib/jsonl-stream drops the unterminated final line, /upload saves what
 * arrived as a finished pack, and the student's monthly quota is spent. Short,
 * silent, and paid for.
 *
 * So `outputTokens` converts a call site's English budget into the budget for
 * the language the answer will be written in, and this file checks that every
 * ceiling in the tree goes through it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCALES } from "../lib/i18n/config";
import { outputTokens } from "../lib/i18n/content-language";
import { skipString, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

/**
 * The property value beginning at `start`, up to whatever ends it.
 *
 * A comma, a closing brace or paren, or the end of the line — but only one that
 * belongs to the object, which is why this is a walk and not a character class.
 * The value this whole file exists to recognise is `outputTokens(2000, language)`,
 * and `[^,\n})]*` reads that as `outputTokens(2000`: it stops at the comma
 * between the two arguments, which is inside the value rather than after it. A
 * scan that truncates the thing it is checking for reports a violation on every
 * correctly written call site.
 */
function valueAt(code: string, start: number): string {
  let depth = 0;
  let i = start;
  for (; i < code.length; i++) {
    const c = code[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(code, i); continue; }
    if (c === "(") depth++;
    else if (c === ")") { if (depth === 0) break; depth--; }
    else if (depth === 0 && (c === "," || c === "}" || c === "\n")) break;
  }
  return code.slice(start, i).trim();
}

/**
 * Every `max_tokens` field in the tree, as [where, what it was given].
 *
 * Comments come out first: four files describe this ceiling in prose, and a
 * guard that reports a docblock is a guard that reports work nobody can do.
 *
 * The colon is what makes `max_tokens` a field rather than a mention, which is
 * how the string in `stop_reason === "max_tokens"` stays out of the results —
 * two lines from a real ceiling, in the file that reads that stop reason.
 */
function tokenCeilings(files: Iterable<[string, string]> = sources()): [string, string][] {
  const found: [string, string][] = [];
  for (const [file, source] of files) {
    const code = withoutComments(source);
    for (const m of code.matchAll(/\bmax_tokens\s*:\s*/g)) {
      found.push([file, valueAt(code, m.index + m[0].length)]);
    }
  }
  return found;
}

/**
 * The ceilings that are not about the student's language.
 *
 * lib/vision-extract transcribes a photograph or a scan. Whatever is on that
 * page is in whatever language it was written in — the student's locale has no
 * say in it, and the file appends no language instruction. Its ceiling is also
 * the one in the app that already handles being hit: `readTranscription` reads
 * `stop_reason` and returns `truncated`, which /upload shows. It is exempt
 * because it is a different problem that was already solved, not because it is
 * too awkward to convert.
 *
 * lib/ai-health asks each model for one token of "hi" to learn whether it
 * answers at all. It sends no language instruction and nobody reads the reply;
 * the status code is the whole result. A ceiling of 1 keeps that probe at a
 * fraction of a cent every two hours, and sizing it for Sinhala would pay for
 * a reply nobody reads.
 */
const NOT_IN_THE_READER_S_LANGUAGE = new Set(["lib/vision-extract.ts", "lib/ai-health.ts"]);

test("every ceiling on language-instructed output is sized for that language", () => {
  for (const [file, value] of tokenCeilings()) {
    if (NOT_IN_THE_READER_S_LANGUAGE.has(file)) continue;
    // A ceiling may be clamped below what its language would get — /api/try's
    // is, because its `language` is whatever an anonymous body says — but the
    // number being clamped still has to be the language-sized one.
    const sized = value.replace(/^Math\.min\(\s*/, "");
    assert.ok(
      sized.startsWith("outputTokens("),
      `${file} caps the answer at \`${value}\`. That number is however much ` +
        `English needs; this call asks for the answer in the student's language, ` +
        `which can cost nearly four times as much. Wrap it: outputTokens(${value}, language).`,
    );
  }
});

// Twelve, not thirteen: the reminder cron's subject line was the thirteenth
// until it stopped being written by a model at all. See lib/reminders.ts. Then
// fourteen, with the health check's two one-token probes, which size nothing
// for a language because they ask for none.
test("the fourteen ceilings, and the English budget each one keeps", () => {
  assert.deepEqual(
    tokenCeilings()
      .map(([file, value]) => `${file}: ${value}`)
      .sort(),
    [
      // The tutor, and /solve's solution below: 700 more English tokens only
      // when the screen asked for a whiteboard (w67, lib/whiteboard/reply.ts),
      // still converted for the language like every other ceiling.
      "app/api/chat/route.ts: outputTokens(board ? 1000 + BOARD_EXTRA_TOKENS : 1000, language)",
      "app/api/deepdive/route.ts: outputTokens(2000, language)",
      // The pack generator. The largest budget in the app, and the one whose
      // truncation the student pays a monthly generation for. `language` rather
      // than `body?.language` since the body moved into buildGenerateRequest,
      // which is handed the same value; a notes pack and a topic pack share it.
      "app/api/generate/route.ts: outputTokens(8000, language)",
      "app/api/grade/route.ts: outputTokens(250, language)",
      "app/api/podcast/route.ts: outputTokens(2000, language)",
      "app/api/quiz-explain/route.ts: outputTokens(200, language)",
      "app/api/quiz/route.ts: outputTokens(3000, language)",
      // Two: the photo solver reads the image, then answers from what it read.
      "app/api/solve/route.ts: outputTokens(1000, language)",
      "app/api/solve/route.ts: outputTokens(board ? 2000 + BOARD_EXTRA_TOKENS : 2000, language)",
      "app/api/study-plan/route.ts: outputTokens(1200, language)",
      // The one public ceiling, so the one clamped: unclamped, a body naming
      // 'si' bought 5,070 tokens of demo. A real Sinhala demo measured 1,456.
      "app/api/try/route.ts: Math.min(outputTokens(1300, language), 3000)",
      // The health check's probe of each model: one token and no language. The
      // second exemption above, listed here for the same reason as the first.
      "lib/ai-health.ts: 1",
      "lib/ai-health.ts: 1",
      // The exemption above, named here too so it can't disappear unnoticed.
      "lib/vision-extract.ts: maxTokens",
    ],
    "a call to the model appeared, moved, or changed how much it lets the model write",
  );
});

test("an English call site gets exactly the number it wrote down", () => {
  // The point of the wrapper is that it costs the author nothing: the number in
  // the source stays the number the request carries, for the language it was
  // measured in. Anything else and every budget in the app silently moved.
  for (const budget of [40, 200, 250, 1000, 1200, 1300, 2000, 3000, 8000]) {
    assert.equal(outputTokens(budget, "en"), budget);
  }
});

test("a language nobody named is charged English's ceiling", () => {
  // Same default as languageInstruction, which is what makes the pair coherent:
  // no instruction to write in another language, no allowance for one. An
  // unknown value must not resolve to `undefined` and multiply to NaN, which is
  // a max_tokens the provider rejects — a 400 on every request from a client
  // that sent a locale we don't ship.
  for (const value of [undefined, null, "", "klingon", "EN", 7, {}, ["si"]]) {
    assert.equal(outputTokens(1000, value), 1000, `\`${JSON.stringify(value)}\` did not fall back`);
  }
});

test("every locale the app ships has a measured cost, and none is under English", () => {
  for (const locale of LOCALES) {
    const cost = outputTokens(1000, locale) / 1000;
    assert.ok(
      Number.isFinite(cost) && cost >= 1,
      `${locale} has no entry in the cost table — outputTokens gave ${cost}x English. ` +
        `A locale added to config.ts needs measuring here, or its students get ` +
        `English's ceiling for prose that doesn't fit in it.`,
    );
    // Whole tokens only. `max_tokens: 3600.0000000000005` is not a request.
    assert.ok(Number.isInteger(outputTokens(1327, locale)), `${locale} produced a fractional ceiling`);
  }
});

/**
 * The measurement that decided the numbers, kept as a test so it stays true.
 *
 * A 40-card Sinhala pack — the Max plan's upper end, and the shape the ceiling
 * was cutting — came to roughly 9,300 output tokens when the app's own Sinhala
 * demo pack was counted with the provider's token counter and scaled to 40
 * cards. That is the number 8,000 had to clear.
 */
test("the largest pack in the most expensive script fits under its ceiling", () => {
  assert.ok(
    outputTokens(8000, "si") >= 9_300,
    "a 40-card Sinhala pack measures ~9,300 tokens; the ceiling is now " +
      `${outputTokens(8000, "si")}, which cuts it off again`,
  );
  // And the cheap end, where the ratio bites hardest because the budget is
  // small: 200 tokens is 2-3 English sentences and about 63 Sinhala ones'
  // worth. The quiz explanation was ending mid-word.
  assert.ok(outputTokens(200, "si") >= 700, "quiz-explain still can't finish a Sinhala sentence");
});

/**
 * The tree passes every rule above, so it can no longer tell whether the scan
 * reads source or reads nothing. These are the shapes it no longer has.
 */
test("a bare ceiling is found however it is written", () => {
  const fixture: [string, string][] = [
    ["a.ts", `body: JSON.stringify({ model: AI_MODEL, max_tokens: 8000 })`],
    ["b.ts", `body: JSON.stringify({\n  max_tokens:200,\n})`],
    ["c.ts", `const CAP = 1000;\nbody: JSON.stringify({ max_tokens: CAP })`],
    // Prose is not a call site: this is the docblock shape four files have.
    ["d.ts", `/** Beyond this the pack doesn't get better — max_tokens: 8000. */\nexport const x = 1;`],
    // Nor is the name of the stop reason, which is the string vision-extract
    // compares against two lines from its own ceiling.
    ["e.ts", `return { truncated: body?.stop_reason === "max_tokens" };`],
    ["f.ts", `body: JSON.stringify({ max_tokens: outputTokens(2000, language), stream: true })`],
  ];
  assert.deepEqual(tokenCeilings(fixture), [
    ["a.ts", "8000"],
    ["b.ts", "200"],
    ["c.ts", "CAP"],
    ["f.ts", "outputTokens(2000, language)"],
  ]);
});
