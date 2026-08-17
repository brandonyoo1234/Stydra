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
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { demoNotesHint, TRY_MIN_CHARS, TRY_MAX_CHARS } from "../lib/demo-limits";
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
  assert.match(route, /raw\.trim\(\)\.length < TRY_MIN_CHARS/, "the route has its own minimum again");
  assert.match(route, /raw\.slice\(0, TRY_MAX_CHARS\)/, "the route has its own ceiling again");
  assert.match(page, /notes\.trim\(\)\.length < TRY_MIN_CHARS/, "the page has its own minimum again");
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
  assert.match(
    page,
    /setError\(\{[\s\S]{0,400}?t\("growth\.try\.needMore", \{ count: TRY_MIN_CHARS - notes\.trim\(\)\.length \}\)/,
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
  const page = src("app/try/page.tsx");
  const m = page.match(/^const SAMPLE = `([\s\S]*?)`;$/m);
  assert.ok(m, "SAMPLE moved");
  assert.equal(demoNotesHint(m[1]), null, "the sample notes get a hint of their own");
});
