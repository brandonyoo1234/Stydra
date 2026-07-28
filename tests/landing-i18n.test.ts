/**
 * The landing page reads in the visitor's language, all the way down.
 *
 * It is the one page in PUBLIC_PAGES that every locale is shown. The search
 * landing pages and /vs/turbolearn are deliberately English — they target
 * English search strings, and the links to them are gated on `locale === "en"`
 * (see components/UseCasePage.tsx and app/landing-page.tsx) — so the rules
 * here are about app/landing-page.tsx and nothing else.
 *
 * Two islands of English survived the translation work and shipped to eight
 * locales: the eighteen-subject ticker, and the three pack names in the mock
 * "due today" tile. Both were arrays of literals rather than prose in JSX,
 * which is why reading the page's markup did not show them and why the scans
 * that found the rest of the hardcoded strings missed these.
 *
 * So the three rules below are positional rather than linguistic. "Is this
 * English?" cannot be asked of a source file without a dictionary of every
 * language; "is a human-readable literal sitting where a translated string
 * belongs?" can, and it is the same question for this page.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";
import en from "../lib/i18n/dictionaries/en";
import { LOCALES } from "../lib/i18n/config";

const PAGE = "app/landing-page.tsx";
const code = withoutComments(src(PAGE));

/** A literal a person could read: two or more ASCII words. */
const isProse = (s: string) => /[A-Za-z]{2,}(\s+[A-Za-z]{2,})+/.test(s);

/**
 * The spans the page has already declared English-only.
 *
 * `{locale === "en" && (…)}` wraps the link to /vs/turbolearn and the three
 * guide links in the footer. Those pages target English search strings and are
 * not translated, so the links to them are hidden from everyone else — which
 * makes English prose inside these blocks correct rather than missed. Anywhere
 * outside them, it is a string eight locales cannot read.
 */
const englishOnly: [number, number][] = [];
for (const m of code.matchAll(/locale === "en" && \(/g)) {
  const open = m.index + m[0].length - 1;
  englishOnly.push([m.index, closeParen(code, open)]);
}
const inEnglishOnlyBlock = (i: number) => englishOnly.some(([a, b]) => i >= a && i < b);

// ── where English gets back in ──────────────────────────────────────────────

test("no prose is written straight into the landing page's markup", () => {
  // `>Some words<`. Anything interpolated has braces in it and is excluded,
  // which is the point: `{t("…")}` is how text is supposed to arrive here.
  const dead: string[] = [];
  for (const m of code.matchAll(/>([^<>{}]+)</g)) {
    const text = m[1].trim();
    if (isProse(text) && !inEnglishOnlyBlock(m.index)) dead.push(text.slice(0, 60));
  }
  assert.deepEqual(dead, [], "this text cannot be translated");
});

test("the English-only exemption covers the two blocks it is for, and no more", () => {
  // An exemption that swallowed the page would make the rule above vacuous.
  assert.equal(englishOnly.length, 2, "the locale === \"en\" blocks moved");
  const covered = englishOnly.reduce((n, [a, b]) => n + (b - a), 0);
  assert.ok(covered / code.length < 0.05, `${Math.round(100 * covered / code.length)}% of the page is exempt`);
});

test("no list the landing page renders is a list of literals", () => {
  // `[["Orgo Ch. 4", 8], ["Microecon", 5], …].map(…)` — three pack names an
  // eighth of the world could read, inline in the JSX.
  const dead: string[] = [];
  for (const m of code.matchAll(/\[(?:[^[\]]|\[[^[\]]*\])*\]\s*\.map\(/g)) {
    for (const lit of m[0].matchAll(/"([^"\\]+)"/g)) {
      if (isProse(lit[1])) dead.push(lit[1].slice(0, 60));
    }
  }
  assert.deepEqual(dead, [], "these render to every locale as written");
});

test("no constant in the landing page holds a list of readable strings", () => {
  // `const SUBJECTS = ["Biology", "Calculus", …]` — the ticker. A spread into
  // `.map` hides it from the rule above, so the array itself is the rule.
  const dead: string[] = [];
  for (const m of code.matchAll(/^(?:export )?const (\w+)\s*=\s*\[([^\]]*)\]/gm)) {
    const words = [...m[2].matchAll(/"([^"\\]+)"/g)].map((l) => l[1]).filter(isProse);
    if (words.length >= 2) dead.push(`${m[1]} = [${words.slice(0, 3).join(", ")}…]`);
  }
  assert.deepEqual(dead, [], "these render to every locale as written");
});

test("those three rules are reading a file that still looks like the page", () => {
  // A scan of the wrong file, or of a file whose shape moved, passes silently.
  assert.ok(code.includes("buildSubjects"), "the ticker no longer builds from the dictionary");
  assert.ok(code.match(/\.map\(/g)!.length >= 10, "too few lists here to be the landing page");
  assert.ok(code.match(/\bt\("landing\./g)!.length >= 60, "too few translated strings here");
});

// ── what the page now asks the dictionary for ──────────────────────────────

/** The eighteen ticker slots, as the page names them. */
const SUBJECT_KEYS = Array.from({ length: 18 }, (_, i) => `s${i + 1}`);
const DUE_KEYS = ["duePack1", "duePack2", "duePack3"] as const;

test("the ticker asks for exactly as many subjects as the dictionary has", () => {
  // The page builds the keys with a template literal, so nothing type-checks
  // the count: eighteen keys and a loop to sixteen is two silently blank slots.
  const loop = code.match(/Array\.from\(\{ length: (\d+) \}[^)]*\) =>\s*t\(`landing\.subjects\.s\$\{i \+ 1\}`\)/);
  assert.ok(loop, "the ticker no longer reads landing.subjects.sN");
  assert.equal(Number(loop[1]), SUBJECT_KEYS.length);
  assert.deepEqual(Object.keys(en.landing.subjects), SUBJECT_KEYS);
});

test("every locale names all eighteen subjects, and names them distinctly", async () => {
  // Distinctly because the failure this catches is a copy-paste, not a gap:
  // the parity test sees eighteen keys whether or not two hold the same word.
  for (const locale of LOCALES) {
    const dict = (await import(`../lib/i18n/dictionaries/${locale}`)).default as typeof en;
    const subjects = SUBJECT_KEYS.map((k) => (dict.landing.subjects as Record<string, string>)[k]);
    for (const [i, s] of subjects.entries()) {
      assert.ok(s && s.trim().length > 0, `${locale}: subject ${i + 1} is blank`);
    }
    assert.equal(new Set(subjects).size, subjects.length, `${locale} repeats a subject`);
  }
});

test("every locale names the three packs in the due-today tile", async () => {
  for (const key of DUE_KEYS) {
    assert.ok(key in en.landing.toolkit, `en is missing landing.toolkit.${key}`);
    // And the page reads them, rather than holding its own copy again.
    assert.ok(code.includes(`t("landing.toolkit.${key}")`), `the tile no longer reads ${key}`);
  }
  for (const locale of LOCALES) {
    const dict = (await import(`../lib/i18n/dictionaries/${locale}`)).default as typeof en;
    for (const key of DUE_KEYS) {
      const value = (dict.landing.toolkit as Record<string, unknown>)[key];
      assert.equal(typeof value, "string", `${locale}: landing.toolkit.${key} is not a string`);
      assert.ok((value as string).trim().length > 0, `${locale}: landing.toolkit.${key} is blank`);
    }
  }
});

test("the tile's map does not shadow t", () => {
  // `[[…]].map(([t, n]) => …)` bound `t` to a pack name for the whole callback,
  // so a `t("…")` added inside it would have called a string.
  assert.doesNotMatch(code, /\.map\(\(\[t[,\]]/, "a map callback is binding t again");
});
