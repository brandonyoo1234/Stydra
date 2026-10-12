"use client";

import Link from "next/link";
import { useState, useEffect } from "react";
import { supabase, getAuthHeaders } from "@/lib/supabase";
import { sharedGetUser } from "@/lib/shared-user";
import UpgradeWall from "@/components/UpgradeWall";
import PlanUnknown from "@/components/PlanUnknown";
import { S } from "@/lib/theme-tokens";
import { PartialAnswer } from "@/components/PartialAnswer";
import { NavLogo } from "@/components/NavLogo";
import LoadFailed from "@/components/LoadFailed";
import { useI18n } from "@/app/language-provider";
import { readApi, apiErrorMessage } from "@/lib/api-response";
import { fetchWithDeadline, AI_REQUEST_DEADLINE_MS } from "@/lib/fetch-deadline";
import { isAiOutageCode, useAiDown } from "@/lib/use-ai-health";
import { AiDownNote } from "@/components/AiDownNote";
import { useLeaveSignal } from "@/lib/leave-signal";
import { UserFacingError, userMessage } from "@/lib/user-error";
import { useSingleFlight } from "@/lib/single-flight";
import { speak as speakText, stopSpeaking, loadVoices, watchVoices, canResume, speechPrecheck, type SpeakOutcome } from "@/lib/speech";
import { speechLang } from "@/lib/i18n";
import { readProfile } from "@/lib/profile";
import { isSessionOutage } from "@/lib/supabase-errors";
import { usePlanRefresh } from "@/lib/use-plan-refresh";
import { cardCount, readCounted, type CountedPack } from "@/lib/pack-counts";
import { readPackNotes } from "@/lib/pack-content";
import { readOwnedAndShared } from "@/lib/study-packs";
import { PLAN_PODCAST_QUOTA, planRank } from "@/lib/plan";
import { countThisMonth } from "@/lib/usage-month";
import UsageMeter from "@/components/UsageMeter";
import { Icon } from "@/components/Icon";
import { readRecaps, saveRecap, type StoredRecap } from "@/lib/podcast-store";
import { recapParagraphs, recapScript } from "@/lib/recap-script";
import { holdAwake } from "@/lib/wake-lock";

const TINT = "color-mix(in srgb, var(--primary) 10%, transparent)";
const TINT_BORDER = "color-mix(in srgb, var(--primary) 35%, transparent)";



/**
 * Recaps a Max subscriber gets in a month.
 *
 * This screen is behind the Max wall below, so `max` is the only entry that
 * can be read here. Read from the table lib/rate-limit.ts enforces rather than
 * typed out: the number was a `7` in eight places on this file, and the one
 * that mattered was the `disabled` on the generate button — raise the quota and
 * a subscriber gets a permanently greyed-out button for recaps they have paid
 * for, with no request made that the server could have allowed.
 */
const RECAP_QUOTA = PLAN_PODCAST_QUOTA.max;

/**
 * A pack as the picker draws it: a name and a size. The three lists a recap is
 * written from are not here on purpose — they are the whole row, and this
 * screen was reading them for every pack in the account to render a list of
 * titles. They arrive for the one pack that gets picked; see lib/pack-content.ts.
 */
type Pack = { id: number; title: string; created_at: string } & CountedPack;

/** Whether this browser has a speech engine at all — the test `speak()` opens with. */
function hasSpeechEngine(): boolean {
  return typeof window !== "undefined" && !!window.speechSynthesis;
}

export default function PodcastPage() {
  const leaveSignal = useLeaveSignal();
  const { locale, t } = useI18n();
  const [packs, setPacks] = useState<Pack[]>([]);
  const [plan, setPlan] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  // Read alongside the id and handed to the wall for the same two reasons the
  // id is: it prefills the Lemon Squeezy checkout so the buyer does not retype
  // an address we already have, and hashed it is the key Meta matches an
  // account by. `userId` arrived here on its own, which quietly cost both.
  const [email, setEmail] = useState<string | null>(null);
  // Only the wall reads this, and only when a Pro subscriber hits the Max
  // one — but it comes off the same row as the plan, so it costs no query.
  const [portalUrl, setPortalUrl] = useState<string | null>(null);
  // Someone who just paid in the checkout tab comes back to this one.
  usePlanRefresh(userId, plan, setPlan);
  // Null until a count comes back, not 0. A 0 is a claim — "nothing used this
  // month" — and this screen made it in the window between the plan landing
  // and the count doing, which is one round trip long and long enough to
  // paint. A Max subscriber with six recaps behind them saw "0 of 7 used" and
  // every pack offered, then watched the number jump. Wrong in the direction
  // that costs the student the work.
  const [podcastsUsed, setPodcastsUsed] = useState<number | null>(null);
  // The same window, and the other claim made inside it. `plan` lands one read
  // before the packs do and is what opens the picker below, so between those
  // two reads a Max subscriber with a full library was shown "No packs yet."
  // and a button to go and make their first one. An empty list is what a read
  // that hasn't happened looks like; this is what tells that apart from a
  // library that really is empty.
  const [loadingPacks, setLoadingPacks] = useState(true);
  /** Nothing left this month — the gate, the colour and the disabled state. */
  const spent = podcastsUsed !== null && podcastsUsed >= RECAP_QUOTA;
  const [selectedPack, setSelectedPack] = useState<Pack | null>(null);
  // Never set raw. Every script that reaches this screen goes through
  // `setScript` below, which is where a recap kept before the route cleaned
  // them (asterisks, `## Part one`, `[INTRO]`) becomes the plain one, and
  // `speak` runs the same function over what it is handed, so the words under
  // the player are the words the voice reads. See lib/recap-script.ts.
  const [script, setScriptState] = useState<string | null>(null);
  const setScript = (next: string | null) => setScriptState(next === null ? null : recapScript(next));
  const [scriptTruncated, setScriptTruncated] = useState(false);
  // The language the script on screen was written in, as a speech tag — null
  // for a recap kept from before the store wrote one down, which is read in
  // the interface language as it always was. Kept beside the script because ▶
  // and ↩ start the narration again from here, long after the request or the
  // store that knew the language has gone out of scope.
  const [scriptLang, setScriptLang] = useState<string | null>(null);
  // What this device can say, once it has been asked: whether there is a
  // speech engine at all, and the voices it enumerated. Null until the answer
  // is in, and nothing below treats null as a verdict.
  //
  // It used to be asked on mount and thrown away. The first use of the answer
  // was inside `speak`, which runs after the recap has been written and
  // counted — so a student whose phone has no voice for their language spent
  // one of seven to be told it could not be read aloud, and a student on the
  // wall was sold Max for a feature this device cannot play.
  const [device, setDevice] = useState<{ engine: boolean; voices: SpeechSynthesisVoice[] } | null>(null);
  const voiceBlock = device ? speechPrecheck(device.engine, device.voices, speechLang(locale)) : null;
  // Said before there is a script, so not `podcast.noVoice`: that one ends
  // "the script below is the full recap", and here nothing is below.
  const voiceNote = voiceBlock === "no-voice" ? t("podcast.noVoiceHere")
    : voiceBlock === "unsupported" ? t("podcast.noAudio")
    : null;
  /**
   * The rows will not write a recap: the month is spent, or this device could
   * not read one aloud. Either way the press would be refused before anything
   * is requested, so the control says so instead of being pressed to find out.
   * "Listen again" is not gated on this — see `listenAgain`.
   */
  const closed = spent || voiceBlock !== null;
  // The recaps this account has already been charged for, by pack — see
  // lib/podcast-store.ts. `script` above is the one on screen and is dropped
  // by a reload, by "Choose another pack" and by the next generate; this is
  // what the picker offers "Listen again" from, and nothing on this screen
  // empties it.
  const [recaps, setRecaps] = useState<Record<number, StoredRecap>>({});
  const [generating, setGenerating] = useState(false);
  const [playing, setPlaying] = useState(false);
  // Whether this narration has actually reached the browser's `start` event.
  // `speakText` returning "ok" only means the utterances were queued, and the
  // voice list can keep them waiting for 1.2 seconds before that. Without this
  // distinction the player calls silence "Paused" before it starts, after it
  // ends, and beside the notice that says no audio could be played at all.
  const [playbackStarted, setPlaybackStarted] = useState(false);
  // A recap is listened to on the walk to class, with the phone untouched. A
  // phone left alone locks, and a locked phone stops reading aloud. So the
  // screen is asked to stay on for exactly as long as a playback is
  // outstanding: pause, stop, the end, an engine error and leaving the page
  // all take `playing` down or run this cleanup, and each lets the screen
  // sleep again. See lib/wake-lock.ts for why the hold re-asks on return.
  useEffect(() => {
    if (!playing) return;
    return holdAwake();
  }, [playing]);
  // Why the recap cannot be read aloud on this device, once the engine has
  // said so — and null while it still might be.
  //
  // `no-voice` and `unsupported` are verdicts about the browser and the
  // language, not about the attempt: the voice list is enumerated by then, so
  // pressing ▶ runs the same check and gets the same answer. The player was
  // drawn regardless, so the screen said "your browser has no voice for this
  // language, so the recap can't be read aloud" and, an inch below it, offered
  // ▶, ⏹, ↩ Restart, a progress bar reading 0% and a "~2-3 min" runtime. Every
  // one of those is a claim that there is audio; ▶ in particular returns
  // without doing anything at all when the device has no speechSynthesis, so
  // the one control the student would press is dead.
  const [audioBlocked, setAudioBlocked] = useState<SpeakOutcome | null>(null);
  const [error, setError] = useState<string | null>(null);
  /**
   * The route's refusal of the last recap: its code and the sentence written
   * from it. An outage code asks the health route, and the note is drawn only
   * while the red box still holds that sentence. `error` has other writers
   * here (the month's quota, a device with no voice), and each of them
   * replaces the sentence and so takes the note away without knowing about
   * it. Null on arrival: arriving asks nothing.
   */
  const [failure, setFailure] = useState<{ code: string | null; message: string } | null>(null);
  const aiDown = useAiDown(isAiOutageCode(failure?.code) && error !== null && !generating && error === failure?.message);
  const [progress, setProgress] = useState(0);
  // Two things go wrong quietly here. A failed pack read offers nothing to make
  // a podcast from, and a failed usage count reads as 0 of 7 used — so a Max
  // subscriber starts a generation the server has already decided to refuse.
  const [loadFailed, setLoadFailed] = useState(false);
  // Read before `loadFailed` and shown instead of it: that banner lives inside
  // the Max-only main, so while the plan is unknown it is unreachable.
  const [planFailed, setPlanFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  // The script comes back in the student's language, so it has to be read by a
  // voice that speaks it. speak() returns why it couldn't rather than handing
  // Sinhala text to an English engine, which produces noise, not an accent.
  //
  // `lang` is the language the script was written in, which is not always the
  // one the interface is in now: a recap kept from last week is replayed under
  // whatever the student has switched to since. Without one — a recap stored
  // before the language was — it falls back to the interface's.
  async function speak(text: string, lang?: string | null) {
    setProgress(0);
    setPlaybackStarted(false);
    // A fresh attempt, so the last one's verdict comes off: the transport is
    // back on screen while this one is outstanding, and goes again only if this
    // engine says no too.
    setAudioBlocked(null);
    // `playing` still goes up here, because it is what the engine's callbacks
    // and the exits below hand back down — it is the flag that says a playback
    // is outstanding. What it no longer does is draw anything on its own: the
    // label and the ⏸ button are both gated on playbackStarted as well, so
    // queued-and-silent looks like silence rather than like audio.
    setPlaying(true);
    // A catch rather than a finally, and the difference is the point: on the
    // good path this returns while the audio is queued or still going, and the
    // engine's callbacks own when the visible claim begins and ends. A throw is
    // the one exit where nobody is left to clear either flag.
    try {
      const outcome = await speakText(recapScript(text), {
        lang: lang || speechLang(locale),
        // Same reason as the request above it: the recap is spoken from after
        // an await, and a narration that starts once the student has left the
        // page has no Stop button anywhere on screen to end it.
        signal: leaveSignal(),
        // Queuing is not playing. Only the engine's start event knows that a
        // student can hear anything, so it is the only event allowed to put
        // the playback claim on screen.
        onStart: () => { setPlaybackStarted(true); },
        onProgress: (f) => setProgress(Math.round(f * 100)),
        onEnd: () => { setPlaybackStarted(false); setPlaying(false); setProgress(100); },
        onError: () => { setPlaybackStarted(false); setPlaying(false); },
      });
      if (outcome === "superseded") return; // a newer play took over; it owns the state now
      if (outcome !== "ok") {
        setPlaybackStarted(false);
        setPlaying(false);
        // The sentence and the controls have to agree, so the same answer takes
        // both decisions: the notice goes up and the transport comes down.
        setAudioBlocked(outcome);
        // The script is still on screen and still readable — only the audio is
        // unavailable — so this is a notice, not a failure of the generation.
        setError(outcome === "no-voice" ? t("podcast.noVoice") : t("podcast.noAudio"));
      }
    } catch (e) {
      console.error("[podcast] the narration never started:", e);
      setPlaybackStarted(false);
      setPlaying(false);
      // Same sentence as an unsupported engine, so the same consequence: a
      // screen that says the recap can't be played aloud may not go on offering
      // a play button underneath it.
      setAudioBlocked("unsupported");
      setError(t("podcast.noAudio"));
    }
  }

  // Ask the device what it can say — which also warms the voice list, so the
  // first play picks the good voice — and stop any narration when leaving the
  // page. The answer is kept this time: see `device`.
  //
  // And it is kept up to date. The first list is not the last one: Chrome and
  // Edge add their network voices after the installed ones, which is where
  // most of this app's languages come from on a desktop, and a language pack
  // can be installed with the tab open. The rows are disabled from `device`,
  // and the only other place that asks again is behind those rows — so a
  // verdict taken once here locked a Max subscriber out of a recap their
  // browser could read by then, and went on telling a student on the wall not
  // to buy, until a reload. Every `voiceschanged` replaces the answer.
  useEffect(() => {
    let alive = true;
    loadVoices().then((voices) => {
      if (alive) setDevice({ engine: hasSpeechEngine(), voices });
    });
    const unwatch = watchVoices((voices) => {
      if (alive) setDevice({ engine: hasSpeechEngine(), voices });
    });
    return () => { alive = false; unwatch(); stopSpeaking(); };
  }, []);

  useEffect(() => {
    // Retry starts a second load without cancelling the first, so the attempt
    // the student gave up on can land afterwards and write its own failure over
    // a screen that has already loaded. Nothing this run read reaches the
    // screen once the run has been replaced. See tests/stale-effect.test.ts.
    let alive = true;
    async function load() {
      const { data: userData, error: userError } = await sharedGetUser(supabase);
      if (!alive) return;
      // Signed out is the gate's job. A session read that *failed* is not that,
      // and it left `plan` null — the PlanUnknown branch below, whose loading
      // text then ran forever. Same flag as a failed plan read: we couldn't
      // find out, here is a retry.
      if (!userData.user) {
        if (isSessionOutage(userError)) {
          console.error("[podcast] couldn't read the session:", userError);
          setPlanFailed(true);
        }
        setLoadingPacks(false);
        return;
      }

      setUserId(userData.user.id);
      setEmail(userData.user.email ?? null);
      // Both columns in one read. `plan` is in the list because readProfile
      // resolves duplicate rows by plan rank, and without it the portal URL
      // could come off whichever row PostgREST happened to return first.
      const { row: profile, error: profileError } = await readProfile<{ plan?: string; customer_portal_url?: string }>(
        supabase, userData.user.id, "plan, customer_portal_url");
      if (!alive) return;
      // A null row with a null error is a real account with no profile yet, and
      // that is a free account. An error is not: this screen is behind the Max
      // wall, and the wall it would put in front of a Max subscriber sells Max.
      setPlanFailed(profileError !== null);
      if (profileError) { setLoadingPacks(false); return; }
      setPlan(profile?.plan ?? "free");
      setPortalUrl(profile?.customer_portal_url ?? null);

      // api_usage over the same UTC month the route counts — see
      // lib/usage-month.ts. The old podcast_usage table was only ever written
      // by a request that couldn't write it, so it never matched what the
      // server would allow; a browser-local month didn't either, for one day
      // out of every thirty.
      const { used, error: usageError } = await countThisMonth(supabase, userData.user.id, "podcast");
      if (!alive) return;
      if (usageError) {
        console.error("[podcast] couldn't read this month's usage:", usageError);
        setLoadFailed(true);
        setLoadingPacks(false);
        return;
      }
      setPodcastsUsed(used);

      // Exactly the Pack type above: a title and a number. The number is a
      // column where the database has one — see lib/pack-counts.ts — so the
      // widest read in the app is now one of the narrowest.
      const userId = userData.user.id;
      // Owned and shared, because a pack a study group shared is one of the
      // things a student would want on the walk home — see lib/study-packs.ts.
      // Paged inside the count fallback: PostgREST caps a select at 1000 rows
      // without saying so, and a pack that isn't on this list can't be turned
      // into an episode. `created_at` isn't drawn; it is the order the list
      // arrives in.
      const { rows, complete, error: packsError } = await readCounted((column) =>
        readOwnedAndShared<Pack>(supabase, userId, (scope) => {
          const q = supabase.from("packs").select(`id, title, created_at, ${column}`);
          return "ids" in scope ? q.in("id", scope.ids) : q.eq("user_id", scope.userId);
        })
      );
      if (!alive) return;
      if (packsError || !complete) {
        console.error("[podcast] couldn't load the packs:", packsError ?? "incomplete");
        setLoadFailed(true);
        setLoadingPacks(false);
        return;
      }
      setLoadFailed(false);
      setPacks(rows);
      // After the pack list and from it: a recap is only offered on a row, so
      // the list is also what says which stored ones still have a row to be
      // offered from. Only a complete list gets this far, which is what makes
      // it safe to let the read drop the rest.
      setRecaps(readRecaps(userId, rows.map((p) => p.id)));
      setLoadingPacks(false);
    }
    // Nothing used to be waiting on the far end of this promise, so a throw
    // anywhere inside left the screen on its spinner with no message and
    // nothing to press. See tests/loader-crash.test.ts.
    load().catch((e) => {
      console.error("[podcast] couldn't load the packs:", e);
      if (!alive) return;
      setLoadFailed(true);
      setLoadingPacks(false);
    });
    return () => { alive = false; };
  }, [reloadKey]);

  /**
   * One at a time — see lib/single-flight.ts. Two overlapping runs here also
   * race each other onto the screen: each sets `selectedPack`, so the second
   * click's title ends up above the first click's script.
   */
  const generateScript = useSingleFlight(runGenerateScript);

  async function runGenerateScript(pack: Pack) {
    // Read again rather than trusting the count taken when the page loaded.
    // Recaps spent on another device, or in the tab next to this one, happened
    // outside what this page knows — and this screen refuses on its own before
    // it asks anyone, so a stale count is a refusal made up out of an old
    // number. The meter above goes on saying "3 of 7" while the sentence under
    // it says the month is gone, and both are on the same screen.
    //
    // A count that can't be answered is not a month with nothing used: it goes
    // to the server, which meters this route with the service role and has the
    // last word. See lib/usage-month.ts.
    //
    // The device is asked again for the same reason, and before the count is:
    // the answer taken on mount can still be "not enumerated yet", and this
    // press is the last moment at which finding out costs nothing. Started
    // here and awaited below, so on the browsers that take their 1.2 seconds
    // over it the two waits overlap instead of adding up.
    const lang = speechLang(locale);
    const asked = loadVoices();
    let used = podcastsUsed;
    if (userId) {
      const { used: fresh, error: usageError } = await countThisMonth(supabase, userId, "podcast");
      // `fresh` is null on a failed read, and that must replace the old count.
      // Otherwise the server's spent-quota refusal can sit below a stale meter
      // that still claims another recap is available.
      setPodcastsUsed(fresh);
      if (usageError) {
        console.error("[podcast] couldn't count this month's recaps:", usageError);
      } else {
        used = fresh;
      }
    }
    // The screen's own copy of the refusal the server would give, so the
    // student isn't charged a round trip to be told no. Same key and same
    // number as `quota_podcast` resolves to, so both routes to this sentence
    // read the same.
    if (used !== null && used >= RECAP_QUOTA) {
      setError(t("errors.quotaPodcast", { quota: RECAP_QUOTA }));
      return;
    }
    // No voice for this language, or no engine: nothing is requested, so
    // nothing is counted against the month. The sentence is the one the picker
    // draws from `device`, which this has just brought up to date — said once,
    // by the screen, rather than a second time as an error.
    const found = { engine: hasSpeechEngine(), voices: await asked };
    setDevice(found);
    if (speechPrecheck(found.engine, found.voices, lang)) return;

    setSelectedPack(pack);
    setGenerating(true);
    setScript(null);
    setScriptTruncated(false);
    setError(null);
    setFailure(null);
    setPlaybackStarted(false);
    setPlaying(false);
    setProgress(0);
    // What the route refused with, for the catch: see `failure`.
    let refused: { code: string | null; message: string } | null = null;
    // Everything from here down is inside the try. What used to sit above it —
    // the cancel, and the three `.map`s below — is exactly the code a throw
    // could get out of without `generating` ever coming back down.
    try {
      stopSpeaking();
      // The text this recap is read from, fetched for the pack that was picked
      // rather than for every pack in the account — see lib/pack-content.ts.
      // A pack deleted in another tab since this list was drawn comes back
      // null with no error, which is the same sentence to the student and a
      // different line in the log.
      const { content, error: notesError } = await readPackNotes(supabase, pack.id);
      if (notesError || !content) {
        console.error("[podcast] couldn't load the pack to recap:", notesError);
        throw new UserFacingError(t("common.loadFailed"));
      }
      // Three array fields off a row that arrived over the network, already
      // checked on the way in: a pack saved by an older version of the
      // generator is one `.map` of undefined away from wedging the screen.
      const notes = [
        ...content.study_guide.map((s) => `${s.heading}: ${s.content}`),
        ...content.key_concepts.map((c) => `${c.term}: ${c.definition}`),
        ...content.flashcards.map((f) => `${f.question} - ${f.answer}`),
      ].join("\n");

      const res = await fetchWithDeadline("/api/podcast", {
        method: "POST",
        signal: leaveSignal(),
        headers: { "Content-Type": "application/json", ...(await getAuthHeaders()) },
        body: JSON.stringify({ notes, title: pack.title, language: locale }),
      }, { ms: AI_REQUEST_DEADLINE_MS, message: t("common.timedOut") });
      const r = await readApi<{ script: string; truncated?: boolean }>(res);
      if (!r.ok) {
        const message = apiErrorMessage(r, t, "errors.failed");
        refused = { code: r.code ?? null, message };
        throw new UserFacingError(message);
      }
      const data = r.data;
      setScript(data.script);
      // The language it was asked for in, taken before the request went out —
      // not `locale` read again here, which is whatever the interface is by
      // the time the answer lands.
      setScriptLang(lang);
      // Written down the moment it exists, before anything is read aloud: this
      // request has been counted against the month, and until this line the
      // only copy of what it bought was the `setScript` above. Kept in state
      // from what the store hands back, so the picker offers it again in this
      // visit even on a browser that refused the write.
      const kept = saveRecap(userId, pack.id, { script: data.script, truncated: data.truncated, lang });
      if (kept) setRecaps((prev) => ({ ...prev, [pack.id]: kept }));
      // Next to the player, never in `speak`. A script cut by the ceiling is
      // read aloud and then simply stops, with no sign-off — which sounds like
      // the audio broke rather than the script — and a note appended to the
      // text would itself be read out in the tutor's voice.
      if (data.truncated) setScriptTruncated(true);
      // Still null means the count never came back, and a recap on top of a
      // number we don't have is a number we still don't have. One more than
      // nothing is not one.
      setPodcastsUsed((prev) => (prev === null ? null : prev + 1));
      speak(data.script, lang);
    } catch (err) {
      console.error("[podcast] script request failed:", err);
      setError(userMessage(err, t("common.error")));
      setFailure(refused);
      setSelectedPack(null);
    } finally {
      // `generating` doesn't grey out a button on this screen — it replaces the
      // whole of it with "Generating…". Left true by a throw, that is the
      // podcast page from then on: no error, no pack list, nothing to press.
      setGenerating(false);
    }
  }

  // ▶ means one of two things and has to tell them apart: pick the narration
  // back up, or start it. `paused` alone can't — see canResume. Read alone it
  // stayed true after ⏸ then ⏹, so every ▶ for the rest of the visit resumed an
  // empty queue and the recap could not be played again — on the one screen
  // where getting it back costs the student a podcast off their monthly
  // allowance, and where ↩ Restart, being a stop followed by a play, was dead
  // for the same reason.
  function playScript() {
    if (typeof window === "undefined" || !window.speechSynthesis) return;
    if (canResume(window.speechSynthesis)) {
      window.speechSynthesis.resume();
      setPlaying(true);
    } else if (script) {
      speak(script, scriptLang);
    }
  }
  function pauseScript() {
    window.speechSynthesis?.pause();
    setPlaying(false);
  }
  function stopScript() {
    stopSpeaking();
    setPlaybackStarted(false);
    setPlaying(false);
    setProgress(0);
  }
  // Back to the picker. `recaps` is deliberately not in this list: the recap
  // on screen leaves the screen, and the row it came from goes on offering it.
  function resetAll() {
    stopScript();
    setSelectedPack(null);
    setScript(null);
    setScriptLang(null);
    setScriptTruncated(false);
    setProgress(0);
    setError(null);
  }

  /**
   * Open the player on a recap this account already has.
   *
   * Everything `runGenerateScript` does to put a script on screen, and none of
   * what it does to get one: no usage count, no pack read, no request, and the
   * meter is not touched, because nothing was spent. It is also not gated on
   * `spent` — the month running out is a reason not to write another recap, not
   * a reason to take away the seven already written. Nor on the device check
   * above: that one is about the language the interface is in, and a kept
   * recap is read in the language it was written in, which `speak` judges for
   * itself.
   */
  function listenAgain(pack: Pack) {
    const kept = recaps[pack.id];
    if (!kept) return;
    stopScript();
    setSelectedPack(pack);
    setScript(kept.script);
    setScriptTruncated(kept.truncated);
    setScriptLang(kept.lang ?? null);
    setError(null);
    speak(kept.script, kept.lang);
  }

  /**
   * A second read, from the top — and the screen goes back to not knowing.
   *
   * `setLoadingPacks(true)` is the part that was missing, and the PlanUnknown
   * retry below is where it cost something: a failed session read lowers the
   * flag on its way out and leaves `plan` null, so the retry that finally lands
   * a plan opened the picker with the packs still in flight and told a
   * subscriber with a full library to go and make their first pack. Written
   * once, here, because there are two buttons and the one nobody thinks about
   * is the one that gets it wrong; it cannot live in the effect, which is where
   * it belongs, because react-hooks/set-state-in-effect forbids that.
   *
   * The failure flags come down in the same click that raises the loading one,
   * and that is the half that was missing. "We couldn't load this" is a verdict
   * on a read that this click has just replaced, and neither flag is lowered
   * again until the *new* read answers — two round trips away when it is the
   * session read that failed. So pressing Retry changed nothing on screen: the
   * red banner stayed, the button stayed, and nothing anywhere said a second
   * attempt was under way. Both failure banners on this screen are drawn from
   * these flags and both hide the only pending line there is — the picker's
   * "Loading…" lives inside `!loadFailed`, and PlanUnknown draws its loading
   * text only when `failed` is false — so a stale flag isn't merely untrue, it
   * is what keeps the screen from saying it is trying.
   *
   * On the network where this button exists at all, that is a student tapping
   * a dead-looking control over and over on a screen they have paid for.
   */
  const retry = () => {
    setLoadFailed(false);
    setPlanFailed(false);
    setLoadingPacks(true);
    setReloadKey((k) => k + 1);
  };

  if (plan === null) return (
    <PlanUnknown failed={planFailed} onRetry={retry} />
  );

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-3xl items-center justify-between px-6 py-6">
        <Link href="/" className="relative tap flex min-w-0 items-center gap-2">
          <NavLogo size={40} />
          <span className="truncate text-xl font-semibold tracking-tight">Stydra</span>
        </Link>
        <Link href="/dashboard" className="btn-ghost inline-flex items-center px-4 py-2 text-sm">
          {t("podcast.myPacks")}
        </Link>
      </nav>

      {/* By rank. `plan !== "max"` walled every plan name this build hasn't
          heard of — including one sold above Max — while the route behind the
          wall would have let it straight through (see enforcePlanFeature). The
          unread case is caught above, so this never sees null. */}
      {planRank(plan) < planRank("max") ? (
        <UpgradeWall
          feature={t("podcast.wallFeature")}
          requiredPlan="max"
          currentPlan={plan}
          portalUrl={portalUrl}
          userId={userId}
          email={email}
          description={t("podcast.wallDesc")}
          note={voiceNote}
        />
      ) : (
        <main id="main" tabIndex={-1} className="mx-auto max-w-3xl px-6 pb-24 pt-8">
          <div className="mb-8">
            <h1 className="font-display text-3xl sm:text-4xl font-bold">{t("podcast.title")}</h1>
            <p className="mt-3 max-w-[var(--measure)] text-base leading-relaxed" style={{ color: S.prose }}>
              {t("podcast.subtitle")}
            </p>
          </div>

          {loadFailed && <LoadFailed onRetry={retry} />}

          {!selectedPack && !generating && !loadFailed && (
            <div>
              <div className="flex items-center justify-between mb-4">
                <p className="label">
                  {t("podcast.choosePack")}
                </p>
                {podcastsUsed !== null && <UsageMeter used={podcastsUsed} quota={RECAP_QUOTA} />}
              </div>

              {spent && (
                <div className="rounded-lg p-4 mb-4"
                  style={{ background: "color-mix(in srgb, #F87171 10%, var(--bg))", border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))" }}>
                  <p className="text-sm" style={{ color: "#F87171" }}>
                    {t("errors.quotaPodcast", { quota: RECAP_QUOTA })}
                  </p>
                </div>
              )}

              {/* Before the press rather than after it. Same box as the spent
                  month, because it is the same kind of sentence: why the rows
                  below will not write a recap. Not drawn over a spent month —
                  one reason at a time, and that one is the nearer. */}
              {voiceNote && !spent && (
                <div className="rounded-lg p-4 mb-4"
                  style={{ background: "color-mix(in srgb, #F87171 10%, var(--bg))", border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))" }}>
                  <p role="status" className="text-sm" style={{ color: "#F87171" }}>
                    {voiceNote}
                  </p>
                </div>
              )}

              {loadingPacks ? (
                <p className="text-center mt-16 text-sm" style={{ color: S.muted }}>{t("common.loading")}</p>
              ) : packs.length === 0 && (
                <div className="panel mt-12 p-8 text-center sm:p-10">
                  <p className="mx-auto max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>{t("podcast.noPacks")}</p>
                  <Link href="/upload" className="btn-glow mt-6 inline-flex items-center justify-center px-5 py-2.5 text-sm">
                    {t("podcast.createPackFirst")}
                  </Link>
                </div>
              )}

              <div className="rows">
                {packs.map((pack) => {
                  const about = (
                    <>
                      <Icon name="headphones" size={16} weight={2} className="shrink-0" />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium truncate" style={{ color: S.text }}>{pack.title}</span>
                        <span className="mt-1 block text-sm tnum" style={{ color: S.muted }}>
                          {t("podcast.packRecapMeta", { count: cardCount(pack) })}
                        </span>
                      </span>
                    </>
                  );
                  // A pack with a recap already written is two decisions, not
                  // one, so it stops being one big button: replaying what was
                  // bought costs nothing and is always allowed, and writing
                  // another spends one of the month's and is what `spent`
                  // switches off. As a single button the only thing a press
                  // could mean was "spend another".
                  if (recaps[pack.id]) return (
                    <div key={pack.id} className="py-4">
                      <div className="flex items-center gap-3">{about}</div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button onClick={() => listenAgain(pack)}
                          className="btn-glow px-4 py-2 text-sm">
                          {t("podcast.listenAgain")}
                        </button>
                        <button onClick={() => !closed && generateScript(pack)}
                          disabled={closed}
                          className="btn-ghost px-4 py-2 text-sm disabled:opacity-40 disabled:cursor-not-allowed">
                          {t("podcast.newRecap")}
                        </button>
                      </div>
                    </div>
                  );
                  return (
                    <button key={pack.id}
                      onClick={() => !closed && generateScript(pack)}
                      disabled={closed}
                      className="flex w-full items-center gap-3 py-4 text-left transition disabled:opacity-40 disabled:cursor-not-allowed"
                      style={{ borderColor: S.border }}
                      onMouseEnter={(e) => { if (!closed) e.currentTarget.style.borderColor = S.primary; }}
                      onMouseLeave={(e) => (e.currentTarget.style.borderColor = S.border)}>
                      {about}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {generating && (
            <div className="text-center mt-16">
              <div className="mx-auto mb-5 h-6 w-6 animate-spin rounded-full border-2" aria-hidden
                style={{ borderColor: S.border, borderTopColor: S.primary }} />
              <p className="font-medium" style={{ color: S.text }}>{t("podcast.generating")}</p>
              <p className="mt-1 text-sm" style={{ color: S.muted }}>{t("podcast.writingScript")}</p>
            </div>
          )}

          {error && !generating && (
            <div className="mt-4 rounded-lg px-4 py-3"
              style={{ background: "color-mix(in srgb, #F87171 10%, var(--bg))", border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))" }}>
              <p role="alert" className="text-sm" style={{ color: "#F87171" }}>{error}</p>
              <button onClick={resetAll} className="relative tap mt-2 text-xs underline underline-offset-4" style={{ color: S.accent }}>
                {t("podcast.goBack")}
              </button>
            </div>
          )}
          {/* Whose side an outage is on, once the health route has said there
              is one. Outside the red box: it is not a failure. */}
          {aiDown && <AiDownNote className="mt-3" text={t("errors.aiDownShort")} />}

          {script && selectedPack && !generating && (
            <div className="space-y-4">
              <div className="rounded-xl p-6" style={{ background: TINT, border: `1px solid ${TINT_BORDER}` }}>
                {playbackStarted && (
                  <div className="flex items-center gap-2 mb-1">
                    <div className="h-2 w-2 rounded-full"
                      style={{ background: playing ? S.primary : S.muted }} />
                    <p className="label">
                      {playing ? t("podcast.nowPlaying") : t("podcast.paused")}
                    </p>
                  </div>
                )}
                <h2 className="font-display text-2xl font-bold mt-1" style={{ color: S.text }}>{selectedPack.title}</h2>
                {!audioBlocked && (
                  <p className="text-sm mt-0.5" style={{ color: S.muted }}>{t("podcast.betaVoiceMeta")}</p>
                )}
                {scriptTruncated && <PartialAnswer />}

                {/* Everything below here is the audio: a runtime, a position, and
                    four controls that act on a narration. When the engine has
                    already said there is no narration to be had — the notice
                    above this card is that sentence — none of it is true, and
                    the buttons are inert into the bargain. The script itself
                    stays; it is the recap, and it is readable. */}
                {!audioBlocked && (
                <>
                <div className="mt-4 h-1.5 w-full rounded-full" style={{ background: S.border }}>
                  <div className="h-1.5 rounded-full transition-[width] duration-base"
                    style={{ width: `${progress}%`, background: S.primary }} />
                </div>
                <div className="flex justify-between text-xs mt-1 tnum" style={{ color: S.muted }}>
                  <span>{progress}%</span>
                  <span>{t("podcast.minRange")}</span>
                </div>

                <div className="mt-5 flex items-center gap-3">
                  {/* ⏸ is a claim that there is something to pause. Between the
                      queue and the browser's `start` event there isn't — that
                      gap is up to 1.2 seconds while the voice list loads, and
                      on a device with no working engine it never closes. ▶ is
                      the honest control there: pressing it starts the recap
                      rather than pausing a silence. */}
                  {!playbackStarted || !playing ? (
                    <button onClick={playScript}
                      className="btn-glow h-14 w-14 flex items-center justify-center text-2xl"
                      aria-label={t("podcast.play")}><span aria-hidden>▶</span></button>
                  ) : (
                    <button onClick={pauseScript}
                      className="btn-glow h-14 w-14 flex items-center justify-center text-2xl"
                      aria-label={t("podcast.pause")}><span aria-hidden>⏸</span></button>
                  )}
                  <button onClick={stopScript}
                    className="btn-ghost h-10 w-10 flex items-center justify-center text-lg"
                    aria-label={t("podcast.stop")}><span aria-hidden>⏹</span></button>
                  <button onClick={() => { stopScript(); setTimeout(playScript, 100); }}
                    className="btn-ghost h-10 w-10 flex items-center justify-center text-lg"
                    aria-label={t("podcast.restart")}><span aria-hidden>↩</span></button>
                  <span className="ml-auto text-xs px-3 py-1.5 rounded-full"
                    style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}>
                    {t("podcast.betaVoiceChip")}
                  </span>
                </div>
                </>
                )}
              </div>

              {/* Beta voice note — sets expectation + teases the upgrade */}
              {!audioBlocked && (
              <div className="rounded-xl p-4 flex items-start gap-3"
                style={{ background: TINT, border: `1px solid ${TINT_BORDER}` }}>
                <Icon name="warn" size={16} weight={2} className="mt-0.5 shrink-0" />
                <p className="text-xs leading-relaxed" style={{ color: S.muted }}>
                  <span style={{ color: S.accent, fontWeight: 600 }}>{t("podcast.betaTitle")}</span> {t("podcast.betaBody")}
                </p>
              </div>
              )}

              <div className="panel p-6">
                <p className="label mb-3">{t("podcast.scriptLabel")}</p>
                {/* The paragraphs it was written in, one element each. As a
                    single <p> the blank lines between them collapsed and a
                    three-minute script was one unbroken block. A line break
                    inside a paragraph is drawn (pre-line), and a word longer
                    than a phone is wide breaks instead of leaving the panel. */}
                <div className="max-w-[var(--measure)] space-y-4 text-base leading-relaxed"
                  style={{ color: S.prose, overflowWrap: "anywhere" }}>
                  {recapParagraphs(script).map((para, i) => (
                    <p key={i} className="whitespace-pre-line">{para}</p>
                  ))}
                </div>
              </div>

              <div className="flex gap-3">
                <button onClick={resetAll}
                  className="btn-ghost flex-1 px-5 py-3 text-sm">
                  {t("podcast.chooseAnother")}
                </button>
                <Link href={`/pack/${selectedPack.id}`}
                  className="btn-glow flex-1 px-5 py-3 text-sm text-center">
                  {t("podcast.studyThisPack")}
                </Link>
              </div>
            </div>
          )}
        </main>
      )}
    </div>
  );
}
