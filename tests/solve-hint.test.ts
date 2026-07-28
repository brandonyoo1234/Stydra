/**
 * The photo solver's reply, and the prompt that asks for it.
 *
 * Two failures here, both invisible from a type check: a hint truncated to its
 * first line, and a prompt that named the reader's language and then named a
 * different one.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseSolveHint } from "../lib/solve-hint";
import { contentLanguageName, languageInstruction } from "../lib/i18n/content-language";
import { LOCALES, LOCALE_ENGLISH_NAMES, LOCALE_NAMES, type Locale } from "../lib/i18n/config";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

function withoutComments(s: string) {
  return s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
}

// ── The reply ──────────────────────────────────────────────────────────────

test("the three labelled fields come back separately", () => {
  const parsed = parseSolveHint(
    "SUBJECT: Calculus\nPROBLEM: Find the derivative of x²sin(x)\nHINT: Use the product rule.",
  );
  assert.equal(parsed.subject, "Calculus");
  assert.equal(parsed.problem, "Find the derivative of x²sin(x)");
  assert.equal(parsed.hint, "Use the product rule.");
});

test("a hint that runs past one line keeps all of it", () => {
  // The old loop kept the line the label was on and dropped the rest, so a
  // student read a complete-looking sentence with no way to tell there was more.
  const parsed = parseSolveHint(
    [
      "SUBJECT: Physics",
      "PROBLEM: A block slides down a frictionless incline",
      "HINT: Start by drawing a free-body diagram.",
      "Then ask yourself which forces act along the incline, and which don't.",
    ].join("\n"),
  );
  assert.equal(
    parsed.hint,
    "Start by drawing a free-body diagram.\nThen ask yourself which forces act along the incline, and which don't.",
  );
  assert.equal(parsed.subject, "Physics");
});

test("a blank line inside a hint is part of the hint, not the end of it", () => {
  const parsed = parseSolveHint("HINT: First think about units.\n\nThen check your answer.");
  assert.equal(parsed.hint, "First think about units.\n\nThen check your answer.");
});

test("a bolded label is still a label", () => {
  // A model told to print a literal label reaches for emphasis. Nothing started
  // with `HINT:`, so every field came back empty.
  const parsed = parseSolveHint("**SUBJECT:** Algebra\n**PROBLEM:** Solve for x\n**HINT:** Isolate x.");
  assert.equal(parsed.subject, "Algebra");
  assert.equal(parsed.problem, "Solve for x");
  assert.equal(parsed.hint, "Isolate x.");
});

test("a label wearing any other markdown is still a label", () => {
  for (const line of ["## HINT: Try it", "- HINT: Try it", "> HINT: Try it", "**HINT**: Try it", "hint: Try it"]) {
    assert.equal(parseSolveHint(line).hint, "Try it", `not recognised: ${line}`);
  }
});

test("a student is never shown the word SUBJECT", () => {
  // The give-up path — reached whenever no HINT label parsed. It used to print
  // the whole reply verbatim, labels and all, collapsed into one paragraph by
  // the <p> it landed in.
  const parsed = parseSolveHint("__SUBJECT:__ Chemistry\nSomething went sideways here.");
  assert.doesNotMatch(parsed.hint, /SUBJECT/i);
  assert.equal(parsed.hint, "Chemistry\nSomething went sideways here.");
});

test("a hint about grammar can talk about a subject", () => {
  // The colon is what makes a label. Without that line, a hint on English
  // grammar loses its first clause to a parser looking for our own labels.
  const parsed = parseSolveHint("HINT: The subject is the noun doing the verb.\nSubject and object differ.");
  assert.match(parsed.hint, /^The subject is the noun/);
  assert.match(parsed.hint, /Subject and object differ\./);
});

test("a label is only a label at the start of a line", () => {
  // Unanchored, this matches mid-sentence — and the value is then sliced by the
  // match's *length* from the front of the line, so the field fills with the
  // tail of a word and the hint loses the line entirely.
  const parsed = parseSolveHint(
    "HINT: Start with what you know.\nThen re-read the problem: it asks for the rate, not the total.",
  );
  assert.equal(parsed.problem, null);
  assert.match(parsed.hint, /Then re-read the problem: it asks for the rate, not the total\./);
});

test("a reply with no labels at all is shown whole", () => {
  const plain = "Think about what happens to the volume when you double the radius.";
  const parsed = parseSolveHint(plain);
  assert.equal(parsed.hint, plain);
  assert.equal(parsed.subject, null);
  assert.equal(parsed.problem, null);
});

test("a chip is never built from half a parse", () => {
  // Labels but no hint: showing a subject chip above nothing is worse than
  // showing the reply as the hint.
  const parsed = parseSolveHint("SUBJECT: Biology\nPROBLEM: Name the organelle");
  assert.equal(parsed.subject, null);
  assert.equal(parsed.problem, null);
  assert.equal(parsed.hint, "Biology\nName the organelle");
});

test("a hint that talks about the problem is still all hint", () => {
  // Each label is claimed once, so a later line that reads like one isn't.
  const parsed = parseSolveHint(
    "PROBLEM: Integrate x·e^x\nHINT: Pick u and dv carefully.\nProblem: choosing u = e^x sends you in circles.",
  );
  assert.equal(parsed.problem, "Integrate x·e^x");
  assert.match(parsed.hint, /sends you in circles/);
});

test("an empty label leaves the field empty rather than the word", () => {
  const parsed = parseSolveHint("SUBJECT:\nPROBLEM:\nHINT: Just try it.");
  assert.equal(parsed.subject, null);
  assert.equal(parsed.problem, null);
  assert.equal(parsed.hint, "Just try it.");
});

test("a reply that isn't a string doesn't take the screen down", () => {
  // `readApi` asserts the shape rather than checking it, so this is reachable.
  for (const bad of [null, undefined, 42, {}, []]) {
    assert.equal(parseSolveHint(bad).hint, "");
  }
});

test("asterisks inside a hint survive", () => {
  assert.equal(parseSolveHint("HINT: substitute u = 2*x").hint, "substitute u = 2*x");
});

test("the solve screen shows a multi-line hint as more than one line", () => {
  const code = withoutComments(src("app/solve/page.tsx"));
  assert.match(code, /parseSolveHint\(data\.hint\)/, "the screen still parses the hint itself");
  assert.doesNotMatch(code, /startsWith\("HINT:"\)/, "the old line-only parser is still there");
  assert.match(code, /whitespace-pre-line[^>]*>\{hint\}/, "the hint collapses to one paragraph");
});

// ── The prompt ─────────────────────────────────────────────────────────────

test("the solve prompt names the reader's language, not one language forever", () => {
  const code = src("app/api/solve/route.ts");
  assert.doesNotMatch(code, /each label in Sinhala/, "the prompt still hardcodes one language");
  assert.match(code, /each label in \$\{langName\}/);
});

test("every language is named to the model the way an English sentence names it", () => {
  // config.ts keeps two tables and says which is for prompts. This read the
  // other one: "Português" names neither Brazil nor Portugal, and the app's
  // dictionaries and date formats are pt-BR.
  for (const locale of LOCALES) {
    if (locale === "en") continue;
    const name = contentLanguageName(locale);
    assert.equal(name, LOCALE_ENGLISH_NAMES[locale as Locale]);
    assert.match(languageInstruction(locale), new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.equal(contentLanguageName("pt"), "Brazilian Portuguese");
  assert.equal(contentLanguageName("zh"), "Simplified Chinese");
});

test("no prompt asks for a language by showing the model a sample of its script", () => {
  const code = withoutComments(src("lib/i18n/content-language.ts"));
  assert.doesNotMatch(code, /LOCALE_NAMES\[/, "the endonym table is back in a prompt");
  for (const endonym of Object.values(LOCALE_NAMES)) {
    if (endonym === "English") continue;
    assert.doesNotMatch(languageInstruction("si"), new RegExp(endonym));
  }
});

test("English gets no instruction and no language name", () => {
  assert.equal(languageInstruction("en"), "");
  assert.equal(contentLanguageName("en"), "");
  // An unknown value is English, so a request with a junk `language` doesn't
  // pick a language at random.
  assert.equal(contentLanguageName("klingon"), "");
  assert.equal(contentLanguageName(undefined), "");
  assert.equal(contentLanguageName(7), "");
});
