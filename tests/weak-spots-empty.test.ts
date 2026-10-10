/**
 * An empty weak-spots list pointed an account with no pack at Daily Review.
 *
 * Daily Review has nothing to deal for that account and offers the dashboard;
 * the dashboard's quick action leads back to weak spots. Three screens, each
 * pointing at the next, and none at /upload, where a first pack is made.
 *
 * The page already read the pack list and kept nothing of its length.
 * `weakSpotsDoor` (lib/weak-spots-empty.ts) now says where the bright button
 * leads, and the panel draws that door.
 *
 * There is no DOM in this suite, so the helper is run and the wiring is read.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { weakSpotsDoor, weakSpotsEmpty } from "../lib/weak-spots-empty";
import { LOCALES, type Locale } from "../lib/i18n/config";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

import en, { type Dictionary } from "../lib/i18n/dictionaries/en";
import de from "../lib/i18n/dictionaries/de";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import hi from "../lib/i18n/dictionaries/hi";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import pt from "../lib/i18n/dictionaries/pt";
import si from "../lib/i18n/dictionaries/si";
import zh from "../lib/i18n/dictionaries/zh";

const DICTS: Record<Locale, Dictionary> = { en, de, es, fr, hi, ja, ko, pt, si, zh };

test("no packs: the door is the one that makes a pack", () => {
  assert.equal(weakSpotsDoor({ failed: false, packs: 0 }), "upload");
});

test("packs and nothing rated: the door is still Daily Review", () => {
  assert.equal(weakSpotsDoor({ failed: false, packs: 1 }), "review");
  assert.equal(weakSpotsDoor({ failed: false, packs: 34 }), "review");
});

test("a failed read offers neither door, whatever arrived", () => {
  // No rows from a read that failed is not an account with no packs.
  assert.equal(weakSpotsDoor({ failed: true, packs: 0 }), null);
  assert.equal(weakSpotsDoor({ failed: true, packs: 3 }), null);
  assert.equal(weakSpotsDoor({ failed: true, packs: null }), null);
});

test("packs that were never read are not zero packs", () => {
  // A signed-out visit ends the load before the pack read: the gate takes
  // over, and until it does the panel keeps the door it has always had.
  assert.equal(weakSpotsDoor({ failed: false, packs: null }), "review");
});

test("the sentence above the door is unchanged: no packs still reads as new", () => {
  assert.equal(weakSpotsEmpty({ failed: false, rated: false }), "new");
  assert.equal(weakSpotsEmpty({ failed: false, rated: true }), "cleared");
});

const page = withoutComments(src("app/weak-spots/page.tsx"));
const panel = page.slice(page.indexOf("const emptyState = ("), page.indexOf("const journalBanner = ("));

test("the page counts the packs it read and asks the helper with the load's state", () => {
  assert.match(page, /const packs = packsRes\.rows as Pack\[\];/);
  assert.match(page, /setPackCount\(packs\.length\)/);
  assert.match(page, /useState<number \| null>\(null\)/);
  assert.match(page, /const door = weakSpotsDoor\(\{ failed: loadFailed, packs: packCount \}\)/);
  // The count is set after the failure flag, from the same read.
  assert.ok(page.indexOf("setLoadFailed(!!packsRes.error") < page.indexOf("setPackCount(packs.length)"));
});

test("the empty panel has one bright button, and with no packs it goes to /upload", () => {
  assert.ok(panel.length > 0, "the empty panel is where it was");
  const upload = panel.match(/door === "upload" \? \(\s*<Link href="\/upload" className="btn-glow[^"]*"\s*>\{t\("quiz\.noPacksCta"\)\}<\/Link>\s*\) : \(\s*<Link href="\/review" className="btn-glow[^"]*"\s*>\{t\("weakSpots\.goToReview"\)\}<\/Link>\s*\)/);
  assert.ok(upload, "the glow is /upload for the upload door and /review otherwise");
  assert.equal(panel.match(/href="\/upload"/g)?.length, 1);
  assert.equal(panel.match(/href="\/review"/g)?.length, 1);
  // The way out and the sentence stay.
  assert.match(panel, /<Link href="\/dashboard" className="btn-ghost[^"]*"\s*>\{t\("weakSpots\.backToDashboard"\)\}<\/Link>/);
  assert.match(panel, /t\(cleared \? "weakSpots\.clearedSub" : "weakSpots\.noWeakSpotsSub"\)/);
});

test("all three buttons in the panel keep a 44 px floor", () => {
  const links = panel.match(/<Link href="[^"]+" className="[^"]*"/g) ?? [];
  assert.equal(links.length, 3);
  for (const link of links) assert.match(link, /\bmin-h-11\b/, link);
});

test("a failed load still draws the could-not-load screen in place of the panel", () => {
  assert.match(page, /empty=\{loadFailed \? <LoadFailed onRetry=\{retry\} \/> : emptyState\}/);
});

test("the button's words exist in every language and are not the Daily Review words", () => {
  for (const locale of LOCALES) {
    const d = DICTS[locale];
    assert.ok(d.quiz.noPacksCta.trim().length > 0, locale);
    assert.notEqual(d.quiz.noPacksCta, d.weakSpots.goToReview, locale);
    assert.doesNotMatch(d.quiz.noPacksCta, /\{/, locale);
  }
});
