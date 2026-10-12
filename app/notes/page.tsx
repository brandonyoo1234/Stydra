"use client";

import Link from "next/link";
import { useState, useEffect, useRef } from "react";
import { supabase, getAuthHeaders } from "@/lib/supabase";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import { useI18n } from "@/app/language-provider";
import { readApi, apiErrorMessage } from "@/lib/api-response";
import { fetchWithDeadline, readWithStallDeadline, AI_REQUEST_DEADLINE_MS } from "@/lib/fetch-deadline";
import { createJsonObjectStream } from "@/lib/jsonl-stream";
import { STOPPED_T, TRUNCATED_T } from "@/lib/pack-stream";
import {
  coerceCard,
  coerceConcept,
  coerceStep,
  coerceTitle,
  isEmptyPack,
  type Flashcard,
  type KeyConcept,
  type StudyStep,
} from "@/lib/pack-shape";
import { useLeaveSignal } from "@/lib/leave-signal";
import { UserFacingError, userMessage } from "@/lib/user-error";
import { isAiOutageCode, useAiDown } from "@/lib/use-ai-health";
import { AiDownNote } from "@/components/AiDownNote";
import { useSingleFlight } from "@/lib/single-flight";
import { speechLang } from "@/lib/i18n/config";
import { readDraft, persistDraft } from "@/lib/notes-draft";
import { saveSourceText } from "@/lib/pack-source";
import { writePack, type HeldHalf } from "@/lib/notes-half-pack";
import { copyText, reportCopy, type CopyState } from "@/lib/clipboard";
import { notesHint, canGenerate, nearingNotesLimit, cutAtBoundary, MAX_NOTES_CHARS } from "@/lib/notes-limits";
import { holdAwake } from "@/lib/wake-lock";
import { readAllowance, refundOne, spendOne, type Allowance } from "@/lib/usage-month";
import { PLAN_PACK_QUOTA } from "@/lib/plan";
import { arrivalWall } from "@/lib/free-cap";
import { arrivedFromCheckout, upgradeStartedAt } from "@/lib/plan-refresh";
import { usePlanRefresh } from "@/lib/use-plan-refresh";
import { justPaid, paidPlanName, showsFreeWall } from "@/lib/paid-return";
import UsageMeter from "@/components/UsageMeter";
import LastFreePack from "@/components/LastFreePack";
import { UpgradePrompt } from "@/components/UpgradePrompt";
import { Icon } from "@/components/Icon";
import { ModelProse } from "@/components/ModelProse";
import { BrowserHint } from "@/components/BrowserHint";
import { useInAppBrowser } from "@/lib/use-in-app-browser";
import {
  freshRecognition,
  retireRecognition,
  speechRecognitionSupported,
  type SpeechRecognitionLike,
  type SpeechRecognitionEvent,
  type SpeechRecognitionErrorEvent,
} from "@/lib/speech-recognition";

type GeneratedPack = {
  title: string;
  study_guide?: { step: number; heading: string; content: string }[];
  key_concepts?: { term: string; definition: string }[];
  flashcards?: { question: string; answer: string }[];
};
// How long without a result before we assume the recognition session has
// silently died and rebuild it.
const STALL_MS = 15_000;


export default function LiveNotesPage() {
  const leaveSignal = useLeaveSignal();
  const { locale, t } = useI18n();
  const [recording, setRecording] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [generating, setGenerating] = useState(false);
  const [saved, setSaved] = useState(false);
  const [savingPack, setSavingPack] = useState(false);
  const [packId, setPackId] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [studyGuide, setStudyGuide] = useState<{ step: number; heading: string; content: string }[]>([]);
  const [keyConcepts, setKeyConcepts] = useState<{ term: string; definition: string }[]>([]);
  const [flashcards, setFlashcards] = useState<{ question: string; answer: string }[]>([]);
  /**
   * The model reached its output ceiling before the end of the pack. What is
   * on screen arrived whole and is saved; this only says there was meant to
   * be more. Same rule and same sentence as /upload's notice.
   */
  const [truncated, setTruncated] = useState(false);
  /**
   * The stream stopped before the pack did.
   *
   * Different from `truncated` in the only way that matters to the person
   * reading it: nothing upstream decided this. A phone that changed cell, a
   * laptop lid, a stall long enough for `readWithStallDeadline` to give up —
   * the model was still writing and the bytes stopped arriving.
   *
   * It exists because the alternative was throwing the pack away. This screen
   * accumulated the whole stream into a local and put it into state once at
   * the end, so a drop at card twenty of twenty-four discarded all twenty —
   * and the route had already metered the pack, so a free account was down to
   * two for the month with nothing to show for the third. A lecture is not
   * re-recordable, which makes this the worst screen in the app to lose a
   * generation on.
   */
  const [cutOff, setCutOff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /**
   * The route's refusal of the last Generate: its code, and the sentence that
   * code was turned into.
   *
   * "Couldn't reach the AI just now. Try again in a moment." reads as the
   * student's connection, and on this screen the student has a lecture that
   * happened once and a button to keep pressing. So an outage code asks the
   * health route, and a "down" draws one muted line under the red box.
   *
   * The sentence is kept beside the code because `say` is the one writer of
   * `error` and stays that way: the note is drawn only while the box still
   * holds the sentence this refusal wrote, so a microphone refusal or an
   * empty transcript that takes the box over takes the note with it, with no
   * second thing to remember to clear. Null on arrival, so arriving asks
   * nothing.
   */
  const [failure, setFailure] = useState<{ code: string | null; message: string } | null>(null);
  /**
   * The pack generated but the insert didn't land.
   *
   * Its own state rather than a sentence in `error`, for the reason
   * /upload's `editFailed` is its own state: `error` has no surface on the
   * screen this failure happens on. The only `{error && …}` on this page is
   * inside `{!hasResults && (`, and every save failure happens after the
   * study guide, concepts and cards are in state — which is what `hasResults`
   * reads. So `setError(t("notes.notSaved"))` set a string nothing rendered,
   * on all three paths that set it, and the student was left looking at a
   * finished pack with a Save to library button and no reason given for it.
   * The sentence itself ends "try saving again", pointing at a button on a
   * screen it could not appear on.
   *
   * A boolean rather than the text, so the words come from `t()` at render
   * and follow a language change.
   */
  const [saveFailed, setSaveFailed] = useState(false);
  const [timer, setTimer] = useState(0);
  const [supported, setSupported] = useState(true);
  /**
   * The recogniser refused the microphone — `not-allowed` or
   * `service-not-allowed`, the second being what an app's built-in browser on
   * an iPhone is expected to answer (not yet watched on a device): the
   * recogniser exists there, and the webview cannot be given the microphone.
   *
   * Its own state rather than a look at the sentence in `error`: the sentence
   * is whatever language the page was in when the refusal landed, and `error`
   * is one box shared with every other failure on this screen. It is a fact
   * about the browser, not about the box, so it outlives the sentence: true
   * from the refusal until the next press of Start recording asks again. Read
   * with `inAppBrowser` below, where the sentence's "icon in your browser's
   * address bar" names something that is not there.
   */
  const [micBlocked, setMicBlocked] = useState(false);
  /**
   * Instagram's or Facebook's browser, where Live Notes cannot work: Android's
   * webview has no speech recogniser at all, and iOS's has one that is refused
   * the microphone.
   * Until this was read here, "open Stydra in Chrome" was said to a student
   * with no address bar to do it from, above a button that was switched off.
   */
  const inAppBrowser = useInAppBrowser();
  const [reconnecting, setReconnecting] = useState(false);
  const [restored, setRestored] = useState(false);
  /**
   * This month's packs against the allowance, or null when there is nothing
   * honest to draw: signed out, unlimited, or a count that didn't come back.
   *
   * /upload has had this since #214 and this screen had nothing, which is the
   * worse of the two places to leave it out: a pasted lecture is still in the
   * clipboard when the refusal lands, and a spoken one happened once.
   */
  const [usage, setUsage] = useState<Allowance | null>(null);
  /** What the profile row says the plan is, held for the same read the meter
   *  is drawn from. Null means nobody has answered yet, which is not "free" —
   *  see components/LastFreePack. */
  const [plan, setPlan] = useState<string | null>(null);
  /**
   * Which quota the last error was about — only ever "free", because Pro and
   * Max have no finite pack quota for the server to refuse. Kept apart from
   * `error` so the upgrade buttons never depend on matching message text.
   */
  const [quota, setQuota] = useState<"free" | null>(null);
  // Down here because it reads `quota`: the red box this sits under is drawn
  // for `error && !quota`, and a quota wall is not an outage. See `failure`.
  const aiDown = useAiDown(isAiOutageCode(failure?.code) && error !== null && !quota && error === failure?.message);
  /**
   * Where the free wall stands: at the top, under the meter, when the mount
   * raised it; beside the Generate button when a press did.
   *
   * A free student at 3 of 3 used to open this screen, record or paste a
   * lecture, press Generate, and only then meet the wall — under the
   * transcript, below the fold at 390×844. The server was always going to
   * refuse that pack. So the mount says it first, where it is seen before
   * anything is typed; a press answers where the press was. `say` puts it
   * back at the button on every write, so only the arrival check raises it
   * at the top. The same pair of states on /upload, for the same reason.
   */
  const [wallAtTop, setWallAtTop] = useState(false);
  // The mount's sentence in the language chosen by the time its read answers,
  // not the one the first render had — the dictionary can land in between.
  const tRef = useRef(t);
  useEffect(() => { tRef.current = t; }, [t]);
  /**
   * The allowance the free wall quotes when this screen's own count raised it,
   * on arrival or at a press. The number, kept beside the sentence in `error`.
   *
   * `tRef` above was not enough. The mount's read answers from the stored
   * session, before the language provider has asked the account which
   * language it saved: a student whose account says Korean, on a browser that
   * has not been told yet, watched the whole screen turn Korean a fifth of a
   * second later around a wall still in English, for the rest of the visit.
   * So `error` still says that the wall is up, and the box prints the
   * sentence from this number through `t()` at render — the way `saveFailed`
   * above gets its words. `say` withdraws it with every other write, so it
   * never outlives the refusal it belongs to.
   */
  const [capQuota, setCapQuota] = useState<number | null>(null);
  /**
   * The plan this screen watched turn paid, for the one line that takes the
   * wall's place: "You're on Pro, press Generate study pack". Null for a paid
   * plan this app has no name for, which still loses the wall, silently. See
   * lib/paid-return.ts.
   */
  const [nowPaid, setNowPaid] = useState<"pro" | "max" | null>(null);
  /**
   * The autosave is not keeping up, so this tab is the only copy.
   *
   * Its own state rather than a sentence in `error`: `error` is what stopped
   * the recording — a denied microphone, a refused generation — and clearing it
   * is part of starting again. This one is a condition of the browser, it is
   * true for as long as it is true, and the screen it belongs on is the one
   * with the transcript still being written into it.
   *
   * A boolean, so the words come from `t()` at render and follow a language
   * change mid-lecture.
   */
  const [backupFailed, setBackupFailed] = useState(false);
  /** The copy-out button beside that warning. See lib/clipboard.ts. */
  const [copied, setCopied] = useState<CopyState>("idle");
  // See lib/clipboard.ts: the report is withdrawn by the press that raised it.
  const copyTimer = useRef<number | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  // The way to stop asking the phone to stay awake, while a recording holds
  // it. See `startRecording` and lib/wake-lock.ts.
  const awakeRef = useRef<(() => void) | null>(null);
  // The lecture as it was before "Use the first 80,000 characters" cut it,
  // beside what the cut left. See `keepFirstPart`.
  const [cutFrom, setCutFrom] = useState<{ whole: string; kept: string } | null>(null);
  const transcriptRef = useRef("");
  // The library row a cut-off pack went into, so Try again writes over it
  // rather than beside it: see lib/notes-half-pack.ts. A ref, because it is
  // read in the middle of a save and nothing is drawn from it. It outlives the
  // run's own reset on purpose and ends with the lecture, in `reset`.
  const halfPackRef = useRef<HeldHalf | null>(null);
  // Intent to keep recording. State can't be read from the recognition event
  // handlers — they close over the render they were created in — and reading a
  // stale `recording` there is why auto-restart never fired.
  const wantRecordingRef = useRef(false);
  const watchdogRef = useRef<NodeJS.Timeout | null>(null);
  const lastResultAtRef = useRef(0);
  // Whose draft this is. A ref rather than state because the autosave runs from
  // recognition event handlers, which close over the render that made them.
  const userIdRef = useRef<string | null>(null);
  // Beside it, for the checkout URL under a quota refusal. A ref for the same
  // reason the id is one: this screen holds a live transcription and a render
  // per session field is a render it does not need.
  const userEmailRef = useRef<string | null>(null);
  /**
   * The same id as the ref above, in state.
   *
   * The ref is what the autosave handlers read, for the reason written over it.
   * `usePlanRefresh` is an effect, and an effect cannot be woken by a ref being
   * filled in — so the one screen-level thing that has to notice a purchase
   * made in another tab needs the id as a value that renders. Written on the
   * same line the ref is, from the same session read.
   */
  const [userId, setUserId] = useState<string | null>(null);
  /**
   * The plan read changed. When it went from free to paid, what sold it comes
   * down with it: the amber box, the buy links under it, and a meter counting
   * free packs the account no longer has.
   *
   * It was a bare `setPlan`. A free student refused at Generate bought Pro in
   * the tab the wall opened, came back to this one, and eight seconds after
   * the plan read said "pro" the screen still said they were out of free
   * packs, over a checkout button, beside "Free packs 3/3". The same thing
   * /upload does, for the same reason (lib/paid-return.ts). The transcript,
   * the recorder and the draft are not this function's to touch.
   */
  function onPlanChange(next: string) {
    if (justPaid(plan, next)) {
      if (quota === "free") say(null);
      setUsage(null);
      setNowPaid(paidPlanName(next));
    }
    setPlan(next);
  }
  /** Someone who paid in the tab this screen's own upgrade line opened comes
   *  back to this one, with a lecture still in the editor. */
  usePlanRefresh(userId, plan, onPlanChange);

  useEffect(() => {
    if (!speechRecognitionSupported()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot browser capability check; can't run during render without a hydration mismatch
      setSupported(false);
    }
    let cancelled = false;
    // Back from a checkout opened from this tab, or from one that finished.
    // Read here, before any await, and read only: `upgradeStartedAt` leaves
    // the mark where it is, because usePlanRefresh is waiting on the same mark
    // for the plan to turn — taking it would stop that wait on the one tab a
    // student who has just paid is looking at.
    const backFromCheckout = upgradeStartedAt() !== null || arrivedFromCheckout(window.location.search);
    // A lecture is 50 minutes of unrepeatable audio; a refresh or a crashed tab
    // must not take it with it. `getSession` reads the session out of storage —
    // `getUser` would put a network round-trip in front of the restore, and a
    // student who just refreshed mid-lecture would watch an empty editor until
    // it came back.
    supabase.auth.getSession().then(({ data }) => {
      const id = data.session?.user?.id;
      if (cancelled || !id) return;
      userIdRef.current = id;
      userEmailRef.current = data.session?.user?.email ?? null;
      setUserId(id);
      const saved = readDraft(id);
      // Nothing typed or spoken in the moment this took to resolve — the
      // restore must never overwrite live audio.
      if (saved && !transcriptRef.current) {
        transcriptRef.current = saved;
        setTranscript(saved);
        setRestored(true);
      }
      // What the student has left, before they record a lecture rather than
      // after. On the same session read the draft came off, because a second
      // getSession here would be a round trip for a number, and this one has
      // already answered. See lib/usage-month.ts for the three ways this comes
      // back null and why all three draw nothing.
      return readAllowance(supabase, id, "generate", PLAN_PACK_QUOTA).then(({ allowance, plan: userPlan, error }) => {
        if (cancelled) return;
        if (error) {
          console.error("[notes] couldn't read this month's usage:", error);
          return;
        }
        setUsage(allowance);
        setPlan(userPlan);
        // Already at the cap: the wall is the first thing on the screen, not
        // the answer to a Generate press after a lecture was recorded or
        // pasted for a pack the server was always going to refuse. The same
        // sentence in the same box the press raises — and the press still
        // re-reads and checks for itself. Not on the page back from a
        // checkout, which may have been paid: see lib/free-cap.ts.
        const capped = arrivalWall(userPlan, allowance, backFromCheckout);
        if (capped !== null) {
          const t = tRef.current;
          say(t("upload.errQuotaFree", { quota: capped }), "free");
          setCapQuota(capped);
          setWallAtTop(true);
        }
      });
    }).catch((e) => {
      // A draft that can't be restored is bad enough without an unhandled
      // rejection hiding why: this is the read that decides whether 50 minutes
      // of lecture comes back after a refresh. The allowance read is chained
      // onto it and lands here too, which costs it nothing — its own failure
      // mode is an `error` field, and there is no meter either way.
      console.error("[notes] session or usage lookup failed:", e);
    });
    return () => {
      cancelled = true;
      // Before the retirement below, or `onend` restarts the session it just
      // ended — the same ordering `stopRecording` depends on.
      wantRecordingRef.current = false;
      // This was `abort?.()` on its own, and Safari doesn't implement abort:
      // there the optional call did nothing at all, so leaving /notes mid-
      // lecture left the microphone open on the next screen. `retireRecognition`
      // stops first and aborts second, so the stop stands where abort is absent.
      retireRecognition(recognitionRef.current);
      recognitionRef.current = null;
      if (timerRef.current) clearInterval(timerRef.current);
      if (watchdogRef.current) clearInterval(watchdogRef.current);
      // Leaving mid-lecture ends the recording, so it ends the hold too.
      awakeRef.current?.();
      awakeRef.current = null;
    };
  }, []);

  /**
   * Put a sentence in the red box, and settle in the same act whether the
   * upgrade belongs under it.
   *
   * The two states are one claim rendered in two parts: the words, and the
   * button that says those words can be paid to go away. `quota` is kept out
   * of `error` on purpose — the buttons must never depend on matching message
   * text — but that only works if the pair moves together, and it did not.
   * Seven places wrote `error` and two wrote `quota`, so an offer raised by
   * one sentence outlived it and attached itself to the next.
   *
   * The reachable one was not exotic. A free student out of packs is refused,
   * with the upgrade under it; the recorder is still on the screen, because
   * nothing was generated; they press Start recording, which withdrew the
   * sentence and left the offer standing; the microphone is denied. The box
   * came back saying "Microphone access denied" with Upgrade to Pro under it —
   * an offer to sell a subscription that would not open the microphone.
   *
   * So there is one way to write into that box, it takes both halves, and the
   * second half defaults to "no offer". A refusal that can be paid to go away
   * now has to say so at the call site.
   */
  function say(message: string | null, kind: "free" | null = null) {
    setError(message);
    setQuota(kind);
    // Every write answers beside the button that caused it; only the arrival
    // check, straight after this, moves the wall to the top. See `wallAtTop`.
    setWallAtTop(false);
    // And in the sentence's own words: only this screen's count, straight
    // after this, leaves a number for the render to say again. See `capQuota`.
    setCapQuota(null);
  }

  /**
   * Save the transcript, and remember whether storage took it.
   *
   * Every write to the draft goes through here — including the ones from the
   * recognition handler above, which reaches it by hoisting — because the
   * warning and the write are one fact and two places to state it is one place
   * too many. A screen that says the lecture is safe while the write is being
   * refused is the bug; a screen still warning after the write started working
   * again is the same bug wearing the other shoe.
   *
   * An empty transcript that fails to clear is not a failure worth a word:
   * there is no lecture left to lose, and a warning over an empty screen is
   * noise on the one screen where a warning has to mean something.
   */
  function keepDraft(text: string) {
    const stored = persistDraft(userIdRef.current, text);
    setBackupFailed(!stored && text.trim().length > 0);
  }

  /**
   * Get the lecture out of this tab. The same three states every copy button
   * in this app has — see lib/clipboard.ts for why "copied" alone is a lie.
   *
   * From the ref rather than from `transcript`, so a phrase the mic resolved
   * between the render and the press is in what gets copied.
   */
  async function copyTranscript() {
    reportCopy(copyTimer, setCopied, (await copyText(transcriptRef.current)) ? "ok" : "failed");
  }

  /**
   * Put a generated pack in the library, and report whether it landed.
   *
   * Separate from generation so a failed save can be retried on its own. The
   * pack is already in state by then — only the insert failed — and making the
   * student regenerate would spend another pack from their quota to fix a
   * problem that isn't theirs.
   */
  async function savePack(pack: GeneratedPack, half = false): Promise<boolean> {
    // Bare getUser(), not sharedGetUser: this is a write long after mount,
    // and a fresh token check right before the insert is the point.
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return false;

    // `half` is a pack whose stream was cut. Its row is held, and the next save
    // of this lecture goes over it: Try again used to insert a second row, and
    // the library kept the half and the whole under one title. Null when
    // nothing landed, as supabase-js answers rather than throws, and the held
    // row stays held so Save again writes to the same place.
    const written = await writePack(supabase, userData.user.id, pack, halfPackRef.current, !half);
    if (!written) return false;
    halfPackRef.current = written.held;
    const savedData = { id: written.id };

    setPackId(savedData.id);
    setSaved(true);
    // A second half shorter than the one in the library changed nothing there,
    // and the lecture's transcript went in with the first.
    if (!written.wrote) return true;
    // The transcript this pack was generated from, kept so the quiz and the
    // tutor can answer out of the lecture rather than out of its cards. From
    // the ref for the reason `copyTranscript` reads it: a phrase the mic
    // resolved during the save is part of what was generated from. Not
    // awaited — `true` here is the student's "your notes are safe", and it is
    // about the pack, which is already in. See lib/pack-source.ts.
    void saveSourceText(supabase, savedData.id, userData.user.id, transcriptRef.current);
    return true;
  }

  // Guarded: two clicks here means two identical packs saved.
  const retrySave = useSingleFlight(runRetrySave);

  async function runRetrySave() {
    setSavingPack(true);
    setSaveFailed(false);
    try {
      say(null);
      const stored = await savePack({
        title,
        study_guide: studyGuide,
        key_concepts: keyConcepts,
        flashcards,
      }, cutOff);
      // Not after a cut-off pack. What just saved is half a lecture, and the
      // notice above it still says the transcript is here and offers to make
      // the rest again: the generation's own cut-off path keeps the draft when
      // its save lands, and a save that lands on the second try is the same
      // half pack. Clearing here left the lecture in this tab's memory alone,
      // under a sentence saying it was kept, one reload from gone.
      if (stored && !cutOff) keepDraft("");
      else if (!stored) setSaveFailed(true);
    } catch (e) {
      // This button is the second chance at saving a lecture that only
      // happened once, and the draft in storage is the only other copy. A
      // throw used to leave it disabled — no save, no retry, nothing said.
      console.error("[notes] retry save failed:", e);
      setSaveFailed(true);
    } finally {
      setSavingPack(false);
    }
  }

  /**
   * Build and start a recognition session. Chrome ends a session on its own
   * every minute or two (and on any pause in speech), so this gets called
   * repeatedly for one continuous recording — everything here must be safe to
   * run again.
   */
  function openRecognition() {
    // Whatever was in the ref is retired first. That matters most on the
    // watchdog's path below, which calls this to rebuild a session that has
    // gone quiet but is still very much running.
    const recognition = freshRecognition(recognitionRef);
    if (!recognition) return;

    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = speechLang(locale);

    recognition.onresult = (event: SpeechRecognitionEvent) => {
      lastResultAtRef.current = Date.now();
      setReconnecting(false);
      let interim = "";
      let final = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) {
          final += result[0].transcript + " ";
        } else {
          interim += result[0].transcript;
        }
      }
      if (final) {
        transcriptRef.current += final;
        setTranscript(transcriptRef.current);
        keepDraft(transcriptRef.current);
      }
      setInterimTranscript(interim);
    };

    recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
      const code = event?.error ?? "";
      // Only a permission problem is genuinely fatal. "no-speech" fires during
      // any quiet stretch of a lecture, and "aborted"/"network" recover on
      // restart — treating those as fatal is what used to end the recording
      // silently a minute in.
      if (code === "not-allowed" || code === "service-not-allowed") {
        say(t("live.micDenied"));
        setMicBlocked(true);
        stopRecording();
        return;
      }
      if (code === "audio-capture") {
        say(t("live.noMic"));
        stopRecording();
        return;
      }
      // Anything else: onend fires next and the restart path handles it.
      setReconnecting(true);
    };

    recognition.onend = () => {
      if (!wantRecordingRef.current) return;
      // Small delay: restarting synchronously inside onend throws in Safari.
      setTimeout(() => {
        if (!wantRecordingRef.current) return;
        try {
          recognition.start();
        } catch {
          // Already-started or dead instance — build a fresh one.
          try { openRecognition(); } catch {}
        }
      }, 250);
    };

    try {
      recognition.start();
    } catch {
      // start() on an instance that's already running throws; harmless.
    }
  }

  function startRecording() {
    if (!supported) return;
    // The phone is about to be put on a desk and left alone for a lecture. A
    // phone left alone locks, a locked phone hides this page, and a hidden
    // page stops being transcribed. See lib/wake-lock.ts. Any hold left over
    // is let go first, so there is never more than one.
    awakeRef.current?.();
    awakeRef.current = holdAwake();
    wantRecordingRef.current = true;
    lastResultAtRef.current = Date.now();
    setRecording(true);
    // Asking again; the recogniser answers afresh. See `micBlocked`.
    setMicBlocked(false);
    // Not the free wall. A student at the cap can still record — the draft
    // keeps the lecture — but the wall is the one thing that has to stay in
    // front of them while they do, or it goes the moment they press the
    // button it was there to be read before, and comes back after fifty
    // minutes as the answer to Generate.
    if (quota !== "free") say(null);
    setRestored(false);
    setReconnecting(false);

    openRecognition();

    timerRef.current = setInterval(() => setTimer((n) => n + 1), 1000);

    // Chrome sometimes stops delivering results without firing onend or
    // onerror — the mic light stays on and nothing gets transcribed. Nothing
    // reports this, so poll for it and rebuild the session.
    watchdogRef.current = setInterval(() => {
      if (!wantRecordingRef.current) return;
      if (Date.now() - lastResultAtRef.current < STALL_MS) return;
      setReconnecting(true);
      lastResultAtRef.current = Date.now();
      // This used to abort the stalled session and then rebuild. The stalled
      // session's `onend` fires on the abort, sees `wantRecordingRef` still
      // true — it has to be, the student is still recording — and restarts
      // *itself* 250ms later. So the rebuild didn't replace the stalled
      // session, it joined it: two live recognisers appending to one
      // `transcriptRef`, which is a lecture transcript with sentences in it
      // twice. On Safari, where `abort` doesn't exist, the old session wasn't
      // even interrupted. Retiring it is `openRecognition`'s first act now.
      openRecognition();
    }, 5000);
  }

  function stopRecording() {
    wantRecordingRef.current = false; // set before stop(), or onend restarts it
    try { recognitionRef.current?.stop?.(); } catch {}
    recognitionRef.current = null;
    setRecording(false);
    setReconnecting(false);
    setInterimTranscript("");
    if (timerRef.current) clearInterval(timerRef.current);
    if (watchdogRef.current) clearInterval(watchdogRef.current);
    // Every way a recording ends comes through here (the button, a refused
    // microphone, no microphone), so this is where the screen may sleep again.
    awakeRef.current?.();
    awakeRef.current = null;
  }

  /**
   * Take the first part of an over-long lecture that fits.
   *
   * Over the ceiling Generate is disabled, and the only way on used to be
   * deleting thousands of characters by hand in a textarea on a phone. It
   * starts near ninety minutes of speech, so it is rare, and each time it is a
   * whole lecture. The cut ends where a paragraph or a sentence does, and goes
   * through `editTranscript`, so the screen, the ref and the kept draft agree
   * and a reload brings back the version that fits.
   *
   * What was there is remembered for this visit, under a button that puts it
   * back: a lecture cannot be recorded twice, and one press should not be
   * able to throw away its last ten minutes for good.
   */
  function keepFirstPart() {
    const whole = transcriptRef.current;
    const kept = cutAtBoundary(whole, MAX_NOTES_CHARS);
    setCutFrom({ whole, kept });
    editTranscript(kept);
  }

  // One at a time — see lib/single-flight.ts. A lecture can't be recorded
  // twice, so a duplicate run costs a pack against the monthly cap and leaves
  // two copies of the only transcript the student has.
  const generateFromTranscript = useSingleFlight(runGenerateFromTranscript);

  async function runGenerateFromTranscript() {
    if (!transcript.trim()) { say(t("notes.noTranscript")); return; }
    setGenerating(true);
    setSaveFailed(false);
    // Clear the last pack before the new one starts arriving, because the new
    // one now arrives a card at a time and would otherwise be read on top of
    // it. The same reset /upload does at the same point.
    setStudyGuide([]); setKeyConcepts([]); setFlashcards([]);
    setTitle(""); setPackId(null); setSaved(false);
    setTruncated(false); setCutOff(false);
    // `halfPackRef` is not cleared here. This is the run Try again starts, and
    // the row the half went into is the one its pack has to land on.

    // Accumulated out here rather than inside the try, so the catch can see
    // what had arrived before the stream stopped. React state is async and
    // goes stale across a read loop, so the locals stay the source of truth
    // and the state is written from them — which is also why `handleItem`
    // copies the array on every push.
    const acc = {
      title: "",
      steps: [] as StudyStep[],
      concepts: [] as KeyConcept[],
      cards: [] as Flashcard[],
      truncated: false,
      stopped: false,
    };
    // What the route refused with, for the catch: see `failure`.
    let refused: { code: string | null; message: string } | null = null;

    try {
      say(null);
      setFailure(null);
      // The line that said "press Generate" has been answered.
      setNowPaid(null);
      // Read again rather than trusting the meter drawn on mount: a lecture is
      // fifty minutes long, and a pack generated in another tab — or on the
      // upload screen — happened inside it.
      //
      // A courtesy that saves a round trip, not the enforcement:
      // enforceGenerateQuota in lib/rate-limit.ts has the service role and the
      // last word, so a count that can't be answered goes to the server rather
      // than guessing. Guessing "free" would tell a subscriber they had run out
      // of packs they don't have.
      const uid = userIdRef.current;
      if (uid) {
        const { allowance, plan: userPlan, error: usageError } =
          await readAllowance(supabase, uid, "generate", PLAN_PACK_QUOTA);
        // A refresh replaces the old claim even when it couldn't take a new
        // count. Otherwise the server can refuse a spent quota underneath a
        // meter still claiming that this lecture has room.
        setUsage(allowance);
        setPlan(userPlan);
        if (usageError) {
          console.error("[notes] couldn't count this month's packs:", usageError);
        } else if (allowance) {
          // The plan rather than the ceiling being finite: the sentence below
          // says "free packs" and sells the free plan's upgrade.
          if (userPlan === "free" && allowance.used >= allowance.quota) {
            // The transcript stays exactly where it is. This branch spends
            // nothing, so there is nothing to clear — and the draft is the
            // only copy of a lecture that happened once.
            say(t("upload.errQuotaFree", { quota: allowance.quota }), "free");
            setCapQuota(allowance.quota);
            return;
          }
        }
      }

      // /api/generate verifies the JWT — without these headers every request
      // here came back 401 and the whole feature looked broken.
      //
      // `stream: true`, because this screen sends the longest notes in the app
      // — a fifty-minute lecture is tens of thousands of characters — and it
      // was the only caller that didn't. On the non-streaming path the
      // provider holds the response headers until the whole generation is
      // done, so the route's own until-headers deadline (120s in
      // lib/ai-error.ts) has to cover the entire generation: a ~20k-character
      // transcript, and any Sinhala output at ~4x the tokens per character,
      // runs past it and every such press came back `ai_timeout`. Streaming
      // moves the headers to before the first token and neither deadline
      // covers generation time any more. The pack is still shown all at once
      // below — the fix is the transport, not the view.
      const res = await fetchWithDeadline("/api/generate", {
        method: "POST",
        signal: leaveSignal(),
        headers: { "Content-Type": "application/json", ...(await getAuthHeaders()) },
        body: JSON.stringify({ notes: transcript, stream: true, language: locale }),
      }, { ms: AI_REQUEST_DEADLINE_MS, message: t("common.timedOut") });

      // Streaming route, so the success path owns res.body and only the
      // failure path can read a JSON body.
      const r = res.ok ? null : await readApi<unknown>(res);
      if (r && !r.ok) {
        const message = apiErrorMessage(r, t, "errors.failed");
        // The same refusal the check above makes, arriving from the side that
        // counts. The check above is a courtesy and it is blind in more ways
        // than it looks: it is skipped whole when the session read hasn't
        // handed over an id, it stands down when the plan or the count didn't
        // come back — both are ordinary supabase failures and there are two
        // round trips in which to have one — and it cannot see a pack spent in
        // another tab between its count and the route's. Every one of those
        // ends here, with `quota_packs_free` and the same sentence the branch
        // above sells the upgrade under.
        //
        // Without this the sentence arrived alone: "You've used all 3 free
        // packs this month. Upgrade to Pro for unlimited packs" with nothing on
        // the screen to press — the refusal said twice rather than answered.
        // /upload has raised this from both sides since it grew the meter; this
        // screen raised it from one, and it is the worse of the two to leave
        // half-wired, because a paste is still in the clipboard and a lecture
        // happened once.
        //
        // Only the pack quota. A fair-use refusal reaches the same line and
        // upgrading would not lift it, so offering the upsell there would be a
        // lie — see components/UpgradePrompt.tsx.
        if (r.code === "quota_packs_free") {
          say(message, "free");
          return;
        }
        refused = { code: r.code ?? null, message };
        throw new UserFacingError(message);
      }
      // A refusal whose body parsed as a success envelope — nothing our route
      // sends, but a proxy's error page could. Refuse rather than read a body
      // that isn't the stream it claims to be.
      if (!res.ok) throw new UserFacingError(t("errors.failed"));

      // Metered by the route the moment it accepted this, so the count the
      // meter was drawn from is already one behind. Taken back below if the
      // stream turns out to have carried no pack, which is the one case the
      // route refunds after having answered 200.
      setUsage(spendOne);

      if (!res.body) throw new Error("200 with no body to read");

      // Into state as each line lands, not into a local that is handed over at
      // the end. Two reasons, and they are the two defects this replaces.
      //
      // The pack takes sixty to a hundred and fifty seconds to write, and for
      // all of it this screen showed one spinner and the word "Generating" —
      // on a phone, after a fifty-minute lecture, with no way to tell a slow
      // generation from a dead one. /upload has shown its cards appearing
      // since it learned to stream; this screen streamed and watched the
      // bytes in private.
      //
      // And whatever has arrived is now somewhere the catch below can keep.
      //
      // Each line is coerced rather than cast — the stream is model output,
      // and a line that can't be salvaged is dropped while the other
      // twenty-three cards still land.
      const handleItem = (parsed: unknown) => {
        const obj = parsed as { t?: unknown; title?: unknown };
        if (!obj || typeof obj !== "object") return;
        if (obj.t === "title") {
          const title = coerceTitle(obj.title, "");
          if (title) { acc.title = title; setTitle(title); }
        } else if (obj.t === "step") {
          const step = coerceStep(obj, acc.steps.length);
          if (step) { acc.steps.push(step); setStudyGuide([...acc.steps]); }
        } else if (obj.t === "concept") {
          const concept = coerceConcept(obj);
          if (concept) { acc.concepts.push(concept); setKeyConcepts([...acc.concepts]); }
        } else if (obj.t === "card") {
          const card = coerceCard(obj);
          if (card) { acc.cards.push(card); setFlashcards([...acc.cards]); }
        } else if (obj.t === TRUNCATED_T) {
          // The route's last line, sent when the model reached its ceiling
          // rather than the end of the pack. Everything above this arrived
          // whole and is kept; this only says there was meant to be more.
          acc.truncated = true;
        } else if (obj.t === STOPPED_T) {
          // The route's last line when the provider stopped before the model
          // did. Acted on after the flush, once whether a pack arrived at all
          // is known.
          acc.stopped = true;
        }
      };

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      const items = createJsonObjectStream(handleItem);
      for (;;) {
        const { done, value } = await readWithStallDeadline(
          reader,
          undefined,
          t("common.timedOut"),
        );
        if (done) break;
        items.push(decoder.decode(value, { stream: true }));
      }
      // Final decode with stream:false flushes any trailing partial multi-byte
      // character — a card ending mid-emoji or mid-accent would otherwise be
      // corrupted into U+FFFD.
      items.push(decoder.decode());
      items.flush();

      const data: GeneratedPack = {
        title: acc.title || t("upload.untitledPack"),
        study_guide: acc.steps,
        key_concepts: acc.concepts,
        flashcards: acc.cards,
      };

      // Asked with `isEmptyPack`, the same function the route's `isKeptItem`
      // mirrors, so this screen and the route agree on what "no pack" means —
      // see tests/billed-when-kept.test.ts.
      if (isEmptyPack({
        title: data.title,
        study_guide: acc.steps,
        key_concepts: acc.concepts,
        flashcards: acc.cards,
      })) {
        // The route refunded this before it closed the stream — same rule, one
        // definition — so the pack added to the meter up there was never spent.
        setUsage(refundOne);
        throw new UserFacingError(t("upload.errEmpty"));
      }

      // Half a pack whose provider went away, arriving as a stream that closed
      // cleanly. Read as success, it was saved as the whole pack and the draft
      // was cleared — the rest of the lecture gone with it. Thrown so the catch
      // below does what it does for a dropped connection: keeps and saves what
      // arrived, says it was cut off, and leaves the draft where it is.
      if (acc.stopped) throw new Error("the provider stopped before the pack was finished");

      // The cards, concepts and steps are already on screen — `handleItem` put
      // each one there as it landed. What is left is the fallback title, for a
      // stream that never sent one, and the cut-short notice, which is the
      // last line of the stream and so cannot be known before here.
      setTitle(data.title);
      setTruncated(acc.truncated);

      // `savePack` answers false rather than throwing, but its own auth read
      // is a network call and can. By here the pack is on screen, so a throw
      // would land in the catch below and set `error` — which this screen no
      // longer has anywhere to draw. Same failure, same sentence, said here.
      let stored = false;
      try {
        stored = await savePack(data);
      } catch (e) {
        console.error("[notes] save after generation failed:", e);
      }
      if (stored) {
        // The pack is in the library now — the draft has served its purpose.
        keepDraft("");
      } else {
        // A lecture can't be recorded twice. Until the pack is actually in the
        // database the draft is the only copy of it, so it stays, and the
        // student is told rather than left looking at a pack that isn't saved.
        setSaveFailed(true);
      }
    } catch (err) {
      console.error("[notes] generation failed:", err);

      // A pack that was half-written when the connection went is still a pack.
      // Keeping it is not generosity: /api/generate metered this the moment it
      // answered 200, so the month is already one lighter, and the transcript
      // it was made from is of something that happened once. Throwing twenty
      // cards away to show a red box is the most expensive thing this screen
      // could do with them.
      //
      // Asked with `isEmptyPack`, the same rule the success path above uses
      // and the route's `isKeptItem` mirrors, so "is this a pack" has one
      // answer on both sides of the failure. Everything that throws before the
      // stream opens — a quota refusal, a 401, a proxy's error page — has an
      // empty `acc` by construction and falls through to the sentence below,
      // unchanged.
      const partial: GeneratedPack = {
        title: acc.title || t("upload.untitledPack"),
        study_guide: acc.steps,
        key_concepts: acc.concepts,
        flashcards: acc.cards,
      };
      if (!isEmptyPack({
        title: partial.title,
        study_guide: acc.steps,
        key_concepts: acc.concepts,
        flashcards: acc.cards,
      })) {
        setTitle(partial.title);
        setCutOff(true);
        // Amber, not red: there is a pack below and it is real. The red banner
        // this replaces lives inside `{!hasResults && …}` anyway, so on this
        // path it was a sentence with nowhere to render — the same defect
        // `saveFailed` exists to fix.
        say(null);
        let stored = false;
        try {
          stored = await savePack(partial, true);
        } catch (e) {
          console.error("[notes] save after a cut-off generation failed:", e);
        }
        // The draft is deliberately not cleared on this path, even when the
        // save lands. A complete pack means the transcript has been fully
        // used; half a pack means the rest of the lecture is still only in
        // that draft.
        setSaveFailed(!stored);
        return;
      }

      say(userMessage(err, t("common.error")));
      setFailure(refused);
    } finally {
      setGenerating(false);
    }
  }

  /**
   * A transcript the student changed by hand.
   *
   * The same three writes `onresult` makes, for the same reason lib/notes-
   * draft.ts gives: what is on screen and what is in storage have to agree.
   * Setting only the state would leave the trim on screen and the original in
   * storage, and the next refresh would hand back the version that is over the
   * limit — with the student having watched themselves fix it.
   */
  function editTranscript(text: string) {
    transcriptRef.current = text;
    setTranscript(text);
    keepDraft(text);
  }

  /**
   * Everything on this screen, gone.
   *
   * Called from `discard` rather than from a button, because two of the three
   * buttons that reach it are throwing away things that exist nowhere else.
   */
  function reset() {
    setConfirmDiscard(false);
    // The refusal that stopped the last generation was about a transcript this
    // is deleting. Left up, the red box and its Upgrade button pin themselves
    // over an empty recorder — an error message about nothing on screen.
    say(null);
    setTranscript("");
    setTruncated(false);
    setInterimTranscript("");
    setTitle("");
    setStudyGuide([]);
    setKeyConcepts([]);
    setFlashcards([]);
    setSaved(false);
    setSaveFailed(false);
    setPackId(null);
    // The next pack made here is of another lecture, and it gets its own row.
    halfPackRef.current = null;
    setTimer(0);
    setRestored(false);
    transcriptRef.current = "";
    reportCopy(copyTimer, setCopied, "idle");
    keepDraft("");
  }

  function formatTime(seconds: number) {
    const m = Math.floor(seconds / 60).toString().padStart(2, "0");
    const s = (seconds % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
  }

  const hasResults = studyGuide.length > 0 || keyConcepts.length > 0 || flashcards.length > 0;

  /**
   * Whether a discard is about to destroy the only copy of something.
   *
   * Derived rather than stored, so a pack that finishes saving while the
   * question is on screen takes the question away with it — the same reason
   * /upload derives its own, and the retry button sits a few pixels away here
   * too. This screen has one more thing to lose than that one: a lecture
   * cannot be recorded again, and the draft in storage is the only copy of it
   * until a pack is saved. So the transcript counts even with no pack yet.
   *
   * And it counts after a save, when the save was of a cut-off pack. Half a
   * pack in the library is not the lecture: the cut-off path keeps the draft
   * on purpose, because the rest exists only there. `!saved` alone read that
   * screen as safe, and "New recording", under a notice saying the transcript
   * is still here, emptied the draft on one tap with nothing asked.
   */
  const asking = (!saved && (hasResults || transcript.trim().length > 0)) || (cutOff && transcript.trim().length > 0);

  /**
   * The two buttons that promise something other than deletion.
   *
   * "New recording" sits directly under a sentence that says the transcript is
   * still here and to try saving again, and erased both it and the unsaved
   * pack on one click, with nothing asked. "Clear" is milder but throws away
   * the same recording. The banner's own "Discard" is not routed through this:
   * discarding is that button's whole purpose and the sentence beside it says
   * so, and asking twice is how a confirmation stops being read.
   */
  function discard() {
    if (asking && !confirmDiscard) { setConfirmDiscard(true); return; }
    reset();
  }
  // The same two answers /upload draws its hint from. This screen posts the
  // same field to the same route, so it is governed by the same numbers; it
  // just never said so, and a transcript is the one input a student cannot
  // shorten before sending.
  const hint = notesHint(transcript);
  const nearing = nearingNotesLimit(transcript);

  /**
   * The free wall, written once and drawn in one of two places (`wallAtTop`):
   * under the meter when the mount found the month already spent, beside
   * Generate when a press did. One definition, so `upgrade_shown` keeps one
   * source on this screen and the two places cannot drift apart.
   */
  const freeWall = (
    <>
      {/* Two boxes, and `say` above is what decides between them. A
          spent quota is amber and `status`, like the truncation notice
          on /upload: nothing failed, there is nothing to retry, and the
          only thing left to do is the thing the buttons do. It was red
          with `role="alert"` on the sentence, which dressed a checkout
          offer as a crash and had a screen reader announce it as one.

          Only when a quota is what refused. A sentence that ends in
          "upgrade to Pro" and has nothing to press is the refusal
          twice. See components/UpgradePrompt.tsx. */}
      {error && quota && (
        <div className="rounded-xl px-4 py-3 mb-4"
          style={{ background: "color-mix(in srgb, #F59E0B 12%, var(--bg))", border: "1px solid #F59E0B" }}>
          {/* This screen's own count is said again in the language the screen
              is in now; the route's refusal is the sentence it arrived as.
              See `capQuota`. */}
          <p role="status" className="text-sm" style={{ color: "#F59E0B" }}>
            {capQuota !== null ? t("upload.errQuotaFree", { quota: capQuota }) : error}
          </p>
          {/* Still the only `upgrade_shown` on this screen — the event
              is how often the wall is reached, so re-dressing the box
              must not move it. */}
          <UpgradePrompt kind={quota} userId={userIdRef.current} email={userEmailRef.current} />
        </div>
      )}
    </>
  );

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-3xl items-center justify-between px-6 py-6">
        <Link href="/" className="relative tap flex min-w-0 items-center gap-2">
          <NavLogo size={40} />
          <span className="truncate text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        <Link href="/dashboard" className="btn-ghost text-sm px-4 py-2"
          >
          {t("notes.myPacks")}
        </Link>
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-3xl px-6 pb-24 pt-8">
        <div className="mb-8">
          <h1 className="font-semibold font-display text-3xl sm:text-4xl">{t("notes.title")}</h1>
          <p className="mt-2 max-w-[var(--measure)] text-base" style={{ color: S.prose }}>
            {t("notes.subtitle")}
          </p>
          {/* The pack quota's own words, which have lived under `upload.` since
              it was the only screen that spent one — and are what CODE_KEYS
              maps quota_packs_free to for every screen, this one included. */}
          {/* Only while the plan reads free. The label says "Free packs", and
              a count of them is a claim about an account that stopped having
              any the moment it was paid for. */}
          {usage && plan === "free" && (
            <div className="mt-3">
              <UsageMeter used={usage.used} quota={usage.quota} label={t("upload.packsMeter")} />
              <LastFreePack plan={plan} used={usage.used} quota={usage.quota}
                userId={userId} email={userEmailRef.current} />
            </div>
          )}
          {/* The month already spent, said before the recorder and the
              transcript rather than after them. Never once the plan reads
              paid: a purchase in another tab turns it through usePlanRefresh,
              and a wall selling Pro to someone who has just bought it is the
              wall inviting a second payment. */}
          {wallAtTop && showsFreeWall(plan) && <div className="mt-4">{freeWall}</div>}
        </div>

        {/* The way out, above the sentence that asks for it. "Open Stydra in
            Chrome" is an instruction a student in Instagram's browser cannot
            follow from here — no address bar, no tabs — and this strip is the
            press that does it: signed in, and back on this page (it hands on
            the path it is drawn on). The `return` strip because that is the
            one with the press; the plain one only copies a link. Under an
            explicit condition, though the strip checks the browser itself:
            anywhere else an unsupported browser is a desktop Firefox, which
            has nothing to be handed out of. `required`, because here it is
            the answer and not a reminder: the strip's × is one flag for every
            screen, and a student who closed it on the home page would
            otherwise get the red box below and nothing to press. */}
        {!supported && inAppBrowser && <BrowserHint variant="return" required />}
        {!supported && (
          <div className="rounded-xl p-6 mb-6" style={{ background: "color-mix(in srgb, #F87171 10%, var(--bg))", border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))" }}>
            <p className="font-medium mb-1" style={{ color: "#F87171" }}>{t("notes.notSupported")}</p>
            <p className="max-w-[var(--measure)] text-sm" style={{ color: S.prose }}>
              {t("notes.notSupportedSub")}
            </p>
          </div>
        )}

        {/* `!generating` as well as `!hasResults`, because the pack now arrives
            a card at a time and the screen turns into the results view to show
            it. Without this the transcript box, the Generate button and the
            record controls sat above their own output for two minutes. */}
        {!hasResults && !generating && (
          <>
            {/* Recording controls */}
            <div className="panel mb-6 p-6" style={recording ? { borderColor: S.primary } : undefined}>
              {recording ? (
                <>
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <p className="mono tnum text-xl font-semibold" style={{ color: S.primary }}>
                      {formatTime(timer)}
                    </p>
                    <p className="text-sm" style={{ color: reconnecting ? "#F59E0B" : S.muted }}>
                      {reconnecting ? t("live.reconnecting") : t("notes.recordingInProgress")}
                    </p>
                  </div>
                  <button onClick={stopRecording}
                    className="mt-5 rounded-lg px-5 py-2.5 text-sm font-medium transition-colors duration-fast ease-out"
                    style={{ background: "#F87171", color: "#fff" }}>
                    {t("notes.stopRecording")}
                  </button>
                </>
              ) : (
                <>
                  <p className="font-medium" style={{ color: S.text }}>
                    {transcript ? t("notes.recordingStopped") : t("notes.readyToRecord")}
                  </p>
                  <p className="mt-1 max-w-[var(--measure)] text-sm" style={{ color: S.prose }}>
                    {transcript ? t("notes.generateOrContinue") : t("notes.clickToStart")}
                  </p>
                  <button onClick={startRecording} disabled={!supported}
                    className="btn-glow mt-5 text-sm disabled:opacity-50 px-5 py-2.5"
                    >
                    {t("notes.startRecording")}
                  </button>
                </>
              )}
            </div>

            {/* Recovered draft notice */}
            {restored && !recording && (
              <div className="rounded-xl px-5 py-4 mb-6 flex flex-wrap items-center gap-3"
                style={{ background: "color-mix(in srgb, var(--primary) 10%, var(--bg))", border: "1px solid color-mix(in srgb, var(--primary) 25%, var(--bg))" }}>
                <p className="text-sm flex-1" style={{ color: S.text }}>{t("live.restored")}</p>
                <button onClick={reset} className="btn-ghost text-xs px-3 py-1.5"
                  >
                  {t("live.discard")}
                </button>
              </div>
            )}

            {/* Live transcript */}
            {(transcript || interimTranscript) && (
              <div className="panel mb-6 p-5">
                <p id="notes-transcript-heading" className="label mb-3">
                  {t("notes.liveTranscript")}
                </p>
                {recording ? (
                  <p className="text-sm leading-relaxed" style={{ color: S.text }}>
                    {transcript}
                    <span style={{ color: S.muted }}>{interimTranscript}</span>
                  </p>
                ) : (
                  /* Editable once the mic is no longer writing it. Not a nicety:
                     past the ceiling the server says "split it into a few smaller
                     uploads", and without this the only thing the screen offers
                     is Clear — which deletes a lecture that happened once. It
                     also lets a misheard term be fixed before it becomes a
                     month of flashcards. Named by the heading above it rather
                     than by a label of its own; the heading already says what
                     the box holds, in ten languages. */
                  <textarea
                    id="notes-transcript"
                    value={transcript}
                    onChange={(e) => editTranscript(e.target.value)}
                    aria-labelledby="notes-transcript-heading"
                    aria-describedby="notes-transcript-hint"
                    className="min-h-48 w-full resize-y rounded-lg p-3 text-sm leading-relaxed outline-none"
                    style={{ background: S.bg, border: `1px solid ${S.border}`, color: S.text }}
                  />
                )}
                {/* Said out loud, because while recording the student is
                    listening to a lecture rather than watching this panel. Both
                    sentences are fixed — a live region carrying a countdown
                    would re-announce itself on every phrase the mic resolves. */}
                <div role="status">
                  {recording && hint?.kind === "long" && (
                    <p className="mt-3 text-xs font-medium" style={{ color: "#F87171" }}>{t("live.overLength")}</p>
                  )}
                  {recording && nearing && (
                    <p className="mt-3 text-xs font-medium" style={{ color: "#F59E0B" }}>{t("live.roomLeft")}</p>
                  )}
                </div>
                {/* The line below promised, in every language, that this was
                    saved on the device and a refresh wouldn't lose it — and
                    printed that whether or not the write had gone anywhere. It
                    doesn't always: private mode has no room, an in-app browser
                    hands a link from TikTok a storage context of its own that
                    can be empty, and the origin's one 5 MB allowance is shared
                    with every base64 photo lib/solve-store.ts is keeping. The
                    student then closes a tab they had been told was safe.

                    Announced rather than left to be noticed, because during a
                    lecture nobody is watching this panel — they are listening.
                    And one button, because a warning about a lecture you are
                    about to lose with nothing to press is just the loss said
                    earlier. Copy rather than a download: this is a phone in a
                    lecture hall, and a .txt in the downloads folder is harder
                    to find again than the notes app they are about to paste
                    into. */}
                {backupFailed && (
                  <div className="mt-4 rounded-xl px-3 py-2.5"
                    style={{ background: "color-mix(in srgb, #F59E0B 12%, var(--bg))", border: "1px solid color-mix(in srgb, #F59E0B 40%, var(--bg))" }}>
                    <p role="alert" className="text-xs font-medium" style={{ color: "#F59E0B" }}>
                      {t("live.notAutosaved")}
                    </p>
                    <button onClick={copyTranscript}
                      className="btn-glow mt-2 text-xs px-3 py-1.5"
                      >
                      {copied === "ok"
                        ? t("pack.copied")
                        : copied === "failed"
                          ? t("pack.copyFailed")
                          : t("live.copyTranscript")}
                    </button>
                  </div>
                )}
                {/* Not a live region: it counts, and it changes on every
                    keystroke of a trim. It hangs off the box by
                    aria-describedby, the same call /upload makes. The length
                    branches stay ahead of the backup warning — they are what
                    the Generate button is disabled for — and the promise at the
                    end simply stops being made once the panel above has said
                    the opposite. */}
                <p id="notes-transcript-hint" className="mt-4 text-xs"
                  style={{ color: !recording && hint?.kind === "long" ? "#F87171" : S.muted }}>
                  {!recording && hint?.kind === "short"
                    ? t("live.tooShort", { count: hint.needed })
                    : !recording && hint?.kind === "long"
                      ? t("live.tooLong", { count: hint.over })
                      : backupFailed
                        ? null
                        : t("live.autosaved")}
                </p>
                {/* Over the ceiling: the same one-press cut /upload offers,
                    in the same words. See `keepFirstPart`. A 20px line of
                    text, so `.tap-tall`: 12px each way makes the region that
                    answers a thumb 44px without moving anything. The two
                    buttons here are never drawn together. */}
                {!recording && hint?.kind === "long" && (
                  <button type="button" onClick={keepFirstPart}
                    className="tap tap-tall relative mt-2 block text-left text-sm underline underline-offset-4"
                    style={{ color: S.primary }}>
                    {t("upload.useFirstChars", { count: MAX_NOTES_CHARS })}
                  </button>
                )}
                {/* Only while the box still holds exactly what the cut left:
                    an edit or a new phrase makes "back" mean losing that. */}
                {!recording && cutFrom !== null && transcript === cutFrom.kept && (
                  <button type="button" data-put-back onClick={() => { editTranscript(cutFrom.whole); setCutFrom(null); }}
                    className="tap tap-tall relative mt-2 block text-left text-sm underline underline-offset-4"
                    style={{ color: S.primary }}>
                    {t("upload.restoreNotes")}
                  </button>
                )}
              </div>
            )}

            {/* The free wall's place when a press raised it: beside the
                button that was pressed. See `freeWall` and `wallAtTop`. */}
            {/* Unless the plan reads paid, as at the top — which is not the
                same as "while it reads free". A plan read that failed leaves
                `plan` null, the press goes to the server, and the server's
                quota_packs_free is then the only thing that knows this
                student is on the free plan: asking for "free" here drew
                nothing at all for them, wall or sentence, under a button
                that looked dead. See `showsFreeWall`. */}
            {!wallAtTop && showsFreeWall(plan) && freeWall}
            {error && !quota && (
              <div className="rounded-xl px-4 py-3 mb-4"
                style={{ background: "color-mix(in srgb, #F87171 10%, var(--bg))", border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))" }}>
                <p role="alert" className="text-sm" style={{ color: "#F87171" }}>{error}</p>
              </div>
            )}
            {/* Whose side an outage is on, once the health route has said
                there is one. Outside the red box: it is not a failure. */}
            {aiDown && <AiDownNote className="mb-4" text={t("errors.aiDownShort")} />}
            {/* And under the microphone's refusal, for the same reason: the
                sentence above points at an icon in an address bar, and an
                app's browser has neither. Safari or Chrome proper keeps the
                sentence alone, where it is true. On the refusal itself rather
                than on the box: another sentence taking the box over does not
                give this browser a microphone. `required` as above. */}
            {micBlocked && inAppBrowser && <BrowserHint variant="return" required />}

            {/* Where the wall was, once the plan read says it was paid for from
                here, and only over the button the line names. The sentence is
                /upload's, whose button carries the same words. */}
            {nowPaid && !error && transcript && !recording && (
              <p role="status" data-now-paid className="mb-4 text-sm font-medium" style={{ color: S.primary }}>
                {t("upload.nowPaidGenerate", {
                  plan: { pro: t("landing.pricing.proName"), max: t("landing.pricing.maxName") }[nowPaid],
                })}
              </p>
            )}
            {transcript && !recording && (
              <div className="flex gap-3">
                <button onClick={generateFromTranscript} disabled={generating || !canGenerate(transcript)}
                  className="btn-glow flex-1 text-sm disabled:opacity-60 px-5 py-2.5"
                  >
                  {generating ? (
                    <span className="flex items-center justify-center gap-2">
                      <span className="h-4 w-4 rounded-full border-2 animate-spin"
                        style={{ borderColor: S.primaryDark, borderTopColor: "transparent" }} />
                      {t("notes.generatingPack")}
                    </span>
                  ) : t("notes.generatePack")}
                </button>
                <button onClick={discard}
                  className="btn-ghost text-sm px-5 py-2.5"
                  >
                  {asking && confirmDiscard
                    ? t("notes.discardConfirm")
                    : <><Icon name="x" size={16} weight={2} /> {t("notes.clear")}</>}
                </button>
              </div>
            )}
          </>
        )}

        {/* Results — and the pack as it arrives, which is the same view */}
        {(hasResults || generating) && (
          <div>
            {/* What the sixty-to-a-hundred-and-fifty seconds used to be: one
                spinner on the Generate button. The same banner and the same
                four sentences /upload has shown since it learned to stream —
                the keys are already in all ten locales, and a second set of
                words for the same four states is a second set to keep true. */}
            {generating && (
              <div className="mb-8 flex items-center gap-3 rounded-xl px-4 py-3.5"
                style={{ background: "color-mix(in srgb, var(--primary) 10%, var(--bg))", border: `1px solid ${S.primary}` }}>
                <div className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-t-transparent"
                  style={{ borderColor: S.primary, borderTopColor: "transparent" }} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold" style={{ color: S.text }}>
                    {/* The latest kind to arrive, in the stream contract's
                        order (title, steps, cards, concepts). */}
                    {keyConcepts.length > 0
                      ? t("upload.streamConcepts")
                      : flashcards.length > 0
                        ? t("upload.streamCards")
                        : studyGuide.length > 0
                          ? t("upload.streamGuide")
                          : t("upload.streamReading")}
                  </p>
                  <p className="label tnum mt-0.5">
                    {t("upload.streamCounts", {
                      steps: studyGuide.length,
                      concepts: keyConcepts.length,
                      cards: flashcards.length,
                    })}
                  </p>
                </div>
              </div>
            )}
            {/* Above the title and the Save to library button, not below the
                pack: this is the sentence that explains why that button is
                there, and a student who has started reading the study guide
                has stopped looking at the top of the screen. */}
            {saveFailed && !generating && (
              <div className="mb-6 rounded-xl px-4 py-3"
                style={{ background: "color-mix(in srgb, #F87171 12%, var(--bg))", border: "1px solid #F87171" }}>
                <p role="alert" className="text-sm" style={{ color: "#F87171" }}>
                  {t("notes.notSaved")}
                </p>
              </div>
            )}

            {/* Cut-short notice. Amber and `status` for the same reason
                /upload's is: nothing failed, the pack below is real, it just
                isn't all of one. Same sentence, same rule — TRUNCATED_T is one
                line and this key already exists in all ten locales. */}
            {truncated && !generating && (
              <div className="mb-6 rounded-xl px-4 py-3"
                style={{ background: "color-mix(in srgb, #F59E0B 12%, var(--bg))", border: "1px solid #F59E0B" }}>
                <p role="status" className="text-sm" style={{ color: "#F59E0B" }}>
                  {t("upload.noticeTruncated")}
                </p>
              </div>
            )}

            {/* Beside the cut-short notice above and deliberately not merged
                with it. That one says the model stopped; this one says the
                connection did, and only one of them is somebody's fault. */}
            {cutOff && !generating && (
              <div className="mb-6 rounded-xl px-4 py-3"
                style={{ background: "color-mix(in srgb, #F59E0B 12%, var(--bg))", border: "1px solid #F59E0B" }}>
                <p role="status" className="text-sm" style={{ color: "#F59E0B" }}>
                  {t("notes.noticeCutOff")}
                </p>
                {/* The sentence above says the rest can be made again, and the
                    only Generate button on this screen is drawn inside
                    `{!hasResults && !generating && (`, so with half a pack up
                    there was nothing to make it with. The same single-flight
                    run the first press used, on the transcript still held.
                    Only once the half is in the library (`saved`): the run
                    clears the screen before it asks for anything, so on an
                    unsaved half it would erase the only copy and then might
                    be refused. That half has Save again in the row below. The
                    new run saves its own pack and the half stays where it is,
                    which is the student's to delete. */}
                {saved && canGenerate(transcript) && (
                  <button data-cutoff-retry onClick={generateFromTranscript}
                    className="mt-3 min-h-11 inline-flex items-center justify-center btn-ghost text-sm px-4 py-2">
                    {t("common.retry")}
                  </button>
                )}
              </div>
            )}

            {/* One line where the buttons leave the title 12rem, the buttons
                under the title where they do not. As a single row that could
                not wrap, the title and up to four buttons measured 480 px on a
                320 px screen, so the page scrolled sideways and "Start
                studying" sat past its right edge. The rule is the row's own
                width and not a screen breakpoint, because the column is 400 px
                at 768 (beside the sidebar) and 592 px at 640: stacked below
                `sm`, one row above it, left the title no width at all at 768.
                The buttons wrap among themselves and are 44 px tall, like the
                rest of the app. */}
            {!generating && (
            <div data-saved-row className="flex flex-wrap items-center justify-between gap-3 mb-6">
              <div className="min-w-0 grow basis-48">
                <h2 className="font-semibold font-display text-2xl wrap-anywhere">{title}</h2>
                {saved && (
                  <p className="text-sm mt-1" style={{ color: S.primary }}><Icon name="check" size={16} weight={2.25} /> {t("notes.savedToLibrary")}</p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {!saved && (
                  <button onClick={retrySave} disabled={savingPack}
                    className="min-h-11 inline-flex items-center justify-center btn-glow text-sm disabled:opacity-60 px-4 py-2"
                    >
                    {savingPack ? t("notes.saving") : t("notes.saveAgain")}
                  </button>
                )}
                {/* Straight into the cards first, the overview second — the
                    same pair app/upload/page.tsx offers after a pack is built,
                    and for the same reason: somebody who just watched this one
                    being written knows what is in it, and the thing they have
                    not done is rate a card. That rating is what starts the
                    schedule, and the schedule is the only thing the reminder
                    cron can see (lib/reminder-queue.ts). This screen was the
                    last of the three build flows still leading with the
                    overview. */}
                {packId && (
                  <Link href={`/pack/${packId}?study=1`}
                    className="min-h-11 inline-flex items-center justify-center btn-glow text-sm px-4 py-2"
                    >
                    {t("pack.startStudying")}
                  </Link>
                )}
                {packId && (
                  <Link href={`/pack/${packId}`}
                    className="min-h-11 inline-flex items-center justify-center btn-ghost text-sm px-4 py-2"
                    >
                    {t("notes.openPack")}
                  </Link>
                )}
                <button onClick={discard}
                  className="min-h-11 inline-flex items-center justify-center btn-ghost text-sm px-4 py-2"
                  >
                  {asking && confirmDiscard ? t("notes.discardConfirm") : t("notes.newRecording")}
                </button>
              </div>
            </div>
            )}

            {studyGuide.length > 0 && (
              <section className="mb-8">
                <h3 className="font-semibold mb-3 font-display text-lg">{t("notes.studyGuide")}</h3>
                <div className="rows" style={{ borderTop: `1px solid ${S.border}`, borderBottom: `1px solid ${S.border}` }}>
                  {studyGuide.map((step, i) => (
                    <div key={i} className="py-3">
                      <span className="label mono">{t("notes.step", { n: step.step })}</span>
                      <p className="font-medium mt-1" style={{ color: S.text }}><ModelProse text={step.heading} /></p>
                      <p className="mt-1 max-w-[var(--measure)] text-sm" style={{ color: S.prose }}><ModelProse text={step.content} /></p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {keyConcepts.length > 0 && (
              <section className="mb-8">
                <h3 className="font-semibold mb-3 font-display text-lg">{t("notes.keyConcepts")}</h3>
                <div className="rows" style={{ borderTop: `1px solid ${S.border}`, borderBottom: `1px solid ${S.border}` }}>
                  {keyConcepts.map((concept, i) => (
                    <div key={i} className="py-3">
                      <p className="font-medium" style={{ color: S.text }}><ModelProse text={concept.term} /></p>
                      <p className="mt-1 max-w-[var(--measure)] text-sm" style={{ color: S.prose }}><ModelProse text={concept.definition} /></p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {flashcards.length > 0 && (
              <section>
                <h3 className="font-semibold mb-3 font-display text-lg">{t("notes.flashcards", { count: flashcards.length })}</h3>
                <div className="rows" style={{ borderTop: `1px solid ${S.border}`, borderBottom: `1px solid ${S.border}` }}>
                  {flashcards.map((card, i) => (
                    <div key={i} className="py-3">
                      <p className="label mb-1">{t("pack.question")}</p>
                      <p className="max-w-[var(--measure)] text-sm font-medium" style={{ color: S.text }}><ModelProse text={card.question} /></p>
                      <p className="label mb-1 mt-3">{t("pack.answer")}</p>
                      <p className="max-w-[var(--measure)] text-sm" style={{ color: S.prose }}><ModelProse text={card.answer} /></p>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
