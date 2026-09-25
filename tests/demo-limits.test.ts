/**
 * The free demo tells you its rules while you type, and tells the truth.
 *
 * /try is the only screen in this product a stranger reaches before they trust
 * it, and both of its rules about length were invisible until after the press.
 *
 * Under the minimum, the button took the click and answered "Add a bit more
 * material — a paragraph or two works best." That sentence never says how much
 * more, and 80 was written out twice — once in app/api/try/route.ts and once in
 * app/try/page.tsx — so the day the server's number moved, the page would keep
 * accepting the press and keep coming back with a 400.
 *
 * Over the ceiling, nothing was said at all. The route sliced the paste to its
 * first 6,000 characters and built six cards out of the opening, which to
 * somebody who pasted a whole chapter looks like a product that ignored their
 * material — and they have no way to tell that from a bad model. It is the
 * failure lib/input-limits.ts argues against in its own docblock, running on
 * the page with the least benefit of the doubt to spend.
 *
 * Saying it was only half of that second fix. The route went on reading the
 * first 6,000 characters and nothing else, while DEMO_SYSTEM told the model to
 * "spread the cards across the WHOLE material" — so the prompt asked for
 * something the input had made impossible, and a chapter came back as six cards
 * about a title page whether or not a line under the textarea had warned about
 * it. `demoExcerpt` is the other half: the opening, a slice from the middle and
 * the ending, inside the same budget. The last group of tests here is that
 * function, and the sentence that describes it to the visitor.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { demoExcerpt, demoNotesHint, TRY_ELISION, TRY_MIN_CHARS, TRY_MAX_CHARS } from "../lib/demo-limits";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const long = (n: number) => "x".repeat(n);

test("an untouched textarea is not told off", () => {
  assert.equal(demoNotesHint(""), null);
  // Whitespace is not a start. The server trims before it measures, so a box
  // holding four spaces is empty to it and must read as empty here.
  assert.equal(demoNotesHint("    \n\t "), null);
});

test("a short paste is told how much more, not that it is short", () => {
  // The whole defect in one assertion: the count is what the old sentence
  // lacked, and an off-by-one here is a promise the button then breaks.
  assert.deepEqual(demoNotesHint("a"), { kind: "short", needed: TRY_MIN_CHARS - 1 });
  assert.deepEqual(demoNotesHint(long(TRY_MIN_CHARS - 1)), { kind: "short", needed: 1 });
  // Counted after trimming, like the rule it reports on — otherwise the hint
  // counts down to a number the button refuses to honour.
  assert.deepEqual(demoNotesHint(`  ${long(TRY_MIN_CHARS - 10)}  `), { kind: "short", needed: 10 });
});

test("the boundary the button honours is the boundary the hint stops at", () => {
  assert.equal(demoNotesHint(long(TRY_MIN_CHARS)), null, "exactly the minimum is still being nagged");
  assert.equal(demoNotesHint(long(TRY_MIN_CHARS + 1)), null);
});

test("a paste past the ceiling is told it will be trimmed", () => {
  assert.equal(demoNotesHint(long(TRY_MAX_CHARS)), null, "exactly the ceiling is not trimmed");
  assert.deepEqual(demoNotesHint(long(TRY_MAX_CHARS + 1)), { kind: "long", limit: TRY_MAX_CHARS });
  // Measured on the raw string, because `slice` in the route runs on what was
  // sent. Trimming here would promise the whole paste and deliver less.
  assert.deepEqual(demoNotesHint(`${long(TRY_MAX_CHARS)}   `), { kind: "long", limit: TRY_MAX_CHARS });
});

test("the numbers are worth having: neither is zero and the window is real", () => {
  // Without this, both constants could be 0 and every test above still passes.
  assert.equal(TRY_MIN_CHARS, 80);
  assert.equal(TRY_MAX_CHARS, 6000);
  assert.ok(TRY_MIN_CHARS < TRY_MAX_CHARS, "the minimum is above the ceiling — nothing is acceptable");
});

test("the demo's two length rules are written once", () => {
  // They were written twice, which is how a rule stops being one rule: the page
  // let the press through and the route answered 400.
  const route = withoutComments(src("app/api/try/route.ts"));
  const page = withoutComments(src("app/try/page.tsx"));
  assert.match(route, /demoTooShort\(raw\)/, "the route has its own minimum again");
  // PREMISE CHANGED, and only in how it finds the cut. The route no longer
  // beheads a long paste: `raw.slice(0, TRY_MAX_CHARS)` handed the model the
  // opening sixth of a document while the prompt asked for cards spread across
  // all of it, so the cut is now `demoExcerpt` — head, middle and tail inside
  // the same budget. What this test requires is untouched: the ceiling is
  // applied once, to what was sent, out of the module that owns it, which the
  // `\b6000\b` sweep below is the other half of.
  assert.match(route, /demoExcerpt\(raw\)/, "the route has its own ceiling again");
  // The identifier, not the name it happened to have. The page no longer
  // checks `notes` directly: the primary button ships enabled in the
  // server-rendered HTML (a button disabled at first paint dispatches no click
  // at all, and hydration on a phone is long enough to paste into), so a press
  // replayed after hydration can reach `runGenerate` while the state that
  // mirrors the box is still empty. It reads the textarea as a fallback and
  // checks that — `const typed = notes || notesRef.current?.value || ""`.
  // What this test is about is unchanged: one rule, imported, applied once.
  const checked = /demoTooShort\((\w+)\)/.exec(page);
  assert.ok(checked, "the page has its own minimum again");
  // And the text it checked is the text it sends. The fallback above is a
  // second source for the same value, which is a new way for the page to
  // measure one string and post another — a paste the route then answers 400
  // for, on the screen the advert paid for.
  //
  // PREMISE CHANGED (w19): the body is no longer always the notes. A visitor
  // with no notes can ask for a topic instead, and the press then sends
  // `{ topic }` — so `body:` now opens on the choice between the two, and the
  // notes' side of it is what this still pins. The rule is the same rule: when
  // the notes are sent, they are the text that was checked. The topic side has
  // its own pins in tests/try-topic.test.ts.
  assert.match(
    page,
    new RegExp(String.raw`body: [^,\n]*?JSON\.stringify\(\{ notes: ${checked[1]},`),
    "the page checks one text and sends another",
  );
  for (const [name, code] of [["route", route], ["page", page]] as const) {
    assert.doesNotMatch(code, /\b80\b/, `${name} spells the minimum out rather than importing it`);
    assert.doesNotMatch(code, /\b6000\b/, `${name} spells the ceiling out rather than importing it`);
  }
});

test("the page says it while they type, not after they press", () => {
  const page = withoutComments(src("app/try/page.tsx"));
  assert.match(page, /const hint = demoNotesHint\(notes\);/);
  assert.match(page, /t\("growth\.try\.needMore", \{ count: hint\.needed \}\)/);
  assert.match(page, /t\("growth\.try\.willTrim", \{ limit: hint\.limit \}\)/);
  // A hint nothing points at is a hint a screen-reader user standing in the
  // textarea never hears.
  assert.match(page, /aria-describedby=\{hint \? "try-notes-hint" : undefined\}/);
  assert.match(page, /id="try-notes-hint"/);
});

test("pressing anyway quotes the count too", () => {
  // The press is still reachable — the button is not disabled — so the sentence
  // it produces has to be the specific one, not the vague one it replaced.
  const page = withoutComments(src("app/try/page.tsx"));
  // The count, not the wrapper. The sentence now travels inside a notice that
  // also records what it is a verdict on — see tests/verdict-on-the-notes.test.ts
  // — so what has to hold here is that the number is still taken from the
  // trimmed box against the shared minimum.
  // Tied to the value the press actually measures rather than to a name — see
  // the identifier capture in "the demo's two length rules are written once",
  // and the fallback read of the textarea that made the name move. A page that
  // counted a different string from the one it refused would be quoting a
  // number about text the visitor cannot see.
  const checked = /demoTooShort\((\w+)\)/.exec(page);
  assert.ok(checked, "the page stopped asking the shared minimum");
  assert.match(
    page,
    new RegExp(
      `setError\\(\\{[\\s\\S]{0,400}?t\\("growth\\.try\\.needMore", \\{ count: demoCharsToGo\\(${checked[1]}\\) \\}\\)`,
    ),
  );
  assert.doesNotMatch(page, /growth\.try\.tooShort/, "the page still answers a press without the number");
});

test("the vague sentence stays, because a caller with no count still needs one", () => {
  // /api/try answers curl the same as it answers the page, and demo_too_short
  // carries no vars — so the key the page stopped using is the key that path
  // still translates to. Deleting it would leave that caller with a bare code.
  const api = withoutComments(src("lib/api-response.ts"));
  assert.match(api, /demo_too_short: "growth\.try\.tooShort"/);
  assert.ok(translate("en", "growth.try.tooShort") !== "growth.try.tooShort", "the key it names is gone");
});

test("both sentences carry their number in every language", async () => {
  for (const locale of LOCALES) {
    await loadDictionary(locale);
    const short = translate(locale, "growth.try.needMore", { count: 62 });
    const trim = translate(locale, "growth.try.willTrim", { limit: TRY_MAX_CHARS });
    assert.notEqual(short, "growth.try.needMore", `${locale} has no needMore`);
    assert.notEqual(trim, "growth.try.willTrim", `${locale} has no willTrim`);
    assert.doesNotMatch(short, /\{count\}/, `${locale} left the placeholder unfilled`);
    assert.doesNotMatch(trim, /\{limit\}/, `${locale} left the placeholder unfilled`);
    // The number is the point of both sentences. A translation that dropped the
    // placeholder reads fine and says nothing, which is what was there before.
    assert.match(short, /62/, `${locale}'s needMore prints no count`);
    // Grouped the way that language groups — 6,000 / 6.000 / 6000 — so this
    // asks for the digits in order rather than a literal.
    assert.match(trim, /6.?000/, `${locale}'s willTrim prints no limit`);
  }
});

test("the sample notes clear the minimum they are offered as an answer to", () => {
  // "Use sample notes" exists so a visitor with nothing to paste can still see
  // the product work. A sample that trips the minimum would be the worst
  // possible first impression, and nothing else would have caught it.
  const page = src("lib/demo-packs/sample-notes.ts");
  const m = page.match(/^export const EN_SAMPLE_NOTES = `([\s\S]*?)`;$/m);
  assert.ok(m, "EN_SAMPLE_NOTES moved");
  assert.equal(demoNotesHint(m[1]), null, "the sample notes get a hint of their own");
});

// ── what the demo actually reads out of a long paste ────────────────────────

/**
 * A document with a countable structure: paragraphs that name their own index,
 * each a couple of real sentences long. Position in the source is recoverable
 * from any piece of it, which is the whole trick — "the middle was read" is not
 * a claim you can make about `"x".repeat(20000)`.
 */
function document(paragraphs: number): string {
  return Array.from(
    { length: paragraphs },
    (_, i) => `Paragraph ${String(i).padStart(4, "0")}. ${"Some filler words follow. ".repeat(4)}End of it.`,
  ).join("\n\n");
}

/** Where in that document a piece of it starts, and where it stops. */
const firstIndex = (piece: string) => Number(/Paragraph (\d{4})/.exec(piece)?.[1] ?? NaN);
const lastIndex = (piece: string) => Number([...piece.matchAll(/Paragraph (\d{4})/g)].at(-1)?.[1] ?? NaN);

test("a paste inside the ceiling reaches the model exactly as it was sent", () => {
  const whole = document(3);
  assert.ok(whole.length < TRY_MAX_CHARS, "the fixture outgrew the ceiling");
  assert.equal(demoExcerpt(whole), whole);
  assert.ok(!demoExcerpt(whole).includes(TRY_ELISION), "a paste that fits was marked as cut anyway");
  // The boundary itself, on the same side as demoNotesHint's: exactly the
  // pastes the page has already warned about are the ones that arrive trimmed.
  assert.equal(demoExcerpt(long(TRY_MAX_CHARS)), long(TRY_MAX_CHARS));
  assert.notEqual(demoExcerpt(long(TRY_MAX_CHARS + 1)), long(TRY_MAX_CHARS + 1));
  assert.equal(demoNotesHint(long(TRY_MAX_CHARS)), null, "the hint and the cut disagree about where the ceiling is");
});

test("a long paste comes back inside the budget the sentence under the box quotes", () => {
  // Including the two elision marks, which is why they are paid for out of the
  // budget rather than added on top of it: the page says "up to 6,000
  // characters" and the model is handed 6,014.
  for (const size of [60, 200, 2000]) {
    const doc = document(size);
    assert.ok(doc.length > TRY_MAX_CHARS, `${size} paragraphs is not a long paste`);
    const excerpt = demoExcerpt(doc);
    assert.ok(
      excerpt.length <= TRY_MAX_CHARS,
      `${size} paragraphs came back as ${excerpt.length} characters, past the ${TRY_MAX_CHARS} the page promised`,
    );
  }
});

test("the end of a long document reaches the model", () => {
  // The defect this replaced, in one line. `raw.slice(0, TRY_MAX_CHARS)` on a
  // week's reading is six cards about a title page and a list of learning
  // outcomes, and a stranger cannot tell that from the model being bad.
  const excerpt = demoExcerpt(document(2000));
  assert.ok(excerpt.includes("Paragraph 0000."), "the opening is gone");
  assert.ok(excerpt.includes("Paragraph 1999."), "the model never sees how the document ends");
});

test("the middle piece comes from the middle", () => {
  const pieces = demoExcerpt(document(2000)).split(TRY_ELISION);
  assert.equal(pieces.length, 3, "the excerpt is not three pieces joined by two marks");
  const [head, middle, tail] = pieces;

  assert.ok(lastIndex(head) < firstIndex(middle), "the middle piece overlaps the opening");
  assert.ok(lastIndex(middle) < firstIndex(tail), "the middle piece overlaps the ending");
  // Centred between the two, give or take a paragraph's rounding — not "a bit
  // further into the opening", which is what a second head-slice would be.
  assert.ok(
    Math.abs(firstIndex(middle) - 1000) < 25,
    `the middle piece starts at paragraph ${firstIndex(middle)} of 2000`,
  );
});

test("no piece begins or ends mid-sentence", () => {
  // Every cut point is arithmetic first and then moved to the nearest real
  // break. Without that the middle piece opens on the back half of a word,
  // which is the one thing in a prompt that reads as a bug to a model too.
  for (const piece of demoExcerpt(document(2000)).split(TRY_ELISION)) {
    assert.match(piece, /^Paragraph \d{4}\. /, "a piece starts partway through a sentence");
    assert.match(piece, /End of it\.$/, "a piece stops partway through a sentence");
  }
});

test("the pieces are consecutive parts of what was pasted, and nothing is repeated", () => {
  const doc = document(2000);
  let after = -1;
  for (const piece of demoExcerpt(doc).split(TRY_ELISION)) {
    const at = doc.indexOf(piece);
    assert.ok(at > after, "a piece is out of order, repeated, or is not in the source at all");
    after = at + piece.length;
  }
});

test("material with no break in it anywhere is still cut, and still cut to the budget", () => {
  // CJK pastes have no spaces, and a pasted key or dump has nothing at all. The
  // snap gives up and the arithmetic stands; what it must not do is loop, throw,
  // or hand back the whole thing.
  const blob = long(TRY_MAX_CHARS * 3);
  const excerpt = demoExcerpt(blob);
  assert.ok(excerpt.length <= TRY_MAX_CHARS, `a blob came back as ${excerpt.length} characters`);
  assert.equal(excerpt.split(TRY_ELISION).length, 3);
});

test("the model is told that the gaps are gaps", () => {
  // The important half. A model handed a document that jumps from the syllabus
  // to the conclusion with no sign that anything was removed will reconcile the
  // two ends itself and write a confident card about material that was never
  // there — which is worse than the truncation it replaced, because it is not
  // visible in the output.
  const route = withoutComments(src("app/api/try/route.ts"));
  const system = /const DEMO_SYSTEM = `([\s\S]*?)`;/.exec(route);
  assert.ok(system, "DEMO_SYSTEM moved");
  const prompt = system[1];
  assert.ok(
    prompt.includes(TRY_ELISION.trim()),
    "the prompt never names the mark the route puts into the notes",
  );
  assert.match(prompt, /WHOLE material/, "the prompt stopped asking for cards spread across the material");
});

test("the sentence under the box says what the demo does with a long paste", async () => {
  // en only, and deliberately. The other nine are held to the rule above — the
  // number is printed, the placeholder is filled — because a wording assertion
  // in ten grammars is a rule that breaks on the next honest translation. But
  // en is the source of truth every one of them is translated from, and the
  // claim it makes is the one the change had to make true: the middle is read,
  // not skipped. "The demo reads the first {limit} characters" was true of the
  // old behaviour and would be a lie about this one.
  await loadDictionary("en");
  const trim = translate("en", "growth.try.willTrim", { limit: TRY_MAX_CHARS });
  assert.match(trim, /middle/i, "the sentence still describes a paste read from the top and abandoned");
});
