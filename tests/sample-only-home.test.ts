/**
 * The rule: on the signed-in home, the ready-made sample is a pack the student
 * can open and not a pack they made. Every part of the screen that asks "has
 * this student started" counts packs without it; the one link that asks "is
 * there anything here to open" counts it.
 *
 * components/DemoPackOffer writes the sample as an ordinary `packs` row under
 * the student's own id, and the home counted every owned row. So an account
 * holding nothing but our photosynthesis deck got the home of somebody who had
 * built a pack: the Free-plan banner, the way-back strip at full height above
 * the hero, "All clear" where "Build your first study pack" should be, and
 * "+ New pack" where "Create your first pack" should be. Account 9cf8 — the
 * first paid signup to study — rated 15 of the sample's 16 cards, left /upload
 * without building anything, and came home to that.
 *
 * `ownPackCount` answers the first question; `libraryCount` is the second, and
 * nothing but "Browse packs" reads it. A read that failed answers `null` to
 * both, never 0.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { guardsAt, src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { ownPackCount } from "../lib/own-pack-count";
import { SAMPLE_PACK_TITLES } from "../lib/demo-packs/titles";

const HOME = "app/signed-in-home.tsx";
const SAMPLE = SAMPLE_PACK_TITLES.en;
const NONE = new Set<number>();

// ── the helper ─────────────────────────────────────────────────────────────

test("a library holding only the sample holds no pack the student made", () => {
  assert.equal(SAMPLE, "Photosynthesis (sample pack)");
  assert.equal(ownPackCount([{ id: 1, title: SAMPLE }], NONE), 0,
    "the sample was counted as the student's first pack");
});

test("the sample beside a pack of their own counts as one", () => {
  const rows = [{ id: 2, title: "Cell biology — mitosis" }, { id: 1, title: SAMPLE }];
  assert.equal(ownPackCount(rows, NONE), 1, "the sample was counted beside the pack they made");
});

test("every locale's sample is the sample", () => {
  // The row keeps the title it was inserted under, in the language the student
  // had then — a student who switched to English still holds `La fotosíntesis`.
  const rows = Object.values(SAMPLE_PACK_TITLES).map((title, i) => ({ id: i + 1, title }));
  assert.equal(ownPackCount(rows, NONE), 0, "a sample in some locale was counted as the student's own");
});

test("a renamed sample is a pack of their own", () => {
  // The title is the only mark the row keeps — lib/demo-packs/titles.ts — so a
  // sample the student renamed reads as theirs. Exact match, not a substring.
  assert.equal(ownPackCount([{ id: 1, title: "Photosynthesis — my notes" }], NONE), 1);
  assert.equal(ownPackCount([{ id: 1, title: `${SAMPLE} ` }], NONE), 1, "the sample is matched loosely");
  assert.equal(ownPackCount([{ id: 1, title: null }], NONE), 1, "an untitled pack stopped counting");
});

test("a pack somebody shared never counts, sample or not", () => {
  const rows = [{ id: 7, title: "Organic chemistry" }, { id: 8, title: SAMPLE }, { id: 9, title: "Mine" }];
  assert.equal(ownPackCount(rows, new Set([7, 8])), 1, "a shared pack was counted as one the student made");
  assert.equal(ownPackCount(rows.slice(0, 1), new Set([7])), 0, "a shared pack was counted as one the student made");
});

test("a library nobody managed to read is unknown, not empty", () => {
  // 0 is "Build your first study pack" said to a student who may own forty.
  assert.equal(ownPackCount(null, NONE), null, "a failed read became a count");
  assert.notEqual(ownPackCount(null, NONE), 0, "a failed read became zero packs");
  assert.equal(ownPackCount([], NONE), 0, "a library read whole and found empty is not unknown");
});

// ── the page ───────────────────────────────────────────────────────────────

const S = withoutComments(src(HOME));

test("the home counts packs the student made with the helper, and keeps a failed read null", () => {
  assert.match(S, /import \{ ownPackCount \} from "@\/lib\/own-pack-count";/);
  // The `null` is visible here on purpose: `libraryWhole` is what knows the
  // read landed, and tests/counts-from-a-read.test.ts looks for it at the call.
  assert.match(S, /setPacksCount\(ownPackCount\(libraryWhole \? packsRes\.rows : null, packsRes\.sharedIds\)\);/,
    "packsCount is not the helper's answer over the whole read, or a failed read reaches it as something other than null");
  assert.match(S, /setLibraryCount\(libraryWhole \? packs\.length : null\);/,
    "libraryCount is not every owned pack, or a failed read reaches it as something other than null");
  assert.match(S, /const packs = packsRes\.rows\.filter\(\(p\) => !packsRes\.sharedIds\.has\(p\.id\)\);/);
});

test("the Free-plan banner waits for a pack the student made", () => {
  const decl = /const sellsPlan = ([^;]*);/.exec(S);
  assert.ok(decl, "sellsPlan is not declared where it was");
  assert.match(decl[1], /\bpacksCount !== null && packsCount > 0\b/, `sellsPlan: ${decl[1]}`);
  assert.doesNotMatch(decl[1], /\blibraryCount\b/, "the sample sells the plan again");
});

test("the way-back strip moves under the hero for a student holding only the sample", () => {
  assert.match(S, /const hintSlot = returnHintSlot\(packsCount, loadFailed\);/,
    "the strip's slot is decided by something other than the packs the student made");
  assert.doesNotMatch(S, /returnHintSlot\(libraryCount\b/);
});

test("the first-pack hero and its button are for a student who made nothing", () => {
  for (const key of ["home.firstPackHeading", "home.firstPackSub", "home.createFirstPack"]) {
    const at = S.indexOf(`t("${key}")`);
    assert.ok(at >= 0, `${key} is gone from the home`);
    const guard = (guardsAt(S, at)[0] ?? "").trim();
    assert.match(guard, /\bpacksCount === 0\b/, `${key} is not behind the student's own count: ${guard}`);
    assert.doesNotMatch(guard, /\blibraryCount\b/, `${key} counts the sample again: ${guard}`);
  }
});

test("the heading and the button agree when the only pack is the sample", () => {
  // A student with a streak and nothing but the sample gets "Study anyway" on
  // it. Before the sample that student could not exist — no pack, no
  // `newestPack`, no streak to keep — so the heading checked for zero packs
  // first. Now it checks the streak first, the same order as the buttons.
  for (const [streakKey, firstKey] of [
    ["home.keepStreakHeading", "home.firstPackHeading"],
    ["home.keepStreakSub", "home.firstPackSub"],
  ]) {
    const streakAt = S.indexOf(`t("${streakKey}"`);
    const firstAt = S.indexOf(`t("${firstKey}")`);
    assert.ok(streakAt >= 0 && firstAt >= 0);
    assert.ok(streakAt < firstAt, `${firstKey} is said before the streak it would contradict`);
  }
  assert.match(S, /packsCount === 0 && !lapsedPack\s*\?\s*t\("home\.firstPackHeading"\)/,
    "a lapsed sample-only student is told to build a pack above a button saying to study one");
});

test("the upgrade nudge and the rail count packs the student made", () => {
  const at = S.indexOf("<UpgradeNudge");
  assert.ok(at >= 0, "the nudge is gone from the home");
  assert.match(S.slice(at, S.indexOf("/>", at)), /\bpacksCount=\{packsCount\}/,
    "the nudge is told a count that includes the sample");
  assert.match((guardsAt(S, at)[0] ?? "").trim(), /^plan && packsCount !== null &&/);
  assert.match(S, /\[packsCount === null \? "—" : formatNumber\(locale, packsCount\), t\("home\.packsBuilt"\)\]/,
    "\"packs built\" counts something other than the packs the student built");
});

test("\"Browse packs\" is the one thing that counts the sample", () => {
  const at = S.indexOf('t("home.browsePacks")');
  assert.ok(at >= 0, "Browse packs is gone from the home");
  const guard = (guardsAt(S, at)[0] ?? "").trim();
  assert.ok(guard.startsWith("(libraryCount === null || libraryCount > 0 || loadFailed) && ("),
    `a student holding only the sample lost the way back to it: ${guard}`);

  // Every read of `libraryCount` is that guard. The declaration and the setter
  // aside, a second reader is a second question answered with the sample in.
  const span = S.indexOf("(libraryCount === null || libraryCount > 0 || loadFailed)");
  const reads = [...S.matchAll(/\blibraryCount\b/g)].map((m) => m.index)
    .filter((i) => !/const \[\s*$/.test(S.slice(Math.max(0, i - 20), i)));
  assert.deepEqual(reads, [span + 1, span + "(libraryCount === null || ".length],
    "libraryCount is read somewhere other than the Browse packs link");
});
