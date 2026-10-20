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
  nextAchievement,
  unlockedCount,
  type AchievementStats,
} from "../lib/achievements";
import { bestStreakFromDays, streakFromDays } from "../lib/dates";
import { block, closeParen, sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const NONE: AchievementStats = { packs: 0, totalCards: 0, mastered: 0, streak: 0, xp: 0, sharedJoined: 0 };

// ── The two screens that hand out a badge ──────────────────────────────────

/**
 * A badge is permanent once it unlocks, and two screens decide independently
 * whether it has. They read different tables to do it, so nothing but a test
 * keeps them agreeing — and for a long time they didn't. /profile sized both
 * `mastered` and `sharedJoined` with `count: "exact"`, which is the number of
 * rows in a table; the dashboard sized them as cards and as packs. So the same
 * account read "9/14" here and "8/14" there, with the same 25-card badge lit on
 * one screen and dark on the other, and the student had no way to tell which
 * number was the real one.
 *
 * Rows are not the thing in either table. `card_progress` has had its unique
 * index on (user, pack, card) since db/one-row-per-key.sql was applied, and
 * that was never the whole distance: it keeps rows for cards a regenerated deck
 * no longer has, for cards edited down to nothing, and for packs since deleted.
 * `pack_members` carries its own key on (pack_id, user_id) — lib/pack-members.ts
 * de-dupes anyway on the one screen that lists members, since a key on one
 * database is not one a renderer can assume — and a membership outlives its
 * pack.
 *
 * Found rather than listed. A written-down pair is a pair that goes stale the
 * day a third screen shows a badge, and it goes stale by passing.
 */

/** The names an `import { … }` brings in, `type` prefixes and aliases removed. */
function importsFrom(code: string, module: RegExp): string[] {
  const m = new RegExp(`import\\s*\\{([^}]*)\\}\\s*from\\s*"${module.source}"`).exec(code);
  return m
    ? m[1].split(",").map((s) => s.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]).filter(Boolean)
    : [];
}

/**
 * The exports nobody can call without an `AchievementStats` in hand.
 *
 * Read out of the module's own signatures, so a fourth function that takes the
 * stats joins this list by existing rather than by somebody remembering. That
 * matters because the list is how a badge screen is recognised below.
 */
const STATS_READERS = [...withoutComments(src("lib/achievements.ts")).matchAll(/export function (\w+)\(([^)]*)\)/g)]
  .filter((m) => m[2].includes("AchievementStats"))
  .map((m) => m[1])
  .sort();

/**
 * A screen hands out badges if it imports something that needs the stats.
 *
 * This used to be `/: AchievementStats = \{/` — the annotation on the object
 * literal. That found the two screens, and it found them by a formatting
 * habit: a third screen that built its stats without writing the type down, or
 * got them from a helper, would not have been in this list, and the exact-pair
 * assertion below would have gone on passing while a screen nothing here checks
 * lit its badges off row counts. The import is the thing that can't be avoided —
 * `isUnlocked` cannot be called without the six numbers, whatever shape the
 * caller keeps them in.
 */
const BADGE_SCREENS = sources()
  .filter(([, code]) => importsFrom(withoutComments(code), /[^"]*\bachievements/).some((n) => STATS_READERS.includes(n)))
  .map(([rel]) => rel)
  .sort();

test("the functions a badge screen is recognised by are the ones that read the stats", () => {
  // The control on the signature scan, not a design decision: a regex that
  // stops matching finds no readers, no readers finds no screens, and every
  // test below then passes over an empty list.
  assert.deepEqual(STATS_READERS, ["achievementProgress", "isUnlocked", "nextAchievement", "unlockedCount"]);

  // And the same for the import parser, which has to survive the two things the
  // real import lines do to a name: `type` in front of one, and `as` after it.
  const mod = /[^"]*\bachievements/;
  assert.deepEqual(
    importsFrom('import { isUnlocked, type AchievementStats } from "@/lib/achievements";', mod),
    ["isUnlocked", "AchievementStats"],
  );
  assert.deepEqual(importsFrom('import { unlockedCount as count } from "../lib/achievements";', mod), ["unlockedCount"]);
  assert.deepEqual(importsFrom('import { isUnlocked } from "@/lib/gamification";', mod), []);
  assert.deepEqual(importsFrom('import ACHIEVEMENTS from "@/lib/achievements";', mod), []);
});

test("the screens that hand out a badge are the two that are supposed to", () => {
  assert.deepEqual(BADGE_SCREENS, ["app/dashboard/page.tsx", "app/profile/page.tsx"]);
});

test("both screens that hand out a badge fill in every stat a badge reads", () => {
  // Spelled out at the point it is built, so a seventh stat added to the type is
  // a compile error on both screens rather than a zero on one of them. Now that
  // a badge screen is found by its import, this is also what insists the literal
  // exists at all — so if the two screens ever hand the job to one shared
  // builder, this is the test to rewrite and not the test to satisfy: one
  // builder is the better answer, and it needs checking in one place.
  const fields = Object.keys(NONE).sort();
  for (const rel of BADGE_SCREENS) {
    const literal = withoutComments(src(rel)).match(/: AchievementStats = \{([^}]*)\}/);
    assert.ok(literal, `${rel}: builds an AchievementStats`);
    // Split on the commas between fields, not the one inside a call:
    // `streak: Math.max(streak ?? 0, bestStreak)` is one field.
    const filled = literal[1]
      .split(/,(?![^()]*\))/).map((s) => s.trim()).filter(Boolean)
      .map((s) => s.split(":")[0].trim()).sort();
    assert.deepEqual(filled, fields, `${rel}: every field, spelled out where it is built`);
  }
});

test("both of them count mastery the way the app counts cards", () => {
  for (const rel of BADGE_SCREENS) {
    const code = withoutComments(src(rel));
    assert.match(code, /ratedCardsByPack\([^)]*"easy"\)/, `${rel}: through the shared function`);
    assert.match(code, /flattenCards\(/, `${rel}: and counted as cards`);
  }
});

/** A `count: "exact"` read of one of the two tables whose rows aren't the thing. */
const ROW_COUNT = /from\("(card_progress|pack_members)"\)[\s\S]{0,240}?count: "exact"/;

test("nothing sizes a card or a pack by counting rows in a table", () => {
  // The read that made this necessary was defended as an optimisation, and it
  // was one: a server-side count doesn't ship the rows and doesn't stop at
  // PostgREST's silent 1000-row cap. `fetchAllRows` gives back both properties
  // without answering a question about cards with a number about rows.
  //
  // A scan whose expected answer is "nothing" passes when it is narrowed until
  // it can see nothing, so the reach is pinned from both sides before it runs:
  // it must still recognise the two reads this task deleted, written as they
  // were written, and it must not join a `from` to a `count` that belongs to
  // some later read further down the file.
  assert.match(
    `supabase.from("card_progress").select("id", { count: "exact", head: true })\n` +
      `  .eq("user_id", uid).eq("ease", "easy")`,
    ROW_COUNT,
    "the one-line form",
  );
  assert.match(
    `const membersRes = await supabase\n` +
      `  .from("pack_members")\n` +
      `  .select("id", {\n` +
      `    count: "exact",\n` +
      `    head: true,\n` +
      `  })\n`,
    ROW_COUNT,
    "and the form Prettier makes of it once the chain is long enough to wrap",
  );
  assert.doesNotMatch(
    `supabase.from("card_progress").select("pack_id, card_index").eq("user_id", uid)\n` +
      `const unrelated = "${"x".repeat(300)}";\n` +
      `supabase.from("packs").select("id", { count: "exact", head: true })`,
    ROW_COUNT,
    "a `packs` count three hundred characters later is a different read",
  );

  const rowCounters = sources()
    .filter(([, code]) => ROW_COUNT.test(withoutComments(code)))
    .map(([rel]) => rel)
    .sort();
  assert.deepEqual(rowCounters, []);
});

/**
 * The names a screen tests for `.complete` inside a branch that goes on to tell
 * the student something didn't load.
 *
 * Not every `.complete` in the file: the dashboard reads one honestly on its own
 * — `sessionsRes.complete ? streakFromDays(…) : null`, so a truncated read shows
 * no streak rather than a short one — and that reading says nothing about the
 * other four numbers off the same rows. Only a mention inside a guard that
 * raises the banner counts, which is why the condition and the block it opens
 * are walked rather than grepped.
 */
function guardedComplete(code: string): string[] {
  const out = new Set<string>();
  for (const m of code.matchAll(/\bif \(/g)) {
    const end = closeParen(code, m.index + m[0].length - 1);
    const open = code.indexOf("{", end);
    if (open < 0 || code.slice(end, open).trim() !== "") continue;
    // The dashboard's loader decides its banner once per run and writes it once,
    // after every branch has had its say (`setLoadError(verdict)`), so there the
    // guard's own block names the verdict rather than the setter.
    if (!/set(?:LoadError|LoadFailed)\(|\bverdict = "load(?:Incomplete|Failed)"/.test(block(code, open))) continue;
    for (const c of code.slice(m.index, end).matchAll(/!(\w+)\.complete\b/g)) out.add(c[1]);
  }
  return [...out].sort();
}

test("the guard walk only counts a check the student is told about", () => {
  // The walker's own fixture. Widened to a grep of the whole file it would give
  // the same answer on today's two screens and a wrong one on the day either
  // guard loses a read — a test that stops looking without ever going red.
  const sample = [
    `const streak = sessionsRes.complete ? days(sessionsRes.rows) : null;`,
    `if (!progressRes.complete || examRes.error) {`,
    `  console.error("[x] part of it didn't load:", progressRes.error);`,
    `  setLoadError("loadIncomplete");`,
    `}`,
    `if (!quietRes.complete) {`,
    `  scheduleRetry();`,
    `}`,
  ].join("\n");
  assert.deepEqual(guardedComplete(sample), ["progressRes"]);
});

test("neither screen counts rows it never checked all arrived", () => {
  // Paging hands back `rows` and `complete` together, and the second is the
  // reason the first can be trusted: a truncated read is a smaller number, not
  // a wrong-looking one, and a badge handed out on it never goes away again.
  // So on these two screens every paged read that is read from is also one the
  // banner is raised for — derived both ways round, because a guard naming a
  // read nobody consumes is as stale as a read nobody guards.
  for (const rel of BADGE_SCREENS) {
    const code = withoutComments(src(rel));
    const consumed = [...new Set([...code.matchAll(/\b(\w+)\.rows\b/g)].map((m) => m[1]))].sort();
    assert.ok(consumed.length > 0, `${rel}: pages at least one read`);
    assert.deepEqual(guardedComplete(code), consumed, `${rel}: every paged read it counts, it also checks`);
  }
});

// ── A streak badge is for the best run, not the one still going ─────────────

/**
 * Both screens gave `AchievementStats.streak` the current streak, under a
 * comment saying a badge is permanent once unlocked. It was not: twelve days
 * in a row and then a missed weekend put "Reach a 3-day streak" and "Reach a
 * 7-day streak" back behind padlocks, on the visit after the lapse.
 *
 * So the badges get the larger of the current streak and the best run there
 * has been (`bestStreakFromDays`, lib/dates.ts), and nothing else on either
 * screen does: the flame, "Day streak" and every streak sentence are still
 * today's number.
 */
const BEST_INTO_BADGES = "streak: Math.max(streak ?? 0, bestStreak)";

test("both screens hand the badges the best run there has been", () => {
  for (const rel of BADGE_SCREENS) {
    const code = withoutComments(src(rel));
    assert.equal(code.split(BEST_INTO_BADGES).length - 1, 1,
      `${rel}: AchievementStats.streak is the larger of the current streak and the best run, once`);
    // And it is the stats object it goes into, not a line that happens to
    // read the same somewhere else.
    const at = code.indexOf(BEST_INTO_BADGES);
    const open = code.lastIndexOf("AchievementStats = {", at);
    assert.ok(open >= 0, `${rel}: the best run is not inside an AchievementStats literal`);
    assert.ok(at < closeBrace(code, code.indexOf("{", open)), `${rel}: the best run is outside the AchievementStats literal`);
  }
});

/** The index of the brace that closes the one at `open`. */
function closeBrace(code: string, open: number): number {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === "{") depth++;
    else if (code[i] === "}" && --depth === 0) return i;
  }
  return -1;
}

test("the best run reaches the badges and nothing else on the screen", () => {
  // The flame and "Day streak" say how many days in a row today. Handed the
  // best run they would tell a student who lapsed that the streak is still
  // twelve, so every read of `bestStreak` but the one above is a defect.
  for (const rel of BADGE_SCREENS) {
    const code = withoutComments(src(rel));
    const reads = [...code.matchAll(/\bbestStreak\b/g)]
      .filter((m) => !/const \[?$/.test(code.slice(Math.max(0, m.index - 7), m.index)));
    assert.equal(reads.length, 1, `${rel}: bestStreak is read ${reads.length} times`);
    assert.equal(code.slice(reads[0].index - 30, reads[0].index + 11), BEST_INTO_BADGES, rel);
    assert.equal([...code.matchAll(/Math\.max\(streak\b/g)].length, 1, `${rel}: one max over the streak`);
  }
});

test("an unknown calendar has no best run", () => {
  // Null days on the dashboard and a null answer on the profile are a read
  // that did not land in full. Counted, the rows in hand would be a slice of
  // the calendar, and a badge handed out on a slice cannot be taken back.
  const dashboard = withoutComments(src("app/dashboard/page.tsx"));
  assert.match(dashboard, /const bestStreak = useMemo\(\s*\(\) => \(studiedDates \? bestStreakFromDays\(\[\.\.\.studiedDates\]\) : 0\),\s*\[studiedDates\],\s*\);/);
  const profile = withoutComments(src("app/profile/page.tsx"));
  // Started beside the profile row and awaited where it always was — see
  // tests/profile-parallel-reads.test.ts — so it is the same one read either way.
  assert.match(profile, /const streaksP = getStreaks\(supabase, uid\);/);
  assert.match(profile, /const streaks = await streaksP;/);
  assert.match(profile, /setStreak\(streaks \? streaks\.current : null\);/, "the flame keeps the current streak");
  assert.match(profile, /setBestStreak\(streaks \? streaks\.best : 0\);/);
  assert.equal([...profile.matchAll(/\.best\b/g)].length, 1, "the best run goes into its own state and nowhere else");
  // One read of the days on the profile: the sibling, not it and getStreak.
  assert.doesNotMatch(profile, /\bgetStreak\(/);
  assert.equal([...profile.matchAll(/\bgetStreaks\(/g)].length, 1);
});

test("a broken streak keeps the badges it reached", () => {
  // The brief's student, through the same expression the screens use.
  const days = [
    ...Array.from({ length: 12 }, (_, i) => `2026-09-${String(12 + i).padStart(2, "0")}`),
    "2026-10-11", "2026-10-12",
  ];
  const streak: number | null = streakFromDays(days, new Date(2026, 9, 12, 15));
  const bestStreak = bestStreakFromDays(days);
  assert.equal(streak, 2);
  const stats: AchievementStats = { ...NONE, streak: Math.max(streak ?? 0, bestStreak) };
  const got = ACHIEVEMENTS.filter((a) => isUnlocked(a, stats)).map((a) => a.id);
  assert.deepEqual(got, ["streak_3", "streak_7"]);
  // The grace day can make the current streak the longer of the two, and the
  // badge must not trail the flame.
  const held = ["2026-10-08", "2026-10-09", "2026-10-11", "2026-10-12"];
  assert.equal(bestStreakFromDays(held), 2);
  assert.equal(Math.max(streakFromDays(held, new Date(2026, 9, 12, 15)), bestStreakFromDays(held)) >= 3, true);
});

test("a joined pack is a pack that is still there", () => {
  // `pack_members` answers "which packs did you join", and only `packs` can say
  // how many of those are left. Counted there, over de-duplicated ids, which is
  // the same set the dashboard renders its shared-pack list from.
  //
  // Counted by reading the ids back rather than with `count: "exact", head: true`,
  // which is what this asserted until the list got long enough to matter: a count
  // arrives as a header on a request that returns no rows, so it can't be summed
  // across the chunks the request line forces the ids into. The ids *are* what is
  // being counted, so counting the rows is the same number with a `complete` flag
  // attached — and without it a chunk that failed subtracted its packs from the
  // badge silently.
  const code = withoutComments(src("app/profile/page.tsx"));
  assert.match(code, /const sharedIds = \[\.\.\.new Set\(/);
  assert.match(code, /fetchAllIn<\{ id: number \}, number>\(\s*sharedIds,/);
  assert.match(code, /from\("packs"\)\.select\("id"\)\.in\("id", chunk\)/);
  assert.doesNotMatch(code, /count: "exact"/, "a header count can't be chunked");
});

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

/**
 * Titles a locale shares with English because that is its own word for it, not
 * because someone pasted. Same rule as tests/untranslated.test.ts: written
 * down once with a reason, and checked the other way below, so the list can
 * only shrink.
 */
const SAME_WORD: Record<string, string> = {
  // "Centurion" is French for centurion. The Latin is the same in both.
  "fr streak_100": "Centurion",
};

test("a translated badge is actually translated, not the English copied over", () => {
  // Loaded by the test above. This used to sample three scripts — hi, ja, si —
  // which is a list: right the day it was written, and silently short from the
  // next locale onwards. Korean would have been the tenth nobody checked, and
  // the sample skipped the five Latin-script locales, which are the ones where
  // pasting the English is invisible. Every locale but the source, derived.
  const copied: string[] = [];
  for (const locale of LOCALES.filter((l) => l !== "en")) {
    const dict = getDictionary(locale).achievements as Record<string, { title: string }>;
    for (const a of ACHIEVEMENTS) {
      const mine = dict[a.id].title;
      if (mine !== en.achievements[a.id as keyof typeof en.achievements].title) continue;
      if (SAME_WORD[`${locale} ${a.id}`] === mine) continue;
      copied.push(`${locale} ${a.id}: "${mine}" is the English`);
    }
  }
  assert.deepEqual(copied, []);
});

test("nothing sits in the same-word list that isn't the same word any more", () => {
  // A translated title makes its entry a lie that hides the next paste.
  const stale: string[] = [];
  for (const [entry, expected] of Object.entries(SAME_WORD)) {
    const [locale, id] = entry.split(" ");
    const dict = getDictionary(locale as Locale).achievements as Record<string, { title: string }>;
    const english = en.achievements[id as keyof typeof en.achievements]?.title;
    if (!dict?.[id]) stale.push(`${entry} names no badge`);
    else if (dict[id].title !== expected) stale.push(`${entry} is now "${dict[id].title}"`);
    else if (english !== expected) stale.push(`${entry}: English is now "${english}"`);
  }
  assert.deepEqual(stale, []);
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

// ── The one to aim at ──────────────────────────────────────────────────────
//
// Under the row the dashboard names one badge and its count, "Next: Bookworm ·
// 4 of 5". Which one is the whole of it: fourteen badges are a list, the one
// nearest is a reason to make one more pack.

const ALL: AchievementStats = { packs: 10, totalCards: 1000, mastered: 100, streak: 100, xp: 600, sharedJoined: 1 };

test("the next badge is the locked one that is nearest done", () => {
  const next = nextAchievement({ ...NONE, packs: 4, totalCards: 60 });
  assert.equal(next?.achievement.id, "five_packs");
  assert.equal(next?.have, 4);
  assert.equal(next?.goal, 5);
});

test("nearest is the share done, not the count left", () => {
  // 20 of 25 is further along than 2 of 3, though it has five to go and not one.
  const next = nextAchievement({ ...NONE, packs: 10, totalCards: 1000, mastered: 20, streak: 2 });
  assert.equal(next?.achievement.id, "master_25");
  assert.deepEqual([next?.have, next?.goal], [20, 25]);
});

test("a tie goes to the badge that comes first in the row", () => {
  // Nothing started: every badge is at nought, and the first is the first pack.
  assert.equal(nextAchievement(NONE)?.achievement.id, "first_pack");
  assert.deepEqual([nextAchievement(NONE)?.have, nextAchievement(NONE)?.goal], [0, 1]);
  // 2 of 5 packs, 100 of 250 cards and 10 of 25 mastered are all two fifths.
  const tied = nextAchievement({ ...NONE, packs: 2, totalCards: 100, mastered: 10 });
  assert.equal(tied?.achievement.id, "five_packs");
  // And it is the row's order, not the order the stats were filled in.
  const later = nextAchievement({ ...NONE, packs: 10, totalCards: 100, mastered: 10 });
  assert.equal(later?.achievement.id, "cards_250");
});

test("an unlocked badge is never the next one, however full", () => {
  const next = nextAchievement({ ...NONE, packs: 1, totalCards: 55 });
  assert.ok(next);
  assert.equal(isUnlocked(next.achievement, { ...NONE, packs: 1, totalCards: 55 }), false);
  assert.equal(next.achievement.id, "cards_250");
});

test("there is no next badge when every one is lit", () => {
  assert.equal(unlockedCount(ALL), ACHIEVEMENTS.length);
  assert.equal(nextAchievement(ALL), null);
  assert.equal(nextAchievement({ ...ALL, xp: 99999, streak: 400 }), null);
  // One short of everything is the one that is short.
  assert.equal(nextAchievement({ ...ALL, sharedJoined: 0 })?.achievement.id, "collab");
  assert.deepEqual([nextAchievement({ ...ALL, xp: 599 })?.have, nextAchievement({ ...ALL, xp: 599 })?.goal], [599, 600]);
});

test("the count beside the next badge is a whole number below its goal", () => {
  // "600 of 600" beside a badge still drawn locked is the screen disagreeing
  // with itself, and so is "599.5 of 600".
  const steps = [0, 0.4, 0.999, 1, 2, 2.9, 4, 4.99, 9, 24, 24.5, 49, 99, 99.9, 249, 599, 599.5, 999, 999.99, 5000];
  let seen = 0;
  for (const packs of [0, 1, 4.99, 9.5, 10])
    for (const n of steps)
      for (const m of steps) {
        const s: AchievementStats = { packs, totalCards: n, mastered: m, streak: m, xp: n, sharedJoined: n > 2 ? 1 : 0 };
        const next = nextAchievement(s);
        if (!next) { assert.equal(unlockedCount(s), ACHIEVEMENTS.length); continue; }
        seen += 1;
        assert.ok(Number.isInteger(next.have), `have ${next.have}`);
        assert.ok(next.have >= 0 && next.have < next.goal, `${next.achievement.id}: ${next.have} of ${next.goal}`);
        assert.equal(next.goal, next.achievement.goal);
        assert.equal(isUnlocked(next.achievement, s), false);
      }
  assert.ok(seen > 1000);
});

test("a stat that isn't a number counts as nothing done", () => {
  const next = nextAchievement({ ...ALL, xp: Number.NaN });
  assert.equal(next?.achievement.id, "scholar");
  assert.deepEqual([next?.have, next?.goal], [0, 600]);
  assert.equal(nextAchievement({ ...NONE, packs: -3 })?.have, 0);
});

test("every locale has the unlocked line and the next line, with the same blanks", async () => {
  await Promise.all(LOCALES.map((l) => loadDictionary(l)));
  for (const locale of LOCALES) {
    const said = translate(locale, "dashboard.badgeUnlocked", { title: "TITLE" });
    assert.ok(said.includes("TITLE") && !said.includes("{"), `${locale}: ${said}`);
    const next = translate(locale, "dashboard.nextBadge", { title: "TITLE", have: 41, goal: 97 });
    assert.ok(next.includes("TITLE") && next.includes("41") && next.includes("97") && !next.includes("{"), `${locale}: ${next}`);
    assert.ok(next.indexOf("TITLE") < next.indexOf("41"), `${locale}: the badge is named before its count`);
    for (const line of [said, next]) assert.ok(!line.includes("\u2014"), `${locale}: an em dash in "${line}"`);
    if (locale !== "en") {
      assert.notEqual(said, translate("en", "dashboard.badgeUnlocked", { title: "TITLE" }), `${locale}: English copied over`);
    }
  }
});

test("the dashboard draws the next line from the same stats as the row", () => {
  const page = withoutComments(src("app/dashboard/page.tsx"));
  assert.match(page, /const nextBadge = nextAchievement\(achStats\);/);
  assert.match(page, /unlockedCount\(achStats\)/);
  const at = page.indexOf('t("dashboard.nextBadge"');
  assert.ok(at > 0);
  // Absent, not blank, when every badge is lit.
  assert.match(page.slice(at - 200, at), /\{nextBadge && \(/);
  const call = page.slice(at, closeParen(page, page.indexOf("(", at)));
  assert.match(call, /have: nextBadge\.have/);
  assert.match(call, /goal: nextBadge\.goal/);
});
