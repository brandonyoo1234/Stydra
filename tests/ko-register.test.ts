/**
 * Korean speaks to the student at one politeness level.
 *
 * Korean marks the level on the last word of every sentence. The dictionary
 * was written at two: about 520 values end in 합쇼체 (-습니다, -입니다, the
 * level of a product speaking to a customer) and 84 ended a statement in 해요체
 * (-어요, -예요, -네요, the level of a friendly chat), 31 of them with both
 * inside one string. A reader saw it on the screens they open every day: the
 * quiz result said "잘했어요!" directly above "오늘은 확정됐습니다", the home
 * greeted with "좋은 아침이에요" above "현재 무료 요금제입니다", and the three
 * sentences that ask for a signup or for money changed level halfway through.
 * To a Korean reader that is the mark of a translation nobody read.
 *
 * So every statement Stydra makes is 합쇼체, and this test holds it there by
 * reading the last syllables of each sentence in lib/i18n/dictionaries/ko.ts.
 *
 * What is not a statement at the other level, and so is left alone:
 *
 * - Requests in -세요 ("다시 시도해 주세요"). They belong to both levels.
 * - Questions in -나요? / -가요? / -까요? ("비밀번호를 잊으셨나요?"). Korean
 *   products that state things in 합쇼체 ask this way; the 합쇼체 question
 *   (-습니까?) reads as an interrogation on a study app.
 * - The lines in STUDENT_VOICE below, which are not Stydra speaking.
 * - The one line in HELD_ELSEWHERE, which is Stydra speaking and is still
 *   해요체 because another test pins its bytes.
 * - The tutor's suggestion chips ("퀴즈 내줘"): the student's own words to the
 *   tutor, in the plain form, which has no -요 for this test to read.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import ko from "../lib/i18n/dictionaries/ko";

/**
 * Values that keep 해요체 because the student is the one speaking: a message
 * they send to a friend, a button that is their own answer, or a line of the
 * landing page's sample conversation spoken by the student in it.
 */
const STUDENT_VOICE: Record<string, string> = {
  "landing.toolkit.demoQ2": "the student's line in the landing page's sample tutor chat",
  "dashboard.milestoneShareText": "the message the student sends a friend about their streak",
  "friends.inviteText": "the invitation the student sends a friend",
  "quiz.shareText": "the message the student sends with their quiz score",
  "pack.haveNotesToPaste": "a button that is the student's answer: I have notes to paste",
  "uploads.topicBack": "a button that is the student's answer: I have something to paste",
  "feedback.typeLove": "the student's own verdict in the feedback form: love it",
};

/**
 * Values that should be 합쇼체 and are not yet, each because another test
 * holds its bytes. Moving one means changing that test with it.
 */
const HELD_ELSEWHERE: Record<string, string> = {
  "email.subjectDue.other":
    "the reminder email's subject; tests/reminder-truth.test.ts pins the digest of the whole Korean email main rendered",
};

const KEPT = { ...STUDENT_VOICE, ...HELD_ELSEWHERE };

/**
 * What may follow the last syllable of a sentence or clause: anything that is
 * not another Hangul syllable. A list of punctuation is not enough, because an
 * emoji or a {placeholder} can sit against the ending with no space between
 * ("완벽했어요🔥", "걸려요{mins}").
 */
const AFTER = String.raw`(?![가-힣])`;

/**
 * Nouns that end in 요 and so read like an ending when a space follows them:
 * 주요 사건, 중요 개념. They are matched as the whole word before the 요.
 */
const NOUNS_IN_YO = ["필요", "주요", "중요", "개요", "수요", "소요"];

/** A Hangul syllable whose final consonant is ㅂ, as in 습, 입, 됩, 합. */
function endsInBieup(syllable: string): boolean {
  const code = syllable.charCodeAt(0) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 === 17;
}

/** The 합쇼체 endings in a string: -ㅂ니다 and -ㅂ니까. */
function formalEndings(value: string): string[] {
  const found: string[] = [];
  for (const m of value.matchAll(new RegExp(String.raw`(\S)(니다|니까)` + AFTER, "gu"))) {
    if (endsInBieup(m[1])) found.push(m[0]);
  }
  return found;
}

/**
 * The 해요체 statements in a string: a word ending in -요 at the end of a
 * sentence or clause, other than a -세요 request, a -나요? / -가요? / -까요?
 * question, and a noun that happens to end in 요.
 *
 * One syllable before the 요 is enough. The stems a product uses most are one
 * syllable long and stand after a space: 돼요, 해요, 봐요, 줘요, 써요, 가요.
 * The syllable before that is read only so the answer names the word.
 */
function politeStatements(value: string): string[] {
  const found: string[] = [];
  for (const m of value.matchAll(new RegExp(String.raw`(\S?)(\S)요` + AFTER, "gu"))) {
    const word = m[0];
    if (m[2] === "세" || m[2] === "셔") continue;
    if (NOUNS_IN_YO.some((noun) => word.endsWith(noun))) continue;
    const next = value[m.index + word.length];
    if (next === "?" && /[나가까]요$/.test(word)) continue;
    found.push(word);
  }
  return found;
}

function flatten(node: unknown, path: string, out: Map<string, string>): Map<string, string> {
  if (typeof node === "string") out.set(path, node);
  else if (Array.isArray(node)) node.forEach((item, i) => flatten(item, `${path}[${i}]`, out));
  else if (node && typeof node === "object") {
    for (const [key, child] of Object.entries(node)) flatten(child, path ? `${path}.${key}` : key, out);
  }
  return out;
}

const VALUES = flatten(ko, "", new Map());

test("the reader of endings tells a 해요체 statement from a request, a question and a noun", () => {
  assert.deepEqual(politeStatements("약 3분 걸려요."), ["걸려요"]);
  assert.deepEqual(politeStatements("좋은 아침이에요"), ["이에요"]);
  assert.deepEqual(politeStatements("준비됐어요 — 그대로 보관됩니다."), ["됐어요"]);
  assert.deepEqual(politeStatements("흐름을 제대로 탔네요"), ["탔네요"]);
  // A statement in -나요 with no question mark is still a statement.
  assert.deepEqual(politeStatements("한 단계만 하면 끝나요."), ["끝나요"]);
  // A one-syllable stem after a space, where the signup line had one.
  assert.deepEqual(politeStatements("무료 — 이메일만 있으면 돼요, 카드 없이."), ["돼요"]);
  assert.deepEqual(politeStatements("이것만 끝내면 돼요 — 약 {mins}분 걸립니다."), ["돼요"]);
  assert.deepEqual(politeStatements("해요"), ["해요"]);
  assert.deepEqual(politeStatements("같이 가요."), ["가요"]);
  // An emoji, a placeholder or a Latin letter against the ending hides nothing.
  assert.deepEqual(politeStatements("완벽했어요🔥 모든 카드를 알고 있었습니다."), ["했어요"]);
  assert.deepEqual(politeStatements("약 {mins}분 걸려요{mins}"), ["걸려요"]);
  assert.deepEqual(politeStatements("좋아요(무료)"), ["좋아요"]);
  assert.deepEqual(politeStatements("다시 시도해 주세요."), []);
  assert.deepEqual(politeStatements("보세요🔥"), []);
  assert.deepEqual(politeStatements("어디로 가요?"), []);
  assert.deepEqual(politeStatements("주요 사건: 1789–1799"), []);
  assert.deepEqual(politeStatements("중요 개념만 봅니다."), []);
  // 요 inside a word is not an ending.
  assert.deepEqual(politeStatements("요약을 요청했습니다."), []);
  assert.deepEqual(politeStatements("무료 요금제입니다."), []);
  assert.deepEqual(politeStatements("비밀번호를 잊으셨나요?"), []);
  assert.deepEqual(politeStatements("처음부터 다시 할까요? 저장되지 않았습니다"), []);
  assert.deepEqual(politeStatements("무료 요금제 · 카드 등록 불필요"), []);
  assert.deepEqual(politeStatements("요약과 개요를 봅니다."), []);

  assert.deepEqual(formalEndings("오늘은 확정됐습니다"), ["습니다"]);
  assert.deepEqual(formalEndings("현재 무료 요금제입니다."), ["입니다"]);
  assert.deepEqual(formalEndings("삭제하시겠습니까?"), ["습니까"]);
  assert.deepEqual(formalEndings("모든 카드를 알고 있었습니다🔥"), ["습니다"]);
  assert.deepEqual(formalEndings("어머니다운 말"), []);
});

test("the dictionary is large enough for this test to mean something", () => {
  const formal = [...VALUES.values()].filter((v) => formalEndings(v).length > 0).length;
  assert.ok(VALUES.size > 1500, `only ${VALUES.size} Korean values were read`);
  assert.ok(formal > 500, `only ${formal} values end a sentence in 합쇼체`);
});

test("no Korean sentence states something in 해요체 while the rest of the app speaks 합쇼체", () => {
  const offenders: string[] = [];
  for (const [key, value] of VALUES) {
    if (key in KEPT) continue;
    const polite = politeStatements(value);
    if (polite.length > 0) offenders.push(`${key}: ${JSON.stringify(value)} (${polite.join(", ")})`);
  }
  assert.deepEqual(
    offenders,
    [],
    "these values end a statement in -요; write them in -습니다 / -입니다 like the screens around them",
  );
});

test("no Korean value changes politeness level inside itself", () => {
  const mixed: string[] = [];
  for (const [key, value] of VALUES) {
    if (formalEndings(value).length > 0 && politeStatements(value).length > 0) {
      mixed.push(`${key}: ${JSON.stringify(value)}`);
    }
  }
  assert.deepEqual(mixed, [], "these values use -습니다 and -요 statements in one string");
});

test("every line kept in 해요체 still exists and still needs keeping", () => {
  for (const [key, why] of Object.entries(KEPT)) {
    const value = VALUES.get(key);
    assert.ok(value !== undefined, `${key} (${why}) is no longer in the Korean dictionary`);
    assert.ok(
      politeStatements(value).length > 0,
      `${key} no longer ends in 해요체, so it should leave the kept lists: ${JSON.stringify(value)}`,
    );
  }
});

test("the screens a Korean reader opens every day greet, grade and warn at one level", () => {
  // The lines the two walked screens showed at two levels, and the three that
  // ask for a signup or for money.
  const daily = [
    "home.goodMorning", "home.goodAfternoon", "home.goodEvening",
    "home.dueStreakSub", "home.dueStreakSafeSub",
    "dashboard.goalMet", "dashboard.milestone7", "dashboard.milestone100",
    "quiz.resultGood", "quiz.resultExcellent",
    "quiz.right1", "quiz.right2", "quiz.right3", "quiz.right4",
    "quiz.wrong1", "quiz.wrong2", "quiz.wrong3", "quiz.wrong4",
    "nudge.lastFreePack", "growth.try.errIpUsed", "growth.try.errDayGlobal", "auth.claimSubtitle.other",
    // The save box under a finished demo: its body, and both lines that can
    // stand under its button. The second is the one an in-app browser shows,
    // where the adverts open and Google sign-in is hidden.
    "growth.try.saveBody", "growth.try.saveReassure", "growth.try.saveReassureEmail",
  ];
  for (const key of daily) {
    const value = VALUES.get(key);
    assert.ok(value !== undefined, `${key} is missing from the Korean dictionary`);
    assert.deepEqual(politeStatements(value), [], `${key} states something in 해요체: ${value}`);
  }
  // The quiz verdict is one 24 px line that is cut off, not wrapped. Each
  // Hangul syllable is a full em wide, so the cap is on syllables: fourteen,
  // which with their spaces and full stops stay under the sixteen ems of the
  // longest Japanese verdict, drawn in the same row at the same size. This is
  // a count, not a measurement of the row.
  for (const key of ["right1", "right2", "right3", "right4", "wrong1", "wrong2", "wrong3", "wrong4"]) {
    const value = VALUES.get(`quiz.${key}`) ?? "";
    const syllables = (value.match(/[가-힣]/g) ?? []).length;
    assert.ok(syllables > 0 && syllables <= 14, `quiz.${key} is ${syllables} syllables: ${value}`);
  }
});

test("the error for a busy AI says so in words a reader uses, and /solve is named as the home names it", () => {
  assert.doesNotMatch(VALUES.get("errors.aiBusy") ?? "", /한계 부하/);
  assert.equal(VALUES.get("solve.title"), VALUES.get("home.qaPhotoSolver"));
});
