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
import { parseSolveHint, type SolveHint } from "../lib/solve-hint";
import { contentLanguageName, languageInstruction } from "../lib/i18n/content-language";
import { LOCALES, LOCALE_ENGLISH_NAMES, LOCALE_NAMES, type Locale } from "../lib/i18n/config";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

/**
 * The labels the prompt asks for, in the order it asks for them.
 *
 * Read off the route rather than written down here, because the parser's whole
 * reason for treating one field as terminal is that the prompt puts it last.
 * A test that restated the order from memory would keep passing through the one
 * edit that invalidates it.
 */
const SOLVE_ROUTE = withoutComments(src("app/api/solve/route.ts"));
const PROMPT_LABELS = [
  ...SOLVE_ROUTE.slice(SOLVE_ROUTE.indexOf("Respond in this exact format:")).matchAll(/^([A-Z]+): \[/gm),
].map((m) => m[1]);

/** Did `label`'s line become `label`'s field, rather than somebody else's text? */
function claimed(parsed: SolveHint, label: string, value: string): boolean {
  if (label === "SUBJECT") return parsed.subject === value;
  if (label === "PROBLEM") return parsed.problem === value;
  return parsed.hint === value;
}

/**
 * Every way of writing a label line — the ones the parser reads and the ones it
 * doesn't, generated together and told apart by asking it.
 *
 * A cross product rather than a list of six spellings somebody thought of. The
 * rule below has to hold for every string LABEL_LINE accepts, and that set is
 * defined by a character class in lib/solve-hint.ts, not by this file's
 * imagination: widen the class to admit `+ HINT:` and this widens with it. The
 * rejects earn their place too — they are what proves the sieve is a sieve.
 */
const LEADS = ["", " ", "   ", "\t", ">", "> ", ">>", "#", "## ", "###", "-", "- ", "*", "**", "_", "__",
  "+", "~", "=", "1. ", "•", "x"];
const BEFORE_COLON = ["", " ", "*", "**", "_", "__", "-"];
const AFTER_COLON = ["", "*", "**", "_", "__", ">"];

type Rendering = { how: string; write: (label: string, value: string) => string };
const RENDERINGS: Rendering[] = LEADS.flatMap((lead) =>
  BEFORE_COLON.flatMap((pre) =>
    AFTER_COLON.map((post) => ({
      how: JSON.stringify(`${lead}LABEL${pre}:${post} value`),
      write: (label: string, value: string) => `${lead}${label}${pre}:${post} ${value}`,
    }))));

/** The renderings the parser reads as a label: the prefix comes off, the value stays. */
const READ_AS_LABEL = RENDERINGS.filter((r) => parseSolveHint(r.write("HINT", "Try it")).hint === "Try it");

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

test("a sentence above the labels is preamble, not a mid-sentence label", () => {
  // The same anchoring rule where it still decides the outcome: a line before
  // the first label. Unanchored, `the problem:` inside a preamble sentence
  // matches, and the value is sliced off the front of the line by the match's
  // *length* — so the sentence printed beside the photograph is the middle of
  // a sentence the model wrote about itself.
  const parsed = parseSolveHint(
    [
      "Here's my analysis of the problem: it looks like related rates.",
      "SUBJECT: Calculus",
      "HINT: Name the quantity that is changing before you differentiate.",
    ].join("\n"),
  );
  assert.equal(parsed.problem, null, "a preamble sentence filled the problem line");
  assert.equal(parsed.subject, "Calculus");
  assert.equal(parsed.hint, "Name the quantity that is changing before you differentiate.");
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

test("the terminal field is the last one the prompt asks for", () => {
  // The premise the rule below stands on, checked against the prompt instead of
  // assumed. `parseSolveHint` stops looking for labels once the hint begins,
  // and the only thing that makes that safe is that the prompt asks for the
  // hint last — so nothing the screen still needs can be sitting below it.
  // Reorder the format block and the parser starts eating a field it was meant
  // to read, silently, in production, with nothing else in the tree noticing.
  assert.deepEqual(PROMPT_LABELS, ["SUBJECT", "PROBLEM", "HINT"], "the prompt's format block moved");

  // Which field is terminal is asked of the parser, not assumed: put each label
  // first and see whether the labels below it still parse.
  const terminal = PROMPT_LABELS.filter((label) => {
    const below = PROMPT_LABELS.filter((other) => other !== label);
    const parsed = parseSolveHint([`${label}: first`, ...below.map((o) => `${o}: second`)].join("\n"));
    return below.every((other) => !claimed(parsed, other, "second"));
  });
  assert.deepEqual(terminal, [PROMPT_LABELS[PROMPT_LABELS.length - 1]],
    "the field that swallows the rest of the reply is not the one the prompt puts last");
});

test("no label the parser can read is still a label once the hint has begun", () => {
  // The rule, over every spelling of a label the parser accepts rather than the
  // handful anyone would think to write down. Once HINT starts there is no
  // metadata left to discover — it is the last field the prompt asks for — so a
  // label-shaped line below it is the hint's own prose. A grammar hint that
  // labels the parts of an example sentence is the ordinary case, and lifting a
  // line out of one makes the chip and the sentence printed beside the
  // photograph describe the example instead of the photographed problem, while
  // the hint quietly loses the line from its middle.
  //
  // The sieve first: it has to have both sides, or "every accepted spelling"
  // is a claim about the empty set.
  assert.ok(READ_AS_LABEL.length > 0, "the parser read none of these as a label");
  assert.ok(READ_AS_LABEL.length < RENDERINGS.length, "the parser read every string as a label");
  for (const shape of ["LABEL: value", "**LABEL:** value", "## LABEL: value", "LABEL**:** value"]) {
    assert.ok(READ_AS_LABEL.some((r) => r.how === JSON.stringify(shape)), `not read as a label: ${shape}`);
  }
  for (const shape of ["+LABEL: value", "xLABEL: value", "LABEL-: value", "LABEL:> value"]) {
    assert.ok(!READ_AS_LABEL.some((r) => r.how === JSON.stringify(shape)), `read as a label: ${shape}`);
  }

  const opening = "Label each part of the example sentence.";
  for (const label of PROMPT_LABELS) {
    for (const { how, write } of READ_AS_LABEL) {
      const escapee = write(label, "The students");
      // Immediately below the hint's first line, and again buried several lines
      // into it: distance from the label changes nothing, because the rule is
      // about which field is open, not about adjacency.
      for (const tail of [[escapee], ["", "Then say which word does the verb.", escapee, "Check the tense last."]]) {
        const parsed = parseSolveHint([`HINT: ${opening}`, ...tail].join("\n"));
        const where = `${label} as ${how}`;

        assert.equal(parsed.subject, null, `${where}: filled the subject chip`);
        assert.equal(parsed.problem, null, `${where}: filled the sentence beside the photo`);
        // Verbatim, decoration and label word included: the line is part of what
        // this hint is teaching, so the student reads it as the model wrote it.
        assert.equal(parsed.hint, [opening, ...tail].join("\n"), `${where}: the hint lost the line`);
      }
    }
  }
});

test("a hint's own restatement never becomes the sentence beside the photo", () => {
  // The format, minus the PROBLEM line this reply didn't write, plus a hint
  // that restates the question the way a tutor does. `problem` is printed next
  // to the photograph as a description of it; a line lifted out of the hint is
  // not a description of the photograph, and the labels match case-insensitively
  // so ordinary prose capitalisation is enough to be caught.
  const tail = [
    "Start with what you are given, not with what you are asked for.",
    "Problem: it asks for the rate, not the total.",
    "So look for the two quantities that change together.",
  ];
  const parsed = parseSolveHint(["SUBJECT: Physics", `HINT: ${tail[0]}`, tail[1], tail[2]].join("\n"));

  // The label that did arrive, above the hint, still parses.
  assert.equal(parsed.subject, "Physics");
  assert.equal(parsed.problem, null, "a line of the hint filled the field the model skipped");
  assert.equal(parsed.hint, tail.join("\n"));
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
  // The rule is that the hint is drawn in a box that keeps its line breaks —
  // not that the hole holds the bare identifier. What the hint is put through
  // on the way there belongs to whoever owns that screen; that it still
  // arrives inside a class that keeps a line break is what this test is
  // about. `pre-wrap` since the indent of a line of code is kept as well
  // (tests/prose-whitespace.test.ts); `pre-line` kept the breaks alone.
  assert.match(code, /whitespace-pre-wrap[^>]*>\{[^{}]*\bhint\b[^{}]*\}/, "the hint collapses to one paragraph");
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
