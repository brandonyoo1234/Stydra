"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useEffect, useRef, useState, Suspense } from "react";
import { supabase } from "@/lib/supabase";
import { attributionFields, firstTouch } from "@/lib/attribution";
import { NavLogo } from "@/components/NavLogo";
import LanguageSelector from "@/components/LanguageSelector";
import { useI18n } from "@/app/language-provider";
import { safeInternalPath, signupDestination } from "@/lib/safe-path";
import { INTENT_PARAM, authIntent, otherIntent, passwordPurpose, type AuthIntent } from "@/lib/auth-intent";
import { authErrorMessage, rejectedValues } from "@/lib/auth-errors";
import { type FieldMsg, groupFieldError } from "@/lib/field-error";
import { useSingleFlight } from "@/lib/single-flight";
import { NOT_A_SENTENCE } from "@/lib/field-keyboard";
import { MIN_PASSWORD } from "@/lib/password";
import { authCheckResult, showsAuthForm, type AuthScreenState } from "@/lib/auth-screen";
import { useInAppBrowser } from "@/lib/use-in-app-browser";
import { BrowserHint } from "@/components/BrowserHint";

/**
 * Google sign-in is hidden until the provider is actually configured.
 *
 * A "Continue with Google" button that errors on every click is worse than no
 * button at all — it breaks trust at the exact moment someone is signing up. So
 * this ships OFF and is opt-in via env, rather than commented-out code somebody
 * has to remember to restore.
 *
 * To turn it on: finish step 2 of HANDOFF-CONVERSION.md (create the OAuth client,
 * put the real client ID + secret into Supabase), then set
 * NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true in Vercel and redeploy. NEXT_PUBLIC_ vars
 * are inlined at build time, so a redeploy is required — flipping the variable
 * alone won't do it.
 */
const GOOGLE_AUTH_ENABLED = process.env.NEXT_PUBLIC_GOOGLE_AUTH_ENABLED === "true";

function AuthForm() {
  const { t } = useI18n();
  /**
   * Google is hidden inside Instagram's and Facebook's browsers, on top of the
   * env flag above.
   *
   * Not a style preference: Google answers an OAuth request from an embedded
   * browser with `disallowed_useragent` and refuses to render the consent
   * screen at all. The button works everywhere except the one place a Meta
   * advert delivers people to, so leaving it there would mean the fast path is
   * broken for exactly the visitors we paid for — and they would read that
   * failure as this product being broken. In a webview the email form is the
   * whole screen, and `components/BrowserHint.tsx` offers the way out.
   */
  const inAppBrowser = useInAppBrowser();
  const showGoogle = GOOGLE_AUTH_ENABLED && !inAppBrowser;
  const [showPassword, setShowPassword] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();
  // Vetted once, here. Every navigation below uses this and never the raw
  // param — an absolute URL in ?redirect= makes our own sign-in page hand the
  // visitor to somebody else the instant their credentials go through.
  const redirect = safeInternalPath(searchParams.get("redirect"));
  /**
   * Which of this page's two jobs the visitor came for, and the other one.
   *
   * Every signup link in the funnel says so now — see lib/auth-intent.ts. What
   * it moves is the heading, the labels on the pair of buttons and which of
   * them Enter belongs to. Neither button goes away, so somebody who arrives
   * under the wrong one is one press from the right one.
   */
  const intent = authIntent(searchParams.get(INTENT_PARAM));
  const other = otherIntent(intent);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState<"login" | "signup" | "google" | "reset" | null>(null);
  const [error, setError] = useState<FieldMsg | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [sessionState, setSessionState] = useState<AuthScreenState>("checking");
  const [sessionAttempt, setSessionAttempt] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);

  /**
   * Someone who is already signed in has no business being shown a sign-in
   * form. Every /auth link in the app can be followed by a reader who already
   * has an account — the share gate, the demo, the search-intent pages, the
   * expired-reset panel, /claim's own timeout — and until this existed all of
   * them dead-ended on "Welcome back" and an empty password field.
   *
   * The form is gated on this check because the form itself says the reader is
   * signed out. A student with a session used to see "Create your account" or
   * "Welcome back", two empty credential fields and a sign-in button for the
   * whole round trip before the page replaced itself. On a slow connection
   * that is not a flash; it is the app denying a session it has not checked.
   *
   * `getUser`, not `getSession`, and the difference is a redirect loop.
   * `getSession` reads localStorage; every route guard in this app asks the
   * server. A token that is present and unexpired locally but rejected by the
   * server — revoked, user deleted, project keys rotated — would then make
   * /dashboard bounce here and this bounce it straight back, forever, with no
   * way left to sign in. Asking the same question the guards ask costs one
   * round trip and cannot disagree with them.
   *
   * One read, not `onAuthStateChange`: the sign-in and sign-up handlers below
   * navigate themselves, and a listener would race them.
   */
  useEffect(() => {
    let cancelled = false;
    supabase.auth
      .getUser()
      .then(({ data, error: sessionError }) => {
        if (cancelled) return;
        const result = authCheckResult(Boolean(data.user), sessionError);
        if (result === "signedIn") {
          router.replace(redirect ?? "/dashboard");
          return;
        }
        setSessionState(result);
      })
      .catch((e) => {
        // A failed read has not proved that the reader is signed out. Keep the
        // failure distinct and give them a retry instead of asking for a
        // password their valid session may make unnecessary.
        console.error("[auth] session check failed:", e);
        if (!cancelled) setSessionState("failed");
      });
    return () => { cancelled = true; };
  }, [router, redirect, sessionAttempt]);

  /**
   * A failed auth call, and which of the two boxes it is a verdict on.
   *
   * Only the codes that name a value get to mark one — see rejectedValues.
   * An unconfirmed address is a correct address, and a rate limit is usually a
   * correct password arriving too soon after the last one; marking either box
   * red for those sends somebody off to change something that was right.
   */
  function authFieldError(err: unknown): FieldMsg {
    return { type: "error", text: authErrorMessage(err, t), invalid: rejectedValues(err) };
  }

  /**
   * Google is the fast path: no password to invent and no email-confirmation
   * round-trip, which is where most student signups were dropping off.
   * Requires the Google provider to be enabled in the Supabase dashboard.
   */
  async function handleGoogle() {
    setLoading("google");
    setError(null);
    setMessage(null);
    try {
      // Through signupDestination like the email path, because this one button
      // is both sign-in and sign-up and nothing here can tell which. Onboarding
      // sends anyone who already has a username straight on, so routing
      // everybody through it costs a returning user nothing and is the only way
      // a new Google account gets asked for one at all.
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}${signupDestination(redirect)}` },
      });
      if (oauthError) throw oauthError;
      // On success the browser navigates to Google — no state to reset.
    } catch (err) {
      console.error("[auth] google sign-in failed:", err);
      setError({ type: "error", text: authErrorMessage(err, t) });
      setLoading(null);
    }
  }

  /**
   * The way back in for someone who can't get in.
   *
   * There was no way at all until this existed: the app's only
   * `resetPasswordForEmail` lived in /settings, behind the sign-in wall, and
   * pointed its link back at /settings — whose change-password form is
   * disabled until you type the password you're here because you forgot.
   *
   * Supabase answers this the same way whether or not the address has an
   * account, and so do we: telling a stranger which addresses are registered
   * is a favour to whoever is typing them in one at a time.
   */
  async function handleForgot() {
    const address = email.trim();
    if (!address) {
      setMessage(null);
      setError({ type: "error", text: t("auth.forgotNeedsEmail"), invalid: "email" });
      return;
    }
    setLoading("reset");
    setError(null);
    setMessage(null);
    try {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(address, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (resetError) throw resetError;
      setMessage(t("auth.resetSent"));
    } catch (err) {
      console.error("[auth] reset email failed:", err);
      setError(authFieldError(err));
    } finally {
      setLoading(null);
    }
  }

  async function handleAuth(action: "login" | "signup") {
    // Trimmed: a phone keyboard and a paste from a password manager both like
    // to leave a space on the end, and an address with one on it comes back as
    // "invalid login credentials" — which reads as a wrong password.
    const address = email.trim();
    if (!address || !password) {
      setError({ type: "error", text: t("auth.missingFields") });
      return;
    }
    // Signing up is the third screen in this app that *sets* a password, and it
    // was the only one that didn't say what the rule was. /reset-password and
    // /settings both refuse a short one against MIN_PASSWORD and show
    // `settings.passwordMin`, which writes the number out in all ten languages.
    // Here the number was never mentioned: the student typed four characters,
    // spent a round trip, and got Supabase's `weak_password` back — which this
    // app words as "That password is too easy to guess. Try a longer one." So
    // the one screen where every customer *chooses* a password was the one that
    // never told them how long it had to be, and the sentence it did show
    // described a different rule from the one that refused them.
    //
    // Signup only, and the field carries no `minLength`. This box is the login
    // box too: an account made before a project minimum went up can hold a
    // shorter password than this, and refusing to *send* it would lock its owner
    // out of their own account to enforce a rule about new ones.
    if (action === "signup" && password.length < MIN_PASSWORD) {
      setError({ type: "error", text: t("settings.passwordMin"), invalid: "password" });
      return;
    }
    setLoading(action);
    setError(null);
    setMessage(null);
    try {
      if (action === "login") {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email: address, password });
        if (signInError) throw signInError;
        // The same destination the mount check above uses, and for a reason
        // this page can't see: `router.push` is a client-side navigation, so no
        // new document loads and the `data-auth` hint app/layout.tsx wrote when
        // /auth was served still says "out". The marketing DOM on `/` is
        // therefore not hidden, and app/landing-page.tsx renders it until its
        // own dynamic import and `getUser()` round trip come back. Landing a
        // student on the page that sells them the product, seconds after they
        // paid attention long enough to type their password, is the one moment
        // in the funnel where the pitch reads as "it didn't work".
        router.push(redirect ?? "/dashboard");
        return;
      }
      const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
        email: address,
        password,
        // Where the confirmation email lands. Without it Supabase falls back to
        // the project's Site URL, which meant a visitor who had just watched
        // the /try demo build them a pack, clicked "Save my pack", and signed
        // up by email came back to a blank homepage: /claim never ran, and the
        // pack they came for sat unclaimed in localStorage until it expired.
        // The one place in the funnel where we had already spent the tokens.
        options: {
          emailRedirectTo: `${window.location.origin}${signupDestination(redirect)}`,
          // The advert that brought them, carried in Supabase user metadata.
          // This is the one store that survives the hop this funnel has in the
          // middle of it: the confirmation email can be opened on a different
          // device, where localStorage holds nothing and the campaign that paid
          // for this account would otherwise be lost between the click and the
          // profile row. Written at sign-up, read back at onboarding. Empty
          // object when the visit was untagged, which is most of them.
          data: attributionFields(firstTouch()),
        },
      });
      if (signUpError) throw signUpError;
      if (signUpData.user && !signUpData.user.email_confirmed_at) {
        setMessage(t("auth.checkEmail"));
      } else {
        // Honour ?redirect= on signup too — a visitor arriving from /try has a
        // pack waiting at /claim and must not be dumped on the generic flow.
        // Via signupDestination, so honouring it doesn't cost them a username.
        router.push(signupDestination(redirect));
      }
    } catch (err) {
      // Supabase's own sentence used to go straight on screen. It is written
      // for whoever integrated the SDK, not for the student, and it arrives in
      // English on a page that ships in nine languages — at the one gate every
      // customer passes through exactly once. See lib/auth-errors.ts.
      console.error(`[auth] ${action} failed:`, err);
      setError(authFieldError(err));
    } finally {
      setLoading(null);
    }
  }

  // One run at a time. `loading` is state, so it still reads null for a frame
  // after the first click — long enough for a phone's double tap to send two
  // signups, the second of which comes back "there's already an account with
  // that email" on top of the one that just worked.
  const auth = useSingleFlight(handleAuth);
  const forgot = useSingleFlight(handleForgot);

  /**
   * Enter, from either field.
   *
   * This form had no submit button — both buttons were `type="button"` and
   * this handler only cancelled the event. Per the HTML spec a form with no
   * submit button and more than one field that blocks implicit submission
   * ignores Enter entirely, and this one has two, so a returning student who
   * typed their password and pressed Enter got nothing at all. It also meant
   * the `required` and `type="email"` attributes below never ran: nothing
   * submitted, so nothing was ever validated.
   *
   * Enter runs whichever job the visitor came for. It used to always be log
   * in, on the reasoning that it's the one people arrive already meaning to
   * do — true of an unmarked /auth, and exactly wrong for the visitor who got
   * here by pressing Get started, who then filled in an address that has no
   * account yet and was told it doesn't match one.
   */
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void auth(intent);
  }

  /** The other job isn't the form's default action, so it asks for the
   *  browser's checks by hand — same messages, same language, same focus
   *  move. */
  function handleOtherClick() {
    if (formRef.current && !formRef.current.reportValidity()) return;
    void auth(other);
  }

  /** What a button says while it is idle, and while it is running. */
  function actionLabel(action: AuthIntent) {
    if (loading === action) return t(action === "signup" ? "auth.signingUp" : "auth.loggingIn");
    return t(action === "signup" ? "auth.signup" : "auth.login");
  }

  return (
    <div className="min-h-screen font-sans relative" style={{ background: "var(--bg)", color: "var(--text)" }}>
      {/* Theme-tinted backdrop glow, matches the landing hero */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[420px]" aria-hidden
        style={{ background: "radial-gradient(480px 320px at 50% 0%, color-mix(in srgb, var(--primary) 10%, transparent), transparent 70%)" }} />
      <nav className="relative mx-auto flex max-w-md items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2">
          <NavLogo size={40} />
          <span className="text-xl font-semibold tracking-tight font-display">Stydra</span>
        </Link>
        <LanguageSelector />
      </nav>

      <main id="main" tabIndex={-1} className="relative mx-auto max-w-md px-6 pb-24">
        {showsAuthForm(sessionState) ? (
          <>
        <BrowserHint />
        <h1 className="font-display text-3xl font-bold tracking-tight" style={{ color: "var(--text)" }}>
          {/* The first sentence this product ever says to a new student. It
              said "Welcome back" to all of them: the nav's Get started, the
              hero, the final call to action, the footer and all three pricing
              cards land here, and every one of those is somebody who has never
              been here before being told they have. */}
          {t(intent === "signup" ? "auth.createAccount" : "auth.welcomeBack")}
        </h1>
        <p className="mt-2 text-sm" style={{ color: "var(--muted)" }}>
          {t("auth.subtitle")}
        </p>

        {showGoogle && (
          <>
            <button
              type="button"
              disabled={loading !== null}
              onClick={() => void handleGoogle()}
              className="mt-8 flex w-full items-center justify-center gap-3 rounded-full px-6 py-3.5 text-sm font-semibold transition disabled:opacity-60 disabled:cursor-not-allowed"
              style={{ background: "var(--text)", color: "var(--bg)" }}
            >
              {/* Google's mark keeps its brand colours on every theme, by design. */}
              <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden focusable="false">
                <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.91c1.7-1.57 2.69-3.88 2.69-6.62Z" />
                <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.91-2.26c-.81.54-1.84.86-3.05.86-2.34 0-4.32-1.58-5.03-3.71H.96v2.34A8.99 8.99 0 0 0 9 18Z" />
                <path fill="#FBBC05" d="M3.97 10.71a5.41 5.41 0 0 1 0-3.42V4.95H.96a8.99 8.99 0 0 0 0 8.1l3.01-2.34Z" />
                <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A8.99 8.99 0 0 0 .96 4.95l3.01 2.34C4.68 5.16 6.66 3.58 9 3.58Z" />
              </svg>
              {loading === "google" ? t("auth.loggingIn") : t("growth.auth.google")}
            </button>

            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1" style={{ background: "var(--border)" }} />
              <span className="text-xs" style={{ color: "var(--muted)" }}>
                {t("growth.auth.orEmail")}
              </span>
              <div className="h-px flex-1" style={{ background: "var(--border)" }} />
            </div>
          </>
        )}

        <form ref={formRef} className={showGoogle ? "space-y-4" : "mt-8 space-y-4"} onSubmit={handleSubmit}>
          <div>
            <label htmlFor="email" className="block text-sm font-medium mb-2" style={{ color: "var(--accent)" }}>
              {t("auth.email")}
            </label>
            <input
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              {...groupFieldError(error, "email", "auth-error")}
              required
              autoComplete="email"
              {...NOT_A_SENTENCE}
              enterKeyHint="next"
              placeholder={t("auth.emailPlaceholder")}
              className="w-full rounded-2xl px-4 py-3 text-base outline-none transition-colors"
              style={{
                background: "var(--surface)",
                border: "1px solid var(--border)",
                color: "var(--text)",
              }}
            />
          </div>

         <div>
          <label htmlFor="password" className="block text-sm font-medium mb-2" style={{ color: "var(--accent)" }}>
            {t("auth.password")}
          </label>
          <div className="relative">
            <input
              id="password"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              {...groupFieldError(error, "password", "auth-error")}
              required
              autoComplete={passwordPurpose(intent)}
              {...NOT_A_SENTENCE}
              enterKeyHint="go"
              // Not "••••••••". The dots say nothing a reader doesn't already
              // get from the label above and the masking in the box, and this
              // is the front door: every other field on it is translated.
              placeholder={t("auth.passwordPlaceholder")}
              className="w-full rounded-2xl py-3 pl-4 pr-20 text-base outline-none transition-colors"
              style={{
                background: "var(--surface)",
                border: "1px solid var(--border)",
                color: "var(--text)",
              }}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="tap absolute right-4 top-1/2 -translate-y-1/2 text-sm transition"
              style={{ color: "var(--muted)" }}>
              {showPassword ? t("auth.hide") : t("auth.show")}
            </button>
          </div>
          {/* A link in name only — it sends an email, so it's a button. Under
              the password field because that's where someone is standing when
              they realise they don't have it. */}
          <button
            type="button"
            disabled={loading !== null}
            onClick={() => void forgot()}
            className="relative tap mt-2 text-xs underline transition hover:opacity-70 disabled:opacity-60"
            style={{ color: "var(--muted)" }}
          >
            {loading === "reset" ? t("auth.resetSending") : t("auth.forgotPassword")}
          </button>
        </div>

          {/* Filled button first, outlined one second, and which action sits
              in which slot follows the visit. A heading that says Create your
              account over a form whose one filled button says Login is the
              same wrong claim written twice — the emphasis is a claim about
              what the visitor is here to do, the same as the heading is. */}
          <div className="flex flex-col gap-3 pt-2 sm:flex-row">
            <button
              type="submit"
              disabled={loading !== null}
              className="btn-glow flex-1 rounded-full px-6 py-3 text-sm font-medium disabled:opacity-60 disabled:cursor-not-allowed"
              style={{ background: "var(--primary)", color: "var(--primary-dark)", fontWeight: 600 }}
            >
              {actionLabel(intent)}
            </button>
            <button
              type="button"
              disabled={loading !== null}
              onClick={handleOtherClick}
              className="flex-1 rounded-full px-6 py-3 text-sm font-medium transition disabled:opacity-60 disabled:cursor-not-allowed"
              style={{ border: "1px solid var(--primary)", color: "var(--primary)", background: "transparent" }}
            >
              {actionLabel(other)}
            </button>
          </div>

          <p className="pt-3 text-center text-xs leading-relaxed" style={{ color: "var(--muted)" }}>
            {t("auth.agree")
              .split(/(\{terms\}|\{privacy\})/)
              .map((part, i) =>
                part === "{terms}" ? (
                  <Link key={i} href="/terms" className="underline transition hover:opacity-70" style={{ color: "var(--muted)" }}>
                    {t("auth.termsOfService")}
                  </Link>
                ) : part === "{privacy}" ? (
                  <Link key={i} href="/privacy" className="underline transition hover:opacity-70" style={{ color: "var(--muted)" }}>
                    {t("auth.privacyPolicy")}
                  </Link>
                ) : (
                  <span key={i}>{part}</span>
                ),
              )}
          </p>
        </form>

        {error && (
          <p id="auth-error" role="alert" className="mt-6 rounded-2xl px-4 py-3 text-sm" style={{ background: "color-mix(in srgb, #F87171 10%, var(--bg))", border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))", color: "#F87171" }}>
            {error.text}
          </p>
        )}

        {message && (
          <p role="status" className="mt-6 rounded-2xl px-4 py-3 text-sm" style={{ background: "var(--surface)", border: "1px solid var(--border)", color: "var(--accent)" }}>
            {message}
          </p>
        )}
          </>
        ) : sessionState === "failed" ? (
          <div className="mt-12 rounded-3xl p-8" style={{ background: "var(--surface)", border: "1px solid var(--border)" }}>
            <p role="alert" className="text-sm leading-relaxed" style={{ color: "var(--muted)" }}>
              {t("common.loadFailed")}
            </p>
            <button
              type="button"
              onClick={() => {
                setSessionState("checking");
                setSessionAttempt((attempt) => attempt + 1);
              }}
              className="mt-6 rounded-full px-6 py-3 text-sm font-semibold"
              style={{ background: "var(--primary)", color: "var(--primary-dark)" }}
            >
              {t("common.retry")}
            </button>
          </div>
        ) : (
          <p className="mt-12 text-sm" style={{ color: "var(--muted)" }} role="status">
            {t("common.loading")}
          </p>
        )}
      </main>
    </div>
  );
}
export default function AuthPage() {
  return (
    <Suspense>
      <AuthForm />
    </Suspense>
  );
}
