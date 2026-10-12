/**
 * The rule: on the signed-in home, the ready-made sample is a pack the student
 * can open and not a pack they made. Every part of the screen that asks "has
 * this student started" counts packs without it; the one link that asks "is
 * there anything here to open" counts it.
 *
 * components/DemoPackOffer writes the sample as an ordinary `packs` row under
 * the student's own id, and the home counted every owned row. So an account
 * holding nothing but our photosynthesis deck got the home of somebody who had
 * built a pack. Account 9cf8 — the first paid signup to study — rated 15 of
 * the sample's 16 cards, left /upload without building anything, and came
 * home to the one card it had not rated: "Start review" as the bright button,
 * which was right, and around it the crown banner, the way-back strip taking
 * 331px at the top, "packs built 1", and "+ New pack" as the second button.
 *
 * `ownPackCount` answers the first question; `libraryCount` is the second, and
 * nothing but "Browse packs" reads it. A read that failed answers `null` to
 * both, never 0. /dashboard's upgrade nudge asks the first question too, and
 * the bottom nav's crown asks it with a read of its own — tests/owns-pack.test.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { guardsAt, src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { ownPackCount } from "../lib/own-pack-count";
import { homeHeroSub } from "../lib/home-hero-sub";
import { SAMPLE_PACK_TITLES } from "../lib/demo-packs/titles";

const HOME = "app/signed-in-home.tsx";
const DASH = "app/dashboard/page.tsx";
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
  assert.match(S, /const hintSlot = returnHintSlot\(packsCount, loadFailed, dueCount\);/,
    "the strip's slot is decided by something other than the packs the student made");
  assert.doesNotMatch(S, /returnHintSlot\(libraryCount\b/);
});

test("the first-pack hero and its button are for a student who made nothing", () => {
  for (const key of ["home.firstPackHeading", "home.createFirstPack"]) {
    const sites = [...S.matchAll(new RegExp(`t\\("${key.replace(".", "\\.")}"\\)`, "g"))].map((m) => m.index);
    assert.ok(sites.length > 0, `${key} is gone from the home`);
    for (const at of sites) {
      const guard = (guardsAt(S, at)[0] ?? "").trim();
      assert.match(guard, /\bpacksCount === 0\b/, `${key} is not behind the student's own count: ${guard}`);
      assert.doesNotMatch(guard, /\blibraryCount\b/, `${key} counts the sample again: ${guard}`);
    }
  }
  // The sentence under the heading is chosen in lib/home-hero-sub.ts since
  // w49. It is handed the student's own count and nothing about the library,
  // and it says "first pack" for a count of exactly zero.
  const call = S.match(/const heroSub = homeHeroSub\(\{([\s\S]*?)\}\);/);
  assert.ok(call, "the home no longer asks lib/home-hero-sub.ts for its sentence");
  assert.match(call[1], /\bpacksCount,/, "the sentence is not chosen on the student's own count");
  assert.doesNotMatch(call[1], /\blibraryCount\b/, "home.firstPackSub counts the sample again");
  const nothingDue = { dueCount: 0, streak: 0, studiedToday: false, heldYesterday: false, atRiskStreak: null, hasLapsedPack: false, studiedDays: 0 };
  assert.equal(homeHeroSub({ ...nothingDue, packsCount: 0 }).key, "home.firstPackSub");
  for (const packsCount of [null, 1, 8]) {
    assert.notEqual(homeHeroSub({ ...nothingDue, packsCount }).key, "home.firstPackSub", `first-pack words at a count of ${packsCount}`);
  }
});

/**
 * The hero's row of buttons, one arm of it: from the start of `from` to the
 * start of `to`, both of them searched for after the row opens.
 */
function buttonArm(from: string, to: string): string {
  const row = S.indexOf('<div className="mt-6 flex flex-wrap gap-3">');
  assert.ok(row >= 0, "the hero's row of buttons is gone");
  const start = S.indexOf(from, row);
  assert.ok(start >= 0, `the row no longer has ${from}`);
  const end = S.indexOf(to, start + from.length);
  assert.ok(end >= 0, `the row no longer has ${to} after ${from}`);
  return S.slice(start, end);
}

/** The label of the ghost button to /upload in `arm`: what sits between its tag and `</Link>`. */
function ghostUploadLabel(arm: string): string {
  const tag = /<Link href="\/upload" className="btn-ghost[^"]*">/.exec(arm);
  assert.ok(tag, `no second button to /upload in: ${arm.slice(0, 120)}`);
  const from = tag.index + tag[0].length;
  return arm.slice(from, arm.indexOf("</Link>", from)).trim();
}

const SECOND_BUTTON = '{packsCount === 0 && !loadFailed ? t("home.createFirstPack") : t("home.newPackPlus")}';

test("beside \"Start review\", a student who has built nothing is offered their first pack", () => {
  // The review queue counts cards never seen as due, so a sample-only library
  // is almost always in this arm — 9cf8 was, with one card left. Studying
  // stays the bright button; the second one is "+ New pack" only to somebody
  // who has made one, and a failed read, which cannot tell, keeps it.
  const arm = buttonArm("{dueCount > 0 ? (", ") : atRiskStreak !== null && newestPack ? (");
  assert.match(arm, /<Link href="\/review" className="btn-glow[^"]*">\s*\{t\("home\.startReview"\)\}/,
    "\"Start review\" is no longer the bright button");
  assert.equal(ghostUploadLabel(arm), SECOND_BUTTON,
    "the second button beside \"Start review\" says \"+ New pack\" to a student whose only pack is the sample");
  assert.doesNotMatch(arm, /btn-glow[^"]*">\s*\{packsCount/, "the first-pack wording took the bright button from studying");
});

test("beside \"Study anyway\", the same rule, and the streak's own row has no second button", () => {
  // A sample-only student whose streak broke yesterday is handed "Study anyway"
  // on the sample; the button beside it is the same question as above.
  const lapsed = buttonArm(") : lapsedPack ? (", ") : quizPackId !== null ? (");
  assert.match(lapsed, /btn-glow[\s\S]*\{t\("home\.keepStreakCta"\)\}/);
  assert.equal(ghostUploadLabel(lapsed), SECOND_BUTTON,
    "the second button beside \"Study anyway\" says \"+ New pack\" to a student whose only pack is the sample");
  // The at-risk streak's row is one button, so there is nothing there to say
  // "+ New pack" to anybody.
  const atRisk = buttonArm(") : atRiskStreak !== null && newestPack ? (", ") : lapsedPack ? (");
  assert.doesNotMatch(atRisk, /home\.newPackPlus|href="\/upload"/, "the streak's row grew an upload button");
  // Each "+ New pack" on the home has a "Create your first pack" in its place
  // for the student who has built nothing: the two arms above, and the
  // all-clear row's own pair.
  //
  // PREMISE CHANGED (w56): the quiz row says "+ New pack" twice more, once
  // bright and once quiet, and asks nobody what they built — it is only drawn
  // for `quizPackId`, which is null until the student owns a pack with cards
  // (tests/home-after-review.test.ts runs that for the sample-only student).
  const count = (key: string) => S.split(`t("${key}")`).length - 1;
  const quizRow = buttonArm(") : quizPackId !== null ? (", "{packsCount === 0 && !loadFailed ? (");
  const inQuizRow = quizRow.split('t("home.newPackPlus")').length - 1;
  assert.equal(inQuizRow, 2, "the quiz row's two orders no longer each have a \"+ New pack\"");
  assert.doesNotMatch(quizRow, /home\.createFirstPack/, "the quiz row is drawn for a student who built nothing");
  assert.equal(count("home.newPackPlus"), 3 + inQuizRow, "a \"+ New pack\" was added to or taken from the home");
  assert.equal(count("home.createFirstPack"), count("home.newPackPlus") - inQuizRow,
    "a \"+ New pack\" on the home is said without asking what the student built");
});

test("the heading and the button agree when the only pack is the sample", () => {
  // A student with a streak and nothing but the sample gets "Study anyway" on
  // it. Before the sample that student could not exist — no pack, no
  // `newestPack`, no streak to keep — so the heading checked for zero packs
  // first. Now it checks the streak first, the same order as the buttons.
  const streakAt = S.indexOf('t("home.keepStreakHeading"');
  const firstAt = S.indexOf('t("home.firstPackHeading")');
  assert.ok(streakAt >= 0 && firstAt >= 0);
  assert.ok(streakAt < firstAt, "home.firstPackHeading is said before the streak it would contradict");
  assert.match(S, /packsCount === 0 && !lapsedPack\s*\?\s*t\("home\.firstPackHeading"\)/,
    "a lapsed sample-only student is told to build a pack above a button saying to study one");
  // The sentence under it, in the same order and by the same guard. It is
  // chosen in lib/home-hero-sub.ts since w49, so it is asked rather than read:
  // the streak outranks the empty library, and without the lapsed pack's say a
  // lapsed sample-only student reads "Paste your notes…" above a bright
  // "Study anyway", in place of a sentence that asks for a study today.
  const sampleOnly = { dueCount: 0, studiedToday: false, heldYesterday: false, packsCount: 0 };
  assert.equal(
    homeHeroSub({ ...sampleOnly, streak: 3, atRiskStreak: 3, hasLapsedPack: false, studiedDays: 3 }).key,
    "home.keepStreakSub",
    "home.firstPackSub is said before the streak it would contradict",
  );
  assert.match(S, /hasLapsedPack: lapsedPack !== null,/, "the sentence is chosen without knowing a lapsed pack is on offer");
  for (const studiedDays of [null, 0, 4]) {
    const said = homeHeroSub({ ...sampleOnly, streak: 0, atRiskStreak: null, hasLapsedPack: true, studiedDays }).key;
    assert.notEqual(said, "home.firstPackSub",
      "a lapsed sample-only student is told to build a pack below a heading, and above a button, that say to study one");
    assert.match(said, /^home\.(aheadNoStreakSub|backAheadSub)$/, `not a sentence that asks for a study today: ${said}`);
  }
});

test("the upgrade nudge and the rail count packs the student made", () => {
  const at = S.indexOf("<UpgradeNudge");
  assert.ok(at >= 0, "the nudge is gone from the home");
  assert.match(S.slice(at, S.indexOf("/>", at)), /\bpacksCount=\{packsCount\}/,
    "the nudge is told a count that includes the sample");
  assert.match((guardsAt(S, at)[0] ?? "").trim(), /^plan && (?:!pending && )?packsCount !== null &&/);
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

// ── /dashboard's nudge ─────────────────────────────────────────────────────

const D = withoutComments(src(DASH));

test("/dashboard's upgrade nudge counts the packs the student made, not the sample", () => {
  // The same ask the home makes, on the screen a student with a library opens
  // most; `packTotal` is every owned row and the sample is one of them.
  const at = D.indexOf("<UpgradeNudge");
  assert.ok(at >= 0, "the nudge is gone from /dashboard");
  assert.equal(D.indexOf("<UpgradeNudge", at + 1), -1, "/dashboard draws the nudge twice");
  const tag = D.slice(at, D.indexOf("/>", at));
  assert.match(tag, /\bpacksCount=\{ownPackTotal\}/, `the nudge is told a count that includes the sample: ${tag}`);
  assert.doesNotMatch(tag, /\bpackTotal\b/, "the nudge is told every owned row again");
  assert.match((guardsAt(D, at)[0] ?? "").trim(), /^plan !== null && ownPackTotal !== null &&/,
    "the nudge is drawn before the count it is given is known");

  // The helper, over the owned half of a read that landed whole, and `null`
  // exactly when the header's total is.
  assert.match(D, /import \{ ownPackCount \} from "@\/lib\/own-pack-count";/);
  assert.match(D, /const ownPackTotal = libraryWhole \? ownPackCount\(packs, NO_SHARED\) : null;/,
    "the nudge's count is not the helper's answer, or a library not read whole reaches it as a number");
  assert.match(D, /const NO_SHARED: ReadonlySet<number> = new Set\(\);/);
  assert.match(D, /const libraryWhole = packTotal !== null;/);
  assert.match(D, /const owned = packsRes\.rows\.filter\(\(r\) => !packsRes\.sharedIds\.has\(r\.id\)\);\s*(?:if \(!keepPacks\) \{\s*)?setPacks\(coerceStoredPacks\(owned\)\);/,
    "`packs` is no longer the owned half of the read, so passing it no shared ids counts somebody else's pack");
});

test("/dashboard's other totals still count every owned row", () => {
  // The header pill is "how many packs are here", which the sample is one of.
  assert.match(D, /setPackTotal\(packsRes\.complete && !packsRes\.error \? owned\.length : null\);/);
  assert.match(D, /t\("dashboard\.totalPacks", \{ count: packTotal \}\)/);
});
