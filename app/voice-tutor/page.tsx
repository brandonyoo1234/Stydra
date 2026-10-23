"use client";

import { useState, useEffect, useId, useRef, useCallback, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { supabase, getAuthHeaders } from "@/lib/supabase";
import { sharedGetUser } from "@/lib/shared-user";
import { S } from "@/lib/theme-tokens";
import { packIdFrom } from "@/lib/pack-id";
import { hereNow, signInHref } from "@/lib/safe-path";
import { authCheckResult } from "@/lib/auth-screen";
import { NavLogo } from "@/components/NavLogo";
import { speak as speakText, stopSpeaking, type SpeakOptions, type SpeakOutcome } from "@/lib/speech";
import type { StepSpeakOptions } from "@/lib/board-speech";
import { classifyBargeIn } from "@/lib/barge-in";
import { useI18n } from "@/app/language-provider";
import { speechLang } from "@/lib/i18n/config";
import { recentHistory, type TutorMessage } from "@/lib/tutor-history";
import { cardsFor, topicsFrom, turnQuery, PROMPT_TOPICS, TUTOR_CARDS_PER_PACK } from "@/lib/card-context";
import { PartialAnswer } from "@/components/PartialAnswer";
import {
  freshRecognition,
  retireRecognition,
  speechRecognitionSupported,
  useSpeechRecognitionSupported,
  type SpeechRecognitionLike,
  type SpeechRecognitionEvent,
  type SpeechRecognitionErrorEvent,
} from "@/lib/speech-recognition";
import { readApi, apiErrorMessage, apiTextOr } from "@/lib/api-response";
import { fetchWithDeadline, AI_REQUEST_DEADLINE_MS } from "@/lib/fetch-deadline";
import { useLeaveSignal } from "@/lib/leave-signal";
import { userMessage, UserFacingError } from "@/lib/user-error";
import { usePlanRefresh } from "@/lib/use-plan-refresh";
import { type Flashcard } from "@/lib/pack-shape";
import { readPackCards, type PackRead } from "@/lib/pack-content";
import { readOwnedAndShared } from "@/lib/study-packs";
import { subjectMenu } from "@/lib/subject-menu";
import { mayAnswerGenerally, tutorSubject } from "@/lib/tutor-subject";
import { useDropdownKeys } from "@/lib/use-dropdown-keys";
import PlanUnknown from "@/components/PlanUnknown";
import { UpgradePrompt } from "@/components/UpgradePrompt";
import UsageMeter from "@/components/UsageMeter";
import { readAllowance, spendOne, type Allowance } from "@/lib/usage-month";
import { PLAN_CHAT_QUOTA, quotaFor } from "@/lib/plan";
import { BrowserHint } from "@/components/BrowserHint";
import { useInAppBrowser } from "@/lib/use-in-app-browser";
import { Icon } from "@/components/Icon";
import { isAiOutageCode, useAiDown } from "@/lib/use-ai-health";
import { AiDownNote } from "@/components/AiDownNote";
import { micAlreadyBlocked, micRefused, micRefusedThrow } from "@/lib/mic-refusal";
import dynamic from "next/dynamic";
import { useBoardSpeech } from "@/lib/use-board-speech";
import { replyBoard, type ReplyBoard } from "@/lib/reply-board";

// The latest reply's whiteboard (w67). Only fetched once a reply carries one,
// so this screen's own chunk does not grow by the renderer.
// The chunk lands after the reply (and a locked board's words) are already on
// screen, so until it does the slot holds roughly the board's height on a
// phone. Without it the board arrived and pushed the status, controls and
// talk row down ~300px (CLS 0.37 at 360). 28rem matches a locked board at 360 (22rem left it
// ~94px short). An unlocked board is capped like a locked one but has no Unlock line, so its slot follows the window (360x740: 378px). A wide screen keeps its old flow.
const TutorBoard = dynamic(() => import("@/components/TutorBoard"), {
  ssr: false,
  loading: () => <div aria-hidden data-board-pending className="mt-3 min-h-[max(16.5rem,min(28rem,calc(100dvh-18.25rem)))] group-data-[board-unlocked]/board:min-h-[max(12rem,min(28rem,calc(100dvh-22.5rem)))] md:hidden" />,
});

/**
 * A pack as the subject menu draws it: a name, and the id to read it by. The
 * menu shows nothing else — not even a count — and this screen used to load
 * every card of every pack in the account to render it, on the one screen in
 * the app where the student is usually holding a phone to their ear. The cards
 * of the pack they settle on arrive when they settle on it; see
 * lib/pack-content.ts.
 */
type Pack = { id: number; title: string; created_at: string };
type Phase = "idle" | "listening" | "thinking" | "speaking";
/**
 * A turn. `hidden` is the one thing a voice turn has that a text one doesn't:
 * the prompt that starts a lecture is a real user turn as far as the model is
 * concerned — it is what the rest of the lecture continues from — and is not
 * something the student said. `truncated` is the other: the model ran out of
 * room mid-answer, which the transcript says and the voice does not, because
 * `speak` is handed the reply alone. `recentHistory` drops both on their way
 * out.
 */
type VoiceMessage = TutorMessage & { hidden?: true; truncated?: true; code?: string } & ReplyBoard;
/** The three things the status can say when the session is not running. */
type IdleKey = "voiceTutor.tapToStart" | "voiceTutor.startingLecture" | "voiceTutor.lectureUnavailable";
/**
 * What the orb says, and what pressing it does — the two halves of one claim.
 *
 * `press` is null where there is nothing to do, and that is a state the button
 * has to *show* rather than swallow: a control that looks pressable and isn't
 * is the same lie as a label naming an action the handler never takes.
 */
type OrbPress = "toggleSession" | "openMic" | "stopReply";
type OrbAction = { labelKey: string; press: OrbPress | null };

// ---------------------------------------------------------------------------
// The typed tutor, offered where the spoken one cannot run
// ---------------------------------------------------------------------------
/**
 * "The text AI tutor works here." and the button that opens it.
 *
 * One component because the sentence is said in two places and has to mean the
 * same thing in both: on the panel for a browser with no speech recognition,
 * and under the orb when the microphone has been blocked. In either the
 * student came to talk to a tutor and cannot, and the typed one needs neither
 * a recogniser nor a permission.
 *
 * The button opens the tutor where the student is standing. It was a link to
 * Home, and Home does not open the tutor: on a phone the typed tutor is a
 * sheet that comes up on this event and nothing else (app/loading-wrapper.tsx
 * listens, on every signed-in screen but /auth and /onboarding, this one
 * included), so the press landed on Home with the sheet shut and the row that
 * opens it two screens down. At the rail's width the same event expands a
 * collapsed rail and is otherwise nothing. Dressed as the link it replaced:
 * the sentence it ends has not changed. `tap-tall` beside `tap` is what makes
 * the one line of `text-sm` answer a thumb over 44px.
 */
function TextTutorOffer({ className }: { className: string }) {
  const { t } = useI18n();
  return (
    <p className={className} style={{ color: S.prose }}>
      {t("voiceTutor.textTutorHere")}{" "}
      <button type="button" data-open-text-tutor
        onClick={() => window.dispatchEvent(new CustomEvent("open-ai-tutor"))}
        className="relative tap tap-tall inline cursor-pointer bg-transparent p-0 text-left font-medium underline underline-offset-4" style={{ color: S.accent }}>
        {t("voiceTutor.openTextTutor")}
      </button>
    </p>
  );
}

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------
function VoiceTutorInner() {
  const leaveSignal = useLeaveSignal();
  const router = useRouter();
  const searchParams = useSearchParams();
  // A pack id, by the one definition the routes and the other screens use.
  // This was `Number()` — the fifth answer to a question tests/pack-id.test.ts
  // says has one home — so `?pack=abc` became NaN, which matches no pack and
  // is not null either: the subject list below then had *no* option marked
  // selected, not even "General".
  const urlPackId = packIdFrom(searchParams.get("pack") ?? "");
  const isLectureMode = searchParams.get("mode") === "lecture";
  const { locale, t } = useI18n();

  /**
   * Whether this browser can transcribe at all — asked here, during render,
   * because it decides what this screen *is*, not what a button does.
   *
   * `startListening` asks the same question further down, and until now that
   * was the only place anything asked it. That check happens after the plan
   * gate, which means after the checkout: somebody on a browser with no
   * recogniser was shown a paywall for Voice Tutor, paid $7.99 for it, landed
   * on the orb, tapped it and got a mic error. The advert this app is about to
   * run sends its whole audience into Instagram's in-app webview, which on iOS
   * is a non-Safari browser and therefore exactly that case — so the browser
   * that cannot run the feature is the browser most of the buyers arrive in.
   *
   * The hook and not `speechRecognitionSupported()`: this is a render reading
   * a browser global, and the plain call would answer differently on the
   * server than on the client. See lib/speech-recognition.ts, which spells out
   * which of the two each kind of caller wants.
   */
  const speechSupported = useSpeechRecognitionSupported();
  const inAppBrowser = useInAppBrowser();

  const [packs, setPacks] = useState<Pack[]>([]);
  // Only ever shown inside the subject menu — this page is a live voice
  // session, and a banner across it would interrupt something in progress.
  const [packsFailed, setPacksFailed] = useState(false);
  // Whether the read is over — which `packs.length` cannot say, because an
  // account with nothing in it and a read still in flight are both `[]`. The
  // lecture below has to tell those apart to know when to stop waiting, and so
  // does the subject menu: see lib/subject-menu.ts for what it used to say to a
  // student whose forty packs were still on their way.
  const [packsLoaded, setPacksLoaded] = useState(false);
  const [selectedPackId, setSelectedPackId] = useState<number | null>(urlPackId);
  // Null until the read answers. It used to start at "free", so every Pro
  // subscriber got the "upgrade to Pro" pitch for the length of an auth round
  // trip, on every visit — and a failed read left them there for good.
  const [plan, setPlan] = useState<string | null>(null);
  // The *session* read failing, not the plan read. Those used to share one flag
  // and one full-screen surface, and the plan half of that was a wall in front
  // of a free feature: nothing on this screen has consulted `plan` since
  // 5f32415 — the meter is drawn off `usage`, the upsell off `usage.used` — so
  // a student whose profile row didn't come back was shown "we couldn't check
  // your plan" instead of a tutor whose answer would not have changed either
  // way. Not knowing *who* is here is different: there is no transcript to
  // save, no packs to offer and no quota to spend against, so that one keeps
  // the wall.
  const [sessionFailed, setSessionFailed] = useState(false);
  const [planKey, setPlanKey] = useState(0);
  const [userId, setUserId] = useState<string | null>(null);
  // Read off the same session as the id above, and used for the same two
  // things: it is what the wall's `upgrade_shown` is joined on at Meta's end,
  // and it is the field of the Lemon Squeezy form a buyer would otherwise be
  // typing out on a phone.
  const [userEmail, setUserEmail] = useState<string | null>(null);
  // What is left of this month's free tutor replies, or null — an unknown
  // plan, an unlimited one and a count that didn't come back all mean draw
  // nothing. See lib/usage-month.ts.
  const [usage, setUsage] = useState<Allowance | null>(null);
  // Someone who just paid in the checkout tab comes back to this one.
  usePlanRefresh(userId, plan, (next) => {
    setPlan(next);
    // The meter goes with the purchase. `usage` is only ever drawn for a finite
    // quota and it was counted under the old plan, so leaving it up shows
    // somebody who has just paid "10 of 10 replies used" until they reload —
    // on the one screen they came back to in order to use what they bought.
    if (!isFinite(quotaFor(PLAN_CHAT_QUOTA, next))) setUsage(null);
  });
  const [phase, setPhase] = useState<Phase>("idle");
  const [transcript, setTranscript] = useState("");
  // The device had no voice for the last reply: the words are then the only
  // way to it, so a board's prose is shown under the board (see the stage).
  const [noVoice, setNoVoice] = useState(false);
  const [statusText, setStatusText] = useState(isLectureMode ? t("voiceTutor.startingLecture") : t("voiceTutor.tapToStart"));
  // What the status says while nothing is happening, held as a key so the
  // effect below can re-translate it — and so it can stop being "Starting
  // lecture…", which is a promise with an expiry date.
  const [idleKey, setIdleKey] = useState<IdleKey>(isLectureMode ? "voiceTutor.startingLecture" : "voiceTutor.tapToStart");
  const [active, setActive] = useState(false);
  /**
   * The browser refused the microphone, as opposed to failing to open it.
   *
   * A refusal is not asked about again: once a student has pressed Block (or a
   * school laptop or an in-app browser has pressed it for them) every later
   * `start()` is answered with the same refusal and no prompt. "Mic error, tap
   * to retry" on that is a loop. While this is true the screen names the
   * permission and offers the typed tutor under the orb; the next microphone
   * that really opens (`onstart`) clears it.
   */
  const [micBlocked, setMicBlocked] = useState(false);
  /**
   * The Permissions API's answer, where there is one, read once on arrival.
   * Only the lecture's auto-start reads it: that is the one place this screen
   * spends a reply before the student has pressed anything, on a session that
   * cannot go on past its first paragraph without a microphone.
   */
  const micKnownBlockedRef = useRef(false);
  useEffect(() => {
    let alive = true;
    void micAlreadyBlocked().then((blocked) => { if (alive) micKnownBlockedRef.current = blocked; });
    return () => { alive = false; };
  }, []);
  // One array, two audiences. The model gets all of it — including the prompt
  // that starts a lecture, which it needs in order to continue one — and the
  // transcript below gets everything without `hidden`. They used to be the same
  // list with no flag, so entering Lecture Mode opened with a five-line English
  // prompt in a bubble labelled "You", in all nine languages.
  const [messages, setMessages] = useState<VoiceMessage[]>([]);
  // `sendToAI` is deliberately stable ([] deps), so it cannot read `messages`
  // directly without freezing the conversation at the empty array it started
  // as — the same staleness the refs above exist for, applied to the one piece
  // of state the tutor's memory is made of.
  const messagesRef = useRef<VoiceMessage[]>([]);
  useEffect(() => { messagesRef.current = messages; }, [messages]);
  const [packMenuOpen, setPackMenuOpen] = useState(false);
  const packMenuId = useId();

  // Same contract as the two nav dropdowns, from the same hook: arrow keys and
  // Home/End move through the list, Escape closes it and hands focus back to
  // the trigger. The backdrop below it is a click target and nothing else, so
  // without this the only way out of an open pack list is to tab through every
  // pack in the account — and this is the longest of the three lists.
  const {
    triggerRef: packMenuTriggerRef,
    listRef: packMenuListRef,
    close: closePackMenu,
    onTriggerKeyDown: onPackMenuTriggerKeyDown,
  } = useDropdownKeys<HTMLDivElement>(packMenuOpen, setPackMenuOpen);
  const lectureStartedRef = useRef(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const activeRef = useRef(false);
  /**
   * Which session is the live one, counted up every time one ends.
   *
   * A turn is asked for by a session and answered a long time later — a model
   * call on mobile data, which is the whole of the wait the "Thinking…" status
   * covers. "End session" cannot reach into that: the request is already gone,
   * and when it lands the reply is appended and read out loud, so a student who
   * ended the session and put the phone down heard the tutor start talking to
   * the room. The orb went with it — `speak` sets the phase to "speaking" — and
   * because nothing resumes a session that is over, it stayed there, under a
   * button that now reads "Start talking".
   *
   * `activeRef` is not enough to decide this. Ending and starting again is one
   * tap each, and it leaves `activeRef` true with the abandoned turn still in
   * flight — so the answer to a question from the session before arrives in the
   * middle of the new one, spoken over whatever is happening there. A counter
   * says which session asked, which is the thing that has to match.
   */
  const sessionRef = useRef(0);
  const phaseRef = useRef<Phase>("idle");
  /**
   * Whether a microphone is open right now.
   *
   * `recognitionRef.current` being non-null doesn't answer this: a recogniser
   * exists from the moment it's constructed and stays in the ref after it has
   * ended. What the resume path needs to know is whether the student may be
   * mid-sentence into a live one, because starting a fresh recogniser over the
   * top of that discards what they have said so far — the same lost first word
   * this whole change is about.
   */
  const micLiveRef = useRef(false);
  /**
   * What the tutor is currently saying, for telling the student apart from the
   * speaker. Empty whenever nothing is being spoken. See lib/barge-in.ts.
   */
  const spokenTextRef = useRef("");
  /**
   * The microphone refused to open during this reply, so stop asking.
   *
   * Without this the two halves of the fix make a spin loop out of each other:
   * `onend` reopens the mic while the tutor is speaking, and a mic that fails
   * on `start` — permission denied is the ordinary way — raises `onerror` and
   * then `onend`, which reopens it, which fails. That is a tight loop running
   * for the length of every reply on exactly the devices where the student
   * already can't talk to us. One failure per reply is enough to learn from.
   */
  const bargeInBrokenRef = useRef(false);
  /** The reply's whiteboard read aloud a step at a time (lib/board-speech.ts). */
  const board = useBoardSpeech();
  const { abort: abortBoard, hold: holdBoard, start: startBoard, speechFor: boardSpeechFor } = board;
  /** Bumped by every reply spoken: a board still loading for an older one stays quiet. */
  const boardTurnRef = useRef(0);
  // `speak`/`sendToAI` are intentionally stable ([] deps) because the speech
  // callbacks capture them for the lifetime of an utterance — but that also
  // froze `t` at first render, so switching language mid-session left every
  // status string in the old language. Mirror it into a ref like phase/active.
  const tRef = useRef(t);
  const lectureModeRef = useRef(isLectureMode);
  // Same staleness bug, but with teeth: `sendToAI` sent a frozen `locale` to
  // /api/chat, so after switching language the tutor kept answering in the old
  // one for the rest of the session.
  const localeRef = useRef(locale);
  // Same reason as the three above: the press-time allowance read needs to
  // know whose month to count, and `sendToAI` may not grow a dependency.
  const userIdRef = useRef<string | null>(null);

  // Keep phaseRef in sync
  useEffect(() => { phaseRef.current = phase; }, [phase]);
  useEffect(() => { activeRef.current = active; }, [active]);
  useEffect(() => { tRef.current = t; }, [t]);
  useEffect(() => { lectureModeRef.current = isLectureMode; }, [isLectureMode]);
  useEffect(() => { localeRef.current = locale; }, [locale]);
  useEffect(() => { userIdRef.current = userId; }, [userId]);

  // `statusText`'s initial value is computed once, during the first render —
  // which happens BEFORE LanguageProvider has read the saved locale out of
  // localStorage. So a Sinhala user's idle prompt rendered in English. Re-derive
  // it whenever the language changes, but only while idle, so this never stomps
  // on a live "Listening…"/"Thinking…" status mid-session.
  useEffect(() => {
    if (active || phase !== "idle") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- re-derives the idle prompt after LanguageProvider reads the saved locale
    setStatusText(t(idleKey));
  }, [t, idleKey, active, phase]);

  // Stop all audio + mic when leaving the page (unmount)
  useEffect(() => {
    return () => {
      activeRef.current = false;
      try { stopSpeaking(); } catch {}
      retireRecognition(recognitionRef.current);
      recognitionRef.current = null;
    };
  }, []);

  // Auth + data load
  useEffect(() => {
    // Retry starts a second load without cancelling the first, so the attempt
    // the student gave up on can land afterwards and write its own failure over
    // a screen that has already loaded. Nothing this run read reaches the
    // screen once the run has been replaced. See tests/stale-effect.test.ts.
    let alive = true;
    sharedGetUser(supabase).then(async ({ data, error: sessionError }) => {
      if (!alive) return;
      if (!data.user) {
        // No user is two facts in one slot. `getUser()` is a network round
        // trip, so it answers "nobody" both when the session is genuinely over
        // and when the question never reached the auth server at all — a
        // dropped connection, a 502 from the platform, a reply it could not
        // parse. Every one of those resolves with `user: null` and something
        // in `error`, so the error slot is the only thing that tells them
        // apart, and this branch used to destructure it away.
        //
        // Acted on as a session that ended, it takes a student who is signed
        // in and drops them on a sign-in form for the account they are already
        // in — and on this screen that also stops a lecture that was about to
        // start and kills the microphone. `authCheckResult` is the same
        // three-way /auth and /settings decide by: a verdict on the token
        // (400/401/403, or no error at all) is an answer; everything else is
        // silence. Silence leaves the reader here, with a retry.
        //
        // `userId` is still null at this point, so the retry surface is the
        // gate below — `PlanUnknown`, whose Retry bumps `planKey` and runs this
        // whole effect again.
        if (authCheckResult(false, sessionError) === "failed") {
          console.error("[voice-tutor] couldn't read the session:", sessionError);
          setSessionFailed(true);
          return;
        }
        // With the pack they were asking about — this screen reads `?pack=` for
        // which subject the tutor is on, and a bare /auth drops it. See
        // `signInHref`: the session lapsing mid-visit is what this branch is.
        router.replace(signInHref(hereNow()));
        return;
      }
      setUserId(data.user.id);
      setUserEmail(data.user.email ?? null);
      // One profile read, not two. This used to call `readPlan` itself and then
      // `readAllowance`, which reads the plan again to know what to compare a
      // count against — two round trips to the same row, and the first of them
      // was the one that walled the screen when it failed.
      //
      // The meter is drawn before the first turn is spent rather than after the
      // first refusal — the whole point of a meter. A free account is the only
      // one with a finite chat quota, so on every paid plan `allowance` comes
      // back null and nothing is drawn. See lib/usage-month.ts.
      const { allowance, plan: p, error: usageError } =
        await readAllowance(supabase, data.user.id, "chat", PLAN_CHAT_QUOTA);
      if (!alive) return;
      // Null is "the read failed", not "this account is free" — see the state
      // above, and note what does *not* happen next: no early return. An
      // unreadable plan costs this visit its meter and nothing else. The tutor
      // below is free for its first ten replies either way, and the packs read
      // that fills the subject menu has no opinion about billing at all.
      if (p === null) console.error("[voice-tutor] couldn't read the plan; the meter is off for this visit");
      else setPlan(p);
      if (usageError) console.error("[voice-tutor] couldn't read this month's tutor replies:", usageError);
      setUsage(allowance);
      // Owned and shared: the subject menu is what the tutor can be asked
      // about, and a pack a study group shared is exactly the material a
      // student wants a tutor for — see lib/study-packs.ts. Paged: a pack past
      // PostgREST's silent 1000-row cut-off is a pack they cannot ask about.
      // `created_at` isn't drawn; it is the order the menu is in.
      const { rows: packsData, complete: packsComplete, error: packsError } =
        await readOwnedAndShared<Pack>(supabase, data.user.id, (scope) => {
          const q = supabase.from("packs").select("id, title, created_at");
          return "ids" in scope ? q.in("id", scope.ids) : q.eq("user_id", scope.userId);
        });
      if (!alive) return;
      // supabase-js reports failure in `error` rather than by throwing, so this
      // used to leave the subject menu showing "No packs yet" — and the tutor
      // then answered with no idea what the student is studying.
      if (packsError || !packsComplete) {
        console.error("[voice-tutor] couldn't load the packs:", packsError ?? "incomplete");
        setPacksFailed(true);
        setPacksLoaded(true);
        return;
      }
      setPacks(packsData);
      setPacksLoaded(true);
    }).catch((e) => {
      // Nothing used to catch this, and everything below the first await is a
      // setState: a throw anywhere in it left the screen on its opening state
      // with no session, no packs and no way to ask again. `sessionFailed` is
      // the one surface here that offers a retry, and "we couldn't check" is
      // what actually happened.
      console.error("[voice-tutor] session lookup failed:", e);
      if (!alive) return;
      setSessionFailed(true);
      // And the packs, which is the half of this that survives. `sessionFailed`
      // only reaches a screen while `userId` is still null; a throw in the
      // packs read below the session lands on the tutor itself, where the read
      // is over and nothing had said so — so the subject menu sat on "No packs
      // yet" for the rest of the visit and a `mode=lecture` arrival waited
      // under "Starting lecture…" for a read that had already stopped.
      setPacksFailed(true);
      setPacksLoaded(true);
    });
    return () => { alive = false; };
  }, [router, planKey]);

  // The transcript is the conversation minus the turns the student didn't make.
  const shownMessages = messages.filter((m) => !m.hidden);
  /**
   * "This is on our side", on the transcript under a turn an outage failed.
   *
   * The sentence above it, "Couldn't reach the AI just now. Try again in a
   * moment.", is spoken and reads as the student's connection. This one is
   * drawn and never spoken: it arrives after a second request, by which time
   * the microphone is open again, and a line about plans and saved cards read
   * aloud into a conversation is the tutor talking over the student. Asked of
   * /api/health/ai only while such a turn is the last one shown.
   */
  const lastShown = shownMessages[shownMessages.length - 1];
  /** The tutor's latest reply, whose whiteboard (if it drew one) sits under the orb. */
  const latestBoard = [...shownMessages].reverse().find((m) => m.role === "assistant");
  const aiDown = useAiDown(isAiOutageCode(lastShown?.code) && lastShown?.role === "assistant" && lastShown.failed === true);

  // What the subject menu may say, which is a different question from what is
  // in `packs`: an empty array is the first thing this screen has and the last
  // thing it should draw a sentence from. See lib/subject-menu.ts.
  const menu = subjectMenu(packs, packsLoaded, packsFailed);

  // Which subject this tutor is on, which is a different question from which
  // row of `packs` matches an id: `?pack=` names a pack before the read that
  // could resolve it has started, and `find(...) ?? null` answered that with
  // the same `null` the student gets for choosing General. See
  // lib/tutor-subject.ts.
  const subject = tutorSubject(packs, packsLoaded, packsFailed, selectedPackId);
  const selectedPack = subject.state === "chosen" ? subject.pack : null;
  // Whether the tutor is answering as General: the student chose it, or the
  // pack `?pack=` named is known to be gone (a clean read came back without
  // it). The second used to print "check your connection" for the whole visit
  // over a connection that had just worked, on a link to a deleted pack.
  const onGeneral = mayAnswerGenerally(subject);
  // What the trigger is allowed to print. "General — no specific pack" is a
  // statement about what the tutor will answer from, so it belongs to the
  // states that mean it; the other two say what is actually true of the read,
  // matching the sentence the menu below shows for the same read.
  const subjectLabel =
    subject.state === "chosen" ? subject.pack.title
      : subject.state === "general" || subject.state === "missing" ? t("voiceTutor.generalPack")
      : subject.state === "pending" ? t("common.loading")
      : t("common.loadFailed");
  // `subject` is derived, so it gets a fresh identity on every render. Listing
  // it as a dep made `sendToAI` — and therefore `startListening`,
  // `toggleSession` and `handleOrbClick` — rebuild every render, which defeated
  // the memoization and churned the SpeechRecognition handlers. Read it through
  // a ref at call time instead: stable identity, and always the current subject.
  const subjectRef = useRef(subject);
  useEffect(() => { subjectRef.current = subject; });

  /**
   * The read of one pack's cards, kept for as long as that pack is the subject.
   *
   * A ref rather than state because nothing renders these: they are read at the
   * moment a turn is sent, and `sendToAI` is deliberately stable, so state here
   * would either freeze inside its closure or rebuild the speech handlers every
   * time a pack was chosen — the churn the ref above already exists to avoid.
   *
   * The promise, not the cards, so that a turn spoken while the read is still
   * in flight waits for the one already running instead of starting a second.
   */
  const packCardsRef = useRef<{ packId: number; load: Promise<PackRead<Flashcard[]>> } | null>(null);

  /** Start the read for a pack, or hand back the one already in flight. */
  const packCards = useCallback((packId: number) => {
    const cached = packCardsRef.current;
    if (cached?.packId === packId) return cached.load;
    const entry = { packId, load: readPackCards(supabase, packId) };
    packCardsRef.current = entry;
    // A failure is deliberately not remembered. Without this the first dropped
    // request would apologise on every turn for the rest of the session, and
    // the only cure on a live voice screen would be reloading it.
    void entry.load.then((res) => {
      if ((res.error || !res.content) && packCardsRef.current === entry) packCardsRef.current = null;
    });
    return entry.load;
  }, []);

  // Warmed when the subject is chosen, so the wait lands in the pause before
  // the student speaks rather than inside their first sentence. Only for a pack
  // that is actually theirs: `?pack=` can name one this account doesn't own,
  // and a read RLS will refuse is not worth sending on arrival.
  useEffect(() => {
    if (selectedPackId !== null && packs.some((p) => p.id === selectedPackId)) void packCards(selectedPackId);
  }, [selectedPackId, packs, packCards]);

  // speak → startListening → sendToAI → speak is a real cycle, not an accident
  // of ordering: the tutor speaks, then listens, then answers, then speaks
  // again. Each callback therefore referenced one declared below it, and React
  // Compiler responded by refusing to optimise this component at all — the
  // heaviest screen in the app, re-rendering on every interim speech result.
  //
  // Breaking the cycle at one point is enough. `speak` and `startListening`'s
  // own restart path go through this ref; everything else can then be declared
  // in call order.
  const startListeningRef = useRef<() => void>(() => {});

  /**
   * Hand the microphone back to the student after a reply.
   *
   * Not simply `startListening()`, which is what this used to be. The mic is
   * now open *during* the reply, so by the time the last word is said the
   * student may already be a sentence into their next question. Building a
   * fresh recogniser at that moment throws it away and they have to start
   * again — and they can't tell that it happened, because the orb looked like
   * it was listening the whole time.
   */
  const resumeListening = useCallback(() => {
    // The phase is set here rather than left to `rec.onstart`. That handler
    // refuses to relabel the orb while `phaseRef` still reads "speaking" — on
    // purpose, because the mic now comes up *during* a reply and a mic opening
    // is no longer the same event as the tutor stopping. So a caller arriving
    // from "speaking" and trusting `onstart` to say so got nothing said at all.
    if (!speechRecognitionSupported()) {
      // Nothing to hand the mic to, and no `onstart` to arrive later either:
      // `startListening` writes the reason and returns. The phase is the part
      // it cannot write, and leaving it at "speaking" pulses the orb 🔊 and
      // animates the sound wave over silence — with no branch in
      // `handleOrbClick` for a speaking phase that has nothing in the air, so
      // only End session got the student out.
      setPhase("idle");
      startListeningRef.current();
      return;
    }
    setPhase("listening");
    setStatusText(tRef.current("voiceTutor.listening"));
    if (!micLiveRef.current) startListeningRef.current();
  }, []);

  /**
   * The reply is no longer in the air.
   *
   * Three things mean this — the student tapped the orb, they talked over it,
   * or they left the tab — and each owes the same three jobs: stop the voice,
   * forget what was being said, and say on screen that it stopped. Only the
   * talked-over-it path ever did all three. The other two called `stopSpeaking`
   * on its own, which is the one call whose effect cannot be seen: it bumps the
   * generation in lib/speech.ts, so the utterance's `onEnd` never fires — and
   * `onEnd` was what cleared the echo reference and handed the mic back.
   *
   * What the student got instead was an orb still pulsing 🔊 over silence, a
   * status still offering to let them interrupt, and `spokenTextRef` still
   * holding the whole reply. That last one is the quiet half: `classifyBargeIn`
   * compares what it hears against it, so their next few sentences came back
   * "echo" and were dropped without a word.
   */
  const stopReply = useCallback(() => {
    // A board being read aloud keeps the step it is on; its play button picks
    // up from there. Without this its watchdog would say the next step.
    holdBoard();
    stopSpeaking();
    spokenTextRef.current = "";
    if (!activeRef.current) {
      setPhase("idle");
      setStatusText(tRef.current("voiceTutor.tapToStart"));
      return;
    }
    resumeListening();
  }, [resumeListening, holdBoard]);

  // Also stop audio if the tab is hidden (e.g. user switches tabs)
  //
  // Killing the reply is the whole point — it is playing out loud into a room
  // the student has walked away from — so the state to land in is the one a
  // reply that finished normally lands in, which is what `stopReply` is. It
  // used to land nowhere: the audio stopped and every other trace of the reply
  // stayed, so coming back to the tab found a tutor that looked mid-sentence
  // and would not hear you.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden" && phaseRef.current === "speaking") {
        stopReply();
      }
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [stopReply]);

  // Speak AI reply with the best available free neural voice, in the language
  // the reply is actually written in.
  //
  // `step` is one sentence of a whiteboard being read aloud (`speakSteps`
  // below): the same voice, status and mic as a whole reply, but its end and
  // its outcome belong to lib/board-speech.ts, which hands the mic back only
  // when the last step ends.
  const speak = useCallback((text: string, step?: StepSpeakOptions): Promise<SpeakOutcome> => {
    if (!step) {
      // A board still being read, or still loading, belongs to the reply before this one.
      boardTurnRef.current++;
      abortBoard();
    }
    setPhase("speaking");
    // Read back by the barge-in check for as long as this reply is in the air:
    // a phrase that appears in here arrived through the speaker, not the room.
    // A board sets it once, to every sentence it is about to say.
    if (!step) spokenTextRef.current = text;
    const opts: SpeakOptions = {
      lang: speechLang(localeRef.current),
      // The reply is spoken from after an await, so this screen can be gone by
      // the time it is said — and on the failure path below it is *because*
      // this screen is gone, since leaving is what aborted the request. Without
      // this the student who tapped away from the orb heard "something went
      // wrong" read out to them on the dashboard.
      signal: leaveSignal(),
      onStart: () => {
        setPhase("speaking");
        // Firefox, and every non-Safari browser on iOS, cannot transcribe at
        // all. Both of the strings below promise a microphone — "speak anytime",
        // "or speak to interrupt" — and on those browsers there isn't one, while
        // this is the only instruction on the screen. A lecture reaches here
        // without ever needing a mic, so this is not a corner: it is what that
        // student is told for the whole reply. Tapping the orb still stops it.
        const canHear = speechRecognitionSupported();
        setStatusText(tRef.current(
          !canHear ? "voiceTutor.tapToStopSpeaking"
            : lectureModeRef.current ? "voiceTutor.speakAnytime"
            : "voiceTutor.tapToInterrupt",
        ));
        // The microphone comes up with the voice, and this line is the fix.
        // Both status strings above have always told the student they can talk
        // over the reply — and until now the recogniser was only ever started
        // again from `onEnd`, so for the entire time the tutor was speaking
        // there was no mic open to talk into. The screen's own handler for
        // "interrupted while speaking" could not run, because nothing could
        // deliver a result to it.
        //
        // `canHear` guards it because `startListening` announces a mic it could
        // not build — the right thing to say to a student who is waiting to be
        // heard, and the wrong thing to say over a reply that is playing, where
        // it replaced the line above one statement after it was set.
        //
        // A board's steps are one reply, so its mic comes up once. Every step
        // passes through here, and `startListening` retires the live recogniser
        // to build a new one: called per step, it threw away whatever the
        // student had said over the step before, and chimed again under the
        // voice on the browsers that chime. A live mic is left alone, and one
        // that refused during this board stays refused until the board ends —
        // `speakSteps` clears that once, as a whole reply clears it here.
        if (!step) bargeInBrokenRef.current = false;
        const micHeld = !!step && (micLiveRef.current || bargeInBrokenRef.current);
        if (canHear && activeRef.current && !micHeld) startListeningRef.current();
        step?.onStart();
      },
      onEnd: () => { spokenTextRef.current = ""; if (activeRef.current) resumeListening(); },
      onError: () => { spokenTextRef.current = ""; if (activeRef.current) resumeListening(); },
    };
    if (step) return speakText(text, { ...opts, signal: opts.signal, onProgress: step.onProgress, onEnd: step.onEnd, onError: step.onError });
    const said = speakText(text, { ...opts, signal: opts.signal });
    void said.then((outcome) => {
      // Below the early return, never above it. `speak` resolves as soon as the
      // utterances are queued, not when they finish — an "ok" here means the
      // reply is *about to be spoken*, so clearing the echo reference at this
      // point would blank it for the whole time it is needed and every syllable
      // coming back through the speaker would read as the student talking.
      // "superseded" is another call's turn now, and that call set this ref.
      if (outcome !== "superseded") setNoVoice(outcome === "no-voice");
      if (outcome === "ok" || outcome === "superseded") return;
      spokenTextRef.current = "";
      // Nothing will be spoken and no callback will fire, so the orb would sit
      // in "speaking" forever — the whole conversation dead-ends on a device
      // that simply has no voice for this language. The reply is on screen;
      // say why it's silent and hand the mic straight back so it continues.
      if (outcome === "no-voice") setStatusText(tRef.current("voiceTutor.noVoice"));
      if (activeRef.current) startListeningRef.current();
      else setPhase("idle");
    });
    return said;
    // `resumeListening` is `useCallback([])`, so naming it here keeps `speak`
    // as stable as it was — which it has to be, since the speech callbacks hold
    // this closure for the length of an utterance.
  }, [leaveSignal, resumeListening, abortBoard]);

  /**
   * A reply with a whiteboard is said a step at a time, the board drawing each
   * step while its sentence is spoken (lib/board-speech.ts). The mic comes up
   * with the first sentence, as it does with a whole reply, stays up under the
   * rest rather than being rebuilt at each one, and is handed back
   * on the last one's end. A board that does not check out, or a first sentence
   * that cannot be said at all (no voice, an in-app browser), and the reply is
   * spoken the old way; the board then plays on its own clock.
   */
  const speakSteps = useCallback((owner: string, raw: unknown, reply: string) => {
    const turn = ++boardTurnRef.current;
    abortBoard();
    bargeInBrokenRef.current = false;
    setPhase("speaking");
    void import("@/components/TutorBoard").then(({ readBoard }) => readBoard(raw), () => null).then((laid) => {
      if (turn !== boardTurnRef.current) return;
      if (!laid) { void speak(reply); return; }
      const all = laid.steps.map((s) => s.say).join(" ");
      spokenTextRef.current = all;
      startBoard(owner, laid.steps, {
        speak: (say, o) => speak(say, o),
        onDone: () => { spokenTextRef.current = ""; if (activeRef.current) resumeListening(); },
        onFallback: () => { void speak(reply); },
        // Pause is the orb's stop: the voice ends and the mic is the student's.
        // Any other press says a step, with the mic already open under it.
        onControl: (c) => {
          if (c !== "pause") { spokenTextRef.current = all; return; }
          spokenTextRef.current = "";
          if (activeRef.current) resumeListening();
          else setPhase("idle");
        },
      });
    });
  }, [abortBoard, startBoard, speak, resumeListening]);

  // Send message to AI
  const sendToAI = useCallback(async (userText: string, { hidden }: { hidden?: true } = {}) => {
    // The session this turn is being asked for, read before the first await.
    // Everything below that touches the screen or the speaker is a claim on
    // behalf of *this* session, so every one of them is guarded by it.
    const askedIn = sessionRef.current;
    const stillAsking = () => sessionRef.current === askedIn;
    setPhase("thinking");
    setStatusText(tRef.current("voiceTutor.thinking"));
    // Read before the optimistic append below, so the turn being sent isn't
    // duplicated into its own history.
    const history = recentHistory(messagesRef.current);
    // The typed tutor's narrowing, at one pack instead of a library. `/api/chat`
    // keeps TUTOR_CARDS_PER_PACK of whatever arrives and ranks them on this
    // turn plus the exchange before it — a query already in hand here — so the
    // cards it is going to drop can be dropped before they are uploaded. The
    // fifteen are the same fifteen either way; the difference is that a spoken
    // session is one round trip per sentence, often on mobile data, and this
    // one was sending a forty-card deck on every one of them.
    const asked = turnQuery(userText, history);
    const onSubject = subjectRef.current;
    const chosen = onSubject.state === "chosen" ? onSubject.pack : null;
    setMessages((prev) => [...prev, { role: "user", content: userText, ...(hidden && { hidden }) }]);
    try {
      // An empty deck is only honest for a student who is actually on General
      // (by choice, or because the pack they named is gone and the picker says
      // General). `pending` is a pack whose read hasn't landed and
      // `unavailable` is one whose read failed — both used to arrive here as `chosen ===
      // null`, and the turn went to the model with no cards and came back
      // fluent. Refused the same way a chosen pack with unreadable cards is,
      // just below: the sentence is spoken, so the student hears why.
      if (!chosen && !mayAnswerGenerally(onSubject)) {
        console.error("[voice-tutor] asked about a pack this screen hasn't resolved:", onSubject);
        throw new UserFacingError(tRef.current("common.loadFailed"));
      }
      // The chosen pack's cards, read when it was chosen and awaited here. A
      // turn that cannot get them is not sent: #101 is this tutor answering
      // fluently from general knowledge while the student believes it is
      // reading their notes, and it is the one failure on a screen made of
      // speech that sounds exactly like success.
      let cards: Flashcard[] = [];
      if (chosen) {
        const got = await packCards(chosen.id);
        if (got.error || !got.content) {
          console.error("[voice-tutor] couldn't reach the pack to answer from:", got.error);
          throw new UserFacingError(tRef.current("common.loadFailed"));
        }
        cards = got.content;
      }
      // The billed half of the turn, named rather than written straight down
      // this arrow. Everything above is local — a pack already read, a question
      // already asked — and everything from here costs money: an auth round
      // trip, the month's count, the generation itself. `runGenerate` on
      // /upload and `runAnalyze` on /notes draw the same line for the same
      // reason, and the walk in tests/quota-visible.test.ts finds the
      // press-time count by it: a component's own body contains the mount read
      // too, so a check that climbed that far would pass every screen.
      async function runTurn() {
        const headers = await getAuthHeaders();
        // The allowance the meter is drawn from, re-read at the press rather than
        // only at mount: a reply spent in the text tutor, in another tab, or
        // before the UTC month turned over happened outside what this screen
        // knows, and on a screen made of speech the meter is the only place the
        // number is written down at all. `userIdRef`, not `userId`, because this
        // callback's identity is held by the speech callbacks for the length of
        // an utterance and cannot take a new dependency.
        //
        // `allowance` is null when the count failed, and it is written to the
        // meter anyway — on purpose. A number this screen can no longer stand
        // behind is worse than no number: another tab may have spent the rest of
        // the month, and a stale meter promising room underneath the server's
        // refusal is the pair of contradicting sentences the whole file avoids.
        // See tests/quota-visible.test.ts.
        //
        // Above the guard below, not under it, and that ordering is the point:
        // this is a third round trip before the model call, so it is a third
        // place End session can land, and the guard has to be the last thing
        // that happens before the turn is sent.
        if (userIdRef.current) {
          const { allowance, error: countError } = await readAllowance(supabase, userIdRef.current, "chat", PLAN_CHAT_QUOTA);
          setUsage(allowance);
          if (countError) console.error("[voice-tutor] couldn't count this month's tutor replies:", countError);
        }
        // Before the model call, not only after it. Reading the pack, minting
        // auth headers and counting the month are three round trips of their
        // own, and a session ended inside them is a generation nobody is waiting
        // for — billed to the account and thrown away on arrival. The cheapest
        // turn is the one that is never sent.
        if (!stillAsking()) return;
        const res = await fetchWithDeadline("/api/chat", {
          method: "POST",
          signal: leaveSignal(),
          headers: { "Content-Type": "application/json", ...headers },
          body: JSON.stringify({
            message: userText,
            packs: chosen ? [{ id: chosen.id, title: chosen.title, flashcards: cardsFor(asked, cards, TUTOR_CARDS_PER_PACK) }] : [],
            // The pack by id as well as by its cards: the route looks up the
            // document this pack was made from and answers out of that when
            // there is one. Undefined on General, which JSON.stringify drops.
            packId: chosen?.id,
            history,
            voiceMode: true,
            lectureMode: lectureModeRef.current,
            board: true,
            language: localeRef.current,
          }),
        }, { ms: AI_REQUEST_DEADLINE_MS, message: tRef.current("common.timedOut") });
        // A turn the server refused was never logged against the month — the
        // quota is counted before the usage row is written — so only an accepted
        // one moves the meter. See lib/rate-limit.ts.
        if (res.ok) setUsage(spendOne);
        // A failure here is spoken, not swallowed: the student is looking at an
        // orb, not a console, and "the tutor went quiet" is indistinguishable
        // from a hit rate limit unless we say so out loud.
        const r = await readApi<{ reply?: string; truncated?: boolean; board?: unknown; boardLocked?: boolean; boardSteps?: number }>(res);
        // The answer came back to a session that is over. It is not appended and
        // it is not spoken: a tutor turn on the transcript is a turn the student
        // stayed for, and this one they did not.
        if (!stillAsking()) return;
        // apiTextOr, not `??`: a blank reply is spoken as silence on a screen
        // whose only output is speech, and `??` lets an empty string through.
        const answer = r.ok ? apiTextOr(r.data.reply, "") : "";
        // Marked when there was no answer, because the sentence below is this
        // app's and not the tutor's. It is spoken and it is on the transcript —
        // an orb that goes quiet is the failure this screen cannot afford — but
        // the next turn must not replay it as the tutor's own last words. See
        // lib/tutor-history.ts.
        const failed = !answer;
        const reply = answer || (r.ok
          ? tRef.current("voiceTutor.noResponse")
          : apiErrorMessage(r, tRef.current, "voiceTutor.wentWrong"));
        // On the transcript, not in `speak`. A lecture that stops mid-sentence is
        // exactly what this is for — but read aloud, the note would arrive as the
        // tutor's own last words, which is the confusion it exists to remove.
        const cut = r.ok && r.data.truncated;
        // The reply's whiteboard, on the turn in memory only: lib/tutor-history.ts
        // sends `role` and `content` and drops it like `code`.
        const drawn = replyBoard(r.ok && answer ? r.data : {});
        setMessages((prev) => [...prev, {
          role: "assistant",
          content: reply,
          ...(cut && { truncated: true as const }),
          ...(failed && { failed: true as const }),
          // The route's code, kept on the turn it refused. `aiDown` reads it;
          // it is not spoken, and lib/tutor-history.ts sends the next turn
          // `role` and `content` and nothing else.
          ...(!r.ok && r.code && { code: r.code }),
          ...drawn,
        }]);
        // A locked board is drawn at its first step and the reply is said whole.
        if (drawn.boardId && !drawn.boardLocked) speakSteps(drawn.boardId, drawn.board, reply);
        else void speak(reply);
      }
      await runTurn();
    } catch (err) {
      // The rule the two guards inside `runTurn` hold, applied to the branch
      // that never followed it.
      // On a screen whose only output is speech, an orb that goes quiet is
      // indistinguishable from a tutor still thinking, and this catch left it
      // quiet — the student waits, then asks again, and pays for both.
      console.error("[voice-tutor] the answer never arrived:", err);
      // Same rule, and this is the arm where breaking it is loudest: the
      // failure is *spoken*, so a turn that fell over after the student ended
      // the session would say "something went wrong" out loud to an empty room,
      // about a question they had already walked away from.
      if (!stillAsking()) return;
      const failed = userMessage(err, tRef.current("voiceTutor.wentWrong"));
      setPhase("idle");
      setStatusText(failed);
      void speak(failed);
    }
  }, [speak, speakSteps, packCards, leaveSignal]);

  // Auto-start lecture when the pack arrives. Lives below `sendToAI` rather
  // than up with the other mount effects because it calls it — reading a
  // `const` declared further down happens to work for a callback fired later,
  // but it's the same hoisting hazard the compiler flags, and one reorder away
  // from a TDZ crash on the first render.
  useEffect(() => {
    // `!speechSupported` first among the reasons not to start: on a browser
    // with no recogniser this screen renders the panel below instead of the
    // orb, and a lecture auto-started behind it is the tutor reading a pack
    // out loud to somebody looking at a page that says the feature does not
    // run here — with no orb on the screen to stop it with. The lecture is
    // half of this feature that a webview *could* have delivered, which is
    // exactly why it must not begin uninvited on the screen that says it
    // cannot: there is nothing there to interrupt it.
    if (!speechSupported || !isLectureMode || lectureStartedRef.current || !packsLoaded) return;
    lectureStartedRef.current = true;
    const pack = packs.find((p) => p.id === urlPackId);
    // Every way this can fail used to be a bare `return`, on a screen whose
    // status still read "Starting lecture…" — and the idle effect above kept
    // re-deriving that same sentence for as long as nothing was happening, so
    // it never came back. A read that failed, a library with nothing in it, a
    // `?pack=` naming a pack that has since been deleted: the student watched a
    // lecture that was never going to begin, next to an orb that looks the same
    // whether or not it is about to speak. Say so, and leave them on the tap-to-
    // start screen they'd have got without `mode=lecture` at all.
    if (!pack) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the lecture's outcome is only known once the packs have arrived
      setIdleKey("voiceTutor.lectureUnavailable");
      return;
    }
    let alive = true;
    void packCards(pack.id).then(({ content, error }) => {
      if (!alive) return;
      // The fifth way a lecture can fail to start, and the only one the picker
      // above cannot see: the pack is there, and its cards did not arrive. The
      // student hears silence either way, so it is the same sentence.
      if (error || !content) {
        console.error("[voice-tutor] couldn't load the pack to lecture from:", error);
        setIdleKey("voiceTutor.lectureUnavailable");
        return;
      }
      // The sixth, and the last one the picker cannot see: the pack loaded and
      // there is nothing in it to teach. A stored deck keeps the cards it
      // could not parse as blanks so the ratings still line up by index (see
      // `topicsFrom`), and reading the first eight slots as the first eight
      // topics used to send "Cover these, in order: , , , , , , , " — a spoken
      // lecture, charged for, on a pack the tutor was never shown.
      const topics = topicsFrom(content, PROMPT_TOPICS);
      if (topics.length === 0) {
        setIdleKey("voiceTutor.lectureUnavailable");
        return;
      }
      // The seventh, and the only one that is about the student's device: the
      // browser has already been told to block the microphone here. A lecture
      // started anyway spends one of a free account's replies on a paragraph
      // that ends by asking a question nobody can answer out loud. So it is
      // not started, the permission is named and the typed tutor is offered;
      // a browser that cannot say (no Permissions API, or one that has never
      // been asked) starts the lecture as before and reports a refusal when
      // the microphone gives one.
      if (micKnownBlockedRef.current) {
        setIdleKey("voiceTutor.tapToStart");
        setMicBlocked(true);
        return;
      }
      // "Starting lecture…" stops being true the moment it does. Without this,
      // ending the session put the screen back on it, waiting for a second
      // lecture that this effect has already refused to start.
      setIdleKey("voiceTutor.tapToStart");
      setActive(true);
    // How a lecture behaves is `lectureMode` in the system prompt now, not five
    // lines restated in the student's own turn. What is left here is the only
    // part that is about this pack: what to teach, and in what order.
    //
    // The old version quoted a sentence for the model to say back — "Go ahead
    // and ask me anything, or say 'next' to continue" — in English, while the
    // status line under the orb tells a Portuguese student to say "próximo" and
    // a German one "weiter". Naming the behaviour instead of the words lets
    // `languageInstruction` do its job.
      const lecturePrompt = `Give a spoken lecture on "${pack.title}".
Introduce the topic warmly, then teach the first concept.
Cover these, in order: ${topics.join(", ")}`;
      // `hidden`: the model needs this turn to have a lecture to continue; the
      // student did not say it and should not see it attributed to them.
      sendToAI(lecturePrompt, { hidden: true });
    });
    return () => { alive = false; };
    // `speechSupported` is in the list even though it settles once, on
    // hydration, and never moves again: the server has no `window` and so
    // answers "no recogniser" for every browser, and leaving it out would mean
    // a lecture that was refused on that first render stayed refused on a
    // browser that can run one. The packs have not loaded that early, so in
    // practice this re-run returns on the line above — which is the point of
    // listing it rather than reasoning about it.
  }, [packs, packsLoaded, speechSupported]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Ask the browser to open a microphone, and say whether it accepted the ask.
   *
   * The boolean only covers what is knowable before this returns: an unsupported
   * browser or a synchronous refusal. `rec.start()` starts a permission flow;
   * returning from it is not permission being granted. That is only known by
   * `onstart`, and `onstart` is therefore the one place that may turn a manual
   * session on. Otherwise a student who presses Deny gets "End session" above a
   * microphone error for a session in which the microphone never opened.
   *
   * Callers that are already inside a session — the resume paths, the orb's
   * retry — have nothing to decide and ignore this; the status line this writes
   * is the whole of what they need to say.
   */
  const startListening = useCallback((): boolean => {
    // The previous one is retired rather than left to the garbage collector,
    // which is what `freshRecognition` is for. Tapping the orb mid-answer comes
    // straight here, and `onend` on the one already running restarts itself —
    // so an orphan kept a second mic open and fed `sendToAI` from a session
    // nobody could see or stop.
    const rec = freshRecognition(recognitionRef);
    if (!rec) { setStatusText(tRef.current("voiceTutor.notSupported")); return false; }

    // The tutor answers in the user's language, so it has to listen in it too.
    rec.lang = speechLang(locale);
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      micLiveRef.current = true;
      // A session is a microphone that opened, not a permission prompt that
      // was shown. `start()` returns before the student answers that prompt;
      // this event is the first thing in the flow that knows the answer.
      activeRef.current = true;
      setActive(true);
      // And a microphone that opened is not a blocked one, whatever the last
      // attempt said. Before the early return below: a mic that comes back
      // while the tutor is talking is as much an answer as any other.
      setMicBlocked(false);
      // Not while the tutor is talking. This is now started during a reply so
      // the student can interrupt it, and a mic coming up is no longer the same
      // event as the screen switching to "listening" — relabelling the orb here
      // would tell the student the tutor had stopped while it was still going.
      if (phaseRef.current === "speaking" || phaseRef.current === "thinking") return;
      setPhase("listening");
      setStatusText(tRef.current("voiceTutor.listening"));
      setTranscript("");
    };

    rec.onresult = (e: SpeechRecognitionEvent) => {
      const result = e.results[e.results.length - 1];
      const isFinal = result.isFinal;
      const text = result[0].transcript;

      // The question is already on its way; a second one would race it and both
      // would be answered out of order. The mic is normally closed by then —
      // this is the window between the final result and `sendToAI` setting the
      // phase, which the restart below can land inside.
      if (phaseRef.current === "thinking") return;

      if (phaseRef.current === "speaking") {
        const verdict = classifyBargeIn({
          heard: text,
          spoken: spokenTextRef.current,
          confidence: result[0].confidence,
        });
        // Room noise, or the tutor's own voice off the speaker. Both leave the
        // reply playing, and neither goes in the transcript box — that box says
        // what the student said, and putting the tutor's own sentence in it is
        // how a student learns not to trust the thing.
        if (verdict !== "speech") return;
        // This mic is already open — it is the one the student just talked
        // into — so `stopReply` relabels the orb and leaves it alone.
        stopReply();
      }

      setTranscript(text);

      if (isFinal && text.trim()) {
        rec.stop();
        setTranscript("");
        sendToAI(text.trim());
      }
    };

    rec.onend = () => {
      micLiveRef.current = false;
      // "speaking" as well as "listening", which is the other half of the fix.
      // A recogniser gets one utterance and ends, so keeping a mic open across
      // a reply means restarting it here — the old condition let it lapse the
      // moment the tutor started talking, which is precisely when the student
      // needs it. Not "thinking": there is nothing to interrupt while the
      // answer is being fetched, and a result arriving then would double-send.
      if (!activeRef.current) return;
      if (phaseRef.current === "listening") { startListeningRef.current(); return; }
      if (phaseRef.current === "speaking" && !bargeInBrokenRef.current) {
        startListeningRef.current();
      }
    };

    rec.onerror = (e: SpeechRecognitionErrorEvent) => {
      micLiveRef.current = false;
      if (e.error === "no-speech" && activeRef.current) {
        startListeningRef.current();
        return;
      }
      // A mic that fails while the tutor is mid-reply is a new possibility —
      // before this change there was no mic open then for anything to go wrong
      // with. Dropping to idle here would cut a lecture off in the middle of a
      // sentence because of a microphone the student hadn't asked to use yet.
      // The reply plays on and the orb still interrupts; only talking over it
      // is lost, and the next turn's `startListening` reports the failure
      // properly if the mic is still broken by then.
      //
      // A refusal is recorded before that return, though, and not only after
      // it: the reply plays on untouched, and the offer of the typed tutor is
      // already under the orb when it ends, instead of arriving with the
      // failure the next turn was always going to have.
      const refused = micRefused(e.error);
      if (refused) setMicBlocked(true);
      if (phaseRef.current === "speaking") { bargeInBrokenRef.current = true; return; }
      // Two sentences, because they are two instructions. "Tap to retry" is
      // true of a microphone that failed; a blocked one is never asked about
      // again by the browser, so the retry it invites cannot work.
      if (refused) setStatusText(tRef.current("live.micDenied"));
      else setStatusText(tRef.current("voiceTutor.micError"));
      setPhase("idle");
    };

    try {
      rec.start();
    } catch (thrown) {
      // A fresh recogniser cannot already be running. A synchronous throw is a
      // refusal to start, and must not be reported as a session that opened.
      // It carries no `error` code, only the exception: blocked if it is named
      // `NotAllowedError`, and the generic line for anything else.
      if (micRefusedThrow(thrown)) {
        setMicBlocked(true);
        setStatusText(tRef.current("live.micDenied"));
      } else {
        setStatusText(tRef.current("voiceTutor.micError"));
      }
      setPhase("idle");
      return false;
    }
    return true;
  }, [sendToAI, locale, stopReply]);

  useEffect(() => { startListeningRef.current = startListening; }, [startListening]);

  // A board being read aloud ends with the session, so no step after the one
  // End session cut off is said by its watchdog.
  useEffect(() => { if (!active) abortBoard(); }, [active, abortBoard]);

  // Toggle session on/off
  const toggleSession = useCallback(() => {
    if (active) {
      // Stop everything.
      //
      // The ending is made true here, before the recogniser is told, and not
      // after. `activeRef` is what `rec.onend` reads to decide whether to
      // reopen the microphone, and `setActive(false)` does not reach it: the
      // effect that copies state into the ref runs in a later task, and the
      // `end` event arrives in one too. Whichever lands first is a race, and
      // the student loses it — `onend` finds a session still marked live in a
      // phase still marked "listening", starts a fresh recogniser, and that
      // one's `onstart` sets `active` back to true. "End session" ended
      // nothing and the microphone stayed open, on the one screen where the
      // phone is against the student's ear. This is the same ordering
      // /notes' stop button already keeps by clearing `wantRecordingRef`
      // before its own `stop()`.
      activeRef.current = false;
      // Every turn still in flight belonged to the session that just ended, and
      // none of them may speak. See `sessionRef`.
      sessionRef.current += 1;
      // Retired, not stopped — `stop()` is a request, not an ending. The
      // recogniser goes on to deliver the utterance it was half-way through
      // and only then fires `onend`, and both handlers are still pointed at
      // this screen: a final result landing after the tap runs straight into
      // `sendToAI`, so the question is sent, the answer is paid for, and the
      // tutor speaks it aloud to somebody who has ended the session.
      // `retireRecognition` detaches all four handlers before it stops, which
      // is the only thing that makes the ending true even when a browser
      // fires `end` synchronously from inside `stop()`. See
      // lib/speech-recognition.ts, whose docblock is about exactly this line.
      retireRecognition(recognitionRef.current);
      recognitionRef.current = null;
      stopSpeaking();
      micLiveRef.current = false;
      spokenTextRef.current = "";
      bargeInBrokenRef.current = false;
      setActive(false);
      setPhase("idle");
      setStatusText(tRef.current("voiceTutor.tapToStart"));
      setTranscript("");
    } else {
      // This only says whether the browser accepted the request. `onstart`
      // makes the claim after permission settles; until then the button keeps
      // saying "Start talking", because there is still no session to end.
      if (!startListening()) return;
    }
  }, [active, startListening]);

  /**
   * What the orb offers in a phase — read by the label and by the tap.
   *
   * One table because they were two, and they disagreed. The label said "tap to
   * interrupt" in every phase but idle; the handler interrupted in one of them.
   * A student who tapped while the tutor was thinking got nothing at all, and a
   * student who tapped while it was listening — after a promise to interrupt —
   * ended the session and lost the answer they were waiting for.
   *
   * A `Record<Phase, …>` rather than a chain of `if`s so that adding a phase is
   * a type error here instead of a silent fifth case that falls through to
   * whatever the last branch happened to be.
   */
  const orbAction = useCallback((p: Phase): OrbAction => {
    const inPhase: Record<Phase, OrbAction> = {
      // Idle means two different things. Before the session starts it is the
      // way in; inside a running session it is a microphone that closed —
      // `rec.onerror` lands here, and so does a reply ending on a browser that
      // cannot transcribe — and there the useful offer is the mic back, not the
      // session ended. End session is a button of its own, six lines down.
      idle: active
        ? { labelKey: "voiceTutor.tapToRetry", press: "openMic" }
        : { labelKey: "voiceTutor.tapToStart", press: "toggleSession" },
      listening: { labelKey: "voiceTutor.tapToEndSession", press: "toggleSession" },
      // Nothing to interrupt: the question is already sent, and a second one
      // would race it. Saying so is the point — `press: null` is what disables
      // the button below, because a control that looks alive and does nothing
      // teaches the student that taps here don't work.
      thinking: { labelKey: "voiceTutor.waitingForAnswer", press: null },
      // The whole of what a tap means, not just the audio half. This used to
      // call `startListening` directly, which built a second recogniser over
      // the barge-in mic that was already open and then let `rec.onstart`'s
      // "not while the tutor is talking" guard swallow the phase change — so
      // the tap silenced the tutor and changed nothing the student could see.
      speaking: { labelKey: "voiceTutor.tapToStopSpeaking", press: "stopReply" },
    };
    return inPhase[p];
  }, [active]);

  const orb = orbAction(phase);

  // What the status line says. While the microphone is blocked and nothing is
  // going on, that is the sentence naming the permission, whichever path left
  // the screen idle: the handler that heard the refusal writes it itself, but
  // End session, the idle effect's re-translation on a language change and the
  // lecture that was not started all write the ordinary idle prompt, and "Tap
  // the orb to start" over a blocked microphone is the loop again. Derived
  // here so it is also in the reader's language without a second effect.
  const shownStatus = micBlocked && phase === "idle" ? t("live.micDenied") : statusText;

  /**
   * The tap, which raises the event the label named and nothing else.
   *
   * The event is named rather than held: a table of closures decided during
   * render is a table of refs as far as the compiler is concerned — every one
   * of these reads `tRef` or `phaseRef` somewhere down the call — and the orb's
   * label is decided during render. So the phase table carries a name and this
   * carries the one mapping from name to call, exhaustive on `OrbPress`, so a
   * new event cannot be raised by a phase without being wired here.
   */
  const handleOrbClick = useCallback(() => {
    const { press } = orbAction(phase);
    if (!press) return;
    const raise: Record<OrbPress, () => void> = {
      toggleSession: () => toggleSession(),
      openMic: () => startListening(),
      stopReply: () => stopReply(),
    };
    raise[press]();
  }, [orbAction, phase, toggleSession, startListening, stopReply]);

  // Who, not what plan. Until the session read answers there is no account to
  // draw this screen for, and if it failed outright there is a Retry; a plan
  // that didn't come back is not either of those and no longer stops here.
  if (userId === null) {
    return <PlanUnknown failed={sessionFailed} onRetry={() => setPlanKey((k) => k + 1)} />;
  }

  // Before the paywall, and that ordering is the whole fix: a browser with
  // no speech recogniser cannot run this feature at any price, so selling it
  // one is taking money for something that will not work — and the only place
  // that used to notice was `startListening`, which runs after the checkout.
  // Instagram's webview on iOS is exactly that browser, and it is where the
  // advertising sends everybody.
  //
  // No `upgrade_shown` fires from here. This screen is not an offer that went
  // untaken; it is an offer this app should never have made, and counting it
  // as a wall impression would put the whole ad audience into the denominator
  // of a rate that has nothing to do with price.
  //
  // After the session gate rather than above it, so the panel is not what
  // hydration paints first: `useSpeechRecognitionSupported` answers "no" on the
  // server for every browser, and by the time the session read has come back
  // the client has long since corrected it.
  if (!speechSupported) {
    return (
      <main id="main" tabIndex={-1} className="min-h-screen flex items-center justify-center px-6" style={{ background: S.bg }}>
        <div className="relative z-10 w-full max-w-md">
          {/* Under an explicit condition even though the strip gates itself on
              the same hook. Everywhere else it is an aside above a page that
              works without it; here it is the answer to the sentence directly
              above — in a webview there is no address bar and no obvious way
              out, and the strip's copy-the-link is it. Keeping the condition
              visible is what stops the strip being moved out of this panel
              later without anyone noticing the instruction goes with it. */}
          {inAppBrowser && <BrowserHint />}
          <div className="rounded-xl p-6" style={{ background: "color-mix(in srgb, #F87171 10%, var(--bg))", border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))" }}>
            <p className="font-display text-lg font-semibold mb-1" style={{ color: "#F87171" }}>{t("voiceTutor.needsBrowser")}</p>
            <p className="max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>
              {t("voiceTutor.needsBrowserBody")}
            </p>
            {/* The consolation prize, and since 2026-09-07 it is offered to
                everybody. It used to be conditional on `plan !== "free"`,
                because app/loading-wrapper.tsx mounted the text tutor on the
                same comparison and telling a free reader it "works here" would
                have been selling them a second thing this browser will not
                give them. Both gates are gone: the tutor is metered rather
                than withheld, so the sentence is true for every account that
                can read it. */}
            <TextTutorOffer className="mt-3 max-w-[var(--measure)] text-sm leading-relaxed" />
          </div>
        </div>
      </main>
    );
  }

  return (
    <main id="main" tabIndex={-1} className="min-h-screen flex flex-col" style={{ background: S.bg }}>
      {/* One column: the whiteboard in the middle, one line saying what the
          tutor is doing, and the two controls a thumb needs. The title is for
          a screen reader; the pack pill says what is being studied. */}
      <h1 className="sr-only">{isLectureMode ? t("voiceTutor.lectureMode") : t("voiceTutor.title")}</h1>

      <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col gap-4 px-4 pb-16">
        {/* Top bar: home, and what the tutor answers from. */}
        <nav className="relative z-20 flex h-14 items-center gap-3">
          <Link href="/dashboard" className="relative tap tap-tall flex shrink-0 items-center" aria-label={t("nav.home")}>
            <NavLogo size={32} />
          </Link>
          <div className="relative min-w-0 flex-1" style={{ maxWidth: 280 }}>
            <button
              ref={packMenuTriggerRef}
              onClick={() => setPackMenuOpen((o) => !o)}
              onKeyDown={onPackMenuTriggerKeyDown}
              aria-haspopup="listbox"
              aria-expanded={packMenuOpen}
              aria-controls={packMenuOpen ? packMenuId : undefined}
              // The pack title is right there in the button, but an aria-label
              // replaces the visible text rather than adding to it — so this said
              // "Choose a pack" and never which one was already chosen.
              aria-label={`${t("voiceTutor.packPickerAria")}: ${subjectLabel}`}
              className="flex min-h-11 w-full items-center justify-between gap-2 rounded-full px-4 text-sm font-medium transition-colors"
              style={{ background: S.surface, color: S.text, border: `1px solid ${S.border}` }}>
              <span className="flex items-center gap-1.5 min-w-0">
                <Icon name={selectedPack ? "book" : "chat"} size={14} />
                <span className="truncate" style={{ color: selectedPack ? S.text : S.muted }}>
                  {subjectLabel}
                </span>
              </span>
              <span aria-hidden className="flex" style={{ color: S.muted, transition: "transform var(--dur-fast) var(--ease-out)", transform: packMenuOpen ? "rotate(180deg)" : "none" }}>
                <Icon name="chevronDown" size={16} />
              </span>
            </button>

            {packMenuOpen && (
              <>
                {/* Click-away backdrop — mouse only; the keyboard is the hook's. */}
                <div className="fixed inset-0" style={{ zIndex: 25 }} onClick={() => setPackMenuOpen(false)} aria-hidden />
                <div
                  ref={packMenuListRef}
                  id={packMenuId}
                  role="listbox"
                  aria-label={t("voiceTutor.packPickerAria")}
                  className="absolute left-0 right-0 mt-2 rounded-xl overflow-hidden no-scrollbar"
                  style={{
                    zIndex: 30,
                    background: S.surface,
                    border: `1px solid ${S.border}`,
                    maxHeight: 280,
                    overflowY: "auto",
                  }}>
                  <button
                    role="option"
                    aria-selected={onGeneral}
                    onClick={() => { setSelectedPackId(null); closePackMenu(); }}
                    className="w-full text-left px-4 py-2.5 text-sm transition-colors flex items-center gap-2"
                    style={{
                      background: onGeneral ? "color-mix(in srgb, var(--primary) 14%, var(--bg))" : "transparent",
                      color: onGeneral ? S.primary : S.text,
                    }}>
                    <Icon name="chat" size={16} /> {t("voiceTutor.generalNoPack")}
                  </button>
                  {/* The rows a read actually handed over. Drawn under a failure
                      as well as under a clean list: a pack the student can see is
                      worth more than a tidy error, and hiding one here is how the
                      tutor ends up answering from general knowledge. */}
                  {(menu.state === "list" || menu.state === "failed") && menu.packs.map((p) => (
                    <button
                      key={p.id}
                      role="option"
                      aria-selected={selectedPackId === p.id}
                      onClick={() => { setSelectedPackId(p.id); closePackMenu(); }}
                      className="w-full text-left px-4 py-2.5 text-sm transition-colors flex items-center gap-2"
                      style={{
                        background: selectedPackId === p.id ? "color-mix(in srgb, var(--primary) 14%, var(--bg))" : "transparent",
                        color: selectedPackId === p.id ? S.primary : S.text,
                        borderTop: `1px solid ${S.border}`,
                      }}>
                      <Icon name="book" size={16} />
                      <span className="truncate">{p.title}</span>
                    </button>
                  ))}
                  {/* And the sentence, which is three sentences. "No packs yet"
                      is only one of them and it is the only one that is a claim
                      about the student's library — so it is drawn on the one
                      state that has been told. `aria-live`, because the menu can
                      be open across the moment the read lands and the row that
                      replaces this one is not announced by anything else. */}
                  {menu.state !== "list" && (
                    <p className="px-4 py-3 text-xs" aria-live="polite"
                      style={{ color: menu.state === "failed" ? "#F87171" : S.muted, borderTop: `1px solid ${S.border}` }}>
                      {menu.state === "loading" ? t("common.loading")
                        : menu.state === "failed" ? t("common.loadFailed")
                        : t("voiceTutor.noPacksYet")}
                    </p>
                  )}
                </div>
              </>
            )}
          </div>
        </nav>

        {/* This month's free tutor replies, and the offer once they are gone.
            Above the board rather than beside the controls: a number that
            appears beside a refusal for the first time is the mistake
            tests/quota-visible.test.ts exists about.

            `usage` is null on every paid plan and on a read that failed, and
            draws nothing in both cases — UsageMeter returns null on an infinite
            quota, and there is no meter here to be wrong. */}
        {usage && (
          <div>
            <UsageMeter used={usage.used} quota={usage.quota} label={t("tutor.repliesMeter")} />
            {/* The offer, at the one moment somebody has proof the tutor works:
                they have had ten answers out of it and want an eleventh. Amber,
                not a wall and not a red error — nothing has gone wrong, and the
                session they are in the middle of is still on the screen behind
                it.

                No live region on it, deliberately: the refusal that puts it here
                came back through `apiErrorMessage`, which means this same
                sentence is already on the transcript and already spoken out loud
                in the tutor's own voice. A second announcement would say it
                twice, over the top of itself — the rule the phase text owns
                alone. See tests/transcript-announced.test.ts. */}
            {usage.used >= usage.quota && (
              <div className="mt-3 rounded-lg p-4" style={{ background: "color-mix(in srgb, #F59E0B 10%, var(--bg))", border: "1px solid color-mix(in srgb, #F59E0B 35%, var(--bg))" }}>
                <p className="text-sm leading-relaxed" style={{ color: "#F59E0B" }}>
                  {t("errors.quotaChatFree", { quota: usage.quota })}
                </p>
                <UpgradePrompt kind="free" userId={userId} email={userEmail} />
              </div>
            )}
          </div>
        )}

        {/* The stage. The latest reply's whiteboard when it carried one (w67),
            read aloud step by step while it is driven and otherwise playing on
            its own clock, with its own step controls under it. Without one,
            the tutor's last reply, or what to do first. The board brings its
            own frame, so the stage only draws one round the words. */}
        <section data-stage className={`flex min-h-[240px] w-full flex-col justify-center rounded-2xl md:min-h-[360px] ${latestBoard?.boardId ? "" : "p-4"}`}
          style={latestBoard?.boardId ? undefined : { background: S.surface, border: `1px solid ${S.border}` }}>
          {latestBoard?.boardId ? (
            // Narrower on a wide screen so the whole board and the controls
            // under it fit one 800px-tall window; a phone gets the full width.
            <div className="group/board mx-auto w-full md:max-w-[340px]" data-board-unlocked={latestBoard.boardLocked ? undefined : ""}>
              <TutorBoard raw={latestBoard.board} locked={latestBoard.boardLocked} more={latestBoard.boardMore}
                newest speech={boardSpeechFor(latestBoard.boardId)} />
              {/* The reply in words, when the board is not going to carry it:
                  no voice on this device (the status line says to read the
                  reply above, so it has to be here), or a locked board that
                  shows one step of it. */}
              {(noVoice || latestBoard.boardLocked) && (
                <p data-stage-prose className="mt-3 text-base leading-relaxed" style={{ color: S.prose }}>{latestBoard.content}</p>
              )}
            </div>
          ) : (
            <p className="text-lg leading-relaxed" style={{ color: latestBoard ? S.prose : S.muted }}>
              {latestBoard ? latestBoard.content : t("voiceTutor.stageIdle")}
            </p>
          )}
        </section>

        {/* The one state indicator: a dot and the phase in words. The dot is
            the picture; the words are the live region, the only one on this
            screen, because the reply is read out by the tutor's own voice and a
            region on the transcript would say all of it a second time. The dot
            breathes while the microphone is open, and only where motion is
            welcome. */}
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="inline-flex items-center gap-2 rounded-full px-3 py-1.5" style={{ border: `1px solid ${S.border}` }}>
            <span aria-hidden data-phase-dot
              className={`block h-2 w-2 shrink-0 rounded-full ${phase === "listening" ? "motion-safe:animate-pulse" : ""}`}
              style={{ background: phase === "listening" || phase === "speaking" ? S.primary : S.muted }} />
            <p role="status" className="text-sm font-medium" style={{ color: phase === "listening" ? S.primary : S.prose }}>
              {shownStatus}
            </p>
          </div>
          {transcript && (
            <p className="line-clamp-2 max-w-[var(--measure)] text-sm italic" style={{ color: S.prose }}>
              &ldquo;{transcript}&rdquo;
            </p>
          )}
          {/* The way on when the microphone is blocked: the same sentence and
              button the no-speech panel ends on. Outside the live region, so
              the status above is announced once and this is found by reading
              on. It stays through a reply that is still playing (the refusal
              can arrive in the middle of one) and goes when a microphone
              opens. */}
          {micBlocked && <TextTutorOffer className="pt-1 text-sm leading-relaxed" />}
        </div>

        {/* The controls. The big circle is the one button that does the next
            thing — start, open the microphone again, stop the reply — and its
            name says which (see `orbAction`). `rounded-full` is what the focus
            ring follows. End sits beside it only while there is a session.
            Sticky, so a tall board never takes it away: on a phone it rides
            just above the bottom nav (`.has-bottom-nav`'s 4.5rem), on a wide
            screen at the bottom of the window, on the page's own background
            so the board scrolls under it. Where it fits it stays in place. */}
        <div
          data-talk-row=""
          className="sticky bottom-[calc(4.5rem+var(--safe-bottom))] z-10 [@media(orientation:landscape)_and_(max-width:767px)_and_(max-height:480px)]:static flex items-center justify-center gap-6 py-3 md:bottom-0 md:pb-[calc(0.75rem+var(--safe-bottom))]"
          style={{ background: S.bg }}
        >
          {active && (
            <button onClick={toggleSession}
              className="flex h-12 min-w-12 items-center justify-center rounded-full px-5 text-sm font-medium"
              style={{ color: S.text, border: `1px solid ${S.border}`, background: "transparent" }}>
              {t("voiceTutor.endSession")}
            </button>
          )}
          <button data-orb onClick={handleOrbClick} disabled={!orb.press}
            className="flex h-[72px] w-[72px] items-center justify-center rounded-full disabled:opacity-50"
            style={{ touchAction: "manipulation", background: S.primary, color: S.bg }}
            aria-label={t(orb.labelKey)}>
            {orb.press === "stopReply" || (orb.press === "toggleSession" && active)
              ? <span aria-hidden className="block h-5 w-5 rounded-sm" style={{ background: "currentColor" }} />
              : <Icon name="mic" size={28} weight={2} />}
          </button>
        </div>

        {/* What was said, folded away: the board and the voice carry the
            lesson, and the words are here for reading back. */}
        {shownMessages.length > 0 && (
          <details className="w-full" open={aiDown || undefined}>
            <summary className="relative tap flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium" style={{ color: S.prose }}>
              <Icon name="chevronDown" size={16} />
              {t("voiceTutor.conversation")}
            </summary>
            <div className="mt-2 space-y-3">
              {shownMessages.slice(-4).map((m, i) => (
                <div
                  key={i}
                  className={`max-w-[85%] rounded-2xl px-4 py-3 ${m.role === "user" ? "ml-auto" : ""}`}
                  style={{
                    background: m.role === "user" ? S.bg : S.surface,
                    border: `1px solid ${S.border}`,
                  }}>
                  <p className="text-sm" style={{ color: S.text, lineHeight: 1.5 }}>{m.content}</p>
                  {m.truncated && <PartialAnswer />}
                </div>
              ))}
              {aiDown && <AiDownNote className="px-1 text-left" text={t("errors.aiDownShort")} />}
            </div>
          </details>
        )}
      </div>
    </main>
  );
}

export default function VoiceTutorPage() {
  return (
    <Suspense>
      <VoiceTutorInner />
    </Suspense>
  );
}
