"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { loadSupabase, loadAuthHeaders } from "@/lib/supabase-lazy";
import { S } from "@/lib/theme-tokens";
import { ThemePicker } from "@/components/ThemePicker";
import { Icon, type IconName } from "@/components/Icon";
import { useI18n } from "@/app/language-provider";
import { InstallPrompt } from "@/components/InstallPrompt";
import { speak as speakText, stopSpeaking as stopSpeakingFn } from "@/lib/speech";
import { freshRecognition, retireRecognition, useSpeechRecognitionSupported, type SpeechRecognitionLike } from "@/lib/speech-recognition";
import { pageLanguage, speechLang } from "@/lib/i18n";
import { readApi, apiErrorMessage, apiTextOr } from "@/lib/api-response";
import { fetchWithDeadline, AI_REQUEST_DEADLINE_MS } from "@/lib/fetch-deadline";
import { useLeaveSignal } from "@/lib/leave-signal";
import { userMessage } from "@/lib/user-error";
import { readPlan } from "@/lib/profile";
import { usePlanRefresh } from "@/lib/use-plan-refresh";
import { coerceStoredPacks } from "@/lib/pack-shape";
import { readOwnedAndShared } from "@/lib/study-packs";
import { useSingleFlight } from "@/lib/single-flight";
import { needsSession } from "@/lib/protected-routes";
import { signInHref } from "@/lib/safe-path";
import { isSessionOutage } from "@/lib/supabase-errors";
import { scrollBehavior } from "@/lib/reduced-motion";
import { isSubmitEnter } from "@/lib/keyboard";
import { recentHistory, type TutorMessage } from "@/lib/tutor-history";
import { PartialAnswer } from "@/components/PartialAnswer";
import { tabStops, wrapTabStop } from "@/lib/use-fullscreen-dialog";
import { cardsFor, packsFor, turnQuery, TUTOR_CARDS_PER_PACK, TUTOR_PACKS } from "@/lib/card-context";
import { stripEmphasis } from "@/lib/markdown-inline";
import { railBand, railReserve, clearOfRail } from "@/lib/tutor-rail";
import { showsBottomNav } from "@/lib/bottom-nav";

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
  // Through the hook rather than the plain check, because this component is in
  // the root layout and renders on the server too, where the answer is always
  // false. That is the hydration swap `useSyncExternalStore` exists for.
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

  const speak = useCallback((text: string) => {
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
  }, [leaveSignal]);

  const stopSpeaking = useCallback(() => {
    stopSpeakingFn();
    setSpeaking(false);
  }, []);

  return { canHear, listening, speaking, startListening, stopListening, speak, stopSpeaking };
}

type Pack = { id: number; title: string; flashcards: { question: string; answer: string }[] };

function LoadingScreen({ exiting }: { exiting: boolean }) {
  // Logo is driven by the --logo CSS variable, which resolves from the
  // data-theme attribute set by the no-flash script before first paint —
  // so the correct themed logo shows instantly, with no green flash.
  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-hidden"
      style={{
        background: S.bg,
        opacity: exiting ? 0 : 1,
        transition: "opacity 0.45s ease",
        pointerEvents: exiting ? "none" : "auto",
      }}
      aria-hidden={exiting}
    >
      {/* Theme-tinted aurora glow */}
      <div
        className="absolute inset-0 pointer-events-none"
        aria-hidden
        style={{
          background: `radial-gradient(440px 440px at 32% 36%, color-mix(in srgb, var(--primary) 13%, transparent), transparent 70%),
            radial-gradient(400px 400px at 68% 64%, color-mix(in srgb, var(--accent) 8%, transparent), transparent 70%)`,
          animation: "splashAurora 3s ease-in-out infinite",
        }}
      />

      <div className="relative flex flex-col items-center">
        {/* Logo + expanding pulse rings */}
        <div className="relative">
          {[0, 0.55].map((delay) => (
            <span
              key={delay}
              className="absolute inset-0 rounded-3xl"
              aria-hidden
              style={{
                border: "1.5px solid color-mix(in srgb, var(--primary) 50%, transparent)",
                animation: `splashRing 1.7s cubic-bezier(0.22,1,0.36,1) ${delay}s infinite`,
              }}
            />
          ))}
          <div
            role="img"
            aria-label="Stydra"
            className="rounded-3xl"
            style={{
              width: 140,
              height: 140,
              backgroundImage: "var(--logo)",
              backgroundSize: "cover",
              backgroundPosition: "center",
              boxShadow: "0 24px 80px -20px color-mix(in srgb, var(--primary) 55%, transparent)",
              animation: "splashLogoIn 0.7s cubic-bezier(0.22,1,0.36,1) both",
            }}
          />
        </div>

        <p
          className="font-display mt-7 text-2xl font-bold tracking-tight"
          style={{ color: S.text, animation: "splashRise 0.6s cubic-bezier(0.22,1,0.36,1) 0.25s both" }}
        >
          Stydra
        </p>

        {/* Indeterminate shimmer bar */}
        <div
          className="mt-5 h-[3px] w-28 rounded-full overflow-hidden relative"
          aria-hidden
          style={{
            background: "color-mix(in srgb, var(--primary) 18%, transparent)",
            animation: "splashRise 0.6s cubic-bezier(0.22,1,0.36,1) 0.4s both",
          }}
        >
          <span
            className="absolute inset-y-0 left-0 w-1/2 rounded-full"
            style={{ background: S.primary, animation: "splashBar 1.1s ease-in-out infinite" }}
          />
        </div>
      </div>
    </div>
  );
}

/**
 * A turn as this screen holds it, which is one field wider than a turn as the
 * model receives it. `truncated` is a fact about the reply the tutor is showing
 * — the model ran out of room — and belongs to the bubble, not the
 * conversation: `recentHistory` picks `role` and `content` and nothing else, so
 * it never goes back up the wire, and `speak` is handed the reply alone, so the
 * note is never read aloud.
 */
type SidebarMessage = TutorMessage & { truncated?: true };

/**
 * A tutor reply, a line at a time.
 *
 * `clean` was this function's own two-line stripper, the same one the photo
 * solver had, and it deleted every asterisk in the reply rather than the ones
 * doing any marking — so a tutor asked to show a calculation answered
 * `F = m * a` and the bubble read `F = m  a`. See lib/markdown-inline.ts.
 */
function renderAssistantMessage(content: string) {
  const clean = stripEmphasis;
  return (
    <div className="space-y-1">
      {content.split("\n").map((line, j) => {
        if (line.startsWith("# "))
          return <p key={j} className="font-bold text-sm mt-1" style={{ color: S.primary }}>{clean(line.replace("# ", ""))}</p>;
        if (line.startsWith("## "))
          return <p key={j} className="font-semibold text-sm mt-2" style={{ color: S.accent }}>{clean(line.replace("## ", ""))}</p>;
        if (line.startsWith("### "))
          return <p key={j} className="font-semibold text-sm mt-1" style={{ color: S.text }}>{clean(line.replace("### ", ""))}</p>;
        if (line.startsWith("- ") || line.startsWith("* "))
          return <p key={j} className="text-sm pl-2" style={{ color: S.text }}>• {clean(line.replace(/^[-*] /, ""))}</p>;
        if (line.trim() === "")
          return <div key={j} className="h-1" />;
        const fullBold = line.match(/^\*\*(.*)\*\*$/);
        if (fullBold)
          return <p key={j} className="font-semibold text-sm mt-2" style={{ color: S.primary }}>{fullBold[1]}</p>;
        return <p key={j} className="text-sm leading-relaxed" style={{ color: S.text }}>{clean(line)}</p>;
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
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [packs, setPacks] = useState<Pack[]>([]);
  // A tutor that can't reach your material still answers, fluently, from
  // general knowledge — and the subtitle below said "Ask me anything", which
  // is exactly what it says when a student genuinely has no packs. So the one
  // feature Pro is sold on could be silently absent and look normal.
  const [packsFailed, setPacksFailed] = useState(false);
  // Bumped by the retry in the header. The loader stays inside the effect so
  // this can be a plain dependency.
  const [packsKey, setPacksKey] = useState(0);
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
  const { locale, t } = useI18n();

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
  const { speak } = speech;

  useEffect(() => {
    // Retry starts a second load without cancelling the first, so the attempt
    // the student gave up on can land afterwards and write its own failure over
    // a screen that has already loaded. Nothing this run read reaches the
    // screen once the run has been replaced. See tests/stale-effect.test.ts.
    let alive = true;
    async function loadPacks(): Promise<Pack[]> {
      const supabase = await loadSupabase();
      const { data: userData, error: userError } = await supabase.auth.getUser();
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
      // Belt and braces with LoadingWrapper's mount gate: a tutor that has read
      // your packs is the Pro pitch, and this is the request that would put a
      // free account's whole library into a paid prompt. Cheap to check here,
      // and it survives whatever the render condition becomes later.
      // Not .single() — that reads a duplicated profile as no profile, which
      // here would refuse a paying subscriber the tutor they pay for.
      //
      // `=== "free"` rather than `!== "pro"`: readPlan answers null when the
      // read failed, and refusing on that would leave a subscriber with a
      // tutor that knows none of their material. Letting it through costs
      // nothing, because a failed read also leaves the shell's own plan below
      // at "free" — so the tutor these packs feed isn't reachable anyway.
      if ((await readPlan(supabase, userData.user.id)) === "free") return [];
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
    load.catch((e) => {
      console.error("[tutor] couldn't load the packs:", e);
      if (!alive) return;
      setPacksFailed(true);
    });
    return () => { alive = false; };
  }, [packsKey]);

  async function runSendMessageText(text: string) {
    if (!text.trim() || loading) return;
    // Captured before the optimistic append below, so the turn being sent isn't
    // duplicated into its own history.
    const history = recentHistory(messages);
    setInput("");
    setMessages((prev) => [...prev, { role: "user", content: text }]);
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
    try {
      // The library as the read left it. See `packsRef`: reading `packs` here
      // sends whatever had arrived by the time the student pressed send,
      // which for the first question of a session is nothing at all.
      //
      // A rejection is the effect's to report — it has its own handler and has
      // already put the retry link in the header — so here it is one more
      // library that isn't there, which is the case below this one.
      const library = (await packsRef.current?.catch(() => [] as Pack[])) ?? [];
      const res = await fetchWithDeadline("/api/chat", {
        method: "POST",
        signal: leaveSignal(),
        headers: { "Content-Type": "application/json", ...(await loadAuthHeaders()) },
        // Only send what the route actually puts in the prompt: it uses 15
        // cards per pack. Shipping the user's entire library on every single
        // turn was hundreds of KB of upload and input tokens per message, all
        // of which the server then threw away.
        body: JSON.stringify({ message: text, packs: trimPacksForTutor(library, turnQuery(text, history)), history, language: locale }),
      }, { ms: AI_REQUEST_DEADLINE_MS, message: t("common.timedOut") });
      const r = await readApi<{ reply?: string; truncated?: boolean }>(res);
      const answer = r.ok ? apiTextOr(r.data.reply, "") : "";
      failed = !answer;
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
    }]);
    speak(reply);
  }

  function sendMessage() {
    sendMessageText(input.trim());
  }

  const retryPacks = useCallback(() => setPacksKey((k) => k + 1), []);

  return { ...speech, messages, input, setInput, loading, packs, packsFailed, retryPacks, sendMessage, t };
}

/** Everything the two tutor surfaces below read. One state, two renderings. */
type AITutor = ReturnType<typeof useAITutor>;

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
 */
function useScrollAnchor(dep: unknown, active: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!active || !el || el.getClientRects().length === 0) return;
    el.scrollIntoView({ behavior: scrollBehavior() });
  }, [dep, active]);
  return ref;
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
function AITutorChrome({
  collapsed, setCollapsed, sheetOpen, onCloseSheet,
}: {
  collapsed: boolean;
  setCollapsed: (v: boolean) => void;
  sheetOpen: boolean;
  onCloseSheet: () => void;
}) {
  const tutor = useAITutor();
  return (
    <>
      <AISidebar tutor={tutor} collapsed={collapsed} setCollapsed={setCollapsed} />
      <MobileAISheet tutor={tutor} open={sheetOpen} onClose={onCloseSheet} />
    </>
  );
}

/** Desktop right sidebar (hidden on mobile) */
function AISidebar({ tutor, collapsed, setCollapsed }: {
  tutor: AITutor;
  collapsed: boolean;
  setCollapsed: (v: boolean) => void;
}) {
  const {
    messages, input, setInput, loading, packs, packsFailed, retryPacks, sendMessage, t,
    canHear, listening, speaking, startListening, stopListening, stopSpeaking,
  } = tutor;
  // Collapsed, the list isn't rendered at all, so there is nothing to follow.
  const bottomRef = useScrollAnchor(messages, !collapsed);

  return (
    <div className="fixed top-0 right-0 h-full z-30 flex-col transition-all duration-300 hidden md:flex safe-top safe-right"
      style={{ width: railBand(collapsed), background: S.surface, borderLeft: `1px solid ${S.border}` }}>

      {/* The triangle is the whole of this button. Without a name it is
          announced as "button", which is a control a screen reader user can
          find and press but not identify — WCAG 4.1.2, Level A. */}
      <button onClick={() => setCollapsed(!collapsed)}
        aria-label={collapsed ? t("tutor.expand") : t("tutor.collapse")}
        aria-expanded={!collapsed}
        className="absolute -left-3 top-1/2 -translate-y-1/2 h-6 w-6 rounded-full flex items-center justify-center z-10 text-xs transition"
        style={{ background: S.primary, color: S.primaryDark, border: `1px solid ${S.primaryDark}` }}>
        <span aria-hidden>{collapsed ? "◀" : "▶"}</span>
      </button>

      {!collapsed && (
        <>
          <div className="flex items-center gap-2 px-4 py-3 shrink-0" style={{ borderBottom: `1px solid ${S.border}` }}>
            <div className="h-7 w-7 rounded-full flex items-center justify-center shrink-0" aria-hidden
              style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}><Icon name="cap" size={14} style={{ color: S.primary }} /></div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold truncate" style={{ color: S.text }}>{t("tutor.title")}</p>
              {/* The tutor answering without the student's material is the one
                  thing this header has to say, and it used to swap itself in
                  silently — a red line where a grey one was, which is nothing
                  at all if you aren't looking at it.

                  The region is mounted whether or not it has anything in it,
                  because a live region inserted with its text already inside is
                  announced inconsistently. Empty on the way that worked, so a
                  loaded library is never read out on every page in the app. */}
              <div role="status">
                {packsFailed && (
                  <button onClick={retryPacks}
                    className="py-1 -my-1 text-xs truncate underline text-left" style={{ color: "#F87171" }}>
                    {t("tutor.packsUnavailable")}
                  </button>
                )}
              </div>
              {!packsFailed && (
                <p className="text-xs truncate" style={{ color: S.muted }}>
                  {packs.length === 0 ? t("tutor.askMeAnything") : t("tutor.packsLoaded", { count: packs.length })}
                </p>
              )}
            </div>
            <Link href="/voice-tutor" aria-label={t("nav.voiceTutor")} title={t("nav.voiceTutor")}
              className="h-7 w-7 rounded-full flex items-center justify-center text-sm shrink-0 transition"
              style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.border}` }}>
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
          <div role="log" aria-live="polite" aria-relevant="additions" aria-label={t("tutor.title")}
            tabIndex={0}
            className="flex-1 overflow-y-auto p-3 space-y-2 no-scrollbar">
            <div className="flex justify-start">
              <div className="max-w-[90%] rounded-2xl px-3 py-2"
                style={{ background: S.bg, color: S.text, border: `1px solid ${S.border}` }}>
                <p className="text-xs">{t("tutor.greeting")}</p>
              </div>
            </div>
            {messages.map((msg, i) => (
              <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
                <div className="max-w-[90%] rounded-2xl px-3 py-2"
                  style={{
                    background: msg.role === "user" ? S.primary : S.bg,
                    color: msg.role === "user" ? S.primaryDark : S.text,
                    border: msg.role === "assistant" ? `1px solid ${S.border}` : "none",
                  }}>
                  {msg.role === "assistant" ? renderAssistantMessage(msg.content) : <p className="text-xs">{msg.content}</p>}
                  {msg.truncated && <PartialAnswer />}
                </div>
              </div>
            ))}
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
                      <div key={d} className="h-1.5 w-1.5 rounded-full animate-bounce" style={{ background: S.primary, animationDelay: `${d}ms` }} />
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
                  className="rounded-full px-2.5 py-1 text-xs transition"
                  style={{ border: `1px solid ${S.border}`, color: S.accent }}>{s}</button>
              ))}
            </div>
          )}

          <div className="p-3 shrink-0" style={{ borderTop: `1px solid ${S.border}` }}>
            {speaking && (
              <div className="flex items-center gap-1.5 mb-2 px-1">
                <div className="flex gap-0.5 items-end h-3">
                  {[0, 80, 160].map((d) => (
                    <div key={d} className="w-0.5 rounded-full animate-bounce" style={{ height: "8px", background: S.primary, animationDelay: `${d}ms` }} />
                  ))}
                </div>
                <span className="text-xs" style={{ color: S.muted }}>{t("tutor.speaking")}</span>
                <button onClick={stopSpeaking} className="relative tap ml-auto text-xs" style={{ color: S.muted }}>■ {t("tutor.stopSpeaking")}</button>
              </div>
            )}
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
                className="flex-1 rounded-xl px-3 py-2 text-xs outline-none"
                style={{ background: S.bg, border: `1px solid ${listening ? "var(--primary)" : S.border}`, color: S.text }} />
              <button
                onClick={listening ? stopListening : startListening}
                disabled={!canHear}
                aria-label={!canHear ? t("tutor.micNotSupported") : listening ? t("tutor.stopListening") : t("tutor.speakQuestion")}
                title={!canHear ? t("tutor.micNotSupported") : listening ? t("tutor.stopListening") : t("tutor.speakQuestion")}
                className="rounded-xl px-2.5 py-2 text-sm transition disabled:opacity-50"
                style={{ background: listening ? "color-mix(in srgb, var(--primary) 20%, var(--bg))" : S.bg, border: `1px solid ${listening ? "var(--primary)" : S.border}` }}>
                <Icon name="mic" size={16} />
              </button>
              <button onClick={sendMessage} disabled={loading || !input.trim()} aria-label={t("common.send")}
                className="rounded-xl px-3 py-2 text-xs font-medium disabled:opacity-50 transition"
                style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}>→</button>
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

/** Mobile AI tutor — bottom sheet */
function MobileAISheet({ tutor, open, onClose }: {
  tutor: AITutor;
  open: boolean;
  onClose: () => void;
}) {
  const {
    messages, input, setInput, loading, packsFailed, retryPacks, sendMessage, t,
    canHear, listening, speaking, startListening, stopListening, stopSpeaking,
  } = tutor;
  // Closed, the sheet is still mounted and merely translated off-screen, so it
  // would otherwise chase a conversation nobody is looking at.
  const bottomRef = useScrollAnchor(messages, open);
  const inputRef = useRef<HTMLInputElement>(null);
  // Whatever had focus before the sheet opened, so we can hand it back.
  const openerRef = useRef<HTMLElement | null>(null);
  // The sheet itself, so Tab can be kept inside it — see the effect below.
  const sheetRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      openerRef.current = document.activeElement as HTMLElement | null;
      setTimeout(() => inputRef.current?.focus(), 300);
      bottomRef.current?.scrollIntoView();
      return;
    }
    // `inert` sends focus to <body> when the sheet closes. Put it back where
    // the student left it instead, so the next Tab carries on from there.
    openerRef.current?.focus?.();
    openerRef.current = null;
  }, [open, bottomRef]);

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
        className="fixed bottom-0 left-0 right-0 z-50 md:hidden flex flex-col transition-transform duration-300 rounded-t-2xl overflow-hidden safe-sides"
        style={{
          transform: open ? "translateY(0)" : "translateY(100%)",
          background: S.surface,
          borderTop: `1px solid ${S.border}`,
          height: "70dvh",
          // Through the variable, like every other reader of an inset — a
          // second spelling of the same measurement is one the app cannot
          // change in one place, and one a test cannot drive.
          paddingBottom: "var(--safe-bottom)",
        }}>

        {/* Handle + header */}
        <div className="flex items-center gap-3 px-4 pt-3 pb-3 shrink-0" style={{ borderBottom: `1px solid ${S.border}` }}>
          <div className="mx-auto w-8 h-1 rounded-full absolute top-2 left-1/2 -translate-x-1/2" style={{ background: S.border }} />
          <div className="h-8 w-8 rounded-full flex items-center justify-center shrink-0 mt-2" aria-hidden
            style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}><Icon name="cap" size={16} style={{ color: S.primary }} /></div>
          <div className="flex-1 min-w-0 mt-2">
            <p className="text-sm font-semibold" style={{ color: S.text }}>{t("tutor.title")}</p>
            <div role="status">
              {packsFailed && (
                <button onClick={retryPacks}
                  className="py-1 -my-1 text-xs truncate underline text-left" style={{ color: "#F87171" }}>
                  {t("tutor.packsUnavailable")}
                </button>
              )}
            </div>
          </div>
          <button onClick={onClose} aria-label={t("common.close")} className="mt-2 h-8 w-8 flex items-center justify-center rounded-full text-sm"
            style={{ background: S.bg, color: S.muted }}><Icon name="x" size={16} weight={2} /></button>
        </div>

        {/* Messages. See the sidebar's copy for why this is a log. `inert`
            above takes the sheet out of the accessibility tree while it is
            closed, so only the surface actually on screen announces. */}
        <div role="log" aria-live="polite" aria-relevant="additions" aria-label={t("tutor.title")}
          tabIndex={0}
          className="flex-1 overflow-y-auto p-3 space-y-2 scroll-touch no-scrollbar">
          <div className="flex justify-start">
            <div className="max-w-[85%] rounded-2xl px-3 py-2"
              style={{ background: S.bg, color: S.text, border: `1px solid ${S.border}` }}>
              <p className="text-sm">{t("tutor.greeting")}</p>
            </div>
          </div>
          {messages.map((msg, i) => (
            <div key={i} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
              <div className="max-w-[85%] rounded-2xl px-3 py-2"
                style={{
                  background: msg.role === "user" ? S.primary : S.bg,
                  color: msg.role === "user" ? S.primaryDark : S.text,
                  border: msg.role === "assistant" ? `1px solid ${S.border}` : "none",
                }}>
                {msg.role === "assistant" ? renderAssistantMessage(msg.content) : <p className="text-sm">{msg.content}</p>}
                {msg.truncated && <PartialAnswer />}
              </div>
            </div>
          ))}
          {loading && (
            <div className="flex justify-start">
              <div className="rounded-2xl px-3 py-2" style={{ background: S.bg, border: `1px solid ${S.border}` }}>
                <span className="sr-only">{t("tutor.thinking")}</span>
                <div className="flex gap-1 items-center h-4" aria-hidden>
                  {[0, 150, 300].map((d) => (
                    <div key={d} className="h-2 w-2 rounded-full animate-bounce" style={{ background: S.primary, animationDelay: `${d}ms` }} />
                  ))}
                </div>
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Quick prompts */}
        {messages.length === 0 && (
          <div className="px-3 pb-2 flex gap-1.5 flex-wrap shrink-0">
            {[t("tutor.suggestQuiz"), t("tutor.suggestSummarize"), t("tutor.suggestFocus")].map((s) => (
              <button key={s} onClick={() => setInput(s)}
                className="rounded-full px-3 py-1.5 text-xs"
                style={{ border: `1px solid ${S.border}`, color: S.accent }}>{s}</button>
            ))}
          </div>
        )}

        {/* Input */}
        <div className="px-3 pb-3 pt-2 shrink-0" style={{ borderTop: `1px solid ${S.border}` }}>
          {speaking && (
            <div className="flex items-center gap-1.5 mb-2 px-1">
              <div className="flex gap-0.5 items-end h-4">
                {[0, 80, 160].map((d) => (
                  <div key={d} className="w-0.5 rounded-full animate-bounce" style={{ height: "10px", background: S.primary, animationDelay: `${d}ms` }} />
                ))}
              </div>
              <span className="text-xs" style={{ color: S.muted }}>{t("tutor.speaking")}</span>
              <button onClick={stopSpeaking} className="relative tap ml-auto text-xs" style={{ color: S.muted }}>■ {t("tutor.stopSpeaking")}</button>
            </div>
          )}
          <div className="flex gap-2">
            <input ref={inputRef} type="text" value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => isSubmitEnter(e) && sendMessage()}
              enterKeyHint="send"
              aria-label={t("tutor.askAnything")}
              placeholder={listening ? t("tutor.listening") : t("tutor.askAnything")}
              className="flex-1 rounded-xl px-3 py-3 text-sm outline-none"
              style={{ background: S.bg, border: `1px solid ${listening ? "var(--primary)" : S.border}`, color: S.text }} />
            <button
              onClick={listening ? stopListening : startListening}
              disabled={!canHear}
              aria-label={!canHear ? t("tutor.micNotSupported") : listening ? t("tutor.stopListening") : t("tutor.speakQuestion")}
              title={!canHear ? t("tutor.micNotSupported") : listening ? t("tutor.stopListening") : t("tutor.speakQuestion")}
              className="rounded-xl px-3 py-3 text-base transition disabled:opacity-50"
              style={{ background: listening ? "color-mix(in srgb, var(--primary) 20%, var(--bg))" : S.bg, border: `1px solid ${listening ? "var(--primary)" : S.border}` }}>
              <Icon name="mic" size={16} />
            </button>
            <button onClick={sendMessage} disabled={loading || !input.trim()} aria-label={t("common.send")}
              className="rounded-xl px-4 py-3 text-sm font-semibold disabled:opacity-50 transition"
              style={{ background: S.primary, color: S.primaryDark }}>→</button>
          </div>
        </div>
      </div>
    </>
  );
}

/** Mobile bottom nav bar */
const NAV_ITEMS: { href: string; icon: IconName; labelKey: string }[] = [
  { href: "/dashboard", icon: "home", labelKey: "nav.home" },
  { href: "/review", icon: "bolt", labelKey: "nav.review" },
  { href: "/upload", icon: "spark", labelKey: "nav.upload" },
  { href: "/quiz", icon: "quiz", labelKey: "nav.quiz" },
];

/**
 * The sixth tab, for anyone past the free plan. It renders through the same
 * loop as the other four rather than beside it: as a hand-written copy it had
 * drifted to its own inactive opacity, and it was going to keep drifting.
 */
const TUTOR_ITEM: { href: string; icon: IconName; labelKey: string } =
  { href: "/voice-tutor", icon: "mic", labelKey: "nav.tutor" };

/**
 * What the free plan gets in that slot instead. The tutor tab is a paid
 * feature's front door, so on free the same position sells the upgrade — the
 * bottom bar is the one piece of chrome on every screen of a phone session,
 * and before this the only paths to checkout were the tail of the home page
 * and the walls a refusal raises.
 */
const UPGRADE_ITEM: { href: string; icon: IconName; labelKey: string } =
  { href: "/upgrade", icon: "crown", labelKey: "nav.upgrade" };

function BottomNav({
  loggedIn, plan,
}: { loggedIn: boolean; plan: string }) {
  const pathname = usePathname();
  const { t } = useI18n();
  // Not signed in, and not on the landing page or the two flows that own the
  // whole screen. app/loading-wrapper.tsx's content wrapper asks the same
  // question to decide whether to reserve the room this bar needs.
  if (!showsBottomNav(loggedIn, pathname)) return null;

  // `plan` defaults to "free" while the profile read is in flight, so the
  // fifth tab can flicker from crown to mic on a paid account's first paint —
  // the same accepted tradeoff as the rest of the chrome.
  const items = [...NAV_ITEMS, plan !== "free" ? TUTOR_ITEM : UPGRADE_ITEM];

  // One column per tab plus one for the theme picker, which rides in the bar
  // as a sixth cell rather than a link. Six columns on every plan now that
  // free has the upgrade tab where paid has the tutor.
  const cols = items.length + 1;

  return (
    // Named, because this is the second <nav> on every screen it appears on —
    // the page's own header is the first — and a landmark list reading
    // "navigation, navigation" tells a screen reader user nothing about which
    // one to open.
    <nav aria-label={t("nav.sections")}
      className="fixed bottom-0 left-0 right-0 z-30 md:hidden bottom-nav"
      style={{ background: S.surface, borderTop: `1px solid ${S.border}` }}>
      <div className="grid h-14" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {items.map((item) => {
          const active = pathname === item.href || pathname.startsWith(item.href + "/");
          return (
            // Three cues, because the tab a student is on used to have one and
            // it was the weakest kind.
            //
            // `aria-current` is the only one a screen reader can hear: without
            // it these are four identically-shaped links and nothing says which
            // is the page already open.
            //
            // The bar is the only one that survives colour blindness or a
            // greyscale display, where primary-vs-muted is two greys.
            //
            // And the colour is now the whole of the visual difference, where
            // it used to be colour plus `opacity: 0.5`. That opacity was the
            // expensive one: `--muted` is picked to clear 4.5:1 against the
            // surface it sits on, and halving it left the four labels a student
            // taps on a phone at 2.25:1 — the least readable text in the app,
            // in every theme. See tests/theme-contrast.test.ts.
            <Link key={item.href} href={item.href}
              aria-current={active ? "page" : undefined}
              className="relative flex flex-col items-center justify-center gap-0.5">
              {active && (
                <span aria-hidden className="absolute top-0 h-0.5 w-7 rounded-b-full"
                  style={{ background: S.primary }} />
              )}
              {/* Decoration: it repeats the label beside it, so <Icon> leaves
                  it aria-hidden. These were emoji, which meant the bar was
                  drawn by the phone's font and not by us — a different weight,
                  a different palette and a different silhouette per device,
                  and never the theme colour. The stroke thickens on the open
                  tab, so the mark carries the state too and not just the
                  label under it. */}
              <Icon name={item.icon} size={22} weight={active ? 2 : 1.75} />
              {/* Kept inside its own cell. The fifth tab makes this a six-column
                  grid, and six columns of a 375px phone is 62.5px each — which
                  the longest label in all nine locales clears, but only just
                  ("Wiederholen", 57.2px). On a 320px screen it doesn't, and an
                  unbroken word with nothing holding it in bleeds across the tab
                  beside it. An ellipsis is legible; two overlapping words are
                  not. */}
              <span className="text-[10px] w-full text-center truncate"
                style={{ color: active ? S.primary : S.muted }}>{t(item.labelKey)}</span>
            </Link>
          );
        })}
        {/* Theme switcher tab — mobile (popover opens upward) */}
        <div className="flex flex-col items-center justify-center gap-0.5">
          <ThemePicker dropUp />
        </div>
      </div>
    </nav>
  );
}

/**
 * Whether to skip the splash. Derived from lib/protected-routes.ts rather than
 * kept as a second list of public routes, because there was a second list and
 * the two had already stopped agreeing.
 *
 * It named six routes — `/`, `/try`, `/privacy`, `/terms`, `/vs/*`, `/share/*`
 * — and every other page a signed-out visitor can reach was missing from it:
 * the three non-branded search landing pages, `/auth`, `/claim`,
 * `/invite/[token]`, `/reset-password`, `/offline`. Each of those started at
 * `opacity: 0` for 750ms and finished fading in at 1150ms, which is precisely
 * the cost the splash comment says is not worth paying "on exactly the pages
 * where a first-time visitor from search or an ad decides whether to stay".
 * `/pdf-to-flashcards` — a page that exists only to be the first thing a
 * stranger from Google sees — was one of them.
 *
 * A page needing a session and a page deserving the splash are the same
 * question asked twice: the splash is a brand moment *inside* the app, and
 * every route outside it belongs to someone who has not signed in yet. Asking
 * it once means a public page added tomorrow cannot be forgotten here, which is
 * how all nine of these were.
 *
 * Getting the list wrong now costs the same thing in both directions and only
 * once: an app screen left out of PROTECTED_ROUTES already loses its auth gate,
 * and now also loses a 750ms animation. That is the failure the list is already
 * maintained against.
 */
function showsSplash(pathname: string) {
  return needsSession(pathname);
}

export default function LoadingWrapper({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { locale, t } = useI18n();
  // The splash is a brand moment worth having inside the app, but on a public
  // page it is pure cost: it holds the content at opacity 0 for 750ms, and a
  // browser doesn't count opacity-0 content as painted. So it pushes FCP and LCP
  // out by the full splash duration on exactly the pages where a first-time
  // visitor from search or an ad decides whether to stay. Start those at "done".
  //
  // Read once as the initial state rather than in an effect: the wrapper doesn't
  // remount on client-side navigation, so the splash only ever runs on a hard
  // load anyway, and this keeps the public pages from flashing it first. A hard
  // load is what a visitor from a search result gets, so it is the only case
  // that ever mattered.
  const skipSplash = !showsSplash(pathname);
  // Splash phases: "show" (full splash) → "exit" (crossfade out) → "done" (unmounted)
  const [splash, setSplash] = useState<"show" | "exit" | "done">(skipSplash ? "done" : "show");
  // Three states, not a boolean. "Not signed in" and "haven't asked yet" look
  // identical to `false`, and the difference is the whole gate below: bouncing
  // on the second one would throw every signed-in student out to /auth for the
  // few hundred milliseconds it takes to read their session.
  const [auth, setAuth] = useState<"unknown" | "in" | "out">("unknown");
  const loggedIn = auth === "in";
  const [collapsed, setCollapsed] = useState(false);
  const [plan, setPlan] = useState("free");
  const [userId, setUserId] = useState<string | null>(null);
  // Someone who just paid in the checkout tab comes back to this one.
  usePlanRefresh(userId, plan, setPlan);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  // Stable: the sheet lists it as a dependency of its Escape handler, so a fresh
  // closure per render meant tearing down and re-adding that listener on every
  // keystroke typed into the tutor.
  const closeMobileSheet = useCallback(() => setMobileSheetOpen(false), []);
  const loading = splash !== "done";

  // PWA: register the service worker (offline fallback + immutable-asset cache).
  // Production only — a SW in dev serves stale HMR chunks.
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => { /* unsupported/blocked — app works without it */ });
  }, []);

  useEffect(() => {
    const exitTimer = skipSplash ? undefined : setTimeout(() => setSplash("exit"), 750);
    const doneTimer = skipSplash ? undefined : setTimeout(() => setSplash("done"), 1200);
    // getSession, not getUser. getUser asks the auth server, so a phone that
    // lost signal for a moment answers "no user" — and now that this decides a
    // redirect, that would throw a signed-in student out to the sign-in page
    // over one dropped request. getSession reads the stored session and
    // refreshes it if it has expired, which is the question actually being
    // asked: does this browser hold a session.
    //
    // Awaited rather than statically imported: this wrapper is in the root
    // layout, so a static import puts the auth SDK in front of first paint on
    // the marketing pages too — for visitors who by definition have no session.
    // The extra module fetch costs nothing on the signed-in screens, which pull
    // the same client into their own route bundle anyway.
    let unsubscribe = () => {};
    let gone = false;
    void loadSupabase().then(async (supabase) => {
      const { data } = await supabase.auth.getSession();
      const user = data.session?.user;
      setAuth(user ? "in" : "out");
      setUserId(user?.id ?? null);
      if (user) {
        // The one place a free default is the right one: this is chrome, and
        // hiding a tab is a smaller wrong than showing a locked one. But it is
        // the *initial* value that says so — writing a failed read in as free
        // is a different claim, and it would take the tutor and the sidebar
        // away from a subscriber until they reloaded. Leave it; usePlanRefresh
        // above re-reads on the next tab switch.
        const p = await readPlan(supabase, user.id);
        if (p) setPlan(p);
      }
      // Signing out, or a refresh token that expired while a tab sat open, has
      // to move the gate too — otherwise the shell keeps showing Pro chrome to
      // someone the database stopped recognising an hour ago.
      const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
        setAuth(session?.user ? "in" : "out");
        setUserId(session?.user?.id ?? null);
        if (!session?.user) setPlan("free");
      });
      unsubscribe = () => sub.subscription.unsubscribe();
      // Unmounted while the module was in flight: the cleanup below has already
      // run and would otherwise leave this listener attached for good.
      if (gone) unsubscribe();
    })
      // The chunk didn't arrive, or the session read threw. Nothing was waiting
      // here, so `auth` stayed "unknown" — and "unknown" is not a third state
      // this shell renders. It is read as "not signed in" by the chrome, so a
      // subscriber lost the tutor, the sidebar and the bottom nav; and it is
      // read as "don't decide yet" by the gate below, so a signed-out visitor
      // sat on a protected route that was never going to load, with no redirect
      // to the sign-in page they needed. Silently, and until they reloaded.
      //
      // Settled as "out", which is app/landing-page.tsx's answer to the same
      // question and for the same reason: this flag says whether a session has
      // been *verified*, and a check that failed has verified nothing. It is
      // also the recoverable direction — /auth carries the student back to
      // where they were going, and it sends anyone who does still hold a
      // session straight on.
      .catch((error) => {
        console.error("[shell] couldn't check the session:", error);
        if (!gone) setAuth("out");
      });
    const handleOpen = () => {
      setCollapsed(false);
      setMobileSheetOpen(true);
    };
    window.addEventListener("open-ai-tutor", handleOpen);
    return () => {
      clearTimeout(exitTimer);
      clearTimeout(doneTimer);
      gone = true;
      unsubscribe();
      window.removeEventListener("open-ai-tutor", handleOpen);
    };
    // skipSplash is derived from the pathname, which can't change without a
    // remount of this wrapper — reading it once is the intent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The gate. One place, rather than seventeen screens each deciding on their
  // own — which is how four of them ended up deciding nothing at all.
  //
  // `pathname` is a dependency because this wrapper doesn't remount on a
  // client-side navigation: signing out on /settings and then walking back into
  // /dashboard through the nav has to be caught too.
  useEffect(() => {
    // Dev-only design previews (/?mockhome, /review?mock) render an app screen
    // with sample data and no account, so the gate would bounce them to sign-in
    // before the screen ever mounted. Most of this product is behind the gate,
    // and a screen nobody can look at is a screen nobody checks. `process.env`
    // is inlined at build time, so this whole branch is gone from production.
    if (process.env.NODE_ENV === "development" && typeof window !== "undefined" &&
        new URLSearchParams(window.location.search).has("mock")) return;
    if (auth !== "out" || !pathname || !needsSession(pathname)) return;
    // Where they were going, so they land there instead of on a generic
    // dashboard after signing in. `signInHref` vets and encodes it, and its
    // neighbour `hereNow` is where the argument for carrying the query lives —
    // this gate was the place that got it right and the four screens that can
    // lose a session mid-visit were the places that didn't.
    //
    // Not `hereNow()` itself: the path comes from `usePathname`, which is what
    // re-runs this effect, so reading it anywhere else would be reading a
    // second source for the value this effect is about. Only the query is taken
    // off the location, because `usePathname` drops it and `useSearchParams`
    // suspends — and this wrapper is above every page, so a boundary here would
    // put one around the whole app. The mock check above reads it for the same
    // reason.
    router.replace(signInHref(`${pathname}${window.location.search}`));
  }, [auth, pathname, router]);

  const showSidebar = loggedIn && plan !== "free";

  return (
    <>
      {/* The first tab stop on every screen, and for a long time only the
          landing page had one. Everywhere else a keyboard user tabbed through
          the wordmark, the nav links, the language selector and the theme
          picker again on every single navigation before reaching the page —
          and on a phone the bottom nav after that. WCAG 2.4.1.

          It lives here rather than on each page for the reason the splash list
          does: one copy that covers every route, instead of a rule 32 files
          have to remember. `sr-only` until focused, so it costs a sighted
          student nothing.

          The target is `<main id="main" tabIndex={-1}>`, which every screen now
          renders — `tests/skip-link.test.ts` is what keeps that true. Without
          the tabIndex the browser scrolls there but leaves focus on the link,
          so the next Tab resumes at the top of the nav: exactly the block this
          exists to bypass. */}
      <a href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] rounded-full px-4 py-2 text-sm font-medium"
        style={{ background: S.primary, color: S.primaryDark }}>
        {t("common.skipToContent")}
      </a>
      {loading && <LoadingScreen exiting={splash === "exit"} />}
      {/* The page's own language, which is not always the reader's.
          <body> carries the reader's locale, because everything else this
          wrapper renders — the skip link above, the bottom nav, the tutor, the
          install banner — is chrome and is translated on every route. The page
          inside is not: the seven routes in ENGLISH_ONLY_PATHS are English
          whichever language was picked. One attribute here, rather than one on
          each piece of chrome, so a component added to the wrapper tomorrow
          gets the right answer without knowing this rule exists. WCAG 3.1.2.

          Server-rendered as "en" on every route, matching the markup: the
          provider starts on DEFAULT_LOCALE, so the HTML that ships really is
          English until the dictionary chunk lands and re-renders this. */}
      <div
        lang={pageLanguage(pathname, locale)}
        className={`main-content${showsBottomNav(loggedIn, pathname) ? " has-bottom-nav" : ""}`}
        style={{
          // Content fades in underneath the splash while it fades out (crossfade)
          opacity: splash === "show" ? 0 : 1,
          transition: "opacity 0.4s ease",
          marginRight: railReserve(showSidebar, collapsed),
        }}>
        {children}
      </div>
      {/* Chrome appears as soon as the splash starts fading, so it crossfades in with the content */}
      {/* Desktop sidebar and mobile bottom sheet, off one conversation */}
      {splash !== "show" && showSidebar && (
        <AITutorChrome
          collapsed={collapsed}
          setCollapsed={setCollapsed}
          sheetOpen={mobileSheetOpen}
          onCloseSheet={closeMobileSheet}
        />
      )}
      {/* Mobile bottom nav */}
      {splash !== "show" && <BottomNav loggedIn={loggedIn} plan={plan} />}
      {/* Mobile install banner (self-hides on desktop, standalone, or after dismiss) */}
      {splash === "done" && <InstallPrompt />}
      {/* Desktop: floating theme picker, top-right */}
      {splash !== "show" && loggedIn && (
        <div className="fixed top-4 z-50 hidden md:block"
          style={{ right: clearOfRail(showSidebar, collapsed) }}>
          <ThemePicker />
        </div>
      )}
    </>
  );
}
