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
import { PLANS, PLAN_PACK_QUOTA, PLAN_SOLVE_QUOTA, PLAN_PODCAST_QUOTA } from "../lib/plan";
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

/**
 * Every table of what a plan gets, found by its shape rather than its name.
 *
 * The scan above knows a table by the word QUOTA in its identifier, which means
 * the copy that started all this could come back as
 * `const PACK_LIMIT = { free: 3, pro: Infinity, max: Infinity }` in
 * lib/rate-limit.ts and nothing here would have an opinion. So the shape is what
 * is looked for: a record whose keys are plan names and whose values are
 * numbers. `PLANS` is imported rather than spelled out, so the day a tier is
 * added the scan widens with it.
 *
 * Two plan keys rather than one, because `{ free: 0 }` on its own is a default
 * and not a table; and every value a number, which is what tells a table of
 * allowances from lib/checkout.ts's `{ pro: "https://…", max: "https://…" }`.
 */
function planTables(files: [string, string][]): { rel: string; name: string }[] {
  const out: { rel: string; name: string }[] = [];
  for (const [rel, code] of files) {
    for (const m of withoutComments(code).matchAll(/\b(?:const|let)\s+(\w+)[^=;]*=\s*\{([^{}]*)\}/g)) {
      const pairs = [...m[2].matchAll(/(\w+)\s*:\s*([^,]+)/g)].map((p) => [p[1], p[2].trim()] as const);
      if (pairs.filter(([k]) => (PLANS as readonly string[]).includes(k)).length < 2) continue;
      // A decimal counts. `^\d+$` read every per-plan number as a whole one,
      // which quietly exempted the only per-plan table that isn't: the price.
      // A second `{ free: 0, pro: 7.99, max: 24.99 }` in a component was
      // invisible to the check whose entire job is to find one.
      if (!pairs.every(([, v]) => /^\d+(?:\.\d+)?$/.test(v) || v === "Infinity")) continue;
      out.push({ rel, name: m[1] });
    }
  }
  return out;
}

test("a plan table is recognised by what it holds, not by what it is called", () => {
  const seen = (files: [string, string][]) => planTables(files).map((t) => `${t.rel} — ${t.name}`);
  assert.deepEqual(
    seen([
      // The copy coming back under a name the QUOTA scan cannot see. This is the
      // case the shape is for.
      ["lib/rate-limit.ts", "const PACK_LIMIT = { free: 3, pro: Infinity, max: Infinity };"],
      [HOME, "export const PLAN_CARDS: Record<Plan, number> = { free: 10, pro: 25, max: Infinity };"],
      // Keyed by plans, but the values are checkout URLs.
      ["lib/checkout.ts", 'const CHECKOUT_BASE = { pro: "https://a", max: "https://b" };'],
      // One plan key is a fallback, not a table.
      ["x.ts", "const d = { free: 0, other: 1 };"],
      // The price, retyped: per-plan numbers that are not whole ones.
      ["components/Card.tsx", "const COST = { free: 0, pro: 7.99, max: 24.99 };"],
      // A number beside a plan name is not enough; the keys have to be plans.
      ["y.ts", "const w = { width: 3, height: 7 };"],
      // And prose describing the bug must not read as the bug.
      ["z.ts", "// const PACK_LIMIT = { free: 3, pro: Infinity, max: Infinity };"],
    ]),
    ["lib/rate-limit.ts — PACK_LIMIT", `${HOME} — PLAN_CARDS`, "components/Card.tsx — COST"],
  );
});

test("each quota is defined once, and read everywhere else", () => {
  const tables = quotaConsts(sources())
    .filter(({ name }) => name.startsWith("PLAN_"))
    .map(({ name }) => name)
    .sort();
  assert.deepEqual(
    tables,
    ["PLAN_CHAT_QUOTA", "PLAN_PACK_QUOTA", "PLAN_PODCAST_QUOTA", "PLAN_SOLVE_QUOTA"],
    "a quota table appeared, vanished, or gained a second declaration",
  );
  assert.deepEqual(ownNumbers(sources()), [], "a quota with a value of its own to drift from");
});

test("every table of what a plan gets lives in the one file a screen can read", () => {
  // Wider than the three quotas, and deliberately: PLAN_CARDS is a promise the
  // pricing table makes, and PLAN_RANK is the ordering that decides whether a
  // plan clears a gate — which lived in two files with two different fallbacks
  // until it was moved here. All five have the same requirement for the same
  // reason, and until now only three of them had it checked.
  //
  // FAIR_USE_HEADROOM is the sixth, and it is the one that proves the point.
  // It was written in lib/rate-limit.ts beside the per-route caps it multiplies,
  // which is where it reads most naturally and is exactly where the bug it
  // fixes came from: a per-plan number kept away from the other per-plan
  // numbers, quietly overriding one of them. No screen can read it — that is
  // the whole idea of a hidden cap — so it is here for the other half of this
  // test's reason, which is that somebody adding a tier has one file to edit.
  //
  // PRICE_USD is the eighth, and it is the one this check could not see until
  // now: the values are decimals, and the shape below matched whole numbers
  // only. The price was in seventy-three places and derived in none of them.
  //
  // TRIAL_DAYS is the seventh and belongs for the first half: the free week
  // both paid tiers are sold on is a per-plan number the pricing table and the
  // Terms both state, and it was in neither of them — only in ten translated
  // badges and a status string in the webhook. See tests/trial-contract.test.ts.
  const found = planTables(sources());
  assert.deepEqual(
    found.map((t) => t.name).sort(),
    ["FAIR_USE_HEADROOM", "PLAN_CARDS", "PLAN_CHAT_QUOTA", "PLAN_PACK_QUOTA", "PLAN_PODCAST_QUOTA", "PLAN_RANK", "PLAN_SOLVE_QUOTA", "PRICE_USD", "TRIAL_DAYS"],
    "a table of per-plan numbers appeared or vanished — if it is a new one, it belongs in lib/plan.ts",
  );
  assert.deepEqual(
    found.filter((t) => t.rel !== HOME).map((t) => `${t.rel} — ${t.name}`),
    [],
    "a second table of what a plan gets, somewhere it can drift from the first",
  );
});

// ── no screen writes a quota down ───────────────────────────────────────────

/**
 * Usage counters measured against a number, at the comparison or one hop away.
 *
 * Any literal at all, including 0 and 1: `podcastsUsed >= 7` and
 * `podcastsUsed / 7` were the same bug wearing two operators, and a count of
 * things a plan allows has no business being compared to anything but the
 * table that allows them.
 *
 * The hop is the part that matters. `podcastsUsed >= 7` is the version somebody
 * writes in a hurry; `const RECAP_LIMIT = 7` two lines above
 * `podcastsUsed >= RECAP_LIMIT` is the version somebody writes while tidying up,
 * and it is the same copy of the same number with a name in front of it. So the
 * operand is followed to its `const` in the same file, and a name that turns out
 * to hold a digit is reported with the digit it holds.
 *
 * One hop, not a chase: the operand either resolves to a number here or it comes
 * from somewhere — a table, a prop, a fetch — and `used >= quota` inside
 * components/UsageMeter.tsx is meant to pass, because the number is the
 * caller's to get right and the caller is checked by everything above.
 *
 * Nothing in the tree does this today, so there is no exemption list to keep
 * honest.
 */
function countedAgainstNumbers(files: [string, string][]): string[] {
  const CMP = String.raw`>=|<=|>|<|===|!==`;
  const pattern = new RegExp(
    String.raw`\b([A-Za-z]*[Uu]sed)\b\s*(${CMP}|\/|\*)\s*([\w.]+)` +
      String.raw`|\b([\w.]+)\s*(${CMP})\s*\b([A-Za-z]*[Uu]sed)\b`,
    "g",
  );
  const out: string[] = [];
  for (const [rel, code] of files) {
    const s = withoutComments(code);
    for (const hit of s.matchAll(pattern)) {
      const operand = hit[3] ?? hit[4];
      if (/^\d+$/.test(operand)) {
        out.push(`${rel} — ${hit[0].trim()}`);
        continue;
      }
      if (!/^\w+$/.test(operand)) continue;
      const held = new RegExp(String.raw`\b(?:const|let)\s+${operand}\s*(?::[^=]+)?=\s*(\d+)\s*[;,)]`).exec(s);
      if (held) out.push(`${rel} — ${hit[0].trim()} (= ${held[1]})`);
    }
  }
  return out;
}

test("the scan reads comparisons in both directions, and through a name", () => {
  const files: [string, string][] = [
    ["gate.tsx", "const spent = podcastsUsed >= 7;"],
    ["bar.tsx", "width: Math.min(1, podcastsUsed / 7)"],
    ["yoda.tsx", "if (3 <= used) return;"],
    // The same number, tidied up. This is what the hop is for.
    ["named.tsx", "const RECAP_LIMIT = 7;\nconst spent = podcastsUsed >= RECAP_LIMIT;"],
    // The prose that explains the bug must not read as the bug, or this file
    // fails the moment somebody documents what it is for.
    ["doc.tsx", "// it used to be `podcastsUsed >= 7` here\nconst spent = used >= QUOTA;"],
    ["ok.tsx", "const spent = podcastsUsed >= PLAN_PODCAST_QUOTA.max;"],
    // A name that holds the table's value, not a copy of it.
    ["read.tsx", "const RECAP_QUOTA = PLAN_PODCAST_QUOTA.max;\nif (used >= RECAP_QUOTA) return;"],
    // A number that arrives from outside the file is the caller's to get right.
    ["meter.tsx", "export function M({ used, quota }: P) { return used >= quota; }"],
    // A counter that isn't one. The rule is about identifiers, and `unused`
    // ending in the same five letters is the cost of that.
    ["other.tsx", "const n = cardCount >= 4;"],
  ];
  assert.deepEqual(countedAgainstNumbers(files), [
    "gate.tsx — podcastsUsed >= 7",
    "bar.tsx — podcastsUsed / 7",
    "yoda.tsx — 3 <= used",
    "named.tsx — podcastsUsed >= RECAP_LIMIT (= 7)",
  ]);
});

test("no screen decides what a plan allows by a number written into it", () => {
  assert.deepEqual(countedAgainstNumbers(sources()), [],
    "raise this quota and the screen keeps refusing, without a request the server could allow");
});

// ── the sentences quote the table ───────────────────────────────────────────

/**
 * Every sentence the app hands a quota to, and the number it is handed.
 *
 * This was five keys typed out, and the five were right — which is the problem
 * with a list. The sentence being added on the day somebody caps a sixth thing
 * is the one nobody thinks to add here, and it is added by someone copying an
 * existing one, which is how a spelled-out number gets in.
 *
 * So the population is `{quota}`: a sentence with somewhere to put the number is
 * a sentence about a quota, and there is no way to write one without it. The
 * English dictionary is what is scanned, since it is the source the other eight
 * are translated from.
 */
const QUOTA_SENTENCES = (() => {
  const out: string[] = [];
  (function walk(node: unknown, path: string[]) {
    if (typeof node === "string") {
      if (node.includes("{quota}")) out.push(path.join("."));
      return;
    }
    if (typeof node !== "object" || node === null) return;
    for (const [k, v] of Object.entries(node)) walk(v, [...path, k]);
  })(en, []);
  return out.sort();
})();

/** The last segment of a dotted key — what `entry` looks for in a dictionary. */
const leaf = (key: string) => key.split(".").at(-1)!;

/**
 * What a plan is actually allowed, as a number a sentence could spell out.
 *
 * Read off the tables, so the forbidden set widens when a quota changes. The
 * infinite ones are dropped — "unlimited" is a word, and the pricing table's
 * right to say it is checked in tests/pricing-truth.test.ts. Zero is dropped
 * too: it is the absence of an allowance, and a sentence is not wrong for
 * containing the digit.
 */
const ALLOWANCES = [
  ...new Set(
    [PLAN_PACK_QUOTA, PLAN_SOLVE_QUOTA, PLAN_PODCAST_QUOTA]
      .flatMap((table) => Object.values(table))
      .filter((n) => Number.isFinite(n) && n > 0),
  ),
];

test("the quota sentences are found, and found once each", () => {
  // The lookup below matches on the last segment of the key, so a leaf name
  // that appears twice in en.ts would silently check whichever came first.
  assert.deepEqual(QUOTA_SENTENCES, [
    "common.usedThisMonth",
    "errors.quotaChatFree",
    "errors.quotaPodcast",
    "errors.quotaSolveFree",
    "errors.quotaSolvePlan",
    "upload.errQuotaFree",
  ], "a sentence started or stopped being handed a quota");
  const source = src(`${DICT_DIR}/en.ts`);
  for (const key of QUOTA_SENTENCES) {
    const hits = [...source.matchAll(new RegExp(String.raw`\b${leaf(key)}:\s*\n?\s*"`, "g"))].length;
    assert.equal(hits, 1, `${leaf(key)} is written ${hits} times in en.ts — the lookup is ambiguous`);
  }
  assert.ok(ALLOWANCES.length >= 4, `only ${ALLOWANCES.length} finite allowances read off the tables`);
});

test("every quota sentence is handed its number instead of spelling it", () => {
  // Any allowance, not just this sentence's own. Both routes to "you've run out
  // of recaps" — the screen's refusal and the server's — resolve to one
  // sentence, so there is no second number to keep in step with the first; and a
  // sentence that quotes a *different* quota is the same rot one table over.
  const dicts = dictionaries();
  assert.ok(dicts.length >= 9, `only ${dicts.length} dictionaries found`);
  for (const [locale, source] of dicts) {
    for (const key of QUOTA_SENTENCES) {
      const claim = entry(source, leaf(key));
      assert.match(claim, /\{quota\}/, `${locale} ${key} has nowhere to put the number: ${claim}`);
      for (const allowed of ALLOWANCES) {
        assert.ok(
          !says(claim, allowed),
          `${locale} ${key} states a quota as well as being given one — one of the two will rot: ${claim}`,
        );
      }
    }
  }
});

test("the sentence that upsells Pro is handed Pro's allowance too", () => {
  // The one number in these five that is not the quota being enforced: a free
  // account is refused a solve and told what Pro would give them instead. It is
  // a promise rather than a limit, and for six rounds that was the excuse for
  // writing it out — ten translations each carrying a literal 40, exempted from
  // the scan above by name.
  //
  // The exemption is gone and so is the literal. `enforceSolveQuota` sends
  // `pro` beside `quota` now, from PLAN_SOLVE_QUOTA itself, which means the day
  // that table changes the sentence changes in all ten languages at once rather
  // than lying in the nine nobody here reads. What is left to check is the hole
  // the number arrives in; that the route fills it is tests/i18n.test.ts's
  // SENT_VARS, and that Pro's real allowance is what the pricing table promises
  // is tests/pricing-truth.test.ts.
  for (const [locale, source] of dictionaries()) {
    const claim = entry(source, "quotaSolveFree");
    assert.match(claim, /\{pro\}/, `${locale} has nowhere to put Pro's allowance: ${claim}`);
  }
});

test("Pro's allowance on the /solve wall reads as solves, not as a price", () => {
  // The wall sits right above "Upgrade to Pro — $13.99 first month" and the
  // $19.99/month line. "Upgrade to Pro for 40 a month" is how English writes a
  // price, so a free student read a third, higher price there (above Max's
  // $39.99). The number needs its noun next to it — in English, and in the two
  // locales whose sentence had no noun beside it either.
  const pro = PLAN_SOLVE_QUOTA.pro;
  const render = (source: string) =>
    entry(source, "quotaSolveFree")
      .replace("{quota}", String(PLAN_SOLVE_QUOTA.free))
      .replace("{pro}", String(pro));
  const dict = new Map(dictionaries());
  const english = render(dict.get("en")!);
  assert.ok(english.includes(`${pro} solves a month`), `en: ${english}`);
  assert.doesNotMatch(english, new RegExp(`for ${pro} a month`), `en reads as a price: ${english}`);
  // Sinhala puts the noun before the number, as the {quota} half already does.
  const sinhala = render(dict.get("si")!);
  assert.ok(sinhala.includes(`විසඳුම් ${pro}`), `si: ${sinhala}`);
  const hindi = render(dict.get("hi")!);
  assert.ok(hindi.includes(`${pro} हल`), `hi: ${hindi}`);
  // Spanish, Portuguese and German had the same bare number as English:
  // "tener 40 al mes", "tenha 40 por mês", "sind es 40 im Monat" — each one
  // how those languages write a price, too.
  const nouns: Record<string, string> = {
    es: `${pro} resoluciones`,
    pt: `${pro} resoluções`,
    de: `${pro} Aufgabenlösungen`,
  };
  for (const [locale, phrase] of Object.entries(nouns)) {
    const sentence = render(dict.get(locale)!);
    assert.ok(sentence.includes(phrase), `${locale} has no noun beside ${pro}: ${sentence}`);
  }
  // The general form, for all ten: what comes right after {pro} is never only
  // "a month". French is not on the list because its "en avoir {pro} par mois"
  // carries the noun in "en", before the number.
  const bareMonth = /^\s*(a month|per month|al mes|por mês|im Monat)\b/u;
  for (const [locale, source] of dictionaries()) {
    const after = entry(source, "quotaSolveFree").split("{pro}")[1] ?? "";
    assert.doesNotMatch(after, bareMonth, `${locale} reads {pro} as a price: ${after}`);
  }

  // And the route's own English sentence — what logs and non-UI callers see —
  // is the dictionary's, filled the same way.
  const route = src("lib/rate-limit.ts");
  const m = /error: `([^`]*)`,\s*code: "quota_solve_free"/.exec(route);
  assert.ok(m, "enforceSolveQuota's free sentence is missing");
  const sent = m[1]
    .replace("${quota}", String(PLAN_SOLVE_QUOTA.free))
    .replace("${PLAN_SOLVE_QUOTA.pro}", String(pro));
  assert.equal(sent, english.replace(/’/g, "'"));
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
    ['a.tsx', 't("common.usedThisMonth", { used: podcastsUsed })'],
    ['b.tsx', 't("common.usedThisMonth", { used: podcastsUsed, quota: RECAP_QUOTA })'],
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
    "a.tsx — common.usedThisMonth needs {quota}",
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
