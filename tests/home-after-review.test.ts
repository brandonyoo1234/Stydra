/**
 * Two rules about the signed-in home's first screen on a phone.
 *
 * One: a student who has done today's review and owns a pack is offered a quiz
 * on it. The two rows that hand a student their own pack ("Study anyway", for a
 * streak about to end and for one already gone) both need a day with no study
 * in it, so the student who did study fell to the last row of the hero:
 * "+ New pack" in the bright button and "Browse packs" beside it, under "All
 * clear" and, with an exam set, right under the exam's countdown. With an exam
 * the quiz on that pack is the bright button; with none, "+ New pack" keeps
 * the glow and the quiz stands beside it. A student holding only the sample,
 * or nothing, keeps the row they had.
 *
 * Two: on a day with something to do the phone's plan banner is drawn under
 * the Today panel and not over it. At 320x568 the banner is 120px, and above
 * the panel it put "Start review" at y654 to 698, off the first screen. On a
 * day with nothing to do it stays where it was. It is one element either way.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { guardsAt, src, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const HOME = "app/signed-in-home.tsx";
const S = withoutComments(src(HOME));
const squash = (s: string) => s.replace(/\s+/g, " ").trim();

// ── the pack the quiz is on ────────────────────────────────────────────────

type Pack = { id: number; title: string; cards: number } | null;
type Exam = { packId: number; title: string; days: number } | null;

/** The home's own question, lifted out and run: the initializer of `quizPackId`. */
function quizPackFor(a: { loadFailed?: boolean; packsCount: number | null; newestPack: Pack; nextExam?: Exam }): number | null {
  const decl = /const quizPackId: number \| null =([^;]+);/.exec(S);
  assert.ok(decl, "the home no longer decides the quiz's pack in `quizPackId`");
  return new Function("loadFailed", "packsCount", "newestPack", "nextExam", `return (${decl[1]});`)(
    a.loadFailed ?? false, a.packsCount, a.newestPack, a.nextExam ?? null,
  ) as number | null;
}

const OWN: Pack = { id: 4240, title: "Cellular respiration", cards: 20 };
const SAMPLE: Pack = { id: 7, title: "Photosynthesis (sample pack)", cards: 16 };

test("the quiz is on the pack the exam is for, and on the newest pack without one", () => {
  assert.equal(quizPackFor({ packsCount: 2, newestPack: OWN, nextExam: { packId: 55, title: "Organic chemistry", days: 9 } }), 55,
    "the quiz under an exam's countdown is on some other pack");
  assert.equal(quizPackFor({ packsCount: 2, newestPack: OWN }), 4240);
});

test("a student holding only the sample, or nothing, or an unread library is not offered a quiz", () => {
  assert.equal(quizPackFor({ packsCount: 0, newestPack: SAMPLE }), null,
    "a sample-only student lost the first-pack button to a quiz on our deck");
  assert.equal(quizPackFor({ packsCount: 0, newestPack: SAMPLE, nextExam: { packId: 7, title: "x", days: 3 } }), null,
    "an exam date on the sample turned the first-pack row into the quiz row");
  assert.equal(quizPackFor({ packsCount: 0, newestPack: null }), null);
  assert.equal(quizPackFor({ packsCount: null, newestPack: OWN }), null, "a library that could not be counted is quizzed");
  assert.equal(quizPackFor({ loadFailed: true, packsCount: 3, newestPack: OWN }), null,
    "a failed read offers a quiz beside the could-not-load message");
  assert.equal(quizPackFor({ packsCount: 1, newestPack: { ...OWN, cards: 0 } }), null,
    "a pack with every card removed is offered as a quiz");
});

// ── the hero's last rows ───────────────────────────────────────────────────

/** Every `<Link>` in `s` that is a button: where it goes, which button, what it says. */
function buttons(s: string): string[] {
  const out: string[] = [];
  for (const m of s.matchAll(/<Link\b/g)) {
    const open = tag(s, m.index);
    const href = /href=(?:"([^"]+)"|\{`([^`]+)`\})/.exec(open);
    const kind = /className="(btn-glow|btn-ghost)\b/.exec(open);
    const key = /^[^<]*?\{t\("([^"]+)"\)\}/.exec(s.slice(m.index + open.length));
    assert.ok(href && kind && key, `not a button this test can read: ${squash(open)}`);
    out.push(`${kind[1]} ${href[1] ?? href[2]} ${key[1]}`);
  }
  return out;
}

const QUIZ_ROW = ") : quizPackId !== null ? (";
const quizRow = S.indexOf(QUIZ_ROW);
// The row a student with no pack of their own still gets: it opens at the
// first-pack ternary, which nothing above it in the hero's last branch draws.
const FIRST_PACK_ROW = "{packsCount === 0 && !loadFailed ? (";
const firstPackRow = S.indexOf(FIRST_PACK_ROW, quizRow);

test("after today's review the last row of the hero is the quiz row, for a student who owns a pack", () => {
  assert.ok(quizRow >= 0, "the hero has no row for a student whose review is done and who owns a pack");
  assert.equal(S.indexOf(QUIZ_ROW, quizRow + 1), -1, "the quiz row is drawn twice");
  // Below the rows that still have something to study today, and above the one
  // that does not.
  const due = S.indexOf("{dueCount > 0 ? (", S.indexOf('<div className="mt-6 flex flex-wrap gap-3">'));
  const lapsed = S.indexOf(") : lapsedPack ? (", due);
  assert.ok(due >= 0 && lapsed > due && quizRow > lapsed && firstPackRow > quizRow,
    "the quiz row is not the hero's last row before the first-pack one");
  // Both halves of it are inside the buttons' row and nothing else gates them.
  assert.equal(squash(S.slice(quizRow + QUIZ_ROW.length, S.indexOf("<Link", quizRow)).replace(/\{\s*\}/g, "")), "nextExam ? ( <>",
    "the order of the two buttons is not decided by the exam");
});

test("with an exam the quiz is the bright button; with none it is \"+ New pack\"", () => {
  const row = S.slice(quizRow, firstPackRow);
  assert.deepEqual(buttons(row), [
    // nextExam
    "btn-glow /quiz/${quizPackId} upload.takeQuiz",
    "btn-ghost /upload home.newPackPlus",
    // no exam
    "btn-glow /upload home.newPackPlus",
    "btn-ghost /quiz/${quizPackId} upload.takeQuiz",
  ]);
  const second = row.indexOf(") : (");
  assert.ok(second > row.indexOf("upload.takeQuiz") && second < row.lastIndexOf("btn-glow"),
    "the two orders are not the two halves of one ternary");
  assert.doesNotMatch(row, /home\.browsePacks|\/dashboard/, "\"Browse packs\" is back beside the quiz");
});

test("a student with no pack of their own keeps the first-pack button and \"Browse packs\"", () => {
  const rest = S.slice(firstPackRow, S.indexOf("</div>", firstPackRow));
  assert.deepEqual(buttons(rest), [
    "btn-glow /upload home.createFirstPack",
    "btn-glow /upload home.newPackPlus",
    "btn-ghost /dashboard home.browsePacks",
  ]);
  const at = S.indexOf('t("home.browsePacks")');
  assert.ok(at > firstPackRow, "\"Browse packs\" moved out of the last row");
  assert.ok((guardsAt(S, at)[0] ?? "").trim().startsWith("(libraryCount === null || libraryCount > 0 || loadFailed) && ("));
  assert.doesNotMatch(rest, /\/quiz\//, "the quiz reached the row of a student who owns no pack");
});

// ── the phone's plan banner ────────────────────────────────────────────────

const BANNER = "className={`sm:hidden rounded-xl p-4 flex items-center gap-3";
const banner = S.indexOf(BANNER);

/** Just past the `</div>` closing the `<div` at `open`. */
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

test("the phone banner is one element, sold to a free account that owns a pack", () => {
  assert.ok(banner >= 0, "the phone's plan banner is gone from the home");
  assert.equal(S.indexOf(BANNER, banner + 1), -1, "the phone banner is drawn twice");
  assert.equal(S.split("sm:hidden").length - 1, 1, "a second phone-only element this test has not seen");
  const link = S.lastIndexOf("<Link", banner);
  const open = squash(tag(S, link));
  assert.match(open, /^<Link href="\/upgrade" className=/, open);
  assert.equal((guardsAt(S, link)[0] ?? "").trim(), "sellsPlan && (");
  const body = S.slice(link, S.indexOf("</Link>", link));
  assert.match(body, /t\("home\.planBannerTitle"\)/);
  assert.match(body, /t\("home\.planBannerSub"\)/);
  // One title in the phone banner, one in the banner proper under the toolkit.
  assert.equal(S.split('t("home.planBannerTitle")').length - 1, 2);
  assert.ok(S.indexOf('t("home.planBannerTitle")') > link, "the banner proper now comes before the phone's");
});

test("a day with something to do is cards due or a streak that ends tonight", () => {
  assert.match(S, /const todayHasWork = dueCount > 0 \|\| atRiskStreak !== null;/);
});

test("the banner is under the Today panel on a day with something to do, and over it otherwise", () => {
  const HERO = '<div className="rounded-xl p-6 sm:p-8"';
  const COLUMN = '<div className="min-w-0 flex flex-col gap-5">';
  const column = S.indexOf(COLUMN);
  const hero = S.indexOf(HERO);
  assert.ok(column >= 0 && hero > column, "the Today panel is no longer the first thing in the action column");
  assert.equal(squash(S.slice(column + COLUMN.length, hero).replace(/\{\s*\}/g, "")), "",
    "something is written above the Today panel in its column");

  // Written after the panel, in the same flex column, so that is where it is
  // drawn when nothing moves it.
  const link = S.lastIndexOf("<Link", banner);
  assert.ok(link > divEnd(S, hero), "the banner is written above the Today panel, or inside it");
  assert.ok(link < divEnd(S, column), "the banner left the column the Today panel is in");
  assert.ok(S.slice(hero, link).includes('t("home.startReview")'), "this is measuring from the wrong panel");

  // And lifted to the head of the column, with the 24px it had under it, only
  // on a day with nothing to do.
  const cls = /className=\{`([^`]*)`\}/.exec(tag(S, link));
  assert.ok(cls, "the banner's classes are not one template");
  assert.equal(cls[1], 'sm:hidden rounded-xl p-4 flex items-center gap-3${todayHasWork ? "" : " -order-1 mb-1"}');

  // Nothing else in the file is reordered, so "head of the column" means above
  // the panel and "written after" means under it.
  const orders = [...S.matchAll(/(?<![\w-])-?order-[\w[\]-]+/g)].map((m) => m[0]);
  assert.deepEqual(orders, ["-order-1"], `another element is reordered: ${orders.join(", ")}`);
});
