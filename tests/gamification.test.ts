/**
 * The level ladder, and the four copies of it that used to exist.
 *
 * The dashboard, the profile, the knowledge map and the leaderboard each
 * carried their own `LEVELS` array and their own `getLevel`, plus their own
 * parallel list of translation keys. They agreed, for now. The failure mode
 * wasn't a wrong number today — it was that moving a rung, or adding one, had
 * to be remembered in four places, and each of those places ended its key
 * lookup with `?? "lvlCurious"`, so forgetting one showed the student the
 * bottom rung's name instead of an error.
 *
 * There is one ladder now. These tests are what stops the next edit to it from
 * being silently wrong.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";
import en from "../lib/i18n/dictionaries/en";
import si from "../lib/i18n/dictionaries/si";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import pt from "../lib/i18n/dictionaries/pt";
import de from "../lib/i18n/dictionaries/de";
import hi from "../lib/i18n/dictionaries/hi";
import zh from "../lib/i18n/dictionaries/zh";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import { ICON_NAMES } from "../components/Icon";
import {
  LEVELS,
  xpFromCards,
  getLevel,
  getNextLevel,
  levelProgress,
  xpToNext,
  levelKey,
  levelName,
  levelStanding,
} from "../lib/gamification";

const LOCALES = { en, si, es, fr, pt, de, hi, zh, ja, ko };

// ── the ladder itself ─────────────────────────────────────────────────────
test("the ladder starts at zero and only goes up", () => {
  // Starting above 0 would leave a new student below the bottom rung, where
  // `getLevel` has nothing to return. Out of order would make `getNextLevel`
  // hand back a rung already passed.
  assert.equal(LEVELS[0].min, 0);
  for (let i = 1; i < LEVELS.length; i++) {
    assert.ok(LEVELS[i].min > LEVELS[i - 1].min, `${LEVELS[i].name} must sit above ${LEVELS[i - 1].name}`);
  }
});

test("every rung has a name, an icon and a translation in every language", () => {
  // The drift guard. A seventh rung with no `lvlWhatever` key would have
  // rendered as "Curious" on four screens, in nine languages, silently.
  for (const level of LEVELS) {
    assert.ok(level.name, "a rung with no name has no key either");
    assert.ok(level.icon, `${level.name} has no icon`);
    assert.ok(ICON_NAMES.includes(level.icon), `${level.name} draws ${level.icon}, which is not in the set`);
    for (const [code, dict] of Object.entries(LOCALES)) {
      const profile = dict.profile as Record<string, string>;
      const name = profile[levelKey(level)];
      assert.ok(name, `${code} has no profile.${levelKey(level)} for ${level.name}`);
    }
  }
});

// ── XP ────────────────────────────────────────────────────────────────────
test("XP is ten a card", () => {
  assert.equal(xpFromCards(0), 0);
  assert.equal(xpFromCards(1), 10);
  assert.equal(xpFromCards(137), 1370);
});

// ── which rung ────────────────────────────────────────────────────────────
test("a student with nothing is on the first rung, not off the ladder", () => {
  assert.equal(getLevel(0), LEVELS[0]);
  // Negative XP shouldn't be reachable, but a rung is still better than
  // `undefined` reaching `level.name` and blanking the badge.
  assert.equal(getLevel(-1), LEVELS[0]);
});

test("a rung is reached exactly at its threshold, not one past it", () => {
  // Off by one here is a student who earned the level and wasn't told.
  for (const level of LEVELS) assert.equal(getLevel(level.min), level);
  assert.equal(getLevel(LEVELS[1].min - 1), LEVELS[0]);
});

test("past the top rung you stay on the top rung", () => {
  const top = LEVELS[LEVELS.length - 1];
  assert.equal(getLevel(top.min), top);
  assert.equal(getLevel(top.min * 100), top);
  assert.equal(getNextLevel(top.min), null);
  assert.equal(xpToNext(top.min), 0);
});

test("the next rung is the next one up, and what's left to it", () => {
  assert.equal(getNextLevel(0), LEVELS[1]);
  assert.equal(xpToNext(0), LEVELS[1].min);
  assert.equal(xpToNext(LEVELS[1].min - 10), 10);
});

// ── the progress bar ──────────────────────────────────────────────────────
test("progress runs 0 to 100 across a rung and never leaves the bar", () => {
  // It's used directly as a CSS width, so anything outside 0–100 draws a bar
  // that overflows its track or reads as backwards.
  assert.equal(levelProgress(LEVELS[0].min), 0);
  assert.equal(levelProgress(LEVELS[1].min), 0, "a fresh rung starts empty, not full");
  const half = LEVELS[0].min + (LEVELS[1].min - LEVELS[0].min) / 2;
  assert.equal(levelProgress(half), 50);
  for (const xp of [-100, 0, 55, 299, 1500, 99999]) {
    const p = levelProgress(xp);
    assert.ok(p >= 0 && p <= 100, `${xp} XP gave ${p}%`);
  }
});

test("the top rung shows a full bar rather than an empty one", () => {
  // There is no next rung to measure against; 0% would tell the best student
  // in the app they have made no progress.
  assert.equal(levelProgress(LEVELS[LEVELS.length - 1].min), 100);
});

// ── the shape the screens actually render ─────────────────────────────────
test("a standing carries the rung, its index, the next one and the progress", () => {
  const standing = levelStanding(LEVELS[2].min);
  assert.equal(standing.name, LEVELS[2].name);
  assert.equal(standing.icon, LEVELS[2].icon);
  assert.equal(standing.index, 2, "the badge shows index + 1");
  assert.equal(standing.next, LEVELS[3]);
  assert.equal(standing.progress, 0);
});

test("a standing at the top has no next rung", () => {
  const standing = levelStanding(999999);
  assert.equal(standing.index, LEVELS.length - 1);
  assert.equal(standing.next, null);
  assert.equal(standing.progress, 100);
});

test("a standing agrees with the functions it is built from", () => {
  // The screens mix the two — the dashboard calls getLevel, the profile calls
  // levelStanding — and they sit next to each other in the same app.
  for (const xp of [0, 99, 100, 601, 1499, 1500, 20000]) {
    const standing = levelStanding(xp);
    assert.equal(standing.name, getLevel(xp).name, `at ${xp} XP`);
    assert.equal(standing.next, getNextLevel(xp), `at ${xp} XP`);
    assert.equal(standing.progress, levelProgress(xp), `at ${xp} XP`);
  }
});

// ── what the screens say these numbers are ────────────────────────────────
/**
 * Every number above counts what a student owns, not what they have done.
 * `xpFromCards` multiplies the size of a library; nothing that reaches it has
 * read a row of `card_progress`. That is a defensible way to score an app whose
 * point is making packs — it stops being defensible the moment a screen calls
 * it studying, and three of them did.
 */
const KNOWLEDGE = src("app/knowledge/page.tsx");
const PROFILE = src("app/profile/page.tsx");
const LEADERBOARD = src("app/leaderboard/page.tsx");

test("the two screens showing the same three numbers give them the same three names", () => {
  // /knowledge and /profile both render `totalCards`, the pack count and
  // `xpFromCards(totalCards)`. /knowledge had its own names for them —
  // "Concepts mastered", "Subjects studied", "Total XP earned" — so the same
  // three numbers described a library on one screen and a study record on the
  // other. One set of strings now, so there is nothing left to drift.
  const stats: [string, string][] = [
    ["totalCards", "profile.totalFlashcards"],
    ["packs.length", "profile.packsCreated"],
    ["xp", "profile.totalXp"],
  ];
  for (const [value, key] of stats) {
    const expr = value.replace(".", "\\.");
    assert.match(KNOWLEDGE, new RegExp(`\\{ value: ${expr}, label: t\\("${key}"\\) \\}`),
      `/knowledge should label ${value} with ${key}`);
    assert.match(PROFILE, new RegExp(`label: t\\("${key}"\\)`),
      `/profile should still be the screen ${key} is named after`);
  }
  // And the three can't be renamed back into this screen's own namespace. The
  // level badge is the one stat that is genuinely only here, which makes it the
  // positive control that this is reading the right lines.
  const own = [...KNOWLEDGE.matchAll(/label: t\("knowledge\.([A-Za-z]+)"/g)].map((m) => m[1]);
  assert.deepEqual(own, ["levelStat"]);
});

test("no language still has a name for a number the app stopped claiming", () => {
  for (const [code, dict] of Object.entries(LOCALES)) {
    const knowledge = dict.knowledge as Record<string, unknown>;
    // The positive control: this is the namespace those three keys lived in.
    assert.ok(knowledge.levelStat, `${code} has no knowledge.levelStat`);
    for (const key of ["conceptsMastered", "subjectsStudied", "totalXpEarned"]) {
      assert.ok(!(key in knowledge),
        `${code} still carries knowledge.${key} — a count of cards owned, named as studying`);
    }
    // And the names that replaced them exist everywhere they are now read.
    const profile = dict.profile as Record<string, string>;
    for (const key of ["totalFlashcards", "packsCreated", "totalXp"]) {
      assert.ok(profile[key], `${code} has no profile.${key}`);
    }
  }
});

test("the leaderboard quotes the rate the code charges, not one written into nine dictionaries", () => {
  // The footer said XP came from "total flashcards studied" — in all nine
  // languages, under a column computed as `xpFromCards(standing.cards)`. The
  // rate is a hole the page fills from the function now, so changing
  // `xpFromCards` can't leave nine sentences behind saying the old one.
  assert.match(LEADERBOARD, /t\("leaderboard\.footer", \{ xp: xpFromCards\(1\) \}\)/);
  assert.doesNotMatch(en.leaderboard.footer, /studied/i,
    "the board has never read a review, so it can't say it counted one");
  for (const [code, dict] of Object.entries(LOCALES)) {
    const footer = dict.leaderboard.footer;
    assert.ok(footer.includes("{xp}"), `${code}'s footer states the rate without the {xp} hole`);
    assert.ok(footer.includes("XP"), `${code}'s footer doesn't mention XP at all`);
    assert.doesNotMatch(footer, /\d/,
      `${code}'s footer spells a number out; the only number in it may be the one the page passes`);
  }
});

// ── where the student is standing, and what each screen says about it ──────
/**
 * Having one ladder was the first half. It guaranteed the five screens agreed
 * about the rungs, and nothing more — what each of them said about where the
 * student was standing on it stayed five separate arithmetic problems, worked
 * out in five files, and three of them had a different answer:
 *
 *   /profile      "1000 XP to Expert" to a student twenty XP short of Expert,
 *                 because the sentence means XP remaining and it was handed the
 *                 rung's threshold.
 *   /knowledge    "650 / 1000 XP" beside a bar filled to 13%, because the
 *                 fraction measured from the bottom of the ladder and the bar
 *                 measured from the bottom of the rung.
 *   the home page "Scholar" and "Beginner", in English, in all ten languages.
 *
 * So `levelStanding` carries the numbers a screen renders and `levelName`
 * carries the lookup, and the sweeps at the end of this file are what stop a
 * sixth screen from working any of it out again.
 */
test("a standing carries what is left, what is earned, and how wide the rung is", () => {
  for (const xp of [0, 10, 99, 100, 250, 300, 599, 600, 1000, 1499, 1500, 9999]) {
    const s = levelStanding(xp);
    const at = `at ${xp} XP`;
    assert.equal(s.earned, xp - s.min, at);
    assert.equal(s.remaining, xpToNext(xp), at);
    if (!s.next) {
      // Nothing above to be short of, and no rung to be partway through.
      assert.equal(s.remaining, 0, at);
      assert.equal(s.span, 0, at);
      continue;
    }
    assert.equal(s.span, s.next.min - s.min, at);
    // The three are one fact stated three ways; a screen may print any of them
    // beside any other, so they have to add up.
    assert.equal(s.earned + s.remaining, s.span, at);
  }
});

test("the fraction a screen prints and the bar beside it are the same number", () => {
  // /knowledge renders `earned / span` as text and `progress` as a width, on
  // one line. Before, the text was `xp / next.min` — the same student's
  // position measured from the foot of the ladder while the bar measured it
  // from the foot of the rung, so at 650 XP the words said nearly two thirds
  // and the picture said one eighth.
  for (const xp of [0, 10, 99, 100, 250, 300, 599, 600, 1000, 1499]) {
    const s = levelStanding(xp);
    assert.ok(s.span > 0, `at ${xp} XP there is a rung to be inside`);
    assert.equal(Math.round((s.earned / s.span) * 100), s.progress, `at ${xp} XP`);
  }
});

test("what is left is what is left, not the threshold it is left to", () => {
  // The /profile defect, at every rung rather than the one it was found on: ten
  // XP short of anywhere is ten XP, and the only rung where that happens to
  // equal the threshold is the one whose floor is zero.
  for (const level of LEVELS.slice(1)) {
    const s = levelStanding(level.min - 10);
    assert.equal(s.remaining, 10, `ten short of ${level.name}`);
    assert.equal(s.next, level, `ten short of ${level.name}`);
  }
  const nearExpert = levelStanding(LEVELS[4].min - 20);
  assert.equal(nearExpert.remaining, 20);
  assert.notEqual(nearExpert.remaining, nearExpert.next?.min,
    "the two numbers the profile page confused are not the same number");
});

test("a rung's name comes back in the reader's language, whichever rung and whichever language", () => {
  for (const [code, dict] of Object.entries(LOCALES)) {
    const profile = dict.profile as Record<string, string>;
    const t = (key: string) => {
      const [ns, k] = key.split(".");
      assert.equal(ns, "profile", `${code}: level names live in the profile namespace`);
      return profile[k] ?? `MISSING:${key}`;
    };
    for (const level of LEVELS) {
      assert.equal(levelName(t, level), profile[levelKey(level)], `${code}, ${level.name}`);
      assert.doesNotMatch(levelName(t, level), /^MISSING:/, `${code}, ${level.name}`);
    }
  }
  // The positive control, and the reason the raw field was a bug rather than a
  // shortcut: in Sinhala not one rung is called what the array calls it, so a
  // screen reading `level.name` was showing English to the audience this app
  // was built for and no test could tell, because the string was still a string.
  const si_ = (key: string) => (si.profile as Record<string, string>)[key.split(".")[1]];
  for (const level of LEVELS) {
    assert.notEqual(levelName(si_, level), level.name, `si still shows ${level.name} in English`);
  }
});

// ── and that no screen works any of it out for itself again ───────────────
const APP = sources().map(([rel, text]) => [rel, withoutComments(text)] as const);

test("nothing outside lib/gamification.ts spells the dictionary key itself", () => {
  // Five screens had this one-liner and no two took the same argument — a
  // `Level`, an index into LEVELS with a `?? LEVELS[0]` on the end, an XP
  // total — which is four spellings more than a lookup needs and, at the sixth
  // screen, one spelling fewer than there were screens.
  const spellers = APP.filter(([rel, text]) => rel !== "lib/gamification.ts" && text.includes("levelKey("));
  assert.deepEqual(spellers.map(([rel]) => rel), [],
    "call levelName(t, level) — the key is the ladder's business, not the screen's");
  // That empty list is an answer and not an absence: the file that owns the job
  // still says it, so the sweep is opening files it can read.
  assert.ok(APP.some(([rel, text]) => rel === "lib/gamification.ts" && text.includes("levelKey(")));
});

test("no screen renders a level's English name", () => {
  // `level.name` is the raw string out of the LEVELS array. It renders, in the
  // right place, in the right size, in the wrong language — which is exactly
  // the kind of wrong that survives review, and did, on the first screen a
  // returning student sees.
  //
  // The rule is `.name` and not `level.name`, because the first two spellings
  // this was written as both missed one: `level.next.name` has `next` in front
  // of the field, and `levelStanding(xp).name` has a call. A guard that has to
  // anticipate the shape of the mistake is a guard that catches the mistakes
  // already made. So: a file that imports the ladder does not read a `name` off
  // anything. If one ever legitimately needs to — a `file.name` on a screen
  // that also shows a level — rename the local; the exemption is not worth the
  // hole. lib/gamification.ts is the exception and the positive control, since
  // `levelKey` derives the key from that field and that is all it is for.
  const importers = APP.filter(([rel, text]) => rel !== "lib/gamification.ts"
    && text.includes('from "@/lib/gamification"'));
  assert.ok(importers.length >= 5, `only ${importers.length} screens import the ladder`);
  assert.deepEqual(importers.filter(([, text]) => /\.name\b/.test(text)).map(([rel]) => rel), [],
    "levelName(t, level) — the array's `name` is a dictionary key, not a label");
  assert.ok(APP.some(([rel, text]) => rel === "lib/gamification.ts" && /\blevel\.name\b/.test(text)));
});

test("every screen that says what is left to the next rung passes what is left", () => {
  // Found by reading the tree rather than by listing the screens, because the
  // screen that gets this wrong next is the one that isn't on the list. The
  // sentence is "{xp} XP to {level}" in all ten dictionaries; the only value
  // that belongs in that hole is the standing's own `remaining`.
  const found: [string, string][] = [];
  for (const [rel, text] of APP) {
    for (const m of text.matchAll(/t\("[a-z]+\.xpToNext",\s*\{\s*xp:\s*([A-Za-z0-9_.]+)/g)) {
      found.push([rel, m[1]]);
    }
  }
  assert.deepEqual(found.filter(([, expr]) => expr !== "level.remaining"), [],
    "the sentence means XP still to earn; `next.min` is the threshold, which is what /profile passed");
  // Three screens say it. Fewer means this stopped matching and started
  // agreeing with everything.
  assert.ok(found.length >= 3, `only ${found.length} xpToNext call sites matched`);
});

test("no screen reads the next rung's threshold", () => {
  // Both wrong numbers were this one number, used for two different jobs it is
  // not: as the XP a student still owes (/profile) and as the width of the rung
  // they are inside (/knowledge). A threshold is measured from the foot of the
  // ladder, and neither of those things is. Nothing on a screen needs it, so
  // nothing on a screen may read it.
  const readers = APP.filter(([rel, text]) => rel !== "lib/gamification.ts"
    && /\bnext\??\.min\b/.test(text));
  assert.deepEqual(readers.map(([rel]) => rel), [],
    "use the standing's own `remaining` or `span` — the threshold is measured from a different place");
  assert.ok(APP.some(([rel, text]) => rel === "lib/gamification.ts" && /\bnext\.min\b/.test(text)));
});
