/**
 * The walkers 57 test files are built on, and which nothing tested.
 *
 * Everything in tests/source-scan.ts fails the same way: quietly, by finding
 * less. A scan that ends a string literal one character early counts the rest
 * of the file at the wrong nesting, hands back a region that stops in the
 * middle of the function it was asked for, and the guard reading that region
 * passes — having looked at a third of what it was pointed at. There is no
 * assertion to fail and no output to notice. The same is true one level up:
 * a `sources()` that stopped recursing, an `apiRoutes()` that read `app/api`
 * flat, a `routesOnDisk()` that counted `(marketing)` as a URL segment. Each
 * makes every rule built on it narrower than it reads, in silence.
 *
 * So the character-level walkers are checked against fixtures holding the case
 * that breaks the naive version — a `}` inside a string, a `>` inside a JSX
 * handler, a template literal nested inside another one's `${…}` — and the
 * collection walkers against the tree, on the facts their own docblocks claim.
 * Fixtures for the first because the answer has to be exact and a real file
 * would drift; the tree for the second because "found everything" is a claim
 * about the tree and a fixture can't make it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

import {
  apiRoutes, block, blockEnd, closeParen, pastString, routesOnDisk,
  skipString, sources, src, tablesNamed, tag, tagEnd, typeArgsEnd,
} from "./source-scan";
// The module as a whole, for the one test that asks what is in it rather than
// using a named part of it.
import * as scan from "./source-scan";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");

/** The index of `needle` in `s`, asserted unique so a fixture can't drift. */
function only(s: string, needle: string): number {
  const at = s.indexOf(needle);
  assert.ok(at >= 0, `the fixture no longer contains ${needle}`);
  assert.equal(s.indexOf(needle, at + 1), -1, `${needle} appears twice in the fixture`);
  return at;
}

// ── skipString: where a literal actually ends ──────────────────────────────

test("a string ends at its own closing quote, and pastString one past it", () => {
  const s = 'const a = "hello"; ';
  const open = s.indexOf('"');
  assert.equal(s[skipString(s, open)], '"', "not standing on the closing quote");
  assert.equal(skipString(s, open), s.lastIndexOf('"'));
  assert.equal(pastString(s, open), s.lastIndexOf('"') + 1);
  assert.equal(s[pastString(s, open)], ";", "the two readings are one character apart");
});

test("an escaped quote doesn't end the string", () => {
  const s = 'x("a\\"b")';
  const open = only(s, '"a');
  assert.equal(s.slice(open, skipString(s, open) + 1), '"a\\"b"');
});

test("a brace, paren or quote inside a literal is text", () => {
  const s = "t(\"}{)(`'\") ";
  const open = s.indexOf('"');
  assert.equal(skipString(s, open), s.lastIndexOf('"'),
    "stopped on a character that is inside the string, not on its end");
});

test("a template literal nested inside another one's substitution", () => {
  // The shape this walker exists for, and the app's own: 26 in the tree, most
  // of them building prompts. Scanning for the next backtick ends the outer
  // literal on the inner one's opening tick — a third of the way in.
  const s = "const u = `/auth?redirect=${encodeURIComponent(`${p}${q}`)}`;";
  const open = only(s, "`/auth");
  assert.equal(skipString(s, open), s.lastIndexOf("`"),
    "the outer literal ended inside its own substitution");
  assert.equal(s.slice(open, skipString(s, open) + 1).match(/`/g)?.length, 4,
    "all four backticks belong to the one outer literal");
});

test("a brace inside the substitution's own string doesn't close the substitution", () => {
  // `{` rather than `}`, deliberately. A `}` in there is self-correcting: the
  // walk ends the substitution one character early, and the scan for the outer
  // backtick then skips the same characters anyway and lands in the right
  // place. An unbalanced `{` isn't — the substitution never closes, the outer
  // literal runs to the end of the file, and every brace after it is counted at
  // the wrong depth. The AI routes write exactly this, telling a model to
  // answer with `{"cards": […]}` from inside a template literal.
  const s = 'const m = `a${f("{")}b`;';
  const open = only(s, "`a");
  assert.equal(skipString(s, open), s.lastIndexOf("`"),
    "the substitution's own string wasn't treated as text");
  assert.equal(skipString('const m = `a${f("}")}b`;', open), s.lastIndexOf("`"));
});

test("an unterminated literal stops at the end of the file, not past it", () => {
  const s = 'const a = "never closed';
  const open = only(s, '"');
  assert.equal(skipString(s, open), s.length);
  assert.equal(pastString(s, open), s.length, "a caller would index past the string it was given");
});

// ── blockEnd / block: where a function body actually ends ──────────────────

test("a `}` inside a string doesn't close the block", () => {
  const s = 'function f() { const a = "}"; return a; }';
  const open = only(s, "{ const");
  assert.equal(block(s, open), '{ const a = "}"; return a; }',
    "the body ends at the brace inside the string, so everything after it reads as absent");
});

test("nested blocks close in the right order", () => {
  const s = "function f() { if (a) { g(); } h(); } i();";
  const open = only(s, "{ if");
  assert.equal(block(s, open), "{ if (a) { g(); } h(); }");
  assert.equal(s.slice(blockEnd(s, open)), " i();");
});

test("a block that is never closed ends at the end of the file", () => {
  const s = "function f() { if (a) {";
  assert.equal(blockEnd(s, only(s, "{ if")), s.length);
});

test("every function in the app has a body that balances", () => {
  // The property, over the real tree rather than a fixture: whatever the app
  // is written like today, the walker lands on a `}` for every function in it.
  // A walker that ends a literal early runs off the end of most files and
  // returns `source.length`, which is not a `}` for all but the last.
  let checked = 0;
  for (const [rel, raw] of sources()) {
    const code = withoutComments(raw);
    for (const m of code.matchAll(/\bfunction\s+\w+\s*\([^()]*\)\s*\{/g)) {
      const open = m.index + m[0].length - 1;
      const body = block(code, open);
      checked++;
      assert.equal(body.at(-1), "}", `${rel}: ${m[0]} runs to the end of the file`);
      assert.equal(blockEnd(body, 0), body.length, `${rel}: ${m[0]} closes early`);
    }
  }
  assert.ok(checked > 100, `only ${checked} functions found — the source walk stopped walking`);
});

test("the walkers are given source with the comments already gone", () => {
  // Not a detail: an apostrophe in English prose is a quote to a walker, and
  // the app's comments are full of them. `// the user's row` opens a literal
  // that runs to the next `'` several comments later, and every brace between
  // the two is counted as text. Run over app/ raw, 34 files come out with
  // function bodies that never close. The walkers say so — "comments are the
  // caller's problem" — and 57 test files are the caller.
  const s = "function f() {\n  // the reader's language\n  return 1;\n}\nafter();";
  assert.equal(block(withoutComments(s), s.indexOf("{")).at(-1), "}");
  assert.equal(block(s, s.indexOf("{")).at(-1), ";",
    "an unbalanced apostrophe stopped mattering; the note above can go");
});

/** The walkers whose first argument is source they will read as code. */
const WALKERS = /\b(block|blockEnd|tag|tagEnd|closeParen|typeArgsEnd|guardsAt)\(\s*([A-Za-z_$][\w$]*)\s*,/g;
/**
 * The two walkers a comment can't mislead, and why they are the exception.
 *
 * Both are handed a position the caller has already decided holds a quote, and
 * read from there — so a caller that finds its own quotes is a caller that has
 * already dealt with comments its own way. tests/api-error-codes and
 * tests/server-number-vars both do exactly that: they walk raw source, take
 * `//` and comment blocks out as they go, and reach for `pastString` only once
 * they are standing on a literal. Asking those two to strip first would be
 * asking them to skip the thing they exist to find.
 */
const ON_A_QUOTE = new Set(["skipString", "pastString"]);
/** Reads that hand back a file exactly as it sits on disk, comments and all. */
const RAW = /\bsrc\s*\(|\breadFileSync\s*\(|\bsources\s*\(\)|\bapiRoutes\s*\(\)/;
/** The two spellings of taking them out — one for this language, one for CSS. */
const STRIPPED = /withoutComments\s*\(|withoutCssComments\s*\(/;

/**
 * Where a name in a test file got its text, as the expressions it was bound from.
 *
 * Both spellings that matter here: `const code = …`, and the destructuring
 * `for (const [rel, raw] of sources())` that half the guards in this suite
 * start with. A name bound twice keeps both, because which one reaches a given
 * call is exactly the question.
 */
function bindings(code: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (name: string, from: string) => out.set(name, [...(out.get(name) ?? []), from]);
  for (const m of code.matchAll(/\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*([^\n;]*)/g)) add(m[1], m[2]);
  for (const m of code.matchAll(/\bfor\s*\(\s*const\s*\[[^\]]*?,\s*([A-Za-z_$][\w$]*)\s*\]\s*of\s*([^\n)]*)/g)) {
    add(m[1], m[2]);
  }
  return out;
}

/**
 * Every walker call in `code` whose source argument still has its comments,
 * as `line: walker(name, …)`.
 *
 * Read per enclosing `test(` rather than per file, because `const route =
 * src(ROUTE)` in one test and a stripped `route` in another are two different
 * names as far as this question goes, and treating them as one lets either hide
 * the other. A name this can't resolve — a parameter, a slice of an earlier
 * walker's result, a fixture written out inline — is left alone: the claim is
 * "this one is definitely raw", not "this one is definitely fine".
 *
 * Takes source rather than a path so the fixtures below can hold the shapes it
 * has to tell apart. A resolver that answered "nothing is raw" to everything
 * would satisfy the sweep over a clean tree in silence, which is the failure
 * this whole file is about.
 */
function rawWalkerCalls(code: string): string[] {
  const fileScope = bindings(code);
  const out: string[] = [];

  for (const m of code.matchAll(WALKERS)) {
    const openedAt = code.lastIndexOf("test(", m.index);
    const enclosing = openedAt < 0 ? fileScope : bindings(block(code, code.indexOf("{", openedAt)));
    const seen = new Set<string>();

    const isRaw = (name: string): boolean => {
      if (seen.has(name)) return false;
      seen.add(name);
      const from = enclosing.get(name) ?? fileScope.get(name);
      if (!from) return false;
      // Stripped anywhere in the chain wins: the question is whether the text
      // reaching the walker still has comments, and one pass is enough.
      if (from.some((f) => STRIPPED.test(f))) return false;
      if (from.some((f) => RAW.test(f))) return true;
      return from.some((f) => [...f.matchAll(/\b([A-Za-z_$][\w$]*)\b/g)].some((n) => isRaw(n[1])));
    };

    if (isRaw(m[2])) out.push(`${code.slice(0, m.index).split("\n").length}: ${m[1]}(${m[2]}, …)`);
  }
  return out;
}

test("the list of walkers is every walker there is", () => {
  // Otherwise the sweep below narrows by omission: a walker left out of that
  // pattern is a walker nothing checks the callers of, and the sweep goes on
  // reporting an empty list either way. Read off the module rather than written
  // down twice — a walker takes `source` first, and that is what makes it one.
  const walking = Object.entries(scan)
    .filter(([, v]) => typeof v === "function" && /^\(?source\s*[,)]/.test(v.toString().split("(")[1] ?? ""))
    .map(([name]) => name)
    .sort();
  assert.ok(walking.length >= 8, `only ${walking.length} walkers found — the signature read stopped reading`);

  const probe = new RegExp(WALKERS.source); // the pattern itself, asked about one name at a time
  const missing = walking.filter((name) => !ON_A_QUOTE.has(name) && !probe.test(`${name}(source, 0)`));
  assert.deepEqual(missing, [], "these read source as code and nothing checks what they are handed");
  const spurious = [...ON_A_QUOTE].filter((name) => !walking.includes(name));
  assert.deepEqual(spurious, [], "the exception names a walker that no longer exists");
});

test("a raw read reaching a walker is recognised, and a stripped one isn't", () => {
  // The positive half, on fixtures, because the sweep below is a "nothing is
  // wrong" assertion and an empty answer satisfies it whether the resolver read
  // the suite or nothing at all.
  const call = (bind: string) => `test("x", () => {\n  ${bind}\n  block(s, 0);\n});`;
  assert.deepEqual(rawWalkerCalls(call('const s = src("app/page.tsx");')).length, 1);
  assert.deepEqual(rawWalkerCalls(call('const s = withoutComments(src("app/page.tsx"));')), []);
  // Through a name, which is how most of the suite reaches a walker: the read
  // and the call are rarely the same line.
  assert.deepEqual(
    rawWalkerCalls(`test("x", () => {\n  const raw = src("app/page.tsx");\n  const s = raw;\n  block(s, 0);\n});`).length,
    1,
  );
  // And the scoping, which is the part a file-wide read gets wrong: one test
  // stripping is not the other test stripping.
  assert.deepEqual(
    rawWalkerCalls(
      `test("a", () => {\n  const s = withoutComments(src("app/page.tsx"));\n});\n` +
      `test("b", () => {\n  const s = src("app/page.tsx");\n  block(s, 0);\n});`,
    ).length,
    1,
  );
});

test("no guard hands the walkers a file with its comments still in it", () => {
  // The rule the test above only describes, over the suite that has to follow
  // it. The walkers say comments are the caller's problem; this is the caller,
  // 57 files of it, and two of them had quietly stopped stripping. Neither
  // failed. Both read the region they were pointed at by luck — nothing above
  // the anchor happened to hold a lone apostrophe that day — and the day one
  // does, the guard reads somewhere else and goes on passing. One of the two
  // was the account-deletion guard, where reading somewhere else means nothing
  // notices a deletion that stopped logging its failures.
  const offenders: string[] = [];
  for (const name of readdirSync(join(ROOT, "tests")).filter((f) => f.endsWith(".ts"))) {
    if (name === "source-scan.test.ts") continue; // the fixtures here are raw on purpose
    const found = rawWalkerCalls(withoutComments(src(`tests/${name}`)));
    offenders.push(...found.map((f) => `tests/${name}:${f}`));
  }
  assert.deepEqual(offenders, [], "these read a region the walker measured through a comment");
});

// ── tagEnd / tag: where a JSX tag actually ends ────────────────────────────

test("the `>` in an arrow function doesn't end the tag", () => {
  // `/<input[^>]*>/` stops at the arrow and hands back a third of the tag, so
  // every attribute after the first handler reads as absent — which is a scan
  // that passes by not looking.
  const s = '<input onChange={(e) => set(e)} required aria-label="Name" />';
  assert.equal(tag(s, 0), s);
  assert.match(tag(s, 0), /required/, "the attributes after the handler are outside the tag");
});

test("a `>` inside an attribute string doesn't end the tag either", () => {
  const s = '<a title="a > b" href="#">text</a>';
  assert.equal(tag(s, 0), '<a title="a > b" href="#">');
  assert.equal(s.slice(tagEnd(s, 0)), "text</a>");
});

test("a tag is read from where it starts, not from the first tag in the file", () => {
  const s = '<div><span id="x">y</span></div>';
  const at = only(s, "<span");
  assert.equal(tag(s, at), '<span id="x">');
});

// ── closeParen: where a call's arguments actually end ──────────────────────

test("a paren inside a string doesn't close the call", () => {
  const s = 'setError(t("onboarding.saveFailed)"));';
  const open = only(s, "(t(");
  assert.equal(s.slice(open, closeParen(s, open)), '(t("onboarding.saveFailed)"))');
});

test("nested calls close in the right order", () => {
  const s = "a(b(c()), d()).then(e)";
  const open = only(s, "(b(");
  assert.equal(s.slice(open, closeParen(s, open)), "(b(c()), d())");
  assert.equal(s.slice(closeParen(s, open)), ".then(e)");
});

// ── typeArgsEnd: where a call's type arguments actually end ────────────────

test("a generic inside a generic closes the outer one, not the inner", () => {
  // `<[^<>]*>` — the regex this replaced — matches nothing here, so a scan
  // looking for the `(` after the type arguments finds a `<` and passes the
  // whole call over. Both of /dashboard's paged reads are written this way.
  const s = 'fetchAllRows<Omit<CardProgress, "ease"> & { ease: string }>(build, "id");';
  const open = only(s, "<Omit");
  assert.equal(s.slice(open, typeArgsEnd(s, open)), '<Omit<CardProgress, "ease"> & { ease: string }>');
  assert.equal(s[typeArgsEnd(s, open)], "(", "the caller lands somewhere other than the call");
});

test("the `>` of an arrow inside the type arguments is not the closing angle", () => {
  // A function type is legal in there, and an arrow counted as a close ends the
  // list a third of the way in — at `(row`, which reads as the call's own paren
  // and hands back the type as the arguments.
  const s = "fetchAllRows<(row: Row) => Key>(build, \"id\");";
  const open = only(s, "<(row");
  assert.equal(s.slice(open, typeArgsEnd(s, open)), "<(row: Row) => Key>");
});

test("an angle inside a string is text, and one that never closes is one character", () => {
  const s = 'f<Record<string, "a>b">>(x)';
  const open = only(s, "<Record");
  assert.equal(s.slice(open, typeArgsEnd(s, open)), '<Record<string, "a>b">>');

  // `a < b` is a comparison, and this walker cannot tell one from the other —
  // so it says so by answering with the next character rather than by running
  // to the end of the file and taking every caller's scan with it.
  const cmp = "if (a < b) return;";
  assert.equal(typeArgsEnd(cmp, only(cmp, "<")), only(cmp, "<") + 1);
});

// ── The collection walkers: the claim is that they found everything ────────

test("sources() reads every .ts and .tsx under the three roots, once", () => {
  const files = sources().map(([rel]) => rel);
  assert.equal(new Set(files).size, files.length, "a file was read twice");
  for (const rel of files) {
    assert.match(rel, /^(app|components|lib)\//);
    assert.match(rel, /\.tsx?$/);
    assert.ok(existsSync(join(ROOT, rel)), `${rel} was listed but isn't there`);
  }
  // Four levels down, so a walk that only reads the top of `app` misses it.
  assert.ok(files.includes("app/api/webhooks/lemonsqueezy/route.ts"),
    "the deepest files are missing — the walk isn't recursing");
  assert.equal(sources()[0][1], src(sources()[0][0]), "the source doesn't match the path");
});

test("routesOnDisk() lists pages, as the pathnames a browser would ask for", () => {
  const routes = routesOnDisk();
  assert.deepEqual(routes, [...routes].sort(), "not sorted, so a caller's diff is noise");
  assert.equal(new Set(routes).size, routes.length);
  assert.ok(routes.includes("/"), "the homepage isn't a route");
  assert.ok(routes.some((r) => r.includes("[")), "dynamic segments are being dropped");
  for (const route of routes) {
    // These three hold vacuously today: the tree has no route group, no
    // `_private` folder, and no page.tsx under app/api, so removing any of the
    // three skips from the walker changes nothing and these still pass. They
    // are here for the day one of those appears — which is the day the walker
    // would otherwise start reporting a folder name as a URL.
    assert.doesNotMatch(route, /[()]/, `${route}: a route group is not a URL segment`);
    assert.doesNotMatch(route, /\/_/, `${route}: a _private folder is not a URL segment`);
    assert.doesNotMatch(route, /^\/api\b/, `${route}: app/api holds handlers, not pages`);
    // No route in this app lives inside a group today, so every URL is also
    // the path to its folder. If one moves into a `(group)`, this fails and
    // the assertion above about `(` is what needs the thinking, not this one.
    assert.ok(existsSync(join(ROOT, route === "/" ? "app" : `app${route}`, "page.tsx")),
      `${route} has no page.tsx at that path`);
  }
});

test("apiRoutes() reaches the nested handlers, not just the top level", () => {
  const paths = apiRoutes().map(([rel]) => rel);
  assert.deepEqual(paths, [...paths].sort());
  for (const rel of paths) assert.match(rel, /^app\/api\/.+\/route\.tsx?$/);
  // The ones a flat read of app/api misses: the two that take money and the
  // one that runs unattended, named in the walker's own docblock — and the one
  // written as .tsx, which a walk for `route.ts` alone steps over.
  for (const nested of [
    "app/api/webhooks/lemonsqueezy/route.ts",
    "app/api/cron/reminders/route.ts",
    "app/api/share/[share_id]/route.ts",
    "app/api/og/result/route.tsx",
  ]) assert.ok(paths.includes(nested), `${nested} is missing — the walk isn't recursing`);
  assert.ok(paths.length > 20, `only ${paths.length} routes — a rule about routes just narrowed`);
});

test("tablesNamed() counts uses, not mentions, and a bucket is not a table", () => {
  const found = tablesNamed([["fake.ts", [
    'supabase.from("packs")',
    'supabase.from("packs")',
    "// A comment about .from(\"ghost\") is not a use of it",
    'admin.storage.from("avatars")',
    'admin\n  .storage\n  .from("uploads")',
  ].join("\n")]]);
  assert.deepEqual([...found.keys()], ["packs"],
    "a commented-out table reads as live, or a storage bucket reads as a table");
  assert.deepEqual(found.get("packs"), ["fake.ts"], "a file is listed once per table, not once per call");
});

test("tablesNamed() over the app finds the tables the app is built on", () => {
  const found = tablesNamed();
  for (const table of ["profiles", "packs", "card_progress"]) {
    assert.ok(found.has(table), `${table} isn't in the app's own list of tables`);
  }
  assert.ok(!found.has("avatars"), "the storage bucket is being counted as a table");
});
