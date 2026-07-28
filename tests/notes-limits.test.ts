/**
 * The paid upload screen tells you its length rules while you type.
 *
 * This is task #149's defect a second time, on the path people have paid for.
 *
 * Under the box sat "Minimum ~200 characters for best results" — translated
 * nine ways, and not the rule. The button unlocked at 50, a number written
 * nowhere but the JSX. So the screen stated one figure, enforced another, and
 * a student between the two saw a sentence asking for more and a button that
 * was already willing.
 *
 * Above, nothing was said at all. /api/generate refuses anything over
 * MAX_NOTES_CHARS with a 413, and the only way to learn that was to press
 * Generate and wait for the body to go up — on a phone, a long wait to be
 * told no. The reprieve is that `checkText` runs before the quota counter, so
 * it cost a round trip and not one of a free account's three packs.
 *
 * And the usual way over that ceiling is not a paste. Both extraction paths on
 * this screen — `runExtractFromFiles` and `runExtractFromYoutube` — call
 * `setNotes()` with what came back and switch to this tab, and
 * lib/input-limits.ts deliberately lets them hand over five times as many
 * characters: "someone with a 90k-character deck should get the chance to trim
 * it into a pack". The chance was real. The screen never said how much to trim,
 * so the app filled the box past its own limit and then refused it.
 *
 * There is no DOM in this suite, so the wiring is read rather than rendered.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { notesHint, canGenerate, NOTES_MIN_CHARS, MAX_NOTES_CHARS } from "../lib/notes-limits";
import { MAX_EXTRACTED_CHARS } from "../lib/input-limits";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { withoutComments } from "./strip-comments";
import { skipString } from "./source-scan";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const PAGE = "app/upload/page.tsx";
const ROUTE = "app/api/generate/route.ts";

const long = (n: number) => "x".repeat(n);

/**
 * Comments and quoted text removed, so "is this number written here" only sees
 * numbers the code treats as numbers.
 *
 * `throw new Error("200 with no body to read")` is an HTTP status in a message
 * for a log, not this screen's minimum, and a scan that can't tell the two
 * apart either fails on prose or gets loosened until it stops checking.
 * Backticks are left alone deliberately — a template's `${…}` is code.
 */
function codeOnly(rel: string): string {
  const code = withoutComments(src(rel));
  let out = "";
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (c === '"' || c === "'") {
      const end = skipString(code, i);
      out += " ".repeat(end - i + 1);
      i = end;
    } else out += c;
  }
  return out;
}

// ── The rule ───────────────────────────────────────────────────────────────

test("an untouched upload box is not told off", () => {
  assert.equal(notesHint(""), null);
  // Whitespace is not a start, and the box arrives empty on every visit.
  assert.equal(notesHint("   \n\t "), null);
});

test("a short paste is told how many more characters, not that it is short", () => {
  assert.deepEqual(notesHint("a"), { kind: "short", needed: NOTES_MIN_CHARS - 1 });
  assert.deepEqual(notesHint(long(NOTES_MIN_CHARS - 1)), { kind: "short", needed: 1 });
  // Counted after trimming, like the gate it reports on — otherwise it counts
  // down to a number the button then refuses to honour.
  assert.deepEqual(notesHint(`  ${long(NOTES_MIN_CHARS - 10)}  `), { kind: "short", needed: 10 });
});

test("the floor the hint stops at is the floor the button opens at", () => {
  // The defect in one line: these two used to be 200 and 50.
  assert.equal(notesHint(long(NOTES_MIN_CHARS)), null, "exactly the minimum is still being nagged");
  assert.equal(canGenerate(long(NOTES_MIN_CHARS)), true, "exactly the minimum is still refused");
  assert.equal(canGenerate(long(NOTES_MIN_CHARS - 1)), false, "under the stated minimum is accepted");
  assert.equal(canGenerate(""), false, "an empty box can be generated from");
  assert.equal(canGenerate("     "), false, "whitespace can be generated from");
});

test("a paste past the ceiling is told how much to cut", () => {
  assert.equal(notesHint(long(MAX_NOTES_CHARS)), null, "exactly the ceiling is refused");
  assert.equal(canGenerate(long(MAX_NOTES_CHARS)), true, "exactly the ceiling is refused by the button");
  assert.deepEqual(notesHint(long(MAX_NOTES_CHARS + 1)), { kind: "long", over: 1 });
  assert.deepEqual(notesHint(long(MAX_NOTES_CHARS + 4321)), { kind: "long", over: 4321 });
  assert.equal(canGenerate(long(MAX_NOTES_CHARS + 1)), false, "the button still sends a body the route will refuse");
});

test("the ceiling is measured the way the server measures it", () => {
  // `checkText` tests `value.length` on what it was sent, and the page sends
  // `notes` untrimmed. Trimming here would clear a paste the route then
  // refuses — the hint promising something the button cannot deliver, which is
  // the shape of the bug this file exists about.
  const overByWhitespace = long(MAX_NOTES_CHARS) + "   ";
  assert.deepEqual(notesHint(overByWhitespace), { kind: "long", over: 3 });
  assert.equal(canGenerate(overByWhitespace), false);
});

test("the two numbers are worth having: a real window, in the right order", () => {
  // Without this, both constants could be 0 and every test above still passes.
  assert.equal(NOTES_MIN_CHARS, 200);
  assert.equal(MAX_NOTES_CHARS, 80_000);
  assert.ok(NOTES_MIN_CHARS < MAX_NOTES_CHARS, "the floor is above the ceiling — nothing is acceptable");
});

test("the box can be filled past the ceiling by the app itself", () => {
  // The reason the `long` branch is not a rare case. An extraction is allowed
  // to hand this screen five times the ceiling on purpose, so the student who
  // most needs to be told how much to trim never typed anything at all.
  assert.ok(
    MAX_EXTRACTED_CHARS > MAX_NOTES_CHARS,
    "extraction can no longer overfill the box — if that is deliberate, the two limits should be one",
  );
  const page = withoutComments(src(PAGE));
  const fills = page.match(/setNotes\(r\.data\.text\)/g) ?? [];
  assert.equal(fills.length, 2, "the file and transcript paths that fill this box moved");
  assert.match(page, /setMode\("text"\)/, "extraction no longer lands the student on the box it filled");
});

// ── Written once ───────────────────────────────────────────────────────────

test("the ceiling the page enforces is the one the route answers 413 on", () => {
  // It used to live only in lib/input-limits.ts, which imports `next/server`
  // and so cannot be read from a client component. A copy in the page would be
  // two numbers that have to agree forever; this is one, re-exported.
  const limits = withoutComments(src("lib/input-limits.ts"));
  assert.match(limits, /import \{ MAX_NOTES_CHARS \} from "\.\/notes-limits";/);
  assert.match(limits, /export \{ MAX_NOTES_CHARS \};/, "the route's import of it broke");
  assert.doesNotMatch(limits, /MAX_NOTES_CHARS = /, "the ceiling is defined twice again");
  assert.match(withoutComments(src(ROUTE)), /checkText\(notes, MAX_NOTES_CHARS, "notes"\)/);
});

test("neither number is spelled out where it is used", () => {
  const page = codeOnly(PAGE);
  assert.doesNotMatch(page, /\b50\b/, "the page has its own minimum again");
  assert.doesNotMatch(page, /\b200\b/, "the page spells the minimum out rather than importing it");
  assert.doesNotMatch(page, /\b80[_,]?000\b/, "the page spells the ceiling out rather than importing it");
  assert.doesNotMatch(page, /notes\.trim\(\)\.length </, "the button checks a length of its own again");
});

test("the sentence takes the number instead of hardcoding it in nine languages", async () => {
  // "Minimum ~200 characters" was translated nine times. Raising the constant
  // would have left nine sentences promising the old figure — and did, in the
  // other direction, for as long as the button said 50.
  for (const locale of LOCALES) {
    await loadDictionary(locale);
    // Without vars, so what comes back is the sentence as written. A locale
    // that hardcodes the figure still prints the right one today and lies the
    // day the constant moves — which is the entire defect, in the direction it
    // has already happened once.
    const written = translate(locale, "upload.minChars");
    assert.notEqual(written, "upload.minChars", `${locale} has no minChars`);
    assert.match(written, /\{min\}/, `${locale}'s minChars writes the number in rather than taking it`);
    assert.doesNotMatch(written, /\d/, `${locale}'s minChars still spells a number out`);

    const sentence = translate(locale, "upload.minChars", { min: NOTES_MIN_CHARS });
    assert.doesNotMatch(sentence, /\{min\}/, `${locale} left the placeholder unfilled`);
    assert.match(sentence, new RegExp(String(NOTES_MIN_CHARS)), `${locale}'s minChars prints no number`);
  }
});

// ── Said while they type ───────────────────────────────────────────────────

test("the upload page says it while they type, not after they press", () => {
  const page = withoutComments(src(PAGE));
  assert.match(page, /const hint = notesHint\(notes\);/);
  assert.match(page, /t\("upload\.needMore", \{ count: hint\.needed \}\)/);
  assert.match(page, /t\("upload\.tooLong", \{ count: hint\.over \}\)/);
  assert.match(page, /t\("upload\.minChars", \{ min: NOTES_MIN_CHARS \}\)/);
  // The button and the sentence read the same rule, so they cannot disagree
  // the way "minimum 200" over a button that opened at 50 did.
  assert.match(page, /disabled=\{streaming \|\| !canGenerate\(notes\)\}/);
});

test("a screen reader standing in the box hears the rule too", () => {
  const page = withoutComments(src(PAGE));
  assert.match(page, /<textarea id="upload-notes"/, "the box lost the id the hint is attached to");
  assert.match(page, /aria-describedby="upload-notes-hint"/);
  assert.match(page, /<p id="upload-notes-hint"/, "the hint nothing points at is a hint nobody hears");
  // A placeholder is not a name: it is gone the moment there is anything in
  // the box, so on the one screen this product is built around, the field had
  // nothing to announce itself as.
  assert.match(page, /<label htmlFor="upload-notes" className="sr-only">\{t\("upload\.notesLabel"\)\}<\/label>/);
});

test("both new sentences carry their count in every language", async () => {
  for (const locale of LOCALES) {
    await loadDictionary(locale);
    const short = translate(locale, "upload.needMore", { count: 143 });
    const over = translate(locale, "upload.tooLong", { count: 4321 });
    const label = translate(locale, "upload.notesLabel");
    for (const [key, out] of [["needMore", short], ["tooLong", over], ["notesLabel", label]] as const) {
      assert.notEqual(out, `upload.${key}`, `${locale} has no ${key}`);
      assert.ok(out.trim().length > 0, `${locale} ${key} is blank`);
      assert.doesNotMatch(out, /\{count\}/, `${locale} left ${key}'s placeholder unfilled`);
    }
    // The number is the point of both sentences. A translation that dropped
    // the placeholder reads fine and says nothing — which is what "Add a bit
    // more material" was.
    assert.match(short, /143/, `${locale}'s needMore prints no count`);
    // Grouped the way that language groups — 4,321 / 4.321 / 4321 — so this
    // asks for the digits in order rather than a literal.
    assert.match(over, /4.?321/, `${locale}'s tooLong prints no count`);
  }
});

test("no locale was left with the English sentence", async () => {
  for (const key of ["upload.notesLabel", "upload.minChars", "upload.needMore", "upload.tooLong"]) {
    await loadDictionary("en");
    const english = translate("en", key, { min: 200, count: 143 });
    for (const locale of LOCALES) {
      if (locale === "en") continue;
      await loadDictionary(locale);
      assert.notEqual(
        translate(locale, key, { min: 200, count: 143 }),
        english,
        `${locale} ${key} was copied from English rather than translated`,
      );
    }
  }
});
