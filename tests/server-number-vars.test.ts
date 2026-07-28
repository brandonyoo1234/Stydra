/**
 * The numbers in a server error, in the reader's own language.
 *
 * A route has no idea who is reading it. That is the entire reason failures
 * travel as `{ error, code, vars }`: the route names what went wrong, the
 * browser picks the words (lib/api-response.ts), and `interpolate` in lib/i18n
 * writes each number the way the reader's language writes numbers — 41,9 to a
 * German reader, 8,50,000 to a Hindi one.
 *
 * It can only do that to a value that is still a number when it arrives. Six
 * sites turned theirs into text first — `approx()` in lib/input-limits ("80k",
 * "1.5M") and four megabyte strings built with `toFixed(1)`, `Math.round` and a
 * bare division — so `interpolate` passed them straight through. The result was
 * a fully translated Japanese or German sentence with "3.5 MB" or "80k" sitting
 * in the middle of it: Latin digits, an English magnitude suffix, and a full
 * stop where most of Europe writes a comma. The upload size cap is the first
 * thing a new student can trip over, so it is also the first sentence some of
 * them ever read from us.
 *
 * These tests cover the three ways it comes back: the rounding rule itself, a
 * route stringifying a number again, and a dictionary dropping the unit that
 * moved out of the code and into the templates.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { LOCALES, type Locale } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { megabytes, formatMb, MAX_UPLOAD_BYTES } from "../lib/upload-limits";
import { checkText, checkExtracted, MAX_EXTRACTED_CHARS } from "../lib/input-limits";

const ROOT = join(import.meta.dirname, "..");
const MB = 1024 * 1024;

/** Every dictionary loaded once, so `translate` answers in the real language
 *  rather than falling back to English and quietly passing every assertion. */
const dictionaries = Promise.all(LOCALES.map((l) => loadDictionary(l)));

// ── The rounding rule ──────────────────────────────────────────────────────

test("a size rounds up and a cap rounds down, so the two can never print equal", () => {
  // Rounding both to nearest produced "that file is 4.3 MB and the cap is
  // 4.3 MB" for a file one byte over — the app refusing something it had just
  // finished saying was allowed.
  for (const cap of [MAX_UPLOAD_BYTES, 3.5 * MB, 8 * MB, 25 * MB, 40 * MB]) {
    const stated = megabytes(cap, "down");
    assert.ok(
      megabytes(cap + 1, "up") > stated,
      `a file one byte over ${cap} reports as ${megabytes(cap + 1, "up")} against a stated ${stated}`
    );
    // And the student who trims to the number we printed is under the real cap.
    assert.ok(stated * MB <= cap, `a stated ${stated} MB allows more than ${cap} bytes`);
  }
});

test("megabytes keeps one decimal, so a 4.6 MB photo isn't reported as 5", () => {
  assert.equal(megabytes(4.6 * MB), 4.6);
  assert.equal(megabytes(1.21 * MB, "up"), 1.3);
  assert.equal(megabytes(1.21 * MB, "near"), 1.2);
  assert.equal(megabytes(1.21 * MB, "down"), 1.2);
  assert.equal(megabytes(1.26 * MB, "near"), 1.3);
  assert.equal(megabytes(1.26 * MB, "down"), 1.2);
  // Nearest is the default, so a caller that forgets the argument gets the
  // reading a person would give the file rather than either safety margin.
  assert.equal(megabytes(1.21 * MB), megabytes(1.21 * MB, "near"));
});

test("formatMb writes the decimal mark the reader's language uses", () => {
  assert.equal(formatMb("en", 3.5 * MB), "3.5 MB");
  assert.equal(formatMb("de", 3.5 * MB), "3,5 MB");
  // Whole megabytes keep the decimal too — "4 MB" next to "4.2 MB" in the same
  // sentence reads as two different kinds of measurement.
  assert.equal(formatMb("en", 4 * MB), "4.0 MB");
});

// ── What the routes put in `vars` ──────────────────────────────────────────

test("the character-count refusals put numbers in vars, not sentences", async () => {
  const long = await checkText("a".repeat(1001), 1000, "notes")!.json();
  assert.equal(typeof long.vars.size, "number");
  assert.equal(typeof long.vars.limit, "number");

  const extracted = await checkExtracted("a".repeat(MAX_EXTRACTED_CHARS + 1))!.json();
  assert.equal(typeof extracted.vars.size, "number");
  assert.equal(typeof extracted.vars.limit, "number");
});

test("the counts are exact, so the message can't refuse a size it just allowed", async () => {
  // `approx()` rounded both numbers to a magnitude suffix, so 80,001 characters
  // against an 80,000 limit read as "80k, and the limit is 80k".
  const json = await checkText("a".repeat(1001), 1000, "notes")!.json();
  assert.equal(json.vars.size, 1001);
  assert.equal(json.vars.limit, 1000);
  assert.ok(json.vars.size > json.vars.limit, "the reported size doesn't exceed the reported limit");
});

test("the English error sentence still spells its numbers out for the log", async () => {
  // `error` is for logs and callers that aren't a browser, so it is the one
  // place a number here is formatted rather than sent.
  const body = await checkText("a".repeat(80_001), 80_000, "notes")!.json();
  assert.match(body.error, /80,001/);
  assert.match(body.error, /80,000/);
});

// ── Source guards: the shapes that turn a number back into text ────────────

/** Index just past the string starting at `start`, stepping over `${…}` code. */
function skipString(src: string, start: number): number {
  const quote = src[start];
  let i = start + 1;
  while (i < src.length) {
    if (src[i] === "\\") {
      i += 2;
      continue;
    }
    if (src[i] === quote) return i + 1;
    if (quote === "`" && src[i] === "$" && src[i + 1] === "{") {
      let depth = 1;
      i += 2;
      while (i < src.length && depth > 0) {
        const c = src[i];
        if (c === '"' || c === "'" || c === "`") {
          i = skipString(src, i);
          continue;
        }
        if (c === "{") depth++;
        else if (c === "}") depth--;
        i++;
      }
      continue;
    }
    i++;
  }
  return i;
}

/** Index past a comment or string starting at `i`, or -1 if one isn't there. */
function skipAtomic(src: string, i: number): number {
  if (src[i] === "/" && src[i + 1] === "/") {
    const nl = src.indexOf("\n", i);
    return nl < 0 ? src.length : nl;
  }
  if (src[i] === "/" && src[i + 1] === "*") {
    const end = src.indexOf("*/", i);
    return end < 0 ? src.length : end + 2;
  }
  if (src[i] === '"' || src[i] === "'" || src[i] === "`") return skipString(src, i);
  return -1;
}

/**
 * The text of every `vars: { … }` object literal in `src`.
 *
 * Sliced to the literal rather than matched against the whole file: a backtick
 * anywhere in a route would otherwise satisfy — or falsely fail — a check about
 * what is inside one particular object.
 */
function varsLiterals(src: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < src.length) {
    const skipped = skipAtomic(src, i);
    if (skipped >= 0) {
      i = skipped;
      continue;
    }
    if (src.startsWith("vars:", i) && !/[\w$.]/.test(src[i - 1] ?? "")) {
      let j = i + "vars:".length;
      while (j < src.length && /\s/.test(src[j])) j++;
      if (src[j] === "{") {
        let depth = 0;
        let k = j;
        while (k < src.length) {
          const inner = skipAtomic(src, k);
          if (inner >= 0) {
            k = inner;
            continue;
          }
          if (src[k] === "{") depth++;
          else if (src[k] === "}" && --depth === 0) break;
          k++;
        }
        out.push(src.slice(j, k + 1));
        i = j + 1;
        continue;
      }
    }
    i++;
  }
  return out;
}

function tsFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) tsFiles(full, out);
    else if (entry.endsWith(".ts")) out.push(full);
  }
  return out;
}

/** Every `vars` literal in the code that builds error payloads, with its file. */
const PAYLOADS = [...tsFiles(join(ROOT, "app", "api")), ...tsFiles(join(ROOT, "lib"))].flatMap(
  (file) =>
    varsLiterals(readFileSync(file, "utf8")).map((literal) => ({
      file: file.slice(ROOT.length + 1),
      literal,
    }))
);

test("the scanner finds the vars payloads it is supposed to be checking", () => {
  // A guard that matches nothing passes forever. These are the four upload
  // messages the whole file is about, so if the scan stops seeing them the
  // guards below have stopped guarding anything.
  assert.ok(PAYLOADS.length >= 10, `only found ${PAYLOADS.length} vars payloads`);
  for (const route of ["extract-doc", "extract-image", "extract-pdf", "solve"]) {
    assert.ok(
      PAYLOADS.some((p) => p.file.includes(route)),
      `no vars payload found in /api/${route}`
    );
  }
  // And it reads a literal rather than the rest of the file: this one is a
  // whole object, brace to brace.
  const solve = PAYLOADS.find((p) => p.literal.includes("MAX_IMAGE_MB"));
  assert.ok(solve, "the photo cap payload wasn't found");
  assert.match(solve.literal, /^\{[^{}]*\}$/);
});

test("no vars value is built out of a template literal or a rounding call", () => {
  // These are the four shapes that produced the bug, and a backtick is the one
  // that produced four of the six: a number inside `${…} MB` is a string by the
  // time it reaches the browser, and `interpolate` leaves strings alone.
  for (const { file, literal } of PAYLOADS) {
    for (const shape of ["`", ".toFixed(", ".toLocaleString(", "formatMb("]) {
      assert.ok(
        !literal.includes(shape),
        `${file} builds a vars value with ${shape} — send the number and let the reader's locale write it: ${literal}`
      );
    }
  }
});

test("a number inside a vars value is never a quoted string", () => {
  // "3.5" travels as text and prints as text. A file type or a plan name is
  // genuinely a string; a digit inside one means a number took the wrong road.
  for (const { file, literal } of PAYLOADS) {
    for (const [quoted] of literal.matchAll(/(["'])(?:\\.|(?!\1)[^\\])*\1/g)) {
      assert.doesNotMatch(
        quoted,
        /\d/,
        `${file} sends the number ${quoted} as a string, so the reader's language can't format it`
      );
    }
  }
});

test("each upload route states its cap from the constant it enforces", () => {
  // Two numbers — the one the check uses and the one the sentence quotes — is
  // how a cap gets raised in one place and stays wrong in the other.
  const derived: [string, string][] = [
    ["app/api/extract-doc/route.ts", "MAX_BYTES"],
    ["app/api/extract-image/route.ts", "MAX_IMAGE_BYTES"],
    ["app/api/solve/route.ts", "MAX_IMAGE_BYTES"],
    ["app/api/extract-pdf/route.ts", "MAX_PDF_BYTES"],
  ];
  for (const [file, bytes] of derived) {
    const src = readFileSync(join(ROOT, file), "utf8");
    assert.match(
      src,
      new RegExp(`megabytes\\(${bytes},\\s*"down"\\)`),
      `${file} doesn't derive its stated cap from ${bytes}`
    );
  }

  // The one number that is a size rather than a cap rounds the other way, for
  // the same reason: "that PDF is 40 MB, the limit is 40 MB" explains nothing.
  assert.match(
    readFileSync(join(ROOT, "app/api/extract-pdf/route.ts"), "utf8"),
    /megabytes\(file\.size,\s*"up"\)/,
    "the PDF's own size doesn't round up, so it can print equal to the cap"
  );
});

test("lib/input-limits no longer rounds a count into an English suffix", () => {
  const src = readFileSync(join(ROOT, "lib", "input-limits.ts"), "utf8");
  // The form that has to be gone, not the form that has to be present: a
  // replacement helper under another name is the same bug.
  assert.doesNotMatch(src, /function approx\b/);
  assert.doesNotMatch(src, /"k"|'k'|`k`/);
  assert.doesNotMatch(src, /\bM`|\bM"|\bM'/);
});

// ── End to end, in nine languages ──────────────────────────────────────────

/** The vars each size message is sent with, using numbers a route really sends. */
const SIZE_MESSAGES: [string, Record<string, string | number>][] = [
  ["errors.fileTooLarge", { name: "lecture.pptx", limit: megabytes(25 * MB, "down") }],
  ["errors.photoTooLarge", { limit: megabytes(3.5 * MB, "down") }],
  ["errors.pdfTooLarge", { size: megabytes(41.9 * MB, "up") }],
  ["errors.pdfScanTooLarge", { limit: megabytes(8 * MB, "down") }],
];

test("every language keeps the unit next to the size it formats", async () => {
  // "MB" moved out of the code and into the templates, so it is now nine
  // strings' job to keep it — and a missing one reads as a bare number.
  await dictionaries;
  // First that the dictionaries really loaded. `translate` falls back to
  // English for a locale it hasn't got, and English has the unit — so without
  // this the loop below would pass on nine copies of the English sentence.
  const english = translate("en", "errors.fileTooLarge", SIZE_MESSAGES[0][1]);
  for (const locale of LOCALES.filter((l) => l !== "en")) {
    assert.notEqual(
      translate(locale, "errors.fileTooLarge", SIZE_MESSAGES[0][1]),
      english,
      `${locale} is answering with the English fallback`
    );
  }

  for (const locale of LOCALES) {
    for (const [key, vars] of SIZE_MESSAGES) {
      assert.match(
        translate(locale, key, vars),
        /\bMB\b/,
        `${locale} ${key} lost the unit: ${translate(locale, key, vars)}`
      );
    }
  }
});

test("a German reader gets a German decimal mark in the megabytes", async () => {
  await dictionaries;
  // 41.9 MB, the size of an ordinary scanned lecture course.
  for (const locale of ["es", "fr", "pt", "de"] as Locale[]) {
    const sentence = translate(locale, "errors.pdfTooLarge", { size: 41.9 });
    assert.ok(sentence.includes("41,9"), `${locale} wrote the size as "${sentence}"`);
    assert.ok(!sentence.includes("41.9"), `${locale} kept an English decimal point`);
  }
  assert.ok(translate("en", "errors.pdfTooLarge", { size: 41.9 }).includes("41.9"));
});

test("a Hindi reader gets Hindi grouping in the character count", async () => {
  await dictionaries;
  // Hindi groups the last three digits and then in pairs: 8,50,000.
  assert.ok(
    translate("hi", "errors.textTooLong", { size: 850_000, limit: 400_000 }).includes("8,50,000"),
    "the Hindi count isn't grouped the way Hindi groups numbers"
  );
  assert.ok(translate("de", "errors.textTooLong", { size: 850_000, limit: 400_000 }).includes("850.000"));
  // French uses a narrow no-break space, which is still not a comma.
  assert.match(
    translate("fr", "errors.textTooLong", { size: 850_000, limit: 400_000 }),
    /850[\s\u202f\u00a0]000/
  );
});
