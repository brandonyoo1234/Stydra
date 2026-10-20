"use client";

import { supabase } from "@/lib/supabase";
import { sharedGetUser } from "@/lib/shared-user";
import { signOutOfThisDevice } from "@/lib/sign-out";
import { readProfile, saveProfile, isUsernameTaken, DUPLICATE_KEY } from "@/lib/profile";
import Link from "next/link";
import { useState, useEffect, useRef } from "react";
import { getStreaks } from "@/lib/streak";
import { ACHIEVEMENTS, achievementDescKey, achievementTitleKey, isUnlocked, achievementProgress, unlockedCount, type AchievementStats } from "@/lib/achievements";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import LoadFailed from "@/components/LoadFailed";
import { managePlanUrl } from "@/lib/checkout";
import { isPlan, planRank } from "@/lib/plan";
import { CheckoutLink } from "@/components/CheckoutLink";
import { YearlyAlt } from "@/components/YearlyAlt";
import { CheckoutTrust } from "@/components/CheckoutTrust";
import { NewTabLink } from "@/components/NewTabLink";
import { BillingHint } from "@/components/BillingHint";
import { usePlanRefresh } from "@/lib/use-plan-refresh";
import { useFunnelOnce } from "@/lib/use-funnel";

/**
 * Which offer these rows are about, on both halves of shown→checkout.
 *
 * The same two buttons as the settings card, on a different screen — which is
 * exactly the pair `path` could separate and a null label could not.
 * See the `surface` prop in components/CheckoutLink.tsx.
 */
const SURFACE = "profile";
import { useI18n } from "@/app/language-provider";
import { formatNumber } from "@/lib/i18n";
import { coerceStoredPacks } from "@/lib/pack-shape";
import { fetchAllIn, fetchAllRows } from "@/lib/paged";
import { flattenCards, ratedCardsByPack } from "@/lib/review-queue";
import { LEVELS, levelStanding, levelName, xpFromCards } from "@/lib/gamification";
import { prepareAvatar, avatarProblemKey, cacheBusted, MAX_AVATAR_MB } from "@/lib/avatar";
import { AVATAR_ACCEPT } from "@/lib/avatar-store";
import { checkUsername, USERNAME_MAX } from "@/lib/username";
import { isSessionOutage } from "@/lib/supabase-errors";
import { useSingleFlight } from "@/lib/single-flight";
import { type KeyedMsg, type KeyedFieldMsg, soleFieldError } from "@/lib/field-error";
import { NOT_A_SENTENCE } from "@/lib/field-keyboard";
import { isSubmitEnter } from "@/lib/keyboard";
import { Icon } from "@/components/Icon";

export default function ProfilePage() {
  const { t, locale } = useI18n();
  const [email, setEmail] = useState("");
  const [userId, setUserId] = useState("");
  const [username, setUsername] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [editingUsername, setEditingUsername] = useState(false);
  // The avatar's message. It used to be the username's as well, so a photo
  // that was too big complained in the sentence directly above the name box.
  const [saveError, setSaveError] = useState<KeyedMsg | null>(null);
  /**
   * Whether a picture is on its way up. Written out in full at
   * app/settings/page.tsx, which is the same upload on the other screen: two
   * taps are two different objects — `prepareAvatar` names what it shrinks
   * `<uid>.webp` and leaves what it doesn't as `<uid>.png`/`.jpg` — so they are
   * two independent writes of `avatar_url` settling in whatever order the
   * network returns them, and the photo chosen second can lose to the one
   * chosen first. That fix never reached here, and this screen has *two* live
   * labels into the picker rather than one.
   */
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [usernameMsg, setUsernameMsg] = useState<KeyedFieldMsg | null>(null);
  const [packs, setPacks] = useState(0);
  const [totalCards, setTotalCards] = useState(0);
  const [xp, setXp] = useState(0);
  const [streak, setStreak] = useState<number | null>(0);
  // The longest run of days this student has ever studied in a row, for the
  // badges and nothing else. 0 until the read lands and after one that failed:
  // an unknown best unlocks nothing.
  const [bestStreak, setBestStreak] = useState(0);
  const [mastered, setMastered] = useState(0);
  const [sharedJoined, setSharedJoined] = useState(0);
  const [plan, setPlan] = useState("free");
  const [portalUrl, setPortalUrl] = useState<string | null>(null);
  // Someone who just paid in the checkout tab comes back to this one. The
  // read that says so also carries their signed billing link, which Switch to
  // Max appears needing.
  usePlanRefresh(userId, plan, setPlan, { onPortalUrl: setPortalUrl });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // Every number on this screen is derived from the two reads below, and both
  // of them fail to an empty result rather than an exception. Unchecked, this
  // page greets a paying student with Level 1, 0 XP, 0 packs and 0 cards —
  // which is also exactly what losing their account would look like.
  const [loadFailed, setLoadFailed] = useState(false);
  // Bumped by Retry. The loader stays inside the effect so this can be a plain
  // dependency; hoisting it into a useCallback trips set-state-in-effect.
  const [reloadKey, setReloadKey] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Retry starts a second load without cancelling the first, so the attempt
    // the student gave up on can land afterwards and write its own failure over
    // a screen that has already loaded. Nothing this run read reaches the
    // screen once the run has been replaced. See tests/stale-effect.test.ts.
    let alive = true;
    async function load() {
      const { data: userData, error: userError } = await sharedGetUser(supabase);
      if (!alive) return;
      // Signed out is the gate's job; a failed read is this screen's. Returning
      // here with `loading` still true left the screen spinning for good.
      if (!userData.user) {
        if (isSessionOutage(userError)) {
          console.error("[profile] couldn't read the session:", userError);
          setLoadFailed(true);
        }
        setLoading(false);
        return;
      }
      const uid = userData.user.id;
      setEmail(userData.user.email ?? "");
      setUserId(uid);

      // Everything below the profile row needs only `uid`, not the row, so the
      // packs, the streak and the badge counts are asked for here, beside it,
      // rather than one after another behind it: on a phone with a few hundred
      // milliseconds a round trip, the queue was most of the time Profile took
      // to open. Each is still awaited where it always was, so what the screen
      // shows, and in what order, is unchanged — including every way it fails.
      // See tests/profile-parallel-reads.test.ts.
      //
      // Two columns rather than every pack in full: the count of packs, the
      // cards inside them, and — since the mastery count below is per card and
      // therefore per deck — the id to group those cards by.
      // Paged: XP and the level badge are computed from the cards this
      // returns, and a level that quietly drops on a big account is the one
      // number on this screen a student would notice and not believe.
      const packsP = fetchAllRows<{ id: number; flashcards: unknown }>(() =>
        supabase.from("packs").select("id, flashcards").eq("user_id", uid), "id",
      );

      // The same one read also says the best run there has been, which is what
      // a streak badge is for: the flame and "Day streak" are today's number,
      // and a badge is a thing that was reached.
      const streaksP = getStreaks(supabase, uid);

      // Mastery + collaboration for achievements.
      //
      // Both used to be `count: "exact", head: true` — the number of rows in a
      // table, which is not the number of the thing the badge is about. A
      // mastered card is a card: db/one-row-per-key.sql has been applied and
      // stops a new duplicate on (user, pack, card), but uniqueness was never
      // the whole distance between a row and a card — a deck regenerated
      // shorter leaves rows pointing past its end, an edited-blank card keeps
      // its rating, and a deleted pack leaves its ratings behind. A joined pack
      // is a pack: `pack_members` carries its own unique key on (pack_id,
      // user_id) and a membership still outlives the pack it is in — see
      // lib/pack-members.ts, which de-dupes the member list anyway, for the
      // reason a screen cannot lean on a key it was not deployed with.
      //
      // The dashboard counts both as things, so before this the same account
      // read "9/14 badges" here and "8/14" there, with `master_25` unlocked on
      // one screen and locked on the other. These now go through the functions
      // that screen goes through.
      const restP = Promise.all([
        // Paged, not capped: the reason this was a server-side count was
        // PostgREST's silent 1000-row limit, which would have pinned "cards
        // mastered" at 1000 for the students proudest of the number.
        // `fetchAllRows` is what /weak-spots reads the same table with.
        fetchAllRows<{ pack_id: number; card_index: number }>(() =>
          supabase.from("card_progress")
            .select("pack_id, card_index")
            .eq("user_id", uid)
            .eq("ease", "easy"), "id",
        ),
        // Paged for the same reason as the read above it, and for one more: the
        // `in` list built from these rows was let past the URL-length guard in
        // tests/paged.test.ts on the grounds that a pack id is short and this
        // list is bounded — and the bound was this read's own 1000-row cap.
        fetchAllRows<{ pack_id: number }>(() =>
          supabase.from("pack_members").select("pack_id").eq("user_id", uid), "id",
        ),
      ]);

      // A failed profile or packs read returns before the later of these are
      // awaited, and a promise nobody awaits that then rejects is an unhandled
      // rejection. The awaits below still see the rejection and throw into
      // load()'s own catch; these only stop the abandoned ones being reported.
      packsP.catch(() => {});
      streaksP.catch(() => {});
      restP.catch(() => {});

      // The four fields this screen shows. `*` sent the browser the whole
      // profile row, which is where the Lemon Squeezy columns live —
      // plan_subscription_id, plan_updated_at, the customer id. None of them
      // is rendered anywhere, and a subscription id sitting in a page's
      // network response is a thing to hand out only on purpose.
      //
      // Through readProfile rather than a read of its own. The note below is
      // about a *failed* read showing a subscriber the Free badge; ordering on
      // created_at and taking the first row showed them the same thing with
      // nothing failing at all. Duplicate profile rows are still possible —
      // db/profiles-unique.sql has been run, so a new one can no longer be made
      // there, but an index on one database is not a property of this source,
      // which serves whichever one it is deployed against, and the write that
      // races the Lemon Squeezy webhook is what makes them — and the paid row
      // is the one that arrives second. readProfile ranks them by `plan`, which
      // is why that column stays in a list otherwise trimmed to what is
      // rendered.
      const { row: profile, error: profileError } = await readProfile<{
        username?: string | null;
        avatar_url?: string | null;
        plan?: string | null;
        customer_portal_url?: string | null;
      }>(supabase, uid, "username, avatar_url, plan, customer_portal_url");
      if (!alive) return;

      // supabase-js reports failure in `error` rather than by throwing, so this
      // reads as "no profile row" — and a subscriber gets shown the Free badge
      // and an upgrade button for something they already pay for.
      if (profileError) {
        console.error("[profile] couldn't load the profile:", profileError);
        setLoadFailed(true);
        setLoading(false);
        return;
      }

      if (profile) {
        const savedUsername = profile.username ?? "";
        setUsername(savedUsername);
        setNewUsername(savedUsername);
        setAvatarUrl(profile.avatar_url ?? "");
        setPlan(profile.plan ?? "free");
        setPortalUrl(profile.customer_portal_url ?? null);

      }

      const { rows: packsData, complete: packsComplete, error: packsError } = await packsP;
      if (!alive) return;
      if (packsError || !packsComplete) {
        console.error("[profile] couldn't load the packs:", packsError ?? "incomplete");
        setLoadFailed(true);
        setLoading(false);
        return;
      }
      const packList = coerceStoredPacks(packsData);
      setPacks(packList.length);
      const cards = packList.reduce((acc, p) => acc + p.flashcards.length, 0);
      setTotalCards(cards);
      setXp(xpFromCards(cards));

      // `null` when the read failed, and it stays null rather than becoming a
      // zero. This screen is where a student comes to look at what they have
      // built; the one thing it must not do is tell them it is gone.
      const streaks = await streaksP;
      if (!alive) return;
      setStreak(streaks ? streaks.current : null);
      setBestStreak(streaks ? streaks.best : 0);

      // Mastery + collaboration for achievements — asked for beside the
      // profile row above; see `restP` there.
      const [easyRes, membersRes] = await restP;
      if (!alive) return;

      // `ease` is the server's word for it — the filter above — so the rows
      // carry it back rather than being selected with it. One entry per card,
      // every card one a deck still holds with both sides to ask with.
      const easyRows = easyRes.rows.map((row) => ({ ...row, ease: "easy" as const }));
      // `ratedCardsByPack` labels each card with its deck's title, and nothing
      // on this screen renders a card. So the title is supplied for the length
      // of the call rather than fetched — the same trade `scopeTo` makes with
      // `pack_id` in lib/review-queue.ts, in the other direction.
      const decks = packList.map((p) => ({ ...p, title: "" }));
      setMastered(flattenCards(ratedCardsByPack(decks, easyRows, "easy")).length);

      // A membership row names a pack; how many of those packs are left is a
      // question only `packs` can answer. De-duplicated first so a repeated
      // row can't widen the `in` list it is asked with.
      const sharedIds = [...new Set(membersRes.rows.map((m) => m.pack_id))];
      // Chunked, because every id in that list rides in the request line, and a
      // thousand of them is already more of one than Supabase's proxy will accept.
      // Rows rather than `count: "exact", head: true`: a count comes back as a
      // header on a request that returns nothing, which cannot be chunked without
      // adding the parts up here — and the ids are the thing being counted, so
      // counting them is the same answer with a `complete` flag attached.
      const joinedRes = await fetchAllIn<{ id: number }, number>(
        sharedIds,
        (chunk) => supabase.from("packs").select("id").in("id", chunk),
        "id",
      );
      if (!alive) return;
      setSharedJoined(joinedRes.rows.length);

      // A badge is permanent once it unlocks, so a truncated or failed read
      // has to say so rather than hand one out on a short count — and has to
      // say so here, where the banner is, rather than by quietly showing a
      // smaller number than the dashboard does.
      if (!easyRes.complete || !membersRes.complete || !joinedRes.complete) {
        console.error("[profile] couldn't count the achievements:",
          easyRes.error ?? membersRes.error ?? joinedRes.error);
        setLoadFailed(true);
      }

      setLoading(false);
    }
    // Nothing used to be waiting on the far end of this promise, so a throw
    // anywhere inside left the screen on its spinner with no message and
    // nothing to press. See tests/loader-crash.test.ts.
    load().catch((e) => {
      console.error("[profile] couldn't load your profile:", e);
      if (!alive) return;
      setLoadFailed(true);
      setLoading(false);
    });
    return () => { alive = false; };
  }, [reloadKey]);

  /**
   * Rename, by the same rules as the other two screens that rename.
   *
   * This one never adopted them. It saved `newUsername.trim()` — no case
   * folding, no charset check, no length cap, and no availability check — so
   * the one screen where a phone's keyboard offers a capital first letter was
   * the one screen that stored it. `isUsernameTaken` looks a name up with
   * `.eq()`, which is case sensitive, so the "Brandon" saved here is a
   * different person from the "brandon" every other screen would have written:
   * invisible to friend search, and free to collide on the unique index as
   * somebody else. A blank field just `return`ed, silently.
   */
  async function runSaveUsername() {
    if (!userId) return;
    const { name, error: rule } = checkUsername(newUsername);
    if (rule) { setUsernameMsg({ type: "error", key: `profile.${rule}`, invalid: "profile-username" }); return; }

    setSaving(true);
    setUsernameMsg(null);

    // Always update — never insert a second row
    try {
      const { taken, error: checkError } = await isUsernameTaken(supabase, name, userId);
      if (checkError || taken) {
        // A check that failed is not a name that's free — and it is not a name
        // that's taken either, so it doesn't get to call the value wrong.
        setUsernameMsg({
          type: "error",
          key: checkError ? "profile.usernameFailed" : "profile.usernameTaken",
          invalid: checkError ? undefined : "profile-username",
        });
        return;
      }

      // Both branches' errors were discarded, so a lost race on the username
      // unique index — or RLS, or being offline — still closed the editor and
      // showed a name the database never accepted.
      const { error } = await saveProfile(supabase, userId, { username: name });
      if (error) {
        // Losing the race to the same name is "taken", not a mystery failure.
        setUsernameMsg({
          type: "error",
          key: error.code === DUPLICATE_KEY ? "profile.usernameTaken" : "profile.usernameFailed",
          invalid: error.code === DUPLICATE_KEY ? "profile-username" : undefined,
        });
        return;
      }
      setUsername(name);
      setEditingUsername(false);
    } catch {
      setUsernameMsg({ type: "error", key: "profile.usernameFailed" });
    } finally {
      // Without this the Save button stays disabled until a reload.
      setSaving(false);
    }
  }

  // A held Enter key auto-repeats about thirty times a second, and each repeat
  // used to call the handler directly past a `saving` flag that lives on the
  // button. /onboarding was fixed for exactly this; the ref is current the
  // moment it's written rather than a render later.
  const saveUsername = useSingleFlight(runSaveUsername);

  async function uploadAvatar(file: File) {
    setSaveError(null);
    // Up before the first await, and the whole run inside the try — the same
    // shape and the same reasons as /settings, which is where `savingAvatar`
    // is written out. This screen kept its own copy of the upload and so kept
    // the hole after the other one was closed: the re-encode is the slowest
    // part of the wait and it happens before anything here used to change, so
    // a flag raised after it would leave both labels live for exactly the
    // seconds a student is deciding it didn't work.
    setSavingAvatar(true);
    try {
      // Same rules as /settings, and from the same module — this screen had its
      // own copy of the upload and would otherwise have kept its own holes.
      const ready = await prepareAvatar(file, userId);
      if (!ready.ok) {
        setSaveError({ key: avatarProblemKey(ready.problem, "profile"), vars: { mb: MAX_AVATAR_MB } });
        return;
      }
      const { body, path, contentType } = ready;
      // getPublicUrl builds a URL from the path whether or not the object
      // exists, so skipping this check saved a link to a file that isn't there
      // and left the avatar permanently broken.
      const { error: uploadError } = await supabase.storage
        .from("avatars")
        .upload(path, body, { upsert: true, contentType });
      if (uploadError) {
        console.error("[profile] avatar upload failed:", uploadError);
        setSaveError({ key: "profile.avatarFailed" });
        return;
      }
      const { data } = supabase.storage.from("avatars").getPublicUrl(path);
      const url = cacheBusted(data.publicUrl);

      const { error } = await saveProfile(supabase, userId, { avatar_url: url });
      if (error) {
        console.error("[profile] avatar not saved to profile:", error);
        setSaveError({ key: "profile.avatarFailed" });
        return;
      }
      setAvatarUrl(url);
    } catch {
      setSaveError({ key: "profile.avatarFailed" });
    } finally {
      setSavingAvatar(false);
    }
  }

  const level = levelStanding(xp);
  const displayName = username && username.trim() !== "" ? username : email;
  // Whether this is somebody we already charge, which is the question the
  // upgrade card's copy is really asking. It asked `plan === "pro"` and got the
  // answer "no" for every tier this build hasn't heard of, so a subscriber
  // above Pro read a heading offering to sell them a plan.
  const paying = planRank(plan) > planRank("free");

  // This screen puts two prices on it. `upgrade_shown` is the denominator of
  // shown→checkout, the rate the ad budget is steered by, and an offer nobody
  // counted makes that rate look better than it is. Both halves of the guard
  // matter: `plan` reads "free" until the profile arrives, so firing before
  // then counts an offer the subscriber was never made, and `loadFailed`
  // draws the failure copy instead of the buttons.
  const offersUpgrade = !loading && !loadFailed && plan === "free";
  useFunnelOnce("upgrade_shown", offersUpgrade, { userId: userId || undefined, email: email || undefined, refusalCode: SURFACE });

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <Link href="/" className="relative tap flex min-w-0 items-center gap-2">
          <NavLogo size={40} />
          {/* Gone below `sm`, the way app/signed-in-home.tsx's is and for the
              same reason: this nav carries two buttons on the right, and at
              320px in German they and the wordmark want more room than the
              row has. `truncate` alone stopped the word painting over them,
              but an ellipsised brand reads as a bug rather than as a choice
              — and on a phone the picture beside it already says Stydra. */}
          <span className="hidden truncate text-xl font-semibold sm:inline">Stydra</span>
        </Link>
        {/* `relative` so these two paint over the logo's tap region: at 320
            in German the row is full, the logo's box meets "Settings" with no
            gap, and the region's 8px to the right would take that button's
            first 8px. Positioned and later in the tree, they keep their own
            taps.
            A flex item is squeezed to its narrowest before the row gives
            up, and the narrowest a label gets is a syllable: at 320 German
            broke "Einstellungen" inside the word, three lines in a 68px
            button, and Portuguese the same. `whitespace-nowrap` keeps each
            label whole, and where the two whole labels and the logo are
            wider than the phone (German and Portuguese at 320),
            `flex-wrap` puts the second under the first, against the right
            edge, instead of crushing either. The tighter padding and gap
            below `sm` are what keep French and English on one row at 320,
            and `px-2.5` rather than `px-3` is what keeps Portuguese on one
            at 360: with 12px a side the pair wanted 274.3px of the 272
            beside the logo, "Meus pacotes" went under "Configurações", and
            the header stood 144px tall instead of 92 with the whole page
            52px lower. 2px off each of the four sides leaves 266.3. */}
        <div className="relative flex flex-wrap items-center justify-end gap-2 sm:gap-3">
          <Link href="/settings" className="px-2.5 sm:px-4 py-2 btn-ghost text-sm whitespace-nowrap"
            >{t("profile.settings")}</Link>
          <Link href="/dashboard" className="px-2.5 sm:px-4 py-2 btn-ghost text-sm whitespace-nowrap"
            >{t("profile.myPacks")}</Link>
        </div>
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-3xl px-6 pb-24 pt-8">
        {loading ? (
          <p className="text-sm" style={{ color: S.muted }}>{t("profile.loading")}</p>
        ) : loadFailed ? (
          <LoadFailed onRetry={() => { setLoadFailed(false); setLoading(true); setReloadKey((k) => k + 1); }} />
        ) : (
          <>
            <div className="panel p-6">
              {/* `sr-only` rather than `hidden`, because display:none takes the
                  input out of the tab order and the only two ways to reach the
                  picker were onClick handlers on a div and a p — neither of
                  which a keyboard can press. The caption is the label, so it is
                  also what a screen reader announces the control as; the avatar
                  itself keeps its click for the mouse. */}
              {/* The control that actually starts the upload, so the one the flag
                  has to be on: both labels below reach the picker through this
                  input, and a disabled input answers neither of them. */}
              <input id="profile-avatar" ref={fileRef} type="file" accept={AVATAR_ACCEPT}
                className="peer sr-only"
                disabled={savingAvatar}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) { setSaveError(null); void uploadAvatar(file); }
                }} />
              {/* The hand cursor goes with the input's `disabled`: a label whose
                  control is disabled opens nothing, so leaving it would be the
                  one thing on the row still claiming a tap does something. */}
              <label htmlFor="profile-avatar"
                className={`transition-colors duration-fast ease-out mb-4 flex h-20 w-20 items-center justify-center rounded-full overflow-hidden ${savingAvatar ? "cursor-default opacity-60" : "cursor-pointer hover:opacity-80"}`}
                style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}>
                {/* The hiding goes on the fallback, not on the <label>: this
                    label is one of the two that name the file input, and a
                    hidden label is a name that may or may not survive the
                    browser's name computation. */}
                {avatarUrl
                  ? // eslint-disable-next-line @next/next/no-img-element -- arbitrary user-set avatar host; see leaderboard for rationale.
                    <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
                  : <Icon name="cap" size={16} />}
              </label>
              {/* And it says which of the two it is doing, like every other
                  control on this screen and like the button /settings puts in
                  the same place. */}
              <label htmlFor="profile-avatar" className={`block text-xs mb-3 peer-focus-visible:[outline:2px_solid_var(--primary)] peer-focus-visible:[outline-offset:2px] ${savingAvatar ? "cursor-default" : "cursor-pointer"}`}
                style={{ color: S.muted }}>{savingAvatar ? t("profile.saving") : t("profile.clickToChangePhoto")}</label>

              {saveError && (
                <p role="alert" className="mb-3 text-xs" style={{ color: "#F87171" }}>{t(saveError.key, saveError.vars)}</p>
              )}

              {editingUsername ? (
                <>
                <div className="flex flex-wrap items-center gap-2 mt-2">
                  <input type="text" id="profile-username" value={newUsername}
                    maxLength={USERNAME_MAX}
                    {...NOT_A_SENTENCE}
                    enterKeyHint="done"
                    {...soleFieldError(usernameMsg, "profile-username", "profile-username-msg")}
                    onChange={(e) => { setNewUsername(e.target.value.toLowerCase()); setUsernameMsg(null); }}
                    onKeyDown={(e) => { if (isSubmitEnter(e)) void saveUsername(); }}
                    aria-label={t("profile.usernamePlaceholder")}
                    placeholder={t("profile.usernamePlaceholder")}
                    className="rounded-lg px-4 py-2 text-sm outline-none"
                    style={{ background: S.bg, border: `1px solid ${S.primary}`, color: S.text }} />
                  <button onClick={() => void saveUsername()} disabled={saving}
                    className="px-4 py-2 btn-glow text-sm disabled:opacity-50"
                    >
                    {saving ? t("profile.saving") : t("profile.save")}
                  </button>
                  <button onClick={() => { setEditingUsername(false); setUsernameMsg(null); }}
                    className="px-4 py-2 btn-ghost text-sm"
                    >{t("common.cancel")}</button>
                </div>
                {/* Always an alert, never a status: a rename that works closes
                    the editor and the new name is on screen, so the only thing
                    this box ever has to say is what went wrong. /settings keeps
                    both roles because its field stays put and needs to confirm. */}
                {usernameMsg && (
                  <p id="profile-username-msg" role="alert"
                    className="mt-2 text-xs" style={{ color: "#F87171" }}>
                    {t(usernameMsg.key, usernameMsg.vars)}
                  </p>
                )}
                </>
              ) : (
                <div className="mt-2">
                  <h1 className="font-display text-3xl sm:text-4xl font-semibold" style={{ color: S.text }}>{displayName}</h1>
                  <button onClick={() => { setNewUsername(username); setUsernameMsg(null); setEditingUsername(true); }}
                    className="transition-colors duration-fast ease-out relative tap mt-1 text-xs" style={{ color: S.muted }}>
                    {username && username.trim() !== "" ? t("profile.editUsername") : t("profile.setUsername")}
                  </button>
                </div>
              )}

              <div className="mt-3 flex items-center gap-2 flex-wrap">
                <div className="inline-block rounded-full px-2.5 py-0.5 text-xs font-medium"
                  style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}`, color: S.primary }}>
                  {t("profile.levelBadge", { n: level.index + 1, name: levelName(t, level) })}
                </div>
                {/* Suppressed rather than guessed: this ternary ends in
                    `t("profile.free")`, so a tier this build hasn't heard of
                    wore the Free badge on the profile of somebody paying for
                    it. See isPlan in lib/plan.ts. */}
                {isPlan(plan) && (
                <div className="inline-block rounded-full px-2.5 py-0.5 text-xs font-medium"
                  style={{
                    background: plan === "max" ? "color-mix(in srgb, #6366F1 12%, var(--bg))" : plan === "pro" ? "color-mix(in srgb, var(--primary) 12%, var(--bg))" : S.surface,
                    border: `1px solid ${plan === "max" ? "#6366F1" : plan === "pro" ? S.primary : S.border}`,
                    color: plan === "max" ? "#A5B4FC" : plan === "pro" ? S.primary : S.muted,
                  }}>
                  {plan === "pro" && <Icon name="check" size={16} weight={2.25} />}
                  {plan === "max" ? t("profile.max") : plan === "pro" ? t("profile.pro") : t("profile.free")}
                </div>
                )}
                {streak !== null && streak > 0 && (
                  <div className="inline-block rounded-full px-2.5 py-0.5 text-xs font-medium"
                    style={{ background: "color-mix(in srgb, #F59E0B 12%, var(--bg))", border: "1px solid #F59E0B", color: "#F59E0B" }}>
                    {t("profile.dayStreakBadge", { count: streak })}
                  </div>
                )}
              </div>

              <div className="mt-6">
                <div className="mb-1 flex justify-between text-xs tnum" style={{ color: S.muted }}>
                  <span>{formatNumber(locale, xp)} XP</span>
                  {/* `remaining`, not `next.min`: the string is "{xp} XP to
                      {name}", and this passed the next rung's threshold — so a
                      student twenty XP short of Expert read "1000 XP to Expert"
                      beside a bar sitting at 95%. The dashboard said "20". */}
                  <span>{level.next ? t("profile.xpToNext", { xp: level.remaining, name: levelName(t, level.next) }) : t("profile.maxLevelShort")}</span>
                </div>
                <div className="h-2 w-full rounded-full" style={{ background: S.border }}>
                  <div className="h-2 rounded-full" style={{ width: `${level.progress}%`, background: S.primary }} />
                </div>
              </div>
            </div>

            <div className="rows mt-6" style={{ borderTop: `1px solid ${S.border}`, borderBottom: `1px solid ${S.border}` }}>
              {[
                { value: formatNumber(locale, packs), label: t("profile.packsCreated") },
                { value: formatNumber(locale, totalCards), label: t("profile.totalFlashcards") },
                { value: formatNumber(locale, xp), label: t("profile.totalXp") },
                // The flame used to be inside the string — `${streak}🔥` —
                // where there is no element to mark as decoration and the
                // number came out as "12 fire".
                { value: streak === null ? "—" : formatNumber(locale, streak), icon: "flame" as const, label: t("profile.dayStreak") },
              ].map((stat) => (
                <div key={stat.label} className="flex items-baseline justify-between gap-4 py-2.5">
                  <p className="label">{stat.label}</p>
                  <p className="mono tnum inline-flex items-baseline gap-1.5 text-sm" style={{ color: S.text }}>
                    {stat.value}{stat.icon && <Icon name={stat.icon} size={13} aria-hidden style={{ color: S.primary }} />}
                  </p>
                </div>
              ))}
            </div>

            <div className="panel mt-6 p-6">
              <h2 className="font-display text-lg font-semibold mb-4" style={{ color: S.text }}>{t("profile.yourLevels")}</h2>
              <div className="rows">
                {LEVELS.map((l, i) => (
                  <div key={l.min} className="flex items-center gap-3 py-2.5">
                    <div className="h-2 w-2 shrink-0 rounded-full" style={{ background: xp >= l.min ? S.primary : S.border }} />
                    <span className="text-sm font-medium" style={{ color: xp >= l.min ? S.text : S.muted }}>
                      {t("profile.levelBadge", { n: i + 1, name: levelName(t, l) })}
                    </span>
                    {/* Through formatNumber like every other number on this
                        page — this one was bare, so the ladder read "1000 XP"
                        under a header that said "١٬٠٠٠". */}
                    <span className="mono tnum ml-auto text-xs" style={{ color: S.muted }}>{formatNumber(locale, l.min)} XP</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Achievements */}
            {(() => {
              // `streak ?? 0`: a badge is permanent once unlocked, so an unknown
              // streak has to count as none. Nothing is lost by waiting for the
              // next load — a badge handed out on a failed read cannot be
              // taken back.
              //
              // Permanent is also why the badges are given the best run and
              // not only the current one: this line used to pass `streak`
              // alone, so twelve days in a row followed by a missed weekend
              // put the padlock back on "Reach a 3-day streak". The larger of
              // the two, because the current streak forgives a missed day and
              // can be the longer.
              const stats: AchievementStats = { packs, totalCards, mastered, streak: Math.max(streak ?? 0, bestStreak), xp, sharedJoined };
              const unlocked = unlockedCount(stats);
              return (
                <div className="panel mt-6 p-6">
                  <div className="flex items-baseline justify-between gap-3 mb-4">
                    <h2 className="font-display text-lg font-semibold" style={{ color: S.text }}>{t("profile.achievements")}</h2>
                    <span className="label tnum shrink-0">
                      {t("profile.unlocked", { n: unlocked, total: ACHIEVEMENTS.length })}
                    </span>
                  </div>
                  <div className="rows">
                    {ACHIEVEMENTS.map((a) => {
                      const done = isUnlocked(a, stats);
                      const prog = achievementProgress(a, stats);
                      const title = t(achievementTitleKey(a));
                      const desc = t(achievementDescKey(a), { n: a.goal });
                      return (
                        // See the same strip on the dashboard: the card used
                        // to fade to 0.7 when locked, which put its name and
                        // description at 3.31:1. Background, border and the
                        // greyed icon already say locked.
                        <div key={a.id} className="flex items-start gap-3 py-3">
                          <Icon name={done ? a.icon : "lock"} size={18} weight={done ? 1.7 : 1.5}
                            className="mt-0.5 shrink-0" style={{ color: done ? S.primary : S.muted }} />
                          {/* See the dashboard's strip: the padlock, the grey
                              and the tick are three visual cues and no words. */}
                          <span className="sr-only">
                            {done ? t("common.unlocked") : t("common.locked")}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-baseline justify-between gap-3">
                              <p className="text-sm font-medium leading-tight" style={{ color: done ? S.text : S.muted }}>{title}</p>
                              {done && <Icon name="check" size={14} weight={2.25} className="shrink-0" style={{ color: S.primary }} />}
                            </div>
                            <p className="text-xs mt-0.5 leading-tight" style={{ color: S.muted }}>{desc}</p>
                            {!done && (
                              <div className="mt-2 flex items-center gap-2">
                                <div className="h-1 flex-1 rounded-full" style={{ background: S.border }}>
                                  <div className="h-1 rounded-full" style={{ width: `${prog}%`, background: S.primary }} />
                                </div>
                                <span className="mono tnum text-xs" style={{ color: S.muted }}>{prog}%</span>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            {/* By rank: `plan !== "max"` offered a tier above Max a card
                headed "Upgrade your plan" with a switch-to-Max button on it. */}
            {planRank(plan) < planRank("max") && (
              <div className="mt-6 rounded-xl p-6" style={{ background: "color-mix(in srgb, var(--primary) 10%, var(--bg))", border: `1px solid ${S.primary}` }}>
                <div className="flex items-center justify-between flex-wrap gap-4">
                  <div>
                    <h2 className="font-display text-lg font-semibold" style={{ color: S.text }}>
                      {paying ? t("profile.goMax") : t("profile.upgradePlan")}
                    </h2>
                    <p className="text-sm mt-1 max-w-[var(--measure)]" style={{ color: S.prose }}>
                      {paying ? t("profile.goMaxSub") : t("profile.upgradePlanSub")}
                    </p>
                  </div>
                  <div className="flex gap-3 flex-wrap">
                    {plan === "free" ? (
                      <>
                        <CheckoutLink plan="pro" userId={userId} email={email} surface={SURFACE}
                          className="px-5 py-2.5 btn-glow text-sm">
                          {t("profile.upgradePro")}
                        </CheckoutLink>
                        <CheckoutLink plan="max" userId={userId} email={email} surface={SURFACE}
                          className="px-5 py-2.5 btn-ghost text-sm">
                          {t("profile.upgradeMax")}
                        </CheckoutLink>
                      </>
                    ) : (
                      <NewTabLink href={managePlanUrl(portalUrl)}
                        className="px-5 py-2.5 btn-glow text-sm">
                        {t("profile.switchMax")}
                      </NewTabLink>
                    )}
                  </div>
                </div>
                {/* The year, under the two checkout buttons and only with them:
                    Pro's year, since there is no yearly Max, and nothing at all
                    unless a yearly variant is configured. The same line and the
                    same 44px as /settings: 8px up into its 16px margin, 16px
                    down into the trust block's. */}
                {plan === "free" && (
                  <YearlyAlt surface={SURFACE} userId={userId} email={email}
                    className="mt-4 relative tap tap-tall-under block w-fit text-sm underline underline-offset-4" />
                )}
                {/* Only under the two checkout buttons. The other branch of
                    that ternary is the customer portal, which is a page this
                    reader has already paid through — a refund promise and the
                    processor's name are answers to a question they asked
                    months ago. Same two-plan reason as /settings for leaving
                    the `plan` prop off: see the note there. */}
                {plan === "free" && <CheckoutTrust />}
              </div>
            )}

            {/* Outside that gate on purpose. It used to sit inside, so the card
                that offers a tier above yours carried the screen's only link to
                billing — and a Max subscriber, who by rank is offered nothing,
                got no link at all. Neither did anyone on a plan name this build
                doesn't know, whose rank is Infinity. They are the two readers
                most likely to be looking for it. */}
            <p className="text-xs mt-6" style={{ color: S.muted }}>
              <NewTabLink href={managePlanUrl(portalUrl)}
                className="underline underline-offset-4" style={{ color: S.accent }}>{t("profile.manageSub")}</NewTabLink>
            </p>
            {/* Covers the switch-to-Max button in the card above as well — it
                opens the same URL, and both are on screen together. */}
            <BillingHint portalUrl={portalUrl} className="mt-2 text-xs" />

            <div className="mt-6">
              <button onClick={() => void signOutOfThisDevice(supabase)}
                className="px-5 py-2.5 btn-ghost text-sm"
                >
                {t("profile.signOut")}
              </button>
            </div>
          </>
        )}
      </main>
    </div>
  );
}