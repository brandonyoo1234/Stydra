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

import {
  notesHint, canGenerate, nearingNotesLimit, looksLikeTopic, cutAtBoundary,
  NOTES_MIN_CHARS, MAX_NOTES_CHARS, NOTES_HEADROOM_CHARS,
} from "../lib/notes-limits";
import { MAX_EXTRACTED_CHARS } from "../lib/input-limits";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { withoutComments } from "./strip-comments";
import { skipString } from "./source-scan";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

const PAGE = "app/upload/page.tsx";
const ROUTE = "app/api/generate/route.ts";
/** The other screen that posts `notes` to that route — see the second half. */
const LIVE = "app/notes/page.tsx";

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
  // And the file path adds a second batch under the first (w34) — which is how
  // two extractions can overfill it between them — unless the box holds only
  // the sample notes, which are ours and are replaced.
  assert.match(
    page,
    /if \(notesRef\.current\.trim\(\) && sampleNotesLocale\(notesRef\.current\) === null\) \{\s*setNotes\(`\$\{notesRef\.current\.trimEnd\(\)\}\\n\\n\$\{r\.data\.text\}`\);/,
    "a second batch of photos replaces the first instead of going under it",
  );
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
  assert.match(page, /disabled=\{starting \|\| streaming \|\| !canGenerate\(notes\)\}/);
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

// ── The lecture screen, which is governed by the same two numbers ──────────
/**
 * /notes posts the same field to the same route, and honoured neither end.
 *
 * Under the floor: Generate took the press on any non-empty transcript. Twelve
 * words of test speech spent one of a free account's three monthly packs on a
 * pack the prompt had to pad. /upload has refused that since #164.
 *
 * Over the ceiling: the route answers 413, and nothing on the screen said so,
 * warned it was coming, or could be done about it — the transcript rendered as
 * a read-only <p>, so the server's own advice ("split it into a few smaller
 * uploads") named an action the screen did not have. The only control was
 * Clear, which deletes a lecture that happened once.
 *
 * And it is reachable rather than theoretical, because the transcript is
 * cumulative: `readDraft` restores it on mount, starting a recording does not
 * clear it, and `onresult` appends. 80,000 characters is roughly two hours of
 * speech, or a few lectures that were never generated from.
 */
test("a recording is warned before the ceiling, not at it", () => {
  assert.equal(nearingNotesLimit(long(NOTES_MIN_CHARS)), false, "a fresh transcript is being nagged");
  assert.equal(
    nearingNotesLimit(long(MAX_NOTES_CHARS - NOTES_HEADROOM_CHARS)), false,
    "the warning starts a character early",
  );
  assert.equal(nearingNotesLimit(long(MAX_NOTES_CHARS - NOTES_HEADROOM_CHARS + 1)), true);
  assert.equal(nearingNotesLimit(long(MAX_NOTES_CHARS)), true, "the last character before the refusal is unwarned");
  // Deliberately false past the ceiling: "you are nearly out of room" and "you
  // are out of room, cut this much" are different instructions, and showing
  // both is the screen contradicting itself.
  assert.equal(nearingNotesLimit(long(MAX_NOTES_CHARS + 1)), false);
});

test("the warning and the refusal never speak at once", () => {
  for (const n of [
    MAX_NOTES_CHARS - NOTES_HEADROOM_CHARS,
    MAX_NOTES_CHARS - 1,
    MAX_NOTES_CHARS,
    MAX_NOTES_CHARS + 1,
    MAX_NOTES_CHARS + 4321,
  ]) {
    const text = long(n);
    assert.ok(
      !(nearingNotesLimit(text) && notesHint(text)?.kind === "long"),
      `${n} characters is both nearly over and over`,
    );
  }
});

test("the headroom is enough time to act, and still leaves a usable window", () => {
  // Without this the constant could be 0 — every test above still passes and
  // the warning arrives on the character the refusal does, which is no warning.
  assert.equal(NOTES_HEADROOM_CHARS, 8_000);
  assert.ok(NOTES_HEADROOM_CHARS > 0, "the warning fires at the ceiling, which is too late to stop");
  assert.ok(
    MAX_NOTES_CHARS - NOTES_HEADROOM_CHARS > NOTES_MIN_CHARS,
    "the warning starts before there is enough material to generate from",
  );
  // And there is a stretch where the transcript is fine and unwarned, which is
  // where nearly every recording lives.
  const ordinary = long(MAX_NOTES_CHARS - NOTES_HEADROOM_CHARS - 1);
  assert.equal(nearingNotesLimit(ordinary), false);
  assert.equal(notesHint(ordinary), null);
  assert.equal(canGenerate(ordinary), true);
});

test("the lecture screen reads the rule instead of having one", () => {
  const page = withoutComments(src(LIVE));
  // The cut and the ceiling came in with the "Use the first 80,000 characters"
  // button (tests/notes-too-long-button.test.ts): still the rule's, not the page's.
  assert.match(page, /import \{ notesHint, canGenerate, nearingNotesLimit, cutAtBoundary, MAX_NOTES_CHARS \} from "@\/lib\/notes-limits";/);
  assert.match(page, /const hint = notesHint\(transcript\);/);
  assert.match(page, /const nearing = nearingNotesLimit\(transcript\);/);
  // The same gate /upload's button has. `!transcript.trim()` inside the handler
  // stays — it is the empty case, and it answers with notes.noTranscript — but
  // it is not a length rule and was the only thing standing between twelve
  // words and one of three monthly packs.
  assert.match(page, /disabled=\{generating \|\| !canGenerate\(transcript\)\}/);
  const code = codeOnly(LIVE);
  assert.doesNotMatch(code, /\b200\b/, "the screen spells the minimum out rather than importing it");
  assert.doesNotMatch(code, /\b80[_,]?000\b/, "the screen spells the ceiling out rather than importing it");
});

test("a transcript over the ceiling can be cut, not just cleared", () => {
  const page = withoutComments(src(LIVE));
  assert.match(page, /<textarea\s+id="notes-transcript"/);
  assert.match(page, /value=\{transcript\}/);
  assert.match(page, /onChange=\{\(e\) => editTranscript\(e\.target\.value\)\}/);
  // Read-only while the microphone is writing it — an interim result lands
  // mid-word and a caret cannot survive that. Editable the moment it stops.
  // Scoped to the panel: the record button one screenful up is a `recording ?`
  // too, and a check that only asks whether the file contains one passes with
  // this ternary replaced by a constant.
  const panel = page.slice(
    page.indexOf('id="notes-transcript-heading"'),
    page.indexOf('id="notes-transcript-hint"'),
  );
  assert.match(panel, /\{recording \? \(/, "the panel no longer chooses by recording state");
  assert.ok(
    panel.indexOf("<textarea") > panel.indexOf(") : ("),
    "the box is rendered while the microphone is still typing into it",
  );
});

test("an edit lands where the draft is read back from", () => {
  // Three writes, because lib/notes-draft.ts is explicit that what is on screen
  // and what is in storage are one invariant. Setting only the state would show
  // the trim, keep the original, and hand the over-length version back on the
  // next refresh — with the student having watched themselves fix it.
  const page = withoutComments(src(LIVE));
  const at = page.indexOf("function editTranscript(text: string) {");
  assert.ok(at > 0, "editTranscript was renamed — the three writes have to stay together");
  const body = page.slice(at, page.indexOf("\n  }", at));
  assert.match(body, /transcriptRef\.current = text;/, "the ref the appender reads is stale");
  assert.match(body, /setTranscript\(text\);/);
  // Through whatever this page routes its draft writes through. That was
  // `persistDraft` itself until the write started answering whether storage
  // took it, and is now the one wrapper that reads the answer — found by what
  // it does rather than by what it is called, so the invariant survives the
  // next hop as long as the edited text is still what reaches storage.
  const writer = /function (\w+)\(text: string\) \{\s*const \w+ = persistDraft\(userIdRef\.current, text\);/.exec(page);
  assert.ok(writer, "nothing on this page writes the draft any more");
  assert.match(body, new RegExp(`\\b${writer[1]}\\(text\\);`), "storage keeps the untrimmed transcript");
});

test("the recording-time warning is said out loud and carries no number", () => {
  const page = withoutComments(src(LIVE));
  const at = page.indexOf('<div role="status">');
  assert.ok(at > 0, "the warning is no longer announced");
  const region = page.slice(at, page.indexOf("</div>", at));
  assert.match(region, /t\("live\.overLength"\)/);
  assert.match(region, /t\("live\.roomLeft"\)/);
  // Both fixed sentences. A live region holding a countdown re-announces itself
  // on every phrase the microphone resolves, which is a lecture read aloud over
  // the lecture.
  assert.doesNotMatch(region, /\{ count:/, "the announced warning counts, so it will announce on every phrase");
  // And it only speaks while the transcript is being written. Once stopped the
  // student is looking at the box, and the counted hint below says more.
  assert.match(region, /\{recording && hint\?\.kind === "long" &&/);
  assert.match(region, /\{recording && nearing &&/);
});

test("the counted hint hangs off the box instead of announcing itself", () => {
  const page = withoutComments(src(LIVE));
  assert.match(page, /aria-describedby="notes-transcript-hint"/);
  assert.match(page, /<p id="notes-transcript-hint"/, "the hint nothing points at is a hint nobody hears");
  assert.match(page, /t\("live\.tooShort", \{ count: hint\.needed \}\)/);
  assert.match(page, /t\("live\.tooLong", \{ count: hint\.over \}\)/);
  // Named by the heading it sits under rather than by a label of its own — the
  // heading already says "Live transcript" in ten languages.
  assert.match(page, /<p id="notes-transcript-heading"/);
  assert.match(page, /aria-labelledby="notes-transcript-heading"/);
  // The hint is outside the live region: it changes on every keystroke of a
  // trim, and a polite announcement per character is worse than none.
  const region = page.slice(page.indexOf('<div role="status">'));
  assert.ok(
    region.indexOf("</div>") < region.indexOf('id="notes-transcript-hint"'),
    "the counted hint is inside the live region",
  );
});

test("the lecture screen's four sentences exist in every language", async () => {
  for (const locale of LOCALES) {
    await loadDictionary(locale);
    for (const key of ["live.roomLeft", "live.overLength"]) {
      const out = translate(locale, key);
      assert.notEqual(out, key, `${locale} has no ${key}`);
      assert.ok(out.trim().length > 0, `${locale} ${key} is blank`);
      // These two are announced, so a placeholder left in one would be read out
      // as a brace and a word.
      assert.doesNotMatch(out, /\{\w+\}/, `${locale} ${key} takes a variable nothing supplies`);
    }
    const short = translate(locale, "live.tooShort", { count: 143 });
    const over = translate(locale, "live.tooLong", { count: 4321 });
    for (const [key, out] of [["tooShort", short], ["tooLong", over]] as const) {
      assert.notEqual(out, `live.${key}`, `${locale} has no ${key}`);
      assert.doesNotMatch(out, /\{count\}/, `${locale} left ${key}'s placeholder unfilled`);
    }
    // The number is the instruction — "trim it" without one is the state the
    // screen was already in.
    assert.match(short, /143/, `${locale}'s tooShort prints no count`);
    assert.match(over, /4.?321/, `${locale}'s tooLong prints no count`);
  }
});

test("no locale was left with the English sentence, here either", async () => {
  for (const key of ["live.roomLeft", "live.overLength", "live.tooShort", "live.tooLong"]) {
    await loadDictionary("en");
    const english = translate("en", key, { count: 143 });
    for (const locale of LOCALES) {
      if (locale === "en") continue;
      await loadDictionary(locale);
      assert.notEqual(
        translate(locale, key, { count: 143 }),
        english,
        `${locale} ${key} was copied from English rather than translated`,
      );
    }
  }
});

// ── A subject in the notes box (w34, upload-notes-box) ─────────────────────
//
// "cell respiration" typed into the notes box on /upload was answered with
// "Add 184 more characters" and nothing else — a true sentence, and no use to a
// student who has no notes to add, on a screen that can already build a pack
// from a subject. /try said the same with "Add 59 more characters". Both now
// offer the topic path, with the student's own words in the button. What
// decides it is `looksLikeTopic`, and it has to say no to a short note as
// firmly as it says yes to a subject: an offer to turn three lines of notes
// into "a pack on <three lines>" is the wrong screen answering.

test("a subject typed into the notes box reads as a topic", () => {
  for (const typed of [
    "cell respiration",
    "the french revolution",
    "  Photosynthesis  ",
    "光合作用",
    "細胞呼吸とは",
    "세포 호흡",
    "AI and 化学",
  ]) {
    assert.equal(looksLikeTopic(typed), true, `"${typed}" is a subject`);
  }
});

test("a short note is not mistaken for a subject", () => {
  const cases: [string, string][] = [
    ["a 3-line paste", "Mitochondria make ATP.\nGlycolysis happens in the cytoplasm.\nThe Krebs cycle is in the matrix."],
    // Short enough to pass every other rule: only the line break says it is
    // two things rather than the name of one, and a pack on "a\nb" is neither.
    ["two subjects on two lines", "cell respiration\nphotosynthesis"],
    ["a 201-character line", "x".repeat(201)],
    ["a 20-word sentence", "The French revolution began in 1789 when the Estates General met and the third estate declared itself a national assembly."],
    ["nothing", "   "],
    ["one character", "a"],
    ["a long Japanese sentence", "細胞呼吸はミトコンドリアで行われ、グルコースを分解してエネルギーを取り出し、その過程で二酸化炭素と水が生じる反応である。"],
  ];
  for (const [what, typed] of cases) {
    assert.equal(looksLikeTopic(typed), false, `${what} was offered as a topic`);
  }
  // And whatever it says yes to is something the topic path accepts and the
  // notes path refuses — otherwise the offer sits beside a working button.
  for (const typed of ["cell respiration", "the french revolution", "光合作用"]) {
    assert.equal(canGenerate(typed), false, `"${typed}" can already generate as notes`);
    assert.equal(notesHint(typed)?.kind, "short");
  }
});

// A link pasted into the notes box is one line and one "word" under the floor,
// so it passed every rule above and was offered as "a pack on
// “https://www.youtube.com/watch?v=…”": one tap spent a pack (on /try, the
// visitor's only one) on a URL the model cannot open. A link is what /upload's
// YouTube tab is for, and "add N more characters" is the right answer to it.
test("a pasted link is never offered as a topic", () => {
  for (const link of [
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/view?usp=sharing",
    "http://example.com",
    "HTTPS://YOUTU.BE/dQw4w9WgXcQ",
    "  https://youtu.be/dQw4w9WgXcQ  ",
    "youtu.be/dQw4w9WgXcQ",
    "drive.google.com/file/d/1AbC/view",
    "www.khanacademy.org",
    "watch this https://youtu.be/dQw4w9WgXcQ",
    "lecture 3 (www.example.edu)",
  ]) {
    assert.equal(looksLikeTopic(link), false, `the link "${link}" was offered as a topic`);
  }
  // And the rule is about links, not about dots or slashes in a subject.
  for (const subject of ["TCP/IP networking", "pH 7.4 buffers", "A.I. ethics", "U.S. history", "AS/A level biology", "St. Augustine"]) {
    assert.equal(looksLikeTopic(subject), true, `"${subject}" is a subject, and was refused as a link`);
  }
});

test("a paste far over the ceiling can be cut to one that generates, on a break", () => {
  const para = (i: number) =>
    `Lecture ${i}. The cell membrane controls what enters and leaves the cell, and transport proteins move ions against a gradient. ` +
    `Diffusion needs no energy! Does osmosis? Water follows the solute.`;
  let big = "";
  for (let i = 0; big.length < 250_000; i++) big += para(i) + (i % 3 === 2 ? "\n\n" : " ");
  assert.ok(big.length >= 250_000);
  assert.equal(canGenerate(big), false, "the fixture is over the ceiling to begin with");

  const cut = cutAtBoundary(big, MAX_NOTES_CHARS);
  assert.ok(cut.length <= MAX_NOTES_CHARS, `cut to ${cut.length}`);
  assert.ok(cut.length >= MAX_NOTES_CHARS / 2, `cut away more than half: ${cut.length}`);
  assert.ok(big.startsWith(cut), "the cut is the start of what was there, nothing rewritten");
  assert.match(cut.slice(-1), /\S/, "ends on text, not on whitespace");
  assert.match(big.charAt(cut.length), /\s/, "ends where a word does, not inside one");
  assert.match(cut, /[.!?]$/, "a paste made of sentences ends on one");
  assert.equal(canGenerate(cut), true, "what the button leaves is a pack the button can make");
  assert.equal(notesHint(cut), null, "and the box has nothing left to say about it");
});

test("the cut never leaves text over the ceiling, whatever the text", () => {
  // No whitespace at all, and an astral character straddling the limit: the
  // fallback is a hard cut, and a hard cut must not split a surrogate pair.
  assert.equal(cutAtBoundary("x".repeat(90_000), MAX_NOTES_CHARS).length, MAX_NOTES_CHARS);
  const astral = "a".repeat(9) + "😀" + "b".repeat(10);
  const hard = cutAtBoundary(astral, 10);
  assert.equal(hard, "a".repeat(9));
  // Under the ceiling it is left exactly as it was.
  assert.equal(cutAtBoundary("short notes", MAX_NOTES_CHARS), "short notes");
});

test("both screens offer the topic path through looksLikeTopic, beside the too-short sentence", () => {
  const upload = withoutComments(src(PAGE));
  const offer = upload.indexOf('t("upload.makeTopicInstead"');
  assert.ok(offer > 0, "/upload no longer renders the topic offer");
  const guard = upload.lastIndexOf('hint?.kind === "short" && looksLikeTopic(notes)', offer);
  assert.ok(guard > 0 && offer - guard < 800, "/upload's offer is not drawn under a short hint that looksLikeTopic");
  assert.match(upload, /setTopicOpen\(true\)/);
  assert.match(upload, /cutAtBoundary\(notes, MAX_NOTES_CHARS\)/, "/upload's over-the-ceiling cut is not wired");
  assert.match(upload, /hint\?\.kind === "long"/);

  const tryPage = withoutComments(src("app/try/page.tsx"));
  const needMore = tryPage.indexOf('t("growth.try.needMore"');
  assert.ok(needMore > 0);
  const decided = tryPage.indexOf("looksLikeTopic(typed)", needMore);
  assert.ok(decided > 0 && decided - needMore < 600, "/try's too-short branch does not decide the offer with looksLikeTopic");
  assert.ok(tryPage.includes('t("growth.try.makeTopicInstead"'), "/try no longer renders the topic offer");
  // Under its own sentence only: a notice about a pasted file or a failed run
  // is about something else, and the box may no longer hold the words.
  assert.match(
    tryPage,
    /topicOffer !== null && error\.text === topicOffer\.under && !topicOpen/,
    "/try's offer is drawn under a notice it was not made for",
  );
});

// Both offers quote what the student typed, and a button is as wide as its
// longest unbreakable run: body's `overflow-wrap: break-word` does not shorten
// that, so an 86-character token took /upload 567px wide at 320 and /try 502.
// `overflow-wrap: anywhere` (Tailwind's `wrap-anywhere`) is the one that does.
test("both topic offers can wrap whatever they quote, on a phone", () => {
  const classOf = (file: string, key: string): string => {
    const page = withoutComments(src(file));
    const at = page.indexOf(key);
    assert.ok(at > 0, `${file} no longer renders ${key}`);
    const open = page.lastIndexOf("<button", at);
    const cls = /className="([^"]*)"/.exec(page.slice(open, at));
    assert.ok(cls, `${file}'s offer button has no className`);
    return cls[1].split(/\s+/).join(" ");
  };
  for (const [file, key] of [
    [PAGE, 't("upload.makeTopicInstead"'],
    ["app/try/page.tsx", 't("growth.try.makeTopicInstead"'],
  ] as const) {
    const cls = classOf(file, key);
    assert.match(` ${cls} `, / wrap-anywhere /, `${file}'s offer cannot wrap a long token and pushes the page sideways`);
    assert.match(` ${cls} `, / max-w-full /, `${file}'s offer can grow past its column`);
  }
});
