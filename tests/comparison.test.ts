/**
 * The claims this site makes about other people's products.
 *
 * The landing page's comparison table said Turbo AI cannot turn your material
 * into flashcards and quizzes, that Anki has no spaced repetition, and that
 * Solvely has no photo solver. Those are the three products' headline
 * features. The code comment directly above the table said "rows 1-4 are
 * honest parity: pretending competitors lack the basics reads as a lie and
 * costs more trust than it wins" — the data underneath it did exactly that.
 * The /vs/turbolearn page, written later and checked against Turbo AI's own
 * site, listed those same four capabilities under "What both tools do", so the
 * site contradicted itself, and the page a visitor sees first was the wrong one.
 *
 * The failure mode isn't losing an argument with a pedant. A student who has
 * used any of these three reads that table, catches it in a lie about the tool
 * they use every day, and stops believing the six rows that are true — which
 * are the actual reason to switch. Comparative claims about a named competitor
 * are also the one kind of marketing copy that carries legal risk.
 *
 * So both pages render from lib/comparison.ts, and these tests are the part
 * that stops it drifting back.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import {
  CAPABILITIES,
  RIVALS,
  TURBO_PARITY,
  capabilityKey,
  rivalHas,
  rivalNamed,
  type Capability,
} from "../lib/comparison";
import { checkedMonth } from "../lib/comparison-date";
import { OG_CARDS } from "../lib/og-copy";
import { LOCALES, type Locale } from "../lib/i18n/config";
import de from "../lib/i18n/dictionaries/de";
import en, { type Dictionary } from "../lib/i18n/dictionaries/en";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import hi from "../lib/i18n/dictionaries/hi";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import pt from "../lib/i18n/dictionaries/pt";
import si from "../lib/i18n/dictionaries/si";
import zh from "../lib/i18n/dictionaries/zh";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const LANDING = readFileSync(join(ROOT, "app/landing-page.tsx"), "utf8");
const VS = readFileSync(join(ROOT, "app/vs/turbolearn/page.tsx"), "utf8");

/** Every comparison page, by the rival it is about. */
const VS_PAGES: Record<string, string> = {
  "Turbo AI": "app/vs/turbolearn/page.tsx",
  Anki: "app/vs/anki/page.tsx",
  Solvely: "app/vs/solvely/page.tsx",
  Quizlet: "app/vs/quizlet/page.tsx",
};

const rival = (name: string) => {
  const found = RIVALS.find((r) => r.name === name);
  assert.ok(found, `${name} is no longer in the table`);
  return found;
};

const comparison = (en as unknown as {
  landing: { comparison: Record<string, string> };
}).landing.comparison;

// ── the claims themselves ─────────────────────────────────────────────

test("the products' own headline features are not denied", () => {
  // This is the regression. Every assertion here was false on the live site.
  const turbo = rival("Turbo AI");
  for (const capability of ["generate", "srs", "chat", "audio"] as Capability[]) {
    assert.equal(rivalHas(turbo, capability), true, `Turbo AI does ${capability}`);
  }
  assert.equal(rivalHas(rival("Anki"), "srs"), true, "Anki is the spaced repetition app");
  assert.equal(rivalHas(rival("Solvely"), "photo"), true, "Solvely is a photo solver");
  assert.equal(rivalHas(rival("Solvely"), "generate"), true);
  // Quizlet is the flashcard app most readers already have open, and its help
  // centre documents AI generation, scheduling, a chat and meaning-graded
  // typed answers. Denying any of those is the lie its users would catch.
  for (const capability of ["generate", "srs", "chat", "recall"] as Capability[]) {
    assert.equal(rivalHas(rival("Quizlet"), capability), true, `Quizlet does ${capability}`);
  }
});

test("no comparison page can disagree with the table about what a rival does", () => {
  // A line on a /vs page saying both tools do something, two clicks from a
  // table saying only one of them does, is the contradiction that shipped.
  for (const r of RIVALS) {
    for (const item of r.parity) {
      if (!item.capability) continue;
      assert.equal(
        rivalHas(r, item.capability),
        true,
        `${r.name}: "${item.text}" is listed as something both tools do`,
      );
    }
  }
});

test("nothing a rival does is left off the page comparing us to it", () => {
  // The other direction, and the reason `capability` is not decoration: a
  // capability quietly dropped from the parity list reads as us claiming they
  // don't have it, which is the same lie in a friendlier font. It is also the
  // check that makes conceding a row expensive to skip — Solvely gained two
  // capabilities in the August re-check, and this test is what forced them
  // onto the page that compares us to it.
  for (const r of RIVALS) {
    for (const capability of r.has) {
      assert.ok(
        r.parity.some((p) => p.capability === capability),
        `${r.name}: ${capability} is missing from "What both tools do"`,
      );
    }
    assert.ok(r.parity.length > 0, `${r.name} has no parity list`);
  }
});

test("the parity list a rival is described by is the one on its own page", () => {
  // TURBO_PARITY is the alias the first comparison page was written against,
  // kept so that page did not have to be rewritten. It has to keep pointing at
  // the same array the matrix holds, or /vs/turbolearn silently stops being
  // covered by the two tests above.
  assert.equal(TURBO_PARITY, rivalNamed("Turbo AI").parity);
  assert.throws(() => rivalNamed("Turbolearn"), /no rival named/);
});

test("every capability the table compares is one Stydra has", () => {
  // The Stydra column is hardcoded true, so a row Stydra doesn't have would be
  // a claim about ourselves that nothing checks.
  assert.match(LANDING, /<Cell on hero \/>/);
  assert.equal(CAPABILITIES.length, 10);
  assert.equal(new Set(CAPABILITIES).size, CAPABILITIES.length);
});

test("no product is compared without a page the claims were read from", () => {
  for (const r of RIVALS) {
    assert.match(r.site, /^https:\/\/[a-z0-9.-]+$/, `${r.name} needs a public URL`);
    assert.match(r.checked, /^\d{4}-\d{2}-\d{2}$/, `${r.name} needs a date it was checked`);
    assert.ok(r.name.trim().length > 0);
  }
  assert.equal(new Set(RIVALS.map((r) => r.name)).size, RIVALS.length, "one column each");
});

test("nobody is credited with a capability that isn't on the table", () => {
  for (const r of RIVALS) {
    for (const capability of r.has) {
      assert.ok(CAPABILITIES.includes(capability), `${r.name}: ${capability}`);
    }
    assert.equal(new Set(r.has).size, r.has.length, `${r.name} lists one thing twice`);
  }
});

// ── the date under the table ──────────────────────────────────────────

test("the table says when it was checked, and means it", () => {
  // "Compared on publicly listed features, July 2026" ages into a lie the
  // moment the matrix above it is revised without touching this line.
  const newest = RIVALS.map((r) => r.checked).sort().at(-1)!;
  const when = new Date(`${newest}T00:00:00Z`);
  const month = when.toLocaleString("en-US", { month: "long", timeZone: "UTC" });
  assert.match(comparison.note, new RegExp(`${month}\\s+${when.getUTCFullYear()}`));
});

test("every language's version of the note names the same year", () => {
  // The month is a different word in every language; the year is four digits
  // in all of them, and a stale year is the part a reader would notice.
  //
  // LOCALES, not a list written out here: a list is right on the day it is
  // written and silently short from the next locale onwards — it was nine
  // names, and Korean would have been the tenth nobody checked.
  const year = String(new Date(`${RIVALS[0].checked}T00:00:00Z`).getUTCFullYear());
  const dir = join(ROOT, "lib/i18n/dictionaries");
  for (const locale of LOCALES) {
    const src = readFileSync(join(dir, `${locale}.ts`), "utf8");
    // `[^{}]` rather than `[\s\S]`, so a locale that has lost its note can't
    // be matched by the next block's one and pass.
    const note = /comparison: \{[^{}]{0,900}?note: "([^"]+)"/.exec(src)?.[1];
    assert.ok(note, `${locale} has no comparison note`);
    assert.ok(note.includes(year), `${locale}'s note doesn't say ${year}`);
  }
});

// ── one copy of the matrix, not three ─────────────────────────────────

test("the landing table is rendered from the shared matrix", () => {
  // It used to be a literal of forty booleans in the component, which is how
  // it was possible for it to disagree with the page that had been checked.
  assert.match(LANDING, /rivalHas\(rival, capability\)/);
  assert.match(LANDING, /RIVALS\.map\(\(rival\)/);
  assert.equal(/\[t\("landing\.comparison\.r\d+"\), true, /.test(LANDING), false);
});

test("the column headings are the products, not a second list of names", () => {
  for (const r of RIVALS) {
    assert.equal(LANDING.includes(`>${r.name}<`), false, `${r.name} is hardcoded again`);
  }
  assert.match(LANDING, /\{rival\.name\}/);
});

test("the parity list on every comparison page comes from the same file", () => {
  assert.match(VS, /const SAME = TURBO_PARITY\.map\(/);
  // Every rival in the matrix has a page, and no page writes its own list: a
  // literal here is how the landing table and the comparison page drifted the
  // first time, and it is invisible until a reader who uses the product spots
  // it.
  for (const [name, file] of Object.entries(VS_PAGES)) {
    const src = readFileSync(join(ROOT, file), "utf8");
    assert.match(
      src,
      /\.parity\.map\(|TURBO_PARITY\.map\(/,
      `${file} does not render ${name}'s parity list from lib/comparison.ts`,
    );
    assert.equal(/const SAME = \[\s*"/.test(src), false, `${file} writes its own list`);
  }
  for (const r of RIVALS) {
    assert.ok(VS_PAGES[r.name], `${r.name} is in the table with no page comparing us to it`);
  }
});

// ── /vs/turbolearn: the matrix's name and the matrix's date ───────────
//
// The page said "TurboLearn" in its title, h1, description and social card and
// never once "Turbo AI", which is what the matrix, the landing table's column
// and the product's own site call it; and it said "July 2026" in three places
// while the matrix it reads its parity list from was checked on 2026-08-31. A
// visitor from the landing table arrived at a differently named product with
// an older date, on the page whose job is being believed about a competitor.

const VS_CODE = withoutComments(VS);
const MONTH = /\b(?:January|February|March|April|May|June|July|August|September|October|November|December) 20\d\d\b/;

test("/vs/turbolearn names the rival as the matrix does, in the title, the h1 and the first paragraph", () => {
  const turbo = rival("Turbo AI");
  assert.match(VS_CODE, /const TURBO = rivalNamed\("Turbo AI"\);/);
  const heading = /const HEADING = `([^`]+)`;/.exec(VS_CODE)?.[1];
  const title = /const TITLE = `([^`]+)`;/.exec(VS_CODE)?.[1];
  assert.ok(heading && title, "the page no longer builds its heading and title from the matrix");
  assert.ok(heading.includes("${TURBO.name}"), "the heading does not take the rival's name from the matrix");
  assert.ok(title.startsWith("${HEADING}"), "the title does not start with the heading");

  // What a search result shows: the root layout appends " · Stydra".
  const written = (template: string): string =>
    template
      .replace("${HEADING}", heading)
      .replace("${TURBO.name}", turbo.name)
      .replace("${SEARCHED_AS}", /const SEARCHED_AS = "([^"]+)";/.exec(VS_CODE)?.[1] ?? "");
  const shown = `${written(title)} · Stydra`;
  assert.ok(shown.includes(turbo.name), shown);
  assert.ok(shown.includes("TurboLearn"), "the name people still search for left the title");
  assert.equal(shown.includes("$"), false, `a placeholder is left in "${shown}"`);
  assert.ok(shown.length <= 60, `"${shown}" is ${shown.length} characters`);
  for (const other of ["anki", "quizlet", "solvely"]) {
    const src = readFileSync(join(ROOT, `app/vs/${other}/page.tsx`), "utf8");
    assert.equal(src.includes(`"${written(title)}"`), false, `/vs/${other} has the same title`);
  }

  // Both titles (the tab's and the share card's), the h1 and the JSON-LD name.
  assert.equal(VS_CODE.match(/\btitle: TITLE,/g)?.length, 2);
  assert.match(VS_CODE, /<h1[^>]*>\s*\{HEADING\}\s*<\/h1>/);
  assert.match(VS_CODE, /"@type": "WebPage",\s*name: HEADING,/);
  assert.match(VS_CODE, /name: TURBO\.name, alternateName: SEARCHED_AS,/);
  assert.match(VS_CODE, /const DESCRIPTION =\s*`[^`]*\$\{TURBO\.name\} \(\$\{SEARCHED_AS\}\)/);
  const firstParagraph = /<\/h1>\s*<p[^>]*>([\s\S]*?)<\/p>/.exec(VS_CODE)?.[1] ?? "";
  assert.ok(firstParagraph.includes(`${turbo.name} is a good product`), "the first paragraph does not name the rival");
  // Written out there, not interpolated: the built page drew
  // `{TURBO.name} is a good product` as "Turbo AIis a good product". So no
  // expression in the page's prose may be followed by a space…
  assert.equal(
    /(?<!\$)\{(?:TURBO\.name|SEARCHED_AS|HEADING|CHECKED_MONTH)\} /.test(VS_CODE),
    false,
    "an interpolated name or date is followed by a space the build drops",
  );
  // …and every "Turbo…" the page writes out is the matrix's name or the one searched for.
  const writtenNames = VS_CODE.match(/\bTurbo ?[A-Z][A-Za-z]*/g) ?? [];
  assert.ok(writtenNames.length >= 6, "the page's prose no longer names the rival");
  assert.deepEqual(
    [...new Set(writtenNames)].sort(),
    ["TurboLearn", turbo.name].sort(),
    "the page calls the rival something the matrix does not",
  );

  // The old name is written once, as the thing people search for, and never as
  // the product's name: "TurboLearn AI" is neither name.
  assert.equal(VS_CODE.match(/TurboLearn/g)?.length, 1, "the old name is written out again in the page");
  // And nothing claims how the two names are related; the repo sources no such thing.
  assert.equal(/formerly|renamed|rebrand|used to be|now called|previously/i.test(VS_CODE), false);
});

test("/vs/turbolearn takes its date from the matrix and writes no month by hand", () => {
  assert.equal(MONTH.test(VS_CODE), false, `a month is hardcoded: ${MONTH.exec(VS_CODE)?.[0]}`);
  assert.match(VS_CODE, /const CHECKED_MONTH = checkedMonth\(TURBO\.checked\);/);
  assert.match(VS_CODE, /<p className="label">Comparison · \{CHECKED_MONTH\}<\/p>/);
  assert.match(VS_CODE, /Checked \{CHECKED_MONTH\}, based on features each product lists publicly/);
  assert.match(VS_CODE, /public product pages as of \$\{CHECKED_MONTH\}/);
  // Published when it was written; modified when the matrix was last checked.
  assert.match(VS_CODE, /datePublished: "2026-07-01",\s*dateModified: TURBO\.checked,/);
});

test("the month a rival was checked is read off its date, in UTC", () => {
  assert.equal(checkedMonth("2026-08-31"), "August 2026");
  // The first of a month is the previous month anywhere west of Greenwich
  // unless both the parse and the format are UTC, and the last of one is the
  // next month far enough east. Node re-reads TZ when it is assigned, so the
  // check does not depend on where the suite happens to run.
  const tz = process.env.TZ;
  try {
    for (const zone of ["America/Los_Angeles", "Pacific/Kiritimati", "UTC"]) {
      process.env.TZ = zone;
      assert.equal(checkedMonth("2026-09-01"), "September 2026", zone);
      assert.equal(checkedMonth("2026-08-31"), "August 2026", zone);
      assert.equal(checkedMonth("2027-01-01"), "January 2027", zone);
    }
  } finally {
    if (tz === undefined) delete process.env.TZ;
    else process.env.TZ = tz;
  }
  // The loop above catches a local-time parse. It cannot catch a local-time
  // format: lib/i18n/format.ts caches its formatters, so the zone the first
  // call ran in is the zone every later one prints in. That half is held here.
  const helper = withoutComments(readFileSync(join(ROOT, "lib/comparison-date.ts"), "utf8"));
  assert.match(helper, /formatDate\("en", date, \{ month: "long", year: "numeric", timeZone: "UTC" \}\)/);
  for (const r of RIVALS) {
    assert.match(checkedMonth(r.checked), MONTH, r.name);
    assert.ok(checkedMonth(r.checked).endsWith(r.checked.slice(0, 4)), r.name);
  }
  for (const bad of ["", "August 2026", "2026-13-01", "2026-8-31", "2026-08-31T00:00:00Z"]) {
    assert.throws(() => checkedMonth(bad), /not a YYYY-MM-DD date/, JSON.stringify(bad));
  }
});

test("the social card for /vs/turbolearn names the rival as the matrix does", () => {
  const turbo = rival("Turbo AI");
  const card = OG_CARDS["/vs/turbolearn"];
  assert.ok(card.alt.includes(turbo.name), card.alt);
  assert.ok(card.headline.join(" ").includes(turbo.name), card.headline.join(" "));
  assert.equal(/TurboLearn AI/.test(JSON.stringify(card)), false, "the card says a name neither product has");
});

test("every comparison page on disk is one the checks above read", () => {
  // VS_PAGES is written out, so a page added under app/vs/ without a line here
  // would render a parity list nothing compares against the matrix. The
  // directory is the list that can't be forgotten.
  const onDisk = readdirSync(join(ROOT, "app/vs"), { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => `app/vs/${d.name}/page.tsx`)
    .sort();
  assert.ok(onDisk.length >= 4, `only ${onDisk.length} comparison pages found`);
  assert.deepEqual(Object.values(VS_PAGES).sort(), onDisk);
});

test("every row of the table has a label in the dictionary", () => {
  for (const capability of CAPABILITIES) {
    const label = comparison[capabilityKey(capability)];
    assert.ok(label && label.length > 3, `no label for ${capability}`);
  }
  // ...and no orphan labels left behind by a row that was removed.
  const labels = Object.keys(comparison).filter((k) => /^r\d+$/.test(k));
  assert.equal(labels.length, CAPABILITIES.length);
});

// ── the pricing cards sell something no rival sells ─────────────────────────

/**
 * Nineteen bullets across three cards, and for a while not one of them named a
 * thing a student's free ChatGPT, a Quizlet account or an Anki deck could not
 * already do. Pro's four quantity bullets are quantities of things Free
 * already has; "unlimited study packs" is what every competitor also says;
 * and "AI tutor" and "deep-dive articles" are, in a student's reading, a
 * chatbot and a chatbot's essays.
 *
 * The matrix above already knows which claims survive contact with the
 * rivals: a capability no `RIVALS` entry has is one this repo can say and they
 * cannot. Since Quizlet joined the table that is one, `voice` — row 9 in
 * `landing.comparison`. `recall` was the other until 2026-09-24, when Quizlet's
 * help centre turned out to document meaning-graded typed answers, and its
 * probe was removed with it. If the pricing cards do not say what is left,
 * the page that takes the money is arguing on the ground the rivals are
 * strongest on and staying quiet about the ground it owns.
 *
 * The probes are English phrases, one per sole capability, because the check
 * is about what the card *claims* and a keyword scan of ten translations is a
 * check on ten translators' word choices instead. English is the source of
 * truth here — `Dictionary = typeof en` — and a card that names it in English
 * is a card the translations are translating. Add a probe when the matrix
 * gains a capability nobody else has; the test fails until you do, which is
 * the reminder.
 */
const SOLE_CAPABILITY_PROBES: Partial<Record<Capability, RegExp>> = {
  voice: /live voice/i,
};

test("the pricing cards name every capability no rival has", () => {
  const pricing = (en as unknown as {
    landing: { pricing: Record<string, string> };
  }).landing.pricing;
  const cards = Object.entries(pricing)
    .filter(([k]) => /^(free|pro|max)(F\d+|Desc)$/.test(k))
    .map(([, v]) => v);
  assert.ok(cards.length >= 19, `only ${cards.length} pricing-card lines found`);

  const sole = CAPABILITIES.filter((c) => !RIVALS.some((r) => rivalHas(r, c)));
  assert.ok(sole.length > 0, "no capability in the matrix is ours alone — check RIVALS");

  for (const capability of sole) {
    const probe = SOLE_CAPABILITY_PROBES[capability];
    assert.ok(probe, `${capability} is ours alone and no pricing card is checked for it`);
    assert.ok(
      cards.some((line) => probe.test(line)),
      `no pricing card names ${capability} — "${comparison[capabilityKey(capability)]}" ` +
        `is a thing none of ${RIVALS.map((r) => r.name).join(", ")} does, and the cards sell around it`,
    );
  }

  // The other direction: a probe left behind for a capability a rival has
  // since shipped is a card claiming a difference that is no longer one.
  for (const key of Object.keys(SOLE_CAPABILITY_PROBES)) {
    assert.ok(
      sole.includes(key as Capability),
      `${key} is no longer ours alone — re-read the card that claims it`,
    );
  }
});

// ── the FAQ, which the matrix does not reach ──────────────────────────

/**
 * landing.faq.a2 said "Quizlet makes you build cards by hand and Anki has a
 * brutal learning curve", in all ten languages and in the FAQPage markup that
 * an answer engine quotes for "Stydra vs Quizlet". Quizlet's own feature page
 * advertises generating cards, guides and practice tests from uploaded notes,
 * so the first half was false to exactly the reader it was written for, and
 * the second half is an opinion. Every test above missed it, because the FAQ
 * is dictionary copy and does not render from RIVALS.
 *
 * So the rule there is narrower than on a /vs page: a sentence in an FAQ
 * answer that names another product may only say that our export goes into
 * it — lib/export.ts writes a file with Anki's own import header, and
 * Quizlet's import takes the same cards pasted in as text (it reads no file,
 * which the answer said it did until it was checked). Quizlet has since been
 * checked properly and is in RIVALS, with a site, a date and /vs/quizlet;
 * the FAQ rule did not loosen with it, because a dated page can carry a
 * claim and a one-line FAQ answer in ten languages cannot.
 *
 * Every language, not only English. Product names stay in Latin letters in
 * all ten dictionaries, so the names are found the same way everywhere; the
 * words for export and import cannot be derived, so they are listed.
 */
const NOT_IN_RIVALS = [
  // Turbo AI, under the name the site's own links still call it by.
  "TurboLearn",
];

const EXPORT_WORDS: Record<Locale, RegExp> = {
  en: /(ex|im)port/i,
  de: /(ex|im)port/i,
  es: /(ex|im)port/i,
  fr: /(ex|im)port/i,
  pt: /(ex|im)port/i,
  hi: /एक्सपोर्ट|इम्पोर्ट/,
  ja: /エクスポート|インポート/,
  // Hangul folds the ending into the syllable, so 내보내 + ㄹ is 내보낼.
  ko: /내보[내낼]|가져[오올]/,
  zh: /导出|导入/,
  si: /අපනයන|ආනයන/,
};

const DICTS: Record<Locale, Dictionary> = { de, en, es, fr, hi, ja, ko, pt, si, zh };

/** The sentences in `text` that name another product and say something else about it. */
function claimsAboutOthers(text: string, locale: Locale): string[] {
  const names = [...RIVALS.map((r) => r.name), ...NOT_IN_RIVALS];
  return text
    .split(/(?<=[.!?。！？।])\s*/)
    .filter((s) => names.some((name) => s.includes(name)))
    .filter((s) => !EXPORT_WORDS[locale].test(s));
}

test("the check can tell a claim about a rival from the export", () => {
  // It passes by finding nothing, which is also what a check that has stopped
  // looking finds. So, the sentence that shipped, and the one that replaced it.
  assert.deepEqual(
    claimsAboutOthers(
      "Quizlet makes you build cards by hand and Anki has a brutal learning curve. Stydra generates everything.",
      "en",
    ),
    ["Quizlet makes you build cards by hand and Anki has a brutal learning curve."],
  );
  assert.deepEqual(
    claimsAboutOthers("Every pack exports as a file Anki and Quizlet both import. Solvely has no tutor.", "en"),
    ["Solvely has no tutor."],
  );
  assert.deepEqual(claimsAboutOthers("Quizlet 要你手动建卡。", "zh"), ["Quizlet 要你手动建卡。"]);
});

test("no FAQ answer says what another product does or lacks", () => {
  assert.deepEqual(Object.keys(DICTS).sort(), [...LOCALES].sort(), "a language ships unchecked");
  const offenders: string[] = [];
  for (const locale of LOCALES) {
    const faq = DICTS[locale].landing.faq as Record<string, string>;
    const answers = Object.entries(faq).filter(([key]) => /^a\d+$/.test(key));
    assert.ok(answers.length >= 5, `${locale}: only ${answers.length} FAQ answers found`);
    for (const [key, answer] of answers) {
      for (const sentence of claimsAboutOthers(answer, locale)) {
        offenders.push(`${locale} landing.faq.${key}: "${sentence}"`);
      }
    }
  }
  assert.deepEqual(offenders, [],
    "an FAQ sentence names another product for something other than our export — " +
      "check it against their own pages and put it in RIVALS, or say only what Stydra does");
});

// ── /vs/quizlet, the page most likely to be read by a user of the rival ──────

/**
 * Most readers of this page have Quizlet open in another tab, so a sentence
 * saying Quizlet can't do something is the sentence most likely to be checked.
 * Its help centre was read on 2026-09-24 (the article numbers are in
 * lib/comparison.ts), and what it didn't turn up is stated as "we couldn't
 * find", because not finding a feature in a help centre is not the same as
 * the product lacking it.
 */
const QUIZLET_PAGE = withoutComments(readFileSync(join(ROOT, VS_PAGES.Quizlet), "utf8"));

test("the Quizlet page says what it couldn't find, not what Quizlet lacks", () => {
  // The page's own question "…that Quizlet doesn't?" is a question, which is
  // why a `?` straight after the verb is let through.
  const denial = /Quizlet(?:[’']s)? (?:doesn[’']t|does not|can[’']t|cannot|has no|lacks|won[’']t|never)(?![?])/;
  assert.doesNotMatch(QUIZLET_PAGE, denial);
  assert.match(QUIZLET_PAGE, /couldn[’']t find/, "the page no longer hedges what it didn't find");
});

test("the Quizlet page grades recall against what the grade route is given", () => {
  // The route is handed the card's answer and nothing else, so "graded against
  // your notes" would be a claim about Stydra the code does not back.
  const route = withoutComments(readFileSync(join(ROOT, "app/api/grade/route.ts"), "utf8"));
  assert.match(route, /const \{[^}]*\bcorrectAnswer\b[^}]*\} = body/);
  assert.doesNotMatch(route, /readSourceText|source_text/);
  assert.doesNotMatch(QUIZLET_PAGE, /(?:graded|grades|marked) against (?:your|the) (?:notes|material|source|document)/i);
  assert.match(QUIZLET_PAGE, /graded against the answer on the card/);
});

test("the Quizlet page names no price", () => {
  // No Quizlet price was read, so none may be stated — and a Stydra price on
  // this page would be a second copy of the pricing table to drift.
  assert.doesNotMatch(QUIZLET_PAGE, /[$€£₹¥]\s?\d/);
});
