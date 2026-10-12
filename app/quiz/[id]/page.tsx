"use client";

import Link from "next/link";
import { useState, useEffect, useMemo, useRef, use } from "react";
import { supabase, getAuthHeaders } from "@/lib/supabase";
import { sharedGetUser } from "@/lib/shared-user";
import { S } from "@/lib/theme-tokens";
import { PartialAnswer } from "@/components/PartialAnswer";
import { NavLogo } from "@/components/NavLogo";
import { useI18n } from "@/app/language-provider";
import { readApi, apiErrorMessage, apiTextOr } from "@/lib/api-response";
import { fetchWithDeadline, AI_REQUEST_DEADLINE_MS } from "@/lib/fetch-deadline";
import { useLeaveSignal } from "@/lib/leave-signal";
import { userMessage } from "@/lib/user-error";
import { isReadFailure, isSessionOutage } from "@/lib/supabase-errors";
import { coerceStoredPack } from "@/lib/pack-shape";
import { useSingleFlight } from "@/lib/single-flight";
import { logStudySession, getStreak } from "@/lib/streak";
import { quizResult, quizProgress, bandKey, quizMilestone } from "@/lib/quiz-progress";
import { verdictLineKey } from "@/lib/quiz-verdict";
import { keepReason, noReasons, reasonAt, type QuizReasons } from "@/lib/quiz-reasons";
import { focusIsFree, useFocusOnArrival, useFocusRescue } from "@/lib/focus-on-arrival";
import { isShortcutBlocked, pressesAButton, quizAdvanceKey, quizOptionKey } from "@/lib/keyboard";
import { ModelProse } from "@/components/ModelProse";
import { proseLinesOf } from "@/lib/model-prose";



import type { QuizQuestion as Question } from "@/lib/quiz-shape";
import { packIdFrom } from "@/lib/pack-id";
import { cardsFor, EXPLAIN_CARDS } from "@/lib/card-context";
import { clearQuizRun, readQuizRun, readQuizScore, recordQuizScore, saveQuizRun } from "@/lib/quiz-run-store";
import { quizSource } from "@/lib/quiz-source";
import { missedCards, missedStudyHref } from "@/lib/quiz-missed";
import { beginExplain, endExplain, explainSignal, explainTurns, replyApplies } from "@/lib/explain-turn";
import { explainRetryable, type ExplainFailure } from "@/lib/explain-failure";
import { heldKey, nextPressTaken, pressStamp } from "@/lib/next-press";
import { copyText, reportCopy, type CopyState } from "@/lib/clipboard";
import { RESULT_CARD_FILENAME, resultCardFits, resultCardPath, resultShareUrl } from "@/lib/result-card";
import { Icon } from "@/components/Icon";
import { correctRun, optionFx, upFrom } from "@/lib/study-fx";
import { StreakBadge } from "@/components/study-fx/StreakBadge";
import { ExplainPanel } from "@/components/study-fx/ExplainPanel";
import { QuizCelebration } from "@/components/study-fx/QuizCelebration";
import { AiDownNote } from "@/components/AiDownNote";
import { isAiOutageCode, useAiDown } from "@/lib/use-ai-health";
import { readPlan } from "@/lib/profile";
import { usePlanRefresh } from "@/lib/use-plan-refresh";
import { failedStartOffers, keptRun, type KeptRun } from "@/lib/quiz-failed-start";
import { keepLateQuiz, planInTime, type StartPress } from "@/lib/quiz-late-arrival";

type Pack = {
  id: number;
  title: string;
  flashcards: { question: string; answer: string }[];
  /** The pack's public address, when its owner has shared it; null for a private pack. Read, never written here. */
  share_id: string | null;
};

/** How long a failed start waits to learn the plan before it is drawn without the plans link. */
const PLAN_READ_MS = 3000;

/** A streak with three figures in it, for sizing the room the results screen
 *  holds for the streak pill. The same number components/ReviewSession.tsx
 *  sizes its own streak line with. */
const STREAK_ROOM = 888;

/** Keyed on the pack id for the reason app/pack/[id]/page.tsx is: `questions`,
 *  `answers`, `current` and `finished` all survive a param change, so the same
 *  component reached with a new id would open on the previous quiz's results
 *  screen. Latent today — nothing links quiz to quiz — and free to close. */
export default function QuizPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <QuizScreen key={id} id={id} />;
}

/**
 * An option as the words in it, for the sentences that carry one inside a
 * dictionary line ("Your answer: …", "Correct: …"). The option on its own goes
 * through ModelProse; a sentence built by `t()` is a string, so the model's
 * "**bold**" and "\( x^2 \)" are taken off before it is put in.
 */
function plainAnswer(option: unknown): string {
  return proseLinesOf(option).join(" ");
}

function QuizScreen({ id }: { id: string }) {
  const leaveSignal = useLeaveSignal();
  // Same parse as the pack screen, from the same place — see lib/pack-id.ts.
  const packId = packIdFrom(id);
  const { locale, t } = useI18n();
  const [pack, setPack] = useState<Pack | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [current, setCurrent] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  // Whether the answer on screen was given here, by a press, on this visit.
  // A resumed run restores `selected` out of storage with nothing having been
  // pressed — see `loadPack` — and afterwards the two are indistinguishable,
  // which is the whole difficulty with the focus rescue below: on a resumed run
  // this screen never took focus off anything, so moving it on load would push
  // a student straight past the question they came back to read.
  const [answeredHere, setAnsweredHere] = useState(false);
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  // The reason shown for each missed question, one slot per question, kept
  // after Next takes the panel away so the results can still say why. See
  // lib/quiz-reasons.ts.
  const [explanations, setExplanations] = useState<QuizReasons>([]);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [finished, setFinished] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  // The score this run had to beat: the last one this student finished this
  // pack's quiz with, on the same number of questions, or null when there was
  // none. Set by the press that ends the run, in the same batch as `finished`,
  // so the celebration sees both at once; put back with a reopened run's
  // results; and dropped by Retake with the run it was about.
  const [lastScore, setLastScore] = useState<number | null>(null);
  // Read back at the end, and only shown if it is real. `null` is a read that
  // failed and 0 is a student with no streak; the badge says "your N-day streak
  // is safe", which is a claim neither state can support.
  const [streak, setStreak] = useState<number | null>(0);
  // Whether that read is on its way. The results screen holds the pill's room
  // open while it is, so the list under the pill is drawn where it will stay.
  const [streakDue, setStreakDue] = useState(false);
  const [explanation, setExplanation] = useState<string | null>(null);
  const [explanationTruncated, setExplanationTruncated] = useState(false);
  const [loadingExplanation, setLoadingExplanation] = useState(false);
  // A reason that could not be had, kept apart from the reason. `explanation`
  // is only ever the model's own text: the sentence about a failed request was
  // written into it, and the panel drew it under "Why" with nothing to press.
  // See lib/explain-failure.ts.
  const [explainError, setExplainError] = useState<ExplainFailure | null>(null);
  // The turn whose request failed in a way asking again could fix, or null.
  // Try again is taken once for it: the second tap of the same frame finds
  // null here and buys nothing.
  const failedTurn = useRef<number | null>(null);
  // Which question the explanation on its way belongs to. Next no longer waits
  // for that request, so a reply can arrive after its question has left the
  // screen; this is what it is checked against before it writes anything. See
  // lib/explain-turn.ts.
  const explaining = useRef(explainTurns());
  // When the press that put Next on screen was made, or null when no press on
  // this visit did (a resumed run comes back with its answer already marked).
  // `handleNext` asks lib/next-press.ts about it: Next is pinned over the
  // lowest option on a short phone, and the second tap of a double tap on that
  // option used to be a press on Next.
  const nextShownAt = useRef<number | null>(null);
  // When the press being handled was made, by the browser's own account: the
  // question notes each click on its way down (`notePress`) and the two
  // handlers above take the note. Their own clocks said when the page got
  // round to the press, and a page held up after the answer got round to a
  // double tap's second half long after the 400 ms were over.
  const press = useRef(pressStamp());
  const [genError, setGenError] = useState<string | null>(null);
  // The code the failed start came back with, or null: no failure on screen, or
  // one that never got a reply (a timeout, a dropped connection). It decides
  // what is offered under the alert. See lib/quiz-failed-start.ts.
  const [failCode, setFailCode] = useState<string | null>(null);
  // The plan, read only when the month's allowance is what refused the start,
  // because that is the one refusal a plan changes. Null is nobody asked or
  // nobody could say, and neither is taken as free.
  const [plan, setPlan] = useState<string | null>(null);
  // And told when it changes: a student who took the plans link in another tab
  // and came back paid should not find the link still under the refusal.
  usePlanRefresh(userId, plan, setPlan);
  // Whether this screen is still up. The start request is no longer cut off
  // when it goes, so its answer can come back to nobody, and what is done with
  // it then is lib/quiz-late-arrival.ts's to say. Set in the effect rather than
  // only cleared, because a development render mounts twice.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  // Which start the failure on screen belongs to. A plan read that lost its
  // three seconds still lands, and it is only let in while the refusal it was
  // read for is the one being shown.
  const startTurn = useRef(0);

  /**
   * The plan behind a month limit, or null when it could not be read in time.
   * Never throws and never holds the alert up for long: the refusal is already
   * decided, and this only chooses whether a link to the plans goes under it.
   *
   * A read that arrives after the three seconds is not dropped. It is put
   * where the alert reads it, so a free account on a slow connection gets the
   * link when the answer does land, and a subscriber's late answer changes
   * nothing they can see.
   */
  function planFor(uid: string | null): Promise<string | null> {
    if (!uid) return Promise.resolve(null);
    const turn = startTurn.current;
    // readPlan answers null for a read that failed, never "free", so a
    // subscriber whose row could not be read is not offered the plans.
    return planInTime(readPlan(supabase, uid), PLAN_READ_MS, (late) => {
      if (mounted.current && startTurn.current === turn) setPlan(late);
    });
  }
  // The finished run Retake cleared, held until a new quiz has arrived. A
  // start that fails leaves the student with neither quiz otherwise: the stored
  // run goes on the press, and the request it was cleared for returned nothing.
  const [kept, setKept] = useState<KeptRun | null>(null);
  // Asked only once an outage is the failure on screen, so a quiz that starts
  // never causes the request. See lib/use-ai-health.ts.
  const aiDown = useAiDown(isAiOutageCode(failCode) && genError !== null);
  // Separate from "no such pack", because the two deserve different sentences
  // and only one of them is worth a Retry button.
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  // When the quiz on screen was generated. State rather than a fresh timestamp
  // at each save, so resuming a quiz doesn't push its expiry a week further
  // out every time the student opens the page and closes it again.
  const [generatedAt, setGeneratedAt] = useState<number | null>(null);
  // Today's study day, in flight from the first answer of this run — or, on a
  // run resumed past its last answer, from the results screen itself. Held
  // rather than fired and forgotten so the results screen can wait on it before
  // reading back the streak it just extended — and, since `logStudySession`
  // answers, so the results screen can find out whether the day was actually
  // kept. Null means this run never asked, which is not an answer of any kind:
  // see `showStreak`.
  //
  // Held only while the write is in flight or once it has landed — see
  // `forgetIfMissed`. What it is for is stopping the second question writing
  // the day a second time, and an attempt that came back unrecorded wrote
  // nothing to be second to.
  const studyLogged = useRef<Promise<boolean> | null>(null);
  /**
   * Drop a write that came back unrecorded, so the next answer tries again.
   *
   * `logStudySession` throws away its own memo on a failure for exactly this
   * reason, and the daily review gets the benefit for free because it calls it
   * once per card: a day the first rating couldn't record, the second one does.
   * A quiz calls it once and then leans on this ref, so pinning the failed
   * attempt here defeated that retry and made one dropped packet permanent —
   * the student answered nine more questions, none of them tried again, and the
   * only thing the results screen could do was report the loss.
   *
   * There is no race to guard here. Nothing starts a second write while this
   * ref is full, so by the time this runs the attempt it is dropping is the one
   * the ref holds; and the promise the ref holds is this `.then`, so a stored
   * promise can only ever be pending or resolve `true`.
   */
  function forgetIfMissed(recorded: boolean): boolean {
    if (!recorded) studyLogged.current = null;
    return recorded;
  }
  // Whether today is on record, as opposed to how long the run is. `false` only
  // once the write has come back and failed: the streak below was read from the
  // server and is true, but "today is locked in" is a claim about a row that
  // isn't there, and the run it names breaks tomorrow.
  const [dayRecorded, setDayRecorded] = useState(true);
  // Sharing the result. `canSend` is whether this browser has a share sheet at
  // all; `resultCard` is the picture, fetched ahead of the press and kept with
  // the address it was drawn from, so a retake can never post the last score.
  // `copied` is the fallback's report where there is no sheet — see
  // `shareResult`.
  const [canSend, setCanSend] = useState(false);
  const [shareFailed, setShareFailed] = useState(false);
  const [resultCard, setResultCard] = useState<{ path: string; file: File } | null>(null);
  const [copied, setCopied] = useState<CopyState>("idle");
  const copyTimer = useRef<number | null>(null);

  // The results replace the question block, and the button that finished the
  // quiz was in it — so focus fell to <body> and a keyboard user's next Tab
  // started again from the top of the page. See lib/focus-on-arrival.ts.
  // `finished` goes true in two places now: `handleNext`, and the load that
  // restores a run the student had already finished. Both are arrivals — the
  // flag is false at mount either way, behind the spinner — and the score is
  // the first thing on the screen in both, so a reload lands a keyboard or a
  // screen reader on "7/10" rather than on <body> above a page that changed.
  const scoreRef = useFocusOnArrival<HTMLHeadingElement>(finished);

  // Is a question on screen being asked? The question block, its four options
  // and the button under them are all drawn behind this, and the focus rescue
  // below has to ask the same thing: a rescue that fires while the block is
  // gone spends the one transition it gets on a button that isn't rendered,
  // and then sits still when the button arrives. Named once rather than
  // written out in both places, because the two drifting apart is a failure
  // nothing on the screen would show.
  const asking = !finished && questions.length > 0 && !generating;

  // "Halfway" or "Last question", for the header's right-hand slot, or null on
  // every other question. See lib/quiz-progress.ts.
  const milestone = quizMilestone(current, questions.length);

  // The material a quiz would be written from — the exact string the request
  // sends, named once so the button that offers a quiz and the call that buys
  // one are drawn from the same value. See lib/quiz-source.ts: a count is not
  // the same question, because `coerceStoredCards` leaves a malformed row as a
  // blank card and a deck of blanks counts.
  const source = quizSource(pack?.flashcards);

  // The cards behind the wrong answers, for the results screen's "Study the N
  // you missed" (lib/quiz-missed.ts). Only once the run is over: mid-quiz the
  // unanswered questions would all read as misses.
  const missed = useMemo(
    () => (finished && pack ? missedCards(questions, answers, pack.flashcards) : []),
    [finished, pack, questions, answers],
  );

  // The four options stop being controls the moment one is picked. Three of
  // them were never going to do anything and the fourth has already done it —
  // `handleAnswer` returns on the spot for all four — but until they carried
  // `disabled` they said otherwise: a keyboard user could still Tab through
  // four buttons and press them, and a screen reader still offered four
  // answers to a question that was already scored and already explained.
  //
  // Disabling the one holding focus is what costs the student their place, so
  // it is handed on rather than dropped, and at the press: Next is a live
  // button from the moment the answer is marked, right or wrong, so there is
  // nothing to wait for. (It used to sit disabled for the length of a wrong
  // answer's explanation request, and `.focus()` on a disabled button does
  // nothing whatever, so this waited on `!loadingExplanation` too.) See
  // `useFocusRescue`.
  const nextRef = useFocusRescue<HTMLButtonElement>(answeredHere && asking && selected !== null);

  // And the other half of the same hand-off: the press on Next removes Next,
  // and the press on Start removes Start, so focus fell to <body> on every
  // question of the quiz and the next Tab started again from the top of the
  // page. The question's own heading takes it, so a screen reader reads the
  // new question and one Tab reaches option A.
  //
  // Only for a question this visit's own press brought up (`questionDue` is
  // set by that press and nowhere else): a run picked back up on load is the
  // page arriving, not the student, and focus is not this screen's to place.
  // And only when nobody is standing on it, by the rule the rescue above uses,
  // so a student who has clicked into the tutor box keeps their caret. A
  // heading focused by script draws no ring (`[tabindex="-1"]:focus` in
  // globals.css), and `preventScroll` because focusing is not a reason to move
  // the page.
  const questionRef = useRef<HTMLHeadingElement>(null);
  const questionDue = useRef(false);
  useEffect(() => {
    if (!asking || !questionDue.current) return;
    questionDue.current = false;
    if (focusIsFree()) questionRef.current?.focus({ preventScroll: true });
  }, [asking, current]);

  // A wrong pick opens the panel that says the right answer, and on a phone it
  // opens under the fold. Next is pinned to the bottom now, so nothing else
  // would bring it up: the student would see four options and a button, and
  // press past the answer. One scroll, at the press, by as little as shows the
  // panel (`nearest`, and no `behavior`, so the stylesheet's reduced-motion
  // rule decides how it moves). Not for a quiz picked back up mid-question.
  const explainBox = useRef<HTMLDivElement>(null);
  const missedHere = answeredHere && asking && selected !== null && selected !== questions[current]?.correct;
  useEffect(() => {
    if (missedHere) explainBox.current?.scrollIntoView({ block: "nearest" });
  }, [missedHere, current]);

  // The line of words an answer gets back is the other thing the pinned Next
  // covers. Next is drawn by the same press that fills the line, 66 px of it
  // pinned above the tab bar, and unless the page was already at its end the
  // line was under it: measured at 320x568 and 360x620, a right answer's line
  // sat 78 to 87 px below the top of that row in Korean and 9 px in English.
  // So the line is scrolled clear at the press too, by as little as shows it,
  // the way the panel is and by the same rule for motion. Its scroll margin is
  // the room Next and the tab bar take (see the row itself).
  //
  // Not when the panel is drawn: the panel sits right under the line and the
  // effect above brings it up, and two scrolls for one press would fight. Not
  // for a quiz picked back up mid-question, and it touches no focus: that is
  // Next's from the press.
  const verdictRow = useRef<HTMLParagraphElement>(null);
  const answeredLive = answeredHere && asking && selected !== null;
  useEffect(() => {
    if (answeredLive && !explainBox.current) verdictRow.current?.scrollIntoView({ block: "nearest" });
  }, [answeredLive, current]);

  useEffect(() => {
    // Retry starts a second load without cancelling the first, so the attempt
    // the student gave up on can land afterwards and write its own failure over
    // a screen that has already loaded. Nothing this run read reaches the
    // screen once the run has been replaced. See tests/stale-effect.test.ts.
    let alive = true;
    async function loadPack() {
      // Not a pack id, so not a quiz. Asking Postgres anyway gets 22P02, which
      // isReadFailure reads as our outage — so this screen offered Retry over a
      // URL no retry can fix, when "not found" was the true answer all along.
      if (packId === null) {
        setLoading(false);
        return;
      }
      const [{ data, error }, { data: userData, error: userError }] = await Promise.all([
        // Exactly the Pack type above. "*" also pulled study_guide and
        // key_concepts — the two largest columns on the row — and the quiz is
        // built from the flashcards alone. `share_id` is one short nullable
        // column on the same row: a result shared from a pack that is already
        // public links to that pack (lib/result-card.ts).
        supabase.from("packs").select("id, title, flashcards, share_id").eq("id", packId).single(),
        // This screen has to know whose session this is, because it logs the
        // study day itself now. /upload links straight here, skipping the pack
        // screen that used to be the only thing logging it.
        sharedGetUser(supabase),
      ]);
      if (!alive) return;
      // "No user" is two answers and one of them is ours. Everything this
      // screen does with the id is a thing the student pays for or keeps: the
      // quiz is a metered generation, the run is saved under that id and put
      // back when they return, and the study day is logged from it. Starting
      // one on a session we couldn't read spends a generation on a quiz that
      // cannot be resumed and a day that will not count — so it doesn't start.
      // Being signed out is the gate's job (app/loading-wrapper.tsx), which
      // asks getSession() and cannot fail this way.
      if (!userData.user && isSessionOutage(userError)) {
        console.error("[quiz] couldn't read the session:", userError);
        setLoadFailed(true);
        setLoading(false);
        return;
      }
      setUserId(userData.user?.id ?? null);
      // PGRST116 is "no rows", which is a real answer. Anything else is us —
      // a dropped connection, a timeout — and this screen used to render
      // neither: with `pack` null every branch below is false, so the whole
      // page came out blank under the nav, with nothing to click.
      const failed = isReadFailure(error);
      setLoadFailed(failed);
      if (failed) console.error("[quiz] couldn't load the pack:", error);
      // The quiz is built by joining every card into one prompt, so a row
      // whose cards aren't cards throws before the quiz starts.
      if (data) setPack(coerceStoredPack(data));
      // Restored from inside this read rather than from an effect of its own,
      // because it needs both things this read produced: whose session it is,
      // and whether the pack is there at all. A resumed quiz rendered next to
      // "we couldn't find that pack" is two answers to the same question.
      const resumed = data ? readQuizRun(userData.user?.id, packId) : null;
      if (resumed) {
        setQuestions(resumed.questions);
        setAnswers(resumed.answers);
        setCurrent(resumed.current);
        // Their own answer to the question they were on, put back under them.
        // A new explanation of it is not bought: that is a second metered
        // call, and buying one the student didn't ask for is the charge this
        // whole change exists to stop. The reason they were already shown
        // came back with the run and is put back under the answer, on a
        // question still being taken; a miss whose reason never arrived has
        // none, as before.
        setSelected(resumed.answers[resumed.current] ?? null);
        const reasons = resumed.explanations ?? noReasons(resumed.questions.length);
        setExplanations(reasons);
        setExplanation(resumed.finished ? null : reasonAt(reasons, resumed.current));
        setGeneratedAt(resumed.at);
        // A run the student had already seen the results of comes back as its
        // results: the score and the list of what was missed, which is the
        // screen they left to go and look something up. Nothing else that
        // finishing does is done again — the study day was logged by the
        // answers and is not inserted a second time, the streak is not read
        // back (the pill stays off rather than claiming a day this visit did
        // not check), and no explanation is bought. It is a read of what is
        // already in the browser and costs nothing.
        if (resumed.finished) {
          setFinished(true);
          // What this run beat, read back and never written: the record was
          // made when the run ended, and it is this run's own only when it
          // names it. Any other record is of a different quiz and says nothing
          // about the results on screen.
          const kept = readQuizScore(userData.user?.id, packId);
          setLastScore(kept && kept.run === resumed.at ? kept.prev : null);
        }
      }
      setLoading(false);
    }
    // Nothing used to be waiting on the far end of this promise, so a throw
    // anywhere inside left the screen on its spinner with no message and
    // nothing to press. See tests/loader-crash.test.ts.
    loadPack().catch((e) => {
      console.error("[quiz] couldn't load the pack:", e);
      if (!alive) return;
      setLoadFailed(true);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [packId, reloadKey]);

  // What is in storage has to be what is on screen, and that is one rule — so
  // it is written in one place rather than at each of the three points the run
  // moves. Three call sites is three chances for the next edit to add a fourth
  // mover and not think of the save; this cannot miss one, because it is the
  // state itself that triggers it.
  //
  // Finishing is the fourth point, and it is written like the other three. It
  // used to remove the run instead, so a reload of the results screen — or a
  // phone discarding the tab while the student looked a missed answer up —
  // came back to Start, whose only button buys ten different questions. The
  // run is kept with `finished` on it and the load above puts the results
  // back. Retake is what removes it.
  useEffect(() => {
    if (!userId || packId === null || generatedAt === null) return;
    if (questions.length === 0) return;
    saveQuizRun(userId, packId, {
      questions, answers, current, at: generatedAt,
      ...(finished ? { finished: true as const } : {}),
      explanations,
    });
  }, [userId, packId, questions, answers, current, finished, generatedAt, explanations]);

  // One at a time — see lib/single-flight.ts. `generating` disables the start
  // button a render after the click, which a double-tap fits through.
  const startQuiz = useSingleFlight(runStartQuiz);

  async function runStartQuiz() {
    // `source` empty is a pack there is nothing to ask about. The button is
    // not drawn in that state, so this only catches a click already in flight
    // when the pack changed under it — but it is the guard that stops a paid
    // generation, so it is checked here rather than trusted to the render.
    if (!pack || !source) return;
    // Whose quiz this is and which pack's, as they stand at the press. The
    // answer can land twenty seconds later with this screen gone, and it is
    // filed under these and nothing read then.
    const asked: StartPress = { userId, packId, at: Date.now() };
    startTurn.current += 1;
    setGenError(null);
    setFailCode(null);
    setGenerating(true);

    // try/catch/finally is load-bearing: `generating` hides the start screen,
    // so anything thrown past setGenerating(false) leaves a spinner with no
    // quiz and no way to retry. `data.questions.length` was itself one of
    // those throws — on any error response questions is undefined, and
    // reading .length of undefined killed the handler mid-flight.
    try {
      // Not cut off when the screen goes. A quiz takes ten to twenty-five
      // seconds to write and the route has usually reached the model by the
      // time a student taps elsewhere, so cutting it off threw away questions
      // that were already on the meters. The deadline below still ends it, and
      // closing the tab still ends the connection.
      const response = await fetchWithDeadline("/api/quiz", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await getAuthHeaders()) },
        // `packId` so the route can look for the notes this pack was built
        // from and write the quiz out of the document rather than out of its
        // summary. It is read server-side against this account — nothing on
        // this screen knows or needs to know whether there are any.
        body: JSON.stringify({ flashcards: source, title: pack.title, language: locale, packId: pack.id }),
      }, { ms: AI_REQUEST_DEADLINE_MS, message: t("common.timedOut") });
      const r = await readApi<{ questions?: Question[] }>(response);
      if (!mounted.current) {
        // Nobody is here to show it to. A quiz goes to storage, and this page
        // opens on it the next time it is visited; a refusal is said to no one.
        // No state is set from here on: the screen that held it is gone.
        if (r.ok) keepLateQuiz(asked, mounted.current, r.data.questions);
        return;
      }
      if (!r.ok) {
        // Read before the alert is drawn, so the alert and what is offered
        // under it arrive together and nothing moves a second later.
        if (r.code === "rate_month") setPlan(await planFor(userId));
        setFailCode(r.code ?? null);
        setGenError(apiErrorMessage(r, t, "quiz.generateFailed"));
        return;
      }
      // A 200 with no questions is a model failure, not a transport one, so
      // there is no server sentence to show — the generic line is the truth.
      if (!r.data.questions?.length) {
        setGenError(t("quiz.generateFailed"));
        return;
      }
      questionDue.current = true;
      // There is a new quiz now, so the old results have nothing to go back to.
      setKept(null);
      setQuestions(r.data.questions);
      setAnswers(new Array(r.data.questions.length).fill(null));
      setExplanations(noReasons(r.data.questions.length));
      setGeneratedAt(Date.now());
    } catch (err) {
      if (mounted.current) setGenError(userMessage(err, t("quiz.generateFailed")));
    } finally {
      if (mounted.current) setGenerating(false);
    }
  }

  /**
   * The results Retake cleared, put back after a start that failed.
   *
   * State only. The save effect sees a finished run with its own stamp and
   * writes it to storage again, so a reload shows these results too. Nothing
   * that finishing does is done a second time: `handleNext` is the one place a
   * score is recorded and a study day asked for, and this does not pass it.
   * `answeredHere` is already false, so the celebration does not play again.
   */
  function backToResults() {
    if (!kept) return;
    // The refusal leaves the screen here, and a plan read for it has nowhere to land.
    startTurn.current += 1;
    setQuestions(kept.questions);
    setAnswers(kept.answers);
    setExplanations(kept.explanations);
    setCurrent(kept.current);
    setSelected(null);
    setGeneratedAt(kept.generatedAt);
    setLastScore(kept.lastScore);
    setFinished(true);
    setGenError(null);
    setFailCode(null);
    setKept(null);
  }

  // Guarded because the `selected !== null` line below is React state: it
  // stops the second tap a render later, not the one in the same frame, and
  // what gets through is a second explanation for an answer already given.
  // The flight is over as soon as the answer is marked, since the explanation
  // is no longer awaited here; `beginExplain` refuses a second request for the
  // same question, which is the half of this guard that used to be the await.
  const handleAnswer = useSingleFlight(runHandleAnswer);

  async function runHandleAnswer(optionIndex: number) {
    if (selected !== null) return;
    nextShownAt.current = press.current.take();
    // Focus this screen put on the heading itself is nobody standing there.
    // A key answers without moving it, and so does a click in Safari, which
    // does not focus a button it clicks: left on the heading it would read to
    // the rescue as taken, and Next would not get it.
    if (questionRef.current && document.activeElement === questionRef.current) questionRef.current.blur();
    setSelected(optionIndex);
    setAnsweredHere(true);
    const newAnswers = [...answers];
    newAnswers[current] = optionIndex;
    setAnswers(newAnswers);

    // Answering is the moment a quiz becomes studying, and until now it counted
    // for nothing at all. The pack screen logs the day when it loads, so
    // pack → quiz was covered by accident; a student who uploaded their notes
    // and took the quiz straight from the success screen lost the day, and with
    // it the streak this whole app is built on keeping.
    //
    // Not `incrementReviewedToday`, deliberately. That count is cards cleared
    // from today's due queue and the daily ring divides by it, so feeding it
    // quiz questions would fill the ring with work that left the queue exactly
    // as long as it was.
    //
    // Once per quiz while that write is holding up, and once more after each
    // one that doesn't: `forgetIfMissed` empties the ref on a failure, so this
    // is the line the retry comes back through.
    if (userId && !studyLogged.current) {
      studyLogged.current = logStudySession(supabase, userId).catch(() => false).then(forgetIfMissed);
    }

    const q = questions[current];
    const isWrong = optionIndex !== q.correct;
    if (isWrong && pack) void explain(current, q, optionIndex, pack.flashcards);
  }

  /**
   * Ask why the pick was wrong, without holding the quiz up for the answer.
   *
   * Not awaited by `runHandleAnswer`, which is the point: Next was disabled
   * until this came back, and the route's deadline is two and a half minutes.
   * So the reply can now land after the student has moved on, and every write
   * below asks `replyApplies` first. A reply for a question that has left the
   * screen is dropped whole: it does not paint its explanation under the next
   * question, does not switch off the next question's loading line, and does
   * not touch the results screen.
   *
   * Moving on hangs up. The request is sent with its turn's own signal, which
   * `leaveQuestion` fires and which leaving the page fires as well, so a
   * student pressing through their misses does not leave a model call running
   * behind each one. The route voids or refunds a call its caller walked away
   * from. A hang-up arrives here as a throw, after its turn has closed, and so
   * paints nothing.
   */
  async function explain(turnOf: number, q: Question, optionIndex: number, cards: Pack["flashcards"]) {
    const turns = explaining.current;
    const turn = beginExplain(turns, turnOf);
    if (turn === null) return;
    const signal = explainSignal(turns, turn, leaveSignal());

    setExplanation(null);
    setExplainError(null);
    setExplanationTruncated(false);
    setLoadingExplanation(true);
    // try/finally is load-bearing: without it a network failure throws out of
    // here with loadingExplanation still true, which leaves the loading line
    // running for good. A failure is drawn as one, with a way to ask again,
    // which also avoids rendering an empty box.
    //
    // Both failure branches end here. `retry` is asked of
    // lib/explain-failure.ts, and the turn is remembered only when the answer
    // is yes, which is what `retryExplain` checks before it asks again.
    const failed = (text: string, retry: boolean) => {
      failedTurn.current = retry ? turn : null;
      setExplainError({ text, retry });
    };
    try {
      const res = await fetchWithDeadline("/api/quiz-explain", {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json", ...(await getAuthHeaders()) },
        body: JSON.stringify({
          question: q.question,
          chosenAnswer: q.options[optionIndex],
          correctAnswer: q.options[q.correct],
          // The ten the route would have kept, chosen here so the other
          // thirty are never uploaded. This posted `pack.flashcards` — the
          // whole deck, once per wrong answer — for the route to rank and
          // keep a quarter of. The ranking query is the question and both
          // answers, and all three are already on this screen, so the same
          // ten come out. See lib/card-context.ts.
          flashcards: cardsFor(
            `${q.question} ${q.options[q.correct]} ${q.options[optionIndex]}`,
            cards,
            EXPLAIN_CARDS,
          ),
          language: locale,
        }),
      }, { ms: AI_REQUEST_DEADLINE_MS, message: t("common.timedOut") });
      // The explanation slot is the only surface here, so a refusal has to
      // land in it. Silently showing "couldn't explain that one" for a
      // fair-use 429 taught students the feature was broken.
      const r = await readApi<{ explanation?: string; truncated?: boolean }>(res);
      if (!replyApplies(turns, turn)) return;
      // The model's own text, or nothing. Only this is a reason: the refusal's
      // sentence and "couldn't write an explanation" are about the request,
      // and so is the one in the catch. None of the three is ever handed to
      // `setExplanation`.
      const reason = r.ok ? apiTextOr(r.data.explanation, "") : "";
      if (!reason) {
        failed(
          r.ok ? t("quiz.explainFailed") : apiErrorMessage(r, t, "quiz.explainFailed"),
          explainRetryable(r.ok ? { status: res.status } : r),
        );
        return;
      }
      setExplanation(reason);
      // Kept for the results, under the question this turn was asked about
      // (`turnOf`), which is the row it will be drawn on. Next empties the
      // panel above and leaves this where it is. See lib/quiz-reasons.ts.
      setExplanations((kept) => keepReason(kept, turnOf, reason));
      // The tightest ceiling in the app — 200 tokens — so this is the screen
      // most likely to need it.
      if (r.ok && r.data.truncated) setExplanationTruncated(true);
    } catch (err) {
      if (replyApplies(turns, turn)) failed(userMessage(err, t("quiz.explainFailed")), explainRetryable(null));
    } finally {
      // Only this turn's own loading line. A late reply to the last question
      // must leave the one this question is still waiting on alone.
      if (replyApplies(turns, turn)) setLoadingExplanation(false);
    }
  }

  /** The question on screen is going away: its explanation, and the request for it, go with it. */
  function leaveQuestion() {
    endExplain(explaining.current);
    failedTurn.current = null;
    setExplanation(null);
    setExplainError(null);
    setExplanationTruncated(false);
    setLoadingExplanation(false);
  }

  /**
   * Try again, for the question on screen: the same question, the same pick
   * and the same cards, through `explain`, so the reply is kept for the results
   * row by the same line and is refused by the same `replyApplies` if Next is
   * pressed first.
   *
   * Only for the turn that failed, and only once for it. `beginExplain`
   * refuses a second request for a question that already has a turn, which is
   * right for a second tap on an option and would refuse this press too, so
   * the failed turn is ended first; its request has already come back.
   *
   * The button pressed is about to be replaced by the loading lines. If the
   * focus was on it, Next takes it, rather than <body>: a held Enter does not
   * press Next (`holdNext`), and the next Tab starts from where the student is.
   */
  function retryExplain() {
    const turns = explaining.current;
    const was = failedTurn.current;
    if (was === null || !replyApplies(turns, was)) return;
    if (!pack || selected === null || !questions[current]) return;
    failedTurn.current = null;
    const held = document.activeElement?.closest("[data-explain-retry]");
    endExplain(turns);
    void explain(current, questions[current], selected, pack.flashcards);
    if (held) nextRef.current?.focus({ preventScroll: true });
  }

  function handleNext() {
    // A press that lands on Next before a student could have meant it is the
    // second tap of the press that answered. See lib/next-press.ts.
    if (!nextPressTaken(nextShownAt.current, press.current.take())) return;
    nextShownAt.current = null;
    // The next question has not been answered here, and the results screen has
    // `scoreRef` for the focus this press destroys.
    setAnsweredHere(false);
    leaveQuestion();
    if (current < questions.length - 1) {
      questionDue.current = true;
      setCurrent(current + 1);
      setSelected(null);
      return;
    }
    // The run is not cleared: the save effect writes it down as finished, so a
    // reload of this screen shows these results again instead of a Start button
    // that buys another quiz. See lib/quiz-run-store.ts.
    setFinished(true);
    if (userId) {
      setStreakDue(true);
      void showStreak(userId).finally(() => setStreakDue(false));
    }
    // The one place a score is written down: the press that ends a run. The
    // answer is the score it had to beat, which the results say and the
    // celebration reads. A reopened run's results never pass here.
    if (generatedAt !== null) {
      const done = quizResult(answers, questions);
      setLastScore(recordQuizScore(userId, packId, { score: done.score, total: done.total, run: generatedAt }));
    }
  }

  /** Every click on the question passes here first, and leaves the time it was made. */
  function notePress(event: React.MouseEvent) {
    press.current.note(event);
  }

  /** A held Enter is the press that answered, still down; it is not a press on Next. */
  function holdNext(event: React.KeyboardEvent) {
    if (heldKey(event)) event.preventDefault();
  }

  /** The one thing a quiz does earn, read back so the results screen can say it. */
  async function showStreak(uid: string) {
    // A run can reach this line without ever having answered anything, and the
    // way in is the ordinary one: answer the last question, close the tab, come
    // back inside the week. lib/quiz-run-store.ts hands the run straight back
    // with `current` on that question and the answer already filled in, so the
    // first thing on screen is "See results" and pressing it is the whole
    // visit. `studyLogged` is still null then — the answer that would have
    // started the write was given yesterday — and `await null` is `null`, which
    // is not `false`, so the badge read a question nobody had asked as a yes and
    // told the student today was locked in over a day with no row behind it.
    // Nobody could read it is not the same as it came back no.
    //
    // So the claim starts its own write when it has to. Finishing a quiz is
    // studying whether the last answer landed in this sitting or the last one,
    // and `logStudySession` is memoised per day and per account, so on the far
    // commoner path — the student who answered a question a moment ago — this
    // is the promise that answer already started.
    // The `??=` is also the last retry the run gets. An answer whose write came
    // back unrecorded left this ref empty on purpose, so a student who lost the
    // day to a blip at question one and then finished the quiz has it written
    // here, on the screen that is about to talk about their streak.
    studyLogged.current ??= logStudySession(supabase, uid).catch(() => false).then(forgetIfMissed);
    // The write is still in flight from the first answer, and a four-question
    // quiz outruns it easily. Reading first would show the streak the student
    // had before today — on the screen that exists to tell them today counted.
    //
    // And now the same await says whether it counted. A dropped write leaves
    // today's row missing while `streakFromDays` still scores yesterday's run,
    // so the number underneath is real and the sentence around it was not.
    setDayRecorded((await studyLogged.current) !== false);
    setStreak(await getStreak(supabase, uid));
  }

  // The keyboard, for a quiz taken at a desk: 1 to 4 or A to D pick the option
  // with that letter on it, and once it is marked Enter, Space or the right
  // arrow move on. Until this the only way through ten questions without a
  // mouse was Tab, Tab, Enter, and then Tab again from the top of the page.
  //
  // Nothing here does its own answering or its own moving on. A key goes
  // through `handleAnswer` and `handleNext`, the two a click goes through, so
  // the single flight, the 400 ms a press on Next has to wait and the
  // explanation's turn are asked exactly as before, and the key leaves its
  // time with `press` first, which is what `notePress` does for a click.
  //
  // Subscribed again on every render, with no list of dependencies: the two
  // handlers read this render's question and answer, and a listener kept from
  // an older one would mark a question that has left the screen.
  useEffect(() => {
    if (!asking) return;
    function handleKey(e: KeyboardEvent) {
      // The tutor's text box is on this page: a "2" typed there is a 2. The
      // same call leaves Enter and Space to a focused button, a modifier to
      // the browser and a composing input method to itself.
      if (isShortcutBlocked(e)) return;
      if (selected === null) {
        // A key held down picks once, on the way down.
        if (e.repeat) return;
        const option = quizOptionKey(e, questions[current].options.length);
        if (option === null) return;
        e.preventDefault();
        press.current.note(e);
        void handleAnswer(option);
        return;
      }
      if (!quizAdvanceKey(e.key)) return;
      // Enter or Space on a link or a button is a press on that, wherever
      // inside it the key landed. The arrow presses nothing, so it moves on
      // from anywhere, Next included.
      if (pressesAButton(e.key) && e.target instanceof Element && e.target.closest("a, button, [role='button']")) return;
      // Space would scroll the page and a held arrow would run through the
      // quiz: a key still down from before the answer is not a press on Next.
      e.preventDefault();
      if (e.repeat || heldKey(e)) return;
      press.current.note(e);
      handleNext();
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  });

  // The results screen keeps room for the streak pill while the read is out
  // and for as long as the pill is drawn. Never for a signed-out student, and
  // never on a finished run picked back up: neither one asks.
  const streakBox = (userId !== null && streakDue) || (streak !== null && streak > 0);
  const result = quizResult(answers, questions);
  const beaten = finished ? upFrom(result.score, lastScore) : null;
  // The question on screen counts once it is answered, not once it is reached
  // — see `quizProgress`.
  const progress = quizProgress(answers, questions.length);

  // Once, after mount, because a share sheet does not come and go — the read
  // /try makes, for the same reason: `navigator` is undefined on the server.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- `navigator` is the external system, and reading it during render is the hydration mismatch this effect exists to avoid
    setCanSend(typeof navigator.share === "function");
  }, []);

  // The card's address, once there is a result to draw. Null past the card's
  // cap, where the picture would say a different number from the screen — the
  // share then goes out as the words and the link alone.
  const cardPath = finished && resultCardFits(result.total) ? resultCardPath(result.score, result.total) : null;

  // The picture, fetched as the results arrive rather than on the press. A
  // share sheet opens only from inside the tap that asked for it, and the
  // browser stops counting the code as that tap at the first await that goes
  // to the network — so a card fetched inside `shareResult` would reach a
  // `navigator.share` that refuses to open, on exactly the phones this is for.
  //
  // Kept only where the sheet says it takes a file. Everywhere else the share
  // is the words and the link, which every sheet takes, and a card that failed
  // to arrive is the same thing: no picture is not a failure worth a sentence.
  useEffect(() => {
    if (!cardPath || !canSend || typeof navigator.canShare !== "function") return;
    // A retake replaces this run, and nothing it fetched may land after that.
    // See tests/stale-effect.test.ts.
    let alive = true;
    void (async () => {
      try {
        const res = await fetchWithDeadline(cardPath, { signal: leaveSignal() });
        if (!res.ok) return;
        // `ImageResponse` reports a drawing that threw inside the stream, after
        // a 200 has already gone out — so the body is checked, not the status.
        const blob = await res.blob();
        if (blob.type !== "image/png" || blob.size === 0) return;
        const file = new File([blob], RESULT_CARD_FILENAME, { type: "image/png" });
        if (!alive || !navigator.canShare?.({ files: [file] })) return;
        setResultCard({ path: cardPath, file });
      } catch {
        // Cut off by leaving, or never arrived: the press shares without it.
      }
    })();
    return () => { alive = false; };
  }, [cardPath, canSend, leaveSignal]);

  // Only the card drawn for the result on screen. A retake leaves the last one
  // in state, and it must not go out under a new score.
  const cardFile = resultCard !== null && resultCard.path === cardPath ? resultCard.file : null;

  /**
   * Hand the result to the share sheet: the card, a sentence, and a link —
   * to this pack's public page when the owner has already shared it, and to
   * the demo otherwise.
   *
   * Not async, and that is the design rather than a style. The sheet opens
   * only while the browser still counts this as the student's tap, and it
   * stops counting at the first await — so the card is fetched beforehand (the
   * effect above), `navigator.share` is the first thing that happens here, and
   * everything after it is chained rather than awaited. tests/result-card.test.ts
   * holds the handler to that.
   *
   * No sheet at all is most desktops, and there the sentence and the link go to
   * the clipboard instead. Never after a sheet has refused, though: that tap
   * is spent by then, and a clipboard write outside one is refused as well — so
   * a refusal is said out loud, and a cancelled sheet says nothing, because
   * somebody who opened it and changed their mind did what the button is for.
   */
  function shareResult() {
    const text = t("quiz.shareText", { score: result.score, total: result.total });
    const url = resultShareUrl(window.location.origin, locale, pack?.share_id);
    if (!canSend) {
      void copyText(`${text}\n\n${url}`).then((ok) => reportCopy(copyTimer, setCopied, ok ? "ok" : "failed"));
      return;
    }
    const shared = cardFile ? navigator.share({ files: [cardFile], text, url }) : navigator.share({ text, url });
    shared.then(
      () => setShareFailed(false),
      (e) => {
        // A cancel also takes down an earlier refusal: the sheet just opened.
        setShareFailed(!(e instanceof DOMException && e.name === "AbortError"));
      },
    );
  }

  // The read finished cleanly and there is no such pack: deleted, or never
  // this account's. The body below already says so and offers My packs; the
  // header used to offer "Back to pack" all the same, which led to a second
  // not-found. A read that failed is not this — the pack may well be there.
  const packMissing = !loading && !pack && !loadFailed;
  // What the start screen draws under a failed start. With no failure on
  // screen the code is null, and that is the plain Start button.
  const offers = failedStartOffers(genError ? failCode : null, plan);

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-3xl items-center justify-between px-4 sm:px-6 py-4 sm:py-6">
        <Link href="/" className="relative tap flex min-w-0 items-center gap-2">
          <NavLogo size={40} />
          <span className="truncate text-xl font-semibold">Stydra</span>
        </Link>
        <Link href={packMissing ? "/dashboard" : `/pack/${id}`} className="btn-ghost px-4 py-2 text-sm">
          {packMissing ? t("quiz.myPacks") : t("quiz.backToPack")}
        </Link>
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-3xl px-4 sm:px-6 pb-24 pt-4 sm:pt-8">
        {loading && <p className="text-sm" style={{ color: S.muted }}>{t("common.loading")}</p>}

        {!loading && !pack && (
          <div className="mt-12">
            <p className="max-w-[var(--measure)] text-base" style={{ color: S.prose }}>
              {loadFailed ? t("quiz.loadFailed") : t("quiz.notFound")}
            </p>
            {loadFailed ? (
              <button onClick={() => { setLoading(true); setReloadKey((k) => k + 1); }}
                className="btn-glow px-5 py-2.5 mt-4 inline-flex text-sm">
                {t("common.retry")}
              </button>
            ) : (
              <Link href="/dashboard" className="btn-glow px-5 py-2.5 mt-4 inline-flex text-sm">
                {t("quiz.myPacks")}
              </Link>
            )}
          </div>
        )}

        {/* Nothing to write a quiz from. Both links to this screen already
            hide themselves on a pack with no cards, so arriving here means a
            typed URL, a bookmark, a back button, or the case neither of those
            guards can see: a pack whose cards are all blank. It counts, so it
            passes every `flashcards.length > 0` in the app, and the prompt it
            joins to is a page of `Q:`/`A:` with nothing after either — which
            `checkText` accepts, the limiter charges for, and the model cannot
            write a question from. Say so instead of offering the button. */}
        {!loading && pack && !source && questions.length === 0 && !generating && (
          <div className="mt-12">
            <h1 className="font-display text-3xl sm:text-4xl font-bold">{pack.title}</h1>
            <p className="mt-2 max-w-[var(--measure)] text-base" style={{ color: S.prose }}>{t("quiz.noCards")}</p>
            <Link href={`/pack/${id}`} className="btn-glow px-5 py-2.5 mt-6 inline-flex text-sm">
              {t("quiz.backToPackBtn")}
            </Link>
          </div>
        )}

        {/* Start screen */}
        {!loading && pack && source && questions.length === 0 && !generating && (
          <div className="mt-12">
            <h1 className="font-display text-3xl sm:text-4xl font-bold">{pack.title}</h1>
            <p className="mt-2 max-w-[var(--measure)] text-base" style={{ color: S.prose }}>
              {t("quiz.subtitle")}
            </p>
            <div className="panel mt-8 p-5 text-left">
              <h2 className="font-display text-lg font-semibold mb-3" style={{ color: S.text }}>{t("quiz.howItWorks")}</h2>
              <ul className="space-y-2">
                {[
                  t("quiz.hiw1"),
                  t("quiz.hiw2"),
                  t("quiz.hiw3"),
                  t("quiz.hiw4"),
                ].map((item) => (
                  <li key={item} className="flex items-start gap-2 text-sm leading-relaxed" style={{ color: S.prose }}>
                    <Icon name="check" size={16} weight={2.25} style={{ color: S.primary }} /> {item}
                  </li>
                ))}
              </ul>
            </div>
            {genError && (
              <p role="alert" className="mt-6 rounded-xl px-4 py-3 text-sm" style={{
                background: "color-mix(in srgb, #F87171 10%, var(--bg))",
                border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))",
                color: "#F87171",
              }}>
                {genError}
              </p>
            )}
            {/* Said under the alert once the health route agrees the AI is
                down: the failure is ours, and nothing was counted. */}
            {aiDown && <AiDownNote className="mt-3" text={t("quiz.aiDownNote")} />}
            {/* What a failed start offers is decided in
                lib/quiz-failed-start.ts. At the month limit Try again cannot
                work until the 1st, so it is not drawn; a free account gets the
                plans in its place. After Retake the results that were on
                screen are one press away. */}
            <div className="mt-8 flex flex-wrap items-center gap-3">
              {offers.retry && <button onClick={startQuiz} className="btn-glow px-5 py-2.5 text-sm">{genError ? t("common.retry") : t("quiz.startQuiz")}</button>}
              {offers.plans && (
                <Link href="/upgrade" data-quiz-see-plans
                  className="btn-glow inline-flex min-h-11 items-center px-5 py-2.5 text-sm">
                  {t("quiz.seePlans")}
                </Link>
              )}
              {kept && genError !== null && (
                <button onClick={backToResults} data-quiz-back-to-results
                  className="btn-ghost min-h-11 px-5 py-2.5 text-sm">
                  {t("quiz.backToResults")}
                </button>
              )}
              {!offers.retry && (
                <Link href={`/pack/${id}`}
                  className="btn-ghost inline-flex min-h-11 items-center px-5 py-2.5 text-sm">
                  {t("quiz.backToPackBtn")}
                </Link>
              )}
            </div>
          </div>
        )}

        {/* Generating */}
        {generating && (
          <div className="mt-12 flex items-center gap-3">
            <div className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-t-transparent"
              style={{ borderColor: S.primary, borderTopColor: "transparent" }} />
            <p className="text-sm" style={{ color: S.muted }}>{t("quiz.generating")}</p>
          </div>
        )}

        {/* Quiz */}
        {asking && (
          <div onClickCapture={notePress}>
            {/* Progress */}
            <div className="mb-8">
              <div className="flex items-baseline justify-between mb-2 gap-3">
                <span className="mono text-sm" style={{ color: S.muted }}>
                  {t("quiz.questionOf", { current: current + 1, total: questions.length })}
                </span>
                {/* "Halfway" on the question that reaches the middle and "Last
                    question" on the last, in the place the count is every other
                    time. A width held for it, and the text set against the
                    right edge, so the label on the left does not move when the
                    words change length. */}
                <span className="label tnum min-w-[7.5rem] text-right" style={{ color: S.primary }}>
                  {milestone ? t(`quiz.${milestone}`) : t("quiz.answered", { count: progress.answered })}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full" style={{ background: S.border }}>
                <div className="study-fx-fill h-1.5 rounded-full"
                  style={{ width: `${progress.percent}%`, background: S.primary }} />
              </div>
            </div>

            {/* Question */}
            <div className="panel relative mb-6 p-6 sm:p-7">
              {/* "3 in a row", over the panel's own padding so it moves nothing. */}
              <StreakBadge run={correctRun(answers, questions)} live={answeredHere} />
              <p className="label mb-3" style={{ color: S.primary }}>
                {t("quiz.questionN", { n: current + 1 })}
              </p>
              {/* `wrap-anywhere` here and on the options, the explanation and
                  the results rows: a chemical name, a URL or a line of Korean
                  with no spaces (`:lang(ko)` is `word-break: keep-all`) is one
                  unbreakable word, and one of those was wider than a phone.
                  The whole page then scrolled sideways. */}
              {/* Through ModelProse, with the options and the results rows: the
                  model's own "**bold**" and "\( x^2 \)" were printed as typed. */}
              <h2 ref={questionRef} tabIndex={-1} className="font-display text-xl sm:text-2xl font-semibold leading-relaxed wrap-anywhere" style={{ color: S.text }}>
                <ModelProse text={questions[current].question} />
              </h2>
            </div>

            {/* Options. Their bottom margin and the line under them add up to
                the 2rem that was the margin alone. */}
            <div className="space-y-3 mb-2">
              {questions[current].options.map((option, i) => {
                const isSelected = selected === i;
                const isCorrect = i === questions[current].correct;
                const showResult = selected !== null;

                let borderColor: string = S.border;
                let bgColor: string = S.surface;
                const textColor: string = S.text;

                if (showResult) {
                  if (isCorrect) { borderColor = S.primary; bgColor = "color-mix(in srgb, var(--primary) 12%, var(--bg))"; }
                  else if (isSelected && !isCorrect) { borderColor = "#F87171"; bgColor = "color-mix(in srgb, #F87171 12%, var(--bg))"; }
                } else if (isSelected) {
                  borderColor = S.primary;
                }

                return (
                  <button key={i} onClick={() => handleAnswer(i)} disabled={selected !== null}
                    className={`transition-colors duration-fast ease-out w-full rounded-lg px-4 py-3 text-left ${optionFx(answeredHere, isSelected, isCorrect)}`}
                    style={{ background: bgColor, border: `1px solid ${borderColor}`, color: textColor, cursor: selected !== null ? "default" : "pointer" }}>
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="mono h-6 w-6 rounded-lg flex items-center justify-center text-xs font-semibold shrink-0"
                        style={{
                          background: showResult && isCorrect ? S.primary : showResult && isSelected && !isCorrect ? "#F87171" : S.border,
                          color: showResult && (isCorrect || (isSelected && !isCorrect)) ? S.primaryDark : S.muted
                        }}>
                        {String.fromCharCode(65 + i)}
                      </div>
                      <span className="min-w-0 text-sm leading-relaxed wrap-anywhere"><ModelProse text={option} /></span>
                      {showResult && isCorrect && <Icon name="check" size={19} weight={2.25} className="study-fx-check ml-auto shrink-0" />}
                      {showResult && isSelected && !isCorrect && <Icon name="x" size={19} weight={2.25} className="ml-auto shrink-0" />}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* A line of words back, for the eye: a right answer got a tint
                and a tick, a wrong one a red border, and neither got a word.
                One of four lines each way, by the question's place, so a run
                of right answers does not say the same thing four times.

                The room is held before there is anything to say: this line is
                on the page, empty and exactly as tall, from the moment the
                question is, so the words arrive without moving the button
                under them. One line, cut short rather than wrapped, for the
                same reason.

                `aria-hidden`, and outside the live region below on purpose.
                That region already says "Correct" or "Incorrect" and the right
                answer; a second sentence here would be the verdict announced
                twice.

                The scroll margin is what keeps it above the pinned Next when
                the press scrolls it into view (`verdictRow`): 9rem for the tab
                bar and the Next row, plus the safe area that row is lifted
                by. A margin for scrolling only; it takes no room.

                A wrong answer's four lines all say the reason is below. With
                no panel below, a run picked back up on a missed question, the
                line says "Incorrect" and points nowhere
                (lib/quiz-verdict.ts). */}
            <p ref={verdictRow} aria-hidden="true" data-quiz-verdict className="h-6 truncate scroll-mb-[calc(9rem+var(--safe-bottom))] text-sm font-medium leading-6"
              style={{ color: selected !== null && selected === questions[current].correct ? S.primary : S.prose }}>
              {selected !== null && (
                <span key={current} className={answeredHere ? "study-fx-reveal inline-block max-w-full truncate align-top" : "inline-block max-w-full truncate align-top"}>
                  {t(`quiz.${verdictLineKey(selected === questions[current].correct, current, loadingExplanation || !!explanation)}`)}
                </span>
              )}
            </p>

            {/* Wrong answer explanation: a plain surface panel that leads with
                the right answer and then says why (components/study-fx/ExplainPanel).
                The red stays on the option that was picked. */}
            {/* Mounted before an answer is picked and empty until one is: a
                live region announces changes to itself, so one that appears
                already holding the explanation says nothing. Right and wrong
                were both told entirely in colour — a tinted border and a ✓ —
                so the verdict is said here too, not just the explanation that
                only a wrong answer gets. */}
            <div role="status" aria-live="polite">
            {selected !== null && (
              <p className="sr-only">
                {selected === questions[current].correct ? t("quiz.answerCorrect") : t("quiz.answerWrong")}
              </p>
            )}
            {/* And which one it was. A wrong answer turns the correct
                option green and puts a ✓ on it — that ✓ is `aria-hidden`,
                because it is decoration once the verdict above is in words,
                and the border it sits in is a colour. Which left the right
                answer itself said nowhere: a student reading this screen with
                anything other than their eyes got "Incorrect" and no idea what
                the answer was.

                The explanation underneath is not that answer. It is a metered
                call that only fires when the pack loaded, it can fail or come
                back truncated, and a resumed run deliberately has none — so on
                a quiz picked back up mid-question there was nothing else on the
                screen at all. `quiz.correctLabel` is the sentence the results
                list already uses for this, in all ten languages.

                A second paragraph rather than a longer one: `role="status"` is
                atomic, so both are read as one, and two dictionary sentences
                glued end to end is a sentence no translator wrote. */}
            {selected !== null && selected !== questions[current].correct && (
              <p className="sr-only">
                {t("quiz.correctLabel", { answer: plainAnswer(questions[current].options[questions[current].correct]) })}
              </p>
            )}
            {/* `loadingExplanation || explanation` because a resumed quiz can
                have neither: the answer comes back with the run, and the
                reason comes back only if it had arrived before the student
                left. No second one is bought, and without this the student
                returns to an empty red box. Every live path sets one or the
                other, which is why this was never reachable before.

                `explainError` is the third: the reason could not be had. The
                panel is still drawn, for the right answer and for Try again,
                but the line of words above is not asked with it, so it does
                not say "the reason is below" over a sentence that is not one. */}
            {selected !== null && selected !== questions[current].correct && (loadingExplanation || explanation || explainError) && (
              <div ref={explainBox} className="mb-4 scroll-mb-36 rounded-xl p-4" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
                {/* The right answer first, then why, in a panel that holds
                    its height while the why is on its way. It was a red box
                    with one grey paragraph in it. The answer goes in as
                    its words: the panel prints the string it is handed, and
                    the option above it has already lost its stars. */}
                <ExplainPanel answer={plainAnswer(questions[current].options[questions[current].correct])} loading={loadingExplanation} explanation={explanation}
                  error={explainError?.text ?? null} onRetry={explainError?.retry ? retryExplain : undefined}>
                  {explanationTruncated && <PartialAnswer />}
                </ExplainPanel>
              </div>
            )}
            </div>

            {/* Next button. Sticky on a phone, pinned above the bottom nav,
                the way the review's rating row is (components/ReviewSession):
                four options and the explanation's reserved room are taller
                than a phone, so this sat under the fold, and under the nav
                bar, until the explanation landed and the focus rescue dragged
                the page down to it. Now it is where the thumb is from the
                press on, and nothing moves when the why arrives. The page's
                background, so the options do not show through.

                Never disabled. It was, for as long as the explanation request
                took, which with a slow model is a greyed primary button for
                most of a minute beside an answer already marked. The why is
                for the student who waits for it; the one who does not presses
                on, and lib/explain-turn.ts keeps the late reply off the next
                question.

                Live, but a press in its first moments is not taken: on a short
                phone this row lands over the lowest option, under the thumb
                that just pressed it. `handleNext` asks lib/next-press.ts.

                The whole row is the button, on a phone. The row's padding was
                12 px of nothing-to-press directly above the tab bar, and a
                thumb that came down a little low on Next had its tap handed to
                the nearest thing that could be pressed: a tab, and a different
                page. The button's `after` box now covers that padding (12 px,
                and 16 at the sides, plus the button's own 1 px border, since
                the box is measured from inside it), so the same tap is a press
                on Next. Nothing is drawn and nothing moves. */}
            {selected !== null && (
              <div className="max-md:sticky max-md:bottom-[calc(4rem+1px+var(--safe-bottom))] max-md:z-10 max-md:-mx-4 max-md:px-4 max-md:py-3"
                style={{ background: S.bg }}>
                <button ref={nextRef} onClick={handleNext}
                  className="btn-glow relative px-5 py-2.5 w-full text-sm max-md:after:absolute max-md:after:-inset-x-[17px] max-md:after:-inset-y-[13px] max-md:after:content-['']" onKeyDown={holdNext}>
                  {current < questions.length - 1 ? t("quiz.nextQuestion") : t("quiz.seeResults")}
                </button>
              </div>
            )}
          </div>
        )}

        {/* A perfect quiz, or one two or more up on the last, finished on this
            visit, gets the big burst. */}
        <QuizCelebration finished={finished} live={answeredHere} score={result.score} total={result.total} prev={lastScore} />

        {/* Results */}
        {finished && (
          <div className="text-center mt-8">
            <Icon name={result.icon} size={28} weight={2} className="study-fx-land mx-auto mb-4" style={{ color: S.primary }} />
            <h1 ref={scoreRef} tabIndex={-1} className="font-display tnum text-3xl sm:text-4xl font-bold" style={{ color: S.text }}>
              {result.score}/{result.total}
            </h1>
            <p className="tnum mt-2 text-base" style={{ color: S.prose }}>{t("quiz.percentCorrect", { percent: result.percent })}</p>
            {/* What a retake is for. The row is drawn on every results screen
                and holds one line's height when it has nothing to say (a first
                quiz, an equal or lower score, a pack edited since), so the
                sentence, the button and the list under it sit where they do
                when it speaks. */}
            <p data-quiz-up-from className="tnum mt-1 min-h-5 text-sm font-semibold leading-5" style={{ color: S.primary }}>
              {beaten !== null && t("quiz.upFrom", { prev: beaten, total: result.total })}
            </p>
            <p className="mx-auto mt-1 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>
              {t(`quiz.${bandKey(result.band)}`)}
            </p>

            {/* The next thing to do, under the score and not under the list.
                It was the last thing on the screen: below ten reviewed
                questions, about two phone screens down on a 7/10, so the one
                press that keeps a student studying was out of sight on the
                screen that asks for it. Into the cards, not onto the pack
                page; see the note on the row at the bottom, where this used
                to be and where Start studying still is when there is a miss.

                With a miss on the sheet it is the cards behind those misses
                (lib/quiz-missed.ts), dealt on the pack page by
                `?study=missed`; with none it is Start studying, and then the
                bottom row does not draw that link a second time.

                Above the streak pill on purpose. The pill is drawn when a
                read of `study_sessions` comes back, a second or so after
                this screen does, and anything under it moves down by its
                height when it lands. Nothing above this line arrives late. */}
            <div className="mt-6">
              {missed.length > 0 ? (
                <Link href={missedStudyHref(id, missed)}
                  className="btn-glow inline-flex min-h-11 w-full items-center justify-center px-5 py-2.5 text-sm sm:w-auto">
                  {t("quiz.studyMissed", { count: missed.length })}
                </Link>
              ) : (
                <Link href={`/pack/${id}?study=1`}
                  className="btn-glow inline-flex min-h-11 w-full items-center justify-center px-5 py-2.5 text-sm sm:w-auto">
                  {t("pack.startStudying")}
                </Link>
              )}
            </div>

            {/* What the quiz earned. This pill used to read "+{score × 15} XP
                earned" and no account anywhere received it — every level in the
                app is derived from the library by `xpFromCards`, so the number
                was gone the moment it was rendered. The streak is the thing
                sitting here that is true.

                Which is exactly why the second half of the sentence has to be
                earned separately. The number comes from a read of
                `study_sessions` and is right either way; "today is locked in"
                is a claim about a row, and when the write that would have made
                that row failed, the run this pill names is the one that breaks
                tomorrow. Same number, different sentence, and the amber says
                there is something to do about it. */}
            {/* The pill's room, held from the first frame of this screen for a
                student whose streak is being read. The pill used to be drawn a
                second or two after everything else, and the Review list and
                the row of actions under it dropped 62 px when it landed, on a
                screen the student had already started reading. A copy of the
                pill nobody can see or hear, wide enough for a three-figure
                streak, stands in the same grid cell and the real one is drawn
                over it, which is how the daily review holds its streak line.

                Signed out there is no read and no room. A read that comes back
                with no streak, or does not come back, gives the room up again:
                that is the rare case, and holding a gap open over nothing is
                worse than closing it once. */}
            <div data-streak-box className={streakBox ? "mt-6 grid justify-items-center" : undefined}>
            {streak !== null && streak > 0 && (
              <div className="col-start-1 row-start-1 inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm"
                style={dayRecorded
                  ? { background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }
                  : { background: "color-mix(in srgb, #F59E0B 12%, var(--bg))", border: "1px solid #F59E0B" }}>
                <span style={{ color: dayRecorded ? S.primary : "#F59E0B" }}>
                  {dayRecorded
                    ? t("quiz.streakSafe", { count: streak })
                    : t("quiz.streakDayNotSaved", { count: streak })}
                </span>
              </div>
            )}
            {streakBox && (
              <div aria-hidden data-streak-room
                className="invisible col-start-1 row-start-1 inline-flex items-center gap-2 rounded-lg border border-transparent px-4 py-2 text-sm">
                <span>{t("quiz.streakSafe", { count: STREAK_ROOM })}</span>
              </div>
            )}
            </div>

            {/* And the same warning again, standing on its own, for the two
                readings the pill above is never drawn for. A streak of null is
                the read of `study_sessions` having failed; a streak of 0 is a
                student on their first day, with nothing yet to name. Both were
                silent.

                Which mattered more than it looks, because the write that
                records today and the read that counts the streak go to that one
                table over one connection inside the same second. The reading
                that loses the day is the reading most likely to lose the number
                too — so the warning went missing in precisely the case it
                exists for, and a first day lost is the streak that never
                starts.

                `review.dayNotSaved` is the sentence the daily review has said
                here since it learned to ask. It names no number, which is what
                lets it be said when there is no number to name. */}
            {!dayRecorded && !(streak !== null && streak > 0) && (
              <p className="mt-6 text-sm" style={{ color: "#F59E0B" }}>
                {t("review.dayNotSaved")}
              </p>
            )}

            {/* Question review */}
            <div className="mt-10 text-left">
              <h2 className="font-display text-2xl sm:text-3xl font-semibold" style={{ color: S.text }}>{t("quiz.review")}</h2>
              <div className="rows mt-4" style={{ borderTop: `1px solid ${S.border}`, borderBottom: `1px solid ${S.border}` }}>
                {questions.map((q, i) => {
                  const userAnswer = answers[i];
                  const isCorrect = userAnswer === q.correct;
                  // The reason this student was shown when they missed it, if
                  // one arrived. Nothing is fetched here: a miss whose Next
                  // was pressed before the reply, or whose request failed,
                  // has no reason and the row is the two lines it always was.
                  const reason = isCorrect ? null : reasonAt(explanations, i);
                  return (
                    <div key={i} className="py-4">
                      <div className="flex items-start gap-3">
                        {/* Right and wrong, said in words. "Your answer: Kepler"
                            doesn't say which it was, and the border colour and
                            this glyph — read aloud as "check mark" — were the
                            only other things that did. */}
                        <Icon name={isCorrect ? "check" : "x"} size={16} weight={2.25} className="mt-0.5 shrink-0" style={{ color: isCorrect ? S.primary : "#F87171" }} />
                        <span className="sr-only">{isCorrect ? t("quiz.answerCorrect") : t("quiz.answerWrong")}</span>
                        <div className="min-w-0 flex-1">
                          <p className="mb-1.5 max-w-[var(--measure)] text-sm font-medium wrap-anywhere" style={{ color: S.text }}><ModelProse text={q.question} /></p>
                          <p className="text-sm wrap-anywhere" style={{ color: isCorrect ? S.primary : "#F87171" }}>
                            {t("quiz.yourAnswer", { answer: userAnswer !== null ? plainAnswer(q.options[userAnswer]) : t("quiz.notAnswered") })}
                          </p>
                          {!isCorrect && (
                            <p className="mt-1 text-sm wrap-anywhere" style={{ color: S.prose }}>
                              {t("quiz.correctLabel", { answer: plainAnswer(q.options[q.correct]) })}
                            </p>
                          )}
                          {/* Under the panel's own label, and printed the way
                              the panel prints it: `whitespace-pre-wrap` keeps
                              the line breaks and a code block's indent, and
                              the text arrived from the route already without
                              markdown marks. */}
                          {reason && (
                            <div data-quiz-reason className="mt-2.5">
                              <p className="label mb-1 flex items-center gap-1.5" style={{ color: S.muted }}>
                                <Icon name="bulb" size={13} />
                                {t("quiz.why")}
                              </p>
                              <p className="max-w-[var(--measure)] whitespace-pre-wrap text-sm leading-relaxed wrap-anywhere" style={{ color: S.prose }}>
                                {reason}
                              </p>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="mt-8 flex flex-wrap gap-3 justify-center">
              {/* Retake buys a new quiz, so the old run has to go with the old
                  questions — otherwise the load effect restores it over the
                  start screen the moment this page is opened again. It is the
                  only thing that removes a finished run. What it removes is
                  held in `kept` until the new quiz arrives, so a start that
                  fails can still go back to these results. */}
              <button onClick={() => { setQuestions([]); setAnswers([]); setExplanations([]); setCurrent(0); setSelected(null); setFinished(false); setStreak(0); setGeneratedAt(null); setShareFailed(false); setLastScore(null); setKept(keptRun({ finished, questions, answers, explanations, current, generatedAt, lastScore })); clearQuizRun(userId, packId); }}
                className="btn-ghost px-5 py-2.5 text-sm">
                {t("quiz.retakeQuiz")}
              </button>
              {/* The one number in the app worth showing somebody, and until
                  this the only way to show it was a screenshot — no name on it
                  and nowhere for a friend to go. See `shareResult`. */}
              <button onClick={shareResult}
                className="btn-ghost px-5 py-2.5 text-sm">
                {copied === "ok" ? t("pack.copied") : copied === "failed" ? t("pack.copyFailed") : t("quiz.shareResult")}
              </button>
              {/* Into the cards, not onto the pack page. A quiz is the other
                  first-class exit from a brand-new pack — it sits beside
                  "Start studying" on the screen that delivers one
                  (app/upload/page.tsx) — but the two do not leave the account
                  in the same place. A finished quiz writes a `study_sessions`
                  row, so it records the day and keeps the streak, and that is
                  all it writes: no `card_progress`, so no `next_review`, so
                  nothing is ever due. The daily cron counts due cards out of
                  `card_progress` alone (lib/reminder-queue.ts), which means a
                  student who only ever quizzes is filed under `skippedNoDue`
                  every night for the life of the account.

                  Rating one card is what ends that, and this was the button
                  standing between them and it. `?study=1` deals the first card
                  on arrival rather than describing it; it still lands on the
                  pack, so this takes nothing away — closing the session leaves
                  them on the overview this used to go to directly. It also
                  puts the real session summary in front of them, which is the
                  only screen in the app that asks for notification permission
                  (components/PushAsk.tsx) — so the streak this page just drew
                  becomes something we can defend tomorrow.

                  With a miss on the sheet, the bright button is the cards
                  behind those misses, and it is under the score, above the
                  list; Start studying stays here as the ghost beside it. With
                  no miss Start studying is itself that button under the
                  score, and is not drawn here again. */}
              {missed.length > 0 && (
                <Link href={`/pack/${id}?study=1`}
                  className="btn-ghost inline-flex min-h-11 items-center px-5 py-2.5 text-sm">
                  {t("pack.startStudying")}
                </Link>
              )}
            </div>
            {shareFailed && (
              <p role="alert" className="mt-3 text-sm" style={{ color: "#F87171" }}>
                {t("quiz.shareFailed")}
              </p>
            )}
          </div>
        )}
      </main>
    </div>
  );
}