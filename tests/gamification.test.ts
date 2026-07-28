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
import en from "../lib/i18n/dictionaries/en";
import si from "../lib/i18n/dictionaries/si";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import pt from "../lib/i18n/dictionaries/pt";
import de from "../lib/i18n/dictionaries/de";
import hi from "../lib/i18n/dictionaries/hi";
import zh from "../lib/i18n/dictionaries/zh";
import ja from "../lib/i18n/dictionaries/ja";
import {
  LEVELS,
  xpFromCards,
  getLevel,
  getNextLevel,
  levelProgress,
  xpToNext,
  levelKey,
  levelStanding,
} from "../lib/gamification";

const LOCALES = { en, si, es, fr, pt, de, hi, zh, ja };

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

test("every rung has a name, an emoji and a translation in every language", () => {
  // The drift guard. A seventh rung with no `lvlWhatever` key would have
  // rendered as "Curious" on four screens, in nine languages, silently.
  for (const level of LEVELS) {
    assert.ok(level.name, "a rung with no name has no key either");
    assert.ok(level.emoji, `${level.name} has no emoji`);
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
  assert.equal(standing.emoji, LEVELS[2].emoji);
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
