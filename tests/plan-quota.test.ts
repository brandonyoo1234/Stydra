/**
 * The numbers a plan is sold on, and the four places they were written down.
 *
 * lib/rate-limit.ts owned the three quota tables under a comment that said
 * "Shared with the client for accurate UI". They were not shared with anything:
 * that file imports next/server and the service-role client, so no client
 * component can import it, and the two screens that needed the numbers typed
 * them out instead — `7` in eight places on app/podcast/page.tsx and `3` on
 * app/upload/page.tsx, none of them reachable from the table they came from.
 *
 * The direction that fails is the expensive one. Both screens refuse before
 * sending anything, so raising a quota leaves `disabled={podcastsUsed >= 7}`
 * greying out a button for recaps a Max subscriber has paid for — with no
 * request made that the server could have allowed. Lowering one is caught by
 * the server; raising one is caught by nobody.
 *
 * So the tables moved to lib/plan.ts, which is a leaf with no server imports,
 * beside PLAN_CARDS which lives there for exactly this reason. What is held
 * here is the four ways that decays: a screen that writes a number down again,
 * a second definition of a table, a sentence that spells out a number instead
 * of being handed it, and a screen that stops handing it over.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { PLAN_PACK_QUOTA, PLAN_SOLVE_QUOTA, PLAN_PODCAST_QUOTA } from "../lib/plan";
import { sources, src, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";
import en from "../lib/i18n/dictionaries/en";

const DICT_DIR = "lib/i18n/dictionaries";

const dictionaries = () =>
  readdirSync(`${import.meta.dirname}/../${DICT_DIR}`)
    .filter((f) => f.endsWith(".ts") && f !== "index.ts")
    .map((f) => [f.replace(/\.ts$/, ""), src(`${DICT_DIR}/${f}`)] as const);

/** `40` as a number in prose, not the `40` inside `140` or `400`. */
const says = (text: string, n: number) => new RegExp(`(?<!\\d)${n}(?!\\d)`).test(text);

function entry(source: string, key: string): string {
  const m = new RegExp(`\\b${key}:\\s*\\n?\\s*"((?:[^"\\\\]|\\\\.)*)"`).exec(source);
  assert.ok(m, `${key} is missing`);
  return m[1];
}

// ── one home ────────────────────────────────────────────────────────────────

const HOME = "lib/plan.ts";

/** Whatever lib/plan.ts imports — which has to stay nothing. */
function planImports(files: [string, string][]): string[] {
  return files
    .filter(([rel]) => rel === HOME)
    .flatMap(([rel, code]) =>
      [...withoutComments(code).matchAll(/\bfrom\s+"([^"]+)"/g)].map((m) => `${rel} — ${m[1]}`),
    );
}

test("the leaf check reads imports out of the file it is about", () => {
  assert.deepEqual(planImports([[HOME, 'export const PLAN_PACK_QUOTA = { free: 3 };']]), []);
  assert.deepEqual(
    planImports([[HOME, 'import { NextResponse } from "next/server";\nexport const X = 1;']]),
    ["lib/plan.ts — next/server"],
  );
  // Every other file is free to import whatever it likes.
  assert.deepEqual(planImports([["lib/rate-limit.ts", 'import x from "next/server";']]), []);
});

test("the quota tables stay somewhere a screen can actually read them", () => {
  // This is the whole fix. lib/plan.ts has to stay importable from a "use
  // client" file, which means importing nothing that could pull in next/server,
  // the service-role key or a node builtin — the moment it does, the screens
  // are back to copying the numbers out and this file is decoration.
  assert.deepEqual(planImports(sources()), [], "lib/plan.ts is meant to be a leaf");
});

/** Every quota-shaped constant, with whatever it is set from. */
function quotaConsts(files: [string, string][]): { rel: string; name: string; init: string }[] {
  const out: { rel: string; name: string; init: string }[] = [];
  for (const [rel, code] of files) {
    for (const m of withoutComments(code).matchAll(
      /\b(?:const|let)\s+(\w*QUOTA\w*)\s*(?::[^=]+)?=\s*([^;]*)/g,
    )) {
      out.push({ rel, name: m[1], init: m[2].trim() });
    }
  }
  return out;
}

/**
 * Quota constants that are not the tables and are not read from them.
 *
 * A screen may name a quota — `RECAP_QUOTA` reads better in six places than
 * `PLAN_PODCAST_QUOTA.max` does — but the value has to come from the table, or
 * it is the same copy under a better name.
 */
function ownNumbers(files: [string, string][]): string[] {
  return quotaConsts(files)
    .filter(({ rel, name, init }) =>
      name.startsWith("PLAN_") ? rel !== HOME : !init.includes("PLAN_"),
    )
    .map(({ rel, name }) => `${rel} — ${name}`);
}

test("the quota-constant scan tells a name from a value", () => {
  assert.deepEqual(
    ownNumbers([
      [HOME, "export const PLAN_PACK_QUOTA: Record<string, number> = { free: 3, pro: Infinity };"],
      ["app/podcast/page.tsx", "const RECAP_QUOTA = PLAN_PODCAST_QUOTA.max;"],
      // Where the tables were, and what they leave behind if they go back.
      ["lib/rate-limit.ts", "const PLAN_PACK_QUOTA = { free: 3 };"],
      // The same number under a name that reads like it came from somewhere.
      ["app/podcast/page.tsx", "const RECAP_QUOTA = 7;"],
    ]),
    ["lib/rate-limit.ts — PLAN_PACK_QUOTA", "app/podcast/page.tsx — RECAP_QUOTA"],
  );
});

test("each quota is defined once, and read everywhere else", () => {
  const tables = quotaConsts(sources())
    .filter(({ name }) => name.startsWith("PLAN_"))
    .map(({ name }) => name)
    .sort();
  assert.deepEqual(
    tables,
    ["PLAN_PACK_QUOTA", "PLAN_PODCAST_QUOTA", "PLAN_SOLVE_QUOTA"],
    "a quota table appeared, vanished, or gained a second declaration",
  );
  assert.deepEqual(ownNumbers(sources()), [], "a quota with a value of its own to drift from");
});

// ── no screen writes a quota down ───────────────────────────────────────────

/**
 * Usage counters measured against a number typed out beside them.
 *
 * Any literal at all, including 0 and 1: `podcastsUsed >= 7` and
 * `podcastsUsed / 7` were the same bug wearing two operators, and a count of
 * things a plan allows has no business being compared to anything but the
 * table that allows them. Nothing in the tree does this today, so there is no
 * exemption list to keep honest.
 */
function countedAgainstLiterals(files: [string, string][]): string[] {
  const pattern = new RegExp(
    String.raw`\b[A-Za-z]*[Uu]sed\b\s*(?:>=|<=|>|<|===|!==|\/|\*)\s*\d` +
      String.raw`|\d\s*(?:>=|<=|>|<|===|!==)\s*\b[A-Za-z]*[Uu]sed\b`,
    "g",
  );
  const out: string[] = [];
  for (const [rel, code] of files) {
    for (const hit of withoutComments(code).matchAll(pattern)) out.push(`${rel} — ${hit[0].trim()}`);
  }
  return out;
}

test("the scan reads comparisons in both directions and ignores comments", () => {
  const files: [string, string][] = [
    ["gate.tsx", "const spent = podcastsUsed >= 7;"],
    ["bar.tsx", "width: Math.min(1, podcastsUsed / 7)"],
    ["yoda.tsx", "if (3 <= used) return;"],
    // The prose that explains the bug must not read as the bug, or this file
    // fails the moment somebody documents what it is for.
    ["doc.tsx", "// it used to be `podcastsUsed >= 7` here\nconst spent = used >= QUOTA;"],
    ["ok.tsx", "const spent = podcastsUsed >= PLAN_PODCAST_QUOTA.max;"],
    // A counter that isn't one. The rule is about identifiers, and `unused`
    // ending in the same five letters is the cost of that.
    ["other.tsx", "const n = cardCount >= 4;"],
  ];
  assert.deepEqual(countedAgainstLiterals(files), [
    "gate.tsx — podcastsUsed >= 7",
    "bar.tsx — podcastsUsed / 7",
    "yoda.tsx — 3 <= used",
  ]);
});

test("no screen decides what a plan allows by a number written into it", () => {
  assert.deepEqual(countedAgainstLiterals(sources()), [],
    "raise this quota and the screen keeps refusing, without a request the server could allow");
});

// ── the sentences quote the table ───────────────────────────────────────────

test("every quota sentence is handed its number instead of spelling it", () => {
  const dicts = dictionaries();
  assert.ok(dicts.length >= 9, `only ${dicts.length} dictionaries found`);
  for (const [locale, source] of dicts) {
    for (const [key, quota] of [
      // Both routes to "you've run out of recaps" — the screen's own refusal
      // and the server's — resolve to this one sentence, so there is no second
      // number to keep in step with the first.
      ["quotaPodcast", PLAN_PODCAST_QUOTA.max],
      ["usedThisMonth", PLAN_PODCAST_QUOTA.max],
      ["errQuotaFree", PLAN_PACK_QUOTA.free],
      ["quotaSolveFree", PLAN_SOLVE_QUOTA.free],
      ["quotaSolvePlan", PLAN_SOLVE_QUOTA.pro],
    ] as const) {
      const claim = entry(source, key);
      assert.match(claim, /\{quota\}/, `${locale} ${key} has nowhere to put the number: ${claim}`);
      assert.ok(
        !says(claim, quota),
        `${locale} ${key} states the quota as well as being given it — one of the two will rot: ${claim}`,
      );
    }
  }
});

test("the sentence that upsells Pro quotes Pro's real allowance", () => {
  // The one number in these five that is not the quota being enforced: a free
  // account is told what Pro would give them. It is a promise, not a limit, so
  // it is written out — and it is the promise the pricing table is checked
  // against in tests/pricing-truth.test.ts, made somewhere nobody looks.
  for (const [locale, source] of dictionaries()) {
    const claim = entry(source, "quotaSolveFree");
    assert.ok(
      says(claim, PLAN_SOLVE_QUOTA.pro),
      `${locale} offers an upgrade to a number Pro does not give: ${claim}`,
    );
  }
});

test("the recap counter shows how many of how many", () => {
  // `{used}/{quota}` — the numerator was already passed in; the denominator was
  // the `7` that started all this, baked into nine translations of "/7".
  const claim = entry(src(`${DICT_DIR}/en.ts`), "usedThisMonth");
  assert.match(claim, /\{used\}/);
  assert.match(claim, /\{quota\}/);
});

// ── and the screens hand it over ────────────────────────────────────────────

const PLURAL_FORMS = new Set(["zero", "one", "two", "few", "many", "other"]);

/** Every English form of `key` — one string, or one per plural category. */
function forms(key: string): string[] {
  let cur: unknown = en;
  for (const part of key.split(".")) {
    if (typeof cur !== "object" || cur === null) return [];
    cur = (cur as Record<string, unknown>)[part];
  }
  if (typeof cur === "string") return [cur];
  if (typeof cur !== "object" || cur === null) return [];
  const entries = Object.entries(cur);
  // A plural set, not a namespace: every value a string, every key a category.
  if (!entries.every(([k, v]) => PLURAL_FORMS.has(k) && typeof v === "string")) return [];
  return entries.map(([, v]) => v as string);
}

/** Every `{name}` any form of `key` interpolates. */
const wants = (key: string) =>
  new Set(forms(key).flatMap((s) => [...s.matchAll(/\{(\w+)\}/g)].map((p) => p[1])));

/**
 * Every `t("literal", …)` call, with whatever fills its placeholders.
 *
 * Two shapes fill them. `t(key, { … })` hands them to translate; and three
 * screens take the raw sentence and `.split(/(\{terms\}|\{privacy\})/)` it, to
 * put a <Link> where the word goes — which translate cannot do, since it
 * substitutes strings. Both count, and a bare `t(key)` with neither counts as
 * nothing.
 *
 * A call whose object has nested braces, or a key built from a template
 * literal, is skipped rather than guessed at — hence the count asserted below.
 */
function fills(code: string): { key: string; given: Set<string> }[] {
  const out: { key: string; given: Set<string> }[] = [];
  for (const call of code.matchAll(/\bt\("([\w.]+)"(,\s*\{([^{}]*)\})?\s*\)/g)) {
    const given = new Set(
      (call[3] ?? "").split(",").map((p) => p.split(":")[0].trim()).filter(Boolean),
    );
    // The split idiom: the placeholders named in the pattern are the ones the
    // caller is about to replace with elements of their own.
    const tail = code.slice(call.index + call[0].length);
    const split = /^\s*\.split\(/.exec(tail);
    if (split) {
      const open = split[0].length - 1;
      const pattern = tail.slice(open, closeParen(tail, open));
      // `\{terms\}` in the regex literal, not `{terms}`: the braces are escaped
      // there, so the closing one arrives with a backslash in front of it.
      for (const p of pattern.matchAll(/\{(\w+)\\?\}/g)) given.add(p[1]);
    }
    out.push({ key: call[1], given });
  }
  return out;
}

/**
 * Calls that leave a placeholder unfilled.
 *
 * `translate` substitutes what it is given and leaves the rest of the sentence
 * alone, so the failure is the literal text `{quota}` rendered to a student.
 */
function unfilled(files: [string, string][]): string[] {
  const out: string[] = [];
  for (const [rel, code] of files) {
    for (const { key, given } of fills(withoutComments(code))) {
      for (const want of wants(key)) if (!given.has(want)) out.push(`${rel} — ${key} needs {${want}}`);
    }
  }
  return out;
}

test("the placeholder scan reads shorthand, plurals, splits and namespaces", () => {
  const files: [string, string][] = [
    ['a.tsx', 't("podcast.usedThisMonth", { used: podcastsUsed })'],
    ['b.tsx', 't("podcast.usedThisMonth", { used: podcastsUsed, quota: RECAP_QUOTA })'],
    // Shorthand counts as supplying it.
    ['c.tsx', 't("errors.quotaPodcast", { quota })'],
    // Plural keys are an object of forms; every form's placeholders are needed,
    // since which one renders depends on the reader's language and their count.
    ['d.tsx', 't("dashboard.dueLine", { n })'],
    // A key that resolves to a namespace, not a sentence: nothing to fill. It
    // is a whole block of strings, so "every value is a string" is not enough
    // to tell it from a plural set — the keys have to be plural categories.
    ['e.tsx', 't("upgradeWall", { used: 1 })'],
    // No vars at all is the shape that used to read as fine, because there was
    // no object to find a gap in.
    ['f.tsx', 't("errors.quotaPodcast")'],
    ['split.tsx', 't("auth.agree").split(/(\\{terms\\}|\\{privacy\\})/).map(part => part)'],
    // Splitting on one of the two is the half-done version, and renders the
    // other one's braces.
    ['half.tsx', 't("auth.agree").split(/(\\{terms\\})/).map(part => part)'],
  ];
  assert.deepEqual(unfilled(files), [
    "a.tsx — podcast.usedThisMonth needs {quota}",
    "d.tsx — dashboard.dueLine needs {count}",
    "f.tsx — errors.quotaPodcast needs {quota}",
    "half.tsx — auth.agree needs {privacy}",
  ]);
});

test("every screen supplies the numbers and words its sentence asks for", () => {
  const calls = sources()
    .map(([, code]) => fills(withoutComments(code)).length)
    .reduce((a, b) => a + b, 0);
  assert.ok(calls >= 700, `only ${calls} t() calls read — did the scan stop matching?`);
  assert.deepEqual(unfilled(sources()), [], "this renders the placeholder to the student, verbatim");
});
