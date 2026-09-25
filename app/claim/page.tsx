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
 *
 * The empty-handed exit is three exits now, because "nothing to claim" was
 * three different situations under one sentence. An account that already
 * claimed here and pressed Back — /claim and /onboarding both replace, so Back
 * from the new pack lands on /auth and /auth sends a signed-in reader on — was
 * told the browser lost the pack it is one tap from. An account holding a pack
 * the age rule says isn't theirs was told the same, while the cards sat in
 * this very browser. Only the third is the loss that sentence was written for.
 *
 * And one more way round in circles. The four-second fallback sent anyone who
 * hadn't turned up to sign in, which counted a session it couldn't read as no
 * session: /auth read it, found it, and sent them back here, where it couldn't
 * be read again. Measured in Chrome posing as Instagram's browser, with the
 * stored token unreadable on this page alone: four trips to /auth in 20
 * seconds and 45 failed reads. The session read is judged the shell's way now
 * (lib/shell-session.ts), lib/claim-gate.ts decides what the four seconds
 * may do with the verdict, and a read that couldn't tell says so here, with a
 * retry, instead of sending anyone anywhere.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import { useI18n } from "@/app/language-provider";
import {
  readPendingPack,
  clearPendingPack,
  pendingPackRefusal,
  readClaimedPack,
  rememberClaimedPack,
} from "@/lib/pending-pack";
import { readProfile, saveProfile } from "@/lib/profile";
import { landingFor, signInHref } from "@/lib/safe-path";
import { authHint } from "@/lib/auth-hint";
import { sessionVerdict } from "@/lib/shell-session";
import { claimGate, type ClaimGateStep } from "@/lib/claim-gate";
import { markRegistered, trackFirstPack } from "@/lib/first-pack";
import { track } from "@/lib/pixel-boot";
import {
  attributionFields,
  attributionFromMetadata,
  attributionPayload,
  mergeAttribution,
  readAttribution,
} from "@/lib/attribution";

export default function ClaimPage() {
  const router = useRouter();
  const { locale, t } = useI18n();
  // Read by the registration event below, out of a ref rather than out of the
  // closure, for the reason the whole header of this file is about: the locale
  // settles after mount, so a callback that closed over it would change
  // identity mid-claim and re-run the effect that owns the insert. Kept up to
  // date by the effect at the bottom of this component, which is where it sits
  // so that the claim and the effect that drives it stay next to each other.
  const localeNow = useRef(locale);
  // A flag, not a message. The string is looked up at render so it follows the
  // locale, and so this component's effect never depends on `t`.
  const [failed, setFailed] = useState(false);
  // The session read couldn't tell whether anyone is signed in. Not "out":
  // /auth would find the session and send them straight back.
  const [unchecked, setUnchecked] = useState(false);
  // The session read, kept where the retry on the "couldn't check" card can
  // start it again without re-running the effect that owns the timer.
  const ask = useRef<() => void>(() => {});
  // Claiming inserts a row, so it must never run twice (auth events can fire
  // more than once during the OAuth exchange).
  const claiming = useRef(false);
  // Whether anyone turned up at all, which lib/claim-gate.ts asks before the
  // four-second fallback below may send anyone to sign in. It used to ask
  // `claiming`, and those are not the same question: `claiming` comes back
  // down on a failed insert, on purpose, so the retry button can work. So a
  // failure inside four seconds —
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
  // The session's user metadata, which is where the advert that produced this
  // account was written at sign-up. Set by whichever session read turned up
  // first, beside the claim it starts, and read by the claim's attribution
  // write — so the retry button finds it too, without another session read.
  const arrivedWith = useRef<unknown>(null);
  // And the address, which is what Meta matches a registration by once the
  // browser has changed underneath this funnel — the confirmation link opened
  // on a phone, the OAuth tab. Kept beside the metadata rather than looked up
  // again, so the retry button has it too.
  const arrivedEmail = useRef<string | undefined>(undefined);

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
      // And handed back, because the claim above it has a second use for the
      // same answer: an account with no username has not been through
      // onboarding, which is the only other place a registration is reported.
      // The alternative is a second profile read on the screen that says
      // "saving", which is a round trip the student pays for a number.
      return username;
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
        // Nothing to save — which is three different things, and this screen
        // used to say the same sentence to all three.
        //
        // First: this account already claimed here, and Back brought them
        // round again. /claim and /onboarding both `router.replace`, so Back
        // from the pack a signup just produced lands on /auth, which for a
        // reader who is now signed in sends them here, and here with an empty
        // stash used to mean "your pack didn't survive signup" — said to the
        // one person whose pack demonstrably did, one tap from it, at the
        // moment they went looking. The mark is checked first because it is
        // the only branch that ends somewhere better than a form.
        const claimed = readClaimedPack(userId);
        if (claimed) {
          await land(userId, `/pack/${claimed}`);
          return;
        }
        // Second: there is a pack in this browser and it isn't this account's
        // — see lib/pending-pack.ts, which refuses one made while an older
        // account already existed, because this key has nobody's name on it
        // and school computers are shared. Nothing was lost there; the cards
        // are still a key away, and /upload offers them a copy of them rather
        // than a sentence saying the browser dropped them.
        if (pendingPackRefusal(accountCreated) === "not-yours") {
          await land(userId, "/upload?carry=notyours");
          return;
        }
        // Third, and only now: the carry-over genuinely didn't make it. They
        // made this account to keep a pack, and an empty upload form with no
        // explanation is the same dead stop as a spinner that never resolves.
        // `?carry=lost` is what /upload reads to say what happened, and to
        // tell them the cards they copied off the demo will do. `draft=try`
        // asks for the paste too: the pack and the notes are separate keys, so
        // the notes can still be here when the pack is not, and then the box
        // is already full. When they are gone too it reads as a plain form.
        await land(userId, "/upload?carry=lost&draft=try");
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

      // What this account claimed, so the next arrival here knows. Written now
      // rather than at the navigation because this is the line that knows the
      // id, and because everything below it can fail without changing the fact
      // that the pack is in the database.
      rememberClaimedPack(userId, packId);

      // The insert came back, so this account now has something in it. Fired
      // here and not on the sign-up: `complete_registration` already counts
      // accounts, and the whole use of this event is the gap between the two.
      trackFirstPack(userId);

      // The advert that produced this account, written to the profile row now
      // and not only at the end of onboarding. Onboarding still writes it, in
      // the same call as the username; this is the belt to those braces. An
      // account that reaches this line is the campaign's whole point — a
      // stranger who watched the demo, signed up and kept the pack — and the
      // one screen left between them and a row that says so is a username
      // form they may close. An account that bailed there was real, had a
      // pack in it, and was invisible to the campaign forever, because
      // `signup_*` lived only in the username save's success path.
      //
      // Through `saveProfile`, never a bare write: a second profiles row is
      // what silently voids a subscription, and it updates before it inserts,
      // so onboarding's write a moment later finds this row and updates it.
      // Awaited, so the two writes are in order rather than in flight at once.
      // Skipped outright for an untagged visit, which is most of them — there
      // is nothing to record and no reason to spend a round trip on the screen
      // that says "saving". A failure is logged and let go: the pack is saved,
      // onboarding writes the same fields again, and nothing about attribution
      // may stand between a student and their cards.
      const carried = mergeAttribution(readAttribution(), attributionFromMetadata(arrivedWith.current));
      const attribution = attributionFields(carried);
      if (Object.keys(attribution).length > 0) {
        try {
          const { error: saveError } = await saveProfile(supabase, userId, attribution);
          // The columns db/profile-attribution.sql adds, missing, is one of
          // the ways this fails; onboarding names the file when it hits it.
          if (saveError) console.error("[claim] attribution save failed:", saveError);
        } catch (e) {
          console.error("[claim] attribution save threw:", e);
        }
      }

      // New accounts still need a username before the social features work, so
      // route them through onboarding — but hand it the destination so they end
      // up in their own pack rather than the generic demo. The pack is saved by
      // this point, so nothing below may leave them here.
      //
      // `?study=1` deals the first card instead of describing it, and this is
      // the line where that matters most: every account the funnel has ever
      // produced passes through here, once, holding a pack it has not opened.
      // Landing on the bare pack page made studying something to go and find,
      // and 25 of the 36 people who ever built a pack never rated a single
      // card — which is not only a lost session. The one outbound channel is
      // built on `card_progress`: no rated card means nothing is ever due, and
      // `activationPack` stops writing after ACTIVATION_WITHIN_DAYS, so a
      // fortnight later that account is invisible to every branch the cron has
      // (lib/reminder-queue.ts). The push ask is behind the same door — it is
      // drawn on a session summary and nowhere else (components/PushAsk.tsx).
      // So the first card is what puts somebody inside the loop at all, and a
      // page that merely offers it is the difference between a user we can
      // reach tomorrow and one we cannot reach ever.
      //
      // Safe for a pack with nothing in it: the handler in app/pack/[id] builds
      // the deck first and returns without dealing when it is empty, and the
      // param is spent and taken out of the URL either way.
      const username = await land(userId, `/pack/${packId}?study=1`);

      /**
       * And the registration, which until now waited for a username.
       *
       * `complete_registration` is one of the five events Meta hears, and it
       * fired in exactly one place: the success path of the username save at
       * the end of /onboarding. That is the line every account that *finishes*
       * passes through, not the line every account passes through. A stranger
       * who watched the demo, signed up, kept their pack and shut the tab on
       * the name form is the campaign's own best case — an account with the
       * product in it — and the ad account never heard it existed. On a budget
       * that optimises for the events it hears, an unreported conversion is
       * not a missing row; it is money spent teaching Meta to find fewer
       * people like the ones who converted.
       *
       * Gated on the username rather than fired outright, because the other
       * reporter is still there and this must not count one account twice: an
       * account with a name has been through onboarding, which already said
       * so. `markRegistered` is the belt to that — a lifetime per-account
       * latch both reporters share, so the pair can never double-count even
       * across the client-side hop from here to onboarding.
       *
       * After the navigation on purpose. `land` has just read the profile and
       * the answer is in hand; asking again before it would cost the student a
       * second round trip on the screen that says "saving", and `router.replace`
       * is a client-side transition, so this function outlives the component
       * either way.
       */
      if (!username && markRegistered(userId)) {
        track("complete_registration", {
          locale: localeNow.current,
          userId,
          email: arrivedEmail.current,
          // The click id above all: a CompleteRegistration Meta cannot match
          // to an advert teaches an ad set nothing at all.
          ...attributionPayload(carried),
        });
      }
    },
    [land],
  );

  useEffect(() => {
    let gone = false;
    const gate = claimGate(() => arrived.current);
    const act = (step: ClaimGateStep) => {
      if (step === "sign-in") router.replace(signInHref("/claim"));
      else if (step === "unchecked") setUnchecked(true);
    };
    const arrive = (user: User) => {
      setUnchecked(false);
      arrivedWith.current = user.user_metadata;
      arrivedEmail.current = user.email ?? undefined;
      void claim(user.id, user.created_at);
    };
    const read = () => {
      // The stored token on both sides of the read, as the shell reads it: a
      // read that threw or failed without an answer is "don't know", unless
      // the SDK deleted the session while it failed.
      const before = authHint();
      supabase.auth
        .getSession()
        .then(
          ({ data, error }) => {
            const user = data.session?.user ?? null;
            return { verdict: sessionVerdict({ hasUser: user !== null, error }, before, authHint()), user, error };
          },
          (error: unknown) => ({ verdict: sessionVerdict(null, before, authHint()), user: null, error }),
        )
        .then(({ verdict, user, error }) => {
          if (gone) return;
          if (verdict === "in" && user) {
            arrive(user);
            return;
          }
          if (verdict === null) console.error("[claim] couldn't check the session:", error);
          act(gate.answered(verdict));
        });
    };
    ask.current = read;
    read();

    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) arrive(session.user);
    });

    // A visitor with no session needs to sign in first, but not before the
    // OAuth exchange has had its four seconds to land one. Only that: a read
    // that couldn't tell is the card above, and a session that turned up and
    // then couldn't save is a different screen, with a retry on it, which this
    // must not take away.
    const timeout = setTimeout(() => act(gate.graceOver()), 4000);

    return () => {
      gone = true;
      clearTimeout(timeout);
      sub.subscription.unsubscribe();
    };
  }, [router, claim]);

  useEffect(() => {
    localeNow.current = locale;
  }, [locale]);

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
          <h1 className="mt-6 font-display text-2xl sm:text-3xl font-bold">
            {t("growth.claim.failedHeading")}
          </h1>
          <p className="mx-auto mt-3 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>
            {t("growth.claim.failed")}
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            {/* First, because the pack is still in this browser and one tap
                saves it. "Build a new pack" throws away the one they came
                here with, and for a long time it was the only way out. */}
            <button
              onClick={() => { const who = claimedBy.current; if (who) void claim(who.id, who.created); }}
              className="btn-glow px-5 py-2.5 text-sm"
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
              className="btn-ghost px-5 py-2.5 text-sm"
            >
              {t("growth.claim.buildInstead")}
            </button>
          </div>
        </div>
      ) : unchecked ? (
        // Nothing is known, so nothing is claimed and nobody is sent to sign
        // in. The retry asks the same question again.
        <div role="alert">
          <h1 className="mt-6 font-display text-2xl sm:text-3xl font-bold">
            {t("growth.claim.uncheckedHeading")}
          </h1>
          <p className="mx-auto mt-3 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>
            {t("growth.claim.unchecked")}
          </p>
          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            <button
              onClick={() => { setUnchecked(false); ask.current(); }}
              className="btn-glow px-5 py-2.5 text-sm"
            >
              {t("common.retry")}
            </button>
          </div>
        </div>
      ) : (
        <div role="status">
          <h1 className="mt-6 font-display text-2xl sm:text-3xl font-bold">
            {t("growth.claim.saving")}
          </h1>
          <p className="mx-auto mt-3 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>
            {t("growth.claim.savingSub")}
          </p>
        </div>
      )}
    </main>
  );
}
