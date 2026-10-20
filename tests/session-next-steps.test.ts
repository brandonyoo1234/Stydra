/**
 * The end of a session, and the day it names.
 *
 * Every rating has written a `next_review` since spaced repetition shipped, and
 * until now nothing read one forwards: three screens asked "is this due today?"
 * and no screen ever said when the deck comes back. The summary said spaced
 * repetition would resurface the cards "when they're due" and then closed, on a
 * product whose one durable promise is that it remembers for you.
 *
 * Both halves of the fix are pure and are tested here rather than through a
 * browser: which day to name (lib/next-review.ts) and the link that puts it in
 * a real calendar (lib/calendar-link.ts). The screens are checked by reading
 * them, as everything else in this repo's UI is.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { nextReview } from "../lib/next-review";
import { googleCalendarUrl } from "../lib/calendar-link";
import { dayAfterKey } from "../lib/dates";
import { isIOSAgent } from "../lib/install-boot";
import { isInAppBrowser } from "../lib/webview";
import { block, blockEnd, closeParen, guardsAt, src, tag, tagEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = readFileSync(join(import.meta.dirname, "../app/pack/[id]/page.tsx"), "utf8");
const BLOCK = readFileSync(join(import.meta.dirname, "../components/SessionNextSteps.tsx"), "utf8");

const TODAY = "2026-09-18";

// ── which day comes next ──────────────────────────────────────────────

test("the soonest scheduled day, and how many cards land on it", () => {
  const next = nextReview(
    [
      { card_index: 0, next_review: "2026-09-21" },
      { card_index: 1, next_review: "2026-09-19" },
      { card_index: 2, next_review: "2026-09-19" },
    ],
    TODAY,
  );
  assert.deepEqual(next, { day: "2026-09-19", count: 2 });
});

test("a deck nothing has scheduled says nothing", () => {
  // The summary draws no line rather than inventing one: a pack whose ratings
  // never reached the database has no next day, and naming one is a promise
  // nothing will keep.
  assert.equal(nextReview([], TODAY), null);
  assert.equal(nextReview([{ card_index: 0, next_review: null }], TODAY), null);
  assert.equal(nextReview([{ card_index: 0 }], TODAY), null);
});

test("a rating the database refused schedules nothing", () => {
  // The rule above, on the screen that actually renders the block. The helper
  // is pure and was always right; what fed it was not. `rateCard` applies a
  // refused rating to local state on purpose — interrupting a session over a
  // failed write is worse than a stale count — and that optimistic row used to
  // carry the date too, so a session whose every write was refused still ended
  // on "6 cards come back Thursday" with a calendar button under it. On a pack
  // with no prior ratings the refused write was what drew the line at all.
  //
  // Read out of the source because nothing else can see it: the value is built
  // inside a closure in an event handler, and the only way to reach it at
  // runtime is a signed-in pack page with a database that says no.
  const setter = PAGE.slice(PAGE.indexOf("const { error, created, queued } = await saveCardRating("));
  const row = setter.slice(0, setter.indexOf("incrementReviewedToday"));

  assert.match(
    row,
    /next_review: error \? undefined : nextReview/,
    "the optimistic row carries a next_review the database never accepted, and " +
      "SessionNextSteps reads that array straight back out",
  );
  // And the rest of the rating still lands, which is the half worth keeping.
  assert.match(row, /card_index: cardIndex, ease, review_count: reviewCount/);
});

test("cards that are already overdue are waiting today, not last Tuesday", () => {
  const next = nextReview(
    [
      { card_index: 0, next_review: "2026-09-10" },
      { card_index: 1, next_review: TODAY },
      { card_index: 2, next_review: "2026-12-01" },
    ],
    TODAY,
  );
  // One batch, not two: printing the stored day would put a date in the past
  // under "next review", and counting them apart splits the waiting cards
  // across days that have all already gone.
  assert.deepEqual(next, { day: TODAY, count: 2 });
});

test("a duplicated row is one card", () => {
  // `card_progress` has no unique key everywhere it runs — the whole reason
  // lib/review-queue.ts has `progressForCard` — so a doubled row must not make
  // the summary claim more cards than the deck holds.
  const next = nextReview(
    [
      { card_index: 4, next_review: "2026-09-25" },
      { card_index: 4, next_review: "2026-09-20" },
    ],
    TODAY,
  );
  assert.deepEqual(next, { day: "2026-09-20", count: 1 }, "the contested row was counted twice");
});

test("timestamps are read as the day they fall on", () => {
  // What the column actually holds: `gradeCard` writes a date key, but rows
  // written by older builds carry a full ISO timestamp.
  const next = nextReview([{ card_index: 0, next_review: "2026-09-19T06:00:00.000Z" }], TODAY);
  assert.deepEqual(next, { day: "2026-09-19", count: 1 });
});

// ── the calendar link ─────────────────────────────────────────────────

test("an all-day event ends on the following morning", () => {
  // Google reads the end of an all-day range as exclusive; ending it on its own
  // day is a zero-length event, which some clients drop on import.
  assert.equal(dayAfterKey("2026-09-19"), "2026-09-20");
  assert.equal(dayAfterKey("2026-02-28"), "2026-03-01");
  assert.equal(dayAfterKey("2026-12-31"), "2027-01-01");
});

test("a day that isn't a day builds no link", () => {
  assert.equal(dayAfterKey(""), "");
  assert.equal(googleCalendarUrl({ title: "Review", day: "soon" }), null);
});

test("a stored timestamp lands on the day it falls on, both ends", () => {
  // `exam_dates.exam_date` and `card_progress.next_review` read back as a bare
  // key from a `date` column and as a full timestamp from a `timestamptz` one,
  // and the repo cannot say which it got — so both ends go through lib/dates.
  // The exam's event, which is still the whole day (tests/calendar-link.test.ts
  // has the review's, which is fifteen minutes of it).
  const url = googleCalendarUrl({ title: "Exam", day: "2026-09-19T00:00:00+00:00", allDay: true });
  assert.match(url ?? "", /[?&]dates=20260919\/20260920(&|$)/);
});

test("the link is Google's template form, and the pack link rides in it", () => {
  const url = googleCalendarUrl(
    { title: "Review: Cell biology", day: "2026-09-19", details: "https://stydra.xyz/pack/12?study=1" },
    new Date(2026, 8, 18, 17, 20),
  );
  assert.ok(url !== null);
  assert.ok(url.startsWith("https://calendar.google.com/calendar/render?action=TEMPLATE"));
  assert.match(url, /[?&]dates=20260919T170000\/20260919T171500(&|$)/, "the slash between the dates was form-encoded");
  assert.match(url, /[?&]text=Review%3A%20Cell%20biology(&|$)/);
  assert.match(url, /details=https%3A%2F%2Fstydra\.xyz%2Fpack%2F12%3Fstudy%3D1/);
});

test("a title in a non-Latin script survives the query string", () => {
  // Three of the ten locales aren't in Latin script, and the title is a
  // translated string.
  const url = googleCalendarUrl({ title: "復習：細胞生物学", day: "2026-09-19" });
  assert.ok(url !== null);
  assert.ok(!/[^\x20-\x7E]/.test(url), "an unescaped title went into the URL");
  assert.equal(decodeURIComponent(new URL(url).searchParams.get("text") ?? ""), "復習：細胞生物学");
});

// ── the screens ───────────────────────────────────────────────────────

test("both session summaries end with the block", () => {
  // Measured without comments: the window is how far the block may sit from
  // the buttons, and a paragraph explaining a line is not distance.
  const code = withoutComments(PAGE);
  // The study summary's last row of buttons: a perfect pass has one of its own
  // above it (tests/pack-finish-quiz.test.ts), and the block is under them all.
  const recall = code.indexOf('t("pack.recallAgain")');
  const study = code.lastIndexOf('t("pack.studyAgain")', recall);
  assert.ok(study > 0 && recall > 0, "the two summaries no longer offer another round");
  for (const [name, at] of [["study", study], ["recall", recall]] as const) {
    assert.match(
      code.slice(at, at + 1200),
      /\{nextSteps && [^}]+\n?[^}]*&& \(?\s*<div className="mt-8">\{nextSteps\}<\/div>/,
      `the ${name} summary closes without saying when the deck comes back`,
    );
  }
});

test("the block sits under the buttons and over the price", () => {
  // The order is the decision: another round first, the return block second,
  // the offer last. A price above the schedule is the app asking to be paid
  // before it has said what it will do next.
  for (const again of ['t("pack.studyAgain")', 't("pack.recallAgain")']) {
    const tail = PAGE.slice(PAGE.indexOf(again));
    assert.ok(
      tail.indexOf("{nextSteps}") > 0 && tail.indexOf("{nextSteps}") < tail.indexOf("{offer}"),
      `the offer is drawn above the return block after ${again}`,
    );
  }
});

test("the calendar event points back into a study session", () => {
  assert.match(
    BLOCK, /const backPath = `\/pack\/\$\{packId\}\?study=1`;\s*const back = `\$\{SITE_ORIGIN\}\$\{backPath\}`;/,
    "the event links to a page about the pack rather than to the session",
  );
  assert.match(
    PAGE, /const dealtFromUrl = useRef\(false\);/,
    "nothing on the pack page opens a session from ?study=1, so the link lands on a closed deck",
  );
});

test("the date typed on a summary goes through the pack page's own save path", () => {
  // Two places can set an exam date now, and there is still one function that
  // writes one — so they cannot disagree about what setting a date means, and
  // neither can skip dropping the study plan the previous date bought.
  assert.match(
    PAGE,
    /async function saveExamDateHere\(date: string = examInputHere\): Promise<boolean>/,
    "the write no longer takes the date from its caller",
  );
  assert.match(PAGE, /onSaveExam=\{saveExamDateHere\}/, "the summary writes the date some other way");
  assert.doesNotMatch(
    PAGE, /saveExamDate\(supabase, userId, pack\.id, examInputHere\)/,
    "a second caller reads the panel's own field instead of being handed a date",
  );
});

// ── where the exam date is asked for ──────────────────────────────────

test("the pack screen asks for an exam date above the cards, once", () => {
  // It used to be asked for in one place only: the Study plan section, which
  // sits below the whole flashcard list — on a pack of forty cards, a long
  // scroll past the last thing anyone reads. An exam date is the strongest
  // reason a student has to come back, and both screens that count down to one
  // can only count down to a date somebody typed.
  const asks = [...PAGE.matchAll(/t\("pack\.setExamPrompt"\)/g)];
  assert.equal(asks.length, 1, "two places ask for the same date");
  assert.ok(
    asks[0].index < PAGE.indexOf("<FlashcardItem"),
    "the ask is still below the flashcard list",
  );
  // And the section it came out of is about a date that exists now: a heading
  // and a blurb over an empty space is not a second place to ask.
  assert.match(PAGE, /\{!editMode && examDate && \(/, "the study plan section draws with no date");
});

// ── inside an app's browser ───────────────────────────────────────────
//
// Three quarters of paid traffic reads this block inside Instagram's browser.
// It used to end there on "Tap Share, then Add to Home Screen" — an item that
// share sheet does not have — while the sentence that is true there, how to
// get back to this account from a real browser, was written, translated, and
// mounted only on a home screen a finished session never reaches.

const CODE = withoutComments(BLOCK);
const HINT = withoutComments(src("components/BrowserHint.tsx"));

const SAFARI_IOS =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";

/** iPhones in the browsers a Meta or TikTok advert opens — the same strings tests/webview.test.ts reads. */
const IN_APP_IOS: [string, string][] = [
  ["Instagram",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 331.0.0.36.90 (iPhone14,5; iOS 17_5; en_US)"],
  ["Facebook",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/468.0.0.47.107;FBBV/604613559;FBDV/iPhone14,5]"],
  ["Threads",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Barcelona 331.0.0.36.90 (iPhone14,5; iOS 17_5; en_US; en; scale=3.00; 1170x2532; 592958734)"],
  ["TikTok",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_35.0.0 JsSdk/2.0 NetType/WIFI Channel/App Store ByteLocale/en Region/US isDarkMode/0 WKWebView/1 RevealType/Dialog BytedanceWebview/d8a21c6"],
];

/**
 * The iOS line's initializer, lifted out of the component and run, so the
 * question it asks is answered rather than restated. `new Function` parses
 * JavaScript, so the one cast comes out; the detectors handed in are the
 * real ones, and a rewrite that moves the question somewhere this cannot
 * find fails here rather than passing by not looking.
 */
function iosHintFor(userAgent: string, standalone = false): boolean {
  const at = CODE.indexOf("const [iosHint] = useState(");
  assert.ok(at >= 0, "the iOS line no longer decides itself in a lazy initializer");
  const open = at + "const [iosHint] = useState".length;
  const init = CODE.slice(open + 1, closeParen(CODE, open) - 1)
    .replace(" as unknown as { standalone?: boolean }", "")
    .replace(/,\s*$/, "");
  return new Function("navigator", "window", "isIOSAgent", "isInAppBrowser", `return (${init})();`)(
    { userAgent, standalone },
    { matchMedia: () => ({ matches: false }) },
    isIOSAgent,
    isInAppBrowser,
  ) as boolean;
}

test("the install line is never offered inside an app's browser", () => {
  // The control first: in Safari it is still the one true thing to say, and
  // an installed app is not told to install itself.
  assert.equal(iosHintFor(SAFARI_IOS), true, "Safari on an iPhone lost the install line");
  assert.equal(iosHintFor(SAFARI_IOS, true), false, "the installed app is told to install itself");
  for (const [name, ua] of IN_APP_IOS) {
    assert.equal(isIOSAgent(ua), true, `the ${name} fixture is not an iPhone, so it proves nothing`);
    assert.equal(
      iosHintFor(ua), false,
      `${name}'s browser is told to "Add to Home Screen", which its share sheet does not have`,
    );
  }
  // And the sentence is printed from behind that answer and nowhere else.
  const gate = CODE.indexOf("{iosHint && (");
  assert.ok(gate >= 0, "the iOS line is no longer drawn on iosHint");
  assert.equal(CODE.split('t("pwa.iosHint")').length, 2, "the iOS line is printed more than once");
  assert.ok(block(CODE, gate).includes('t("pwa.iosHint")'), "the iOS line is printed outside its gate");
});

test("an app's browser is told the way back instead, straight under the date", () => {
  assert.match(CODE, /import \{ BrowserHint \} from "@\/components\/BrowserHint";/);
  const at = CODE.indexOf("<BrowserHint");
  assert.ok(at >= 0, "the end of a session says nothing that works to a student inside Instagram");
  assert.equal(CODE.split("<BrowserHint").length, 2, "the way back is drawn twice in one block");
  const hint = tag(CODE, at);
  assert.match(
    hint, /\bvariant="return"/,
    "the strip for somebody who has an account, with its own dismissal, is the one this screen needs",
  );
  assert.match(hint, /\bembedded\b/, "the strip draws a panel inside this block's box");
  // One sentence and the button: the date above it is the reason, and the
  // whole panel's heading and two paragraphs pushed Copy link to y901 of an
  // 844px Instagram view at 390.
  assert.match(hint, /\scompact(?:=\{true\})?(?=\s|\/?>)/, `the way back is the whole panel again: ${hint}`);
  // Unconditional. It returns null outside an app's browser on its own, and a
  // condition in front of it is a second opinion that can only disagree —
  // `iosHint &&` there would be false in exactly the browsers it is for.
  assert.doesNotMatch(CODE, /(&&|\?|\|\|)\s*\(?\s*<BrowserHint/, "the way back is drawn behind a condition");
  assert.deepEqual(guardsAt(CODE, at), [], "the way back is drawn inside somebody else's condition");
  // Straight after the date line — nothing but a stripped comment between —
  // and so above the exam row, the calendar links and the reminder offer,
  // each of which pushed it past the fold at the bottom of the block.
  const date = CODE.indexOf("{next && (");
  assert.ok(date >= 0, "the block no longer draws the day it comes back");
  assert.match(CODE.slice(blockEnd(CODE, date), at), /^(?:\s|\{\s*\})*$/,
    "something is drawn between the date and the way back");
  for (const later of ['t("pack.setExamPrompt")', "<NewTabLink", "<PushAsk", "{iosHint && ("]) {
    assert.ok(at < CODE.indexOf(later), `the way back sits under ${later}`);
  }
});

/**
 * The calendar rows' question, lifted out and run the way `iosHintFor` runs
 * the iOS line's: whether this browser is one lib/webview.ts knows.
 */
function inAppFor(userAgent: string): boolean {
  const at = CODE.indexOf("const [inApp] = useState(");
  assert.ok(at >= 0, "the calendar rows no longer ask about the browser in a lazy initializer");
  const open = at + "const [inApp] = useState".length;
  const init = CODE.slice(open + 1, closeParen(CODE, open) - 1).replace(/,\s*$/, "");
  return new Function("navigator", "isInAppBrowser", `return (${init})();`)({ userAgent }, isInAppBrowser) as boolean;
}

test("inside an app's browser the calendar links give way; everywhere else they are as they were", () => {
  // The control first: Safari keeps them.
  assert.equal(inAppFor(SAFARI_IOS), false, "Safari lost the calendar links");
  for (const [name, ua] of IN_APP_IOS) {
    assert.equal(inAppFor(ua), true, `${name}'s browser is still sent to a Google sign-in it cannot finish`);
  }
  // Both links behind it, and behind nothing else new: outside an app's
  // browser the row is drawn on exactly what it was drawn on before.
  for (const link of ['t("pack.addReviewToCalendar")', 't("pack.addExamToCalendar")']) {
    const heads = guardsAt(CODE, CODE.indexOf(link)).map((h) => h.replace(/\s+/g, " ").trim());
    assert.ok(heads.some((h) => h.startsWith("!sample && !inApp && (review || examUrl) && ( <div ")),
      `${link} is not drawn on the calendar row's gate: ${heads.join(" | ")}`);
  }
  // And only the calendar row asks. The exam date feeds the study plan and the
  // countdown in any browser; the date line is the reason for the way back.
  assert.equal(CODE.split(/\binApp\b/).length - 1, 2, "something other than the calendar row now hides in an app's browser");
});

test("the sample's block is the day it comes back, and no exam or calendar", () => {
  // Nobody sits an exam on our deck, and an event in their diary books them
  // back into ours. Every control that asks for either sits behind `!sample`;
  // the date line and the reminder offer do not.
  const gated = (needle: string) => {
    const at = CODE.indexOf(needle);
    assert.ok(at >= 0, `${needle} is no longer in the block`);
    return guardsAt(CODE, at).some((head) => /(?:^|&&)\s*!sample\s*&&/.test(head));
  };
  assert.ok(gated('t("pack.setExamPrompt")'), "the sample's summary still asks for an exam date");
  assert.ok(gated('type="date"'), "the sample's summary can still open the exam-date field");
  for (const link of ['t("pack.addReviewToCalendar")', 't("pack.addExamToCalendar")']) {
    assert.ok(gated(link), `the sample's summary still offers ${link}`);
  }
  assert.ok(!gated('t("pack.nextReviewCards"'), "the sample's summary lost the day it comes back");
  assert.ok(!gated("<PushAsk"), "the sample's summary lost the reminder offer");
});

test("embedded, the strip is a section of the box, and every other page keeps its frame", () => {
  // globals.css: "Never a panel inside a panel." The frame is read out of the
  // region's className and run for every combination the component can reach.
  const region = tag(HINT, HINT.lastIndexOf("<div", HINT.indexOf('role="region"')));
  const attr = region.indexOf("className={");
  assert.ok(attr >= 0, "the strip's frame is no longer one className expression");
  const expr = block(region, attr + "className=".length).slice(1, -1);
  const frame = new Function("embedded", "detailed", `return (${expr});`) as
    (embedded: boolean, detailed: boolean) => string;

  for (const detailed of [true, false]) {
    const classes = frame(true, detailed).split(/\s+/);
    assert.ok(!classes.includes("panel"), "embedded, the strip draws a second box inside the first");
    for (const layout of ["mx-auto", "mb-4", "mt-8", "max-w-3xl"]) {
      assert.ok(!classes.includes(layout), `embedded, the strip still lays itself out as a page (${layout})`);
    }
  }
  // The four pages that drew it before draw exactly what they drew.
  assert.equal(frame(false, true), "panel mx-auto mb-4 max-w-3xl px-4 py-3");
  assert.equal(frame(false, false), "panel mx-auto mt-8 max-w-3xl px-4 py-3");
  for (const page of ["app/signed-in-home.tsx", "app/auth/page.tsx", "app/try/page.tsx", "app/voice-tutor/page.tsx"]) {
    const source = withoutComments(src(page));
    const tagAt = source.indexOf("<BrowserHint");
    assert.ok(tagAt >= 0, `${page} no longer draws the strip`);
    assert.doesNotMatch(tag(source, tagAt), /\bembedded\b/, `${page} changed frame`);
  }
});

// ── the reminder offer, straight under the day ────────────────────────

/**
 * The offer's gate, lifted out and run: whether the wrapper is drawn at all.
 * PushAsk asks the same question of itself; the block asks it again so the row
 * can hold its height, and so there is no empty margin where it draws nothing.
 */
function pushOfferedFor(userId: string | null, support: string, dismissed: boolean): boolean {
  const at = CODE.indexOf("const [pushOffered] = useState(");
  assert.ok(at >= 0, "the reminder offer's gate is no longer a lazy initializer in the block");
  const open = at + "const [pushOffered] = useState".length;
  const init = CODE.slice(open + 1, closeParen(CODE, open) - 1).replace(/,\s*$/, "");
  return new Function("userId", "pushSupport", "pushDismissed", `return (${init})();`)(
    userId, () => support, () => dismissed,
  ) as boolean;
}

test("the reminder offer sits straight under the way back, above the exam row and the calendar links", () => {
  // At the bottom of the block it stood at y704 of a 740px Android view at
  // 360, under two secondary actions, and push is the one reminder that
  // reaches that phone. Under the way-back strip, which is never drawn with it.
  const ask = CODE.indexOf("<PushAsk");
  assert.ok(ask >= 0, "the block no longer offers reminders");
  assert.equal(CODE.split("<PushAsk").length - 1, 1, "the block offers reminders twice");
  const hint = CODE.indexOf("<BrowserHint");
  assert.ok(hint >= 0 && hint < ask, "the reminder offer moved above the way back");
  for (const later of ['t("pack.setExamPrompt")', 'type="date"', "<NewTabLink", 't("pack.addReviewToAppleCalendar")', "{iosHint && ("]) {
    const at = CODE.indexOf(later);
    assert.ok(at >= 0, `${later} is no longer in the block`);
    assert.ok(ask < at, `the reminder offer still sits under ${later}`);
  }
  // Nothing but the wrapper's gate between the strip and the offer's row.
  const between = CODE.slice(tagEnd(CODE, hint), CODE.lastIndexOf("<div", ask));
  assert.match(between, /^(?:\s|\{\s*\})*\{\s*pushOffered\s*&&\s*\(\s*$/, `something is drawn between the way back and the offer: ${between}`);
});

test("the reminder offer holds its height once pressed, and draws no wrapper where there is no offer", () => {
  const ask = CODE.indexOf("<PushAsk");
  const heads = guardsAt(CODE, ask).map((h) => h.replace(/\s+/g, " ").trim());
  assert.ok(heads.some((h) => /^pushOffered &&/.test(h)), `the offer's row is not behind its own gate: ${heads.join(" | ")}`);
  // Signed out, unsupported, denied, granted or already answered: no wrapper, no gap.
  assert.equal(pushOfferedFor("u1", "ready", false), true, "a browser that can ask is not offered reminders");
  assert.equal(pushOfferedFor(null, "ready", false), false, "a row is drawn with nobody to remind");
  assert.equal(pushOfferedFor("u1", "ready", true), false, "a row is drawn after a no");
  for (const support of ["unsupported", "on", "denied"]) {
    assert.equal(pushOfferedFor("u1", support, false), false, `a row is drawn when push is ${support}`);
  }
  // Every press inside the row is caught on the way down, before PushAsk's
  // own handler, and the row is pinned at the height it had then, so "Not
  // now" or the grant does not pull the exam button up under the finger.
  const wrap = tag(CODE, CODE.lastIndexOf("<div", ask));
  assert.match(wrap, /onClickCapture=\{\(e\)\s*=>\s*setPushHeld\(e\.currentTarget\.getBoundingClientRect\(\)\.height\)\}/,
    `the offer's row is not measured on the press: ${wrap}`);
  assert.match(wrap, /style=\{pushHeld === null \? undefined : \{ minHeight: pushHeld \}\}/,
    `the offer's row does not hold the measured height: ${wrap}`);
  assert.match(CODE, /const \[pushHeld, setPushHeld\] = useState<number \| null>\(null\);/, "the held height is not state that starts unset");
  assert.match(wrap, /className="mt-3"/, "the offer's row lost its margin");
  // The margin is the row's, once: PushAsk inside it takes none of its own.
  assert.doesNotMatch(tag(CODE, ask), /className=/, "the offer carries a second margin inside its row");
});
