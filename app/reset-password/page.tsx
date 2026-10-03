"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import LanguageSelector from "@/components/LanguageSelector";
import { useI18n } from "@/app/language-provider";
import { useSingleFlight } from "@/lib/single-flight";
import { afterResetPath, resetAskAgainHref, resetReturnsSomewhere } from "@/lib/auth-way-back";
import { authErrorMessage, rejects } from "@/lib/auth-errors";
import { type FieldMsg, groupFieldError } from "@/lib/field-error";
import { MIN_PASSWORD } from "@/lib/password";
import { hasRecoveryCredentials, recoveryPhase, type RecoveryPhase } from "@/lib/recovery-link";
import { NOT_A_SENTENCE } from "@/lib/field-keyboard";
import { Icon } from "@/components/Icon";

/**
 * Where an emailed password-reset link lands.
 *
 * Until this page existed there was no way back into an account whose password
 * had been forgotten. The one `resetPasswordForEmail` call in the app was in
 * /settings — behind the sign-in wall — and the link it sent pointed back at
 * /settings, whose change-password form stays disabled until you type your
 * current password and then verifies it with `signInWithPassword`. So the only
 * exit from a forgotten password required the password. Every student who hit
 * that was gone, and they were paying customers as often as not.
 *
 * The recovery link carries a session, which the client reads out of the URL on
 * load. This page used to ask only whether it had ended up with a session, and
 * show the form if it had — but *every* signed-in visitor has one. So the
 * current-password check that guards the identical form on /settings could be
 * skipped by typing this URL, and on a laptop left signed in that is a stranger
 * taking the account. See lib/recovery-link.ts.
 */
type Phase = "checking" | RecoveryPhase | "done";

/**
 * Read at module scope, which is the last moment the fragment still exists.
 *
 * `lib/supabase` is imported above, so its client is already constructed by the
 * time this line runs — but constructing it only *starts* the URL handling, and
 * the `history.replaceState` that removes the tokens is behind an await. Module
 * bodies are synchronous, so this runs first. An effect would not: by the time
 * one fires, the fragment can be gone.
 *
 * Server-rendered, `window` is undefined and this is false; the phase starts at
 * "checking" either way, so there is nothing for hydration to disagree about.
 */
const CAME_FROM_RESET_LINK =
  typeof window !== "undefined" && hasRecoveryCredentials(window.location.hash);

export default function ResetPasswordPage() {
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>("checking");
  // Bumped by the "unchecked" screen's retry, which is the only way the lookup
  // runs twice. It puts the phase back to "checking" first, so the guard below
  // is the same one on the second attempt as on the first.
  const [attempt, setAttempt] = useState(0);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<FieldMsg | null>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef<HTMLHeadingElement>(null);
  /**
   * The address this page was opened on, read once in the browser.
   *
   * /auth puts the vetted `?redirect=` on the reset link, so the done link
   * goes where the student was going — the Buy they pressed signed out, the
   * shared pack — instead of a generic dashboard (lib/auth-way-back.ts). Empty
   * on the server, which never renders the panels that read it.
   */
  const [search] = useState(() => (typeof window === "undefined" ? "" : window.location.search));

  useEffect(() => {
    let cancelled = false;

    // The recovery event, and only that one. `SIGNED_IN` was accepted here too,
    // and that fires for any sign-in at all — the same door the session check
    // below used to leave open, reached from the other side.
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (cancelled) return;
      if (event === "PASSWORD_RECOVERY") setPhase("ready");
    });

    // `getSession` awaits the client's own initialisation, which is what reads
    // the tokens out of the URL — so by the time this resolves the link has
    // already been consumed and there is no race to lose.
    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (cancelled) return;

        // An answer, either way. No session means the link was expired, already
        // used, or never valid — all three common, because recovery links are
        // single-use and corporate and webmail scanners open them before the
        // student does. A session with no reset link behind it is an ordinary
        // signed-in visitor who typed this URL, and changing a password is
        // something they can do on the screen that asks for the current one.
        //
        // Never overwrite what the recovery event decided. It and this read
        // arrive in an order neither of them chooses, and the event is the
        // stronger evidence of the two.
        const decided = recoveryPhase(!!data.session, CAME_FROM_RESET_LINK);
        setPhase((prev) => (prev === "checking" ? decided : prev));
      })
      .catch((e) => {
        // The lookup threw, so there is no answer — not the answer "no
        // session". `null` rather than `false`: what this page knows about the
        // link is nothing, and lib/recovery-link.ts turns that into the screen
        // that says so instead of the one that blames the link.
        console.error(`[reset] session lookup failed (attempt ${attempt + 1}):`, e);
        if (cancelled) return;
        const decided = recoveryPhase(null, CAME_FROM_RESET_LINK);
        setPhase((prev) => (prev === "checking" ? decided : prev));
      });

    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
    };
  }, [attempt]);

  // Land on the field they came here to fill in, and on the confirmation when
  // it replaces the form — otherwise focus sits on the body and a screen
  // reader is told nothing about either.
  useEffect(() => {
    if (phase === "ready") passwordRef.current?.focus();
    if (phase === "done") doneRef.current?.focus();
  }, [phase]);

  async function runSave() {
    // The browser has already enforced `required` and `minLength` by the time
    // a submit reaches here. It cannot express "these two must match", so that
    // one is ours.
    // Two boxes, one sentence — so each refusal names the box it is about.
    if (password.length < MIN_PASSWORD) { setError({ type: "error", text: t("settings.passwordMin"), invalid: "new-password" }); return; }
    if (password !== confirm) { setError({ type: "error", text: t("settings.passwordsNoMatch"), invalid: "confirm-password" }); return; }

    setSaving(true);
    setError(null);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        console.error("[reset] password update failed:", updateError);
        setError({
          type: "error",
          text: authErrorMessage(updateError, t),
          // Too short, or the password already on the account. A dead
          // session or a rate limit is not a verdict on what was typed.
          invalid: rejects(updateError, "password") ? "new-password" : undefined,
        });
        return;
      }
      setPhase("done");
    } catch (e) {
      // A dropped connection throws rather than returning an error, and
      // without this the button would stay on "Saving…" until a reload.
      console.error("[reset] password update threw:", e);
      setError({ type: "error", text: t("auth.genericError") });
    } finally {
      setSaving(false);
    }
  }

  // One send per click: `saving` is state and reads false for a frame after
  // the first submit, which is long enough for a double tap on a phone.
  const save = useSingleFlight(runSave);

  const field = {
    background: S.surface,
    border: `1px solid ${S.border}`,
    color: S.text,
  };

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-md items-center justify-between px-6 py-6">
        {/* The mark is 40px, so the link is too. `.tap` makes it 52. */}
        <Link href="/" className="relative tap flex min-w-0 items-center gap-2">
          <NavLogo size={40} />
          <span className="truncate text-xl font-semibold tracking-tight font-display">Stydra</span>
        </Link>
        <LanguageSelector />
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-md px-6 pb-24">
        {phase === "checking" && (
          <p className="mt-12 text-sm" style={{ color: S.muted }} role="status">
            {t("reset.checking")}
          </p>
        )}

        {phase === "expired" && (
          <div className="panel mt-12 p-8">
            <h1 className="font-display text-2xl sm:text-3xl font-bold">{t("reset.title")}</h1>
            <p className="mt-3 text-base leading-relaxed" style={{ color: S.prose }}>
              {t("reset.expired")}
            </p>
            {/* /auth is where the "forgot password" control lives, so this is
                one tap from a fresh link rather than a dead end. */}
            <Link
              href={resetAskAgainHref(search)}
              className="btn-glow mt-6 inline-flex items-center justify-center px-5 py-2.5 text-sm"
            >
              {t("reset.askAgain")}
            </Link>
          </div>
        )}

        {phase === "unchecked" && (
          <div className="panel mt-12 p-8">
            <h1 className="font-display text-2xl sm:text-3xl font-bold">{t("reset.unchecked")}</h1>
            <p className="mt-3 text-base leading-relaxed" style={{ color: S.prose }}>
              {t("reset.uncheckedBody")}
            </p>
            {/* The check again, not a fresh link. The one in their inbox is
                single-use and nothing here has read it, so sending a new one
                would spend the only evidence we have on a guess. Putting the
                phase back to "checking" is what lets the lookup's own guard
                stay as it is. */}
            <button
              type="button"
              onClick={() => { setPhase("checking"); setAttempt((n) => n + 1); }}
              className="btn-glow mt-6 px-5 py-2.5 text-sm"
            >
              {t("common.retry")}
            </button>
          </div>
        )}

        {phase === "signedIn" && (
          <div className="panel mt-12 p-8">
            <h1 className="font-display text-2xl sm:text-3xl font-bold">{t("reset.alreadySignedIn")}</h1>
            <p className="mt-3 text-base leading-relaxed" style={{ color: S.prose }}>
              {t("reset.alreadySignedInBody")}
            </p>
            {/* /settings, not /auth: /auth sends anyone already signed in
                straight back to the dashboard, and /settings is where both
                answers live — the current-password change, and a button that
                emails a fresh link when they don't have the current one. */}
            <Link
              href="/settings"
              className="btn-glow mt-6 inline-flex items-center justify-center px-5 py-2.5 text-sm"
            >
              {t("reset.toSettings")}
            </Link>
          </div>
        )}

        {phase === "done" && (
          <div className="panel mt-12 p-8 text-center">
            <Icon name="unlock" size={28} weight={2} className="mb-4 mx-auto" style={{ color: S.primary }} />
            <h1 ref={doneRef} tabIndex={-1} className="font-display text-2xl sm:text-3xl font-bold">
              {t("reset.done")}
            </h1>
            <Link
              href={afterResetPath(search)}
              className="btn-glow mt-6 inline-flex items-center justify-center px-5 py-2.5 text-sm"
            >
              {resetReturnsSomewhere(search) ? t("home.backToWhereYouWere") : t("reset.toDashboard")}
            </Link>
          </div>
        )}

        {phase === "ready" && (
          <>
            <h1 className="font-display text-3xl sm:text-4xl font-bold">{t("reset.title")}</h1>
            <p className="mt-3 max-w-[var(--measure)] text-base leading-relaxed" style={{ color: S.prose }}>{t("reset.subtitle")}</p>

            <form className="mt-8 space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
              <div>
                <label htmlFor="new-password" className="mb-2 block text-sm font-medium" style={{ color: S.accent }}>
                  {t("settings.newPassword")}
                </label>
                <div className="relative">
                  <input
                    id="new-password"
                    ref={passwordRef}
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => { setPassword(e.target.value); setError(null); }}
                    {...groupFieldError(error, "new-password", "reset-password-msg")}
                    required
                    minLength={MIN_PASSWORD}
                    autoComplete="new-password"
                    {...NOT_A_SENTENCE}
                    enterKeyHint="next"
                    placeholder={t("settings.newPasswordPlaceholder")}
                    className="w-full rounded-lg py-3 pl-4 pr-20 text-base outline-none transition-colors"
                    style={field}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="tap absolute right-4 top-1/2 -translate-y-1/2 text-sm transition"
                    style={{ color: S.muted }}
                  >
                    {showPassword ? t("auth.hide") : t("auth.show")}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="confirm-password" className="mb-2 block text-sm font-medium" style={{ color: S.accent }}>
                  {t("settings.confirmPassword")}
                </label>
                <input
                  id="confirm-password"
                  type={showPassword ? "text" : "password"}
                  value={confirm}
                  onChange={(e) => { setConfirm(e.target.value); setError(null); }}
                  {...groupFieldError(error, "confirm-password", "reset-password-msg")}
                  required
                  minLength={MIN_PASSWORD}
                  autoComplete="new-password"
                  {...NOT_A_SENTENCE}
                  enterKeyHint="go"
                  placeholder={t("settings.confirmPasswordPlaceholder")}
                  className="w-full rounded-lg px-4 py-3 text-base outline-none transition-colors"
                  style={field}
                />
              </div>

              {error && (
                // role="alert" — nothing moves focus when this appears, so
                // without it a failed save is silent to a screen reader.
                <p
                  id="reset-password-msg"
                  role="alert"
                  className="rounded-lg px-4 py-3 text-sm"
                  style={{
                    background: "color-mix(in srgb, #F87171 10%, var(--bg))",
                    border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))",
                    color: "#F87171",
                  }}
                >
                  {error.text}
                </p>
              )}

              <button
                type="submit"
                disabled={saving}
                className="btn-glow w-full px-5 py-3 text-sm disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving ? t("settings.saving") : t("reset.save")}
              </button>
            </form>
          </>
        )}
      </main>
    </div>
  );
}
