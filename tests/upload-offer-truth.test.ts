/**
 * /upload's Pro offer says "Pro would have made 25 cards from these notes" only
 * about a deck that was actually cut.
 *
 * It said it under every free pack after the account's first: under six cards
 * from thin notes, which Pro would have made the same six of, and under a topic
 * pack, which has no notes. A false purchase claim beside a buy link is a
 * refund. The rule is the pack page's `ProOffer` (`capped`): exactly the free
 * number of studyable cards, built from notes.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { claimsCutCards } from "../lib/upload-offer-truth";
import { PLAN_CARDS } from "../lib/plan";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

test("the cut is claimed only for a notes pack stopped at the free ceiling", () => {
  assert.equal(PLAN_CARDS.free, 10, "the free ceiling moved; the cases below are written for 10");
  assert.equal(claimsCutCards({ studyable: 10, fromTopic: false }), true, "ten cards from notes is the deck the generator stopped");
  assert.equal(claimsCutCards({ studyable: 6, fromTopic: false }), false, "six cards from thin notes were never cut");
  assert.equal(claimsCutCards({ studyable: 9, fromTopic: false }), false, "nine studyable cards is not the ceiling");
  assert.equal(claimsCutCards({ studyable: 0, fromTopic: false }), false);
  assert.equal(claimsCutCards({ studyable: 10, fromTopic: true }), false, "a topic pack has no notes for Pro to have read");
  assert.equal(claimsCutCards({ studyable: 6, fromTopic: true }), false);
  // Over the ceiling is the reverse-trial pack, built at Pro size: nothing cut.
  assert.equal(claimsCutCards({ studyable: PLAN_CARDS.pro, fromTopic: false }), false, "a Pro-size deck is told Pro would have made it");
  assert.equal(claimsCutCards({ studyable: PLAN_CARDS.free + 1, fromTopic: false }), false);
});

test("/upload draws the claim through the rule and keeps the buy link either way", () => {
  const page = withoutComments(src("app/upload/page.tsx"));
  assert.match(page, /import \{ claimsCutCards \} from "@\/lib\/upload-offer-truth";/, "/upload does not use the rule");
  assert.match(page,
    /const claimsCut = claimsCutCards\(\{ studyable: flashcards\.filter\(isStudyable\)\.length, fromTopic: runIsTopic \}\);/,
    "/upload asks the rule about something other than the deck on screen");

  // The sentence appears once, behind the rule, with a true sentence otherwise.
  const uses = [...page.matchAll(/t\("upload\.proWouldMake"/g)];
  assert.equal(uses.length, 1, `upload.proWouldMake is drawn ${uses.length} times`);
  assert.match(page, /\{claimsCut \? t\("upload\.proWouldMake", \{ count: PLAN_CARDS\.pro \}\) : t\("home\.planBannerSub"\)\}/,
    "the cut-cards sentence is not behind claimsCut, or the other branch drops the lead");

  // The monthly link is still under it, unconditionally inside the offer.
  const at = page.indexOf('t("upload.proWouldMake"');
  const offerOpen = page.lastIndexOf("{offersUpgrade && !firstFreePack && (", at);
  assert.ok(offerOpen >= 0, "the claim left the offer block");
  const link = page.indexOf('<CheckoutLink plan="pro"', at);
  assert.ok(link > at && page.slice(at, link).indexOf("&&") === -1, "the buy link is now behind a condition of its own");

  // A pack put back after a reload carries whether it was a topic pack to the
  // screen as well as to the ref, or the claim would read the last run's answer.
  assert.match(page, /builtFromTopic\.current = pack\.fromTopic;\s*setRunIsTopic\(pack\.fromTopic\);/,
    "a restored pack does not tell the screen whether it came from a topic");
  // And the impression is unchanged: still every offer that draws a price.
  assert.match(page, /useFunnelOnce\("upgrade_shown", offersUpgrade && !firstFreePack, \{/);
});

test("the neutral lead claims nothing about this deck and takes no number", async () => {
  for (const locale of (await import("../lib/i18n/config")).LOCALES) {
    const home = ((await import(`../lib/i18n/dictionaries/${locale}`)).default as Record<string, Record<string, unknown>>).home;
    const s = home.planBannerSub;
    assert.equal(typeof s, "string", `${locale}: home.planBannerSub is missing`);
    assert.doesNotMatch(s as string, /\{\w+\}|\d/, `${locale}: the lead under any free pack carries a number: ${s}`);
  }
});
