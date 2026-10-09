/**
 * The sentence under the signed-in home's heading, as a choice a test can call.
 *
 * A student who studied five days, stayed away for three and came back read
 * the sentence written for an account that has never studied: "Clear today's
 * queue and start a new streak", or "Nothing due. Study any pack today to
 * light your streak." The home held the days they had studied the whole time.
 *
 * The first test is the old ternary, transcribed arm for arm from
 * app/signed-in-home.tsx as it stood, run beside the function over every
 * combination of its inputs: the only rows allowed to differ are the two a
 * returner reads.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { dueMinutes, homeHeroSub, isReturner, type HomeHeroSubInput } from "../lib/home-hero-sub";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** The ternary the home drew before this function existed. */
function before(i: HomeHeroSubInput): string {
  const { dueCount, streak, studiedToday, heldYesterday, atRiskStreak, packsCount } = i;
  const lapsedPack = i.hasLapsedPack;
  return dueCount > 0
    ? streak !== null && streak > 0
      ? studiedToday
        ? "home.dueStreakSafeSub"
        : heldYesterday
          ? "home.dueStreakHeldSub"
          : "home.dueStreakSub"
      : "home.dueNoStreakSub"
    : atRiskStreak !== null
      ? heldYesterday
        ? "home.keepStreakHeldSub"
        : "home.keepStreakSub"
      : packsCount === 0 && !lapsedPack
        ? "home.firstPackSub"
        : streak === null || streak > 0
          ? "home.aheadStreakSub"
          : "home.aheadNoStreakSub";
}

/** Every combination the function can be handed, impossible ones included. */
function everyInput(): HomeHeroSubInput[] {
  const out: HomeHeroSubInput[] = [];
  for (const dueCount of [0, 1, 12])
    for (const streak of [null, 0, 1, 5])
      for (const studiedToday of [false, true])
        for (const heldYesterday of [false, true])
          for (const atRiskStreak of [null, 5])
            for (const packsCount of [null, 0, 3])
              for (const hasLapsedPack of [false, true])
                for (const studiedDays of [null, 0, 1, 40])
                  out.push({ dueCount, streak, studiedToday, heldYesterday, atRiskStreak, packsCount, hasLapsedPack, studiedDays });
  return out;
}

const BASE: HomeHeroSubInput = {
  dueCount: 0,
  streak: 0,
  studiedToday: false,
  heldYesterday: false,
  atRiskStreak: null,
  packsCount: 2,
  hasLapsedPack: true,
  studiedDays: 5,
};

test("every sentence the home drew before is the sentence it draws now, but for a returner's two", () => {
  let moved = 0;
  for (const input of everyInput()) {
    const was = before(input);
    const now = homeHeroSub(input).key;
    const back = isReturner(input) && (was === "home.dueNoStreakSub" || was === "home.aheadNoStreakSub");
    if (!back) {
      assert.equal(now, was, `changed for ${JSON.stringify(input)}`);
      continue;
    }
    moved++;
    assert.equal(now, was === "home.dueNoStreakSub" ? "home.backDueSub" : "home.backAheadSub", JSON.stringify(input));
  }
  assert.ok(moved > 0, "no row reached either returner sentence");
});

test("five days studied, three away and twelve due: the home says welcome back and how many", () => {
  const sub = homeHeroSub({ ...BASE, dueCount: 12, hasLapsedPack: false });
  assert.deepEqual(sub, { key: "home.backDueSub", vars: { count: 12 } });
  assert.equal(
    translate("en", sub.key, sub.vars),
    "Good to see you back. 12 cards are waiting. One session starts a new streak.",
  );
  assert.equal(
    translate("en", "home.backDueSub", { count: 1 }),
    "Good to see you back. 1 card is waiting. One session starts a new streak.",
  );
});

test("the same student with nothing due is welcomed back and told what starts a streak", () => {
  const sub = homeHeroSub(BASE);
  assert.deepEqual(sub, { key: "home.backAheadSub" });
  assert.equal(translate("en", sub.key), "Good to see you back. Nothing is due. Study any pack to start a new streak.");
});

test("an account with no study day keeps the sentences it had", () => {
  assert.equal(homeHeroSub({ ...BASE, dueCount: 12, studiedDays: 0 }).key, "home.dueNoStreakSub");
  assert.equal(homeHeroSub({ ...BASE, studiedDays: 0 }).key, "home.aheadNoStreakSub");
});

test("study days that could not be read greet nobody back", () => {
  assert.equal(homeHeroSub({ ...BASE, dueCount: 12, studiedDays: null }).key, "home.dueNoStreakSub");
  assert.equal(homeHeroSub({ ...BASE, studiedDays: null }).key, "home.aheadNoStreakSub");
});

test("a streak that could not be read is not a streak that ended", () => {
  assert.equal(homeHeroSub({ ...BASE, dueCount: 12, streak: null }).key, "home.dueNoStreakSub");
  assert.equal(homeHeroSub({ ...BASE, streak: null }).key, "home.aheadStreakSub");
});

test("a live streak, a held one and a day already studied are told what they were told", () => {
  const due = { ...BASE, dueCount: 12, streak: 5, hasLapsedPack: false };
  assert.deepEqual(homeHeroSub(due), { key: "home.dueStreakSub", vars: { streak: 5, mins: 2 } });
  assert.deepEqual(homeHeroSub({ ...due, heldYesterday: true }), { key: "home.dueStreakHeldSub", vars: { streak: 5 } });
  assert.deepEqual(homeHeroSub({ ...due, studiedToday: true }), { key: "home.dueStreakSafeSub", vars: { streak: 5, mins: 2 } });
  // Safe is asked before held: a day on record outranks a day forgiven.
  assert.equal(homeHeroSub({ ...due, studiedToday: true, heldYesterday: true }).key, "home.dueStreakSafeSub");
  const none = { ...BASE, streak: 5, atRiskStreak: 5, hasLapsedPack: false };
  assert.equal(homeHeroSub(none).key, "home.keepStreakSub");
  assert.equal(homeHeroSub({ ...none, heldYesterday: true }).key, "home.keepStreakHeldSub");
  assert.equal(homeHeroSub({ ...BASE, streak: 5, studiedToday: true, hasLapsedPack: false }).key, "home.aheadStreakSub");
});

test("a student who has studied today is not welcomed back to a day they are in", () => {
  assert.equal(homeHeroSub({ ...BASE, dueCount: 12, studiedToday: true }).key, "home.dueNoStreakSub");
  assert.equal(homeHeroSub({ ...BASE, studiedToday: true }).key, "home.aheadNoStreakSub");
});

test("a returner with no pack to study is asked to build one, not to study any pack", () => {
  assert.equal(homeHeroSub({ ...BASE, packsCount: 0, hasLapsedPack: false }).key, "home.firstPackSub");
  // The sample is a pack they can study: the lapsed row hands it over.
  assert.equal(homeHeroSub({ ...BASE, packsCount: 0, hasLapsedPack: true }).key, "home.backAheadSub");
});

test("the minutes are six cards to the minute and never under two", () => {
  assert.deepEqual([1, 12, 13, 60].map(dueMinutes), [2, 2, 3, 10]);
  assert.deepEqual(homeHeroSub({ ...BASE, dueCount: 60, streak: 3 }).vars, { streak: 3, mins: 10 });
});

// ---------------------------------------------------------------------------
// The screen

const HOME = withoutComments(src("app/signed-in-home.tsx"));

test("the home draws the function's answer in the one sub-line, fed from what it already holds", () => {
  const open = HOME.indexOf('<p className="mt-3 max-w-[var(--measure)] text-sm sm:text-base leading-relaxed"');
  assert.ok(open > 0, "the hero's sub-line moved or changed its classes; this guard is reading nothing");
  const line = HOME.slice(open, HOME.indexOf("</p>", open));
  assert.match(line, />\s*\{t\(heroSub\.key, heroSub\.vars\)\}\s*$/, "the sub-line draws something other than the function's answer");
  const call = HOME.match(/const heroSub = homeHeroSub\(\{([\s\S]*?)\}\);/);
  assert.ok(call, "the home no longer asks lib/home-hero-sub.ts");
  for (const arg of [
    "dueCount,",
    "streak,",
    "studiedToday,",
    "heldYesterday,",
    "atRiskStreak,",
    "packsCount,",
    "hasLapsedPack: lapsedPack !== null,",
    // A failed read stays null all the way in; an empty set is a real zero.
    "studiedDays: studiedDates === null ? null : studiedDates.size,",
  ]) {
    assert.ok(call[1].includes(arg), `homeHeroSub is not handed ${arg}`);
  }
  for (const key of ["dueNoStreakSub", "aheadNoStreakSub", "dueStreakSub", "keepStreakSub", "firstPackSub", "aheadStreakSub"]) {
    assert.ok(!HOME.includes(`t("home.${key}"`), `home.${key} is chosen on the screen again, beside the function`);
  }
  // No new read: the days come from the one study_sessions request.
  assert.equal(HOME.match(/from\("study_sessions"\)/g)?.length, 1);
});

// ---------------------------------------------------------------------------
// The words

const SLOT = [
  ["home.dueStreakSub", { streak: 5, mins: 3 }],
  ["home.dueStreakSafeSub", { streak: 5, mins: 3 }],
  ["home.dueStreakHeldSub", { streak: 5 }],
  ["home.keepStreakHeldSub", undefined],
  ["home.keepStreakSub", undefined],
  ["home.firstPackSub", undefined],
] as const;

test("both sentences exist in every language, carry the count, and fit the slot they are drawn in", async () => {
  await Promise.all(LOCALES.map((l) => loadDictionary(l)));
  for (const locale of LOCALES) {
    const due = translate(locale, "home.backDueSub", { count: 12 });
    const one = translate(locale, "home.backDueSub", { count: 1 });
    const ahead = translate(locale, "home.backAheadSub");
    // The longest sentence this <p> already draws in this language. The two
    // new ones stay under it, so the hero is never taller than it has been.
    const longest = Math.max(...SLOT.map(([key, vars]) => translate(locale, key, vars).length));
    for (const [name, text] of [["due", due], ["one", one], ["ahead", ahead]] as const) {
      assert.ok(!text.startsWith("home."), `${locale}: ${name} did not resolve`);
      assert.doesNotMatch(text, /[{}]/, `${locale}: ${name} leaves a placeholder unfilled`);
      assert.doesNotMatch(text, /[—–]/, `${locale}: ${name} has a dash`);
      assert.ok(text.length <= longest, `${locale}: ${name} is ${text.length} characters, longer than anything the line draws today (${longest})`);
      if (locale !== "en") assert.notEqual(text, translate("en", name === "ahead" ? "home.backAheadSub" : "home.backDueSub", { count: name === "one" ? 1 : 12 }), `${locale}: ${name} is still English`);
    }
    assert.match(due, /12/, `${locale}: the due line lost the count`);
    assert.match(one, /1/, `${locale}: the one-card line lost the count`);
    assert.notEqual(due, translate(locale, "home.dueNoStreakSub"), `${locale}: the due line is the new-user sentence`);
    assert.notEqual(ahead, translate(locale, "home.aheadNoStreakSub"), `${locale}: the ahead line is the new-user sentence`);
    assert.notEqual(due, ahead);
    // Both open on the same greeting, whatever it is in this language.
    const greeting = ahead.split(/(?<=[.。।])\s*/)[0];
    assert.ok(greeting.length > 3 && due.startsWith(greeting), `${locale}: the two lines greet in different words: ${greeting}`);
  }
});

test("in English both open on the words the review finish uses", () => {
  for (const text of [translate("en", "home.backDueSub", { count: 3 }), translate("en", "home.backAheadSub")]) {
    assert.ok(text.startsWith("Good to see you back. "), text);
    assert.match(text, /new streak\.$/);
  }
});
