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
import { withoutComments } from "./strip-comments";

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
