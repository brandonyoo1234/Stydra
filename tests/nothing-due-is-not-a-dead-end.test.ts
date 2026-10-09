/**
 * What the app offers a student who came back and has nothing due.
 *
 * Every retention lever this project owns points at one of three screens, and
 * on the day a student actually followed one, all three of them ended in a
 * shrug:
 *
 *   1. The nightly push. `pushKindFor` sends "streak" only to an account with
 *      *nothing* due — that is the whole point of the kind — and its link goes
 *      to /review. /review's empty state said "All caught up" over a single
 *      "Back to dashboard" button. The notification whose entire claim is that
 *      one quick review keeps the streak alive landed on the one screen in the
 *      app with no card to rate, and nothing there writes a study day, so the
 *      streak it was sent to save broke anyway.
 *   2. The home hero. `atRiskStreak` offers "Study anyway" on the day before a
 *      streak breaks. The day *after* it broke, the subtitle still read "Study
 *      any pack today to light your streak" while the one bright button said
 *      "+ New pack" — asking a student who has just lost a streak to start
 *      over from an upload screen.
 *   3. The calendar event the session summary writes, dated the day
 *      `next_review` says cards come due. It opens /pack/{id}?study=1, which
 *      dealt `resumeOrderOf` — the unrated cards first. A finished pack has
 *      none, so that deck degenerates to the whole pack from card one: a
 *      sixty-card session in answer to a reminder about nine cards, which also
 *      rewrites the schedule the reminder exists to serve.
 *
 * None of the three has a runtime harness — two are screens and the third is a
 * cron pass over Supabase — so each is pinned against its own source here, the
 * way tests/blank-cards.test.ts pins the overlays on the same pack screen.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCALES } from "../lib/i18n/config";
import { loadDictionary, translate } from "../lib/i18n";
import { todayDeckFor } from "../lib/review-queue";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const REVIEW = withoutComments(src("app/review/page.tsx"));
const HOME = withoutComments(src("app/signed-in-home.tsx"));
const PACK = withoutComments(src("app/pack/[id]/page.tsx"));
const SEND = withoutComments(src("lib/push-send.ts"));

// ── 1. the screen the streak push points at ───────────────────────────────
test("the empty review queue offers a pack to study, not just a way out", () => {
  const empty = REVIEW.indexOf("review.allCaughtUp");
  assert.ok(empty > 0, "the empty state moved; this guard is reading the wrong screen");
  const card = REVIEW.slice(empty, empty + 1400);
  assert.match(card, /studyPack &&/, "nothing in the empty state is conditional on there being a pack");
  assert.match(card, /\/pack\/\$\{studyPack\.id\}\?study=1/, "the offer does not open a study session");
  assert.match(card, /review\.studyAnyway/, "the offer has no label");
});

test("the way out keeps its place, and loses the glow when there is something better", () => {
  // Two bright buttons is no recommendation at all, and the one that means
  // "leave" must not be the one that looks like the answer.
  const exit = REVIEW.indexOf("review.backToDashboard");
  assert.ok(exit > 0, "the exit is gone — an empty queue with no way out is worse than the dead end");
  const around = REVIEW.slice(Math.max(0, exit - 400), exit);
  assert.match(around, /studyPack \? "btn-ghost" : "btn-glow"/, "the exit's weight does not follow the offer");
});

test("the pack offered is one with a card in it", () => {
  // `readStudyPacks` rows are every pack, newest first, and an empty one is a
  // pack — dealing it would answer the push with a session of nothing.
  const set = REVIEW.indexOf("setStudyPack(");
  assert.ok(set > 0, "the pack is never chosen");
  assert.match(
    REVIEW.slice(set, set + 200),
    /studyableCards\(p\)\.length > 0/,
    "the first pack is taken whether or not it has cards",
  );
});

// ── 2. the home hero on the day after ─────────────────────────────────────
test("a broken streak is offered a card, not an upload form", () => {
  const at = HOME.indexOf("const lapsedPack");
  assert.ok(at > 0, "the lapsed branch is gone");
  const decl = HOME.slice(at, HOME.indexOf(";", at));
  // Each of these is a reason the *other* branches already cover this reader,
  // and dropping any one of them steals a student from a better offer.
  for (const guard of ["!loadFailed", "dueCount === 0", "!studiedToday", "atRiskStreak === null"]) {
    assert.ok(decl.includes(guard), `the lapsed branch no longer checks ${guard}`);
  }
  // `streak === 0`, not `streak !== null`: null is a read that failed, and a
  // failed read must not be reported to a student as a lost streak.
  assert.match(decl, /streak === 0/, "a failed streak read counts as a broken streak");
});

test("the lapsed hero leads with the study link and keeps New pack beside it", () => {
  const at = HOME.indexOf("lapsedPack ? (");
  assert.ok(at > 0, "the lapsed branch renders nothing");
  const arm = HOME.slice(at, HOME.indexOf(") : (", at));
  assert.match(arm, /btn-glow[\s\S]*home\.keepStreakCta/, "the study link is not the bright one");
  assert.match(arm, /\?study=1/, "the bright button does not deal a card");
  // "+ New pack", or "Create your first pack" when the pack under "Study
  // anyway" is the sample and the student has built nothing —
  // tests/sample-only-home.test.ts holds that half.
  assert.match(arm, /btn-ghost[^>]*>\s*\{packsCount === 0 && !loadFailed \? t\("home\.createFirstPack"\) : t\("home\.newPackPlus"\)\}/,
    "'+ New pack' lost its place");
});

// ── 3. what a calendar reminder opens ─────────────────────────────────────
// The ?study=1 effect, from the line that builds today's deck to the deal.
function studyLinkEffect(): string {
  const at = PACK.indexOf("const todays = todayDeckFor(");
  assert.ok(at > 0, "?study=1 no longer builds today's deck");
  return PACK.slice(at, PACK.indexOf("params.delete(\"study\")", at));
}

test("a scheduled arrival is dealt the cards it was scheduled for", () => {
  // A pack rated all the way through, three cards come due: the calendar event
  // opens on those three and nothing else, due first being all there is.
  const cards = Array.from({ length: 12 }, (_, i) => ({ question: `q${i}`, answer: `a${i}` }));
  const pack = { id: 7, title: "Bio", flashcards: cards };
  const progress = cards.map((_, i) => ({ card_index: i, review_count: 2, ease: "medium" as const,
    next_review: i < 3 ? "2026-10-01" : "2026-10-09" }));
  const deck = todayDeckFor(pack, progress, "2026-10-02");
  assert.deepEqual(deck?.map((c) => c.cardIndex), [0, 1, 2], "the deck is not the due cards");
  assert.ok(deck?.every((c) => !c.isNew), "a finished pack's arrival was dealt a new card");
  const effect = studyLinkEffect();
  assert.match(effect, /todayDeckFor\(row, cardProgress, localDateKey\(\)\)/, "the link deals some other deck");
  // Today by the reader's clock. The calendar event was written by the same
  // browser, and a server key would open the wrong day for half the world.
  assert.ok(!effect.includes("dayKey("), "the due day is read from something other than this browser");
});

test("a pack never rated, or with nothing due and nothing unseen, still gets the whole pack", () => {
  // Today's deck replaces the resume only where there is a today to deal.
  // Without one, `resumeOrderOf` — unseen first, then the rest — stays the
  // answer, and on a first session that is the whole pack from card one.
  const effect = studyLinkEffect();
  assert.match(effect, /setStudyDeal\(todays \? todayDealOf\(todays\) : \{ pairs: deck, kind: "all" \}\)/,
    "the fallback to the whole pack is gone");
  const at = PACK.indexOf("const deck = resumeOrderOf(row, cardProgress);");
  assert.ok(at > 0 && at < PACK.indexOf("const todays = todayDeckFor("), "the fallback deck is not the resume order");
  const cards = Array.from({ length: 5 }, (_, i) => ({ question: `q${i}`, answer: `a${i}` }));
  assert.equal(todayDeckFor({ id: 1, title: "t", flashcards: cards }, [], "2026-10-02"), null,
    "a pack nobody has rated was handed a today deck");
  const notDue = cards.map((_, i) => ({ card_index: i, review_count: 1, next_review: "2026-10-05" }));
  assert.equal(todayDeckFor({ id: 1, title: "t", flashcards: cards }, notDue, "2026-10-02"), null,
    "a pack with nothing due and nothing unseen was handed an empty deck");
});

test("the due session is labelled as the due session", () => {
  // The heading is what makes the deck checkable: a student told "Due for
  // review (9)" can count the nine. Labelling a nine-card deck "All cards"
  // would be the same lie in the other direction — and so would calling a deck
  // with new cards in it "due".
  assert.match(PACK, /kind: cards\.some\(\(c\) => c\.isNew\) \? "today" : "due"/, "the due deal has no kind of its own");
  assert.match(PACK, /studyDeal\.kind === "due"\s*\n?\s*\? t\("pack\.dueTodayLabel"/, "the due deck borrows another heading");
  assert.match(PACK, /studyDeal\.kind === "today"\s*\n?\s*\? t\("pack\.todayLabel"/, "today's deck borrows another heading");
});

// ── 4. whose day "studied today" is ───────────────────────────────────────
test("a student east of the server has not missed a day this job started", () => {
  // The cron runs at 14:00 UTC. Everything from UTC+10 east is already on
  // tomorrow, so an Auckland student who cleared their queue past midnight
  // wrote *tomorrow's* key — and a `days.includes(today)` read called that
  // "hasn't studied" and sent them the streak-ends-tonight push thirty minutes
  // later, which is exactly the lie `pushKindFor` exists to refuse.
  // The rule moved to `studiedTodayOn` in lib/reminder-queue.ts when the mail
  // began asking the same question, so this pins both halves: the push pass
  // asks it of this job's day, and the rule still makes the allowance.
  const at = SEND.indexOf("studiedTodayOn(days, input.today)");
  assert.ok(at > SEND.indexOf("runPushSends"), "the push decision no longer reads a study day");
  const QUEUE = withoutComments(src("lib/reminder-queue.ts"));
  const from = QUEUE.indexOf("export function studiedTodayOn(");
  assert.ok(from !== -1, "the shared rule is gone");
  const line = QUEUE.slice(from, QUEUE.indexOf("\n}", from));
  assert.match(line, /days\.includes\(today\)/, "today is no longer a study day");
  assert.match(line, /days\.includes\(dayAfterKey\(today\)\)/, "tomorrow's key is not accepted");
  // Tomorrow and no further. The allowance can only ever suppress a push, and
  // a wider one starts suppressing them for days a student really did miss.
  assert.ok(!line.includes("shiftDays"), "the window is wider than one day");
});

test("the once-a-day mark stays the server's own key", () => {
  // The allowance is about reading a key a browser wrote. The mark is a key
  // this process writes and this process compares, on both sides — if it
  // drifted with the reader, an account could be pushed twice in one night, or
  // the read could match a day the write never made and silence the channel.
  assert.match(SEND, /pushSentDayFrom\(u\.appMetadata\) === input\.today/, "the mark is read against a browser's day");
  assert.match(SEND, /notePushSent\(input\.admin, u\.id, input\.today,/, "the mark is written on a browser's day");
});

// ── the label the new offer needs ─────────────────────────────────────────
test("every locale can say 'Study anyway' on the review screen", async () => {
  for (const locale of LOCALES) {
    await loadDictionary(locale);
    assert.notEqual(
      translate(locale, "review.studyAnyway"), "review.studyAnyway",
      `${locale} has no review.studyAnyway`,
    );
  }
});
