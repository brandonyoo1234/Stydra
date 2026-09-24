/**
 * `/llms.txt` states prices to an audience that repeats them.
 *
 * Every other surface in this app that names a price is already pinned — see
 * tests/price-truth.test.ts, which holds the pricing table and the upgrade
 * prompts to `PRICE_USD`. This file is the one where a stale number does the
 * most damage per byte: it is written to be quoted, by systems that quote it
 * without the hedging a marketing page carries, to people who will not click
 * through and discover otherwise. A wrong number here is repeated in an
 * assistant's own voice.
 *
 * It is also the surface least likely to be noticed rotting. Nobody opens it,
 * it renders in no browser, and it appears in no screenshot — so the guards
 * are here rather than left to a reader.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { llmsTxt } from "../lib/llms-txt";
import { RIVALS, rivalHas } from "../lib/comparison";
import { PUBLIC_PAGES, SITE_ORIGIN, canonicalUrl } from "../lib/public-pages";
import { PLAN_PACK_QUOTA, PLAN_PODCAST_QUOTA, PLAN_SOLVE_QUOTA, PRICE_USD } from "../lib/plan";
import { LOCALE_ENGLISH_NAMES, LOCALES } from "../lib/i18n/config";

const doc = llmsTxt();

// ── the numbers ────────────────────────────────────────────────────────────

test("every plan's price is the price the checkout charges", () => {
  for (const [plan, usd] of Object.entries(PRICE_USD)) {
    const amount = Number.isInteger(usd) ? String(usd) : usd.toFixed(2);
    assert.ok(
      doc.includes(`$${amount} / month`),
      `llms.txt does not state the ${plan} price ($${amount}) — it is generated from ` +
        `PRICE_USD, so this failing means the generator stopped reading it`,
    );
  }
});

test("no price appears that isn't a real one", () => {
  // The discrimination guard for the test above: including three correct
  // numbers is not the same as including only correct numbers, and the way
  // this file goes wrong is a hand-written price surviving next to the
  // generated ones.
  const stated = [...doc.matchAll(/\$(\d+(?:\.\d{2})?)\s*\/\s*month/g)].map((m) => m[1]);
  const real = new Set(
    Object.values(PRICE_USD).map((usd) => (Number.isInteger(usd) ? String(usd) : usd.toFixed(2))),
  );
  assert.ok(stated.length > 0, "llms.txt names no monthly price at all");
  for (const price of stated) {
    assert.ok(real.has(price), `llms.txt states $${price} / month, which is not a plan price`);
  }
});

test("each quota is stated as the plan tables define it", () => {
  // Free's pack quota and Max's recap count are the two an assistant is most
  // often asked for ("is there a free tier?", "what do I get for the top
  // plan?"), and both are finite numbers that would read as plausible if wrong.
  // Number and noun together, not the number alone: three of these four are
  // small integers, and a bare `3` matches somewhere in a document this size
  // whatever the pack quota happens to be.
  assert.ok(
    doc.includes(`${PLAN_PACK_QUOTA.free} study packs a month`),
    "free pack quota missing",
  );
  assert.ok(
    doc.includes(`${PLAN_SOLVE_QUOTA.free} photo problem solves a month`),
    "free solve quota missing",
  );
  assert.ok(
    doc.includes(`${PLAN_SOLVE_QUOTA.pro} photo problem solves a month`),
    "pro solve quota missing",
  );
  assert.ok(
    doc.includes(`${PLAN_PODCAST_QUOTA.max} audio recaps a month`),
    "max recap quota missing",
  );
});

test("an unlimited quota is called unlimited, not given a number", () => {
  // `Infinity` reaching a template is how "Infinity a month" ships.
  assert.ok(!/Infinity/.test(doc), "llms.txt leaked an Infinity into its prose");
  assert.ok(doc.includes("unlimited study packs"), "unlimited packs not stated as unlimited");
});

// ── the claims ─────────────────────────────────────────────────────────────

test("the file does not sell a free trial", () => {
  // The owner removed the trial from both paid plans and older write-ups of
  // this app still describe one. This file exists partly to correct that, so
  // it must not be the thing reintroducing it — and it states the absence
  // explicitly, which is a different string from selling one.
  assert.ok(
    /no free trial/i.test(doc),
    "llms.txt should state outright that there is no free trial — it is the most " +
      "common wrong fact repeated about this product",
  );
  assert.ok(
    !/\b\d+[- ]day (free )?trial\b/i.test(doc),
    "llms.txt offers a trial that does not exist",
  );
});

test("the share-link claim is the one the share route keeps", () => {
  // This line said a share link "opens a pack without an account" for as long
  // as the route answered a signed-out reader with a sign-in wall. It is true
  // now because app/api/share hands that reader the cards, and only the cards:
  // so the claim names the cards, says saving asks for an account, and is held
  // to the route's signed-out answer rather than to anyone's memory of it.
  const line = doc.split("\n").find((l) => /share link/i.test(l));
  assert.ok(line, "llms.txt no longer describes share links");
  assert.match(line, /flashcards[^.;]*without an account/, "the share line overstates or drops what opens signed out");
  assert.match(line, /saving a copy[^.]*free/i, "the share line hides that saving takes an account");
  const route = readFileSync(join(import.meta.dirname, "..", "app/api/share/[share_id]/route.ts"), "utf8");
  assert.match(
    route,
    /NextResponse\.json\(\{ pack: \{ id, title, flashcards \}, signedIn: false \}\)/,
    "app/api/share stopped giving a signed-out reader the cards — llms.txt now claims something false",
  );
});

test("the summary names whoever else grades recall on meaning", () => {
  // It called recall grading Stydra's "distinguishing feature" while
  // /vs/quizlet, from Quizlet's own help centre, said Write and Learn grade a
  // typed answer on its meaning too. The summary is the line a model quotes, so
  // it is held to the matrix in lib/comparison.ts rather than to the page.
  const summary = doc.split("\n").find((l) => l.startsWith("> "));
  assert.ok(summary, "llms.txt lost its summary line");
  const also = RIVALS.filter((r) => rivalHas(r, "recall"));
  if (also.length > 0) {
    assert.doesNotMatch(summary, /\b(?:distinguishing|unique)\b/i, "the summary calls recall grading Stydra's own while a rival has it");
  }
  for (const r of also) {
    const name = r.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    assert.match(summary, new RegExp(String.raw`\b${name}\b[^.]*\bmeaning\b`), `the summary leaves out that ${r.name} grades on meaning too`);
  }
});

test("the limits section is present", () => {
  // Not decoration: it is the half of the file that lets an assistant route a
  // student this app does not suit somewhere else. Deleting it is a plausible
  // edit for someone tidying marketing copy, and it would be invisible.
  assert.ok(doc.includes("## What it is not"), "llms.txt lost its limitations section");
  assert.ok(
    doc.split("## What it is not")[1].trim().startsWith("- "),
    "the limitations section is empty",
  );
});

// ── the links ──────────────────────────────────────────────────────────────

test("every submitted page is listed, at the URL the sitemap submits", () => {
  for (const page of PUBLIC_PAGES) {
    assert.ok(
      doc.includes(canonicalUrl(page.path)),
      `llms.txt omits ${page.path}, which the sitemap submits — an assistant can only ` +
        `cite pages it is told exist`,
    );
  }
});

test("a public page with no description fails the build rather than going unlisted", () => {
  // The exhaustiveness throw in `pageLines` is the mechanism that keeps the
  // test above true for pages added later. Without it, a new page is simply
  // absent and nothing says so.
  const path = "/a-page-with-no-note";
  const original = [...PUBLIC_PAGES];
  const mutable = PUBLIC_PAGES as unknown as { path: string }[];
  mutable.push({ path });
  try {
    assert.throws(() => llmsTxt(), new RegExp(path), "a page with no PAGE_NOTES entry was skipped");
  } finally {
    mutable.length = 0;
    mutable.push(...(original as unknown as { path: string }[]));
  }
});

test("no URL in the file points anywhere but this origin", () => {
  for (const url of doc.match(/https?:\/\/[^\s)]+/g) ?? []) {
    assert.ok(
      url.startsWith(SITE_ORIGIN),
      `llms.txt links to ${url} — this file is a statement about our own pages`,
    );
  }
});

// ── the interface ──────────────────────────────────────────────────────────

test("every locale the app is translated into is named", () => {
  // The reason this file names them at all is that the translations are
  // invisible to a crawler: the locale switch is client-side, so nothing in
  // the served HTML says the app speaks ten languages. A locale added to
  // LOCALES has to reach this sentence or that stays true of the new one.
  for (const locale of LOCALES) {
    assert.ok(
      doc.includes(LOCALE_ENGLISH_NAMES[locale]),
      `llms.txt does not name ${LOCALE_ENGLISH_NAMES[locale]} among the interface languages`,
    );
  }
});
