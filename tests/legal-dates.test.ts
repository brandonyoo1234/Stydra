/**
 * A document's "Last updated" date has to move when the document does.
 *
 * The Terms said "Last updated: July 28, 2026" on October 12, above a body that
 * had since gained a first-pack rule, new prices, a wider fair-use clause and a
 * yearly plan. Nobody had edited the page to make any of those changes: the
 * Terms print their billing and plan clauses from lib/plan.ts, so a price change
 * is a one-line edit in a file with no date in it. The Privacy Policy said
 * August 25 over a Meta pixel section rewritten four times in September. The
 * sitemap repeated both dates as `lastmod`, and three more of its rows — /try
 * and two search-intent pages — were as stale for the same reason.
 *
 * None of that is visible to a typecheck, a build or a browser. A date is
 * always a valid date.
 *
 * So each date below is stored beside a fingerprint of the words it dates. The
 * test recomputes the fingerprint from the tree. If the words have changed and
 * the stored pair has not, it fails and says which date to bump; the date and
 * the fingerprint sit on one line here so that changing one without looking at
 * the other takes a deliberate act.
 *
 * What it cannot do is know *when* the words changed — there is no clock and no
 * git in here, because the suite runs in worktrees and shallow clones. It can
 * only refuse to let the words move while the date stands still.
 *
 * What counts as the words is tests/page-words.ts: JSX text and string
 * literals, not comments, class names or styles. A restyle does not ask for a
 * new date; a reworded sentence, a changed price or a link to somewhere else
 * does.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import en from "../lib/i18n/dictionaries/en";
import { PRIVACY_UPDATED, TERMS_UPDATED, longDate } from "../lib/legal-dates";
import {
  BILLING_TERMS,
  FAIR_USE_SCOPE,
  FIRST_PACK_TERMS,
  PLAN_CARDS,
  PLAN_CHAT_QUOTA,
  PLAN_CONTRACT,
  PLAN_PACK_QUOTA,
  stateYearlyBilling,
} from "../lib/plan";
import { PUBLIC_PAGES } from "../lib/public-pages";
import { wordsOf } from "./page-words";

const ROOT = join(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const pageWords = (rel: string) => wordsOf(read(rel), rel);

/** Sixteen hex digits of SHA-256: a fingerprint to compare, not a secret. */
const seal = (words: readonly string[]) =>
  createHash("sha256").update(words.join("\n"), "utf8").digest("hex").slice(0, 16);

// ── what each page says ──────────────────────────────────────────

/**
 * The Terms: the page's own words, then every clause it prints from lib/plan.ts.
 *
 * The yearly sentence is taken as it reads when a year is on sale. Whether one
 * is on sale is `YEARLY_AVAILABLE` in lib/checkout.ts, which is an environment
 * variable — so it is not asked, and the fingerprint is the same on a machine
 * with a yearly variant configured and on one without.
 */
function termsWords(): string[] {
  return [
    ...pageWords("app/terms/page.tsx"),
    BILLING_TERMS,
    stateYearlyBilling(true),
    FIRST_PACK_TERMS,
    FAIR_USE_SCOPE,
    ...PLAN_CONTRACT.flatMap((p) => [p.plan, p.name, p.price, p.features, p.trial]),
  ];
}

/** The Privacy Policy is all in its page: two halves of pasted HTML and a title. */
function privacyWords(): string[] {
  return pageWords("app/privacy/page.tsx");
}

/** `growth.try.title` → the English string (or plural forms) it names. */
function english(key: string): unknown {
  let at: unknown = en;
  for (const part of key.split(".")) {
    if (typeof at !== "object" || at === null || !(part in at)) return undefined;
    at = (at as Record<string, unknown>)[part];
  }
  return at;
}

/**
 * /try keeps almost none of its words in its own file — 3,400 lines of page and
 * the copy is in the dictionary. So: the layout's title, description and
 * structured data; the whole `growth.try` namespace; every other dictionary key
 * the page names, with its English value; and the plan numbers the page fills
 * those sentences with.
 */
function tryWords(): string[] {
  const named = [...new Set(pageWords("app/try/page.tsx"))]
    .filter((word) => /^[a-zA-Z0-9]+(\.[a-zA-Z0-9]+)+$/.test(word) && !word.startsWith("growth.try."))
    .map((key) => [key, english(key)] as const)
    .filter(([, value]) => typeof value === "string" || (typeof value === "object" && value !== null))
    .map(([key, value]) => `${key}=${JSON.stringify(value)}`)
    .sort();
  return [
    ...pageWords("app/try/layout.tsx"),
    JSON.stringify(en.growth.try),
    ...named,
    JSON.stringify([PLAN_CARDS, PLAN_CHAT_QUOTA, PLAN_PACK_QUOTA]),
  ];
}

// ── the date each was last changed, and the words it was changed to ──

type Sealed = {
  /** What a failure calls it. */
  name: string;
  /** Where the date is written, for the failure message. */
  bump: string;
  /** The date the app states. */
  stated: string;
  /** The date these words were last changed, and their fingerprint. One line. */
  updated: string;
  sha: string;
  words: () => string[];
};

const sitemapDate = (path: string) => PUBLIC_PAGES.find((p) => p.path === path)?.updated ?? "(not in PUBLIC_PAGES)";
const row = (path: string) => `the "${path}" row of PUBLIC_PAGES in lib/public-pages.ts`;

const SEALED: readonly Sealed[] = [
  {
    name: "the Terms of Service",
    bump: "TERMS_UPDATED in lib/legal-dates.ts",
    stated: TERMS_UPDATED,
    ...{ updated: "2026-10-02", sha: "4be2b05f1a160d65" },
    words: termsWords,
  },
  {
    name: "the Privacy Policy",
    bump: "PRIVACY_UPDATED in lib/legal-dates.ts",
    stated: PRIVACY_UPDATED,
    ...{ updated: "2026-09-25", sha: "fd63c54abfca7950" },
    words: privacyWords,
  },
  {
    name: "/try",
    bump: row("/try"),
    stated: sitemapDate("/try"),
    ...{ updated: "2026-10-12", sha: "d5d77f2977f46237" },
    words: tryWords,
  },
  {
    name: "/free-flashcard-maker",
    bump: row("/free-flashcard-maker"),
    stated: sitemapDate("/free-flashcard-maker"),
    ...{ updated: "2026-09-23", sha: "de72410e74f1bc71" },
    words: () => pageWords("app/free-flashcard-maker/page.tsx"),
  },
  {
    name: "/pdf-to-flashcards",
    bump: row("/pdf-to-flashcards"),
    stated: sitemapDate("/pdf-to-flashcards"),
    ...{ updated: "2026-09-23", sha: "fb6fe0a879b56d81" },
    words: () => pageWords("app/pdf-to-flashcards/page.tsx"),
  },
];

for (const doc of SEALED) {
  test(`${doc.name}: the date moves when the words do`, () => {
    const now = seal(doc.words());
    assert.equal(
      now,
      doc.sha,
      `${doc.name} no longer says what it said on ${doc.updated}. ` +
        `Bump ${doc.bump} to the day the words changed, then store that date and the new fingerprint ` +
        `"${now}" beside it in SEALED in tests/legal-dates.test.ts.`,
    );
    assert.equal(
      doc.stated,
      doc.updated,
      `${doc.bump} says ${doc.stated}, and the fingerprint in tests/legal-dates.test.ts was taken on ${doc.updated}. ` +
        "They are one fact written in two places: change them together.",
    );
  });
}

// ── one date, read by the page and by the sitemap ────────────────

const HAND_TYPED_DATE =
  /\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},\s+\d{4}\b/;

test("the Terms print their date from TERMS_UPDATED and type none by hand", () => {
  const source = read("app/terms/page.tsx");
  assert.match(source, /Last updated: \{longDate\(TERMS_UPDATED\)\}/);
  assert.deepEqual(pageWords("app/terms/page.tsx").filter((w) => HAND_TYPED_DATE.test(w)), []);
});

test("the Privacy Policy prints its date from PRIVACY_UPDATED and types none by hand", () => {
  const source = read("app/privacy/page.tsx");
  assert.match(source, /Last updated \$\{longDate\(PRIVACY_UPDATED\)\}<\/span>/);
  assert.deepEqual(
    pageWords("app/privacy/page.tsx")
      .flatMap((w) => w.match(new RegExp(HAND_TYPED_DATE, "g")) ?? []),
    [],
  );
});

test("the sitemap dates both documents by the same constant the page prints", () => {
  assert.equal(sitemapDate("/terms"), TERMS_UPDATED);
  assert.equal(sitemapDate("/privacy"), PRIVACY_UPDATED);
  // By name, not by a second copy of the string that happens to agree today.
  const source = read("lib/public-pages.ts");
  assert.match(source, /path: "\/terms", updated: TERMS_UPDATED,/);
  assert.match(source, /path: "\/privacy", updated: PRIVACY_UPDATED,/);
});

test("a date is written out the way the documents write it, on any machine's clock", () => {
  assert.equal(longDate("2026-10-02"), "October 2, 2026");
  assert.equal(longDate("2026-09-25"), "September 25, 2026");
  // The first of a month is where a UTC-midnight `Date` slips back a day, and a
  // month, west of Greenwich.
  assert.equal(longDate("2027-01-01"), "January 1, 2027");
  assert.equal(longDate("2026-12-31"), "December 31, 2026");
  assert.equal(longDate(TERMS_UPDATED).includes("NaN"), false);
  for (const bad of ["", "October 2, 2026", "2026-13-01", "2026-00-10", "2026-10-00", "2026-10-2", "2026-10-02T00:00:00Z"]) {
    assert.throws(() => longDate(bad), /not a YYYY-MM-DD date/, `"${bad}" was printed as a date`);
  }
});

// ── the reader that decides what counts as words ─────────────────

test("a reworded sentence, a changed link or a new string changes what the page says", () => {
  const page = (body: string) => `import x from "./x";\nexport default function P() { return <main>${body}</main>; }`;
  const was = seal(wordsOf(page(`<p>You may cancel at any time.</p>`)));
  assert.notEqual(seal(wordsOf(page(`<p>You may cancel within 14 days.</p>`))), was);
  assert.notEqual(seal(wordsOf(page(`<p>You may cancel at any time.</p><a href="/refunds">Refunds</a>`))), was);
  assert.notEqual(seal(wordsOf(page(`<p>You may cancel at any time.</p>{note("No refunds.")}`))), was);
  // Pasted HTML in a template literal, which is all the Privacy Policy is.
  const html = (text: string) => "const H = `<p data-x=\"y\">" + text + "</p>`;";
  assert.notEqual(seal(wordsOf(html("We do not sell your data."))), seal(wordsOf(html("We sell your data."))));
});

test("a comment, a class name, a style, a stylesheet or a re-wrapped line does not", () => {
  const plain = `import x from "./x";
export default function P() { return <main><p>You may cancel at any time.</p></main>; }`;
  const dressed = `"use client";\r
import x from "./somewhere/else";\r
// You may not cancel.\r
/** Refunds are never given. */\r
export default function P() {\r
  return (\r
    <main className="mx-auto max-w-lg" style={{ padding: "24px 24px 96px" }}>\r
      <style>{\`.p { color: red; } /* a note */\`}</style>\r
      {/* the cancellation clause */}\r
      <p className="prose">\r
        You may cancel\r
        at any time.\r
      </p>\r
    </main>\r
  );\r
}`;
  assert.deepEqual(wordsOf(dressed), wordsOf(plain));
  assert.deepEqual(wordsOf(plain), ["You may cancel at any time."]);
  // A tag's attributes inside pasted HTML are markup, not a sentence.
  assert.deepEqual(
    wordsOf('const H = `<p style="font-size: 15px">Hello there</p>`;'),
    wordsOf('const H = `<p style="font-size: 16px" class="a">Hello   there</p>`;'),
  );
});

test("what a template literal is filled with stays out, so the date and the environment do", () => {
  const a = wordsOf("const H = `Last updated ${longDate(A)}. Write to ${SUPPORT_EMAIL}.`;");
  const b = wordsOf("const H = `Last updated ${longDate(B)}. Write to ${OTHER}.`;");
  assert.deepEqual(a, b);
  assert.deepEqual(a, ["Last updated", ". Write to", "."]);
});
