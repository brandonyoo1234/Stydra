"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { loadSupabase } from "@/lib/supabase-lazy";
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
import {
  asksServer,
  authCheckResult,
  authScreen,
  formPresence,
  sessionHintAtOpen,
  showsAuthForm,
  unsubscribed,
  type AuthScreenState,
} from "@/lib/auth-screen";
import {
  FORM_ID,
  PREPAINT_CSS,
  PREPAINT_QUERY,
  adoptEarly,
  claimEarlySubmit,
  markWebview,
  prepaintScript,
} from "@/lib/auth-prepaint";
import { useInAppBrowser } from "@/lib/use-in-app-browser";
import { useFunnelOnce } from "@/lib/use-funnel";
import { track } from "@/lib/pixel-boot";
import { BrowserHint } from "@/components/BrowserHint";
import { authWarmTargets, warmRoutes } from "@/lib/route-warm";
import { HINT_CLEAR_ATTR, PENDING_PACK_KEY, hintPrepaintScript } from "@/lib/webview-prepaint";
import { SITE_NAME } from "@/lib/public-pages";
import { FP_GLOBAL, fpLang, fpPart, fpPlaceholder, fpSplit, fpText, settleFirstPaint } from "@/lib/i18n/first-paint";
import { withReadersLanguage } from "@/lib/i18n/account-language";
import { googleInWebviewHint, resetLandingPath } from "@/lib/auth-way-back";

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

/**
 * Whether this browser holds a session at all — read from storage, never from
 * the network.
 *
 * The whole form waited on `getUser()`, one round trip to the auth server, and
 * said "Loading…" until it came back. That gate is for a reader who *has* a
 * token (the effect below says why), but every visitor an advert delivers is a
 * stranger with none, and they were paying the round trip too: on mobile data,
 * inside Instagram's browser, at the moment they had decided to sign up — with
 * the first flaky request showing a retry card to someone the server could
 * only ever have called signed out.
 *
 * `getSession` reads local storage. It cannot settle the question the server
 * settles — a token it finds may be revoked — so it is never allowed to say
 * yes here, and a token still costs the round trip. It is allowed to say no:
 * a browser with no token is one `getUser` would refuse without asking anybody,
 * so the form is the right screen a network hop sooner. Storage that cannot be
 * read is not a no. It keeps the gate, which is the slow way to be right.
 *
 * The client is loaded here rather than imported at the top, and a load that
 * fails is a read that failed: it keeps the gate too.
 */
async function holdsLocalSession(): Promise<boolean> {
  try {
    const supabase = await loadSupabase();
    const { data } = await supabase.auth.getSession();
    return data.session !== null;
  } catch {
    return true;
  }
}

/**
 * Start fetching the Supabase client without waiting for it.
 *
 * supabase-js is the largest thing /auth ran and the form needs none of it
 * until a button is pressed: about 44 KB of Brotli that a phone on mobile data
 * had to download and parse before the page answered a tap, for a visitor
 * whose storage already said nobody was signed in. It is imported on demand
 * now (lib/supabase-lazy.ts), and this is what makes the first press not pay
 * for that: the fetch starts when a field is focused, which is seconds before
 * anybody finishes typing an address and a password. A failed fetch is not
 * cached, so the press that needs the client tries again.
 */
function warmSupabase() {
  void loadSupabase().catch(() => {});
}

/**
 * How many cards the demo builds, used here only when storage won't say.
 *
 * A second copy of a number, and named as one on purpose. The first is
 * `DEMO_CARDS` in app/try/page.tsx, which is module-private in a page file
 * and so cannot be imported; lib/demo-limits.ts is where it belongs, beside
 * TRY_MAX_CHARS, and moving it there is a change to two files this one
 * doesn't own. Until then the value below is a fallback for a storage read
 * that returned nothing — the sentence it fills is about a pack we could not
 * count, so being one behind app/try would misstate a number nobody could
 * have checked anyway.
 */
const DEMO_CARDS = 6;

/**
 * Everything on /auth that is true before the page knows anything.
 *
 * Extracted so the Suspense fallback below can render it. The two callers must
 * not drift: a fallback that is a different page from the one that replaces it
 * is a flash of the wrong layout, which is worse than the blank it fixes.
 */
function AuthChrome({ children }: { children: React.ReactNode }) {
  const { locale, ready } = useI18n();
  // Once the page's language is known, the first-paint script's words go back
  // to English if that is what the page turned out to be in: a reader whose
  // dictionary never arrived. See settleFirstPaint.
  useEffect(() => {
    if (ready) settleFirstPaint(locale);
  }, [ready, locale]);
  // `lang` here rather than on <main>: it covers the language button's name as
  // well as the form and the line under it. The HTML says `en` from <body>
  // down until the provider is ready, so the first-paint script sets the
  // reader's language here (fpLang), and React writes the page's once it
  // knows it.
  return (
    <div
      className="min-h-screen font-sans relative"
      style={{ background: "var(--bg)", color: "var(--text)" }}
      lang={ready ? locale : undefined}
      {...fpLang()}
    >
      <nav className="relative mx-auto flex max-w-md items-center justify-between px-6 py-6">
        {/* The mark is 40px, so the link is too. `.tap` makes it 52.
            Not prefetched: it is in view from the first paint, and a Link in
            view fetches its page — four requests for / and two chunks, 65 KB,
            on the connection the sign-up is about to need, for a page a
            visitor who came here to sign up rarely goes back to. A tap still
            navigates. */}
        <Link href="/" prefetch={false} className="relative tap flex min-w-0 items-center gap-2">
          <NavLogo size={40} />
          <span className="truncate text-xl font-semibold tracking-tight font-display">Stydra</span>
        </Link>
        <LanguageSelector firstPaint />
      </nav>

      <main id="main" tabIndex={-1} className="relative mx-auto max-w-md px-6 pb-24">
        {children}
      </main>
    </div>
  );
}

/**
 * The query string, handed up once React is running in a browser.
 *
 * `useSearchParams` cannot be answered by a static prerender: it makes the
 * prerender stop at the nearest Suspense boundary and ship the fallback. That
 * boundary used to be around the whole form, so /auth's HTML was "Loading…"
 * and nothing else. Here it is around this component, which renders nothing,
 * so the page above it — the form included — is in the HTML.
 *
 * A layout effect, so the query is in the page's state before the first
 * paint of a client-side navigation and in the same task as hydration. Not
 * `window.location`: during a client-side navigation the address still holds
 * the previous URL while the new page renders.
 */
function AuthQuery({ onRead }: { onRead: (query: string) => void }) {
  const query = useSearchParams().toString();
  useLayoutEffect(() => {
    onRead(query);
  }, [onRead, query]);
  return null;
}

/**
 * A login visit's heading, line or button as the first-paint script wrote it,
 * in the reader's language, or nothing when it wrote none. And the two words
 * that script could write nowhere, because only React draws their buttons:
 * "Forgot password?" and the second button's "Sign up" (AUTH_LOGIN_ADDED).
 * Those two were English beside the other three for as long as the reader's
 * dictionary took, which on a slow phone is seconds.
 *
 * The script makes the static sign-up form the login form before React (see
 * AUTH_LOGIN_REMAP in lib/i18n/first-paint-script.ts) and leaves its three
 * words here. React renders those three afresh once it has read the address,
 * since the HTML's are the sign-up form's, and until the reader's dictionary
 * has loaded `t` is English. So a Sinhala reader's login form, on screen in
 * Sinhala for about three seconds, went English and back to Sinhala a second
 * later, and the Log in button moved up 36 px and down again with the line
 * above it, with Sign up arriving under it at the same moment.
 */
function heldLoginWord(key: string): string | undefined {
  try {
    const held = (window as unknown as Record<string, { login?: Record<string, unknown> } | undefined>)[FP_GLOBAL]?.login?.[key];
    return typeof held === "string" ? held : undefined;
  } catch {
    return undefined;
  }
}

function AuthForm() {
  const { locale, wanted, t } = useI18n();
  // Asked for by itself: two tests read the line above as it is written.
  const { ready } = useI18n();
  // The login form's words, which are the script's until the provider knows
  // the page's language and `t` is the one to ask.
  const loginWord = (key: string) => (ready ? undefined : heldLoginWord(key)) ?? t(key);
  /**
   * The signup hop was the one screen in the funnel that reported nothing.
   *
   * /try counts the visitors it hands over and /onboarding counts the accounts
   * that finish, and between them sat this page with no number at all — so the
   * biggest single drop in a paid funnel was the one stretch with no
   * denominator to divide by. Unconditional, like /try's: the question this
   * answers is how many of the people the demo sent here ever saw the form,
   * and a page_view gated on the form having rendered cannot answer it.
   */
  useFunnelOnce("page_view", true, { locale });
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
  /**
   * The query, once AuthQuery has read it; null in the static HTML and the
   * hydration pass. Until then the page renders as the sign-up visit it is
   * prerendered for (lib/auth-prepaint.ts), and nothing that depends on the
   * real query — the session check, the tab title, a queued submit — runs.
   */
  const [query, setQuery] = useState<string | null>(null);
  const searchParams = useMemo(() => new URLSearchParams(query ?? PREPAINT_QUERY), [query]);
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
  /**
   * And the name of the tab, which was the last thing on this page still
   * telling every new student they had been here before.
   *
   * `app/auth/layout.tsx` says "Sign in", because a client component cannot
   * export metadata and a layout's cannot read the query string — so the
   * static title is the commoner of the two jobs and this corrects it for the
   * other one. It is what a bookmark is called, what a shared link is called,
   * and what the tab says while somebody is deciding whether to type an email
   * address into it.
   *
   * The separator is the root layout's `%s · Stydra` template written out:
   * `document.title` is an assignment to the document, not a value Next
   * renders, so nothing puts it through the template on its way there.
   */
  useEffect(() => {
    // Not from the prerendered query: a login visit would be titled
    // "Create your account" for the one task between hydration and the read.
    if (query === null) return;
    document.title = `${t(intent === "signup" ? "auth.createAccount" : "common.signIn")} · ${SITE_NAME}`;
  }, [intent, query, t]);
  /**
   * Whether there is a pack behind this visit.
   *
   * /try stashes the demo's cards in this browser's localStorage and sends
   * the visitor here with `?redirect=/claim`; /claim is the screen that saves
   * them. Two things on this page follow from that. The subtitle says so —
   * it read "Sign in or create an account to start studying" to somebody who
   * had just watched their cards get built and was here to keep them, which
   * is the one promise this page had to repeat and didn't. And the
   * open-in-your-browser hint stays off: the pack lives in *this* browser's
   * storage, so a visitor who obeyed it arrived in Safari with nothing to
   * claim, and the email form works where they already are.
   *
   * The same question `signupDestination` answers when it grants /claim its
   * pass around onboarding, and answered the same way: `redirect` has been
   * through `safeInternalPath` already, and the pass is granted to exactly
   * this string. Not through that function itself — tests/landing-cta.test.ts
   * counts its call sites here, and each of the three is a navigation.
   */
  const midClaim = redirect === "/claim";
  /**
   * How many cards are sitting in this browser's storage, if any.
   *
   * `midClaim` above reads the *link* the visitor followed, and that turned
   * out to be only half the question. /try's PDF nudge sends a visitor with a
   * live stash to `?redirect=/upload`, not `/claim` — same browser, same
   * pack, no `midClaim` — and the open-in-your-browser hint came back for
   * them. Obeying it in that state is the one action on this page that
   * destroys the pack: the stash is localStorage, so Safari opens on an
   * empty one and the six cards are gone with no way back to them.
   *
   * So the hint asks about the storage rather than the URL. `readStashedPack`
   * is the reader without the account-age rule — /claim's is
   * `readPendingPack`, which refuses a pack older than the account reading it
   * because a shared machine must not hand a stranger's notes over. That rule
   * is about *whose* pack it is, and nobody on this screen has an account
   * yet; the question here is only whether this browser is holding something
   * that leaving it would lose.
   *
   * `null` means "no stash", which is also what it means before the effect
   * has run — an effect is the only place localStorage exists, and starting
   * at "no stash" keeps the server's HTML and the first client render the
   * same. The hint is the thing that appears late, and it already does:
   * `BrowserHint` decides on `useInAppBrowser`, which is an effect too.
   */
  const [stashedCards, setStashedCards] = useState<number | null>(null);
  /**
   * The two halves of the stash question, which arrive at different times.
   *
   * `stashKey` is "is anything under the key", asked of localStorage in the
   * effect itself, so it is answered in the same flush that tells
   * `BrowserHint` it is in Instagram's browser. `stashRead` is "the reader
   * below has had its look". Until it has, the key's presence is the answer:
   * the reader is fetched, and for the length of that fetch the hint was being
   * drawn to the one visitor it must never be drawn to, then taken away again
   * under their thumb. The bare key is broader than the reader — it says yes
   * to a stale pack and a malformed one — and that is the side to be wrong on
   * for one fetch: a hint that turns up a moment late costs nothing, and it
   * is the same test lib/webview-prepaint.ts makes for the HTML's copy. Once
   * the reader has answered, its answer stands, as it did before. A reader
   * that never arrives leaves the key's answer in place.
   */
  const [stashKey, setStashKey] = useState(false);
  const [stashRead, setStashRead] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads localStorage once on mount, the same way components/PendingPackBanner.tsx does; there is no other place a client may ask
      if (localStorage.getItem(PENDING_PACK_KEY) !== null) setStashKey(true);
    } catch {
      // Storage that throws holds nothing this page could lose.
    }
    // Fetched, not imported at the top of the file: the reader of the stash
    // brings the pack-shape validator and the LaTeX cleaner with it (about
    // 9 kB over the wire), and this page wants one number from it, after the
    // form is already on the screen. A fetch that fails leaves the count
    // unknown, which the subtitle already has a fallback for.
    let cancelled = false;
    void import("@/lib/pending-pack")
      .then(({ readStashedPack }) => {
        if (cancelled) return;
        const stash = readStashedPack();
        if (stash) setStashedCards(stash.flashcards.length);
        setStashRead(true);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);
  const holdsStash = stashRead ? stashedCards !== null : stashKey;
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState<"login" | "signup" | "google" | "reset" | null>(null);
  const [error, setError] = useState<FieldMsg | null>(null);
  /**
   * The failed sign-in that also gets the line about Google, by identity: any
   * later `setError` is a different object, so the line can never outlive the
   * answer it was written under. See `googleInWebviewHint`.
   */
  const [googleHintFor, setGoogleHintFor] = useState<FieldMsg | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  /**
   * What this browser's storage and address said when the page opened, read
   * in the browser only.
   *
   * null on the server and through hydration, which must match the HTML; the
   * browser's answer from the first render after it, and the same answer
   * every render after that. Not re-read: this page writes the session itself
   * when somebody signs up or in, and a hint that followed the write would
   * wake the session check below and send a brand-new account to /dashboard
   * instead of onboarding. See sessionHintAtOpen.
   */
  const [hintAtOpen] = useState(() => sessionHintAtOpen());
  const hint = useSyncExternalStore(unsubscribed, hintAtOpen, () => null);
  // The mark `hintPrepaintScript` leaves on <html> describes the visit that
  // loaded this document, so it goes when the page does: a later client-side
  // visit here, with its own `redirect` or a pack stashed since, is not the
  // visit it was written for (lib/webview-prepaint.ts).
  useEffect(() => () => document.documentElement.removeAttribute(HINT_CLEAR_ATTR), []);
  // What the server check has said. Only consulted when the hint asks it.
  const [checked, setSessionState] = useState<AuthScreenState>("checking");
  const sessionState = authScreen(hint, query !== null, checked);
  const asks = query !== null && asksServer(hint);
  const [sessionAttempt, setSessionAttempt] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  /**
   * The line that answers a press: the alert, or "reset link sent".
   *
   * Brought into view whenever either is said, because being drawn above the
   * button is not yet being seen: with Google's button over the form the line
   * can still land under the fold of a 320x568 screen. `nearest`, so a line
   * already on the screen moves nothing, and one that is not moves the page
   * only as far as it must. No focus is taken: the student is still in the
   * box they have to correct.
   *
   * The alert first when both are up, which happens: "reset link sent" stays
   * while a press on Login with an empty password is refused, and the refusal
   * is the newer of the two.
   */
  const alertRef = useRef<HTMLParagraphElement>(null);
  const statusRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error || message) (alertRef.current ?? statusRef.current)?.scrollIntoView({ block: "nearest" });
  }, [error, message]);

  /**
   * Fetch the screen the button leads to while the visitor is still typing.
   *
   * On a phone on mobile data, "Sign up" used to wait for /onboarding's code
   * after the signup reply had already come back. Not at load: until the
   * address has something in it the page's own first load is still on the
   * wire, and a visitor who hasn't typed may be about to leave. And behind the
   * Supabase client, which the press needs first and which focusing the field
   * has already started fetching. lib/route-warm.ts has the rest.
   */
  useEffect(() => {
    const targets = authWarmTargets(intent, redirect, email);
    if (targets.length === 0) return;
    let live = true;
    loadSupabase().then(() => { if (live) warmRoutes(router, targets); }, () => {});
    return () => { live = false; };
  }, [email, intent, redirect, router]);

  /**
   * Keep what was typed before React arrived.
   *
   * The form is in the static HTML, so an advert's visitor can be halfway
   * through their address when hydration finishes. React keeps the DOM value
   * through hydration, but the first re-render after it — the one that reads
   * the query string — writes the controlled value back, and that value is
   * the empty state it started with. So this runs first: a layout effect,
   * before that re-render, reading both fields and adopting what is there.
   * Both fields, because a password manager fills them together and a
   * visitor who has typed the password has typed the address too.
   *
   * It also marks a webview for a page React drew itself (see markWebview),
   * and starts fetching Supabase if the visitor is already in a field — the
   * focus that would have started it happened before React was listening.
   */
  useLayoutEffect(() => {
    markWebview(navigator.userAgent);
    const earlyEmail = emailRef.current?.value ?? "";
    const earlyPassword = passwordRef.current?.value ?? "";
    if (earlyEmail) setEmail((current) => adoptEarly(current, earlyEmail));
    if (earlyPassword) setPassword((current) => adoptEarly(current, earlyPassword));
    const active = document.activeElement;
    if (earlyEmail || earlyPassword || (active && (active === emailRef.current || active === passwordRef.current))) {
      warmSupabase();
    }
  }, []);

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
   * Storage first, and only to say no. The loop above is about a token the
   * server rejects; a browser holding no token at all has nothing for it to
   * reject, and that browser is every stranger an advert sends here. They
   * were paying the round trip that exists for somebody else, so
   * `holdsLocalSession` lets them past without it. A token means the server
   * is still asked, exactly as before.
   *
   * One read, not `onAuthStateChange`: the sign-in and sign-up handlers below
   * navigate themselves, and a listener would race them.
   *
   * And only when the storage hint leaves the question open (`asks`). A hint
   * of "none" — storage read, no token, no sign-in in the address — is the
   * signed-out answer `holdsLocalSession` would have given, without
   * downloading Supabase to hear it.
   */
  useEffect(() => {
    if (!asks) return;
    let cancelled = false;
    void holdsLocalSession().then((held) => {
      if (cancelled) return;
      if (!held) {
        setSessionState("signedOut");
        return;
      }
      loadSupabase()
        // Bare getUser(), not sharedGetUser: the sign-in screen's redirect
        // decision gets its own answer (tests/signup-last-mile.test.ts).
        .then((supabase) => supabase.auth.getUser())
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
          // A failed read has not proved that the reader is signed out. Keep
          // the failure distinct and give them a retry instead of asking for
          // a password their valid session may make unnecessary.
          console.error("[auth] session check failed:", e);
          if (!cancelled) setSessionState("failed");
        });
    });
    return () => { cancelled = true; };
  }, [asks, router, redirect, sessionAttempt]);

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
      const supabase = await loadSupabase();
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
      const supabase = await loadSupabase();
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(address, {
        // Carrying `redirect`, so the reset ends where the student was going —
        // the Buy they pressed signed out, the shared pack — and not on a
        // generic dashboard. lib/auth-way-back.ts.
        redirectTo: withReadersLanguage(`${window.location.origin}${resetLandingPath(redirect)}`, wanted),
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
      const supabase = await loadSupabase();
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
          emailRedirectTo: withReadersLanguage(`${window.location.origin}${signupDestination(redirect)}`, wanted),
          // The advert that brought them, carried in Supabase user metadata.
          // This is the one store that survives the hop this funnel has in the
          // middle of it: the confirmation email can be opened on a different
          // device, where localStorage holds nothing and the campaign that paid
          // for this account would otherwise be lost between the click and the
          // profile row. Written at sign-up, read back at onboarding. Empty
          // object when the visit was untagged, which is most of them.
          //
          // The language rides along for the same reason and one more. The
          // ad lands on /try?lang=xx, which reaches the page and this
          // browser's localStorage and, until this line, nothing else: the
          // profile row was written down as English, and
          // app/api/cron/reminders/route.ts reads exactly that column to
          // decide what language to write to a student in. So an account made
          // from a Sinhala advert got its retention mail in English. Onboarding
          // writes it to the profile in the same call as the username.
          //
          // `wanted`, not `locale`: the language this reader asked for, which
          // is not the one on screen when its dictionary has failed or has not
          // landed yet (autofill and a thumb beat a 190 kB chunk on slow data).
          // `locale` is English in both, and English in this field is read by
          // onboarding as an answer. No field at all while nothing is known —
          // onboarding then falls back to the device, as it does for Google.
          data: { ...attributionFields(firstTouch()), ...(wanted ? { language: wanted } : {}) },
        },
      });
      if (signUpError) throw signUpError;
      // The account exists from here on, whether or not the email is ever
      // confirmed — so this is the line that splits "never pressed the button"
      // from "pressed it and never came back", which is the difference between
      // a form nobody trusts and an inbox nobody reaches. First-party only:
      // Meta's CompleteRegistration waits for the claim, because an
      // unconfirmed address is not yet a customer. See lib/funnel.ts.
      if (signUpData.user) track("signup_submitted", { locale });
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
      const failure = authFieldError(err);
      setError(failure);
      // Inside Instagram the Google button is hidden, so a Google-made account
      // is told "no such login" and "already taken" in turn, each pointing at
      // the other. Say what the way in is.
      if (googleInWebviewHint(err, { googleEnabled: GOOGLE_AUTH_ENABLED, inAppBrowser })) setGoogleHintFor(failure);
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
   * The button pressed before React was here.
   *
   * The static form can be filled and submitted while the page's JavaScript
   * is still downloading — the moment an advert's visitor is most likely to
   * give up if nothing happens. The pre-paint script held that submit
   * (lib/auth-prepaint.ts); this sends it, once the page itself has agreed
   * the reader is signed out, with the values the layout effect above adopted.
   *
   * Passive and after `useSingleFlight`, not in a layout effect: the wrapper
   * reads its action through a ref that its own passive effect refreshes, and
   * effects run in the order they are declared, so here `auth` is this
   * render's `handleAuth`, holding this render's email and password.
   *
   * As the job the form on screen said. The static form is shown before React
   * to two visits: one that asked for sign-up, as the sign-up form it is
   * (lib/auth-prepaint.ts), and a login visit, once the first-paint script
   * has made it the login form (lib/i18n/first-paint-script.ts). Both read
   * the same parameter `intent` is read from, so the button a queued press
   * landed on said what `intent` says, and a login visit's press is sent as
   * a login, never as a sign-up. `reportValidity` is the browser's own check
   * the native submit would have run, which the early listener cancelled
   * along with it.
   */
  useEffect(() => {
    if (!showsAuthForm(sessionState)) return;
    const queued = claimEarlySubmit();
    if (queued && formRef.current?.reportValidity()) void auth(intent);
  }, [auth, intent, sessionState]);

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
    // Not before the page knows the query: the form it would send is the
    // prerendered sign-up form, and the visit may be a login.
    if (!showsAuthForm(sessionState)) return;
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
  function actionKey(action: AuthIntent) {
    if (loading === action) return action === "signup" ? "auth.signingUp" : "auth.loggingIn";
    return action === "signup" ? "auth.signup" : "auth.login";
  }
  function actionLabel(action: AuthIntent) {
    const key = actionKey(action);
    // Either button of a login visit: Log in, and Sign up beside it. A key
    // the script holds no word for, "Logging in…" say, is `t`'s as before.
    return intent === "login" ? loginWord(key) : t(key);
  }

  const loadingLine = (
    <p className="mt-12 text-sm" style={{ color: "var(--muted)" }} role="status" {...fpText("common.loading")}>
      {t("common.loading")}
    </p>
  );

  return (
    <AuthChrome>
        {/* The stylesheet and script that show the static form, and only to a
            reader the storage and address say is a signed-out sign-up visit.
            See lib/auth-prepaint.ts. The script is rendered while `hint` is
            null — the HTML and the hydration pass — because a script React
            inserts later never runs, and it has done its work by then. */}
        <style dangerouslySetInnerHTML={{ __html: PREPAINT_CSS }} />
        {hint === null && <script dangerouslySetInnerHTML={{ __html: prepaintScript() }} />}
        {/* And the one that lets the HTML's copy of the browser line show
            (see `prepaint` at the bottom), on the same terms. */}
        {hint === null && <script dangerouslySetInnerHTML={{ __html: hintPrepaintScript() }} />}
        <Suspense fallback={null}>
          <AuthQuery onRead={setQuery} />
        </Suspense>
        {formPresence(sessionState) !== "absent" ? (
          <div data-auth-prepaint={sessionState === "unasked" ? "form" : undefined}>
        {/* Every word the prerendered form shows carries an fp mark, so the
            reader's language is written into the HTML before the JavaScript
            arrives. See lib/i18n/first-paint.ts. The key in a mark is the key
            this render says, so a mark never claims a word it does not show. */}
        <h1 className="font-display text-3xl font-bold tracking-tight" style={{ color: "var(--text)" }} {...fpText(intent === "signup" ? "auth.createAccount" : "auth.welcomeBack")}>
          {/* The first sentence this product ever says to a new student. It
              said "Welcome back" to all of them: the nav's Get started, the
              hero, the final call to action, the footer and all three pricing
              cards land here, and every one of those is somebody who has never
              been here before being told they have. */}
          {intent === "signup" ? t("auth.createAccount") : loginWord("auth.welcomeBack")}
        </h1>
        <p className="mt-2 text-sm" style={{ color: "var(--muted)" }} {...fpText(intent !== "signup" ? "auth.subtitle" : midClaim ? "auth.claimSubtitle" : "auth.signupSubtitle")}>
          {/* The sentence under the heading follows the visit the way the
              heading does. A stranger with a pack waiting is told it is
              waiting; a stranger without one is told what the account
              costs, which is nothing; a returning student keeps the line
              that fits either job. */}
          {intent !== "signup"
            ? loginWord("auth.subtitle")
            : midClaim
              ? /* The number is the pack's, not a constant: the sentence said
                   "Your 6 cards are ready" in ten languages, and six is what
                   the demo happens to build today, not what is in storage. A
                   visitor looking at four cards was being told about six by
                   the screen asking them to trust it with an email address.
                   Six survives only as the fallback for a storage read that
                   answered nothing, which is the demo's own count and the
                   likeliest truth when we cannot look. */
                t("auth.claimSubtitle", { count: stashedCards ?? DEMO_CARDS })
              : t("auth.signupSubtitle")}
        </p>

        {/* Above the form, not under it: a TikTok/Instagram/Facebook webview has
            no Google button, and the line below the fold at y~650 was the only
            way out of it. Still the one sentence, still prepainted; it is
            hidden in a real browser, so nothing moves there. */}
        {!midClaim && !holdsStash && <BrowserHint variant="line" prepaint />}

        {showGoogle && (
          <div data-auth-google="">
            <button
              type="button"
              disabled={loading !== null}
              onClick={() => void handleGoogle()}
              className="mt-8 flex w-full items-center justify-center gap-3 rounded-lg px-5 py-3 text-sm font-semibold transition disabled:opacity-60 disabled:cursor-not-allowed"
              style={{ background: "var(--text)", color: "var(--bg)" }}
            >
              {/* Google's mark keeps its brand colours on every theme, by design. */}
              <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden focusable="false">
                <path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.91c1.7-1.57 2.69-3.88 2.69-6.62Z" />
                <path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.91-2.26c-.81.54-1.84.86-3.05.86-2.34 0-4.32-1.58-5.03-3.71H.96v2.34A8.99 8.99 0 0 0 9 18Z" />
                <path fill="#FBBC05" d="M3.97 10.71a5.41 5.41 0 0 1 0-3.42V4.95H.96a8.99 8.99 0 0 0 0 8.1l3.01-2.34Z" />
                <path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.46.89 11.43 0 9 0A8.99 8.99 0 0 0 .96 4.95l3.01 2.34C4.68 5.16 6.66 3.58 9 3.58Z" />
              </svg>
              {/* In a span of its own, so the first-paint script can rewrite the
                  words without the mark. A text node in a flex row is already
                  a flex item of its own, so the span changes no layout. */}
              <span {...fpText(loading === "google" ? "auth.loggingIn" : "growth.auth.google")}>
                {loading === "google" ? t("auth.loggingIn") : t("growth.auth.google")}
              </span>
            </button>

            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1" style={{ background: "var(--border)" }} />
              <span className="text-xs" style={{ color: "var(--muted)" }} {...fpText("growth.auth.orEmail")}>
                {t("growth.auth.orEmail")}
              </span>
              <div className="h-px flex-1" style={{ background: "var(--border)" }} />
            </div>
          </div>
        )}

        {/* `method="post"` and nameless fields: if a native submission ever
            got past the pre-paint listener, nothing typed here could end up
            in an address bar, a history entry or a server log. */}
        <form ref={formRef} id={FORM_ID} method="post" className={showGoogle ? "space-y-4" : "mt-8 space-y-4"} onSubmit={handleSubmit}>
          <div>
            <label htmlFor="email" className="block text-sm font-medium mb-2" style={{ color: "var(--accent)" }} {...fpText("auth.email")}>
              {t("auth.email")}
            </label>
            <input
              ref={emailRef}
              id="email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onFocus={warmSupabase}
              {...groupFieldError(error, "email", "auth-error")}
              required
              autoComplete="email"
              {...NOT_A_SENTENCE}
              enterKeyHint="next"
              placeholder={t("auth.emailPlaceholder")}
              {...fpPlaceholder("auth.emailPlaceholder")}
              className="w-full rounded-lg px-4 py-3 text-base outline-none transition-colors"
              style={{
                background: "var(--surface)",
                border: "1px solid var(--border)",
                color: "var(--text)",
              }}
            />
          </div>

         <div>
          <label htmlFor="password" className="block text-sm font-medium mb-2" style={{ color: "var(--accent)" }} {...fpText("auth.password")}>
            {t("auth.password")}
          </label>
          <div className="relative">
            <input
              ref={passwordRef}
              id="password"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onFocus={warmSupabase}
              {...groupFieldError(error, "password", "auth-error")}
              required
              autoComplete={passwordPurpose(intent)}
              {...NOT_A_SENTENCE}
              enterKeyHint="go"
              // Not "••••••••". The dots say nothing a reader doesn't already
              // get from the label above and the masking in the box, and this
              // is the front door: every other field on it is translated.
              placeholder={t("auth.passwordPlaceholder")}
              {...fpPlaceholder("auth.passwordPlaceholder")}
              className="w-full rounded-lg py-3 pl-4 pr-20 text-base outline-none transition-colors"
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
              style={{ color: "var(--muted)" }}
              {...fpText(showPassword ? "auth.hide" : "auth.show")}>
              {showPassword ? t("auth.hide") : t("auth.show")}
            </button>
          </div>
          {/* A link in name only — it sends an email, so it's a button. Under
              the password field because that's where someone is standing when
              they realise they don't have it.

              And only on the half of the page where there is a password to
              have forgotten. Under a form headed "Create your account" it is
              a question about an account that does not exist — offered, on
              the signup screen, to the one visitor who has never set a
              password here, next to the box where they are inventing one.
              Pressing it sends a reset email to an address with no account,
              which answers nothing and looks like the signup failing.

              Gone, not hidden: a returning student who landed on the signup
              link is one press from the login form, and it is waiting there.

              One line of `text-xs` is 16px tall, and `.tap` made it 28 for a
              thumb: a press 14px under the middle of the words landed on the
              form and did nothing, and the next thing down was Login, which
              answers a forgotten password with "wrong password". The region
              is 44 now and nothing is drawn or moved for it. It goes up the
              8px of this button's `mt-2` and no further, so it ends where
              the password box does and takes nothing from it, and down 20,
              which stops short of the buttons: they stand at least 24px
              under the line (`space-y-4` and their row's `pt-2`).

              Lopsided because the room is. Even on both sides would need
              14px above, and the line cannot move down to make it: the room
              the first paint keeps for this button is set as `mt-2`
              (lib/i18n/first-paint-script.ts), so 6px more here is Login
              moving 6px when React arrives.

              Spelled out here and not `tap tap-tall`, which reaches 12px
              each way: 4px into the password box. And not beside `tap`,
              whose rule in globals.css is outside every layer and so beats
              these utilities. tests/auth-login-tap.test.ts adds these up. */}
          {intent !== "signup" && (
            <button
              type="button"
              disabled={loading !== null}
              onClick={() => void forgot()}
              className="relative mt-2 text-xs underline transition hover:opacity-70 disabled:opacity-60 after:absolute after:-inset-x-[8px] after:-top-[8px] after:-bottom-[20px] after:content-['']"
              style={{ color: "var(--muted)" }}
              {...fpText(loading === "reset" ? "auth.resetSending" : "auth.forgotPassword")}
            >
              {loading === "reset" ? t("auth.resetSending") : loginWord("auth.forgotPassword")}
            </button>
          )}
        </div>

          {/* The answer to a press, above the button that was pressed. Both
              lines used to be drawn after the form: under the buttons, the
              Terms line and the have-an-account line, 190px below Login. On a
              320x568 phone that is past the bottom of the screen, and on every
              phone it is behind the keyboard, so a wrong password or a taken
              address looked like a button that spun and did nothing, and
              "Check your email for a reset link" was said to nobody about a
              mail that had been sent. /reset-password has always drawn its
              alert above Save.

              Here, and brought onto the screen when it is not already there
              (`alertRef`, `statusRef` and the effect that reads them). The
              scroll margins are what "there" means: 12px clear of the top
              edge, and 80px above the bottom one, which is the 24px down to
              the submit button, its 44px and 12px more, so the button comes
              onto the screen with the line and the next press is not a
              scroll away. Where there is not room for both, the line wins.

              Rendered only when there is something to say, so a form with
              nothing to say is as tall as it was. `mt-6` puts either line 24px
              under the password block, where the buttons stood: "Forgot
              password?" reaches 20px down for a thumb
              (tests/auth-login-tap.test.ts), and that region must stay its
              own. The form's `space-y-4` and the buttons' `pt-2` keep the
              same 24px under the line. Same id, same roles, same words, so
              the fields' `aria-describedby` still names the alert. */}
          {error && (
            <p id="auth-error" ref={alertRef} role="alert" className="mt-6 scroll-mt-3 scroll-mb-20 rounded-lg px-4 py-3 text-sm" style={{ background: "color-mix(in srgb, #F87171 10%, var(--bg))", border: "1px solid color-mix(in srgb, #F87171 35%, var(--bg))", color: "#F87171" }}>
              {error.text}
              {googleHintFor === error && (
                <span className="mt-2 block">
                  {t("auth.googleInWebview")}
                </span>
              )}
            </p>
          )}

          {message && (
            <p ref={statusRef} role="status" className="mt-6 scroll-mt-3 scroll-mb-20 rounded-lg px-4 py-3 text-sm" style={{ background: "var(--surface)", border: "1px solid var(--border)", color: "var(--accent)" }}>
              {message}
            </p>
          )}

          {/* Filled button first, outlined one second, and which action sits
              in which slot follows the visit. A heading that says Create your
              account over a form whose one filled button says Login is the
              same wrong claim written twice — the emphasis is a claim about
              what the visitor is here to do, the same as the heading is. */}
          <div className="flex flex-col gap-3 pt-2 sm:flex-row">
            <button
              type="submit"
              disabled={loading !== null}
              className="btn-glow flex-1 px-5 py-3 text-sm disabled:opacity-60 disabled:cursor-not-allowed"
              {...fpText(actionKey(intent))}
            >
              {actionLabel(intent)}
            </button>
            {/* The pair stays a pair for somebody who came to log in. A
                returning student who taps Sign up by mistake loses nothing;
                the account already exists, the form says so, and they are one
                press from the right button. */}
            {intent === "login" && (
              <button
                type="button"
                disabled={loading !== null}
                onClick={handleOtherClick}
                className="btn-ghost flex-1 px-5 py-3 text-sm disabled:opacity-60 disabled:cursor-not-allowed"
                {...fpText(actionKey(other))}
              >
                {actionLabel(other)}
              </button>
            )}
          </div>

          {/* Not prefetched. Both links are in view the moment the form is,
              so by default each fetched its whole route in the second after
              the page came alive — nine requests, about 35 KB, on the same
              slow connection the Supabase client and the sign-up request
              were about to need, for two pages almost nobody opens from
              here. A tap still opens them; it fetches them then. */}
          <p className="pt-3 text-center text-xs leading-relaxed" style={{ color: "var(--muted)" }} {...fpSplit("auth.agree")}>
            {t("auth.agree")
              .split(/(\{terms\}|\{privacy\})/)
              .map((part, i) =>
                part === "{terms}" ? (
                  <Link key={i} href="/terms" prefetch={false} className="underline transition hover:opacity-70" style={{ color: "var(--muted)" }} {...fpText("auth.termsOfService")}>
                    {t("auth.termsOfService")}
                  </Link>
                ) : part === "{privacy}" ? (
                  <Link key={i} href="/privacy" prefetch={false} className="underline transition hover:opacity-70" style={{ color: "var(--muted)" }} {...fpText("auth.privacyPolicy")}>
                    {t("auth.privacyPolicy")}
                  </Link>
                ) : (
                  <span key={i} {...fpPart()}>{part}</span>
                ),
              )}
          </p>
        </form>

        {/* The other job, for the visit that almost never wants it.
            Everyone an advert sends here is new, and a full-width outlined
            Login sitting under Sign up read as one of two equal choices —
            the layout offering, to a first-time visitor, an action that is
            wrong for nearly all of them and that answers with "invalid login
            credentials" when taken. It is not removed: somebody who does
            have an account and landed on the signup link still needs the way
            across, and this is the shape that has always been used for it.
            Same handler, same validity check, same single-flight lock.

            One line of `text-sm` is 20px tall, and that was all of it a thumb
            could land on, on the page both adverts open. `tap-tall` grows the
            region 12px up and down to 44 and draws nothing: the line, the
            paragraph and everything under it stay where they were. The 12px
            above comes out of this paragraph's own `mt-6`, so it stops 12px
            short of the form and of the Terms and Privacy links that end it.
            Login's way across is the outlined button beside Login, already
            44. tests/auth-login-tap.test.ts adds these up. */}
        {intent === "signup" && (
          <p className="mt-6 text-center text-sm" style={{ color: "var(--muted)" }}>
            <button
              type="button"
              disabled={loading !== null}
              onClick={handleOtherClick}
              className="relative tap tap-tall underline transition hover:opacity-70 disabled:opacity-60 disabled:cursor-not-allowed"
              style={{ color: "var(--muted)" }}
              {...fpText(loading === "login" ? "auth.loggingIn" : "auth.haveAccount")}
            >
              {loading === "login" ? t("auth.loggingIn") : t("auth.haveAccount")}
            </button>
          </p>
        )}

        {/* Last on the page, and one sentence, because of where the traffic
            comes from: three quarters of it arrives from Instagram, so the
            full panel meant an advert's visitor opened the signup form and
            read a paragraph about browsers before reading the heading. The
            warning is true and still here — a webview account really is
            signed out everywhere else — but it is advice for someone who has
            just made an account, not a toll gate in front of making one.

            Still not `!midClaim` alone: see `holdsStash` above — the hint is
            wrong for anyone whose pack is in this browser's storage, however
            they got here, because leaving now would leave the pack behind.

            `prepaint` puts it in the HTML, for Instagram's browser to show
            with the form rather than six seconds after it, when hydration
            used to draw it as the page's last and largest paint. Only where
            the HTML can already tell it applies: lib/webview-prepaint.ts. */}
          </div>
        ) : sessionState === "failed" ? (
          <div className="panel mt-12 p-6 sm:p-8">
            <p role="alert" className="text-sm leading-relaxed" style={{ color: "var(--muted)" }}>
              {t("common.loadFailed")}
            </p>
            <button
              type="button"
              onClick={() => {
                setSessionState("checking");
                setSessionAttempt((attempt) => attempt + 1);
              }}
              className="btn-glow mt-6 px-5 py-2.5 text-sm"
            >
              {t("common.retry")}
            </button>
          </div>
        ) : (
          loadingLine
        )}
        {/* What the static page says to everybody the stylesheet does not show
            the form to: a token holder, a login visit, a returning sign-in, a
            browser whose storage would not be read. The same line as before. */}
        {sessionState === "unasked" && <div data-auth-prepaint="wait">{loadingLine}</div>}
    </AuthChrome>
  );
}
/**
 * What /auth is before its JavaScript lands.
 *
 * `AuthForm` calls `useSearchParams`, so the static prerender stops at this
 * boundary and ships whatever the fallback renders. The fallback was empty,
 * and the consequence was not subtle: /auth served a `<body>` holding nothing
 * but the skip link. No wordmark, no heading, no spinner — a white screen
 * until 300-odd KB of JavaScript arrived.
 *
 * That screen is the front door. Every "Get started" in the app lands on it,
 * and so does /try's "Save my pack" — the tap a paid click is bought for,
 * pressed by someone who has just been shown six real flashcards. On a slow
 * connection the reward for pressing it was several seconds of blank white,
 * with nothing on screen to say the tap had registered. The honest reading of
 * that is that the app broke.
 *
 * /upload and /voice-tutor leave their fallback empty on purpose and should
 * keep doing so — both sit behind the sign-in gate, so nobody reads their
 * pre-hydration HTML. That argument is exactly why it does not apply here:
 * /auth *is* the gate, and a stranger is the only person who ever sees it
 * cold.
 *
 * And then "Loading…" was the whole of the HTML, which on Slow 4G meant the
 * email field arrived with the JavaScript, about ten seconds after the tap.
 * `AuthForm` no longer suspends: the query is read by `AuthQuery` under a
 * boundary of its own, so the prerender renders the form and this fallback is
 * not in the HTML. The boundary stays as the guard it was — if anything in
 * the form suspends again, a stranger gets the page's frame, not a blank.
 */
function AuthLoading() {
  const { t } = useI18n();
  return (
    <AuthChrome>
      <p className="mt-12 text-sm" style={{ color: "var(--muted)" }} role="status">
        {t("common.loading")}
      </p>
    </AuthChrome>
  );
}

export default function AuthPage() {
  return (
    <Suspense fallback={<AuthLoading />}>
      <AuthForm />
    </Suspense>
  );
}
