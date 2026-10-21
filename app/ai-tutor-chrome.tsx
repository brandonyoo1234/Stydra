"use client";

import { useState, useEffect, useRef, useCallback, type Ref } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { packIdFrom } from "@/lib/pack-id";
import { loadSupabase, loadAuthHeaders } from "@/lib/supabase-lazy";
import { sharedGetUser } from "@/lib/shared-user";
import { useNavPrefetch } from "@/lib/nav-prefetch";
import { S } from "@/lib/theme-tokens";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/app/language-provider";
import { speak as speakText, stopSpeaking as stopSpeakingFn } from "@/lib/speech";
import { freshRecognition, retireRecognition, useSpeechRecognitionSupported, type SpeechRecognitionLike } from "@/lib/speech-recognition";
import { speechLang } from "@/lib/i18n";
import { readApi, apiErrorMessage, apiTextOr } from "@/lib/api-response";
import { fetchWithDeadline, AI_REQUEST_DEADLINE_MS } from "@/lib/fetch-deadline";
import { useLeaveSignal } from "@/lib/leave-signal";
import { userMessage } from "@/lib/user-error";
import { coerceStoredPacks } from "@/lib/pack-shape";
import { readOwnedAndShared } from "@/lib/study-packs";
import { useSingleFlight } from "@/lib/single-flight";
import { isSessionOutage } from "@/lib/supabase-errors";
import { scrollBehavior } from "@/lib/reduced-motion";
import { isSubmitEnter } from "@/lib/keyboard";
import { recentHistory, type TutorMessage } from "@/lib/tutor-history";
import { forgetTutor, readTutor, saveTutor } from "@/lib/tutor-store";
import { tutorAnchor, retryableFailure, retryQuestion, withoutFailedTurn, questionTooLong, withoutWalls, liftsWall, TUTOR_QUESTION_MAX_CHARS } from "@/lib/tutor-turn";
import { isAiOutageCode, useAiDown } from "@/lib/use-ai-health";
import { AiDownNote } from "@/components/AiDownNote";
import { PartialAnswer } from "@/components/PartialAnswer";
import { tabStops, wrapTabStop } from "@/lib/use-fullscreen-dialog";
import { cardsFor, packsFor, turnQuery, TUTOR_CARDS_PER_PACK, TUTOR_PACKS } from "@/lib/card-context";
import { replyLines } from "@/lib/reply-lines";
import { railBand } from "@/lib/tutor-rail";
import { readAllowance, spendOne, type Allowance } from "@/lib/usage-month";
import { PLAN_CHAT_QUOTA } from "@/lib/plan";
import { isPaid } from "@/lib/paid-return";
import { usePlanRefresh } from "@/lib/use-plan-refresh";
import UsageMeter from "@/components/UsageMeter";
import { useBoardSpeech } from "@/lib/use-board-speech";
import { replyBoard, type ReplyBoard } from "@/lib/reply-board";
import { useMediaMatch } from "@/lib/media-match";
import { UpgradePrompt } from "@/components/UpgradePrompt";

// The whiteboard under a reply (w67). Only fetched once a reply carries one,
// so the tutor's own chunk does not grow by the renderer.
const TutorBoard = dynamic(() => import("@/components/TutorBoard"), { ssr: false });

/**
 * The AI tutor's chrome — the desktop sidebar, the mobile bottom sheet, and
 * the mic and voice behind both — in a module of its own.
 *
 * app/loading-wrapper.tsx mounts this behind one condition, `loggedIn`, which
 * every signed-out visitor fails: the landing page, /try, sign-up, and a good
 * share of the sessions the app sees. As part of that file it rode in the root
 * layout's bundle regardless, so every one of those pages downloaded and
 * parsed a feature it was never going to draw. Loaded through `next/dynamic`
 * instead, the chunk is fetched the first time somebody signs in.
 *
 * The condition used to be `loggedIn && plan !== "free"`, and that is what
 * `price-objector1` was: Pro was sold on a tutor no free account had ever seen
 * work. It is metered now — PLAN_CHAT_QUOTA in lib/plan.ts — so the free
 * account gets the tutor, and the upgrade is sold by the eleventh reply. The wrapper keeps its own state:
 * the props on `AITutorChrome` are the whole of what crosses the boundary —
 * two booleans it owns and the setters for them — and nothing in here is read
 * from outside.
 */

// ---------------------------------------------------------------------------
// Voice tutor hook — SpeechRecognition (mic in) + SpeechSynthesis (voice out)
// Both APIs are free, browser-native, zero cost.
//
// `lang` is the student's language as a BCP-47 tag. Both halves need it and
// both used to hardcode en-US: the mic transcribed a Sinhala question as
// English nonsense, and the reply came back in a Sinhala the English voice
// engine had no sounds for. Held in a ref so switching language mid-session
// doesn't change the identity of callbacks the whole tutor depends on.
// ---------------------------------------------------------------------------
function useSpeechTutor(onTranscript: (text: string) => void, lang: string) {
  const leaveSignal = useLeaveSignal();
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  // Whether this browser can transcribe at all. Firefox can't, nor can any
  // non-Safari browser on iOS, and the mic button beside the text box gave them
  // no sign of it: `startListening` found no recogniser and returned, so the
  // button didn't even change colour. Tapping it did nothing, twice did nothing,
  // and there was nothing on the screen to read.
  //
  // Through the hook rather than the plain check. This chrome never renders
  // on the server — app/loading-wrapper.tsx loads it with `ssr: false` — so
  // the hook's server snapshot goes unread here; the shape still earns its
  // place because `useSyncExternalStore` is how a render reads a browser
  // global without a `useState` + mount-effect's second render, and without
  // the set-state-in-effect rule that version trips. /voice-tutor and /notes
  // only ask inside callbacks, where the plain check is the right one.
  const canHear = useSpeechRecognitionSupported();
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const langRef = useRef(lang);
  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  /**
   * Unlike /voice-tutor and /notes, this tutor isn't unmounted by navigating
   * away — the shell doesn't remount between routes. It's unmounted by the two
   * things that take `AITutorChrome` off the tree: signing out flips
   * `loggedIn`, and a lapsed subscription flips `plan`. Neither reads like
   * leaving a page, which is why nothing here was ever tied to it, and why the
   * mic stayed open and the browser went on reading the last answer aloud to
   * whoever is at the machine now. On a shared library computer that is the
   * whole problem, in both directions at once.
   */
  useEffect(() => () => {
    retireRecognition(recognitionRef.current);
    recognitionRef.current = null;
    stopSpeakingFn();
  }, []);

  const startListening = useCallback(() => {
    // `freshRecognition` retires whatever is in the ref, and this is the
    // double-tap on the mic — what a student does when the first tap seems not
    // to have worked. A second recogniser started while the first is running
    // throws InvalidStateError, which is why the old one is stopped; detaching
    // it first is what stops the old one's `onend` landing after the new one
    // has set `listening`, and switching the indicator off over a live mic.
    const rec = freshRecognition(recognitionRef);
    if (!rec) return;
    rec.lang = langRef.current;
    rec.continuous = false;
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    // Guard: one spoken utterance must produce exactly ONE message, even if
    // the recognizer fires onresult more than once as it refines the text.
    let sent = false;
    rec.onresult = (e) => {
      if (sent) return;
      // Assemble the full final transcript across all segments.
      let finalText = "";
      for (let i = 0; i < e.results.length; i++) {
        if (e.results[i].isFinal) finalText += e.results[i][0].transcript;
      }
      finalText = finalText.trim();
      if (finalText) {
        sent = true;
        rec.stop();
        onTranscript(finalText);
      }
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    try {
      rec.start();
    } catch {
      // Mic busy or permission revoked mid-session. Nothing to recover, but
      // leaving `listening` true would show a live mic that isn't.
      setListening(false);
      return;
    }
    setListening(true);
  }, [onTranscript]);

  const stopListening = useCallback(() => {
    retireRecognition(recognitionRef.current);
    recognitionRef.current = null;
    setListening(false);
  }, []);

  const board = useBoardSpeech();
  const { abort: abortBoard, hold: holdBoard, start: startBoard } = board;
  /** Bumped by every reply spoken: a board still loading for an older one stays quiet. */
  const turnRef = useRef(0);

  const speak = useCallback((text: string) => {
    // A board still being read belongs to the reply before this one.
    turnRef.current++;
    abortBoard();
    speakText(text, {
      lang: langRef.current,
      // The reply is spoken after an await, so the tutor can be gone by the
      // time it arrives: sign out with a question in flight and the answer was
      // read out to the signed-out screen behind it. The unmount cleanup above
      // can't catch this one — it has already run by then — so the check
      // belongs where the sentence is about to be said. Once its own ref,
      // which was this bug found on one of the three screens that have it.
      signal: leaveSignal(),
      onStart: () => setSpeaking(true),
      onEnd: () => setSpeaking(false),
      onError: () => setSpeaking(false),
    }).then((outcome) => {
      // No voice for this language, or no synthesis at all: no callback will
      // ever fire, so anything that turned the indicator on has to turn it
      // back off here. "superseded" is excluded — a newer reply owns the
      // state now, and clearing it would blank an indicator it just set.
      if (outcome !== "ok" && outcome !== "superseded") setSpeaking(false);
    });
  }, [leaveSignal, abortBoard]);

  /**
   * A reply with a whiteboard is said a step at a time, the board drawing each
   * step while its sentence is spoken (lib/board-speech.ts). A board that does
   * not check out, or a first sentence that cannot be said at all, and the
   * reply is spoken the old way; the board then plays on its own clock.
   */
  const speakSteps = useCallback((owner: string, raw: unknown, reply: string) => {
    const turn = ++turnRef.current;
    abortBoard();
    void import("@/components/TutorBoard").then(({ readBoard }) => readBoard(raw), () => null).then((laid) => {
      if (turn !== turnRef.current) return;
      if (!laid) { speak(reply); return; }
      startBoard(owner, laid.steps, {
        speak: (say, o) => speakText(say, {
          lang: langRef.current,
          signal: leaveSignal(),
          onStart: () => { setSpeaking(true); o.onStart(); },
          onProgress: o.onProgress,
          onEnd: o.onEnd,
          onError: o.onError,
        }),
        onDone: () => setSpeaking(false),
        onFallback: () => speak(reply),
        onControl: (c) => { if (c === "pause") setSpeaking(false); },
      });
    });
  }, [leaveSignal, abortBoard, startBoard, speak]);

  const stopSpeaking = useCallback(() => {
    // The board keeps the step it is on; its play button picks up from there.
    holdBoard();
    stopSpeakingFn();
    setSpeaking(false);
  }, [holdBoard]);

  return { canHear, listening, speaking, startListening, stopListening, speak, speakSteps, stopSpeaking, boardSpeechFor: board.speechFor };
}

type Pack = { id: number; title: string; flashcards: { question: string; answer: string }[] };

/**
 * A turn as this screen holds it, which is one field wider than a turn as the
 * model receives it. `truncated` is a fact about the reply the tutor is showing
 * — the model ran out of room — and belongs to the bubble, not the
 * conversation: `recentHistory` picks `role` and `content` and nothing else, so
 * it never goes back up the wire, and `speak` is handed the reply alone, so the
 * note is never read aloud.
 */
type SidebarMessage = TutorMessage & {
  truncated?: true;
  /**
   * On a failed turn that asking again could fix, which is every failure but a
   * plan wall. Decided where the route's code is known and kept on the message,
   * because by the time the list draws it the response is gone. Like `failed`
   * it never goes up the wire: `recentHistory` drops the whole exchange.
   */
  retryable?: true;
} & ReplyBoard;

/**
 * A tutor reply, a line at a time.
 *
 * `clean` was this function's own two-line stripper, the same one the photo
 * solver had, and it deleted every asterisk in the reply rather than the ones
 * doing any marking — so a tutor asked to show a calculation answered
 * `F = m * a` and the bubble read `F = m  a`. See lib/markdown-inline.ts.
 *
 * Every line's words come through `proseLine` from that file: the same unwrap,
 * then backticks, a leading `> ` and the bold a Korean or Japanese particle
 * sits against, none of which a reply means the student to read.
 *
 * What each line is (a heading, a bullet, a line of a fenced code block) is
 * decided by `replyLines` in lib/reply-lines.ts, which /solve shares.
 */
/** The device's own monospace: code in a reply is not worth a font download. */
const CODE_FACE = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

function renderAssistantMessage(content: string) {
  return (
    <div className="space-y-1">
      {replyLines(content).map((line, j) => {
        switch (line.kind) {
          // A rule between two parts of a reply, a code fence, a lone quote
          // mark: none of them says anything.
          case "space":
            return <div key={j} className="h-1" />;
          // What a fenced block held, as written: its indentation kept, a
          // `# comment` a comment, and a long line broken inside the bubble.
          case "code":
            return <p key={j} dir="ltr" className="max-w-full text-[13px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]" style={{ color: S.text, fontFamily: CODE_FACE }}>{line.text}</p>;
          // `#### Check` was printed with its hashes: this knew one to three.
          // Anything deeper draws like the third.
          case "heading":
            return line.level === 1
              ? <p key={j} className="font-bold text-sm mt-1" style={{ color: S.primary }}>{line.text}</p>
              : line.level === 2
                ? <p key={j} className="font-semibold text-sm mt-2" style={{ color: S.accent }}>{line.text}</p>
                : <p key={j} className="font-semibold text-sm mt-1" style={{ color: S.text }}>{line.text}</p>;
          case "bullet":
            return <p key={j} className="text-sm pl-2" style={{ color: S.text }}>• {line.text}</p>;
          case "strong":
            return <p key={j} className="font-semibold text-sm mt-2" style={{ color: S.primary }}>{line.text}</p>;
          // A numbered step is drawn as the line it is, numeral and all.
          default:
            return <p key={j} className="text-sm leading-relaxed" style={{ color: S.text }}>{line.text}</p>;
        }
      })}
    </div>
  );
}

/**
 * The slice of the library this turn is sent with, narrowed here so the rest is
 * never uploaded. `/api/chat` narrows cards again to the same count, since the
 * route is reachable without this client, and refuses anything carrying more
 * packs than this returns.
 *
 * Packs first, then the cards inside the ones that survive: which pack the
 * question is about is a question about the whole pack, and it is only worth
 * asking which fifteen cards of a pack matter once the pack does. Every pack
 * used to be sent, all of them, on every turn — which is the bug in
 * `TUTOR_PACKS`, and separately meant a student with twenty packs paid for
 * three hundred cards of context to be read a question about one of them.
 *
 * `asked` is what this turn is about, and it is the whole point: this used to
 * take the first fifteen cards of each pack, so a question about anything a
 * deck teaches after card fifteen was answered without a single card that
 * could have answered it — the material never left the phone. It is the turn
 * rather than the message because a follow-up names nothing. See
 * lib/card-context.ts.
 */
function trimPacksForTutor(packs: Pack[], asked: string) {
  return packsFor(asked, packs, TUTOR_PACKS).map((p) => ({
    ...p,
    flashcards: cardsFor(asked, p.flashcards, TUTOR_CARDS_PER_PACK),
  }));
}

/**
 * Everything the AI tutor does that isn't layout.
 *
 * There are two tutors on screen — a desktop sidebar and a mobile bottom sheet —
 * and their markup genuinely differs (sizes, sheet chrome, a close button). The
 * logic behind them never did, so it was copied, and then it drifted: the
 * sidebar checked the caller's plan before loading their packs, the sheet
 * didn't. Both are mounted behind the same `plan !== "free"` gate in
 * LoadingWrapper, so nothing shipped wrong — but that is one render condition
 * away from mattering, and a second copy of a fetch, a request body and an
 * error path is where the next drift comes from.
 *
 * One implementation, and the gating rule lives in exactly one place.
 */
function useAITutor() {
  const leaveSignal = useLeaveSignal();
  // The greeting is rendered, not stored: dictionaries load asynchronously, so a
  // translated string captured in a useState initializer would freeze in English.
  const [messages, setMessages] = useState<SidebarMessage[]>([]);
  const [input, setInputText] = useState("");
  // The length of a question that was stopped for its size, or null. Drawn
  // above the box by TooLongNote and gone at the next change to the box, which
  // is the student doing what it asked.
  const [tooLong, setTooLong] = useState<number | null>(null);
  const setInput = useCallback((value: string) => {
    setTooLong(null);
    setInputText(value);
  }, []);
  // Whether the phone sheet is open, kept by the sheet itself. Read when a
  // reply lands, which can be seconds after the student closed it.
  const sheetOpenRef = useRef(false);
  const [loading, setLoading] = useState(false);
  // The route's code for the turn that last failed, or null: a turn that
  // answered, one in flight, or a failure with no code (a dropped connection,
  // a deadline). Read by `aiDown` below and by nothing else.
  const [failCode, setFailCode] = useState<string | null>(null);
  const [packs, setPacks] = useState<Pack[]>([]);
  // A tutor that can't reach your material still answers, fluently, from
  // general knowledge — and the subtitle below said "Ask me anything", which
  // is exactly what it says when a student genuinely has no packs. So the one
  // feature Pro is sold on could be silently absent and look normal.
  const [packsFailed, setPacksFailed] = useState(false);
  // Bumped by the retry in the header. The loader stays inside the effect so
  // this can be a plain dependency.
  const [packsKey, setPacksKey] = useState(0);
  // What is left of this month's free tutor replies, and who to put on the
  // checkout when they run out.
  const [usage, setUsage] = useState<Allowance | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  /**
   * The conversation this tab was having before it was reloaded, exactly as it
   * was put back, or null when nothing was.
   *
   * `messages` above was the only place a conversation lived, so a refresh or a
   * phone that dropped the tab brought back an empty tutor and sent the next
   * question up with no history. It is kept per account in lib/tutor-store.ts
   * and put back here once the account is known.
   *
   * Kept as the array itself because "is what is on screen the restore,
   * untouched?" is then one comparison, and two things ask it: the write below
   * (a restore is not a turn, and writing it back would restart its twelve
   * hours on every reload) and the rail's scroll (see AISidebar). Nothing reads
   * a restored reply aloud, because `speak` is called from a turn and from
   * nowhere else. The first thing the student sends makes a new array and both
   * are back to what they were.
   */
  const [restored, setRestored] = useState<SidebarMessage[] | null>(null);
  // The wall turn Try again was put under when the plan landed (see
  // usePlanRefresh below), or null. Held as the turn itself, so the write below
  // can tell that one retryable failure from a dropped connection: it is still
  // the sentence that says to upgrade, and it is not kept for a reload.
  const [liftedWall, setLiftedWall] = useState<SidebarMessage | null>(null);
  // The account the store has been read for. Two reads below learn who is
  // signed in, whichever lands first, and the store is read once per account.
  const [seededFor, setSeededFor] = useState<string | null>(null);
  // Put the kept conversation back, in the render the account is first known
  // in. State adjusted while rendering and not an effect on `userId`: React
  // runs this render again before it draws anything, so the id and the
  // conversation reach the screen together and the greeting is never drawn in
  // between. This component is never rendered on the server (see above), so
  // there is always a store to read.
  if (userId && seededFor !== userId) {
    setSeededFor(userId);
    // Keyed by the account, so another account's thread in this tab is not
    // read at all, and one past its twelve hours comes back as nothing.
    const kept = readTutor(userId);
    // Only into an empty transcript. The account is known a round trip after
    // the tutor can be typed into, and a question already asked is the
    // conversation: the kept one must not land on top of it.
    //
    // A restored failed turn keeps its `retryable` mark, and Try again under it
    // works: `retryQuestion` below reads the question off the transcript and
    // nothing else. What is not restored is `failCode`, so the "this is on our
    // side" note is not drawn under a failure from before the reload, which
    // may well be over.
    if (kept.length > 0 && messages.length === 0) {
      setRestored(kept);
      setMessages(kept);
    }
  }
  useEffect(() => {
    // After each settled turn, and never during one: while `loading` the last
    // thing on the transcript is a question with no answer, and the tab that
    // goes away then should come back to the last whole exchange.
    if (loading || !userId) return;
    // Not the greeting, and not the restore handed straight back.
    if (messages.length === 0 || messages === restored) return;
    // Never an exchange that ended at a plan wall, however many there were:
    // the reload that follows checkout opened on the refused question under
    // "upgrade to Pro", for a student who just had. See `withoutWalls`.
    const kept = withoutWalls(messages, liftedWall);
    // The wall was the whole conversation. `saveTutor` leaves the store alone
    // when handed no exchange, and what is in it can be this same question's
    // first failure, written before the retry that met the wall.
    if (kept.length === 0) forgetTutor(userId);
    else saveTutor(userId, kept);
  }, [messages, loading, userId, restored, liftedWall]);
  /**
   * The read itself, not the state it lands in.
   *
   * `packs` above is for the header — a count, and only once it has arrived.
   * A turn cannot be built from it, because the tutor is typeable from the
   * moment the splash clears and this read is three round trips deep: a
   * dynamic import, `getUser`, the plan, then the packs. On mobile data that
   * is seconds, and a question asked inside them went out with `packs` still
   * at its initial `[]`.
   *
   * Which is #101 reached from the third side. Not "the read failed" and not
   * "the wrong cards", but "the read hasn't finished" — and all three sound
   * the same from the student's chair, because the tutor answers fluently
   * from general knowledge either way and the header stays on its grey line.
   * A ref rather than state because nothing renders it and awaiting a promise
   * that has already settled costs nothing.
   */
  const packsRef = useRef<Promise<Pack[]> | null>(null);
  /**
   * Whether anybody has asked for the library yet.
   *
   * The read below used to start the moment this chrome mounted, which is every
   * signed-in screen: the session, the plan, this month's count, and then every
   * card of every pack the student owns — measured at 69 KB for ten packs of
   * thirty cards — on a phone where the tutor is a closed sheet most students
   * never open on that visit. It ran after paint, so nothing on screen waited
   * for it; it was mobile data and a database round trip spent on a panel
   * nobody was looking at.
   *
   * The library is what waits, and only the library. The plan and this month's
   * count are two small requests, and they decide what the sheet is the moment
   * it opens — a meter above the composer, or at the quota a wall where the
   * composer was — so they are still read with the page (the effect below this
   * one's). Left to wait with the packs, the sheet opened without them and the
   * meter landed a moment later under a thumb already on its way to a chip.
   * `warmPacks` is the one way to ask for the library, it is idempotent, and
   * it is called by the tutor coming on screen (see `AITutorChrome`), by a
   * press or focus on the control that opens it, and by a turn that somehow
   * got here first.
   */
  const [wanted, setWanted] = useState(false);
  const warmPacks = useCallback(() => setWanted(true), []);
  /**
   * Turns waiting for a read that has not started yet.
   *
   * `packsRef` is null until the effect below has run, and a turn sent in that
   * gap must not go out with no library — that is the answer-without-the-
   * material failure the ref exists to prevent, reached from a new side. The
   * turn asks for the read and is handed the promise the moment it exists.
   */
  const awaitedRef = useRef<((load: Promise<Pack[]>) => void)[]>([]);
  const { locale, t } = useI18n();

  /**
   * The pack the student is looking at, if they are looking at one.
   *
   * This panel follows them around the whole app and sends their library, so
   * unlike /voice-tutor it has no "chosen pack" — but /pack/[id] is a screen
   * about exactly one, and a question typed in here from there is nearly
   * always about it. The id lets `/api/chat` ground the answer in the document
   * that pack was built from; off a pack screen it is null and the tutor is
   * the one it has always been. The path is the whole state, so it is derived
   * at the send rather than stored.
   */
  const pathname = usePathname();
  const onPackId = packIdFrom(/^\/pack\/([^/]+)/.exec(pathname ?? "")?.[1] ?? "");

  /**
   * One send at a time — see lib/single-flight.ts. `loading` is state, so
   * pressing send twice quickly asks the same question twice; both replies
   * then land in the transcript, and the second was answered without the first
   * in its history, so it can contradict it.
   *
   * It also replaces the ref this used to need. The speech hook keeps whatever
   * callback it was handed on the first render, so passing the raw handler
   * froze that render's closure — a spoken question went out with `packs`
   * still empty and `loading` still false, which is why voice answers never
   * knew about the student's material. `useSingleFlight` returns one stable
   * callback that always calls the newest closure, which is both halves of
   * that problem at once.
   */
  const sendMessageText = useSingleFlight(runSendMessageText);

  const speech = useSpeechTutor(sendMessageText, speechLang(locale));
  const { speak, speakSteps } = speech;

  useEffect(() => {
    // What the closed tutor already has to know: who is asking, and how many
    // of this month's replies are left. Read with the page so that the sheet
    // opens at the height it will keep — see `wanted`. A session that could
    // not be read is the library read's to report, when there is one; here it
    // is a meter that draws nothing, which is what a paid plan looks like.
    let alive = true;
    async function loadAllowance() {
      const supabase = await loadSupabase();
      // Shared with the page and with the library read below: one answer.
      const { data: userData } = await sharedGetUser(supabase);
      if (!alive || !userData.user) return;
      setUserId(userData.user.id);
      setUserEmail(userData.user.email ?? null);
      // This month's tutor replies, drawn before the first one is spent. Null
      // on every paid plan and on a read that didn't come back, and both draw
      // nothing — see lib/usage-month.ts.
      const { allowance, error: usageError } =
        await readAllowance(supabase, userData.user.id, "chat", PLAN_CHAT_QUOTA);
      if (!alive) return;
      if (usageError) console.error("[tutor] couldn't read this month's replies:", usageError);
      setUsage(allowance);
    }
    loadAllowance().catch((e) => console.error("[tutor] couldn't read this month's replies:", e));
    return () => { alive = false; };
  }, []);

  // The wall under the meter sells Pro, and the meter is only ever read on
  // mount and on the next send. A student who bought from that wall came back
  // to it, still selling, over a box they could no longer type past without
  // sending something first. Only the free plan has a count here
  // (PLAN_CHAT_QUOTA), so a count on screen is the free plan, and any paid
  // plan landing takes the count and its wall away.
  //
  // The refused question is still the last thing on the transcript, over the
  // wall's sentence. A wall is not retryable, so the buyer had no Try again
  // and typed the question a second time. Only for a turn the plan refused
  // (`failCode`): a text the route would not read is refused on any plan.
  //
  // And only when the count was on screen, which is this read being the
  // purchase. A Pro or Max account has no count, so the hook is told no plan
  // and reports "pro" again on every stale tab return; that account's wall is
  // the fair use month, which a second ask meets again (`liftsWall`).
  usePlanRefresh(userId, usage ? "free" : null, (next) => {
    if (!isPaid(next)) return;
    setUsage(null);
    const open = liftsWall({ meterShown: usage !== null, code: failCode, turns: messages });
    if (open === messages) return;
    setLiftedWall(open[open.length - 1]);
    setMessages([...open]);
  });

  useEffect(() => {
    // Retry starts a second load without cancelling the first, so the attempt
    // the student gave up on can land afterwards and write its own failure over
    // a screen that has already loaded. Nothing this run read reaches the
    // screen once the run has been replaced. See tests/stale-effect.test.ts.
    // Closed, and never opened: the library is not read. See `wanted`.
    if (!wanted) return;
    let alive = true;
    async function loadPacks(): Promise<Pack[]> {
      const supabase = await loadSupabase();
      // Shared, not asked again: on /pack/<id> the page asks the same question
      // with the same token in the same commit, and a second round trip was on
      // the wait for the first card. See lib/shared-user.ts.
      const { data: userData, error: userError } = await sharedGetUser(supabase);
      if (!alive) return [];
      // Signed out means no tutor at all, and the gate has already sent them
      // to /auth. A session read that *failed* is the failure #101 was about:
      // the tutor came up with an empty pack list and answered anyway, knowing
      // none of the student's material and saying nothing about it.
      if (!userData.user) {
        if (isSessionOutage(userError)) {
          console.error("[tutor] couldn't read the session:", userError);
          setPacksFailed(true);
        }
        return [];
      }
      setUserId(userData.user.id);
      setUserEmail(userData.user.email ?? null);
      // The plan and this month's replies are not read here: the effect above
      // read them with the page, and a second copy would be a second request.
      //
      // Where a `readPlan(...) === "free"` early return used to be: a free
      // account got an empty library, so the tutor answered fluently from
      // general knowledge and knew none of their material. That was belt and
      // braces for a mount gate that refused free accounts outright. The gate
      // is gone, and a tutor that has not read your packs is the version of
      // this feature that sells nothing.
      // Owned and shared, and for the same reason /voice-tutor's menu is: the
      // packs this student studies include the ones a study group shared, and
      // a tutor that has never heard of the pack they are being asked about is
      // the failure this whole read exists to prevent. See lib/study-packs.ts.
      //
      // Ordered because the order is now load-bearing. Every pack used to be
      // sent, so which one came back first decided nothing; `trimPacksForTutor`
      // keeps twelve, and on a turn with no term in common with any pack it
      // keeps the first twelve — which without this is whatever order the
      // database felt like. Newest first, the same order /voice-tutor lists
      // them in, so "the packs I'm working on" is what an unrankable turn gets;
      // `created_at` is selected because that is what sorts them.
      // Paged, because `packsFor` chooses twelve out of this list and
      // PostgREST stops at 1000 rows without saying so: past that the tutor
      // would be picking from a library the student doesn't have.
      const { rows, complete, error } = await readOwnedAndShared<
        { id: number; title: string; created_at: string; flashcards: unknown }
      >(supabase, userData.user.id, (scope) => {
        const q = supabase.from("packs").select("id, title, created_at, flashcards");
        return "ids" in scope ? q.in("id", scope.ids) : q.eq("user_id", scope.userId);
      });
      if (!alive) return [];
      // supabase-js reports a failed read in `error` rather than by throwing,
      // so this used to leave `packs` empty and say nothing at all. A partial
      // page is the same silence with some of the library in it.
      if (error || !complete) {
        console.error("[tutor] couldn't load the packs:", error ?? "incomplete");
        setPacksFailed(true);
        return [];
      }
      const loaded = coerceStoredPacks(rows);
      setPacksFailed(false);
      setPacks(loaded);
      return loaded;
    }
    // Nothing used to be waiting on the far end of this promise, so a throw
    // anywhere inside left the screen on its spinner with no message and
    // nothing to press. See tests/loader-crash.test.ts.
    const load = loadPacks();
    packsRef.current = load;
    for (const hand of awaitedRef.current.splice(0)) hand(load);
    load.catch((e) => {
      console.error("[tutor] couldn't load the packs:", e);
      if (!alive) return;
      setPacksFailed(true);
    });
    return () => { alive = false; };
  }, [packsKey, wanted]);

  /**
   * The library for a turn: the read in flight, or the one this starts.
   *
   * Resolving with the load adopts it, so a turn sent before the read began
   * waits exactly as long as one sent a moment after it.
   */
  function libraryRead(): Promise<Pack[]> {
    if (packsRef.current) return packsRef.current;
    warmPacks();
    return new Promise<Pack[]>((resolve) => { awaitedRef.current.push(resolve); });
  }

  /**
   * `retry` is Try again under a failed turn: the same question, sent as if for
   * the first time. The failed exchange comes off the transcript as the
   * question goes back on, so it ends question then answer with one question
   * bubble, and the box is left alone because whatever the student has typed
   * since is not what is being sent.
   */
  async function runSendMessageText(text: string, retry = false) {
    if (!text.trim() || loading) return;
    // A new turn, so whatever the last one failed with is no longer the
    // failure on screen.
    setFailCode(null);
    // Longer than the route reads. Stopped here, before the box is emptied and
    // before anything is sent: the route's answer is a 413 drawn as a sentence
    // about splitting an upload, under a box that no longer holds the text.
    const over = questionTooLong(text);
    setTooLong(over);
    if (over !== null) return;
    // Captured before the optimistic append below, so the turn being sent isn't
    // duplicated into its own history. A failed exchange is never in it, so a
    // retry sends the history its first attempt did.
    const history = recentHistory(messages);
    if (!retry) setInput("");
    setMessages((prev) => [...(retry ? withoutFailedTurn(prev) : prev), { role: "user", content: text }]);
    setLoading(true);
    // try/finally is load-bearing: this function guards on `loading`, so if a
    // network failure throws past setLoading(false) the tutor is stuck
    // "thinking" and refuses every further message until the page is reloaded.
    // Falling back to a reply also stops an empty assistant bubble appearing
    // when the response carries an error instead of a reply (a 429, say).
    let reply = "";
    let truncated = false;
    // Ours until the model's own words replace it. Every way out of this block
    // that isn't an answer is a sentence this app wrote — a timeout, a rate
    // limit, a dropped connection — and it goes in the transcript so the tutor
    // doesn't just go quiet. What it must not do is come back on the next turn
    // as something the tutor said. See lib/tutor-history.ts.
    let failed = true;
    // Whether Try again is worth drawing under it. A throw never reaches the
    // line that could say otherwise: a dropped connection and a deadline are
    // the failures a second press fixes most often.
    let retryable = true;
    let board: ReplyBoard = {};
    try {
      // The library as the read left it. See `packsRef`: reading `packs` here
      // sends whatever had arrived by the time the student pressed send,
      // which for the first question of a session is nothing at all.
      //
      // A rejection is the effect's to report — it has its own handler and has
      // already put the retry link in the header — so here it is one more
      // library that isn't there, which is the case below this one.
      const library = await libraryRead().catch(() => [] as Pack[]);
      // Re-read at the press, not only at mount: a reply spent on the phone,
      // in /voice-tutor, or before the UTC month turned over under a tab left
      // open all happened outside what this sidebar knows. Left stale, the
      // meter promises replies on the same screen as the refusal that says
      // there are none. A courtesy, not the enforcement — enforceChatQuota has
      // the service role and the last word.
      if (userId) {
        const supabase = await loadSupabase();
        const { allowance, error: usageError } = await readAllowance(supabase, userId, "chat", PLAN_CHAT_QUOTA);
        setUsage(allowance);
        if (usageError) console.error("[tutor] couldn't count this month's replies:", usageError);
      }
      const res = await fetchWithDeadline("/api/chat", {
        method: "POST",
        signal: leaveSignal(),
        headers: { "Content-Type": "application/json", ...(await loadAuthHeaders()) },
        // Only send what the route actually puts in the prompt: it uses 15
        // cards per pack. Shipping the user's entire library on every single
        // turn was hundreds of KB of upload and input tokens per message, all
        // of which the server then threw away.
        body: JSON.stringify({ message: text, packs: trimPacksForTutor(library, turnQuery(text, history)), history, language: locale, board: true, ...(onPackId !== null && { packId: onPackId }) }),
      }, { ms: AI_REQUEST_DEADLINE_MS, message: t("common.timedOut") });
      // The route counts a turn the moment it accepts it, so from here the
      // meter is one behind until something tells it. A refusal was never
      // counted — the quota is checked before the usage row is written.
      if (res.ok) setUsage(spendOne);
      const r = await readApi<{ reply?: string; truncated?: boolean; board?: unknown; boardLocked?: boolean; boardSteps?: number }>(res);
      const answer = r.ok ? apiTextOr(r.data.reply, "") : "";
      failed = !answer;
      retryable = r.ok || retryableFailure(r.code);
      // On the message in memory only: `recentHistory` and lib/tutor-store.ts
      // keep `role` and `content` and drop it.
      if (r.ok && answer) board = replyBoard(r.data);
      if (!r.ok) setFailCode(r.code ?? null);
      reply = answer || (r.ok ? t("tutor.failed") : apiErrorMessage(r, t, "tutor.failed"));
      // Only when there is a reply to be short of: an error message in the
      // bubble is a whole message, whatever the response that carried it said.
      truncated = (r.ok && r.data.truncated) || false;
    } catch (err) {
      // Was a bare `catch`, so a request that never came back read the same as
      // one the model refused. The deadline is what makes them worth telling
      // apart: only one of them is worth checking a connection over.
      console.error("[tutor] the answer never arrived:", err);
      reply = userMessage(err, t("tutor.failed"));
    } finally {
      setLoading(false);
    }
    setMessages((prev) => [...prev, {
      role: "assistant",
      content: reply,
      ...(truncated && { truncated: true as const }),
      ...(failed && { failed: true as const }),
      ...(failed && retryable && { retryable: true as const }),
      ...board,
    }]);
    // The tutor's own words and nothing else. A failed turn's bubble is a
    // sentence this app wrote: a dropped connection, an outage, and for a free
    // account the month's wall with its offer to upgrade, which a phone with
    // the volume up read out to the room.
    //
    // And only to a tutor that is on the screen. Below the rail's width that
    // is the open sheet: a question sent and the sheet closed during the wait
    // is an answer that would start aloud with no "stop" anywhere to press.
    const shown = sheetOpenRef.current || window.matchMedia(RAIL_MEDIA).matches;
    // A board is read a step at a time; a locked one is drawn at its first
    // step and the reply is said whole, like a reply without one.
    if (!failed && shown && board.boardId && !board.boardLocked) {
      speakSteps(board.boardId, board.board, reply);
      return;
    }
    if (!failed && shown) speak(reply);
  }

  /**
   * Try again, under a failed turn. Through the same single flight as Send, so
   * a double press asks once: the second finds the first still running.
   */
  const retryText = retryQuestion(messages);
  /**
   * "This is on our side", under a turn the model's outage failed.
   *
   * The bubble above it says "Couldn't reach the AI just now. Try again in a
   * moment.", which reads as the student's connection and asks for presses
   * that cannot work. Asked only once such a turn is the last thing on the
   * transcript, so a conversation that never fails never causes the request,
   * and said only when /api/health/ai itself answers "down": a quota wall has
   * its own code, and a dropped connection has none.
   */
  const lastTurn = messages[messages.length - 1];
  const aiDown = useAiDown(isAiOutageCode(failCode) && lastTurn?.role === "assistant" && lastTurn.failed === true);
  function retryLast() {
    if (retryText === null || loading) return;
    sendMessageText(retryText, true);
  }

  function sendMessage() {
    sendMessageText(input.trim());
  }

  const retryPacks = useCallback(() => setPacksKey((k) => k + 1), []);

  return { ...speech, messages, input, setInput, tooLong, sheetOpenRef, loading, packs, packsFailed, retryPacks, warmPacks, sendMessage, canRetry: retryText !== null, retryLast, aiDown, usage, userId, userEmail, restored, t };
}

/** Everything the two tutor surfaces below read. One state, two renderings. */
export type AITutor = ReturnType<typeof useAITutor>;

/**
 * Keep one tutor surface scrolled to the newest message.
 *
 * Belongs to the surface rather than to the shared state, because both surfaces
 * are mounted at once — each hidden at the other's breakpoint. One ref handed to
 * two rendered `<div ref={…} />`s ends up pointing at whichever mounted last, so
 * the visible list would be the one that stopped following the conversation.
 *
 * `active` is "this surface is the one on screen". The check on `getClientRects`
 * is the same idea for the surface that is `display:none` at this width: an
 * element with no layout box can't be scrolled to, and asking is pointless.
 *
 * An empty transcript is not followed at all. The rail is on screen from the
 * first paint of every signed-in page on a laptop, so this effect ran on load,
 * with only the greeting drawn, and Chrome starts the next Tab from whatever
 * `scrollIntoView` last scrolled to: the first Tab of every signed-in screen
 * landed on the tutor's "Quiz me" chip, and "Skip to content" was the seventh
 * stop. The test is the transcript and not a "first run" flag, because the
 * effect runs again for a new array or a reopened surface, and what makes a
 * scroll the student's own is that they have sent something. By then focus is
 * in the composer, and a Tab starts from there.
 */
function useScrollAnchor(dep: readonly SidebarMessage[], active: boolean) {
  const bottomRef = useRef<HTMLDivElement>(null);
  const replyRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // An answer that has just landed is read from its first line; everything
    // else, the student's own message and the dots under it, is followed to
    // the end. See lib/tutor-turn.ts. `replyRef` is on the last row only while
    // that row is the tutor's, so a stale one can't be scrolled to.
    const reply = tutorAnchor(dep) === "reply" ? replyRef.current : null;
    const el = reply ?? bottomRef.current;
    if (dep.length === 0) return;
    if (!active || !el || el.getClientRects().length === 0) return;
    el.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
  }, [dep, active]);
  return { bottomRef, replyRef };
}

/**
 * The tutor, loaded once and shown twice.
 *
 * The sidebar and the sheet used to call useAITutor() each. Both are mounted
 * together — LoadingWrapper renders them under one condition, and CSS decides
 * which is visible — so every hard load of every signed-in screen on a paid plan
 * ran the loader twice: two getUser calls, two plan reads, and two reads of
 * `packs` with the `flashcards` column, which is the full text of the student's
 * whole library. Downloaded twice, to send fifteen cards a pack.
 *
 * Two states is also two conversations. A question asked in the sheet was not in
 * the sidebar, so crossing the md breakpoint — a rotated tablet, a resized
 * window — showed an empty tutor and looked like the thread had been erased.
 */
/** Where the rail is drawn: Tailwind's `md`, the breakpoint its `hidden md:flex` reads. */
const RAIL_MEDIA = "(min-width: 48rem)";
/**
 * Is the rail the tutor on screen? Both lists hold every message, and CSS hides
 * one; a board is mounted only in the list that shows (the rail when this is
 * true, the sheet when false), so a reply's board is drawn and driven once.
 */
const useRailWide = () => useMediaMatch(RAIL_MEDIA);
/** What app/signed-in-home.tsx dispatches and app/loading-wrapper.tsx opens the sheet on. */
const OPEN_TUTOR_EVENT = "open-ai-tutor";

export default function AITutorChrome({
  collapsed, setCollapsed, sheetOpen, onCloseSheet,
}: {
  collapsed: boolean;
  setCollapsed: (v: boolean) => void;
  sheetOpen: boolean;
  onCloseSheet: () => void;
}) {
  const tutor = useAITutor();
  const { warmPacks } = tutor;
  // The library is read when the tutor comes on screen, and not before. On a
  // phone that is the sheet opening. At the rail's width it is the rail being
  // expanded, which is how a desktop page starts — the rail's header counts the
  // packs and its meter counts the replies, so there the read is on screen from
  // the first paint and still runs with it. A window dragged wider, or a tablet
  // turned, brings the rail on screen later, and that is an open too.
  useEffect(() => {
    if (sheetOpen) { warmPacks(); return; }
    if (collapsed) return;
    const wide = window.matchMedia(RAIL_MEDIA);
    if (wide.matches) { warmPacks(); return; }
    wide.addEventListener?.("change", warmPacks);
    return () => wide.removeEventListener?.("change", warmPacks);
  }, [collapsed, sheetOpen, warmPacks]);
  // The home card opens the tutor by event (app/signed-in-home.tsx), and the
  // shell turns that into `sheetOpen` a render later. Heard here as well, so
  // the read starts with the press, and anything else that opens the tutor
  // this way counts as an open without having to know about the library.
  useEffect(() => {
    window.addEventListener(OPEN_TUTOR_EVENT, warmPacks);
    return () => window.removeEventListener(OPEN_TUTOR_EVENT, warmPacks);
  }, [warmPacks]);
  return (
    <>
      <AISidebar tutor={tutor} collapsed={collapsed} setCollapsed={setCollapsed} />
      <MobileAISheet tutor={tutor} open={sheetOpen} onClose={onCloseSheet} />
    </>
  );
}

/** Desktop right sidebar (hidden on mobile) */
/**
 * This month's tutor replies, and the offer once they are gone.
 *
 * One component for both surfaces — the desktop sidebar and the mobile sheet
 * draw the same tutor and must not disagree about how much of it is left. It
 * is also literally one `<UsageMeter>`: tests/quota-visible.test.ts reads the
 * `used={…}` attribute to find which state a screen's meter is drawn from, and
 * two copies would be two answers to that question.
 *
 * Draws nothing on a paid plan (`usage` is null once the quota is infinite)
 * and nothing on a read that failed, which is the same rule every other meter
 * in the app follows: a reassuring wrong number is worse than none.
 *
 * `offer` is whether the offer is drawn here, under the meter. The rail has
 * the height for that. The sheet does not: see TutorOffer.
 */
function TutorMeter({ usage, userId, email, offer = true }: {
  usage: Allowance | null;
  userId: string | null;
  email: string | null;
  offer?: boolean;
}) {
  const { t } = useI18n();
  if (!usage) return null;
  return (
    <div className="mb-2 px-1">
      <UsageMeter used={usage.used} quota={usage.quota} label={t("tutor.repliesMeter")} />
      {offer && <TutorOffer usage={usage} userId={userId} email={email} className="mt-2" announced />}
    </div>
  );
}

/**
 * The offer a free student is shown once this month's replies are gone.
 *
 * Amber and not red: nothing has gone wrong, and the conversation that used
 * the ten replies up is still on the screen above it. This is the one moment
 * in the funnel where the price is quoted to somebody who has just watched the
 * thing work.
 *
 * Its own component because the phone sheet draws it somewhere else. Under the
 * meter it is part of the composer, which never shrinks, and the block is 330
 * px tall in Korean and 444 in Sinhala inside a sheet that is 398 px on a
 * 320x568 phone: the transcript was left 24 px, the sheet's own box scrolled
 * to keep the composer in view, and its header went off the top with the only
 * close button on it. In the sheet it is the last thing in the transcript, so
 * it scrolls with the conversation it ends and the header stays where it is.
 *
 * `announced` gives the sentence `role="status"`. The transcript is already a
 * live region, and a status inside a log is read twice, so the sheet leaves
 * it off.
 */
function TutorOffer({ usage, userId, email, className, announced = false, ref }: {
  usage: Allowance | null;
  userId: string | null;
  email: string | null;
  className?: string;
  announced?: boolean;
  /** The block itself, for the sheet that opens on it. */
  ref?: Ref<HTMLDivElement>;
}) {
  const { t } = useI18n();
  if (!usage) return null;
  return usage.used >= usage.quota ? (
    <div ref={ref} data-tutor-offer className={`rounded-lg p-3${className ? ` ${className}` : ""}`} style={{ background: "color-mix(in srgb, #F59E0B 10%, var(--bg))", border: "1px solid color-mix(in srgb, #F59E0B 35%, var(--bg))" }}>
      <p role={announced ? "status" : undefined} className="text-xs leading-relaxed" style={{ color: "#F59E0B" }}>
        {t("errors.quotaChatFree", { quota: usage.quota })}
      </p>
      <UpgradePrompt kind="free" userId={userId} email={email} />
    </div>
  ) : null;
}

/**
 * "That question is 4,600 characters and the tutor reads up to 4,000", above
 * the box that still holds it.
 *
 * The region is mounted whether or not it has anything in it, for the reason
 * the packs line in the header is: a live region inserted with its text
 * already inside is announced inconsistently. Empty, it has no box at all.
 */
function TooLongNote({ tutor }: { tutor: AITutor }) {
  const { tooLong, t } = tutor;
  return (
    <div role="status" aria-atomic="true">
      {tooLong !== null && (
        <p data-tutor-too-long className="mb-2 px-1 text-xs leading-snug [overflow-wrap:anywhere]" style={{ color: S.text }}>
          {t("tutor.tooLong", { size: tooLong, limit: TUTOR_QUESTION_MAX_CHARS })}
        </p>
      )}
    </div>
  );
}

// Exported for tests/tutor-mic-prefetch, which renders it to read the mic's
// `prefetch` off the element it draws; AITutorChrome is its only caller.
export function AISidebar({ tutor, collapsed, setCollapsed }: {
  tutor: AITutor;
  collapsed: boolean;
  setCollapsed: (v: boolean) => void;
}) {
  const {
    messages, input, setInput, loading, packs, packsFailed, retryPacks, sendMessage, canRetry, retryLast, aiDown, restored, t,
    canHear, listening, speaking, startListening, stopListening, stopSpeaking, boardSpeechFor,
  } = tutor;
  const railWide = useRailWide();
  // Collapsed, the list isn't rendered at all, so there is nothing to follow.
  //
  // And a conversation put back after a reload is not followed either. The rail
  // is on screen from the first paint, the student has sent nothing in this
  // page, and `scrollIntoView` is what moved the first Tab of every signed-in
  // screen into the tutor (see useScrollAnchor). The sheet needs no such rule:
  // it is closed after a reload, and opening it is the student's own act.
  const { bottomRef, replyRef } = useScrollAnchor(messages, !collapsed && messages !== restored);
  useEffect(() => {
    // Where the restored conversation is left instead: on the first line of its
    // last reply, which is where it was when that reply landed. Done by moving
    // the list and only the list, so the page does not scroll, focus stays
    // where it was, and the next Tab still starts from the top of the page.
    //
    // `replyRef` alone: what is kept is whole exchanges, so a restored thread
    // always ends on the tutor's turn. The list is that row's offset parent
    // (it is `relative`), and the 12 is the row's own `scroll-mt-3`, so this
    // is the place `scrollIntoView` put it.
    if (collapsed || messages !== restored) return;
    const el = replyRef.current;
    el?.parentElement?.scrollTo(0, el.offsetTop - 12);
  }, [messages, restored, collapsed, replyRef]);
  // The mic in this header is on screen from the first paint on a desktop pack,
  // and by default it prefetched /voice-tutor inside the pack's own reads. It
  // waits for them the way the bottom nav's tabs and the pack's own tutor
  // button do: held, not switched off, so the tutor is still instant once the
  // pack is up. Off a pack it is Next's default. See lib/nav-prefetch.ts.
  const prefetch = useNavPrefetch(usePathname());

  return (
    <div className="fixed top-0 right-0 h-full z-30 flex-col transition-all duration-slow hidden md:flex safe-top safe-right"
      style={{ width: railBand(collapsed), background: S.surface, borderLeft: `1px solid ${S.border}` }}>

      {/* The triangle is the whole of this button. Without a name it is
          announced as "button", which is a control a screen reader user can
          find and press but not identify — WCAG 4.1.2, Level A. */}
      {/* A press takes a tenth of a second to become a click, and Tab reaches
          this before Enter does: the library's read starts on either, so it is
          on its way by the time the rail opens. Harmless while the rail is
          open — the read has been asked for, and asking twice is one read. */}
      <button onClick={() => setCollapsed(!collapsed)}
        onPointerDown={tutor.warmPacks} onFocus={tutor.warmPacks}
        aria-label={collapsed ? t("tutor.expand") : t("tutor.collapse")}
        aria-expanded={!collapsed}
        className="absolute -left-3 top-1/2 -translate-y-1/2 h-6 w-6 rounded-lg flex items-center justify-center z-10 text-xs transition"
        style={{ background: S.surface, color: S.muted, border: `1px solid ${S.border}` }}>
        <span aria-hidden>{collapsed ? "◀" : "▶"}</span>
      </button>

      {!collapsed && (
        <>
          <div className="flex items-center gap-2 px-4 py-3 shrink-0" style={{ borderBottom: `1px solid ${S.border}` }}>
            <div className="flex-1 min-w-0">
              <p className="font-display text-sm font-semibold truncate" style={{ color: S.text }}>{t("tutor.title")}</p>
              {/* The tutor answering without the student's material is the one
                  thing this header has to say, and it used to swap itself in
                  silently — a red line where a grey one was, which is nothing
                  at all if you aren't looking at it.

                  The region is mounted whether or not it has anything in it,
                  because a live region inserted with its text already inside is
                  announced inconsistently. Empty on the way that worked, so a
                  loaded library is never read out on every page in the app.

                  `block max-w-full` on the button below is what makes the
                  `truncate` beside it mean anything: a button is inline-block,
                  so it sizes to its own text and the clip it was asked for has
                  nothing to clip against. The German string is 349px wide inside
                  a 299px panel and was drawn straight across the edge. The sheet
                  further down carries the same row and the same fix. */}
              <div role="status">
                {packsFailed && (
                  <button onClick={retryPacks}
                    className="block max-w-full py-1 -my-1 text-xs truncate underline text-left" style={{ color: "#F87171" }}>
                    {t("tutor.packsUnavailable")}
                  </button>
                )}
              </div>
              {!packsFailed && (
                <p className="label truncate">
                  {packs.length === 0 ? t("tutor.askMeAnything") : t("tutor.packsLoaded", { count: packs.length })}
                </p>
              )}
            </div>
            <Link href="/voice-tutor" prefetch={prefetch} aria-label={t("nav.voiceTutor")} title={t("nav.voiceTutor")}
              className="btn-ghost h-7 w-7 flex items-center justify-center text-sm shrink-0">
              <Icon name="mic" size={16} />
            </Link>
          </div>

          {/* role="log": a transcript that grows at the end, which is what a
              screen reader needs told. The region is mounted with the greeting
              already in it — a live region only announces changes, so the
              greeting is silent and every reply after it is read. */}
          {/* `tabIndex` for the same reason the log has a name: a transcript
              long enough to scroll is a transcript with earlier replies above
              the fold, and message bubbles are <div>s, so tabbing lands on the
              question box below and never on anything that would scroll this
              back up (WCAG 2.1.1). */}
          {/* `relative` so the log is the containing block of the `sr-only`
              thinking label, which is position:absolute. Without it the label
              is laid out against the panel, as far down as the transcript is
              long, and scrolling the dots into view scrolled the panel too:
              in the phone sheet the question box rode up the screen while
              the tutor thought. */}
          <div role="log" aria-live="polite" aria-relevant="additions" aria-label={t("tutor.title")}
            tabIndex={0}
            className="flex-1 overflow-y-auto relative p-3 space-y-2 no-scrollbar">
            <div className="flex justify-start">
              <div className="max-w-[90%] rounded-2xl px-3 py-2"
                style={{ background: S.bg, color: S.text, border: `1px solid ${S.border}` }}>
                <p className="text-sm">{t("tutor.greeting")}</p>
              </div>
            </div>
            {messages.map((msg, i) => (
              <div key={i} ref={i === messages.length - 1 && msg.role === "assistant" ? replyRef : undefined}
                className={`flex scroll-mt-3 ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                <div className={`${msg.boardId ? "w-full " : ""}max-w-[90%] rounded-2xl px-3 py-2`}
                  style={{
                    background: msg.role === "user" ? S.primary : S.bg,
                    color: msg.role === "user" ? S.primaryDark : S.text,
                    border: msg.role === "assistant" ? `1px solid ${S.border}` : "none",
                  }}>
                  {msg.role === "assistant" ? renderAssistantMessage(msg.content) : <p className="text-sm">{msg.content}</p>}
                  {msg.truncated && <PartialAnswer />}
                  {msg.boardId && railWide && (
                    <TutorBoard raw={msg.board} locked={msg.boardLocked} more={msg.boardMore}
                      newest={i === messages.length - 1} speech={boardSpeechFor(msg.boardId)} />
                  )}
                </div>
              </div>
            ))}
            {/* Under a turn that failed, and only the last one: the question
                was cleared from the box when it was sent, so without this the
                way forward is typing it again. Not under a plan wall, where a
                second press gets the same sentence. See lib/tutor-turn.ts. */}
            {aiDown && <AiDownNote className="px-1" text={t("errors.aiDownShort")} />}
            {canRetry && (
              <div className="flex justify-start">
                <button type="button" onClick={retryLast} disabled={loading}
                  className="btn-ghost min-h-11 px-4 text-sm disabled:opacity-50">{t("common.retry")}</button>
              </div>
            )}
            {loading && (
              <div className="flex justify-start">
                <div className="rounded-2xl px-3 py-2" style={{ background: S.bg, border: `1px solid ${S.border}` }}>
                  {/* Three bouncing dots say "wait" to somebody watching and
                      nothing at all to somebody listening. Inside the log, so
                      the wait is announced when it starts; its removal is not,
                      which is what aria-relevant="additions" is for. */}
                  <span className="sr-only">{t("tutor.thinking")}</span>
                  <div className="flex gap-1 items-center h-3" aria-hidden>
                    {[0, 150, 300].map((d) => (
                      <div key={d} className="h-1.5 w-1.5 rounded-full" style={{ background: S.primary, animation: "waveBar 1.2s var(--ease-out) infinite", animationDelay: `${d}ms` }} />
                    ))}
                  </div>
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {messages.length === 0 && (
            <div className="px-3 pb-2 flex gap-1.5 flex-wrap">
              {[t("tutor.suggestQuiz"), t("tutor.suggestSummarize"), t("tutor.suggestFocus")].map((s) => (
                <button key={s} onClick={() => setInput(s)}
                  className="btn-ghost px-3 py-1.5 text-xs">{s}</button>
              ))}
            </div>
          )}

          <div className="p-3 shrink-0" style={{ borderTop: `1px solid ${S.border}` }}>
            <TutorMeter usage={tutor.usage} userId={tutor.userId} email={tutor.userEmail} />
            {speaking && (
              <div className="flex items-center gap-1.5 mb-2 px-1">
                <div className="flex gap-0.5 items-end h-3">
                  {[0, 80, 160].map((d) => (
                    <div key={d} className="w-0.5 rounded-full origin-bottom" style={{ height: "8px", background: S.primary, animation: "waveBar 0.9s var(--ease-out) infinite", animationDelay: `${d}ms` }} />
                  ))}
                </div>
                <span className="text-xs" style={{ color: S.muted }}>{t("tutor.speaking")}</span>
                <button onClick={stopSpeaking} className="relative tap ml-auto text-xs underline underline-offset-4" style={{ color: S.accent }}>■ {t("tutor.stopSpeaking")}</button>
              </div>
            )}
            <TooLongNote tutor={tutor} />
            <div className="flex gap-2">
              {/* The name stays "Ask anything" even while the mic is open.
                  The placeholder swaps to "Listening…", and a name that changes
                  under somebody standing in the field is announced as a rename
                  mid-sentence. */}
              <input type="text" value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => isSubmitEnter(e) && sendMessage()}
                enterKeyHint="send"
                aria-label={t("tutor.askAnything")}
                placeholder={listening ? t("tutor.listening") : t("tutor.askAnything")}
                className="flex-1 rounded-lg px-3 py-2 text-sm outline-none"
                style={{ background: S.bg, border: `1px solid ${listening ? "var(--primary)" : S.border}`, color: S.text }} />
              <button
                onClick={listening ? stopListening : startListening}
                disabled={!canHear}
                aria-label={!canHear ? t("tutor.micNotSupported") : listening ? t("tutor.stopListening") : t("tutor.speakQuestion")}
                title={!canHear ? t("tutor.micNotSupported") : listening ? t("tutor.stopListening") : t("tutor.speakQuestion")}
                className="rounded-lg px-2.5 py-2 text-sm transition disabled:opacity-50"
                style={{ background: listening ? "color-mix(in srgb, var(--primary) 20%, var(--bg))" : S.bg, border: `1px solid ${listening ? "var(--primary)" : S.border}` }}>
                <Icon name="mic" size={16} />
              </button>
              <button onClick={sendMessage} disabled={loading || !input.trim()} aria-label={t("common.send")}
                className="btn-glow px-3 py-2 text-xs disabled:opacity-50"><Icon name="arrowRight" size={14} weight={2} /></button>
            </div>
          </div>
        </>
      )}

      {collapsed && (
        <div className="flex flex-col items-center justify-center h-full" aria-hidden><Icon name="cap" size={20} style={{ color: S.primary }} /></div>
      )}
    </div>
  );
}

/**
 * Where the visible part of the window actually is, while the sheet is open.
 *
 * `bottom-0` and `70dvh` are both measured against the *layout* viewport, and
 * on iOS WKWebView the soft keyboard does not touch the layout viewport — it
 * only shrinks the visual one. So the sheet went on being pinned to the bottom
 * of a window whose bottom third the keyboard was now sitting over, and the
 * text box on its bottom edge, the only way to ask the tutor anything, was
 * underneath the keyboard the moment it was tapped. That browser is Instagram's
 * in-app browser; it is where the advertising sends everybody; and the tutor is
 * the feature Pro is sold on. `viewportFit: "cover"` and the
 * `interactiveWidget` in app/layout.tsx are the parts of this a meta tag can
 * do, and neither of them is this part.
 *
 * `window.visualViewport` is the only thing that knows. `offsetTop` is how far
 * the visual viewport has been scrolled down inside the layout one (iOS pans
 * the page up rather than resizing it when focus lands near the bottom), so
 * `innerHeight - (height + offsetTop)` is the strip at the bottom of the layout
 * viewport that nobody can see — the keyboard, and 0 when there isn't one.
 *
 * Returns null in a browser with no `visualViewport` at all, and the sheet
 * falls back to exactly the values it had before: `bottom-0`, `70dvh`,
 * `var(--safe-bottom)`. Null rather than 0, because "no keyboard" and "cannot
 * tell" have to draw the same thing but must not be the same value here — a 0
 * would put an inline `bottom: 0px` over the class and a `min()` height over
 * the `70dvh`, and the fallback would stop being byte-for-byte what it is
 * replacing.
 *
 * Subscribed only while the sheet is open, and torn down in the same effect.
 * The sheet stays mounted on every route (app/loading-wrapper.tsx renders the
 * chrome above the page), so a listener left on the visual viewport is a
 * listener on every screen in the app for the rest of the session.
 */
function useVisibleViewport(open: boolean): { inset: number; height: number } | null {
  const [seen, setSeen] = useState<{ inset: number; height: number } | null>(null);

  useEffect(() => {
    const vv = typeof window === "undefined" ? null : window.visualViewport;
    if (!open || !vv) return;
    const read = () => setSeen({
      // Never negative: a browser mid-rubber-band can report a visual viewport
      // taller than the layout one, and a negative `bottom` would drag the
      // sheet off the bottom of the screen.
      inset: Math.max(0, Math.round(window.innerHeight - (vv.height + vv.offsetTop))),
      height: Math.round(vv.height),
    });
    read();
    vv.addEventListener("resize", read);
    vv.addEventListener("scroll", read);
    return () => {
      vv.removeEventListener("resize", read);
      vv.removeEventListener("scroll", read);
      // Back to the fallback while closed, so a sheet reopened on a page with
      // no keyboard can't start life offset by the last one's height.
      setSeen(null);
    };
  }, [open]);

  return seen;
}

/** Mobile AI tutor — bottom sheet */
function MobileAISheet({ tutor, open, onClose }: {
  tutor: AITutor;
  open: boolean;
  onClose: () => void;
}) {
  const {
    messages, input, setInput, loading, packsFailed, retryPacks, sendMessage, canRetry, retryLast, aiDown, t,
    canHear, listening, speaking, startListening, stopListening, stopSpeaking, sheetOpenRef, boardSpeechFor,
  } = tutor;
  const railWide = useRailWide();
  // Closed, the sheet is still mounted and merely translated off-screen, so it
  // would otherwise chase a conversation nobody is looking at.
  const { bottomRef, replyRef } = useScrollAnchor(messages, open);
  // This month's free replies are gone, which is when TutorOffer draws.
  const spent = tutor.usage !== null && tutor.usage.used >= tutor.usage.quota;
  // Null in a browser with no visualViewport, and null while the sheet is
  // closed — both of which draw the unchanged `bottom-0` / `70dvh` sheet.
  const visible = useVisibleViewport(open);
  const inputRef = useRef<HTMLInputElement>(null);
  // Whatever had focus before the sheet opened, so we can hand it back.
  const openerRef = useRef<HTMLElement | null>(null);
  // The sheet itself, so Tab can be kept inside it — see the effect below.
  const sheetRef = useRef<HTMLDivElement>(null);
  // The offer and the close button: where a sheet opened at the wall starts.
  const offerRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  // This opening has been placed. `spent` is read below, so the effect runs
  // again when the tenth reply lands in an open sheet, and that is not an open.
  const placedRef = useRef(false);
  // Whether the sheet was open at the last commit, so the effect below acts on
  // the close and not on the mount, where `open` is false too.
  const wasOpenRef = useRef(open);

  /**
   * Closing the sheet is how a student makes the phone stop. Escape, the
   * backdrop and the X all only told the shell to slide it away, and the one
   * "stop" link is inside it: a long answer went on being read with nothing on
   * the screen to end it, through a tab change. The mic goes with it, so a
   * closed sheet is not still listening. On the change of `open` rather than
   * in the three handlers, so a fourth way to close cannot miss it.
   */
  useEffect(() => {
    const closed = wasOpenRef.current && !open;
    wasOpenRef.current = open;
    // For the reply still on its way: see where `speak` is called.
    sheetOpenRef.current = open;
    if (!closed) return;
    stopSpeaking();
    stopListening();
  }, [open, stopSpeaking, stopListening, sheetOpenRef]);

  useEffect(() => {
    if (open) {
      if (placedRef.current) return;
      placedRef.current = true;
      openerRef.current = document.activeElement as HTMLElement | null;
      if (spent) {
        // Opened with the month already spent. The field can only be answered
        // with the refusal that is already on the screen, and on a phone
        // focusing it raises the keyboard, which takes half the sheet away
        // from the one screen that quotes the price. Focus goes to the close
        // button instead: inside the sheet, so Tab stays in it, and no
        // keyboard. And the log opens on the offer, its sentence and its first
        // button: in Sinhala at 320x568 the block is twice the height of the
        // log and the button lay half under the composer. `nearest` moves the
        // log alone and not the sheet, and moves nothing where both already
        // show. The button second, for a log too short to hold both.
        setTimeout(() => closeRef.current?.focus(), 300);
        offerRef.current?.scrollIntoView({ block: "nearest" });
        offerRef.current?.querySelector("a, button")?.scrollIntoView({ block: "nearest" });
        return;
      }
      setTimeout(() => inputRef.current?.focus(), 300);
      // Where the conversation was left: at the top of an answer, or at its end.
      (replyRef.current ?? bottomRef.current)?.scrollIntoView();
      return;
    }
    placedRef.current = false;
    // `inert` sends focus to <body> when the sheet closes. Put it back where
    // the student left it instead, so the next Tab carries on from there.
    openerRef.current?.focus?.();
    openerRef.current = null;
  }, [open, spent, bottomRef, replyRef]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        // Not mid-composition: there Escape cancels the character the IME is
        // building and belongs to the input, and Japanese, Chinese and Hindi —
        // three of the ten locales — are typed that way, so closing the sheet
        // would throw away a half-written question on an ordinary keystroke.
        if (e.isComposing || e.defaultPrevented) return;
        onClose();
        return;
      }
      // Tab. `aria-modal` above tells a screen reader to ignore the page behind
      // this sheet; it does nothing about the tab order, and the page behind is
      // an ordinary sibling that is still perfectly reachable. Without this,
      // Tab off the send button walked out of the sheet and into the nav and
      // the screen underneath — controls covered by an opaque panel and a black
      // backdrop, so a keyboard user had no way to see where focus had gone,
      // and no way back but to close the sheet with the mouse.
      if (e.key !== "Tab" || e.defaultPrevented) return;
      const sheet = sheetRef.current;
      if (!sheet) return;
      const target = e.target as HTMLElement | null;
      const stops = tabStops(sheet);
      const at = target && sheet.contains(target) ? stops.indexOf(target) : -1;
      const to = wrapTabStop(stops.length, at, e.shiftKey);
      if (to === null) return;
      e.preventDefault();
      stops[to].focus();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <>
      {/* Backdrop */}
      {open && <div className="fixed inset-0 z-40 bg-black/60 md:hidden" onClick={onClose} />}

      {/* Sheet. It stays mounted and slides out of view, so it has to be made
          inert while closed — otherwise its chat box keeps its place in the tab
          order and a screen reader keeps reading it, both from off-screen. */}
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("tutor.title")}
        inert={!open}
        className="fixed bottom-0 left-0 right-0 z-50 md:hidden flex flex-col transition-transform duration-slow rounded-t-2xl overflow-hidden safe-sides"
        style={{
          transform: open ? "translateY(0)" : "translateY(100%)",
          background: S.surface,
          borderTop: `1px solid ${S.border}`,
          // Both of these are `bottom-0` and `70dvh` verbatim whenever
          // useVisibleViewport returns null — see its docblock. When it can
          // tell, `bottom` lifts the sheet off whatever is covering the bottom
          // of the layout viewport (the soft keyboard), and the height is
          // clamped so a sheet that now starts higher up cannot run off the top
          // of the part of the window the student can actually see. Without the
          // clamp the composer would be visible and the header would not.
          ...(visible
            ? { bottom: `${visible.inset}px`, height: `min(70dvh, ${visible.height}px)` }
            : { height: "70dvh" }),
          // Through the variable, like every other reader of an inset — a
          // second spelling of the same measurement is one the app cannot
          // change in one place, and one a test cannot drive.
          paddingBottom: "var(--safe-bottom)",
        }}>

        {/* Handle + header. `shrink-0`, and nothing below it may be taller than
            the room the sheet has left: the transcript is the one part that
            gives, so this row and its close button stay on the screen. */}
        <div data-sheet-header className="flex items-center gap-3 px-4 pt-3 pb-3 shrink-0" style={{ borderBottom: `1px solid ${S.border}` }}>
          <div className="mx-auto w-8 h-1 rounded-full absolute top-2 left-1/2 -translate-x-1/2" style={{ background: S.border }} />
          <div className="flex-1 min-w-0 mt-2">
            <p className="font-display text-base font-semibold" style={{ color: S.text }}>{t("tutor.title")}</p>
            <div role="status">
              {packsFailed && (
                <button onClick={retryPacks}
                  className="block max-w-full py-1 -my-1 text-xs truncate underline text-left" style={{ color: "#F87171" }}>
                  {t("tutor.packsUnavailable")}
                </button>
              )}
            </div>
          </div>
          <button onClick={onClose} aria-label={t("common.close")} ref={closeRef} className="btn-ghost mt-2 h-8 w-8 flex items-center justify-center text-sm"><Icon name="x" size={16} weight={2} /></button>
        </div>

        {/* Messages. See the sidebar's copy for why this is a log. `inert`
            above takes the sheet out of the accessibility tree while it is
            closed, so only the surface actually on screen announces. And for
            why it is `relative`: that is what keeps the sheet itself still. */}
        <div role="log" aria-live="polite" aria-relevant="additions" aria-label={t("tutor.title")}
          tabIndex={0}
          className="flex-1 overflow-y-auto min-h-0 relative p-3 space-y-2 scroll-touch no-scrollbar">
          <div className="flex justify-start">
            <div className="max-w-[85%] rounded-2xl px-3 py-2"
              style={{ background: S.bg, color: S.text, border: `1px solid ${S.border}` }}>
              <p className="text-sm">{t("tutor.greeting")}</p>
            </div>
          </div>
          {messages.map((msg, i) => (
            <div key={i} ref={i === messages.length - 1 && msg.role === "assistant" ? replyRef : undefined}
              className={`flex scroll-mt-3 ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
              <div className={`${msg.boardId ? "w-full " : ""}max-w-[85%] rounded-2xl px-3 py-2`}
                style={{
                  background: msg.role === "user" ? S.primary : S.bg,
                  color: msg.role === "user" ? S.primaryDark : S.text,
                  border: msg.role === "assistant" ? `1px solid ${S.border}` : "none",
                }}>
                {msg.role === "assistant" ? renderAssistantMessage(msg.content) : <p className="text-sm">{msg.content}</p>}
                {msg.truncated && <PartialAnswer />}
                {msg.boardId && !railWide && (
                  <TutorBoard raw={msg.board} locked={msg.boardLocked} more={msg.boardMore}
                    newest={i === messages.length - 1} speech={boardSpeechFor(msg.boardId)} />
                )}
              </div>
            </div>
          ))}
          {/* Under the failed bubble, above Try again and the composer. See
              `aiDown` in useAITutor for when it is drawn. */}
          {aiDown && <AiDownNote className="px-1" text={t("errors.aiDownShort")} />}
          {canRetry && (
            <div className="flex justify-start">
              <button type="button" onClick={retryLast} disabled={loading}
                className="btn-ghost min-h-11 px-4 text-sm disabled:opacity-50">{t("common.retry")}</button>
            </div>
          )}
          {loading && (
            <div className="flex justify-start">
              <div className="rounded-2xl px-3 py-2" style={{ background: S.bg, border: `1px solid ${S.border}` }}>
                <span className="sr-only">{t("tutor.thinking")}</span>
                <div className="flex gap-1 items-center h-4" aria-hidden>
                  {[0, 150, 300].map((d) => (
                    <div key={d} className="h-2 w-2 rounded-full" style={{ background: S.primary, animation: "waveBar 1.2s var(--ease-out) infinite", animationDelay: `${d}ms` }} />
                  ))}
                </div>
              </div>
            </div>
          )}
          {/* The offer ends the conversation it is about, inside the one part
              of the sheet that scrolls. See TutorOffer. */}
          <TutorOffer usage={tutor.usage} userId={tutor.userId} email={tutor.userEmail} ref={offerRef} />
          {/* The end of the transcript, once there is one. A student who
              arrives with the month already spent opens the sheet on the
              greeting and the top of the offer, which is its sentence and its
              button; scrolled to this row the log showed the offer's last
              lines and the button was above it. */}
          {messages.length > 0 && <div ref={bottomRef} />}
        </div>

        {/* Quick prompts. Not beside the offer: a suggestion that can only be
            answered with the same refusal is no suggestion, and at 320x568 in
            Sinhala the three of them left the transcript, and the offer in
            it, a 71 px window. */}
        {messages.length === 0 && !spent && (
          <div className="px-3 pb-2 flex gap-1.5 flex-wrap shrink-0">
            {[t("tutor.suggestQuiz"), t("tutor.suggestSummarize"), t("tutor.suggestFocus")].map((s) => (
              <button key={s} onClick={() => setInput(s)}
                className="btn-ghost px-3 py-1.5 text-xs">{s}</button>
            ))}
          </div>
        )}

        {/* Input */}
        <div className="px-3 pb-3 pt-2 shrink-0" style={{ borderTop: `1px solid ${S.border}` }}>
          <TutorMeter usage={tutor.usage} userId={tutor.userId} email={tutor.userEmail} offer={false} />
          {speaking && (
            <div className="flex items-center gap-1.5 mb-2 px-1">
              <div className="flex gap-0.5 items-end h-4">
                {[0, 80, 160].map((d) => (
                  <div key={d} className="w-0.5 rounded-full origin-bottom" style={{ height: "10px", background: S.primary, animation: "waveBar 0.9s var(--ease-out) infinite", animationDelay: `${d}ms` }} />
                ))}
              </div>
              <span className="text-xs" style={{ color: S.muted }}>{t("tutor.speaking")}</span>
              <button onClick={stopSpeaking} className="relative tap ml-auto text-xs underline underline-offset-4" style={{ color: S.accent }}>■ {t("tutor.stopSpeaking")}</button>
            </div>
          )}
          <TooLongNote tutor={tutor} />
          <div className="flex gap-2">
            {/* `min-w-0`, because an `<input>` is the one flex item that does not
                shrink on its own. Its `min-width: auto` floors it at the
                intrinsic width of its `size` attribute — 220px here, against the
                188px this row has left once the microphone and Send are
                measured — so the row laid itself out 328px wide inside 296px of
                sheet and pushed Send to right=340 on a 320px phone. The sheet
                clips at its own edge, so 20px of the button a student presses to
                ask anything was simply not on the screen. */}
            <input ref={inputRef} type="text" value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => isSubmitEnter(e) && sendMessage()}
              enterKeyHint="send"
              aria-label={t("tutor.askAnything")}
              placeholder={listening ? t("tutor.listening") : t("tutor.askAnything")}
              className="min-w-0 flex-1 rounded-lg px-3 py-3 text-sm outline-none"
              style={{ background: S.bg, border: `1px solid ${listening ? "var(--primary)" : S.border}`, color: S.text }} />
            <button
              onClick={listening ? stopListening : startListening}
              disabled={!canHear}
              aria-label={!canHear ? t("tutor.micNotSupported") : listening ? t("tutor.stopListening") : t("tutor.speakQuestion")}
              title={!canHear ? t("tutor.micNotSupported") : listening ? t("tutor.stopListening") : t("tutor.speakQuestion")}
              className="rounded-lg px-3 py-3 text-base transition disabled:opacity-50"
              style={{ background: listening ? "color-mix(in srgb, var(--primary) 20%, var(--bg))" : S.bg, border: `1px solid ${listening ? "var(--primary)" : S.border}` }}>
              <Icon name="mic" size={16} />
            </button>
            <button onClick={sendMessage} disabled={loading || !input.trim()} aria-label={t("common.send")}
              className="btn-glow px-4 py-3 text-sm disabled:opacity-50"><Icon name="arrowRight" size={16} weight={2} /></button>
          </div>
        </div>
      </div>
    </>
  );
}
