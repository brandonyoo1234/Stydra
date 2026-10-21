"use client";

import { supabase } from "@/lib/supabase";
import { sharedGetUser } from "@/lib/shared-user";
import { useState, useEffect, useRef, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import { DemoPackOffer } from "@/components/DemoPackOffer";
import { ownsAnyPack } from "@/lib/owns-pack";
import { useI18n } from "@/app/language-provider";
import {
  isUsernameTaken,
  readPlan,
  readProfile,
  saveProfileWithOptional,
  DUPLICATE_KEY,
} from "@/lib/profile";
import {
  attributionFields,
  attributionFromMetadata,
  attributionPayload,
  mergeAttribution,
  readAttribution,
} from "@/lib/attribution";
import { STORAGE_KEY, isLocale, type Locale } from "@/lib/i18n";
import { track } from "@/lib/pixel-boot";
import { useFunnelOnce } from "@/lib/use-funnel";
import { markRegistered } from "@/lib/first-pack";
import { authCheckResult } from "@/lib/auth-screen";
import { hereNow, safeInternalPath, signInHref } from "@/lib/safe-path";
import { useSingleFlight } from "@/lib/single-flight";
import { checkUsername, usernameFromEmail, withDigits, USERNAME_MAX } from "@/lib/username";
import type { User } from "@supabase/supabase-js";
import { type KeyedFieldMsg, soleFieldError } from "@/lib/field-error";
import { NOT_A_SENTENCE } from "@/lib/field-keyboard";
import { isSubmitEnter } from "@/lib/keyboard";
import { Icon } from "@/components/Icon";
import LoadFailed from "@/components/LoadFailed";
import { lookUpUsername } from "@/lib/username-lookup";
import { saveExamIntent } from "@/lib/exam-intent";
import { localDateKey } from "@/lib/dates";
import { TOPIC_MAX_CHARS, topicFits } from "@/lib/notes-limits";
import { savePendingTopic } from "@/lib/pending-topic";
import { onboardingWarmTargets, warmRoutes, whenIdle } from "@/lib/route-warm";
import { loadTutorChrome } from "@/app/loading-wrapper";
import {
  clearOnboardingDraft,
  namedAccountDestination,
  readOnboardingDraft,
  saveOnboardingDraft,
} from "@/lib/onboarding-draft";

// The plans step's own chunk, fetched only once a name is being saved: the name
// form is the first screen of every new account and carries none of the
// checkout code. See components/OnboardingPlans.tsx. The save warms it (see
// runSaveUsername), and until it arrives the step draws the plans' own empty
// frame, so the name form never gives way to a blank screen.
const OnboardingPlans = dynamic(() => import("@/components/OnboardingPlans"), {
  ssr: false,
  loading: () => <div aria-hidden className="min-h-[100dvh]" style={{ background: S.bg }} />,
});

/**
 * Where onboarding stands. 1 is the name form, "plans" the one-time plans
 * step a new account sees once its name is saved, 2 the first-pack step.
 */
type Step = 1 | "plans" | 2;

const TINT = "color-mix(in srgb, var(--primary) 10%, transparent)";
const TINT_BORDER = "color-mix(in srgb, var(--primary) 35%, transparent)";

function Onboarding() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Set when the user arrives from /claim: they already have a pack waiting, so
  // send them to it after the username step instead of the generic "what's next".
  const next = safeInternalPath(searchParams.get("next"));
  /**
   * Whether the pack they came for is already saved.
   *
   * /claim hands this screen `?next=/pack/<id>` after the insert lands, and
   * that visitor was reading "Choose your username" — a heading about a
   * thing they had not asked for, on a screen that never mentioned the one
   * they had. The pack is in their library by this point; the name is the
   * one step left, and the heading says both.
   */
  const packSaved = next?.startsWith("/pack/") ?? false;
  const { t, locale } = useI18n();
  const [username, setUsername] = useState("");
  const [userId, setUserId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<KeyedFieldMsg | null>(null);
  const [step, setStep] = useState<Step>(1);
  // The address the save read off the session, for the plans step's checkout
  // form. Null is not a broken state: the checkout is built without it.
  const [email, setEmail] = useState<string | null>(null);
  // Step 2's one question. Empty is a complete answer.
  const [examInput, setExamInput] = useState("");
  // Step 2's subject box, for the student with no notes in hand. Empty is not
  // an answer here: its button stays disabled until the route would take it.
  const [topic, setTopic] = useState("");
  // Whether the account owns any pack yet, the sample included, which is what
  // decides whether step 2 offers the sample. Null until the read answers, and
  // after one that failed. Asked as soon as the account is known rather than
  // when step 2 opens, so the answer is usually there before the screen is.
  const [ownsPack, setOwnsPack] = useState<boolean | null>(null);
  // What stands where the name form goes. `held` until the username read has
  // answered: the form's Continue writes a name and a language and reports a
  // registration, and it does not wait on that read — it finds the account in
  // storage — so a form drawn before the answer is a form a returning account
  // can overwrite itself with. `failed` when the read failed every time it was
  // asked, which puts a Retry there instead; `open` once the database has said
  // this account has no name (or the session read went unanswered: see the
  // effect below). And the press that asks the read again.
  const [nameForm, setNameForm] = useState<"held" | "failed" | "open">("held");
  const retryLookup = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    void ownsAnyPack(supabase, userId).then((owns) => { if (alive) setOwnsPack(owns); });
    return () => { alive = false; };
  }, [userId]);

  useEffect(() => {
    sharedGetUser(supabase).then(async ({ data, error: userError }) => {
      const { user } = data;
      // `{ user: null }` is two facts sharing one slot. It is the answer when
      // the session has genuinely ended, and it is also what comes back when
      // the question never reached the auth server at all — a connection that
      // never opened, a 502 from the platform, a rate limit, a body that
      // wasn't JSON. The reason lives in `error` and nowhere else, so a screen
      // that destructures it away is deciding on evidence it threw out.
      const session = authCheckResult(Boolean(user), userError);
      // With `?next=` still attached. This screen's whole query string is the
      // pack /claim just saved, and a bare /auth threw it away: the student
      // signed back in, landed on the dashboard, and the pack they made the
      // account to keep — saved, sitting in the list — was not what they were
      // shown. `hereNow` is the reason the query travels; `signInHref` is the
      // reason it is encoded rather than read as onboarding's own.
      if (session === "signedOut") { router.push(signInHref(hereNow())); return; }
      if (!user) {
        // Silence, not an answer — and this screen already knows what to do
        // with one: leave the form up. It is the first screen of a brand-new
        // account, autoFocused, and the student may well be typing into it
        // while this round-trip is still out; taking it away over one flaky
        // request costs them the box, the `?next=` pack behind it, and a trip
        // through a sign-in form they never needed. The save below resolves
        // the session for itself out of local storage, so a form standing on
        // an unanswered read still works.
        console.error("[onboarding] session lookup never got an answer:", userError);
        setNameForm("open");
        return;
      }
      // Someone who already has a username has nothing to do here, and this
      // screen is reachable by people who do: /auth now routes new accounts
      // through it on the way to wherever they were going, and Google sign-in
      // cannot tell a new account from a returning one, so it sends everyone.
      // Asking again is a wasted screen rather than a trap — the check below
      // excludes their own row, so retyping the name they already hold goes
      // through. What sending them past it saves is the other move: a student
      // who thinks the name is gone picks a different one, and that write
      // replaces the handle friend search and the leaderboard find them by.
      //
      // Only a read that answered decides it. A failed one used to fall
      // through to the form, on the theory that it cost one skippable screen.
      // It cost more: the form arrives with a suggested name in the box, and
      // Continue writes it — replacing the handle this account already had,
      // rewriting its language, and reporting a second complete_registration
      // from a device without the first one's mark. Every Google sign-in
      // passes here, on whatever connection it has. So a failed read is asked
      // again (lib/username-lookup.ts), and when it still fails the screen
      // says so with a Retry in place of the form; the form is for an account
      // the database has said has no name.
      let row: { username?: string | null } | null = null;
      for (;;) {
        const found = await lookUpUsername(async () => {
          const { row, error } = await readProfile<{ username?: string | null }>(
            supabase, user.id, "username"
          );
          return { row, error };
        });
        if (found.kind === "answered") { row = found.row; break; }
        setNameForm("failed");
        // Until Retry is pressed. Nothing else on the screen can be done
        // without knowing the answer, so there is nothing else to wait for.
        await new Promise<void>((resolve) => { retryLookup.current = resolve; });
        setNameForm("held");
      }
      if (row?.username) {
        // Unless they have not finished here. Step 2 sends a student away
        // to fetch their notes, and the tab that comes back is often a
        // reloaded one — which starts at step 1, finds the name saved a
        // minute ago, and used to leave for a dashboard with one button on
        // it, taking the subject box and the sample with it. A named
        // account that owns no pack and came for nothing in particular is
        // on step 2 (lib/onboarding-draft.ts); every other one goes where
        // it always went, and `?next=` is not asked about its library.
        const destination = await namedAccountDestination(next, () => ownsAnyPack(supabase, user.id));
        if (destination !== null) { router.replace(destination); return; }
        // Step 2 as the save leaves it — the name it greets them by, the
        // account id its buttons need — and with what they had typed. The
        // sample still waits on the read above this effect, which the
        // account id sets off: one answer decides that button, and it is
        // not this one. Nothing here reports a registration: that is the
        // save's, and this account has made it.
        const draft = readOnboardingDraft(user.id);
        setUsername(row.username);
        setExamInput(draft.exam);
        setTopic(draft.topic);
        setUserId(user.id);
        setStep(2);
        return;
      }
      // The database has answered, and this account has no name: the one
      // case the form is for.
      setNameForm("open");
      setUserId(user.id);
      // Only into an empty box. The input is autoFocused and this lands a
      // round trip after mount; a student already typing keeps what they
      // typed.
      const suggested = await freeNameFor(user);
      if (suggested) setUsername((typed) => typed || suggested);
      // The form is working and its reads are in; fetch the screens the next
      // press leads to (lib/route-warm.ts) while a name is being chosen.
      whenIdle(() => warmRoutes(router, onboardingWarmTargets(next, loadTutorChrome)));
    }).catch((e) => {
      // Not where a failed round-trip lands: supabase-js reports a dead
      // network, a 502 and a rate limit through the resolved value's `error`,
      // which is what the branch above reads. This is for the things that
      // throw instead — storage a browser refuses to read — and the outcome is
      // the same one, for the same reason: `userId` stays null, the form
      // stands, and the save resolves the session for itself.
      console.error("[onboarding] session lookup failed:", e);
      setNameForm((now) => (now === "held" ? "open" : now));
    });
    // No cancel flag. The only thing after the await is a navigation, and a
    // flag that can drop it is how /claim used to strand a new account.
  }, [router, next]);

  async function runSaveUsername() {
    // Validate and save the same string. This used to check availability on the
    // raw input and save the trimmed one, so "brandon " passed a check that
    // "brandon" would have failed and then collided on the unique index.
    // `checkUsername` hands back what it validated so the two can't drift again.
    const { name, error: rule } = checkUsername(username);
    if (rule) { setError({ type: "error", key: `onboarding.${rule}`, invalid: "onboarding-username" }); return; }

    setSaving(true);
    setError(null);
    try {
      // Fetch the plans step's chunk now, during the save's own round trips,
      // not once the step has flipped. Still a dynamic import(), so the name
      // form carries no checkout code; a paid account wastes one cached fetch,
      // and a failure is dropped because the dynamic() above fetches again.
      // Inside the try, like everything after setSaving(true): the busy flag
      // is cleared by the finally whatever this line does.
      import("@/components/OnboardingPlans").catch(() => {});

      // Not `userId`. That is filled by the effect above, one network round-trip
      // after mount, and the input below is autoFocused — a student who types a
      // name and presses Enter in the first second gets there first. The old
      // guard answered that race with "couldn't save your username", which was
      // a lie twice over: nothing had been tried, and pressing again a moment
      // later worked. On the first screen of a brand-new account.
      //
      // getSession() reads local storage instead of the network, so it has
      // already settled by the time a human can type, and a null from it means
      // the session is genuinely gone rather than out of reach — the same
      // reasoning, for the same reason, as app/upload/page.tsx.
      const { data: { session } } = await supabase.auth.getSession();
      const uid = session?.user?.id ?? userId ?? null;
      // Same reasoning as the effect above, and this one is worse to get wrong:
      // they have typed a username and pressed the button. Coming back to a
      // form with the box empty is bad enough without the pack going too.
      if (!uid) { router.push(signInHref(hereNow())); return; }
      // Step 2's sample-pack button is disabled until this lands.
      if (uid !== userId) setUserId(uid);

      // Their own row is not a collision, and this is the screen where the row
      // the check finds is most likely to be theirs: the redirect above is
      // best-effort, so a student whose profile read failed — or whose save
      // landed and whose response didn't — is sitting on this form with their
      // name already in `profiles`. Without the id they are told "that username
      // is taken" about themselves, every time they try, on the first screen of
      // a brand-new account with nothing else on it.
      const { taken, error: checkError } = await isUsernameTaken(supabase, name, uid);
      if (checkError || taken) {
        // A failed check isn't an available name. Saying so and letting them retry
        // beats sending them into the app with no username at all.
        setError({
          type: "error",
          key: checkError ? "onboarding.saveFailed" : "onboarding.usernameTaken",
          // Only "taken" is a verdict on the name. A check that couldn't
          // run says nothing about it, so it doesn't mark the box.
          invalid: checkError ? undefined : "onboarding-username",
        });
        return;
      }

      // Not a bare upsert: with no conflict target that inserts a second profile
      // row, and a duplicate profile row is what silently voids a subscription.
      // The error used to be discarded too, so a failed write still advanced the
      // user out of onboarding — and they arrived with no username, which is what
      // the leaderboard and friend search look you up by.
      // The advert that produced this account, resolved from the two stores
      // it can be in: this browser's own first touch, and the copy carried in
      // user metadata for the accounts whose confirmation email was opened
      // somewhere else. Written in the SAME call as the username — a second
      // write to `profiles` is how the duplicate rows that void subscriptions
      // got there — and dropped without complaint on a database that has not
      // had db/profile-attribution.sql run on it yet.
      const attribution = mergeAttribution(
        readAttribution(),
        attributionFromMetadata(session?.user?.user_metadata),
      );
      // The language goes in the required half, not the optional one: the
      // column is older than the attribution ones and the reminder cron reads
      // it on every run, so a database missing it is not a state this app has.
      const { error: saveError, degraded } = await saveProfileWithOptional(
        supabase,
        uid,
        { username: name, language: signupLanguage(session?.user?.user_metadata, locale) },
        attributionFields(attribution),
      );
      if (degraded) {
        console.warn(
          "[onboarding] attribution columns are missing — run db/profile-attribution.sql; " +
            "until then the username is saved and the campaign is not",
        );
      }
      if (saveError) {
        // Someone claimed the name between the check and the write.
        setError({
          type: "error",
          key: saveError.code === DUPLICATE_KEY ? "onboarding.usernameTaken" : "onboarding.saveFailed",
          invalid: saveError.code === DUPLICATE_KEY ? "onboarding-username" : undefined,
        });
        return;
      }

      // One account, one registration — but no longer only from here.
      //
      // This was the only line in the app a new account passed through, on the
      // reasoning that the email-confirm hop, the instant-email path and
      // Google OAuth all land on this form. True, and it counted the wrong
      // set: an account passes through this line only if it finishes, and the
      // one that signed up, kept its pack and shut the tab on the name form is
      // the account the campaign paid the most for. /claim reports that one,
      // where the pack lands. Firing at sign-up instead of either would count
      // a confirmation that never happened, and firing on first sign-in would
      // count returns.
      //
      // Which makes this the second reporter, and two reporters need a latch:
      // `markRegistered` is a per-account mark both share, so an account that
      // claimed a pack and then named itself thirty seconds later is one
      // CompleteRegistration and not two. It fails towards sending — see
      // lib/first-pack.ts — because a conversion Meta never hears is worse for
      // the budget than one it hears twice.
      //
      // The address and the id go with it. They are hashed — by
      // `lib/capi.ts` on the server's copy, by `crypto.subtle` before the
      // pixel's — and they are what carries attribution across the browser
      // switch that email confirmation puts in the middle of this funnel.
      if (markRegistered(uid)) {
        track("complete_registration", {
          locale,
          userId: uid,
          email: session?.user?.email ?? undefined,
          // Explicitly, rather than leaving it to the default in `trackFunnel`:
          // on the cross-device confirmation path this browser has no first
          // touch of its own, and the metadata copy is the only place the click
          // id exists. It is what lets Meta match this registration to the
          // advert — an unmatched CompleteRegistration teaches an ad set nothing.
          ...attributionPayload(attribution),
        });
      }

      // The plans, once, before the pack or step 2 — to an account the
      // database says is on Free. A paid or comped account is not sold a
      // second plan, and a plan read that failed is not taken as Free (see
      // readPlan), so both go straight on as they always did. The step is
      // shown from here and nowhere else: a named account never reaches this
      // save (the effect above sends it on), so it is once per account with
      // no mark to keep.
      setEmail(session?.user?.email ?? null);
      const plan = await readPlan(supabase, uid);
      if (plan === "free") {
        setStep("plans");
        return;
      }
      leaveNameStep();
    } catch (e) {
      // Whatever the calls above don't hand back as a value — storage a browser
      // refuses to read, a client that throws on a dead network. Every one of
      // them used to leave `saving` true, and the button is disabled while it
      // is: the screen stopped working and said nothing.
      console.error("[onboarding] username save failed:", e);
      setError({ type: "error", key: "onboarding.saveFailed" });
    } finally {
      setSaving(false);
    }
  }

  // Where a saved name goes on to: the pack /claim saved for them when there is
  // one, step 2 otherwise. The plans step's "Continue with Free" calls this,
  // and so does a save that skips the plans step.
  function leaveNameStep() {
    if (next) {
      router.replace(next);
      return;
    }
    setStep(2);
  }

  // Both of these write a row, and both used to be guarded by state that reads
  // false for a frame after the first call. `saving` never guarded the keyboard
  // at all: the Enter handler called straight through, and a held Enter key
  // auto-repeats about thirty times a second.
  //
  // Two overlapping saves is not two of the same write. `saveProfile` updates
  // and then inserts what the update didn't match, so two callers that both
  // find no row both insert one — and a second profiles row is the thing that
  // silently voids a subscription on every screen at once (see lib/upsert.ts).
  // db/profiles-unique.sql is the backstop and it is deployed now — but it is
  // a backstop on one database, and this screen ships to whichever one it is
  // served from, so this ref is still what stands there. Two overlapping demo
  // packs is milder and still wrong: a brand-new library opening with the same pack
  // twice, on the screen whose whole job is the first good impression.
  const saveUsername = useSingleFlight(runSaveUsername);

  /**
   * Step 2's subject box, sent to the screen that can build from it.
   *
   * /upload does the building — topic mode, the same route, the same quota —
   * and `?draft=topic` tells it the subject is waiting and to start. The
   * subject itself goes through lib/pending-topic.ts and never the address:
   * `funnel_events.path` keeps the query string of every page view, and what a
   * student typed into this box is theirs.
   *
   * The date goes first and the same way the "Create" button sends it. This
   * path is the one most likely to be a student's first pack, and the first
   * pack is the one lib/exam-intent.ts is holding the date for.
   *
   * A stash the browser would not keep sends them to plain /upload rather than
   * to a mark with nothing behind it — the notes form, which is where the
   * button above goes and so is somewhere they already chose not to go, but it
   * still has "Start from a topic" on it, and it is not a screen that says
   * "starting" and then does nothing.
   */
  function buildFromTopic() {
    if (!topicFits(topic)) return;
    if (examInput) saveExamIntent(userId, examInput);
    const waiting = savePendingTopic(userId, topic);
    router.push(waiting ? "/upload?draft=topic" : "/upload");
  }

  // What step 2 holds is kept for a reload and for nothing else. The fields
  // write it as they change; leaving the step by any of its doors — the notes
  // button, the subject, the sample — takes this screen down, and that is what
  // forgets it. A reload and a discarded tab run no cleanup, which is the
  // whole distinction: those are the two ways out that come back.
  useEffect(() => {
    if (step !== 2 || !userId) return;
    return () => clearOnboardingDraft(userId);
  }, [step, userId]);

  // Step 2 is where a new account goes after `complete_registration`, and it
  // used to be where its trail ended: nothing on this screen, /upload or
  // /dashboard wrote a row until a pack existed. Gated on the account id so the
  // row is tied to the account, and above the early return because a hook
  // below it would be called on some renders and not others.
  useFunnelOnce("page_view", step === 2 && userId !== null, {
    locale,
    userId: userId ?? undefined,
    refusalCode: "app_onboarding_step2",
  });

  if (step === "plans" && userId) {
    return <OnboardingPlans userId={userId} email={email} onContinue={leaveNameStep} />;
  }

  if (step === 2) {
    return (
      <main id="main" tabIndex={-1} className="min-h-screen font-sans flex items-center justify-center px-6 py-6"
        style={{ background: S.bg, color: S.text }}>
        {/* Tighter than step 1 on purpose. Three ways to a first pack now
            share this column, and the phone it has to fit is the one the paid
            traffic arrives on — 390×844, inside Instagram's browser — with the
            subject box and the sample both on screen before any scroll. So
            the air came out of the header and the exam panel, and no path was
            cut to make the room. The `py-6` is for the locales where the
            column still runs taller than the phone: it starts below the edge
            instead of on it. */}
        <div className="max-w-md w-full text-center">
          {/* Progress */}
          <div className="flex items-center justify-center gap-2 mb-5">
            <div className="h-1.5 w-8 rounded-full" style={{ background: S.primary }} />
            <div className="h-1.5 w-8 rounded-full" style={{ background: S.primary }} />
          </div>
          {/* Decoration, and the one piece of this column that can go without
              taking a word or a way in with it. Below 360px it does: at 320
              wide the headline, the sentence under it and both buttons wrap
              a line longer, and in French and Portuguese that put the sample
              button's bottom edge at 856 on an 844 screen. The progress bar
              and the "Account created" pill still open the screen. */}
          <div className="mb-5 hidden justify-center min-[360px]:flex">
            <Icon name="cap" size={28} weight={2} style={{ color: S.primary }} />
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 mb-3 text-xs font-medium"
            style={{ background: TINT, border: `1px solid ${TINT_BORDER}`, color: S.primary }}>
            <Icon name="check" size={16} weight={2.25} /> {t("onboarding.accountCreated")}
          </div>

          <h1 className="font-display text-3xl sm:text-4xl font-bold mb-2" style={{ color: S.text }}>
            {t("onboarding.youreIn", { name: "@@USERNAME@@" })
              .split("@@USERNAME@@")
              .map((part, i) => (i === 0 ? <span key={i}>{part}</span> : <span key={i}><span style={{ color: S.primary }}>@{username}</span>{part}</span>))}
          </h1>
          <p className="mx-auto mb-5 max-w-[var(--measure)] text-base leading-relaxed" style={{ color: S.prose }}>
            {t("onboarding.youreInSub")}
          </p>

          {/* One question, and it is the only one this screen asks.
              What was here was four features described to somebody who had
              signed up for them thirty seconds earlier — a screen that took a
              tap and gave nothing back. A date does the opposite: it is the
              only thing the app cannot work out for itself, and it is what the
              countdown, the study plan and the reminder email are all built
              out of. Optional, and skipped by leaving it empty rather than by
              a second button, because an empty date field already reads as
              "no answer" and a Skip control would make the question feel
              bigger than it is.

              It cannot be written yet: exam_dates is keyed by pack and there
              is no pack. lib/exam-intent.ts holds it until /upload has one. */}
          <div className="panel mb-4 p-4 text-left">
            <label htmlFor="onboarding-exam" className="label mb-2 block">
              {t("onboarding.examQuestion")}
            </label>
            <input
              id="onboarding-exam"
              type="date"
              value={examInput}
              min={localDateKey()}
              onChange={(e) => {
                setExamInput(e.target.value);
                saveOnboardingDraft(userId, { exam: e.target.value, topic });
              }}
              className="w-full rounded-lg px-3 py-2.5 text-sm outline-none"
              style={{ background: S.bg, border: `1px solid ${S.border}`, color: S.text }}
            />
            <p className="mt-2 text-sm leading-relaxed" style={{ color: S.prose }}>
              {t("onboarding.examWhy")}
            </p>
          </div>

          <button
            onClick={() => {
              // Best-effort by design — see lib/exam-intent.ts. A browser that
              // refuses to hold it costs the countdown on the first pack and
              // nothing else, and /upload asks again on the screen where the
              // pack exists.
              if (examInput) saveExamIntent(userId, examInput);
              router.push("/upload");
            }}
            className="btn-glow w-full min-h-11 px-5 py-3 text-sm">
            {t("onboarding.createFirst")}
          </button>

          <div className="my-3 flex items-center gap-3">
            <div className="h-px flex-1" style={{ background: S.border }} />
            <span className="label">{t("onboarding.or")}</span>
            <div className="h-px flex-1" style={{ background: S.border }} />
          </div>

          {/* The student with nothing in hand. The button above wants notes,
              a file, a photo or a link, and the only other thing this screen
              used to offer was somebody else's sample — so that is what a new
              account with no notes took, and a sample is not a subject they
              are studying. /upload has built from a subject alone since topic
              mode landed, but it was one screen past the moment somebody
              decides whether to stay, under an underlined line. The question
              is asked here instead, in /upload's own words, and the answer is
              carried there rather than asked for again.

              Below the notes button, not above it: a pack from their own
              notes is still the better pack, and topic mode says so on the
              screen it opens. Enter submits only when the button would, with
              an input method's Enter left to the input method. */}
          <div className="text-left">
            <label htmlFor="onboarding-topic" className="label mb-2 block">
              {t("uploads.topicLabel")}
            </label>
            <input
              id="onboarding-topic"
              type="text"
              value={topic}
              onChange={(e) => {
                setTopic(e.target.value);
                saveOnboardingDraft(userId, { exam: examInput, topic: e.target.value });
              }}
              maxLength={TOPIC_MAX_CHARS}
              enterKeyHint="go"
              onKeyDown={(e) => { if (isSubmitEnter(e) && topicFits(topic)) buildFromTopic(); }}
              placeholder={t("uploads.topicPlaceholder")}
              className="min-h-11 w-full rounded-lg px-4 py-2.5 text-base outline-none"
              style={{ background: S.surface, border: `1px solid ${S.border}`, color: S.text }}
            />
            <button
              type="button"
              onClick={buildFromTopic}
              disabled={!topicFits(topic)}
              className="btn-ghost mt-2 w-full min-h-11 px-4 py-2 text-sm disabled:opacity-50">
              {t("onboarding.buildFromTopic")}
            </button>
          </div>

          {/* Only to an account that owns no pack, the sample included, which
              is how /upload has offered it for as long as it has: the button
              inserts a pack, and an account that already holds one has either
              made its own or taken this one. This screen is not only reached
              by brand-new accounts: an unanswered session read leaves the
              form up for an account that may already have a name, and an
              account can build on /upload before it ever names itself. Not while the read
              is out and not after it failed: `false`, not "not true". The
              divider and the line under the button go with it. */}
          {ownsPack === false && (
            <>
              <div className="my-3 flex items-center gap-3">
                <div className="h-px flex-1" style={{ background: S.border }} />
                <span className="label">{t("onboarding.or")}</span>
                <div className="h-px flex-1" style={{ background: S.border }} />
              </div>

              {/* The third door keeps the date as the other two do. Not onto
                  the sample: it waits for the first pack they build, which is
                  the one the answer was about. */}
              <DemoPackOffer
                userId={userId}
                onOpen={() => {
                  if (examInput) saveExamIntent(userId, examInput);
                }}
              />
              <p className="mx-auto mt-3 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>
                {t("onboarding.noNotesHint")}
              </p>
            </>
          )}
        </div>
      </main>
    );
  }

  return (
    <main id="main" tabIndex={-1} className="min-h-screen font-sans flex items-center justify-center px-6"
      style={{ background: S.bg, color: S.text }}>
      <div className="max-w-md w-full">
        {/* Progress */}
        <div className="flex items-center justify-center gap-2 mb-6">
          <div className="h-1.5 w-8 rounded-full" style={{ background: S.primary }} />
          <div className="h-1.5 w-8 rounded-full" style={{ background: S.border }} />
        </div>
        <div className="text-center mb-8">
          <div className="flex justify-center mb-2"><NavLogo size={56} /></div>
          {/* Three sentences for three states, and the middle one is the
              common case. The box is pre-filled from the address they signed
              up with (freeNameFor, at the foot of this file), so "Choose your
              username" described a decision the screen had already made for
              them — and the line under it sold friend search, which is not
              what anybody made this account for thirty seconds ago. Naming
              what happened instead makes Continue the obvious single tap it
              always was.

              `chooseUsername` still has a job: when the suggestion came back
              empty the box really is theirs to fill, and claiming we picked
              something would be a sentence contradicted by the field under
              it.

              None of the three while the username read is out or after it
              failed: "Choose your username" over a returning account that
              already has one is the sentence that invited it to pick
              another. The pack heading is true either way. */}
          {(packSaved || nameForm === "open") && (<>
          <h1 className="font-display text-3xl sm:text-4xl font-bold" style={{ color: S.text }}>
            {packSaved
              ? t("onboarding.packSavedHeading")
              : username
                ? t("onboarding.namePicked")
                : t("onboarding.chooseUsername")}
          </h1>
          <p className="mx-auto mt-3 max-w-[var(--measure)] text-base leading-relaxed" style={{ color: S.prose }}>
            {packSaved
              ? t("onboarding.packSavedSub")
              : username
                ? t("onboarding.namePickedSub")
                : t("onboarding.chooseUsernameSub")}
          </p>
          </>)}
        </div>

        {nameForm === "failed" && (
          // In place of the form, not above it: its Continue would write a
          // name over one this account may already have.
          <LoadFailed onRetry={() => {
            const retry = retryLookup.current;
            retryLookup.current = null;
            retry?.();
          }} />
        )}
        {nameForm === "held" && (
          // Nor while the read is out. Continue finds the account in storage
          // and would not wait for the answer, and three slow asks of it can
          // take most of a minute on the data this screen is opened on.
          <div className="panel p-8 text-center text-sm" role="status" style={{ color: S.muted }}>
            {t("common.loading")}
          </div>
        )}
        {nameForm === "open" && (
        <div className="panel p-8">
          <label htmlFor="onboarding-username" className="block text-sm font-medium mb-2" style={{ color: S.accent }}>
            {t("onboarding.username")}
          </label>
          <div className="flex items-center rounded-lg overflow-hidden mb-2"
            style={{ background: S.bg, border: `1px solid ${S.border}` }}>
            <span className="px-4 text-sm" style={{ color: S.muted }}>@</span>
            <input
              id="onboarding-username"
              type="text"
              autoComplete="username"
              {...NOT_A_SENTENCE}
              enterKeyHint="go"
              value={username}
              onChange={(e) => { setUsername(e.target.value.toLowerCase()); setError(null); }}
              {...soleFieldError(error, "onboarding-username", "onboarding-username-msg")}
              onKeyDown={(e) => { if (isSubmitEnter(e)) void saveUsername(); }}
              placeholder={t("onboarding.usernamePlaceholder")}
              maxLength={USERNAME_MAX}
              className="min-w-0 flex-1 py-3 pr-4 text-sm bg-transparent outline-none"
              style={{ color: S.text }}
              autoFocus
            />
          </div>
          <p className="text-xs mb-6" style={{ color: S.muted }}>
            {t("onboarding.usernameRule")}
          </p>

          {error && (
            <p id="onboarding-username-msg" role="alert" className="mb-4 rounded-lg px-4 py-3 text-sm"
              style={{ background: "color-mix(in srgb, #F87171 10%, var(--bg))", border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))", color: "#F87171" }}>
              {t(error.key, error.vars)}
            </p>
          )}

          <button
            onClick={() => void saveUsername()}
            disabled={saving || !username.trim()}
            className="btn-glow w-full min-h-11 px-5 py-3 text-sm disabled:opacity-50">
            {saving ? t("onboarding.saving") : t("onboarding.continue")}
          </button>
        </div>
        )}
      </div>
    </main>
  );
}


/**
 * The language to write on the profile row, most trustworthy evidence first.
 *
 * It has to be written somewhere, and this is the only write a new account is
 * guaranteed to pass through — `setLocale` in app/language-provider.tsx is the
 * app's other writer, and a visitor who arrives on `/try?lang=si` from the
 * advert never touches the picker, so it never runs for them. Until it was
 * written here the column stayed empty and every retention email
 * app/api/cron/reminders/route.ts sends went out in English, to an account
 * made in Sinhala.
 *
 *  1. What this browser was told. `?lang=` from the advert and a pick from the
 *     language menu both land in the same localStorage key, and the second one
 *     is the later word from the same person.
 *  2. What the sign-up carried. app/auth/page.tsx copies the language into
 *     Supabase user metadata beside the campaign, which is the one store that
 *     survives a confirmation link opened in another browser — where 1 holds
 *     nothing at all.
 *  3. What this page is being read in, which is the browser's own language, or
 *     a preference already synced off the profile row by the provider.
 */
function signupLanguage(metadata: unknown, reading: Locale): Locale {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (isLocale(stored)) return stored;
  } catch {
    // storage blocked (incognito) — the two answers below are just as true
  }
  const carried = (metadata as { language?: unknown } | null | undefined)?.language;
  if (typeof carried === "string" && isLocale(carried)) return carried;
  return reading;
}

/**
 * What /onboarding is before its JavaScript lands.
 *
 * Same boundary as /auth and for the same reason — `useSearchParams` suspends,
 * so the prerender ships the fallback. This one was less stark than /auth's
 * because the wordmark survives above it, but it still served a screen with no
 * statement on it at all, which reads as a page that stopped rather than one
 * that is working. This is the first screen of a brand-new account, arrived at
 * seconds after somebody typed a password, so "did that work?" is exactly the
 * question in the reader's head; the mark and the loading line answer it.
 *
 * It borrows the real screen's frame — the same centred column, the same
 * two-step progress dots with the first one filled — so the page that replaces
 * it lands in the same place rather than jumping.
 */
function OnboardingLoading() {
  const { t } = useI18n();
  return (
    <main id="main" tabIndex={-1} className="min-h-screen font-sans flex items-center justify-center px-6"
      style={{ background: S.bg, color: S.text }}>
      <div className="max-w-md w-full text-center">
        <div className="flex items-center justify-center gap-2 mb-6">
          <div className="h-1.5 w-8 rounded-full" style={{ background: S.primary }} />
          <div className="h-1.5 w-8 rounded-full" style={{ background: S.border }} />
        </div>
        <div className="flex justify-center mb-2"><NavLogo size={56} /></div>
        <p className="mt-4 text-sm" style={{ color: S.muted }} role="status">
          {t("common.loading")}
        </p>
      </div>
    </main>
  );
}

export default function OnboardingPage() {
  return (
    <Suspense fallback={<OnboardingLoading />}>
      <Onboarding />
    </Suspense>
  );
}

/**
 * A name they can keep, so the step above is a confirmation rather than an
 * invention — or null, when there is nothing to vouch for.
 *
 * That form is the one screen every new account stops at, and for the
 * visitor who came from /claim it stands between them and the pack they just
 * made an account to keep. It asked them to think of something. The address
 * they signed up with already names them, so that goes in the box, checked
 * against the same index the save checks, with digits on the end when
 * somebody else got there first — and one more try after that, because the
 * save will say "taken" itself if a third holder exists, and a suggestion
 * that arrives having been refused is worse than an empty box.
 *
 * The validation on the way out is unchanged: whatever is in the box, theirs
 * or this, goes through `checkUsername` and the availability check before it
 * is saved. A check that fails to run suggests nothing rather than something
 * it couldn't vouch for.
 *
 * Last in the file, not first, on purpose. The save's availability check is
 * the one that matters, and tests/own-username.test.ts reads the first call
 * in this file as that one.
 */
async function freeNameFor(user: User): Promise<string | null> {
  const base = usernameFromEmail(user.email);
  if (!base) return null;
  const candidates = [base, withDigits(base, 2), withDigits(base, 3)];
  // All three at once. They were asked one after another, behind a session
  // read and a profile read that are themselves serial — so on the connection
  // this funnel's traffic actually arrives on, the last screen before the
  // dashboard sat with an empty box for four round trips before it could
  // suggest anything. The three questions do not depend on each other's
  // answers, so nothing is lost by asking them together, and the wait becomes
  // the slowest of the three rather than their sum.
  const checks = await Promise.all(
    candidates.map((candidate) => isUsernameTaken(supabase, candidate, user.id)),
  );
  const free = candidates.find((_, i) => !checks[i].error && !checks[i].taken);
  if (free) return free;
  // A check that failed is not a name that is taken, and it used to be read as
  // one: any error at all emptied the box. The save's own availability check
  // runs on whatever is in it and refuses a name somebody else holds, with the
  // message for exactly that — so offering an unverified name costs a student
  // one correction in the worst case, and the alternative costs every student
  // on a bad connection the whole suggestion.
  return candidates.find((_, i) => checks[i].error) ?? null;
}