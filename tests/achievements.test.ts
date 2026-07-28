/**
 * The badge wall, in the reader's language.
 *
 * Fourteen names and fourteen goals lived in lib/achievements.ts as English
 * string literals and were rendered raw. On /profile that grid is the largest
 * thing on the page, so a student who picked Hindi got a Hindi heading, a Hindi
 * counter, and then "Knowledge Bank / Have 250 flashcards" fourteen times.
 *
 * The keys are built from ids at the call site — `achievements.${a.id}.title` —
 * which is the one thing TypeScript can't check here, since a dot path is a
 * string. Hence the coverage tests below. The other eight locales are typed
 * against en.ts, so a missing key there is already a compile error; what isn't
 * checked anywhere else is en.ts itself missing an id, and that renders the
 * raw key path on the screen.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import en from "../lib/i18n/dictionaries/en";
import { LOCALES, type Locale } from "../lib/i18n/config";
import { getDictionary, loadDictionary, translate } from "../lib/i18n";
import {
  ACHIEVEMENTS,
  achievementDescKey,
  achievementProgress,
  achievementTitleKey,
  isUnlocked,
  unlockedCount,
  type AchievementStats,
} from "../lib/achievements";

const NONE: AchievementStats = { packs: 0, totalCards: 0, mastered: 0, streak: 0, xp: 0, sharedJoined: 0 };

// ── Every badge has words to show ──────────────────────────────────────────

test("every achievement has an English name and goal", () => {
  const dict = en.achievements as Record<string, { title: string; desc: string } | undefined>;
  for (const a of ACHIEVEMENTS) {
    const entry = dict[a.id];
    assert.ok(entry, `no dictionary entry for ${a.id} — the badge renders its own key path`);
    assert.ok(entry.title.length > 0, `${a.id} has no name`);
    assert.ok(entry.desc.length > 0, `${a.id} has no goal line`);
  }
});

test("the dictionary has no badges the app doesn't", () => {
  // A leftover entry is eight translations of something nobody can see.
  const ids = new Set(ACHIEVEMENTS.map((a) => a.id));
  for (const key of Object.keys(en.achievements)) {
    assert.ok(ids.has(key), `achievements.${key} names no achievement`);
  }
});

test("every locale translates every badge", async () => {
  // en.ts is the shape the other eight are typed against, so this can only
  // fail by a locale being genuinely absent — but the dot paths are built from
  // ids at runtime, and a typo in one id would show up here and nowhere else.
  await Promise.all(LOCALES.map((l) => loadDictionary(l)));
  for (const locale of LOCALES) {
    for (const a of ACHIEVEMENTS) {
      for (const key of [achievementTitleKey(a), achievementDescKey(a)]) {
        const out = translate(locale, key, { n: String(a.goal) });
        assert.notEqual(out, key, `${locale} renders the key path for ${key}`);
        assert.ok(out.trim().length > 0, `${locale}: ${key} is blank`);
      }
    }
  }
});

test("a translated badge is actually translated, not the English copied over", () => {
  // Loaded by the test above. Sampling three scripts rather than all nine:
  // the point is that the block was filled in, not that every word differs.
  for (const locale of ["hi", "ja", "si"] as Locale[]) {
    const dict = getDictionary(locale).achievements as Record<string, { title: string }>;
    const same = ACHIEVEMENTS.filter((a) => dict[a.id].title === en.achievements[a.id as keyof typeof en.achievements].title);
    assert.equal(same.length, 0, `${locale} left ${same.map((a) => a.id).join(", ")} in English`);
  }
});

// ── The goal number is stated once ─────────────────────────────────────────

test("a goal above one is interpolated, never written out", () => {
  // "Have 250 flashcards" is a second copy of `goal: 250`. Change the goal and
  // the badge quietly promises the old number — in nine languages, and only
  // the English one is likely to be noticed.
  for (const a of ACHIEVEMENTS) {
    const desc = en.achievements[a.id as keyof typeof en.achievements].desc;
    if (a.goal === 1) continue; // "Create your first pack" — no number to state
    assert.match(desc, /\{n\}/, `${a.id} doesn't interpolate its goal`);
    assert.ok(!desc.includes(String(a.goal)), `${a.id} hard-codes ${a.goal} as well as interpolating it`);
  }
});

test("every locale interpolates the goal in the same places English does", async () => {
  await Promise.all(LOCALES.map((l) => loadDictionary(l)));
  for (const locale of LOCALES) {
    const dict = getDictionary(locale).achievements as Record<string, { desc: string }>;
    for (const a of ACHIEVEMENTS) {
      const has = dict[a.id].desc.includes("{n}");
      assert.equal(
        has,
        a.goal !== 1,
        `${locale}: ${a.id} ${has ? "interpolates a goal it shouldn't" : "loses its goal number"}`,
      );
    }
  }
});

// ── The arithmetic still works ─────────────────────────────────────────────

test("nothing is unlocked by a brand-new account", () => {
  assert.equal(unlockedCount(NONE), 0);
  for (const a of ACHIEVEMENTS) assert.equal(isUnlocked(a, NONE), false, a.id);
});

test("a badge unlocks at its goal, not one past it", () => {
  const at = (a: (typeof ACHIEVEMENTS)[number], n: number): AchievementStats => ({
    packs: n, totalCards: n, mastered: n, streak: n, xp: n, sharedJoined: n,
  });
  for (const a of ACHIEVEMENTS) {
    assert.equal(isUnlocked(a, at(a, a.goal)), true, `${a.id} not unlocked at ${a.goal}`);
    assert.equal(isUnlocked(a, at(a, a.goal - 1)), false, `${a.id} unlocked below ${a.goal}`);
  }
});

test("progress is a percentage, and it stops at a hundred", () => {
  const s: AchievementStats = { packs: 999, totalCards: 9999, mastered: 9999, streak: 999, xp: 99999, sharedJoined: 9 };
  for (const a of ACHIEVEMENTS) {
    assert.equal(achievementProgress(a, s), 100, a.id);
    assert.equal(achievementProgress(a, NONE), 0, a.id);
  }
});

test("no two badges share an id", () => {
  // The id is the dictionary key; a duplicate silently gives two badges one name.
  const ids = ACHIEVEMENTS.map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length);
});
