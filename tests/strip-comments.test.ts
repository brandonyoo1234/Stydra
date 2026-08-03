/**
 * The helper that decides what the source-scanning guards can see.
 *
 * `tests/strip-comments.ts` exists because two of those guards were running
 * against a copy of the tree with a hundred and fifty lines missing from one
 * file and no sign that anything was wrong. A guard that scans less than it
 * thinks it does passes, always, and says nothing — so the stripper itself
 * needs holding to the cases that broke it.
 *
 * Each test below is a real shape from this codebase: a glob in a line comment,
 * a URL in a string, a regex with a slash in a character class.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { withoutComments, withoutCssComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");

test("a comment mentioning a comment doesn't eat the code after it", () => {
  // The exact shape from app/settings/page.tsx: a line comment quoting an
  // accept attribute. Read naively, the glob opens a block comment that runs
  // until the next closing delimiter — in that file, past the request a guard
  // was supposed to be checking.
  const code = [
    '// `accept="image/*"` is a filter, not a check.',
    'const res = await fetchWithDeadline("/api/delete-account");',
    "{/* Language */}",
  ].join("\n");

  const bare = withoutComments(code);
  assert.match(bare, /fetchWithDeadline\("\/api\/delete-account"\)/);
  assert.doesNotMatch(bare, /accept/);
  assert.doesNotMatch(bare, /Language/);
});

test("a URL in a string is not a comment", () => {
  const bare = withoutComments('const a = "https://api.resend.com/emails"; const b = 1;');
  assert.match(bare, /api\.resend\.com\/emails/);
  assert.match(bare, /const b = 1;/);
});

test("a slash inside a character class doesn't end the regex", () => {
  // /[^/]+/ is one regex. Read as two delimiters it ends mid-expression and
  // everything after it shifts by one state.
  const bare = withoutComments('const m = /[^/]+/.exec(s); const after = fetch("x");');
  assert.match(bare, /const after = fetch\("x"\);/);
});

test("a division sign is not the start of a regex", () => {
  const bare = withoutComments('const half = total / 2; const after = fetch("x");');
  assert.match(bare, /const after = fetch\("x"\);/);
});

test("what is inside a block comment stays out", () => {
  const bare = withoutComments("/* select(\"*\") is banned; see below */ const ok = 1;");
  assert.doesNotMatch(bare, /select/);
  assert.match(bare, /const ok = 1;/);
});

test("an escaped quote doesn't end the string it's in", () => {
  const bare = withoutComments('const s = "he said \\"// not a comment\\""; const after = 1;');
  assert.match(bare, /not a comment/);
  assert.match(bare, /const after = 1;/);
});

test("a comment between two tokens leaves them two tokens", () => {
  // Replaced with a space rather than nothing, so `a/**/b` doesn't read as `ab`
  // to a guard matching on identifiers.
  assert.equal(withoutComments("a/* x */b").trim(), "a b");
});

test("a block comment leaves the lines under it where they were", () => {
  // Guards report where they found something, and most of this codebase's
  // interesting lines sit under a doc comment. Collapsing the comment to a
  // space moved every line after it up by however many lines the comment ran,
  // so the failure message pointed at whatever happened to be there instead —
  // in a file where the thing to fix is one attribute on one line.
  const code = ["const before = 1;", "/**", " * Two lines of prose.", " */", "const after = 2;"].join("\n");
  const bare = withoutComments(code);
  assert.equal(bare.split("\n").length, 5, "the stripped text has a different number of lines");
  assert.equal(bare.slice(0, bare.indexOf("const after")).split("\n").length, 5,
    "`const after` moved off line 5");
});

test("a template literal keeps its interpolation", () => {
  // The study screen's requests are built this way, and the guard that checks
  // their budgets reads the URL back out of the source.
  const bare = withoutComments("await fetchWithDeadline(`/api/pack/${packId}/members`, init);");
  assert.match(bare, /`\/api\/pack\/\$\{packId\}\/members`/);
});

// ── One home, and the measurement that says why ─────────────────────────────

/**
 * The two-regex stripper, for the one test that has to demonstrate it.
 *
 * Built from two string halves joined at runtime, so the shape the guard below
 * forbids is not spelled contiguously anywhere in this file. The behaviour is
 * identical; only the typography steps out of the way of the rule it justifies.
 * Writing it with `[*]` for an escaped star is not enough — the guard folds the
 * two spellings together on purpose, because that substitution is exactly what
 * somebody working around it would try first.
 */
const naive = (source: string) =>
  source.replace(new RegExp("/[*][\\s" + "\\S]*?[*]/", "g"), "").replace(/\/\/[^\n]*/g, "");

test("the naive form still eats real code out of this tree, both halves of it", () => {
  // Not a fixture — the files as they are on disk. Both halves of the two-regex
  // form are wrong on this codebase, in different places:
  //
  // The block half, on app/solve/page.tsx: `accept="image/*"` is a real
  // attribute on that screen's file input — the wildcard is deliberate there,
  // because the canvas re-encodes whatever the browser can decode — and the
  // slash-star in the middle of it opens a comment as far as a scan looking
  // only for delimiters is concerned. The next real closing delimiter is
  // forty-odd lines down, so the drop zone, its instructions and the camera
  // button all vanish: every way into the page, out of the file that draws it.
  // (The input's own tag survives in part — the phantom opens halfway through
  // it — which is the shape of this failure: not a hole with edges, a splice.)
  //
  // This anchor used to be a comment in app/settings/page.tsx quoting the same
  // glob, and moved when that comment stopped quoting it. Real code is the
  // better demonstration anyway — a swallowed comment costs a scan nothing.
  const solve = readFileSync(join(ROOT, "app/solve/page.tsx"), "utf8");
  assert.match(withoutComments(solve), /htmlFor="solve-photo"/, "the zone moved; this needs a new anchor");
  assert.match(withoutComments(solve), /capture="environment"/);
  assert.doesNotMatch(naive(solve), /htmlFor="solve-photo"/);
  assert.doesNotMatch(naive(solve), /capture="environment"/);

  // And the line half, on every file that writes down a URL: `//` inside a
  // string is not a comment, and treating it as one deletes the rest of the
  // line. This is the quieter of the two and by far the more widespread — the
  // canonical origin, the schema.org context, and the ten dictionaries' example
  // YouTube link are all mid-line.
  //
  // The anchor is the origin's own declaration, which is the one line in the
  // tree that tests/site-origin.test.ts guarantees stays where it is. It used to
  // be `metadataBase` in app/layout.tsx, and moved when that stopped spelling
  // the origin out and started reading it from here.
  const origin = readFileSync(join(ROOT, "lib/public-pages.ts"), "utf8");
  assert.match(withoutComments(origin), /SITE_ORIGIN = "https:\/\/stydra\.xyz"/);
  assert.doesNotMatch(naive(origin), /stydra\.xyz/);
});

/**
 * A file that strips comments itself instead of importing it.
 *
 * Three signals, because the mistake has been made under three spellings: a
 * function named for the job, the two-regex form inline in an expression, and
 * the stylesheet read through the walker written for TypeScript. Returns what it
 * found, so a failure names the shape as well as the file.
 */
function localStripper(code: string): string | null {
  const named = code.match(/function\s+(\w*[Cc]omments\w*)\s*\(/);
  if (named) return `function ${named[1]}`;
  // The block-comment regex, whichever way its delimiters are spelled. An
  // escaped star and a one-character class are the same pattern, and the second
  // spelling is the one somebody reaches for precisely when a guard is watching
  // for the first — it is how this very file writes it, two tests down. So:
  // drop the backslashes, fold `[star]` to `star`, and both forms are one
  // string. Built from halves, so this line is not an instance of itself.
  const spelling = code.replace(/\\/g, "").replaceAll("[*]", "*");
  if (spelling.includes("*[sS]" + "*?*")) return "the two-regex form";
  // And the stylesheet read as anything other than a stylesheet: through the
  // TypeScript walker, which is the wrong one of the two, or through none at all,
  // which leaves a commented-out declaration looking like a live one. Only a read
  // counts — four files name globals.css in prose and have no business here.
  for (const m of code.matchAll(/globals\.css/g)) {
    const before = code.slice(Math.max(0, m.index - 90), m.index);
    if (!/\b(readFileSync|src)\(/.test(before)) continue;
    if (!/\bwithoutCssComments\(/.test(before)) return "the stylesheet not read through withoutCssComments";
  }
  return null;
}

/**
 * Every file under `tests/` that strips comments itself, `exempt` aside.
 *
 * The exemption is an argument rather than a hardcoded name because that is what
 * lets the check below prove this read anything at all. A skip clause that came
 * to match every file — one edit to the extension test does it — would report a
 * clean tree forever, which is the same silence this whole module exists to end.
 */
function localStrippers(exempt: Set<string>): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(join(ROOT, "tests")).sort()) {
    if (!entry.endsWith(".ts") || exempt.has(entry)) continue;
    const shape = localStripper(readFileSync(join(ROOT, "tests", entry), "utf8"));
    if (shape) found.push(`${entry}: ${shape}`);
  }
  return found;
}

test("nothing under tests/ strips comments by itself", () => {
  // strip-comments.ts is the one place both spellings are allowed to be.
  assert.deepEqual(
    localStrippers(new Set(["strip-comments.ts"])), [],
    "these read the tree through a stripper of their own, which is how twenty-three " +
    "guards came to be scanning app/settings/page.tsx with a hundred and sixty-eight " +
    "lines of it missing and every URL in the tree truncated at its slashes — " +
    'import { withoutComments } from "./strip-comments" instead, or ' +
    "withoutCssComments if what is being read is the stylesheet",
  );

  // And that empty list is an answer rather than an absence: exempt nothing and
  // the module that owns the job is named, on whichever of its two exports comes
  // first. Which one is not the point; that the sweep still opens files is.
  assert.deepEqual(
    localStrippers(new Set()), ["strip-comments.ts: function withoutCssComments"],
    "the sweep stopped finding anything at all, which makes the check above vacuous",
  );
});

test("all three signals in that check actually catch something", () => {
  // Without this the guard passes loudest when it has stopped working: patterns
  // that match nothing report every file in tests/ as clean.
  // Each fixture is joined from two halves. Written out, this file would contain
  // the shapes it forbids and the guard above would flag the test that proves it
  // works — which is a real thing that happened while this was being written.
  const twoRegex = 'const bare = s.replace(/\\/\\*[\\s' + '\\S]*?\\*\\//g, "");';
  assert.equal(localStripper(twoRegex), "the two-regex form");
  // The same pattern with a one-character class where the escape was. This is
  // the spelling that walked past the first version of this guard — and it did
  // so in a mutation run, not in review, which is the point of running one.
  const bracketed = 'const bare = s.replace(new RegExp("/[*][\\\\s' + '\\\\S]*?[*]/", "g"), "");';
  assert.equal(localStripper(bracketed), "the two-regex form");
  assert.equal(localStripper("function " + "withoutComments(s: string) { return s; }"),
    "function withoutComments");
  assert.equal(localStripper("function " + "stripComments(s: string) { return s; }"),
    "function stripComments");
  // The stylesheet through the walker written for TypeScript, then through none
  // at all, then done right. The first two are split at `src(` so that this
  // file's own source does not read as a stylesheet read missing its stripper.
  assert.equal(localStripper('const CSS = withoutComments(sr' + 'c("app/globals.css"));'),
    "the stylesheet not read through withoutCssComments");
  assert.equal(localStripper('const css = readFileSyn' + 'c("app/globals.css", "utf8");'),
    "the stylesheet not read through withoutCssComments");
  assert.equal(localStripper('const CSS = withoutCssComments(src("app/globals.css"));'), null);
  // A file that only talks about the sheet is not a file that reads it.
  assert.equal(localStripper("// the focus ring in globals.css does the rest"), null);
  assert.equal(localStripper('const ok = withoutComments(src("app/page.tsx"));'), null);
});

// ── The CSS half ────────────────────────────────────────────────────────────

test("a stylesheet keeps its slashes", () => {
  // Both of the reasons withoutComments can't be pointed at CSS. The url() is
  // the sheet's own noise texture; the `%` before a `/` is what makes the
  // TypeScript walker start reading a regex.
  const sheet = [
    '.noise { background-image: url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\'%3E"); }',
    "/* A comment. */",
    ".pill { border-radius: 50% / 20%; font: 12px/1.5 sans-serif; }",
  ].join("\n");
  const bare = withoutCssComments(sheet);
  assert.match(bare, /www\.w3\.org\/2000\/svg/, "the url lost its tail");
  assert.match(bare, /border-radius: 50% \/ 20%/);
  assert.match(bare, /font: 12px\/1\.5 sans-serif/);
  assert.doesNotMatch(bare, /A comment/);
});

test("a block comment in a stylesheet leaves the rules under it where they were", () => {
  const sheet = [".a { color: red; }", "/*", " * Two lines.", " */", ".b { color: blue; }"].join("\n");
  const bare = withoutCssComments(sheet);
  // The stars a doc comment is drawn with are inside it. A scan that ended the
  // comment at the first one would leave its prose in the sheet, and prose in a
  // stylesheet is a selector as far as the rule parser reading it is concerned.
  assert.doesNotMatch(bare, /Two lines/);
  assert.equal(bare.split("\n").length, 5);
  assert.equal(bare.slice(0, bare.indexOf(".b")).split("\n").length, 5, "`.b` moved off line 5");
});

test("a comment delimiter inside a CSS string is content", () => {
  const bare = withoutCssComments('.a::before { content: "/*"; color: red; }');
  assert.match(bare, /content: "\/\*"/);
  assert.match(bare, /color: red/);
});

test("an escaped quote does not end a CSS string early", () => {
  // `content: "\""` is a quote inside a quoted string, and a walker that reads
  // the escaped one as the closing one thinks everything after it is code —
  // so the `/*` two characters later opens a comment that never closes, and the
  // rest of the sheet is gone. One backslash in the fixture, two in the source.
  const bare = withoutCssComments('.a::before { content: "\\"/*\\""; color: red; }');
  assert.match(bare, /color: red/, "the sheet ended at an escaped quote");
});
