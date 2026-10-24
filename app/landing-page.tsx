"use client";

import { loadSupabase } from "@/lib/supabase-lazy";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { S } from "@/lib/theme-tokens";
import { loginPath, signupPath } from "@/lib/auth-intent";
import {
  addressCarriesSignIn,
  authAttrFor,
  authHint,
  subscribeAuthHint,
} from "@/lib/auth-hint";
import {
  STANDALONE_SIGNED_OUT_HOLD_CSS,
  isStandalone,
  launchesToSignIn,
  standaloneOnServer,
  subscribeStandalone,
} from "@/lib/standalone";
import { isSessionOutage } from "@/lib/supabase-errors";
import LoadFailed from "@/components/LoadFailed";
import { ThemePicker } from "@/components/ThemePicker";
import LanguageSelector from "@/components/LanguageSelector";
import { useI18n } from "@/app/language-provider";
import { fpLabel, fpLang, fpText, settleFirstPaint } from "@/lib/i18n/first-paint";
import { NavLogo } from "@/components/NavLogo";
import { LegalLinks, SupportContact } from "@/components/PublicFooter";
import { LocaleLinks } from "@/components/LocaleLinks";
import { useScrolled } from "@/lib/use-scrolled";
import { useFunnelOnce } from "@/lib/use-funnel";
import { LANDING_FAQ } from "@/lib/faq";
import { LANDING_BOARD } from "@/lib/landing-board";
import { Icon, type IconName } from "@/components/Icon";
import { PLAN_CARDS, PRICE_USD } from "@/lib/plan";
import { DISCOUNT_PERCENT } from "@/lib/checkout";
import { launchPriceLabel } from "@/lib/launch-price";
import { landingYearly } from "@/lib/landing-yearly";
import { arrivedFromCheckout, urlWithoutUpgradedParam } from "@/lib/plan-refresh";
import { PAID_RETURN_HOME, paidReturnSignedOut } from "@/lib/paid-return-signed-out";
import { signInHref } from "@/lib/safe-path";

/**
 * The signed-in home is a different page that happens to share a URL. Loading
 * it here rather than importing it keeps the whole dashboard — heatmap,
 * progress ring, checkout links, gamification, the paged Supabase reads — out
 * of the bundle a signed-out visitor downloads, which is most of the traffic
 * this route gets. `ssr: false` because it renders nothing a crawler should
 * see and needs a session that only exists in the browser.
 */
const SignedInHome = dynamic(() => import("./signed-in-home"), { ssr: false });
type HomeView = typeof SignedInHome;
/**
 * The same chunk, asked for beside the session check rather than after it, and
 * the component itself once it has been evaluated.
 *
 * Why the component is kept and not only the download: `dynamic` is a lazy
 * boundary, and a lazy boundary suspends on its first render even when its
 * module is already in memory. React then shows the empty fallback and holds
 * what replaces it for about 300 ms, so that a fallback never flashes — which
 * here was 300 ms of an empty page after every answer, with nothing to wait
 * for. Rendered directly, the home is on screen in the commit that follows the
 * answer. A chunk that fails to arrive leaves `homeNow` empty, and the page
 * falls back to `SignedInHome`, which asks for it again and waits as it did.
 *
 * What the promise answers with is the home's own `readHome` — its five reads,
 * which stay written in that file beside the code that checks each of them —
 * so the session check can start them the moment the chunk is here instead of
 * when the home mounts. Null when the chunk did not arrive: nothing is read
 * early, and the home reads for itself.
 */
let homeNow: HomeView | null = null;
const loadHome = () =>
  import("./signed-in-home").then(
    (m) => { homeNow = m.default; return m.readHome; },
    () => { homeWarm = null; return null; },
  );
let homeWarm: ReturnType<typeof loadHome> | null = null;
const warmHome = () => (homeWarm ??= loadHome());
/**
 * A browser holding a token starts the signed-in home's downloads as this file
 * is evaluated, not when `readSession` runs.
 *
 * `readSession` runs from a mount effect, which is after React has hydrated
 * the whole marketing page — hidden, for this student — and on a cheap phone
 * that is seconds of an idle connection: measured with the CPU held four times
 * slower, the page's own scripts had all arrived by 4.4 s and these three were
 * not asked for until 6.2 s. Nothing they need is known any later than now.
 *
 * It asks for nothing `readSession` would not: the same three downloads, on
 * the same storage guess, and each is kept — `warmHome` in `homeWarm`,
 * `loadSupabase` in its own cache, the import in the module cache — so
 * `readSession` joins these rather than starting its own. One that fails is
 * forgotten by the same rules (`homeWarm` is cleared, and so is the cache in
 * lib/supabase-lazy.ts), and `readSession` asks again and answers for it as it
 * always did; the failure is swallowed here only because nobody is waiting on
 * it yet. No session is read and no request is sent to the auth server: that is
 * still `readSession`'s, once. A browser with no token starts none of it.
 */
if (typeof window !== "undefined" && authHint() === "in") {
  void warmHome();
  void loadSupabase().catch(() => {});
  void import("@/lib/home-reads").catch(() => {});
}

const TINT_BORDER = "color-mix(in srgb, var(--primary) 35%, transparent)";
const LINE = `1px solid ${S.border}`;
/**
 * The phone's own monospace for every `.mono` and `font-mono` on this page,
 * set once on the page's root so nothing under it reaches Geist Mono.
 *
 * Why: Chrome fetches a web font the moment it lays out a character the face
 * covers, anywhere in the tree, on screen or not. `/` lays out mono text at
 * first render (the preview's title bar on the first screen, then the How
 * numerals and the toolkit counts below it), so Geist Mono's latin file (23 KB,
 * fetched at the highest priority) shared Slow 4G's pipe with the scripts the
 * Start button waits for. `preload: false` in app/layout.tsx did not stop
 * that; it only stopped the head from asking earlier. A face the device
 * already has costs no bytes and cannot swap, so the text is drawn once.
 *
 * Every face here is fixed-pitch at about Geist Mono's 0.6em advance (Menlo
 * 0.602, SF Mono and Liberation Mono 0.6; Consolas is the narrow one at 0.55),
 * and every mono line on this page has its height set by a utility, so trading
 * Geist Mono for the device's face should move no box. Measured on macOS
 * Chrome only; Windows, Linux and Android are read off their font configs,
 * not seen on a device. Other pages keep Geist Mono: this overrides the token
 * only under this root.
 *
 * No "Courier New" (or "Courier"): Android's fonts.xml aliases both to
 * serif-monospace, which is Cutive Mono, a typewriter serif. Android has none
 * of the names before it, so it would stop there and draw every mono line on
 * this page in a typewriter face. Without it Android falls to the generic
 * `monospace`, Droid Sans Mono. Windows stops at Consolas, Linux at
 * Liberation Mono or the generic.
 *
 * Menlo leads because it is named: Apple devices resolve it straight away.
 * With `ui-monospace` first, first paint came a paired median 44 ms after
 * main's in the w33 pairs (10 pairs; the system alias is looked up at first
 * layout); with Menlo first, 4 ms (6 pairs, noise).
 * `ui-monospace` stays second for any Apple device without Menlo. The
 * rest serve Windows and Linux; Android matches none of them and takes the
 * generic `monospace`.
 * tests/landing-system-mono.test.ts.
 */
const SYSTEM_MONO = 'Menlo, ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace';

type TFn = (key: string, vars?: Record<string, string | number>) => string;

/** A section heading: one line, no kicker, no icon in a box. */
function SectionHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div>
      <h2 className="font-display text-[1.75rem] font-bold leading-[1.1] sm:text-[2.25rem]" style={{ color: S.text }}>
        {title}
      </h2>
      {children}
    </div>
  );
}

/**
 * The tutor's real whiteboard, playing a fixed sample (lib/landing-board.ts):
 * the same component /voice-tutor draws a reply on, so what the page shows is
 * what a student gets, and no model is asked for anything.
 *
 * Loaded when the box nears the screen, not with the page: the board's chunk
 * is not in the first load of `/` (tests/first-load-budget.test.ts), and on a
 * phone the box is below the first screen, so it starts drawing when the
 * reader gets there rather than finishing unseen. The box keeps the board's
 * size reserved before and after (the board is about 4:3 tall plus its
 * controls row), so nothing below it moves when it arrives.
 */
const TutorBoard = dynamic(() => import("@/components/TutorBoard"), { ssr: false });

function LandingBoard() {
  const [near, setNear] = useState(false);
  const box = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin: "200px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={box} data-landing-board="" className="mx-auto w-full max-w-[340px]" style={{ aspectRatio: "9 / 14" }}>
      {near && <TutorBoard raw={LANDING_BOARD} newest speech={null} />}
    </div>
  );
}

// No plan is sold on a trial (TRIAL_DAYS in lib/plan.ts is all zeros), so the
// cards carry no trial badge. tests/trial-length.test.ts holds this page to
// that table: reintroducing a trial means rebuilding the badge, not just
// raising a number.
/**
 * The launch discount, on the card that sells the plan it applies to. The
 * amount is lib/plan.ts's price through lib/checkout.ts's percent, swapped into
 * the translator's own label — never typed — and the whole line disappears when
 * the discount is switched off. The sentence is /upgrade's, so both pages quote
 * the offer in one voice.
 */
const firstMonthNote = (t: TFn, usd: number, label: string): string | null => {
  const first = launchPriceLabel(usd, label);
  return first ? t("upgrade.firstMonth", { first, percent: DISCOUNT_PERCENT }) : null;
};

const buildPlans = (t: TFn) => [
  {
    name: t("landing.pricing.freeName"),
    price: t("landing.pricing.priceFree"),
    period: t("landing.pricing.forever"),
    desc: t("landing.pricing.freeDesc"),
    // The first pack is built at Pro's size, so the Free column's per-pack
    // number is not the first thing a new account sees. Said under the price
    // rather than left for the reader to discover as a surprise on pack two.
    note: t("landing.pricing.freeFirstPack", { cards: PLAN_CARDS.pro }),
    yearly: null,
    href: signupPath(),
    features: [
      t("landing.pricing.freeF1"),
      t("landing.pricing.freeF2"),
      t("landing.pricing.freeF3"),
      t("landing.pricing.freeF4"),
      t("landing.pricing.freeF5"),
      t("landing.pricing.freeF6"),
      t("landing.pricing.freeF7"),
      t("landing.pricing.freeF8"),
    ],
    cta: t("landing.pricing.freeCta"),
    highlight: false,
  },
  {
    // Signup first — upgrades happen in-app so the purchase is tied to the
    // account and the webhook can set the plan automatically. The account is
    // made on the way to /upgrade, though, not dropped at onboarding: whoever
    // pressed "Get Pro" came to buy, and the redirect is what remembers it.
    name: t("landing.pricing.proName"),
    price: t("landing.pricing.pricePro"),
    period: t("landing.pricing.perMonth"),
    desc: t("landing.pricing.proDesc"),
    note: firstMonthNote(t, PRICE_USD.pro, t("landing.pricing.pricePro")),
    // The year, under the month — lib/landing-yearly.ts. Null, and nothing is
    // drawn, until a yearly checkout exists to back the sentence up.
    yearly: landingYearly(t("landing.pricing.pricePro")),
    // `billing=monthly` because the month is what this card quotes: a link
    // that names no period opens /upgrade on the year (lib/checkout.ts
    // `openingBilling`), and a reader who pressed "Get Pro" under the monthly
    // price met a card billed once for the whole year, about seven and a half
    // times as much. The year has its own link, the line under the price.
    // tests/billing-through-signup.test.ts.
    href: signupPath("/upgrade?plan=pro&billing=monthly"),
    features: [
      t("landing.pricing.proF1"),
      t("landing.pricing.proF2"),
      t("landing.pricing.proF3"),
      t("landing.pricing.proF4"),
      t("landing.pricing.proF5"),
      t("landing.pricing.proF6"),
    ],
    cta: t("landing.pricing.proCta"),
    highlight: true,
  },
  {
    name: t("landing.pricing.maxName"),
    price: t("landing.pricing.priceMax"),
    period: t("landing.pricing.perMonth"),
    desc: t("landing.pricing.maxDesc"),
    note: null,
    yearly: null,
    // The month, for the same reason as Pro's — and this card has no yearly
    // line at all, so without it a Max buyer landed on a year never quoted.
    href: signupPath("/upgrade?plan=max&billing=monthly"),
    features: [
      t("landing.pricing.maxF1"),
      t("landing.pricing.maxF2"),
      t("landing.pricing.maxF3"),
      t("landing.pricing.maxF4"),
      t("landing.pricing.maxF5"),
      t("landing.pricing.maxF6"),
      t("landing.pricing.maxF7"),
    ],
    cta: t("landing.pricing.maxCta"),
    highlight: false,
  },
];

const buildFaqs = (t: TFn) => LANDING_FAQ.map((f) => ({ q: t(f.qKey), a: t(f.aKey) }));

export default function Home() {
  const { t, locale, ready } = useI18n();
  // The words app/page.tsx's first-paint script wrote go back to English if
  // the page settles in English after all: the reader's dictionary never
  // arrived. See settleFirstPaint.
  useEffect(() => {
    if (ready) settleFirstPaint(locale);
  }, [ready, locale]);
  const plans = buildPlans(t);
  const faqs = buildFaqs(t);
  const howSteps = [
    { title: t("landing.how.step1Title"), desc: t("landing.how.step1Desc") },
    { title: t("landing.how.step2Title"), desc: t("landing.how.step2Desc") },
    { title: t("landing.how.step3Title"), desc: t("landing.how.step3Desc") },
  ];
  const tools: { icon: IconName; title: string; desc: string }[] = [
    { icon: "chat", title: t("landing.toolkit.tutorTitle"), desc: t("landing.toolkit.tutorDesc") },
    { icon: "calendar", title: t("landing.toolkit.reviewTitle"), desc: t("landing.toolkit.reviewDesc") },
    { icon: "quiz", title: t("landing.toolkit.quizTitle"), desc: t("landing.toolkit.quizDesc") },
    { icon: "camera", title: t("landing.toolkit.solverTitle"), desc: t("landing.toolkit.solverDesc") },
    { icon: "headphones", title: t("landing.toolkit.audioTitle"), desc: t("landing.toolkit.audioDesc") },
    { icon: "target", title: t("landing.toolkit.weakspotsTitle"), desc: t("landing.toolkit.weakspotsDesc") },
  ];
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [user, setUser] = useState<{ id: string; email: string | null; createdAt: string | null } | null>(null);
  /**
   * "We couldn't tell." A third answer, and the only one this page was missing.
   *
   * It is deliberately not a value of `loggedIn`. Everything downstream reads
   * that as a settled verdict — `authAttrFor`, the funnel denominator, which
   * page renders — and an outage is the absence of a verdict. Folding it into
   * `false` is exactly the defect: see `readSession`.
   */
  const [outage, setOutage] = useState(false);
  // Whether a session check has already put the signed-in home on screen.
  const homeUp = useRef(false);
  // The home's own component when its chunk was here before the answer; see `warmHome`.
  const [Home, setHome] = useState((): HomeView | null => null);
  const router = useRouter();
  // Opened from the home-screen icon rather than in a tab — see lib/standalone.
  // Read through the store so the server and the first client render agree
  // ("tab"), and the installed app's answer arrives as a re-render rather than
  // as a hydration mismatch.
  const standalone = useSyncExternalStore(subscribeStandalone, isStandalone, standaloneOnServer);
  const scrolled = useScrolled();
  // The denominator for everything downstream, and only for the visitors it is
  // a denominator of: `loggedIn === false` is this page rendering as the
  // marketing page rather than as the signed-in home below. A returning
  // student's visit is not a landing, and counting it as one deflates every
  // rate measured against it. Null — auth not yet settled — is not false.
  //
  // First-party only. `page_view` has no Meta name; the pixel reports its own
  // PageView from the head script, on its own list of routes.
  useFunnelOnce("page_view", loggedIn === false, { locale });

  // The installed app, and nobody signed in: go to sign-in. The manifest opens
  // the icon at this address, and an iPhone's home-screen app starts with empty
  // storage, so the first launch after Add to Home Screen always arrives here
  // signed out — a student who has an account, looking at "Start free".
  //
  // Declared after the page view above on purpose. Effects run in source order,
  // and that event reads the launch tag off the address this replaces.
  //
  // `replace`, so Back from the sign-in page leaves the app rather than
  // returning to a page whose only act is to send them forward again.
  useEffect(() => {
    if (launchesToSignIn(loggedIn, standalone)) router.replace(loginPath());
  }, [loggedIn, standalone, router]);

  /**
   * Sent here by Lemon Squeezy's confirmation button, `/?upgraded=1`, in a
   * browser where nobody turns out to be signed in — see lib/paid-return-signed-out.ts.
   *
   * Read once, in the initializer, because the effect below takes the
   * parameter out of the address. On the server there is no address and the
   * answer is false; the client's may differ, and nothing is drawn from it
   * until the session check has answered, which is after hydration.
   */
  const [fromCheckout] = useState(() => typeof window !== "undefined" && arrivedFromCheckout(window.location.search));
  const paidReturn = paidReturnSignedOut(fromCheckout, loggedIn, outage);
  // Taken out once the strip is up, so a reload is an ordinary visit. Not
  // before: while the check is running the visitor may be the buyer, signed
  // in, and app/signed-in-home.tsx reads this parameter when it mounts.
  //
  // Declared after the page view and the installed app's redirect, which both
  // read the address as it arrived.
  useEffect(() => {
    if (!paidReturn) return;
    try {
      const once = urlWithoutUpgradedParam(window.location.href);
      if (once) window.history.replaceState(window.history.state, "", once);
    } catch {}
  }, [paidReturn]);

  /**
   * Is anyone signed in — and if we can't find out, say so rather than guess.
   *
   * supabase-js does not throw for a dropped connection here. `getUser()`
   * answers `{ data: { user: null }, error }`, and the old code read only
   * `data`, so every failure of the network arrived looking exactly like a
   * visitor with no account. That is the single worst way for this particular
   * read to be wrong, because this URL is two pages: a returning student on a
   * train, in a lift, on school wifi, got the sales pitch for the product they
   * already pay for, complete with its sign-up buttons.
   *
   * It also quietly spoiled the numbers the advertising is judged on.
   * `useFunnelOnce("page_view", loggedIn === false)` is the landing-page
   * denominator, and `false` is what an outage wrote — so returning students
   * were being counted as fresh landings, deflating every rate measured
   * against them.
   *
   * `AuthSessionMissingError` is not an outage; it is the answer "nobody",
   * which is what `isSessionOutage` exists to tell apart, and it is the
   * ordinary case on this page. So the divergence is narrow: a real outage
   * *and* a token in this browser saying somebody was signed in here. A
   * first-time visitor whose request to the auth server failed still gets the
   * marketing page, which is the right page for them and the one this site is
   * bought traffic for.
   */
  const readSession = useCallback(async () => {
    setOutage(false);
    // A browser holding no token has no session for `getUser()` to find, and
    // asking cost this page the 58 KB auth chunk plus a round trip before the
    // `page_view` above could count the visit. So a visitor lib/auth-hint
    // reads as "out" is settled from storage, with no network — the same call
    // app/loading-wrapper.tsx and app/try/page.tsx make. Not while the address
    // is finishing a sign-in: its token is on the way and not in storage yet.
    //
    // The one reader this gets wrong is a browser whose storage refuses writes,
    // where supabase-js keeps the session in memory and no key appears. A
    // student there who taps the logo back to this page gets the marketing
    // copy, and its sign-in links reach /auth, which finds that session and
    // sends them on — a detour, where the shell's version of the same guess
    // was a loop (see its gate in app/loading-wrapper.tsx).
    const finishingSignIn = addressCarriesSignIn();
    if (authHint() === "out" && !finishingSignIn) {
      setLoggedIn(false);
      return;
    }
    try {
      // A browser holding a token is, nearly always, a student about to see the
      // signed-in home, and that home was three waits in a row: this check,
      // then its chunk, then its five reads. None of the last two needs the
      // first one's answer to start — the chunk needs nothing, and the reads
      // need the id the stored session already holds — so the chunk leaves now,
      // the reads leave as soon as it is here (they are written in it), and
      // the home takes what was read when it mounts (lib/home-reads.ts). The
      // check is still what decides which page renders; a token the server
      // refuses still ends below, and what was read for it is never shown.
      //
      // Only for the first look. A re-read while the home is up (another tab
      // wrote the token) mounts nothing, so there is nobody to take the reads.
      //
      // Both imports are allowed to fail: without them this is the check it
      // was, and the home fetches its own chunk and reads for itself.
      const early = authHint() === "in" && !homeUp.current;
      const warm = early ? warmHome() : null;
      const [supabase, home] = await Promise.all([
        loadSupabase(),
        early ? import("@/lib/home-reads").then((m) => m, () => null) : null,
      ]);
      // Either the client itself, or the same question asked through
      // `startHomeSession`, which starts the reads beside it and shares the
      // answer with the shell — see lib/home-reads.ts.
      const session = home && warm ? home.startHomeSession(supabase, warm) : supabase;
      const { data, error } = await session.auth.getUser();
      if (!data.user) {
        if (isSessionOutage(error) && authHint() === "in") {
          console.error("[home] session check failed:", error);
          setOutage(true);
          return;
        }
        setLoggedIn(false);
        return;
      }
      // Somebody is signed in, so the home is what renders next and its chunk
      // is the only thing left to wait for. Waiting here costs what the lazy
      // boundary would have waited, less its fallback (see `warmHome`); a re-read
      // while the home is up changes nothing, or the home would mount again.
      if (warm) {
        await warm;
        const view = homeNow;
        if (view) setHome(() => view);
      }
      homeUp.current = true;
      setUser({ id: data.user.id, email: data.user.email ?? null, createdAt: data.user.created_at });
      setLoggedIn(true);
    } catch (error) {
      // The other channel. supabase-js returns its own errors, but the module
      // has to arrive over the network first and `loadSupabase` can reject —
      // the same event to the person looking at the page, so the same answer.
      console.error("[home] session check failed:", error);
      if (authHint() === "in") {
        setOutage(true);
        return;
      }
      setLoggedIn(false);
    }
  }, []);

  useEffect(() => {
    // Dev-only design preview: /?mockhome renders the logged-in home with sample
    // data so the layout can be inspected without auth (stripped from prod builds).
    // signed-in-home.tsx reads the same flag and seeds itself, so the id here is
    // never dereferenced.
    if (process.env.NODE_ENV === "development" && new URLSearchParams(window.location.search).has("mockhome")) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- dev-only preview seed, stripped from prod builds
      setUser({ id: "mock", email: null, createdAt: null });
      setLoggedIn(true);
      return;
    }
    // Awaited, not statically imported. This is the page a first-time visitor
    // from search or an ad lands on, and it used to spend 60 KB over the wire
    // on an auth SDK before it could become interactive — to establish that
    // the visitor has no account.
    //
    // One question only: is anyone signed in? Their packs, streak and plan are
    // signed-in-home.tsx's business, and answering this fast is what lets that
    // chunk start downloading.
    void readSession();
    // A visitor settled from storage never created the client, so nothing is
    // listening for a sign-in in another tab. `storage` fires here when that
    // tab writes the token — the same write the hint reads — and from then on
    // this page does want the real session. app/loading-wrapper.tsx, which
    // draws the chrome around this page, re-reads on the same event, and the
    // two would otherwise disagree about who is here.
    return subscribeAuthHint(() => {
      if (authHint() === "in") void readSession();
    });
  }, [readSession]);

  // Tell the pre-hydration hint in app/layout.tsx what turned out to be true.
  // It guesses from a token in localStorage, which can be expired, revoked, or
  // (after the sign-out button in signed-in-home.tsx) gone. One effect covers
  // every way `loggedIn` settles, so the guess can never outlive the answer.
  //
  // It also covers the state before `loggedIn` settles, and that is not the
  // same as leaving the attribute alone. This page is reached by client-side
  // navigation as often as by a document load — the logo in every signed-in
  // header is a <Link href="/"> — and on those there is no second run of the
  // script, so whatever the attribute says is the answer to a question asked in
  // some earlier document. Sign in at /auth and that answer is "out". See
  // authAttrFor: unknown re-asks the storage rather than inheriting.
  useEffect(() => {
    document.documentElement.setAttribute("data-auth", authAttrFor(loggedIn));
  }, [loggedIn]);

  // No `return null` while auth is unknown. `loggedIn` starts null and only the
  // effect above resolves it, so on the server it is ALWAYS null — this page
  // shipped an empty <body> to every crawler and to every first-time visitor,
  // while page.tsx next door advertised FAQPage and SoftwareApplication markup
  // describing copy that wasn't in the HTML at all.
  //
  // Unknown now renders the marketing page. That's the right answer for a
  // crawler and for a visitor who turns out to be signed out; a visitor who
  // turns out to be signed in never sees it, because the data-auth hint keeps
  // it hidden until this component knows which page it's showing.

  /**
   * Nothing is known, and the page cannot honestly draw either of its two
   * faces. The marketing page would be a lie to the person holding the token,
   * and the signed-in home has no data to draw. So: the header they already
   * recognise, the banner that says the read failed, and a button.
   *
   * `data-auth` is left alone here. `authAttrFor(null)` re-asks storage and
   * answers "in", which is what keeps the marketing page hidden — this screen
   * renders in its place rather than on top of it.
   */
  if (outage) {
    return (
      <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
        <div className="mx-auto flex max-w-md flex-col items-center px-6 pt-24 text-center">
          <NavLogo size={40} eager />
          <span className="font-display mt-3 text-lg font-bold" style={{ color: S.text }}>
            Stydra
          </span>
          <div className="w-full">
            <LoadFailed onRetry={() => void readSession()} />
          </div>
        </div>
      </div>
    );
  }

  if (loggedIn && user) {
    return Home
      ? <Home userId={user.id} userEmail={user.email} accountCreated={user.createdAt} />
      : <SignedInHome userId={user.id} userEmail={user.email} accountCreated={user.createdAt} />;
  }

  // The installed app never draws the marketing page: by here it is either
  // still asking who is signed in, or has found nobody and is on its way to
  // /auth (the effect above). An empty frame in the page's own colour is what
  // the stylesheet already leaves a signed-in student looking at while their
  // session loads, and what the rule below left this one looking at before
  // hydration — so nothing changes on screen when React takes over.
  if (standalone) {
    return <div className="min-h-screen" style={{ background: S.bg }} aria-busy="true" />;
  }

  // data-anon-home is what globals.css hides while the auth hint says a
  // returning user is signed in. It stays in the HTML either way, which is the
  // whole point: crawlers read the DOM, not the stylesheet.
  //
  // Every word of the bar and the hero carries an fp mark, so the script
  // app/page.tsx inlines can write the reader's language into them before
  // hydration (lib/i18n/first-paint.ts). `lang` the same way: the script sets
  // the reader's here, and React writes the page's once ready.
  return (
    <div
      data-anon-home
      className="min-h-screen font-sans overflow-x-clip"
      style={{ background: S.bg, color: S.text, "--font-mono": SYSTEM_MONO } as CSSProperties}
      lang={ready ? locale : undefined}
      {...fpLang()}
    >
      {/* Before React is awake, the stylesheet is the only thing that can keep
          this page unpainted in the installed app — see the constant. `href`
          and `precedence` have React lift it into <head>, so the markup of
          this <div> is what it was. */}
      <style href="standalone-signed-out-hold" precedence="default">
        {STANDALONE_SIGNED_OUT_HOLD_CSS}
      </style>
      {/* Someone who just paid, in a browser that is not signed in to the
          account the plan went onto (lib/paid-return-signed-out.ts).

          Laid over the header rather than put in the flow. It arrives after
          the session check, which is after first paint, and anything in the
          flow would push the hero down under the reader's thumb — at 320x568
          the hero's two buttons end 24px above the fold, so there is no room
          to push into. Over the header it moves nothing: the bar is 56px, the
          hero's own top padding is 48px more, and the one link a person who
          paid needs from that bar is in the strip. `absolute`, not `fixed`,
          so it scrolls away with the top of the page and the sticky bar is
          back for the rest of it. */}
      {paidReturn && (
        <div
          role="status"
          data-paid-return
          className="safe-top absolute inset-x-0 top-0 z-[60]"
          style={{ background: S.surface, borderBottom: `1px solid ${S.border}`, color: S.text }}
        >
          <div className="mx-auto flex min-h-14 max-w-6xl items-center gap-3 px-4 py-1.5 sm:min-h-16 sm:px-6">
            <p className="min-w-0 flex-1 text-[13px] leading-snug sm:text-sm">{t("home.paidSignedOut")}</p>
            <Link
              href={signInHref(PAID_RETURN_HOME)}
              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center whitespace-nowrap px-2 text-sm font-semibold underline underline-offset-4"
              style={{ color: S.primary }}
            >
              {t("landing.nav.login")}
            </Link>
          </div>
        </div>
      )}
      <nav
        className="sticky top-0 z-50 safe-top"
        style={{
          background: scrolled ? "color-mix(in srgb, var(--bg) 88%, transparent)" : S.bg,
          borderBottom: `1px solid ${scrolled ? S.border : "transparent"}`,
          backdropFilter: scrolled ? "blur(12px)" : undefined,
          WebkitBackdropFilter: scrolled ? "blur(12px)" : undefined,
          transition: "background-color var(--dur-base) var(--ease-out), border-color var(--dur-base) var(--ease-out)",
        }}
      >
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-2 px-4 sm:h-16 sm:gap-3 sm:px-6">
          {/* 30px tall: the mark and the wordmark's line. The tall hit area
              makes that 54 inside the 56px bar, and the box doesn't move.

              The wordmark is the one thing in this row that gives way. The
              language picker, the login link and the demo button never wrap
              or shrink, and in Spanish they are 12px wider than a 360px
              phone has left beside "Stydra" (52px at 320; French, Japanese,
              Sinhala and German run out below 360 too), which pushed the
              demo button off the right edge. So the link may shrink, down to
              the mark, and the inner row wraps: the moment it is a pixel
              narrower than mark + gap + word, the word drops to a second
              line that the 30px `overflow-hidden` box does not show. All or
              nothing, never half a word, and no script measures anything, so
              it is right on the first frame whichever language the
              first-paint script wrote. The clip is on the inner span, not
              the link: the link's `::after` is its 54px hit area. The word
              stays in the markup, so the link is still named Stydra.

              The word's box is 58px whichever font draws it. The row wraps
              on that box's width, and "Stydra" is 52.7px in the fallback
              font and 57.3 in Bricolage: left to its own width the word fit
              a French 360px bar by 0.7px, painted, and vanished 4.6px wider
              when the font landed (Portuguese at 320 and Spanish at 384
              too). Reserved, the answer is the same on the first frame and
              the last. 58 and not more: Spanish at 390 has 2px to spare. */}
          <Link href="/" className="relative tap tap-tall flex min-w-[30px] shrink items-center">
            <span className="flex h-[30px] min-w-0 flex-wrap content-start items-center gap-x-2 overflow-hidden">
              <NavLogo size={30} eager />
              <span className="min-w-[58px] whitespace-nowrap font-display text-lg font-bold" style={{ color: S.text }}>
                Stydra
              </span>
            </span>
          </Link>
          <div className="ml-6 hidden items-center gap-6 text-sm font-medium lg:flex" style={{ color: S.muted }}>
            <a href="#how" className="relative tap transition-colors hover:opacity-80" {...fpText("landing.nav.howItWorks")}>
              {t("landing.nav.howItWorks")}
            </a>
            <a href="#toolkit" className="relative tap transition-colors hover:opacity-80" {...fpText("landing.nav.toolkit")}>
              {t("landing.nav.toolkit")}
            </a>
            <a href="#pricing" className="relative tap transition-colors hover:opacity-80" {...fpText("landing.nav.pricing")}>
              {t("landing.nav.pricing")}
            </a>
            <a href="#faq" className="relative tap transition-colors hover:opacity-80" {...fpText("landing.nav.faq")}>
              {t("landing.nav.faq")}
            </a>
          </div>
          {/* The phone gets the three things a stranger needs from a header: the
              name, the demo, and the way back in for an account that already
              exists. The theme picker is a preference nobody arrives to set, so
              it waits for a screen with room; signup is one tap into the demo. */}
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <LanguageSelector firstPaint />
            <div className="hidden sm:block">
              <ThemePicker />
            </div>
            <Link
              href={loginPath()}
              className="relative tap whitespace-nowrap px-2 py-2 text-sm font-medium sm:px-3"
              style={{ color: S.text }}
              {...fpText("landing.nav.login")}
            >
              {t("landing.nav.login")}
            </Link>
            <Link
              href={signupPath()}
              className="relative tap hidden whitespace-nowrap px-3 py-2 text-sm font-medium md:block"
              style={{ color: S.text }}
              {...fpText("landing.nav.getStarted")}
            >
              {t("landing.nav.getStarted")}
            </Link>
            {/* The demo, and the one filled button in the header. `py-2`
                alone drew it 35px tall — `.btn-glow`'s own line-height
                undercuts the one `text-sm` brings — so the floor is stated
                rather than hoped for; the bar is 56px and has the room. */}
            <Link href="/try" className="btn-glow inline-flex min-h-11 items-center whitespace-nowrap px-3 py-2 text-sm sm:px-4" {...fpText("landing.nav.tryShort")}>
              {t("landing.nav.tryShort")}
            </Link>
          </div>
        </div>
      </nav>

      <main id="main" tabIndex={-1}>
        {/* One headline, one button. The button is the demo: a stranger from a
            video sees the product work on their own notes before anyone asks
            for an email (tests/demo-reachable.test.ts). Signup is one tap
            further on, at the end of the demo, and in the header's Log in. */}
        <section aria-label={t("landing.hero.titleLine1")} {...fpLabel("landing.hero.titleLine1")} className="mx-auto max-w-6xl px-6 pb-14 pt-8 sm:pb-20 sm:pt-16">
          <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-10">
            <div className="lg:col-span-7">
              <h1
                className="font-display text-[2.25rem] font-bold leading-[1.06] sm:text-5xl lg:text-[3.25rem]"
                style={{ color: S.text }}
              >
                {/* Each part in its own span, so the first-paint script can
                    write each one: it replaces an element's whole text. */}
                <span {...fpText("landing.hero.titleLine1")}>{t("landing.hero.titleLine1")}</span>
                <br />
                <span {...fpText("landing.hero.titleStart")}>{t("landing.hero.titleStart")}</span>
                <span {...fpText("landing.hero.titleHighlight")}>{t("landing.hero.titleHighlight")}</span>
              </h1>
              <p className="mt-5 max-w-[var(--measure)] text-lg leading-relaxed" style={{ color: S.prose }} {...fpText("landing.hero.subtitle")}>
                {t("landing.hero.subtitle")}
              </p>
              <p className="mt-3 max-w-[var(--measure)] text-base font-medium leading-relaxed" style={{ color: S.text }} {...fpText("landing.hero.edge")}>
                {t("landing.hero.edge")}
              </p>
              <div className="mt-7">
                <Link
                  href="/try"
                  className="btn-glow inline-flex min-h-12 w-full items-center justify-center gap-2 px-6 py-3 text-base sm:w-auto"
                >
                  <span {...fpText("landing.hero.ctaSecondary")}>{t("landing.hero.ctaSecondary")}</span>
                  <Icon name="arrowRight" aria-hidden size={16} weight={2.25} />
                </Link>
              </div>
              <p className="mt-3 text-sm" style={{ color: S.muted }} {...fpText("landing.hero.reassurance")}>
                {t("landing.hero.reassurance")}
              </p>
              {/* The proof, said plainly: the method, not a review. Stydra is
                  new and quotes nobody it cannot name. */}
              <p className="mt-6 flex items-center gap-2 text-sm" style={{ color: S.prose }}>
                <Icon name="check" aria-hidden size={15} weight={2.25} color="var(--primary)" className="shrink-0" />
                <span {...fpText("growth.proof.attributionSub")}>{t("growth.proof.attributionSub")}</span>
              </p>
              {/* The quiet road, for the visitor who won't paste anything until
                  they've seen what comes back. A text link, not a second
                  button. See app/example/page.tsx. */}
              <p className="mt-1 text-sm">
                <Link href="/example" className="inline-flex min-h-11 items-center underline underline-offset-4" style={{ color: S.muted }} {...fpText("example.heroLink")}>
                  {t("example.heroLink")}
                </Link>
              </p>
            </div>
            <figure className="lg:col-span-5">
              <LandingBoard />
              <figcaption className="mx-auto mt-3 max-w-[340px] text-center text-sm" style={{ color: S.muted }} {...fpText("landing.demo.caption")}>
                {t("landing.demo.caption")}
              </figcaption>
            </figure>
          </div>
        </section>

        {/* `id="how"` for the header's and the footer's links. Three steps,
            in plain words. */}
        <section id="how" aria-label={t("landing.how.eyebrow")} className="mx-auto max-w-6xl scroll-mt-20 px-6 py-14 sm:py-20" style={{ borderTop: LINE }}>
          <SectionHead title={t("landing.how.eyebrow")} />
          <ol className="mt-8 grid gap-8 sm:grid-cols-3">
            {howSteps.map((step, i) => (
              <li key={step.title}>
                <span className="font-display text-sm font-bold tnum" style={{ color: S.primary }}>
                  {i + 1}
                </span>
                <h3 className="mt-1 text-lg font-semibold" style={{ color: S.text }}>
                  {step.title}
                </h3>
                <p className="mt-2 max-w-[var(--measure)] text-[15px] leading-relaxed" style={{ color: S.prose }}>
                  {step.desc}
                </p>
              </li>
            ))}
          </ol>
        </section>

        <section
          id="toolkit"
          aria-label={t("landing.toolkit.eyebrow")}
          className="mx-auto max-w-6xl scroll-mt-20 px-6 py-14 sm:py-20"
          style={{ borderTop: LINE }}
        >
          <SectionHead title={t("landing.toolkit.eyebrow")} />
          <ul className="mt-8 grid gap-x-12 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">
            {tools.map((tool) => (
              <li key={tool.icon}>
                <h3 className="flex items-center gap-2 text-base font-semibold" style={{ color: S.text }}>
                  <Icon name={tool.icon} aria-hidden size={17} color="var(--primary)" />
                  {tool.title}
                </h3>
                <p className="mt-2 text-[15px] leading-relaxed" style={{ color: S.prose }}>
                  {tool.desc}
                </p>
              </li>
            ))}
          </ul>
        </section>

        <section
          id="pricing"
          aria-label={t("landing.pricing.eyebrow")}
          className="mx-auto max-w-6xl scroll-mt-20 px-6 py-14 sm:py-20"
          style={{ borderTop: LINE }}
        >
          <SectionHead title={t("landing.pricing.title")} />
          <div className="mt-8 grid items-start gap-6 lg:grid-cols-3 lg:gap-8">
            {plans.map((p) => (
              <div
                key={p.name}
                className="rounded-[var(--r-panel)] p-6 sm:p-7"
                style={{ border: `1px solid ${p.highlight ? TINT_BORDER : S.border}`, background: p.highlight ? S.surface : "transparent" }}
              >
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="text-lg font-semibold" style={{ color: S.text }}>
                    {p.name}
                  </h3>
                  {p.highlight && (
                    <span className="label" style={{ color: S.primary }}>
                      {t("landing.pricing.mostPopular")}
                    </span>
                  )}
                </div>
                <p className="mt-4 flex items-baseline gap-1.5">
                  <span className="font-display tnum text-4xl font-bold" style={{ color: S.text }}>
                    {p.price}
                  </span>
                  <span className="text-sm" style={{ color: S.muted }}>
                    {p.period}
                  </span>
                </p>
                {/* A link, not a second button: the card's one button is the
                    month it quotes, and this line is the door to the year —
                    the button names `billing=monthly`, so without this the
                    year would be offered here and opened nowhere. `tap
                    tap-tall` makes it 44px for a thumb without moving anything
                    on the card. */}
                {p.yearly && (
                  <Link href={signupPath("/upgrade?plan=pro&billing=yearly")} className="tnum relative tap tap-tall mt-1.5 block w-fit text-sm underline underline-offset-4" style={{ color: S.prose }}>
                    {t("common.orYearly", { price: p.yearly.price, percent: p.yearly.percent })}
                  </Link>
                )}
                {p.note && (
                  <p className="tnum mt-1.5 text-xs font-medium" style={{ color: S.primary }}>
                    {p.note}
                  </p>
                )}
                <p className="mt-3 text-sm leading-relaxed sm:min-h-[4.5rem]" style={{ color: S.prose }}>
                  {p.desc}
                </p>
                {/* `min-h-11` is the 44px floor every control on this page keeps. */}
                <Link
                  href={p.href}
                  className={`${p.highlight ? "btn-glow" : "btn-ghost"} mt-6 flex min-h-11 items-center justify-center px-4 py-2.5 text-sm`}
                >
                  {p.cta}
                </Link>
                <ul className="mt-6 space-y-2.5 text-sm" style={{ color: S.text }}>
                  {p.features.map((f) => (
                    <li key={f} className="flex gap-2.5">
                      <Icon name="check" aria-hidden size={15} weight={2.25} color="var(--primary)" className="mt-0.5 shrink-0" />
                      {f}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {/* The cards sell "Unlimited"; this is the line that says what bounds
              it, linked to the paragraph in /terms that does. Same line, same
              key, same 44px row as /upgrade's —
              tests/unlimited-discloses-fair-use.test.ts. */}
          <p className="mt-4">
            <Link
              href="/terms#fair-use"
              prefetch={false}
              className="inline-flex min-h-11 items-center text-xs underline underline-offset-4"
              style={{ color: S.muted }}
            >
              {t("upgrade.fairUseNote")}
            </Link>
          </p>
          <p className="mt-6 flex max-w-[var(--measure)] items-start gap-2.5 text-sm leading-relaxed" style={{ color: S.muted }}>
            <Icon name="shield" aria-hidden size={16} className="mt-0.5 shrink-0" color="var(--primary)" />
            <span>
              <span className="font-semibold" style={{ color: S.text }}>
                {t("landing.pricing.riskTitle")}
              </span>{" "}
              {t("landing.pricing.riskBody")}{" "}
              {/* The channel the refund line names, at the moment of the
                  decision: a signed-out reader cannot reach /upgrade's copy of
                  it without first making an account. */}
              <SupportContact t={t} />
            </span>
          </p>
        </section>

        <section
          id="faq"
          aria-label={t("landing.faq.eyebrow")}
          className="mx-auto max-w-6xl scroll-mt-20 px-6 py-14 sm:py-20"
          style={{ borderTop: LINE }}
        >
          <div className="grid gap-10 lg:grid-cols-12 lg:gap-12">
            <div className="lg:col-span-4">
              <SectionHead title={t("landing.faq.title")}>
                <p className="mt-4 max-w-[24em] text-sm leading-relaxed" style={{ color: S.muted }}>
                  {t("landing.faq.askPrefix")}{" "}
                  <Link href="/feedback" prefetch={false} className="font-medium underline underline-offset-4" style={{ color: S.text }}>
                    {t("landing.faq.askLink")}
                  </Link>{" "}
                  {t("landing.faq.askSuffix")}
                </p>
              </SectionHead>
            </div>
            <dl className="rows lg:col-span-8" style={{ borderTop: LINE, borderBottom: LINE }}>
              {faqs.map((f) => (
                <div key={f.q} className="grid gap-2 py-6 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-8">
                  <dt className="text-base font-semibold" style={{ color: S.text }}>
                    {f.q}
                  </dt>
                  <dd className="text-[15px] leading-relaxed" style={{ color: S.prose }}>
                    {f.a}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* The last button is the first one again. */}
        <section className="mx-auto max-w-6xl px-6 py-16 sm:py-24" style={{ borderTop: LINE }}>
          <div className="max-w-2xl">
            <h2 className="font-display text-[2rem] font-bold leading-[1.08] sm:text-[2.75rem]" style={{ color: S.text }}>
              {t("landing.finalCta.titleLine1")} {t("landing.finalCta.titleHighlight")}
            </h2>
            <p className="mt-4 max-w-[var(--measure)] text-lg leading-relaxed" style={{ color: S.prose }}>
              {t("landing.finalCta.subtitle")}
            </p>
            <Link
              href="/try"
              className="btn-glow mt-7 inline-flex min-h-12 w-full items-center justify-center gap-2 px-6 py-3 text-base sm:w-auto"
            >
              {t("landing.hero.ctaSecondary")}
              <Icon name="arrowRight" aria-hidden size={16} weight={2.25} />
            </Link>
          </div>
        </section>
      </main>


      <footer className="mx-auto max-w-6xl px-6 pb-10 pt-14" style={{ borderTop: LINE }}>
        <div className="grid gap-10 md:grid-cols-12">
          <div className="md:col-span-4">
            <div className="flex items-center gap-2">
              <NavLogo size={26} />
              <span className="font-display text-lg font-bold" style={{ color: S.text }}>
                Stydra
              </span>
            </div>
            <p className="mt-3 max-w-[25em] text-sm leading-relaxed" style={{ color: S.muted }}>
              {t("landing.footer.tagline")}
            </p>
          </div>
          {/* min-h-11 on every link in these lists, and no gap between the
              rows to pay for it.

              A bare inline <a> at text-sm is a 17px-tall box. That is under
              the 24x24 CSS pixels WCAG 2.2 asks of a pointer target (2.5.8,
              and the inline-in-a-sentence exception does not cover a link
              that is a row of its own in a nav list), and on a phone it is a
              row you hit by aiming. 44px is the AAA size (2.5.5) and what
              both phone platforms ask for; min-h-11 is how the rest of the
              app spells it. The rows have to be 44px apart as well as 44px
              tall — a target that overlaps its neighbour is aimed at just as
              carefully as a small one — so the list's own gap goes to zero
              and the padding is the whole rhythm.

              Three columns rather than two: at ten rows the product list ran
              longer than the brand block beside it, which left the left half
              of the footer empty on a wide screen. The guides were already a
              group of their own. */}
          <div
            className={`md:col-span-8 grid gap-10 ${locale === "en" ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}
          >
          <nav aria-label={t("landing.footer.product")}>
            <p className="label">{t("landing.footer.product")}</p>
            <ul className="mt-3 text-sm" style={{ color: S.prose }}>
              <li>
                <Link href="/try" className="inline-flex min-h-11 min-w-11 items-center hover:underline">
                  {t("landing.nav.tryFree")}
                </Link>
              </li>
              <li>
                <a href="#how" className="inline-flex min-h-11 min-w-11 items-center hover:underline">
                  {t("landing.nav.howItWorks")}
                </a>
              </li>
              <li>
                <a href="#toolkit" className="inline-flex min-h-11 min-w-11 items-center hover:underline">
                  {t("landing.nav.toolkit")}
                </a>
              </li>
              <li>
                <a href="#pricing" className="inline-flex min-h-11 min-w-11 items-center hover:underline">
                  {t("landing.nav.pricing")}
                </a>
              </li>
              <li>
                <a href="#faq" className="inline-flex min-h-11 min-w-11 items-center hover:underline">
                  {t("landing.nav.faq")}
                </a>
              </li>
              <li>
                <Link href="/feedback" prefetch={false} className="inline-flex min-h-11 min-w-11 items-center hover:underline">
                  {t("landing.footer.feedback")}
                </Link>
              </li>
            </ul>
          </nav>
          {/* Guides target English search intent, so — like the /vs link
              above — they stay English rather than going through the
              dictionaries, heading included. Linking them from the homepage
              is also how a crawler discovers them without relying on the
              sitemap, so all nine search and comparison pages are here, one
              line each: this block is an exemption from the translation rule,
              and tests/landing-i18n.test.ts caps how much of the page it may
              cover. */}
          {locale === "en" && (
            <nav aria-label="Guides">
              <p className="label">Guides</p>
              <ul className="mt-3 text-sm" style={{ color: S.prose }}>
                <li><Link href="/free-flashcard-maker" className="inline-flex min-h-11 min-w-11 items-center hover:underline">Free flashcard maker</Link></li>
                <li><Link href="/pdf-to-flashcards" className="inline-flex min-h-11 min-w-11 items-center hover:underline">PDF to flashcards</Link></li>
                <li><Link href="/youtube-to-notes" className="inline-flex min-h-11 min-w-11 items-center hover:underline">YouTube to notes</Link></li>
                <li><Link href="/powerpoint-to-flashcards" className="inline-flex min-h-11 min-w-11 items-center hover:underline">PowerPoint to flashcards</Link></li>
                <li><Link href="/handwritten-notes-to-flashcards" className="inline-flex min-h-11 min-w-11 items-center hover:underline">Handwritten notes to flashcards</Link></li>
                <li><Link href="/vs/turbolearn" className="inline-flex min-h-11 min-w-11 items-center hover:underline">Stydra vs TurboLearn</Link></li>
                <li><Link href="/vs/anki" className="inline-flex min-h-11 min-w-11 items-center hover:underline">Stydra vs Anki</Link></li>
                <li><Link href="/vs/solvely" className="inline-flex min-h-11 min-w-11 items-center hover:underline">Stydra vs Solvely</Link></li>
                <li><Link href="/vs/quizlet" className="inline-flex min-h-11 min-w-11 items-center hover:underline">Stydra vs Quizlet</Link></li>
              </ul>
            </nav>
          )}
          <nav aria-label={t("landing.footer.accountLegal")}>
            <p className="label">{t("landing.footer.accountLegal")}</p>
            <ul className="mt-3 text-sm" style={{ color: S.prose }}>
              <li>
                <Link href={loginPath()} className="inline-flex min-h-11 min-w-11 items-center hover:underline">
                  {t("landing.nav.login")}
                </Link>
              </li>
              <li>
                <Link href={signupPath()} className="inline-flex min-h-11 min-w-11 items-center hover:underline">
                  {t("landing.nav.getStarted")}
                </Link>
              </li>
              {/* Privacy, Terms, Feedback and the privacy switch, from
                  components/PublicFooter.tsx — the same four rows the nine
                  translated landing pages now render, so neither page can gain
                  or lose one without the other.

                  Feedback is in that set, which means it appears twice in this
                  footer: once in Product, between FAQ and the guides, and once
                  here. That is deliberate. A buyer looking for "how do I reach
                  a human about money" reads the legal column, and it used to
                  answer with two documents and a privacy switch. */}
              <LegalLinks t={t} />
            </ul>
          </nav>
          </div>
        </div>
        {/* The nine translated landings, linked from the page that holds the
            link equity — the language selector's options are buttons that
            exist only while it is open, so without this row the served HTML
            of `/` named none of their URLs. A row under the columns rather
            than a fourth column: nine short names wrap, a column of them
            would be the longest in the footer. Every locale gets it, and
            `current="en"` because `/` is English's landing whatever the
            reader chose, so the server and client render the same hrefs. */}
        <LocaleLinks current="en" label={t("nav.language")} className="mt-10" />
        {/* Who made it, on its own row rather than as a third item in the bar
            below.

            The bar under this is a two-item justify-between row: copyright
            hard left, "Built for students…" hard right. A third string in it
            either collapses the gap that makes those two read as a pair, or
            stacks into a three-line column on a phone that looks like a list
            of equal facts. This is not one of three equal facts — the other
            two are boilerplate, and this is the only sentence on the page
            that says a person is behind it.

            Every word of it is already public in Terms §20: operated by an
            individual rather than a company, based in Seoul, and email is the
            only contact channel and reaches that person directly. Saying it
            on the landing page rather than four clicks deep is the whole
            change. It stops short of a name on purpose — no public document
            on this site carries one, and putting the owner's legal name on
            the front page is their call to make, not a copy decision to make
            on their behalf.

            It sits next to the Feedback link it refers to, which is two rows
            up in the Product column. */}
        <p className="mt-12 max-w-[42em] text-xs leading-relaxed" style={{ color: S.muted }}>
          {t("landing.footer.maker")}
        </p>
        <div
          className="mt-3 flex flex-col gap-2 text-xs sm:flex-row sm:items-center sm:justify-between"
          style={{ color: S.muted }}
        >
          <p>{t("landing.footer.copyright")}</p>
          <p>{t("landing.footer.builtFor")}</p>
        </div>
      </footer>
    </div>
  );
}
