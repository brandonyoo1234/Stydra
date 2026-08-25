"use client";

import { supabase } from "@/lib/supabase";
import { useState, useEffect, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import { demoPack } from "@/lib/demo-pack";
import { useI18n } from "@/app/language-provider";
import {
  isUsernameTaken,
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
import { track } from "@/lib/pixel-boot";
import { authCheckResult } from "@/lib/auth-screen";
import { hereNow, safeInternalPath, signInHref } from "@/lib/safe-path";
import { useSingleFlight } from "@/lib/single-flight";
import { checkUsername, USERNAME_MAX } from "@/lib/username";
import { type KeyedFieldMsg, soleFieldError } from "@/lib/field-error";
import { NOT_A_SENTENCE } from "@/lib/field-keyboard";
import { isSubmitEnter } from "@/lib/keyboard";
import { Icon, type IconName } from "@/components/Icon";


function Onboarding() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Set when the user arrives from /claim: they already have a pack waiting, so
  // send them to it after the username step instead of the generic "what's next".
  const next = safeInternalPath(searchParams.get("next"));
  const { t, locale } = useI18n();
  const [username, setUsername] = useState("");
  const [userId, setUserId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<KeyedFieldMsg | null>(null);
  const [step, setStep] = useState(1);
  const [openingDemo, setOpeningDemo] = useState(false);
  /**
   * The demo pack's own failure, kept apart from `error`.
   *
   * `error` is attached to the username box with `soleFieldError`, which
   * describes that input by whatever the state holds — so anything written into
   * it is, to a screen reader, a statement about the name the student typed.
   * "We couldn't open the sample pack" is not that. It does not reach the box
   * today, because step 2 is only entered through a save that cleared `error`
   * on its way in and nothing goes back to step 1; the same line on /settings
   * did reach the box it did not belong to, and this is the shape that got it
   * there. One slot, one thing it is about.
   */
  const [demoError, setDemoError] = useState<KeyedFieldMsg | null>(null);

  useEffect(() => {
    supabase.auth.getUser().then(async ({ data, error: userError }) => {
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
      // A failed read falls through to the form rather than blocking: showing
      // it to someone who didn't need it costs one skippable screen, and the
      // save below handles a name that turns out to be taken.
      try {
        const { row } = await readProfile<{ username?: string | null }>(
          supabase, user.id, "username"
        );
        if (row?.username) { router.replace(next ?? "/dashboard"); return; }
      } catch (e) {
        console.error("[onboarding] username lookup failed:", e);
      }
      setUserId(user.id);
    }).catch((e) => {
      // Not where a failed round-trip lands: supabase-js reports a dead
      // network, a 502 and a rate limit through the resolved value's `error`,
      // which is what the branch above reads. This is for the things that
      // throw instead — storage a browser refuses to read — and the outcome is
      // the same one, for the same reason: `userId` stays null, the form
      // stands, and the save resolves the session for itself.
      console.error("[onboarding] session lookup failed:", e);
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
      const { error: saveError, degraded } = await saveProfileWithOptional(
        supabase,
        uid,
        { username: name },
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

      // One account, one registration. This is the only line in the app that
      // every new account passes through exactly once: the email-confirm hop,
      // the instant-email path and Google OAuth all land on this form, and the
      // effect above sends anyone who already has a username away before they
      // can reach it. Firing at sign-up instead would count a confirmation
      // that never happened, and firing on first sign-in would count returns.
      //
      // The address and the id go with it. They are hashed — by
      // `lib/capi.ts` on the server's copy, by `crypto.subtle` before the
      // pixel's — and they are what carries attribution across the browser
      // switch that email confirmation puts in the middle of this funnel.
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

      if (next) {
        router.replace(next);
        return;
      }
      setStep(2);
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

  // Instant activation: create a complete, ready-made pack and drop the user
  // straight into it — flipping real flashcards in ~1s, no generation wait.
  async function runOpenDemoPack() {
    if (!userId) return;
    setOpeningDemo(true);
    setDemoError(null);
    try {
      // In their language, and awaited before the insert rather than after it:
      // this row is the account's library from here on, and a pack written in
      // English is written in English for good.
      const pack = await demoPack(locale);
      const { data, error: insErr } = await supabase
        .from("packs")
        .insert({
          user_id: userId,
          title: pack.title,
          study_guide: pack.study_guide,
          key_concepts: pack.key_concepts,
          flashcards: pack.flashcards,
        })
        // The id, which is the whole of what the push below needs. A bare
        // select asks for the row, so the demo pack this line just wrote was
        // sent back down again — on the last screen of signup, where the
        // student is waiting on a button that says "Opening…".
        .select("id")
        .single();
      if (insErr || !data) {
        setDemoError({ type: "error", key: "onboarding.demoFailed" });
        return;
      }
      router.push(`/pack/${data.id}`);
    } catch (e) {
      // A throw left the button disabled with "Opening…" on it — and this is
      // the only thing to press on the last screen of signup, so the account
      // was finished before it started.
      console.error("[onboarding] demo pack insert failed:", e);
      setDemoError({ type: "error", key: "onboarding.demoFailed" });
    } finally {
      // Cleared even on the path that navigates away: the push is a promise
      // this doesn't wait on, and the screen is still here until it lands.
      setOpeningDemo(false);
    }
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
  const openDemoPack = useSingleFlight(runOpenDemoPack);

  if (step === 2) {
    return (
      <main id="main" tabIndex={-1} className="min-h-screen font-sans flex items-center justify-center px-6"
        style={{ background: S.bg, color: S.text }}>
        <div className="max-w-md w-full text-center">
          {/* Progress */}
          <div className="flex items-center justify-center gap-2 mb-6">
            <div className="h-1.5 w-8 rounded-full" style={{ background: S.primary }} />
            <div className="h-1.5 w-8 rounded-full" style={{ background: S.primary }} />
          </div>
          {/* Glow orb */}
          <div className="relative flex justify-center mb-8">
            <div className="absolute h-32 w-32 rounded-full"
              style={{ background: "radial-gradient(circle, color-mix(in srgb, var(--primary) 25%, transparent), transparent 70%)", filter: "blur(20px)" }} />
            <Icon name="cap" size={48} weight={1.3} className="relative" style={{ color: S.primary }} />
          </div>

          <div className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 mb-4 text-xs font-medium"
            style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}`, color: S.primary }}>
            <Icon name="check" size={16} weight={2.25} /> {t("onboarding.accountCreated")}
          </div>

          <h1 className="text-3xl font-semibold tracking-tight mb-2" style={{ color: S.text }}>
            {t("onboarding.youreIn", { name: "@@USERNAME@@" })
              .split("@@USERNAME@@")
              .map((part, i) => (i === 0 ? <span key={i}>{part}</span> : <span key={i}><span style={{ color: S.primary }}>@{username}</span>{part}</span>))}
          </h1>
          <p className="text-base mb-8" style={{ color: S.muted }}>
            {t("onboarding.youreInSub")}
          </p>

          {/* What happens next */}
          <div className="rounded-2xl p-5 text-left mb-6" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
            <p className="text-xs font-semibold uppercase tracking-wide mb-4" style={{ color: S.muted }}>
              {t("onboarding.whatHappens")}
            </p>
            <div className="space-y-4">
              {[
                { icon: "cards" as IconName, title: t("onboarding.feat1Title"), desc: t("onboarding.feat1Desc") },
                { icon: "book" as IconName, title: t("onboarding.feat2Title"), desc: t("onboarding.feat2Desc") },
                { icon: "brain" as IconName, title: t("onboarding.feat3Title"), desc: t("onboarding.feat3Desc") },
                { icon: "target" as IconName, title: t("onboarding.feat4Title"), desc: t("onboarding.feat4Desc") },
              ].map((item) => (
                <div key={item.title} className="flex items-start gap-3">
                  <Icon name={item.icon} size={20} className="mt-0.5" style={{ color: S.primary }} />
                  <div>
                    <p className="text-sm font-medium" style={{ color: S.text }}>{item.title}</p>
                    <p className="text-xs mt-0.5" style={{ color: S.muted }}>{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <button
            onClick={() => router.push("/upload")}
            className="w-full rounded-full py-4 text-base font-medium transition"
            style={{ background: S.primary, color: S.primaryDark, fontWeight: 700 }}>
            {t("onboarding.createFirst")}
          </button>

          <div className="my-4 flex items-center gap-3">
            <div className="h-px flex-1" style={{ background: S.border }} />
            <span className="text-xs" style={{ color: S.muted }}>{t("onboarding.or")}</span>
            <div className="h-px flex-1" style={{ background: S.border }} />
          </div>

          <button
            onClick={() => void openDemoPack()}
            disabled={openingDemo || !userId}
            className="w-full rounded-full py-3.5 text-sm font-medium transition flex items-center justify-center gap-2 disabled:opacity-50"
            style={{ border: `1px solid ${S.border}`, color: S.accent }}>
            {openingDemo ? t("onboarding.openingSample") : t("onboarding.studyReadyMade")}
          </button>
          {demoError && (
            <p role="alert" className="mt-3 text-xs" style={{ color: "#F87171" }}>{t(demoError.key, demoError.vars)}</p>
          )}
          <p className="mt-3 text-xs" style={{ color: S.muted }}>
            {t("onboarding.noNotesHint")}
          </p>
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
          <h1 className="text-3xl font-semibold tracking-tight" style={{ color: S.text }}>
            {t("onboarding.chooseUsername")}
          </h1>
          <p className="mt-2 text-sm" style={{ color: S.muted }}>
            {t("onboarding.chooseUsernameSub")}
          </p>
        </div>

        <div className="rounded-2xl p-8" style={{ background: S.surface, border: `1px solid ${S.border}` }}>
          <label htmlFor="onboarding-username" className="block text-sm font-medium mb-2" style={{ color: S.accent }}>
            {t("onboarding.username")}
          </label>
          <div className="flex items-center rounded-2xl overflow-hidden mb-2"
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
              className="flex-1 py-3 pr-4 text-sm bg-transparent outline-none"
              style={{ color: S.text }}
              autoFocus
            />
          </div>
          <p className="text-xs mb-6" style={{ color: S.muted }}>
            {t("onboarding.usernameRule")}
          </p>

          {error && (
            <p id="onboarding-username-msg" role="alert" className="mb-4 rounded-xl px-4 py-3 text-sm"
              style={{ background: "color-mix(in srgb, #F87171 10%, var(--bg))", border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))", color: "#F87171" }}>
              {t(error.key, error.vars)}
            </p>
          )}

          <button
            onClick={() => void saveUsername()}
            disabled={saving || !username.trim()}
            className="w-full rounded-full py-3.5 text-sm font-medium transition disabled:opacity-50"
            style={{ background: S.primary, color: S.primaryDark, fontWeight: 700 }}>
            {saving ? t("onboarding.saving") : t("onboarding.continue")}
          </button>
        </div>
      </div>
    </main>
  );
}

export default function OnboardingPage() {
  return (
    <Suspense>
      <Onboarding />
    </Suspense>
  );
}