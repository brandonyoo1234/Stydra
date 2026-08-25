"use client";

/**
 * Landing spot after signing up from the public /try demo: saves the pack the
 * visitor already watched being built to their brand-new account, so the first
 * thing they see logged in is their own material — not an empty dashboard.
 *
 * Reached as /auth?redirect=/claim. Handles the OAuth round-trip too: the
 * Supabase browser client exchanges the code on mount, so we listen for the
 * session rather than reading it once.
 *
 * This screen is the last thing standing between a stranger who liked the demo
 * and an account with something in it, so nothing here may end in a dead stop:
 * every path lands them on a pack, on onboarding, on /upload, or on a failure
 * they can retry. It used to have three ways to stop dead —
 *
 *   1. `t` was an effect dependency. LanguageProvider resolves the locale in
 *      its own effect *after* mount, which gives `t` a new identity, which
 *      re-ran this effect and set its `cancelled` flag while the insert was in
 *      flight. The pack was saved and the navigation was thrown away, so a new
 *      account sat on "Saving your pack…" for as long as they were willing to
 *      wait. The race is gone rather than patched: the failure state is a flag
 *      now, translated at render, so the effect depends on nothing that
 *      changes; and nothing cancels the navigation, because a pack that is
 *      already in the database is a pack the student should be looking at.
 *   2. Nothing caught a throw. A dropped connection during the insert left
 *      `claiming` latched on with no error shown and no way back.
 *   3. There was no retry. `claiming.current = false` on the failure path was
 *      written for one and nothing ever called it — the only way out was
 *      "build a new pack", which throws away the one they came here with.
 *
 * And one way of ending somewhere worse than a dead stop: `if (!pending)`
 * replaced to /upload directly, skipping the username step every other exit
 * from this screen goes through. A brand-new account with no username is one
 * the friends list, the leaderboard and shared packs never work for, and
 * nothing anywhere asks again — see `landingFor` in lib/safe-path.ts.
 * It also said nothing: they signed up to keep a pack and were shown a blank
 * form, which is why that exit carries a reason with it now.
 *
 * There are three exits, not two, and the third was still doing it: "Build a
 * new pack" on the failure card, a plain <Link href="/upload">. Same account,
 * same missing username, and reached by the student whose first minute here
 * had already gone wrong — the insert failed, and the one control that isn't
 * "try again" walked them out of the flow that asks. All three go through
 * `land` now, and tests/public-exits.test.ts no longer has to excuse a
 * protected href on this page, because there isn't one.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import { useI18n } from "@/app/language-provider";
import { readPendingPack, clearPendingPack } from "@/lib/pending-pack";
import { readProfile } from "@/lib/profile";
import { landingFor, signInHref } from "@/lib/safe-path";
import { trackFirstPack } from "@/lib/first-pack";

export default function ClaimPage() {
  const router = useRouter();
  const { t } = useI18n();
  // A flag, not a message. The string is looked up at render so it follows the
  // locale, and so this component's effect never depends on `t`.
  const [failed, setFailed] = useState(false);
  // Claiming inserts a row, so it must never run twice (auth events can fire
  // more than once during the OAuth exchange).
  const claiming = useRef(false);
  // Whether anyone turned up at all, which is the only question the four-second
  // fallback below is entitled to ask. It used to ask `claiming`, and those are
  // not the same question: `claiming` comes back down on a failed insert, on
  // purpose, so the retry button can work. So a failure inside four seconds —
  // an offline phone, a policy refusal, anything fast — read as "nobody is
  // here", and a student who was signed in got sent to sign in: the retry
  // wiped off the screen, and /auth seeing their session and replacing straight
  // back to here. Round and round, four seconds a lap, for as long as the
  // insert kept failing, on the first screen of a brand-new account.
  //
  // It only ever goes up. That is what makes it answerable later, which is when
  // the fallback asks.
  const arrived = useRef(false);
  // Kept so the retry button knows whose account to save into without waiting
  // on another session read.
  const claimedBy = useRef<{ id: string; created: string } | null>(null);

  /**
   * Send an account on to `next` — through onboarding first if it hasn't a
   * username yet.
   *
   * Its own callback because there are two ways off this screen and only one of
   * them used to ask. The pack that saved went `username ? pack : onboarding`.
   * The visitor who turned up with nothing to claim was replaced straight to
   * /upload, and an account with no username is one for whom the friends list,
   * the leaderboard and shared packs silently never work — nothing anywhere
   * asks again. lib/safe-path.ts records that exact hole for `?redirect=`, and
   * the exemption it grants `/claim` is granted on the promise that this screen
   * routes through onboarding itself.
   *
   * Which was the wrong visitor to skip. That branch is where a carry-over the
   * demo couldn't see fail surfaces: a store wiped on the walk to /auth, an
   * OAuth tab with storage of its own, a signup a week later. They are the ones
   * who came here for a pack, and they were the ones left without a name.
   *
   * A lookup that throws falls through to onboarding rather than stopping,
   * because onboarding reads the profile again itself and replaces straight on
   * when a username is already there. The cost of being wrong that way is one
   * redirect; the cost of not navigating is a page that never changes again.
   *
   * Not .maybeSingle() — that fails with PGRST116 for two rows just as
   * .single() does, which would march a user who already has a username back
   * through onboarding.
   */
  const land = useCallback(
    async (userId: string, next: string) => {
      let username: string | null | undefined;
      try {
        const { row } = await readProfile<{ username?: string | null }>(
          supabase, userId, "username"
        );
        username = row?.username;
      } catch (e) {
        console.error("[claim] username lookup failed:", e);
      }
      // Outside the try, so it happens either way.
      router.replace(landingFor(username, next));
    },
    [router],
  );

  const claim = useCallback(
    // `accountCreated` decides whether the pack in this browser is this
    // account's at all — see lib/pending-pack.ts. It travels with the id
    // rather than being looked up, because the retry button below has to ask
    // the same question about the same person.
    async (userId: string, accountCreated: string) => {
      // Before the guard below, not after: a second auth event during the OAuth
      // exchange turns back here, and it is still someone turning up.
      arrived.current = true;
      if (claiming.current) return;
      claiming.current = true;
      claimedBy.current = { id: userId, created: accountCreated };
      setFailed(false);

      const pending = readPendingPack(accountCreated);
      if (!pending) {
        // Nothing to save, so nothing failed — but they made this account to
        // keep a pack, and an empty upload form with no explanation is the same
        // dead stop as a spinner that never resolves. `?carry=lost` is what
        // /upload reads to say what happened, and to tell them the cards they
        // copied off the demo will do.
        await land(userId, "/upload?carry=lost");
        return;
      }

      let packId: number;
      try {
        const { data, error: insertError } = await supabase
          .from("packs")
          .insert({
            user_id: userId,
            title: pending.title,
            // The demo only generates flashcards; the guide and concepts fill in
            // when they generate a full pack from the app.
            study_guide: [],
            key_concepts: [],
            flashcards: pending.flashcards,
          })
          // The id is the only thing this page does with the row. It used to
          // ask for all of it, which sent the flashcards it had just uploaded
          // straight back down again, usually to a phone.
          .select("id")
          .single();

        if (insertError || !data) {
          // Not insertError.message: PostgREST's text is English regardless of
          // the visitor's language, and it names our columns and policies. This
          // is the first screen of a brand-new account — say what happened, in
          // their language, and offer the way forward.
          console.error("[claim] insert failed:", insertError);
          setFailed(true);
          claiming.current = false;
          return;
        }
        packId = data.id;
      } catch (e) {
        // A dropped connection throws rather than returning an error. Without
        // this, `claiming` stayed latched on and the page never changed again.
        console.error("[claim] insert threw:", e);
        setFailed(true);
        claiming.current = false;
        return;
      }

      clearPendingPack();

      // The insert came back, so this account now has something in it. Fired
      // here and not on the sign-up: `complete_registration` already counts
      // accounts, and the whole use of this event is the gap between the two.
      trackFirstPack(userId);

      // New accounts still need a username before the social features work, so
      // route them through onboarding — but hand it the destination so they end
      // up in their own pack rather than the generic demo. The pack is saved by
      // this point, so nothing below may leave them here.
      await land(userId, `/pack/${packId}`);
    },
    [land],
  );

  useEffect(() => {
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (data.session?.user) void claim(data.session.user.id, data.session.user.created_at);
      })
      .catch((e) => {
        // The timeout below is the backstop: no session read, no claim, and
        // after four seconds they are sent to sign in.
        console.error("[claim] session lookup failed:", e);
      });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) void claim(session.user.id, session.user.created_at);
    });

    // If no session materialises, the visitor needs to sign in first. Only
    // that: a session that turned up and then couldn't save is a different
    // screen, with a retry on it, and this must not take it away.
    const timeout = setTimeout(() => {
      if (!arrived.current) router.replace(signInHref("/claim"));
    }, 4000);

    return () => {
      clearTimeout(timeout);
      sub.subscription.unsubscribe();
    };
  }, [router, claim]);

  return (
    <main id="main" tabIndex={-1}
      className="min-h-screen font-sans flex flex-col items-center justify-center px-6 text-center"
      style={{ background: S.bg, color: S.text }}
    >
      <NavLogo size={56} />
      {failed ? (
        // role="alert" — nothing here moves focus, so without it the first
        // screen of a new account goes from "saving" to "didn't save" in
        // silence.
        <div role="alert">
          <h1 className="mt-6 font-display text-xl font-bold tracking-tight">
            {t("growth.claim.failedHeading")}
          </h1>
          <p className="mt-2 text-sm max-w-sm" style={{ color: S.muted }}>
            {t("growth.claim.failed")}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {/* First, because the pack is still in this browser and one tap
                saves it. "Build a new pack" throws away the one they came
                here with, and for a long time it was the only way out. */}
            <button
              onClick={() => { const who = claimedBy.current; if (who) void claim(who.id, who.created); }}
              className="btn-glow rounded-full px-6 py-3 text-sm font-semibold"
              style={{ background: S.primary, color: S.primaryDark }}
            >
              {t("common.retry")}
            </button>
            {/* A button, not a link, because /upload is not where this ends:
                the account that reached this screen came through
                /auth?redirect=/claim, which `signupDestination` waves past
                onboarding on the promise that /claim asks about the username
                itself. Every other way off here keeps that promise through
                `land`. This one named the destination outright and walked them
                out of the flow that asks — an account with no username, on the
                screen where something had already gone wrong.

                `claimedBy` is set before anything can set `failed`, so the ref
                is filled whenever this renders; the fallback is the same answer
                one round trip slower, since onboarding re-reads the profile and
                replaces straight on when a name is already there. */}
            <button
              onClick={() => {
                const who = claimedBy.current;
                if (who) void land(who.id, "/upload");
                else router.replace(landingFor(null, "/upload"));
              }}
              className="btn-ghost rounded-full px-6 py-3 text-sm font-medium"
              style={{ color: S.accent }}
            >
              {t("growth.claim.buildInstead")}
            </button>
          </div>
        </div>
      ) : (
        <div role="status">
          <h1 className="mt-6 font-display text-xl font-bold tracking-tight">
            {t("growth.claim.saving")}
          </h1>
          <p className="mt-2 text-sm" style={{ color: S.muted }}>
            {t("growth.claim.savingSub")}
          </p>
        </div>
      )}
    </main>
  );
}
