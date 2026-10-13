"use client";

import { supabase } from "@/lib/supabase";
import { sharedGetUser } from "@/lib/shared-user";
import { signOutOfThisDevice } from "@/lib/sign-out";
import { readProfile, saveProfile, isUsernameTaken, DUPLICATE_KEY } from "@/lib/profile";
import Link from "next/link";
import { useState, useEffect, useRef, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import LanguageSelector from "@/components/LanguageSelector";
import LoadFailed from "@/components/LoadFailed";
import { useI18n } from "@/app/language-provider";
import { withReadersLanguage } from "@/lib/i18n/account-language";
import { managePlanUrl } from "@/lib/checkout";
import { isPlan } from "@/lib/plan";
import { billingOutlivesDeletion, manageUrlIn } from "@/lib/cancel-first";
import { readApi } from "@/lib/api-response";
import { hereNow, signInHref } from "@/lib/safe-path";
import { authCheckResult } from "@/lib/auth-screen";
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
 * One impression covers both buttons on the card, and both of them send the
 * same label on the click, so shown→checkout divides one population.
 * See the `surface` prop in components/CheckoutLink.tsx.
 */
const SURFACE = "settings";

/**
 * What this browser can do about push, read in render rather than in an effect.
 *
 * Same three arguments and the same reasoning as app/upgrade/page.tsx: the
 * third is what the prerender emitted and what hydration has to agree with,
 * and the real one is read on the pass after. `pushSupport()` asks
 * `Notification.permission` and the display mode, neither of which exists on
 * the server, so null is the only honest server answer — and it is also the
 * state in which this panel draws no row, which is the honest thing to draw
 * before the question has been put.
 *
 * Nothing notifies, because nothing can: permission changes in the browser's
 * own settings, and a student who goes there comes back to this page through a
 * reload. The one change that happens in this tab is the student pressing the
 * button, and that is an event, so it is held in ordinary state — see
 * `pressedPush` below.
 */
const pushNeverChanges = () => () => {};
const pushNotAskedYet = () => null;
import { useSingleFlight } from "@/lib/single-flight";
import { authErrorKey, rejects } from "@/lib/auth-errors";
import { type KeyedMsg, type KeyedFieldMsg, soleFieldError, groupFieldError } from "@/lib/field-error";
import { fetchWithDeadline, thrownMessageKey } from "@/lib/fetch-deadline";
import { prepareAvatar, avatarProblemKey, cacheBusted, MAX_AVATAR_MB } from "@/lib/avatar";
import { AVATAR_ACCEPT } from "@/lib/avatar-store";
import { MIN_PASSWORD } from "@/lib/password";
import { enablePush, forgetPushDismissed, primePushKey, pushSupport, type PushSupport } from "@/lib/push-client";
import { checkUsername, USERNAME_MAX } from "@/lib/username";
import { buildAccountExport } from "@/lib/account-export";
import { downloadFile, exportFilename } from "@/lib/export";
import { NOT_A_SENTENCE, SHOUTED } from "@/lib/field-keyboard";
import { isSubmitEnter } from "@/lib/keyboard";
import { forgetAccount } from "@/lib/store-sweep";
import { Icon } from "@/components/Icon";
import { BrowserHint } from "@/components/BrowserHint";
import { useInAppBrowser } from "@/lib/use-in-app-browser";



export default function SettingsPage() {
  const router = useRouter();
  const { t, locale, wanted } = useI18n();
  const [userId, setUserId] = useState("");
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [newUsername, setNewUsername] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [savingEmail, setSavingEmail] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [savingUsername, setSavingUsername] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteInput, setDeleteInput] = useState("");
  const [deleteReason, setDeleteReason] = useState("");
  /**
   * The deletion's own message, because it is not a verdict on any input.
   *
   * It used to be written into `emailMsg`, which is rendered under the change-
   * email box in a card several screens up from the Danger Zone. A student who
   * typed DELETE and pressed the button watched it re-enable in silence, while
   * the sentence saying we couldn't delete their account was painted where it
   * reads as a complaint about their email address — and `soleFieldError`
   * describes that input by whatever `emailMsg` holds, so tabbing into "New
   * email address" read the deletion failure out as that box's description.
   * One keystroke in the email field then cleared it, taking the only record of
   * the failure with it.
   *
   * Kept as a `KeyedFieldMsg` for the colour and the `role`, but never with
   * `invalid`: the value in the confirm box was right — that is why the request
   * was sent — and marking it wrong would be a second false claim on top of the
   * first.
   */
  const [deleteMsg, setDeleteMsg] = useState<KeyedFieldMsg | null>(null);
  /**
   * The manage-billing link from the route's `cancel_billing_first` refusal,
   * once it has been shown. Non-null is also the acknowledgement: the next
   * press sends `billingCancelled`, because the student has now read the
   * refusal and the link beside it. See `billingSettledIn` in lib/cancel-first.ts
   * for why a refusal the student can't get past would be wrong.
   */
  const [billingLink, setBillingLink] = useState<string | null>(null);
  const [emailMsg, setEmailMsg] = useState<KeyedFieldMsg | null>(null);
  const [passwordMsg, setPasswordMsg] = useState<KeyedFieldMsg | null>(null);
  const [usernameMsg, setUsernameMsg] = useState<KeyedFieldMsg | null>(null);
  // Separate from usernameMsg so the message renders next to the avatar the
  // user just picked, not under the username field further down.
  const [avatarMsg, setAvatarMsg] = useState<KeyedMsg | null>(null);
  /**
   * Whether a picture is on its way up.
   *
   * The avatar was the one write on this page with no flag behind it. Every
   * other control here goes grey and says "Saving…" for the length of its round
   * trip; picking a photo re-encoded it, pushed up to five megabytes, and wrote
   * the profile row with the screen in exactly the state it was in before the
   * tap — same button, same old picture. On a phone that is several seconds of
   * a screen that says nothing happened.
   *
   * And it is not only silence. Both ways into the picker stayed live, so the
   * student who concluded it hadn't worked picked a second photo, and the
   * second upload is not a repeat of the first: `prepareAvatar` keys the object
   * by what the file turns out to be — `<uid>.webp` for anything it shrinks,
   * `<uid>.png`/`.jpg` for what it leaves alone — so two picks are two
   * different objects and two independent writes of `avatar_url`, settling in
   * whatever order the network hands back. The picture they chose second could
   * lose to the one they chose first, in the friends list and on the
   * leaderboard as well as here, with the loser left in a public bucket.
   */
  const [savingAvatar, setSavingAvatar] = useState(false);
  const [plan, setPlan] = useState("free");
  const [portalUrl, setPortalUrl] = useState<string | null>(null);
  // Someone who just paid in the checkout tab comes back to this one. The
  // read that says so also carries their signed billing link, which Manage
  // billing appears needing.
  usePlanRefresh(userId, plan, setPlan, { onPortalUrl: setPortalUrl });
  const [remindersEnabled, setRemindersEnabled] = useState(true);
  const [savingReminders, setSavingReminders] = useState(false);
  const [remindersMsg, setRemindersMsg] = useState<KeyedMsg | null>(null);
  /**
   * What the browser said when asked, and what it answered when pressed.
   *
   * Two sources because they are two different facts. The store is what is
   * true on arrival; `pressedPush` is what the permission prompt returned
   * during this visit, which the store cannot see — `Notification.permission`
   * has changed by then, but nothing re-runs a snapshot that never notifies.
   * The press wins where it has an answer.
   */
  const browserPush = useSyncExternalStore<PushSupport | null>(pushNeverChanges, pushSupport, pushNotAskedYet);
  const [pressedPush, setPressedPush] = useState<PushSupport | null>(null);
  const pushState = pressedPush ?? browserPush;
  // Instagram's and Facebook's browsers, where no answer about this browser is
  // the useful one: the student is one tap from a browser that can. Resolved in
  // an effect on mount, long before the loader below lets the row draw.
  const inApp = useInAppBrowser();
  // Every state but these two is a sentence rather than a control.
  const pushAnswers = pushState !== "on" && pushState !== "ready";
  const [enablingPush, setEnablingPush] = useState(false);
  const [pushMsg, setPushMsg] = useState<KeyedMsg | null>(null);
  // Fetch the VAPID key while the student is still reading the panel. The
  // press below has to raise the browser's prompt before it awaits anything
  // that reaches the network, or the click is over by the time it asks and
  // Safari refuses outright — see `primePushKey`.
  useEffect(() => {
    if (pushState === "ready") primePushKey();
  }, [pushState]);
  const [exportState, setExportState] = useState<"idle" | "working" | "done" | "partial" | "failed">("idle");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Retry starts a second load without cancelling the first, so the attempt
    // the student gave up on can land afterwards and write its own failure over
    // a screen that has already loaded. Nothing this run read reaches the
    // screen once the run has been replaced. See tests/stale-effect.test.ts.
    let alive = true;
    async function load() {
      // Shared with the language provider's read (lib/shared-user.ts). Fine
      // because this runs only on mount and Retry: a re-read within 10 s of
      // `updateUser({ email })`, same token, would get the held answer with
      // the old email in it.
      const { data: userData, error: userError } = await sharedGetUser(supabase);
      if (!alive) return;
      if (!userData.user) {
        // No user is two different facts in one slot. `getUser()` is a network
        // round-trip, so it answers "nobody" both when the session is genuinely
        // over and when it never reached the auth server at all — a dropped
        // connection, a 502 from the platform, a reply it could not parse. This
        // branch used to read them as one and navigate, which threw a student
        // whose session is perfectly valid off the page they were editing on
        // the strength of a question that was never answered. The screen this
        // sends them to draws its own "couldn't check" state rather than a
        // form, so it was not a loop — it was just a settings page that
        // vanished mid-visit, with whatever they had typed in it.
        //
        // `authCheckResult` is the same three-way /auth decides by: a verdict
        // on the token (400/401/403, or no error at all) is an answer, and
        // everything else is silence. Only the answer may move the reader.
        if (authCheckResult(false, userError) === "failed") {
          console.error("[settings] couldn't read the session:", userError);
          setLoadFailed(true);
          setLoading(false);
          return;
        }
        // With where they were, not just to the form. This fires when the gate's
        // `getSession()` is happy and this `getUser()` is not — a refresh token
        // that expired or was revoked while the student was on the page — so the
        // reader is mid-visit rather than arriving, and a bare /auth would land
        // them back on the dashboard with the settings they opened it for gone.
        router.replace(signInHref(hereNow()));
        return;
      }
      setUserId(userData.user.id);
      setEmail(userData.user.email ?? "");
      setNewEmail(userData.user.email ?? "");
      const { row: profile, error: profileError } = await readProfile<{
        username?: string | null;
        avatar_url?: string | null;
        plan?: string | null;
        customer_portal_url?: string | null;
        reminders_enabled?: boolean | null;
      }>(supabase, userData.user.id);
      if (!alive) return;
      // The error used to be dropped here. `plan` starts at "free", so a read
      // that failed showed a subscriber the free tier with two live checkout
      // buttons under it and no way to manage the subscription they have — the
      // same mistake, on the one screen whose whole job is telling somebody
      // what they're paying for. A null row with a null error is different:
      // that is a real account with no profile row yet.
      if (profileError) {
        console.error("[settings] couldn't read your profile:", profileError);
        setLoadFailed(true);
        setLoading(false);
        return;
      }
      setLoadFailed(false);
      if (profile) {
        setUsername(profile.username ?? "");
        setNewUsername(profile.username ?? "");
        setAvatarUrl(profile.avatar_url ?? "");
        setPlan(profile.plan ?? "free");
        setPortalUrl(profile.customer_portal_url ?? null);
        // Reminders default ON — only an explicit false (opt-out) turns it off.
        setRemindersEnabled(profile.reminders_enabled !== false);
      }
      setLoading(false);
    }
    // Nothing used to be waiting on the far end of this promise, so a throw
    // anywhere inside left the screen on its spinner with no message and
    // nothing to press. See tests/loader-crash.test.ts.
    load().catch((e) => {
      console.error("[settings] couldn't load your settings:", e);
      if (!alive) return;
      setLoadFailed(true);
      setLoading(false);
    });
    return () => { alive = false; };
    // `router` is a stable identity in the App Router, so listing it keeps this
    // a mount-only load while satisfying the exhaustive-deps check.
  }, [router, reloadKey]);

  async function runUpdateEmail() {
    if (!newEmail || newEmail === email) return;
    setSavingEmail(true);
    setEmailMsg(null);
    try {
      const { error } = await supabase.auth.updateUser({ email: newEmail });
      if (error) {
        // `error.message` is Supabase's, written for whoever integrated it and
        // English on a page that ships in nine languages. authErrorKey turns
        // the stable code into one of ours, and keeps the real text for us.
        console.error("[settings] email change failed:", error);
        setEmailMsg({
          type: "error",
          key: authErrorKey(error),
          // Taken, or not an address. A rate limit or a dead session is
          // not a verdict on what's in the box, so it doesn't mark it.
          invalid: rejects(error, "email") ? "settings-email" : undefined,
        });
      } else {
        setEmailMsg({ type: "success", key: "settings.emailConfirmSent" });
      }
    } catch (e) {
      // The SDK hands most failures back as that `error` value; a dead network
      // throws instead. Unwrapped, the throw skipped the clear below — and the
      // Save button is disabled for as long as the flag is true.
      console.error("[settings] email change failed:", e);
      setEmailMsg({ type: "error", key: thrownMessageKey(e) });
    } finally {
      setSavingEmail(false);
    }
  }

  async function toggleReminders() {
    const next = !remindersEnabled;
    // Optimistic: flip immediately, revert on failure so the switch never lies.
    setRemindersEnabled(next);
    setSavingReminders(true);
    setRemindersMsg(null);
    try {
      // Update-only would report success and save nothing when the profile row
      // isn't there yet — so the switch would read "off" while the emails kept
      // arriving, which is the one thing an unsubscribe control must never do.
      const { error } = await saveProfile(supabase, userId, { reminders_enabled: next });
      if (error) {
        // The switch snapping back on its own looks like a bug in the switch. It
        // matters most in the off direction: someone unsubscribing watches the
        // control refuse them and has no idea the emails are still coming.
        console.error("[settings] reminder preference not saved:", error);
        setRemindersEnabled(!next);
        setRemindersMsg({ key: "settings.remindersFailed" });
      }
    } catch (e) {
      // The same revert, for a failure that arrives as a throw. The switch was
      // flipped optimistically several lines up, so leaving it alone would tell
      // somebody the emails had stopped when nothing had been saved.
      console.error("[settings] reminder preference not saved:", e);
      setRemindersEnabled(!next);
      setRemindersMsg({ key: "settings.remindersFailed" });
    } finally {
      setSavingReminders(false);
    }
  }

  /**
   * Raise the browser's permission prompt — the one thing no other screen here
   * could do.
   *
   * The switch above writes `profiles.reminders_enabled`, which silences both
   * channels; it has never been able to turn push *on*, because that needs a
   * prompt and a subscription, and the only surface that raised one was the
   * session summary. So a student who tapped "Not now" there was locked out of
   * the only channel that does not depend on this domain's mail reputation.
   *
   * `forgetPushDismissed` goes with the success rather than with the press: a
   * press that the browser refuses has not changed their mind about being
   * asked, it has ended the conversation in a place only they can reopen.
   */
  async function turnOnPush() {
    if (enablingPush || !userId) return;
    setEnablingPush(true);
    setPushMsg(null);
    try {
      const result = await enablePush(userId);
      if (result === "on") {
        forgetPushDismissed(userId);
        setPressedPush("on");
      } else if (result === "denied") {
        // Not an error message: the browser answered, and the answer is a
        // state this row can draw. `pushSupport()` would say the same on the
        // next load.
        setPressedPush("denied");
      } else if (result === "dismissed") {
        // The student closed the browser's own prompt without choosing. That
        // is not a refusal — nothing is stored, `pushSupport()` still says
        // "ready", and the browser will ask again on the next press. So the
        // row is left exactly as it was: no `pressedPush`, which would draw
        // the go-and-change-your-browser-settings line at a browser that has
        // blocked nothing, and no `pushMsg`, because nothing went wrong.
      } else {
        // "unavailable" — no VAPID key on this deployment, or the subscribe
        // POST failed. Neither is the student's doing and neither is a state
        // worth drawing, so the row stays as it was and says what happened.
        // It no longer covers a prompt the browser refused to raise: that was
        // `enablePush` awaiting the VAPID key before asking, which spends the
        // gesture, and it is fixed at the source — see `primePushKey`.
        setPushMsg({ key: "settings.pushFailed" });
      }
    } catch (error) {
      // `enablePush` posts the new subscription to /api/push/subscribe, and a
      // fetch that never leaves the browser throws straight past every branch
      // above. The student pressed a button; something has to change.
      console.error("[settings] enabling push failed:", error);
      setPushMsg({ key: "settings.pushFailed" });
    } finally {
      setEnablingPush(false);
    }
  }

  async function runUpdatePassword() {
    // One sentence sits under all three boxes, so each refusal says which
    // box it is about — "your passwords don't match" is about the confirm
    // box, and used to point at nothing.
    //
    // Written out rather than routed through a local helper: the id next to an
    // `invalid:` key is what tests/error-describes-field.test.ts reads to check
    // that every field this app blames is one it renders, and a helper would
    // hide these five from it.
    if (!currentPassword) { setPasswordMsg({ type: "error", key: "settings.enterCurrentPassword", invalid: "settings-current-password" }); return; }
    if (!newPassword) { setPasswordMsg({ type: "error", key: "settings.enterNewPassword", invalid: "settings-new-password" }); return; }
    if (newPassword !== confirmPassword) { setPasswordMsg({ type: "error", key: "settings.passwordsNoMatch", invalid: "settings-confirm-password" }); return; }
    if (newPassword.length < MIN_PASSWORD) { setPasswordMsg({ type: "error", key: "settings.passwordMin", invalid: "settings-new-password" }); return; }
    if (currentPassword === newPassword) { setPasswordMsg({ type: "error", key: "settings.passwordMustDiffer", invalid: "settings-new-password" }); return; }

    setSavingPassword(true);
    setPasswordMsg(null);

    try {
      await changePassword();
    } catch (e) {
      // Two round-trips below, and a throw from either used to skip every
      // setSavingPassword(false) in the function — leaving Save disabled with
      // all three fields still full of what was typed into them.
      console.error("[settings] password change failed:", e);
      setPasswordMsg({ type: "error", key: thrownMessageKey(e) });
    } finally {
      setSavingPassword(false);
    }
  }

  /** The round-trips, split out so the flag above has one place it's cleared. */
  async function changePassword() {
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password: currentPassword,
    });

    if (signInError) {
      // Every failure here used to read as "wrong password", including the rate
      // limit — so someone who mistyped twice was then told their correct
      // password was wrong, and went off to reset a password that was fine.
      console.error("[settings] current-password check failed:", signInError);
      const wrong = signInError.code === "invalid_credentials";
      setPasswordMsg({
        type: "error",
        key: wrong ? "settings.currentPasswordWrong" : authErrorKey(signInError),
        // Same distinction the sentence above already makes: only the
        // wrong password marks the box, not the rate limit behind it.
        invalid: wrong ? "settings-current-password" : undefined,
      });
      return;
    }

    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      console.error("[settings] password change failed:", error);
      setPasswordMsg({
        type: "error",
        key: authErrorKey(error),
        invalid: rejects(error, "password") ? "settings-new-password" : undefined,
      });
    } else {
      setPasswordMsg({ type: "success", key: "settings.passwordUpdated" });
      setNewPassword("");
      setConfirmPassword("");
      setCurrentPassword("");
    }
  }

  async function runForgotPassword() {
    if (!email) return;
    setPasswordMsg(null);
    try {
      // The link says the language this reader asked for, like the same link
      // sent from /auth. The mail is opened wherever the reader's inbox is,
      // and a device with nothing stored drew the reset form in English for a
      // student who had pressed this in Sinhala. `wanted`, not `locale`: see
      // lib/i18n/account-language.ts.
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        // Not back here. This page's change-password form stays disabled until
        // you type your current password, and then checks it with a sign-in —
        // so a reset link that landed here dropped you at the same wall you were
        // trying to get around. /reset-password asks only for the new one.
        redirectTo: withReadersLanguage(`${window.location.origin}/reset-password`, wanted),
      });
      if (error) {
        console.error("[settings] reset email failed:", error);
        setPasswordMsg({ type: "error", key: authErrorKey(error) });
      } else {
        setPasswordMsg({ type: "success", key: "settings.resetEmailSent", vars: { email } });
      }
    } catch (e) {
      // Supabase hands most failures back in that `error`; a connection that
      // never opened throws instead, and this was the one action on the page
      // with nothing under it to catch that. The link is a plain bit of text
      // with no pending state and no disabled state, so a throw left the screen
      // exactly as it was before the press — indistinguishable from not having
      // pressed it. Somebody who cannot get into their account then waits for
      // an email that was never requested. Same sentence as the two forms above
      // it, for the same reason: the difference between a refusal that came
      // back and one that was thrown is ours, not theirs.
      console.error("[settings] reset email failed:", e);
      setPasswordMsg({ type: "error", key: thrownMessageKey(e) });
    }
  }

  async function runUpdateUsername() {
    // Check and save the same string — the length and charset rules used to run
    // against the raw input while the trimmed one was what got written. The
    // rules live in lib/username.ts now; /onboarding runs the same ladder and
    // the two were kept in step by hand.
    //
    // A blank name used to `return` with no message, so Save on a field holding
    // only spaces did nothing at all and said nothing about it.
    const { name, error: rule } = checkUsername(newUsername);
    if (rule) { setUsernameMsg({ type: "error", key: `settings.${rule}`, invalid: "settings-username" }); return; }

    setSavingUsername(true);
    setUsernameMsg(null);

    try {
      const { taken, error: checkError } = await isUsernameTaken(supabase, name, userId);
      if (checkError || taken) {
        // A check that failed is not a name that's free.
        setUsernameMsg({
          type: "error",
          key: checkError ? "settings.usernameFailed" : "settings.usernameTaken",
          // A check that failed is not a name that's taken, so it doesn't
          // get to call the name wrong either.
          invalid: checkError ? undefined : "settings-username",
        });
        return;
      }

      // The write's error was previously discarded, so a failed update — a lost
      // race on the unique index, RLS, offline — still reported success and the
      // UI showed a username the database didn't have.
      const { error } = await saveProfile(supabase, userId, { username: name });
      if (error) {
        // Losing the race to the same name is "taken", not a mystery failure.
        setUsernameMsg({
          type: "error",
          key: error.code === DUPLICATE_KEY ? "settings.usernameTaken" : "settings.usernameFailed",
          invalid: error.code === DUPLICATE_KEY ? "settings-username" : undefined,
        });
        return;
      }
      setUsername(name);
      setUsernameMsg({ type: "success", key: "settings.usernameUpdated" });
    } catch {
      setUsernameMsg({ type: "error", key: "settings.usernameFailed" });
    } finally {
      // Without this the Save button stays disabled until a reload if anything
      // above throws.
      setSavingUsername(false);
    }
  }

  async function uploadAvatar(file: File) {
    // Up before the first await, and the whole run inside the try. The re-encode
    // is part of the wait the student is looking at, so a flag raised after it
    // would leave both ways into the picker live for the slowest part of this
    // on the phones it is slowest on; and a throw out of `prepareAvatar` with
    // the flag already up would wedge the picker shut for good.
    setSavingAvatar(true);
    try {
      // The `accept` on the input below is a filter for the file picker, not a
      // check — see lib/avatar.ts for what used to get through it.
      const ready = await prepareAvatar(file, userId);
      if (!ready.ok) {
        setAvatarMsg({ key: avatarProblemKey(ready.problem, "settings"), vars: { mb: MAX_AVATAR_MB } });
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
        console.error("[settings] avatar upload failed:", uploadError);
        setAvatarMsg({ key: "settings.avatarFailed" });
        return;
      }
      const { data } = supabase.storage.from("avatars").getPublicUrl(path);
      // The key is derived from the user id, so a replacement reuses the old
      // URL exactly and every cache in between keeps the old photo.
      const url = cacheBusted(data.publicUrl);
      const { error } = await saveProfile(supabase, userId, { avatar_url: url });
      if (error) {
        console.error("[settings] avatar not saved to profile:", error);
        setAvatarMsg({ key: "settings.avatarFailed" });
        return;
      }
      setAvatarMsg(null);
      setAvatarUrl(url);
    } catch (e) {
      console.error("[settings] avatar upload failed:", e);
      setAvatarMsg({ key: "settings.avatarFailed" });
    } finally {
      setSavingAvatar(false);
    }
  }

  // One at a time — see lib/single-flight.ts. `savingEmail` and friends are
  // state, so they only disable the button a render after the click; the reset
  // link had no guard at all, and two of those spends the per-address email
  // limit on the same message.
  const updateEmail = useSingleFlight(runUpdateEmail);
  const updatePassword = useSingleFlight(runUpdatePassword);
  const forgotPassword = useSingleFlight(runForgotPassword);
  const updateUsername = useSingleFlight(runUpdateUsername);

  // One at a time — see lib/single-flight.ts. Nothing here is idempotent: a
  // second press writes a second copy of the leaving reason, and races the
  // first request to delete an account that is already half gone.
  const deleteAccount = useSingleFlight(runDeleteAccount);

  // Also single-flight, for a duller reason: a second press while the first is
  // still paging costs another few hundred rows over the wire and hands the
  // browser a second copy of the same file.
  const downloadData = useSingleFlight(runDownloadData);

  async function runDownloadData() {
    setExportState("working");
    try {
      // Read with the signed-in user's own client, so RLS decides what comes
      // back rather than a service-role key this page has no business holding.
      const { bundle, missing } = await buildAccountExport(
        supabase,
        { id: userId, email },
        // Not a guess: under a failed read `plan` is still its "free"
        // default, and a copy of your account is the wrong place to be told
        // you're on a tier you might not be on.
        loadFailed ? null : { username, plan, language: locale },
      );
      downloadFile(
        JSON.stringify(bundle, null, 2),
        exportFilename(`stydra-${username || "account"}-${bundle.exportedAt.slice(0, 10)}`, "json"),
        "application/json",
      );
      // A copy handed over as "everything" while a table is quietly missing is
      // the worst outcome here — it's the file someone keeps after deleting
      // the account. So a short read says so, and the list is in the file too.
      if (missing.length > 0) {
        console.error(`[settings] export incomplete: ${missing.join(", ")}`);
        setExportState("partial");
      } else {
        setExportState("done");
      }
    } catch (e) {
      console.error("[settings] export failed:", e);
      setExportState("failed");
    }
  }

  async function runDeleteAccount() {
    if (deleteInput !== "DELETE") return;
    // On the way in rather than on success, so the last attempt's failure is
    // down while this one is still in flight. Deliberately not cleared when the
    // confirm box is typed in: that message is not about what is in the box, and
    // wiping it on a keystroke is how the previous version lost it entirely.
    setDeleteMsg(null);
    setDeletingAccount(true);
    // Wrapped, because nothing caught a rejection in here: the button was
    // already disabled by `setDeletingAccount(true)`, so a dropped connection
    // left it that way — a student who had just typed DELETE and pressed the
    // button watching a spinner with no error and no second attempt available.
    try {
      // Capture the leaving reason before the account (and its rows) are gone.
      // Best effort on purpose: someone who has typed DELETE and pressed the
      // button is owed their deletion whatever happens to our churn notes, so a
      // failure here must not stop what follows — hence the inner try, which
      // swallows a throw the same way the `if (error)` swallows an error. It is
      // written with the user's own JWT under RLS, and supabase-js reports that
      // as `{ error }` rather than throwing, so a missing insert policy would
      // mean every reason ever given was dropped, with the only symptom being a
      // table that stays empty and looks like nobody bothered to answer.
      if (deleteReason.trim()) {
        try {
          const { error } = await supabase.from("feedback").insert({
            user_id: userId, email, type: "deletion", message: deleteReason.trim(),
          });
          if (error) console.error(`[settings] deletion feedback not saved: ${error.message}`);
        } catch (e) {
          console.error("[settings] deletion feedback not saved:", e);
        }
      }
      // The actual auth account can only be removed server-side (service role).
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetchWithDeadline("/api/delete-account", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
        body: JSON.stringify({ billingCancelled: billingLink !== null }),
        // No `message`: a deadline that passes is recognised by its type in
        // the catch below, which then names a key. A translated sentence
        // packed into the thrown error would be the same sentence frozen at
        // the moment the request started, one card up from the switcher.
      });
      if (!res.ok) {
        // readApi never throws. A paid plan is refused before anything is
        // deleted, with the portal link while the row holding it still exists.
        const refused = await readApi(res);
        setDeletingAccount(false);
        const billing = !refused.ok && refused.code === "cancel_billing_first";
        if (billing) setBillingLink(manageUrlIn(refused.body) ?? managePlanUrl(portalUrl));
        setDeleteMsg({ type: "error", key: billing ? "settings.cancelBillingFirst" : "settings.deleteFailed" });
        return;
      }
      // The rows and the avatar are gone; this is the copy the route has no
      // reach over. On the shared computer lib/user-scope.ts is written for, it
      // is the lecture transcript, the quiz answers, and the last piece of
      // homework this account photographed — and with the account deleted,
      // nothing will ever read those keys again or take them back.
      forgetAccount(userId);
      // Leaves for "/" itself, and cannot throw — which matters more here than
      // anywhere else this is called. The account is already gone by this line,
      // so a throw from the old `supabase.auth.signOut()` would have landed in
      // the catch below and told the student their deletion failed, next to a
      // Delete button for an account that no longer exists.
      await signOutOfThisDevice(supabase);
    } catch (err) {
      console.error("[settings] the deletion request never got an answer:", err);
      setDeletingAccount(false);
      setDeleteMsg({
        type: "error",
        // A deadline is worth naming — "that took too long" says to check the
        // connection and press it again — and what counts as one is decided in
        // `thrownMessageKey` rather than a second time here. Anything else that
        // reaches this catch is a dropped request, and this screen has a better
        // sentence for it than the general one, because it can point at support.
        key: thrownMessageKey(err, "settings.deleteFailed"),
      });
    }
  }

  // Same retry as every other screen that can fail to load: clear the banner,
  // put the spinner back, and run the effect again.
  const retry = () => {
    setLoadFailed(false);
    setLoading(true);
    setReloadKey((k) => k + 1);
  };

  // This screen puts two prices on it. `upgrade_shown` is the denominator of
  // shown→checkout, the rate the ad budget is steered by, and an offer nobody
  // counted makes that rate look better than it is. Both halves of the guard
  // matter: `plan` reads "free" until the profile arrives, so firing before
  // then counts an offer the subscriber was never made, and `loadFailed`
  // draws the failure copy instead of the buttons.
  const offersUpgrade = !loading && !loadFailed && plan === "free";
  useFunnelOnce("upgrade_shown", offersUpgrade, { userId: userId || undefined, email: email || undefined, refusalCode: SURFACE });

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ background: S.bg }}>
        <p className="text-sm" style={{ color: S.muted }}>{t("common.loading")}</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-3xl items-center justify-between px-6 py-6">
        <Link href="/" className="relative tap flex min-w-0 items-center gap-2">
          <NavLogo size={40} />
          <span className="truncate text-xl font-semibold">Stydra</span>
        </Link>
        <Link href="/profile" className="px-4 py-2 btn-ghost text-sm"
          >
          {t("settings.backToProfile")}
        </Link>
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-3xl px-6 pb-24 pt-8 space-y-6">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold">{t("settings.title")}</h1>
        {/* Above everything, because a failed read leaves the fields below
            empty and the emptiness is not the answer. */}
        {loadFailed && <LoadFailed onRetry={retry} />}

        {/* Language */}
        <div className="panel p-6 flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h2 className="font-display text-lg font-semibold" style={{ color: S.text }}>{t("settings.language")}</h2>
            <p className="text-sm mt-0.5 max-w-[var(--measure)]" style={{ color: S.prose }}>{t("settings.languageHint")}</p>
          </div>
          <LanguageSelector variant="full" />
        </div>

        {/* Profile */}
        <div className="panel p-6">
          <h2 className="font-display text-lg font-semibold mb-4" style={{ color: S.text }}>{t("settings.profile")}</h2>

          <div className="flex items-center gap-4 mb-6">
            {/* A label rather than a div with a click handler: this screen
                already has a real button below, so the keyboard has a way in
                and the input can stay out of the tab order — but a label gets
                the picture the same click for free, and there is then no
                element in the app that fakes a button badly. */}
            {/* The pointer goes with the input's `disabled` below. A label
                whose control is disabled activates nothing — the browser will
                not open the picker from here while one is uploading — so the
                hand cursor would be the last thing on this row still claiming
                otherwise. */}
            <label htmlFor="settings-avatar"
              className={`h-16 w-16 rounded-full overflow-hidden flex items-center justify-center ${savingAvatar ? "cursor-default opacity-60" : "cursor-pointer"}`}
              style={{ background: "color-mix(in srgb, var(--primary) 12%, var(--bg))", border: `1px solid ${S.primary}` }}>
              {/* Hidden on the fallback rather than on the <label>, which
                  names the file input — see /profile for the same shape. */}
              {avatarUrl
                ? // eslint-disable-next-line @next/next/no-img-element -- arbitrary user-set avatar host; see leaderboard for rationale.
                  <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
                : <Icon name="cap" size={16} />}
            </label>
            <div>
              {/* Says which of the two it is doing, like every other control on
                  this page. Disabled as well as relabelled: this button reaches
                  the picker through the input's own `click()`, so leaving it
                  live would be a control that opens nothing — and until the
                  flag existed it opened a second upload instead. */}
              <button onClick={() => fileRef.current?.click()} disabled={savingAvatar}
                className="px-4 py-2 btn-ghost text-sm disabled:opacity-50"
                >
                {savingAvatar ? t("settings.saving") : t("settings.changePhoto")}
              </button>
              <p className="text-xs mt-1" style={{ color: S.muted }}>{t("settings.photoHint", { mb: MAX_AVATAR_MB })}</p>
              {avatarMsg && <p role="alert" className="text-xs mt-1" style={{ color: "#F87171" }}>{t(avatarMsg.key, avatarMsg.vars)}</p>}
            </div>
            {/* The control that actually starts the upload, and so the one the
                flag has to be on: the button above and the picture beside it
                both reach the picker through this input, and a disabled input
                answers neither of them. */}
            <input id="settings-avatar" ref={fileRef} type="file" accept={AVATAR_ACCEPT} className="hidden"
              disabled={savingAvatar}
              onChange={(e) => {
                const file = e.target.files?.[0];
                // Cleared so choosing the same file again after a refusal still
                // fires — otherwise "pick a smaller one" does nothing when the
                // smaller one happens to have the same name.
                e.target.value = "";
                if (file) { setAvatarMsg(null); void uploadAvatar(file); }
              }} />
          </div>

          <label htmlFor="settings-username" className="label mb-1.5 block">{t("settings.username")}</label>
          {/* `min-w-0` on the three field-and-button rows in this screen, here
              and twice below, is the thing that keeps the button inside the
              panel. A flex item's `min-width` is `auto`, which means `flex-1`
              buys it a share of the *spare* space but never permission to go
              under its own min-content width — and a text input's min-content
              width is the browser's default `size` of about twenty characters,
              201px here. Add an eight-pixel gap and a button, and the row needs
              more than the 277px the panel gives it: the button is laid out
              past the row's right edge, painted across the panel's border and
              54px into the margin beside it, with five of those off the side of
              a 375px phone. Which button depends on the word in it, so this was
              invisible in English ("Save", "Update") and broke in German
              ("Aktualisieren"). Every other flex-1 input in the app already
              carries this — see app/dashboard/page.tsx:1266 — these three were
              the ones that missed it. */}
          <div className="flex gap-2">
            <div className="min-w-0 flex items-center flex-1 rounded-lg overflow-hidden"
              style={{ background: S.bg, border: `1px solid ${S.border}` }}>
              <span className="px-3 text-sm" style={{ color: S.muted }}>@</span>
              <input type="text" id="settings-username" value={newUsername}
                maxLength={USERNAME_MAX}
                {...NOT_A_SENTENCE}
                enterKeyHint="done"
                {...soleFieldError(usernameMsg, "settings-username", "settings-username-msg")}
                onChange={(e) => { setNewUsername(e.target.value.toLowerCase()); setUsernameMsg(null); }}
                onKeyDown={(e) => { if (isSubmitEnter(e)) void updateUsername(); }}
                className="min-w-0 flex-1 py-2.5 pr-3 text-sm bg-transparent outline-none"
                style={{ color: S.text }} />
            </div>
            <button onClick={() => void updateUsername()} disabled={savingUsername || newUsername === username}
              className="px-4 py-2 btn-glow text-sm disabled:opacity-50"
              >
              {savingUsername ? t("settings.saving") : t("settings.save")}
            </button>
          </div>
          {/* Assertive for the failure, polite for the success: an error
              interrupts because the save the student asked for did not happen,
              and "Saved" does not need to cut across whatever they were already
              being read. Safe to switch, because each of these three handlers
              sets its message back to null before its await — the element
              unmounts and a fresh one carries the right role in, rather than a
              live region changing role under a screen reader mid-life. */}
          {usernameMsg && (
            <p id="settings-username-msg" role={usernameMsg.type === "success" ? "status" : "alert"} className="mt-2 text-xs" style={{ color: usernameMsg.type === "success" ? S.primary : "#F87171" }}>
              {t(usernameMsg.key, usernameMsg.vars)}
            </p>
          )}
        </div>

        {/* Account */}
        <div className="panel p-6">
          <h2 className="font-display text-lg font-semibold mb-4" style={{ color: S.text }}>{t("settings.account")}</h2>

          <label htmlFor="settings-email" className="label mb-1.5 block">{t("settings.emailAddress")}</label>
          <div className="flex gap-2 mb-2">
            <input type="email" id="settings-email" autoComplete="email" value={newEmail}
              {...NOT_A_SENTENCE}
              enterKeyHint="done"
              {...soleFieldError(emailMsg, "settings-email", "settings-email-msg")}
              onChange={(e) => { setNewEmail(e.target.value); setEmailMsg(null); }}
              onKeyDown={(e) => { if (isSubmitEnter(e)) void updateEmail(); }}
              className="min-w-0 flex-1 rounded-lg px-3 py-2.5 text-sm outline-none"
              style={{ background: S.bg, border: `1px solid ${S.border}`, color: S.text }} />
            <button onClick={() => void updateEmail()} disabled={savingEmail || newEmail === email}
              className="px-4 py-2 btn-glow text-sm disabled:opacity-50"
              >
              {savingEmail ? t("settings.saving") : t("settings.update")}
            </button>
          </div>
          {emailMsg && (
            <p id="settings-email-msg" role={emailMsg.type === "success" ? "status" : "alert"} className="text-xs mb-4" style={{ color: emailMsg.type === "success" ? S.primary : "#F87171" }}>
              {t(emailMsg.key, emailMsg.vars)}
            </p>
          )}

          <form onSubmit={(e) => { e.preventDefault(); void updatePassword(); }}
            className="mt-6 pt-6" style={{ borderTop: `1px solid ${S.border}` }}>
            <label htmlFor="settings-current-password" className="label mb-1.5 block">{t("settings.currentPassword")}</label>
            <input type="password" id="settings-current-password" autoComplete="current-password" value={currentPassword}
              {...groupFieldError(passwordMsg, "settings-current-password", "settings-password-msg")}
              {...NOT_A_SENTENCE}
              enterKeyHint="next"
              onChange={(e) => { setCurrentPassword(e.target.value); setPasswordMsg(null); }}
              placeholder={t("settings.currentPasswordPlaceholder")}
              className="w-full rounded-lg px-3 py-2.5 text-sm outline-none mb-3"
              style={{ background: S.bg, border: `1px solid ${S.border}`, color: S.text }} />

            <label htmlFor="settings-new-password" className="label mb-1.5 block">{t("settings.newPassword")}</label>
            <input type="password" id="settings-new-password" autoComplete="new-password" value={newPassword}
              {...groupFieldError(passwordMsg, "settings-new-password", "settings-password-msg")}
              {...NOT_A_SENTENCE}
              enterKeyHint="next"
              onChange={(e) => { setNewPassword(e.target.value); setPasswordMsg(null); }}
              placeholder={t("settings.newPasswordPlaceholder")}
              className="w-full rounded-lg px-3 py-2.5 text-sm outline-none mb-3"
              style={{ background: S.bg, border: `1px solid ${S.border}`, color: S.text }} />

            <label htmlFor="settings-confirm-password" className="label mb-1.5 block">{t("settings.confirmPassword")}</label>
            <div className="flex gap-2">
              <input type="password" id="settings-confirm-password" autoComplete="new-password" value={confirmPassword}
                {...groupFieldError(passwordMsg, "settings-confirm-password", "settings-password-msg")}
              {...NOT_A_SENTENCE}
              enterKeyHint="go"
                onChange={(e) => { setConfirmPassword(e.target.value); setPasswordMsg(null); }}
                placeholder={t("settings.confirmPasswordPlaceholder")}
                className="min-w-0 flex-1 rounded-lg px-3 py-2.5 text-sm outline-none"
                style={{ background: S.bg, border: `1px solid ${S.border}`, color: S.text }} />
              <button type="submit" disabled={savingPassword || !newPassword || !currentPassword}
                className="px-4 py-2 btn-glow text-sm disabled:opacity-50"
                >
                {savingPassword ? t("settings.saving") : t("settings.update")}
              </button>
            </div>

            <button type="button" onClick={() => void forgotPassword()}
              className="transition-colors duration-fast ease-out relative tap mt-3 text-xs hover:underline"
              style={{ color: S.muted }}>
              {t("settings.forgotLink")}
            </button>

            {passwordMsg && (
              <p id="settings-password-msg" role={passwordMsg.type === "success" ? "status" : "alert"} className="mt-2 text-xs" style={{ color: passwordMsg.type === "success" ? S.primary : "#F87171" }}>
                {t(passwordMsg.key, passwordMsg.vars)}
              </p>
            )}
          </form>
        </div>

        {/* Notifications */}
        <div className="panel p-6">
          <h2 className="font-display text-lg font-semibold mb-4" style={{ color: S.text }}>{t("settings.notifications")}</h2>
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-medium" style={{ color: S.text }}>{t("settings.studyReminders")}</p>
              <p className="text-sm mt-0.5 max-w-[var(--measure)]" style={{ color: S.prose }}>
                {t("settings.studyRemindersHint")}
              </p>
              {remindersMsg && (
                <p role="alert" className="text-sm mt-1.5" style={{ color: "#F87171" }}>{t(remindersMsg.key, remindersMsg.vars)}</p>
              )}
            </div>
            {/* Same rule as the plan badge below, for the same reason. On a
                failed read `remindersEnabled` is still its default `true`, and
                a switch does not merely look unfilled the way an empty text box
                does — it draws itself on and announces `aria-checked="true"`.
                A student who opted out last month opens this page during an
                outage and is told the emails are back on; the opposite reading
                is worse, because pressing a switch that is showing the wrong
                position writes the position they were shown away from. Nothing
                here knows either way, so it says so and offers the Retry at the
                top of the page. */}
            {loadFailed ? (
              <p className="text-sm shrink-0 text-right w-2/5 max-w-[12rem]" style={{ color: S.muted }}>{t("common.loadFailed")}</p>
            ) : (
              <button
                onClick={() => void toggleReminders()}
                disabled={savingReminders}
                role="switch"
                aria-checked={remindersEnabled}
                aria-label={t("settings.studyReminders")}
                /* `tap tap-tall`: the switch draws 28px high, and a thumb asks
                   for 44. The region grows 12px above and below it and 8px
                   either side, into room nothing else answers in — the row's
                   own height beside a two-line label, the heading's margin
                   above, the push row's 48px below — and the switch, the knob
                   and the row stay where they were drawn. */
                className="relative tap tap-tall shrink-0 rounded-full disabled:opacity-60"
                style={{
                  width: 46,
                  height: 28,
                  background: remindersEnabled ? S.primary : S.border,
                  transition: "background-color var(--dur-base) var(--ease-out)",
                }}>
                <span
                  className="absolute top-1 left-1 rounded-full"
                  style={{
                    width: 20,
                    height: 20,
                    background: remindersEnabled ? S.primaryDark : S.bg,
                    transform: remindersEnabled ? "translateX(18px)" : "translateX(0)",
                    // Springy slide: slight overshoot on the knob, quick color fade.
                    transition: "transform var(--dur-base) var(--ease-out), background-color var(--dur-base) var(--ease-out)",
                  }} />
              </button>
            )}
          </div>

          {/* The way in. The switch above can only ever turn reminders off:
              it writes `profiles.reminders_enabled`, which `prefsVerdict`
              reads to silence email and push together, and push additionally
              needs a browser permission and a stored subscription that
              nothing outside a session summary ever asked for. So a student
              who tapped "Not now" once, at the moment they were closing the
              tab, had shut off the only channel that still reaches a Gmail
              inbox — and this panel, the place they would come looking, said
              nothing about it. Drawn only once `pushSupport()` has answered;
              see `pushState`. */}
          {pushState !== null && (
            <>
            {/* Stacked when the answer is a sentence. Beside the label, its
                192px left "Notifications on this device" an 84px column (68 in
                Sinhala at 320 wide), and the hint under it a 160px-tall
                paragraph. A button or a tick is a control's width and still
                sits beside it. */}
            <div
              className={`mt-6 pt-6 flex ${pushAnswers ? "flex-col gap-1.5" : "items-center justify-between gap-4"}`}
              style={{ borderTop: `1px solid ${S.border}` }}>
              <div className="min-w-0">
                <p className="text-sm font-medium" style={{ color: S.text }}>{t("settings.pushReminders")}</p>
                <p className="text-sm mt-0.5 max-w-[var(--measure)]" style={{ color: S.prose }}>
                  {t("settings.pushRemindersHint")}
                </p>
                {pushMsg && (
                  <p role="alert" className="text-sm mt-1.5" style={{ color: "#F87171" }}>{t(pushMsg.key, pushMsg.vars)}</p>
                )}
              </div>
              {pushState === "on" ? (
                <p className="flex items-center gap-1.5 text-sm shrink-0" style={{ color: S.primary }}>
                  <Icon name="check" size={16} weight={2} /> {t("settings.pushOn")}
                </p>
              ) : pushState === "ready" ? (
                /* Not a switch, which is the shape of the control above it. A
                   switch says it can be moved back, and this one cannot: the
                   grant lives in the browser and only the student can withdraw
                   it there. The switch above is the off control for both
                   channels, and saying so is `pushRemindersHint`'s job. */
                <button
                  onClick={() => void turnOnPush()}
                  disabled={enablingPush || !userId}
                  className="btn-ghost px-4 py-2 text-sm shrink-0 disabled:opacity-60">
                  {t("settings.pushTurnOn")}
                </button>
              ) : (
                /* denied, ios-install-first and unsupported are all answers
                   rather than offers, and two of them already have a sentence
                   elsewhere in the app that says exactly the right thing —
                   reusing those keeps one wording per fact across ten
                   locales.

                   Inside an app's browser, one answer ahead of all three. An
                   iPhone's Instagram reports what Safari does before the app
                   is on the home screen, so this row told a student in
                   Instagram to tap Share and Add to Home Screen — a menu
                   Instagram does not have; Android's reports unsupported,
                   which is true of the webview and says nothing of the Chrome
                   one tap away. Either way the way to notifications is another
                   browser, which is the Voice Tutor's own answer, word for
                   word, and the return strip under the row is the way there. */
                <p className="text-sm max-w-[var(--measure)]" style={{ color: S.muted }}>
                  {t(
                    inApp
                      ? "pack.tutorNeedsBrowser"
                      : pushState === "denied"
                        ? "pwa.remindBlocked"
                        : pushState === "ios-install-first"
                          ? "pwa.iosHint"
                          : "settings.pushUnsupported",
                  )}
                </p>
              )}
            </div>
            {/* The way to that other browser, under the answer that sends the
                student there. Unconditional: it draws nothing outside an app's
                browser, and its × is the return strip's own. */}
            <BrowserHint variant="return" compact embedded />
            </>
          )}
        </div>

        {/* Subscription */}
        <div className="panel p-6">
          <div className="flex items-center justify-between gap-3 mb-2 flex-wrap">
            <h2 className="font-display text-lg font-semibold" style={{ color: S.text }}>{t("settings.subscription")}</h2>
            {/* `isPlan` as well as the read: the ternary ends in "Max plan",
                so a tier this build hasn't heard of was labelled Max here and
                billed under whatever it actually is. The Manage billing button
                below still works — the portal knows. */}
            {!loadFailed && isPlan(plan) && (
              <span className="rounded-full px-2.5 py-0.5 text-xs font-medium"
                style={{ background: "color-mix(in srgb, var(--primary) 16%, transparent)", color: S.primary }}>
                {plan === "free" ? t("settings.freePlan") : plan === "pro" ? t("settings.proPlan") : t("settings.maxPlan")}
              </span>
            )}
          </div>

          {/* The badge and both branches below read `plan`, which is only a
              default until the profile arrives. Saying nothing beats telling a
              subscriber they're on Free next to a button that charges them. */}
          {loadFailed ? (
            <p className="text-sm" style={{ color: S.muted }}>{t("common.loadFailed")}</p>
          ) : plan === "free" ? (
            <>
              <p className="text-sm mb-4 max-w-[var(--measure)]" style={{ color: S.prose }}>
                {t("settings.upgradeBlurb")}
              </p>
              <div className="flex flex-wrap gap-3">
                <CheckoutLink plan="pro" userId={userId} email={email} surface={SURFACE}
                  className="px-5 py-2.5 btn-glow text-sm">
                  {t("settings.upgradePro")}
                </CheckoutLink>
                <CheckoutLink plan="max" userId={userId} email={email} surface={SURFACE}
                  className="px-5 py-2.5 btn-ghost text-sm">
                  {t("settings.upgradeMax")}
                </CheckoutLink>
              </div>
              {/* The year, under the two buttons and above the trust block: the
                  owner's call is to lead with it, and this card sold the month
                  only. Pro's year, since there is no yearly Max, and nothing
                  at all unless a yearly variant is configured. A 20px line
                  that grows 8px up into its 16px margin and 16px down, which
                  is exactly the trust block's own margin: 44px, none of it
                  over a button. */}
              <YearlyAlt surface={SURFACE} userId={userId} email={email}
                className="mt-4 relative tap tap-tall-under block w-fit text-sm underline underline-offset-4" />
              {/* No `plan` prop, and that is the whole decision on this card.
                  Everywhere else these buttons appear there is one of them, so
                  the button can state the first payment and this block can name
                  the recurring price underneath it. Here there are two plans
                  side by side and this block can only name one — quoting Pro's
                  $19.99 under a Max button that just said $27.99 is worse than
                  the silence it replaces. So the buttons keep the recurring
                  price, which is true of every month but the first, and this
                  says the first month is discounted before the reader meets the
                  lower number on the form. Both numbers are on the screen
                  either way; only the order changes.

                  The rest of it matters more than the arithmetic: until now a
                  free account could tap "Upgrade to Pro" here and meet the
                  words "Lemon Squeezy" for the first time on a page asking for
                  a card number, with the refund promise nowhere on this
                  screen. */}
              <CheckoutTrust />
              {/* A row that still holds a billing link paid once: the plan
                  ended (expired, unpaid, paused, refunded all read as free)
                  and the link is the way to the card on file and the
                  receipts. The paid branch below was this card's only link to
                  it, so the account most likely to need the card-update page
                  had no route to it from here, while /profile always draws
                  one. Nothing for an account that never paid, which holds no
                  link. A 20px line whose tap region grows 12px into the 16px
                  above and into the panel's 24px padding below. */}
              {portalUrl && (
                <>
                  <NewTabLink href={managePlanUrl(portalUrl)}
                    className="mt-4 relative tap tap-tall block w-fit text-sm underline underline-offset-4"
                    style={{ color: S.accent }}>
                    {t("settings.manageBilling")}
                  </NewTabLink>
                  <BillingHint portalUrl={portalUrl} className="mt-2 text-xs" />
                </>
              )}
            </>
          ) : (
            <>
              {isPlan(plan) && (
                <p className="text-sm mb-4" style={{ color: S.muted }}>
                  {plan === "pro" ? t("settings.onPro") : t("settings.onMax")}
                </p>
              )}
              <div className="flex flex-wrap gap-3">
                <NewTabLink href={managePlanUrl(portalUrl)}
                  className="px-5 py-2.5 btn-glow text-sm">
                  {t("settings.manageBilling")}
                </NewTabLink>
              </div>
              {/* Not `!portalUrl`. A stored link that has expired is the same
                  press and the same lookup form as no link at all, and Lemon
                  Squeezy signs these for about a day while only a subscription
                  webhook ever replaces one — so the branch this sentence was
                  written for is the branch it almost never ran on. That test,
                  and the sentence, now live in BillingHint, which the seven
                  other manage-plan links were missing. */}
              <BillingHint portalUrl={portalUrl} />
            </>
          )}
        </div>

        {/* Feedback */}
        <div className="panel p-6 flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h2 className="font-display text-lg font-semibold" style={{ color: S.text }}>{t("settings.feedbackTitle")}</h2>
            <p className="text-sm mt-0.5 max-w-[var(--measure)]" style={{ color: S.prose }}>{t("settings.feedbackHint")}</p>
          </div>
          <Link href="/feedback" className="px-5 py-2.5 btn-ghost text-sm shrink-0"
            >
            {t("settings.sendFeedback")}
          </Link>
        </div>

        {/* Your data — the other half of the delete button below. The privacy
            policy tells the reader they can get a copy of their personal data
            and points them at this page, where the only thing that had ever
            acted on their data destroyed it. Built in the browser under RLS,
            so it costs nothing to run and adds no route holding a key. */}
        <div className="panel p-6">
          <h2 className="font-display text-lg font-semibold" style={{ color: S.text }}>{t("settings.dataTitle")}</h2>
          <p className="text-sm mt-0.5 mb-4 max-w-[var(--measure)]" style={{ color: S.prose }}>{t("settings.dataBlurb")}</p>
          <button onClick={downloadData} disabled={exportState === "working"}
            className="px-5 py-2.5 btn-ghost text-sm disabled:opacity-40"
            >
            {exportState === "working" ? t("settings.preparingData") : t("settings.downloadData")}
          </button>
          {/* Announced, like every other answer on this page. These three were
              the only ones that weren't, and not because anybody decided it:
              the rule that gave the rest of them a role finds a message by the
              name of the state holding it — `emailMsg`, `avatarMsg`,
              `usernameMsg` — and this outcome is a state machine, so the net
              went straight past it. Nothing here moves focus, so pressing
              "Download my data" and hearing nothing was the whole experience of
              the button whether the file arrived, arrived short, or never came.

              The short read is the one that matters most, which is why it is
              `alert` rather than `status`: this is the copy of an account
              somebody keeps *after* deleting it, the privacy policy points them
              here to get it, and "some of it is missing" is not a sentence to
              leave sitting quietly in the corner of a screen they may not be
              looking at.

              Safe as a live region for the same reason the three messages above
              are: `runDownloadData` sets "working" before its first await, so
              the element unmounts between attempts and a fresh one carries the
              next answer in, rather than text changing under a screen reader
              that is already holding it. */}
          {exportState === "done" && (
            <p role="status" className="text-sm mt-3" style={{ color: S.accent }}>{t("settings.dataReady")}</p>
          )}
          {exportState === "partial" && (
            <p role="alert" className="text-sm mt-3" style={{ color: "#F87171" }}>{t("settings.dataPartial")}</p>
          )}
          {exportState === "failed" && (
            <p role="alert" className="text-sm mt-3" style={{ color: "#F87171" }}>{t("settings.dataFailed")}</p>
          )}
        </div>

        {/* Danger Zone */}
        <div className="rounded-xl p-6" style={{ background: "color-mix(in srgb, #F87171 10%, var(--bg))", border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))" }}>
          <h2 className="font-display text-lg font-semibold mb-2" style={{ color: "#F87171" }}>{t("settings.dangerZone")}</h2>
          <p className="text-sm mb-4 max-w-[var(--measure)]" style={{ color: S.prose }}>
            {t("settings.dangerBlurb")}
          </p>

          {/* The one thing on this card that deleting the account does not
              delete. See lib/cancel-first.ts: there is no Lemon Squeezy API key
              in this app, so nothing here can end a subscription — and the only
              way a student can is the signed portal link on the profile row
              this button destroys, reached through the auth user it destroys
              too. So the last screen that can hand it over is this one, and it
              has to hand it over before the press rather than after.

              Above the delete button and outside the confirm step, so it is
              read while the student is still deciding — the confirm step is
              where somebody types DELETE, not where they weigh anything.

              `loadFailed ? null` rather than `plan`: `plan` holds its initial
              "free" when the profile read failed, which is the one value that
              would send this away silently. */}
          {billingOutlivesDeletion(loadFailed ? null : plan) && (
            <p className="text-sm mb-4" style={{ color: S.text }}>
              {t("settings.cancelBillingFirst")}{" "}
              <NewTabLink href={managePlanUrl(portalUrl)} className="underline underline-offset-4" style={{ color: S.accent }}>
                {t("settings.manageBilling")}
              </NewTabLink>
              {/* The one press on this screen that costs money to get wrong.
                  Somebody who came to delete their account is being told to
                  cancel the subscription first; if that link drops them on a
                  lookup form with nothing to read, the likely next move is to
                  delete the account anyway and keep paying for it. */}
              <BillingHint portalUrl={portalUrl} className="mt-2 text-xs" />
            </p>
          )}

          {!showDeleteConfirm ? (
            <button onClick={() => setShowDeleteConfirm(true)}
              className="px-5 py-2.5 btn-ghost text-sm"
              style={{ border: "1px solid #F87171", color: "#F87171" }}>
              {t("settings.deleteMyAccount")}
            </button>
          ) : (
            <div className="space-y-3">
              <p id="settings-leave-reason" className="text-sm" style={{ color: S.muted }}>
                {t("settings.leaveReasonPrompt")} <span style={{ color: S.muted }}>{t("settings.optional")}</span>
              </p>
              {/* Also off once the request is away. The reason was read out of
                  this box and sent before the first await, so anything typed
                  into it after that is a box taking words nothing will ever
                  read — and this is the last thing a leaving student says to
                  us. */}
              <textarea value={deleteReason}
                aria-labelledby="settings-leave-reason"
                disabled={deletingAccount}
                onChange={(e) => setDeleteReason(e.target.value)}
                placeholder={t("settings.leaveReasonPlaceholder")}
                rows={2}
                className="w-full rounded-lg px-3 py-2.5 text-sm outline-none resize-none disabled:opacity-60"
                style={{ background: S.bg, border: `1px solid ${S.border}`, color: S.text }} />
              <p id="settings-delete-confirm" className="text-sm font-medium pt-1" style={{ color: "#F87171" }}>
                {t("settings.typeDeletePrompt")
                  .split(/(\{word\})/)
                  .map((part, i) => (part === "{word}" ? <span key={i} className="font-bold">DELETE</span> : <span key={i}>{part}</span>))}
              </p>
              {/* "Type DELETE to confirm" is the only thing that says what
                  belongs in this box, and the placeholder that repeats it is
                  gone at the first keystroke — on the one field in the app
                  where getting it wrong deletes everything. */}
              <input type="text" value={deleteInput}
                aria-labelledby="settings-delete-confirm"
                {...SHOUTED}
                disabled={deletingAccount}
                onChange={(e) => setDeleteInput(e.target.value)}
                placeholder={t("settings.typeDeletePlaceholder")}
                className="w-full rounded-lg px-3 py-2.5 text-sm outline-none disabled:opacity-60"
                style={{ background: S.bg, border: "1px solid #F87171", color: S.text }} />
              <div className="flex gap-3">
                <button onClick={deleteAccount}
                  disabled={deleteInput !== "DELETE" || deletingAccount}
                  className="transition-colors duration-fast ease-out rounded-lg px-5 py-2.5 text-sm font-medium disabled:opacity-40"
                  style={{ background: "#F87171", color: "#fff" }}>
                  {deletingAccount ? t("settings.deleting") : t("settings.confirmDelete")}
                </button>
                {/* Off once the request is away, like everything else in here.
                    It was the one control the deletion left live, and the only
                    thing it can still do by then is take the confirmation off
                    the screen: `runDeleteAccount` is already past its first
                    await, nothing aborts it, and the account goes whether this
                    was pressed or not. So the student who panicked and pressed
                    Cancel watched the block fold away and then got signed out
                    of an account that no longer existed — and on the other
                    ending, the failure this collapse had already unmounted
                    wrote `deleteMsg` to a paragraph that lives inside this very
                    block, so "we couldn't delete your account" was rendered
                    nowhere and the deletion looked like it had gone through.
                    A control that cannot call the request off must not be
                    offering to. */}
                <button onClick={() => { setShowDeleteConfirm(false); setDeleteInput(""); setDeleteMsg(null); }}
                  disabled={deletingAccount}
                  className="px-5 py-2.5 btn-ghost text-sm disabled:opacity-40"
                  >
                  {t("common.cancel")}
                </button>
              </div>
              {/* Under the buttons, not up in the Account card: this is the
                  answer to the press the student just made, and it has to be
                  where they are looking when they make it. No `id` paired with
                  an input — nothing on this screen is described by it. */}
              {deleteMsg && (
                <p role="alert" className="text-xs" style={{ color: "#F87171" }}>
                  {t(deleteMsg.key, deleteMsg.vars)}
                  {/* Once the refusal has been shown, the link and the way
                      past it stay beside whatever the deletion says next: the
                      retry is still the acknowledged press, and the plan is
                      still paid as far as the server knows. */}
                  {billingLink && (
                    <>
                      {" "}
                      <NewTabLink href={billingLink} className="underline underline-offset-4" style={{ color: S.accent }}>
                        {t("settings.manageBilling")}
                      </NewTabLink>
                      {" "}
                      {t("settings.deleteOnceCancelled")}
                    </>
                  )}
                </p>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}