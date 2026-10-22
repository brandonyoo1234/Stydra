/**
 * The landing page reads in the visitor's language, all the way down.
 *
 * It is the one page in PUBLIC_PAGES that every locale is shown. The search
 * landing pages and /vs/turbolearn are deliberately English — they target
 * English search strings, and the links to them are gated on `locale === "en"`
 * (see components/UseCasePage.tsx and app/landing-page.tsx) — so the rules
 * here are about app/landing-page.tsx and nothing else.
 *
 * (The ticker and the tile are gone with w69's calmer page; the rules stay.)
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

const PAGE = "app/landing-page.tsx";
const code = withoutComments(src(PAGE));

/** A literal a person could read: two or more ASCII words. */
const isProse = (s: string) => /[A-Za-z]{2,}(\s+[A-Za-z]{2,})+/.test(s);

/**
 * The spans the page has already declared English-only.
 *
 * `{locale === "en" && (…)}` wraps the guide links in the footer (the
 * /vs pages among them). Those pages target English search strings and are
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

test("the English-only exemption covers the one block it is for, and no more", () => {
  // An exemption that swallowed the page would make the rule above vacuous.
  assert.equal(englishOnly.length, 1, "the locale === \"en\" blocks moved");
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
  assert.ok(code.includes("buildPlans"), "the plan cards no longer build from the dictionary");
  assert.ok(code.match(/\.map\(/g)!.length >= 5, "too few lists here to be the landing page");
  assert.ok(code.match(/\bt\("landing\./g)!.length >= 60, "too few translated strings here");
});

test("no map callback on the page shadows t", () => {
  // The old due-today tile's `[[…]].map(([t, n]) => …)` bound `t` to a pack
  // name for the whole callback, so a `t("…")` added inside it would have called a string.
  assert.doesNotMatch(code, /\.map\(\(\[t[,\]]/, "a map callback is binding t again");
});
