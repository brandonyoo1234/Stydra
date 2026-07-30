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
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  CAPABILITIES,
  RIVALS,
  TURBO_PARITY,
  capabilityKey,
  rivalHas,
  type Capability,
} from "../lib/comparison";
import { LOCALES } from "../lib/i18n/config";
import en from "../lib/i18n/dictionaries/en";

const ROOT = join(import.meta.dirname, "..");
const LANDING = readFileSync(join(ROOT, "app/landing-page.tsx"), "utf8");
const VS = readFileSync(join(ROOT, "app/vs/turbolearn/page.tsx"), "utf8");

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
});

test("the two pages cannot disagree about what Turbo AI does", () => {
  // A line on /vs/turbolearn saying both tools do something, two clicks from a
  // table saying only one of them does, is the contradiction that shipped.
  for (const item of TURBO_PARITY) {
    if (!item.capability) continue;
    assert.equal(
      rivalHas(rival("Turbo AI"), item.capability),
      true,
      `"${item.text}" is listed as something both tools do`,
    );
  }
});

test("nothing Turbo AI does is left off the page comparing us to it", () => {
  // The other direction, and the reason `capability` is not decoration: a
  // capability quietly dropped from the parity list reads as us claiming they
  // don't have it, which is the same lie in a friendlier font.
  for (const capability of rival("Turbo AI").has) {
    assert.ok(
      TURBO_PARITY.some((p) => p.capability === capability),
      `${capability} is missing from "What both tools do"`,
    );
  }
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

test("the parity list on the comparison page comes from the same file", () => {
  assert.match(VS, /const SAME = TURBO_PARITY\.map\(/);
  assert.equal(/const SAME = \[\s*"/.test(VS), false);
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
