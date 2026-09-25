/**
 * The rule: on the signed-in home, the way-back strip — `<BrowserHint
 * variant="return" />` — is drawn under the hero for an account whose library
 * was read whole and came back empty, and for any account on a day with cards
 * due; at the top of the page for everyone else. Always in exactly one of the
 * two places.
 *
 * In Instagram's browser at 390×844, where 77% of paid traffic arrives, the
 * strip at the top of a zero-pack account's home started at y103 and took 331px
 * of the 844 — about 39% of the first screen — above "Build your first study
 * pack", the one thing that screen is for. The strip is about getting back to
 * work already done, and there is none yet. It stays on the page, one card
 * lower; for a pack owner, and for a library nobody managed to read, nothing
 * moves — until the day cards are due. Then the hero's Start review is what
 * the student came back for, and the whole strip at the top, with the
 * Free-plan banner under it, put that button at y820–859 of the same 844px
 * view at 390 and y1041 at 320: below the fold on the day-2 visit.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { guardsAt, src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { returnHintSlot } from "../lib/return-hint-slot";

const HOME = "app/signed-in-home.tsx";

// ── the helper ─────────────────────────────────────────────────────────────

test("a library read whole and found empty gets the strip under the hero", () => {
  assert.equal(returnHintSlot(0, false, 0), "belowHero",
    "a new account's first screen still opens on a third of a page about browsers");
  // The sample's cards are due to a sample-only library from the first day.
  assert.equal(returnHintSlot(0, false, 16), "belowHero", "the sample's due cards moved the strip back up");
});

test("an account that owns a pack keeps the strip at the top on a day with nothing due", () => {
  // The students the strip was written for: a session in Instagram's cookie
  // jar, and a library there worth coming back to.
  for (const packs of [1, 2, 3, 40, 1000]) {
    assert.equal(returnHintSlot(packs, false, 0), "top", `${packs} packs and the way back moved down the page`);
    assert.equal(returnHintSlot(packs, true, 0), "top", `${packs} packs and a failed read moved the way back`);
  }
});

test("a day with cards due gets the strip under the hero, whatever the library holds", () => {
  // "N cards due" and Start review are the hero then, and the reason for the
  // visit. The strip over them pushed the button's bottom edge to y859 of an
  // 844px Instagram view at 390 — a returning student opened a home with no
  // way to study on it. An unread library too: the hero still says the cards
  // are due, and still has only the one button to press.
  for (const packs of [0, 1, 3, 40, null]) {
    for (const due of [1, 16, 200]) {
      assert.equal(returnHintSlot(packs, false, due), "belowHero",
        `${packs} packs, ${due} due, and the way back still sits over Start review`);
    }
  }
});

test("a library nobody managed to read keeps the strip at the top", () => {
  // `null` is not "no packs". It is the account whose wifi dropped, which is
  // as likely to own forty packs as none, and the page renders nothing before
  // its first read settles — so there is no earlier position to jump from.
  assert.equal(returnHintSlot(null, false, 0), "top", "an unread library was treated as an empty one");
  assert.equal(returnHintSlot(null, true, 0), "top", "an unread library was treated as an empty one");
});

test("a failed read keeps the strip at the top even when the pack count read zero", () => {
  // The library can come back whole and empty while another read on the same
  // screen fails. The hero is then the failure notice, not the first-pack
  // offer the strip steps aside for, and the numbers around it are not this
  // student's.
  assert.equal(returnHintSlot(0, true, 0), "top", "a screen admitting it could not read still moved the strip");
  // And a due count, which came from the same reads, moves nothing either.
  for (const packs of [0, 5, null]) {
    assert.equal(returnHintSlot(packs, true, 12), "top", "a due count from a failed read moved the strip");
  }
});

// ── the page ───────────────────────────────────────────────────────────────

/** Every `<BrowserHint` in the home, by position. */
function sites(s: string): number[] {
  const out: number[] = [];
  for (let at = s.indexOf("<BrowserHint"); at >= 0; at = s.indexOf("<BrowserHint", at + 1)) out.push(at);
  return out;
}

test("the home draws the strip at exactly two sites, each behind its own answer", () => {
  const s = withoutComments(src(HOME));
  assert.match(s, /import \{ returnHintSlot \} from "@\/lib\/return-hint-slot";/);
  assert.match(s, /const hintSlot = returnHintSlot\(packsCount, loadFailed, dueCount\);/,
    "the home no longer asks the helper, or asks it about something other than its own read");

  const found = sites(s);
  assert.equal(found.length, 2, `expected the strip at two sites, found ${found.length}`);
  for (const at of found) {
    const hint = tag(s, at);
    assert.match(hint, /\bvariant="return"/, `a site draws a different strip: ${hint}`);
    assert.doesNotMatch(hint, /\bembedded\b/, `a site changed the strip's frame: ${hint}`);
  }

  // The innermost condition over each site is the helper's answer and nothing
  // else. Unconditional, both draw it for a zero-pack account in Instagram;
  // behind the same answer, both draw it or neither does.
  const [top, below] = found.map((at) => (guardsAt(s, at)[0] ?? "").trim());
  assert.equal(top, 'hintSlot === "top" &&', `the top site is not gated on the slot: ${top || "(nothing)"}`);
  assert.equal(below, 'hintSlot === "belowHero" &&', `the hero site is not gated on the slot: ${below || "(nothing)"}`);
});

/**
 * Just past the `</div>` closing the `<div` at `open`. Counts divs and nothing
 * else, which is what the hero is built from at every level.
 */
function divEnd(s: string, open: number): number {
  let depth = 0;
  const re = /<div\b|<\/div>/g;
  re.lastIndex = open;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    if (m[0] === "</div>") {
      if (--depth === 0) return m.index + m[0].length;
    } else if (!tag(s, m.index).endsWith("/>")) depth++;
  }
  return s.length;
}

/**
 * The source from `from` to `to`, less the `{ }` a stripped JSX comment leaves
 * behind — which draws nothing, so it is not something sitting in between.
 */
const between = (s: string, from: number, to: number) => s.slice(from, to).replace(/\{\s*\}/g, "").trim();

test("the top site opens the page, and the other sits straight under the hero", () => {
  const s = withoutComments(src(HOME));
  const [top, below] = sites(s);

  const main = s.indexOf("<main");
  assert.ok(main >= 0, `${HOME} has no <main>`);
  assert.equal(between(s, main + tag(s, main).length, top), '{hintSlot === "top" &&',
    "something now sits above the strip at the top of <main>");

  // Nothing between the hero's closing tag and the strip: not inside the hero,
  // and not under the newest-pack card or the quick actions, which on a phone
  // is most of a screen further down.
  const HERO = '<div className="rounded-xl p-6 sm:p-8"';
  const hero = s.indexOf(HERO);
  assert.ok(hero >= 0, `${HOME} no longer draws the hero as ${HERO}`);
  assert.equal(s.indexOf(HERO, hero + 1), -1, `${HERO} appears twice in ${HOME}`);
  assert.ok(s.slice(hero, below).includes('t("home.createFirstPack")'),
    "the hero no longer holds the first-pack CTA, so this is measuring from the wrong card");
  assert.equal(between(s, divEnd(s, hero), below), '{hintSlot === "belowHero" &&',
    "the second site is inside the hero, or something else sits between the hero and the strip");
});
