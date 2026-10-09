"use client";

import { useState, useEffect, useCallback, useRef, type ComponentProps, type ComponentType } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import type TutorChrome from "./ai-tutor-chrome";
import { usePathname, useRouter } from "next/navigation";
import { loadSupabase } from "@/lib/supabase-lazy";
import { addressCarriesSignIn, authHint, subscribeAuthHint } from "@/lib/auth-hint";
import { authEventVerdict, readShellSession, signedInSettle } from "@/lib/shell-session";
import { S } from "@/lib/theme-tokens";
import { SPLASH_WORDS_WAIT_MS, sinceNavigation, splashTimers } from "@/lib/splash-timer";
import { ThemePicker } from "@/components/ThemePicker";
import { Icon, type IconName } from "@/components/Icon";
import { useI18n } from "@/app/language-provider";
import { InstallPrompt } from "@/components/InstallPrompt";
import { pageLanguage } from "@/lib/i18n";
import { readPlan } from "@/lib/profile";
import { trackReturnVisit } from "@/lib/return-visit";
import { usePlanRefresh } from "@/lib/use-plan-refresh";
import { needsSession } from "@/lib/protected-routes";
import PackNotYours from "@/components/PackNotYours";
import { useNavPrefetch } from "@/lib/nav-prefetch";
import { signInHref } from "@/lib/safe-path";
import { railReserve, railStartsCollapsed } from "@/lib/tutor-rail";
import { ownsScreen } from "@/lib/owns-screen";
import { showsBottomNav } from "@/lib/bottom-nav";
import { fifthTab } from "@/lib/fifth-tab";
import { ownsBuiltPack } from "@/lib/owns-pack";
import { optionalImportFailed } from "@/lib/optional-import";
import { takeGuardsPlace } from "@/lib/guard-nav";

/**
 * The tutor chrome, loaded when somebody signs in and not before. It only ever
 * mounts behind `showSidebar` below, which is false for every signed-out
 * visitor — the ad landing page, the demo, sign-up — and imported statically it
 * rode in this wrapper's bundle regardless, so every one of those pages parsed
 * the whole of a feature it was never going to draw. `ssr: false` for the
 * reason app/landing-page.tsx gives its dashboard: it needs a session that only
 * exists in the browser, and renders nothing a crawler should see.
 *
 * `showSidebar` used to be `loggedIn && plan !== "free"`, and that flag was
 * `price-objector1`: the tutor is two of the seven lines on the Pro card, and
 * no free account had ever seen it answer anything. It is metered now —
 * PLAN_CHAT_QUOTA in lib/plan.ts, enforceChatQuota in lib/rate-limit.ts — so
 * the panel mounts for every signed-in student and the eleventh reply is what
 * asks for the money. The chunk is now fetched on any signed-in session rather
 * than only a paying one; the demo and the landing page, which are where the
 * bundle actually mattered, still never touch it.
 */
const AITutorChrome = dynamic(importTutorChrome, { ssr: false });

/**
 * The one `import()` of the tutor chrome, shared by the `dynamic` above and
 * the warm below. Two of them would not be the same download: the build gives
 * an `import()` written inside `dynamic()` its own copy of the module, in its
 * own chunk, so a warm through a second `import()` fetched a chunk nothing
 * drew and left the one the chrome mounts from to be fetched after the press
 * (measured: 1u6i7m3mgqx5f.js before, 2xwpm6bmy36yy.js after, the same 5 KB
 * twice). What the inline form buys — the server preloading the chunks of a
 * component it renders — is nothing under `ssr: false`, which it never
 * renders.
 *
 * A failed download resolves to no tutor rather than rejecting. The chrome
 * mounts here, in the root layout, on every signed-in screen, so a rejection
 * thrown from `dynamic` took the whole app down to app/global-error.tsx — and
 * the build's runtime keeps a failed chunk's rejection for the life of the tab,
 * so its Try again re-rendered into the same throw with no request (measured on
 * main: /review, /dashboard, /upload and /pack/101 with this chunk dropped
 * once). The tutor is optional chrome: the screen under it is the thing the
 * student came for. A failed download is recorded, so a retry button elsewhere
 * on the page reloads (lib/chunk-error.ts), which brings the tutor back too.
 *
 * Only a failed download, though. The catch used to take no argument and
 * record every rejection as one — including the chunk arriving and the module
 * throwing as it ran, which is a bug in the tutor, said nothing in the console,
 * and turned every Try again in the tab into a reload. That case is logged by
 * name now and recorded as nothing: see lib/optional-import.ts.
 */
function importTutorChrome(): Promise<{ default: ComponentType<ComponentProps<typeof TutorChrome>> }> {
  return import("./ai-tutor-chrome").catch((e: unknown) => optionalImportFailed(e, "tutor", { default: NoTutor }));
}

function NoTutor() {
  return null;
}

/**
 * Fetch the tutor chrome's code without drawing it, for the one signed-in
 * screen that doesn't draw it and knows one that does is next: onboarding,
 * through lib/route-warm.ts.
 */
export function loadTutorChrome(): void {
  importTutorChrome().catch(() => {});
}

function LoadingScreen({ exiting }: { exiting: boolean }) {
  // Logo is driven by the --logo CSS variable, which resolves from the
  // data-theme attribute set by the no-flash script before first paint —
  // so the correct themed logo shows instantly, with no green flash.
  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-hidden"
      style={{
        background: S.bg,
        opacity: exiting ? 0 : 1,
        transition: "opacity var(--dur-slow) var(--ease-out)",
        pointerEvents: exiting ? "none" : "auto",
      }}
      aria-hidden={exiting}
    >
      <div className="flex flex-col items-center">
        {/* The logo, at rest. It used to sit inside two expanding rings under
            a tinted aurora, with a coloured glow under it: four animations and
            a decorative wash for a screen that is on for under a second, and
            the single loudest thing in the app. What is left is the mark, the
            name and the bar that says something is still loading. */}
        <div
          role="img"
          aria-label="Stydra"
          className="rounded-2xl"
          style={{
            width: 112,
            height: 112,
            backgroundImage: "var(--logo)",
            backgroundSize: "cover",
            backgroundPosition: "center",
            animation: "splashLogoIn 0.5s var(--ease-out) both",
          }}
        />

        <p
          className="font-display mt-6 text-xl font-bold tracking-tight"
          style={{ color: S.text, animation: "splashRise 0.45s var(--ease-out) 0.15s both" }}
        >
          Stydra
        </p>

        {/* Indeterminate shimmer bar */}
        <div
          className="mt-5 h-[3px] w-28 rounded-full overflow-hidden relative"
          aria-hidden
          style={{
            background: "color-mix(in srgb, var(--primary) 18%, transparent)",
            animation: "splashRise 0.45s var(--ease-out) 0.3s both",
          }}
        >
          <span
            className="absolute inset-y-0 left-0 w-1/2 rounded-full"
            style={{ background: S.primary, animation: "splashBar 1.1s ease-in-out infinite" }}
          />
        </div>
      </div>
    </div>
  );
}

/**
 * Mobile bottom nav bar.
 *
 * Two keys a tab. `labelKey` is the tab's name — what a screen reader says and
 * what every other screen calls that place. `shortKey` is the word drawn under
 * the icon, from `navShort`: the same word wherever it fits in 51 px, and a
 * shorter one where it does not ("Wiederholen" is 57 px, "පුනරීක්ෂණය" 63).
 * See tests/nav-labels.test.ts.
 */
type NavItem = { href: string; icon: IconName; labelKey: string; shortKey: string };
const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", icon: "home", labelKey: "nav.home", shortKey: "navShort.home" },
  { href: "/review", icon: "bolt", labelKey: "nav.review", shortKey: "navShort.review" },
  { href: "/upload", icon: "spark", labelKey: "nav.upload", shortKey: "navShort.upload" },
  { href: "/quiz", icon: "quiz", labelKey: "nav.quiz", shortKey: "navShort.quiz" },
];

/**
 * The fifth tab, for anyone past the free plan. It renders through the same
 * loop as the other four rather than beside it: as a hand-written copy it had
 * drifted to its own inactive opacity, and it was going to keep drifting.
 */
const TUTOR_ITEM: NavItem =
  { href: "/voice-tutor", icon: "mic", labelKey: "nav.tutor", shortKey: "navShort.tutor" };

/**
 * What the free plan gets in that slot instead.
 *
 * Not because the tutor is shut to free. It is metered, not walled —
 * PLAN_CHAT_QUOTA.free replies a month, counted by enforceChatQuota — and a
 * free student reaches it from the home toolkit and from each pack's "Study
 * with tutor", which says how many replies free comes with. The slot sells the
 * upgrade because the bottom bar is the one piece of chrome on every screen of
 * a phone session, and before it did, the only paths to checkout were the
 * tail of the home page and the walls a refusal raises. A paid plan has no
 * checkout to be pointed at, so there the same slot is the tutor's.
 *
 * And not before the account owns a pack the student built — the ready-made
 * sample is not one: see lib/fifth-tab.ts.
 */
const UPGRADE_ITEM: NavItem =
  { href: "/upgrade", icon: "crown", labelKey: "nav.upgrade", shortKey: "navShort.upgrade" };

function BottomNav({
  loggedIn, plan, builtPack,
}: { loggedIn: boolean; plan: string; builtPack: boolean | null }) {
  const pathname = usePathname();
  const { t } = useI18n();
  // On a pack the tabs hold their prefetch until the pack's reads are done and
  // the browser is idle, so their routes don't go out alongside those reads.
  // Every other screen renders the Link it always did. See lib/nav-prefetch.ts.
  // The bar stays mounted from screen to screen, so leaving a pack has to take
  // its release back; useNavPrefetch does, and tests/pack-prefetch.test.ts
  // drives it through that.
  const prefetch = useNavPrefetch(pathname);
  const router = useRouter();
  // Not signed in, and not on the landing page or the two flows that own the
  // whole screen. app/loading-wrapper.tsx's content wrapper asks the same
  // question to decide whether to reserve the room this bar needs.
  if (!showsBottomNav(loggedIn, pathname)) return null;

  // `plan` defaults to "free" while the profile read is in flight and
  // `builtPack` is null until its own read answers, so a paid account's first
  // paint is four tabs and then the mic — never the crown and then the mic —
  // and a free account keeps four until it is seen to own a pack it built.
  // The grid below sizes itself from `items.length`. See lib/fifth-tab.ts.
  const fifth = fifthTab(plan, builtPack);
  const items = fifth === "tutor" ? [...NAV_ITEMS, TUTOR_ITEM]
    : fifth === "upgrade" ? [...NAV_ITEMS, UPGRADE_ITEM]
    : [...NAV_ITEMS];

  // The theme picker rides in this bar as a sixth cell rather than a link, and
  // it is the one cell that is not a tab: its pill is an intrinsic 56px — a
  // dot, a caret and their padding, not one of which shrinks. An equal sixth of
  // a 320px phone is 53.3px, so the pill hung 1.3px past the edge of the screen
  // and got its right border clipped by the bezel. So the tabs share what is
  // left and the picker is measured by its own content; the labels truncate
  // into whatever that leaves them, which is what they already did here.

  return (
    // Named, because this is the second <nav> on every screen it appears on —
    // the page's own header is the first — and a landmark list reading
    // "navigation, navigation" tells a screen reader user nothing about which
    // one to open.
    <nav aria-label={t("nav.sections")}
      className="fixed bottom-0 left-0 right-0 z-30 md:hidden bottom-nav"
      style={{ background: S.surface, borderTop: `1px solid ${S.border}` }}>
      <div className="grid h-14"
        style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr)) auto` }}>
        {items.map((item) => {
          const active = pathname === item.href || pathname.startsWith(item.href + "/");
          return (
            // Three cues, because the tab a student is on used to have one and
            // it was the weakest kind.
            //
            // `aria-current` is the only one a screen reader can hear: without
            // it these are four identically-shaped links and nothing says which
            // is the page already open.
            //
            // The bar is the only one that survives colour blindness or a
            // greyscale display, where primary-vs-muted is two greys.
            //
            // And the colour is now the whole of the visual difference, where
            // it used to be colour plus `opacity: 0.5`. That opacity was the
            // expensive one: `--muted` is picked to clear 4.5:1 against the
            // surface it sits on, and halving it left the four labels a student
            // taps on a phone at 2.25:1 — the least readable text in the app,
            // in every theme. See tests/theme-contrast.test.ts.
            //
            // The name is the full word and the word drawn below may be a
            // shorter one, so the link says its own name: a screen reader hears
            // "Wiederholen", not the "Üben" that fits under the icon.
            //
            // The click: this bar is drawn over /review and /weak-spots, where
            // the first rating pushes a Back-guard entry. A tab pressed from
            // there takes that entry's place instead of going on top of it, or
            // Back from the tab's screen has a press that does nothing. Off
            // the guard it is the push it always was. See lib/guard-nav.ts.
            <Link key={item.href} href={item.href} prefetch={prefetch}
              aria-label={t(item.labelKey)}
              aria-current={active ? "page" : undefined}
              onClick={(e) => takeGuardsPlace(e, window.history.state, () => router.replace(item.href))}
              className="relative flex flex-col items-center justify-center gap-0.5">
              {active && (
                <span aria-hidden className="absolute top-0 h-0.5 w-7 rounded-b-full"
                  style={{ background: S.primary }} />
              )}
              {/* Decoration: it repeats the label beside it, so <Icon> leaves
                  it aria-hidden. These were emoji, which meant the bar was
                  drawn by the phone's font and not by us — a different weight,
                  a different palette and a different silhouette per device,
                  and never the theme colour. The stroke thickens on the open
                  tab, so the mark carries the state too and not just the
                  label under it. */}
              <Icon name={item.icon} size={22} weight={active ? 2 : 1.75} />
              {/* Kept inside its own cell. The fifth tab makes this a six-column
                  grid, and six columns of a 375px phone is 62.5px each — which
                  the longest label in all nine locales clears, but only just
                  ("Wiederholen", 57.2px). On a 320px screen it doesn't, and an
                  unbroken word with nothing holding it in bleeds across the tab
                  beside it. An ellipsis is legible; two overlapping words are
                  not.

                  It is a guard now and not the plan: the word here is the
                  tab's `shortKey`, chosen to fit this cell at 320px in every
                  locale, so nothing is expected to reach the ellipsis. */}
              <span className="text-[10px] w-full text-center truncate"
                style={{ color: active ? S.primary : S.muted }}>{t(item.shortKey)}</span>
            </Link>
          );
        })}
        {/* Theme switcher tab — mobile (popover opens upward). The padding is
            the pill's gutter: its track is sized to the pill exactly, so
            without this the pill's border sits flush against the edge of the
            screen. */}
        <div className="flex flex-col items-center justify-center gap-0.5 px-1">
          <ThemePicker dropUp />
        </div>
      </div>
    </nav>
  );
}

/**
 * Whether to skip the splash. Derived from lib/protected-routes.ts rather than
 * kept as a second list of public routes, because there was a second list and
 * the two had already stopped agreeing.
 *
 * It named six routes — `/`, `/try`, `/privacy`, `/terms`, `/vs/*`, `/share/*`
 * — and every other page a signed-out visitor can reach was missing from it:
 * the three non-branded search landing pages, `/auth`, `/claim`,
 * `/invite/[token]`, `/reset-password`, `/offline`. Each of those started at
 * `opacity: 0` for 750ms and finished fading in at 1150ms, which is precisely
 * the cost the splash comment says is not worth paying "on exactly the pages
 * where a first-time visitor from search or an ad decides whether to stay".
 * `/pdf-to-flashcards` — a page that exists only to be the first thing a
 * stranger from Google sees — was one of them.
 *
 * A page needing a session and a page deserving the splash are the same
 * question asked twice: the splash is a brand moment *inside* the app, and
 * every route outside it belongs to someone who has not signed in yet. Asking
 * it once means a public page added tomorrow cannot be forgotten here, which is
 * how all nine of these were.
 *
 * Getting the list wrong now costs the same thing in both directions and only
 * once: an app screen left out of PROTECTED_ROUTES already loses its auth gate,
 * and now also loses a 750ms animation. That is the failure the list is already
 * maintained against.
 */
function showsSplash(pathname: string) {
  return needsSession(pathname);
}

export default function LoadingWrapper({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { locale, t, ready } = useI18n();
  // The splash is a brand moment worth having inside the app, but on a public
  // page it is pure cost: it holds the content at opacity 0 until 750ms after
  // navigation at the earliest, and a browser doesn't count opacity-0 content
  // as painted. So it pushes FCP and LCP out on exactly the pages where a
  // first-time visitor from search or an ad decides whether to stay. Start
  // those at "done".
  //
  // Inside the app the logo still shows for at least 750ms from navigation. It
  // no longer adds 750ms on top of a load that already took longer than that:
  // the clock starts when the student asked for the page (lib/splash-timer.ts),
  // not when this wrapper hydrated.
  //
  // Read once as the initial state rather than in an effect: the wrapper doesn't
  // remount on client-side navigation, so the splash only ever runs on a hard
  // load anyway, and this keeps the public pages from flashing it first. A hard
  // load is what a visitor from a search result gets, so it is the only case
  // that ever mattered.
  const skipSplash = !showsSplash(pathname);
  // Splash phases: "show" (full splash) → "exit" (crossfade out) → "done" (unmounted)
  const [splash, setSplash] = useState<"show" | "exit" | "done">(skipSplash ? "done" : "show");
  // Whether this document began behind the splash, kept from the first render.
  // `skipSplash` above follows the pathname, and the pathname moves without a
  // new document: a signed-out student on /dashboard is replaced onto /auth
  // while the logo is still up. The effect that takes the splash down asks
  // this, so that it is still owed its exit on the page they were sent to.
  const [startedBehindSplash] = useState(!skipSplash);
  // The page under the splash is server-rendered in English, and every other
  // language is a code-split dictionary the provider fetches after hydration
  // (app/language-provider.tsx). `ready` is that fetch having settled, in the
  // same render that carries the words. Letting go before it showed a Korean
  // or Sinhala student their dashboard in English and then swapped every label
  // under their eyes; so the splash holds for the words as well as the clock.
  //
  // But not for ever. A chunk request that never answers would otherwise be a
  // logo that never leaves, and English is a smaller wrong than no app. After
  // SPLASH_WORDS_WAIT_MS of waiting the page is shown with what it has.
  const [wordsLate, setWordsLate] = useState(false);
  const wordsSettled = ready || wordsLate;
  // Three states, not a boolean. "Not signed in" and "haven't asked yet" look
  // identical to `false`, and the difference is the whole gate below: bouncing
  // on the second one would throw every signed-in student out to /auth for the
  // few hundred milliseconds it takes to read their session.
  const [auth, setAuth] = useState<"unknown" | "in" | "out">("unknown");
  /**
   * The gate's other answer, for `/pack/<id>` only — see the redirect below
   * and components/PackNotYours.
   *
   * State rather than something derived at render, because the decision has
   * three conditions in it and two of them are refs: it belongs at the one
   * point that already weighs them, next to the `router.replace` it replaces.
   */
  const [strangerPack, setStrangerPack] = useState<string | null>(null);
  // Read back under the same condition that raised it rather than cleared by a
  // second effect. Signing in elsewhere, or walking off the pack, takes the
  // explainer down on the render that changed either one — this wrapper does
  // not remount on a client-side navigation, so state left standing here would
  // outlive the situation it describes, and an effect that clears it would do
  // so a render late.
  const showsStrangerPack =
    strangerPack !== null && auth !== "in" && pathname.startsWith("/pack/");
  const loggedIn = auth === "in";
  // Has the SDK actually answered? "out" now has two sources — a session read
  // that came back empty, and lib/auth-hint's guess from localStorage — and
  // only the first of them has verified anything. The gate below is the one
  // place that difference decides something irreversible.
  //
  // State and not a ref, which it was: a verified "out" and a guessed "out" are
  // the same value of `auth`, so the read landing changes nothing the gate
  // depends on and the effect would never run again to act on the answer it
  // asked for. That is only survivable while the gate can reach the answer some
  // other way, and the browser this exists for cannot — see below.
  const [verified, setVerified] = useState(false);
  // The session read, published by the mount effect so the navigation effect
  // can start it without re-running the mount effect.
  const readSessionRef = useRef<() => void>(() => {});
  // The tutor rail, open or as its handle. Open is what the server renders and
  // what a wide window keeps; a window too narrow to hold the rail and the
  // page side by side starts it as the handle (lib/tutor-rail.ts has the
  // width and the measurements behind it).
  const [collapsed, setCollapsed] = useState(false);
  // Read once, on mount, which is before the rail or the margin it reserves
  // can be on screen: both wait for `loggedIn`, which is never true on the
  // first render and is settled by a read that starts in an effect below this
  // one. So the page is laid out beside the rail it will have, once, and its
  // column does not move after the first paint. No resize listener, on
  // purpose: from here the rail is the student's, and a window dragged wider
  // or narrower must not undo what they pressed.
  // The window's width cannot be read while rendering — the server has none,
  // and a first client render that disagreed with it is a hydration mismatch —
  // so the effect is the only place this can be decided. The extra render the
  // rule is about happens once, on mount, while the splash or the auth gate is
  // still the whole screen.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (railStartsCollapsed(window.innerWidth)) setCollapsed(true);
  }, []);
  const [plan, setPlan] = useState("free");
  const [userId, setUserId] = useState<string | null>(null);
  // Someone who just paid in the checkout tab comes back to this one.
  usePlanRefresh(userId, plan, setPlan);
  // Whether a free account owns a pack it built yet — not the ready-made
  // sample — which is what puts the crown in the bottom nav: null until the
  // read answers, and after a failed one. The ref is the account it was
  // confirmed for — a pack owned is not un-owned by anything this shell sees,
  // so once it is true the read stops being asked.
  const [builtPack, setBuiltPack] = useState<boolean | null>(null);
  const builtPackFor = useRef<string | null>(null);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  // Stable: the sheet lists it as a dependency of its Escape handler, so a fresh
  // closure per render meant tearing down and re-adding that listener on every
  // keystroke typed into the tutor.
  const closeMobileSheet = useCallback(() => setMobileSheetOpen(false), []);
  const loading = splash !== "done";

  // PWA: register the service worker (offline fallback + immutable-asset cache).
  // Production only — a SW in dev serves stale HMR chunks.
  //
  // After the window's load event and the first idle moment, not at
  // hydration. Registering fetches /sw.js and its install fetches the offline
  // page, and on a first visit — every visitor an advert sends — that ran
  // beside the page's own downloads for a cache that page has no use for: it
  // fetched everything it needed before the worker existed. The idle wait
  // has a deadline, so a page that never goes quiet still registers; a browser
  // without requestIdleCallback (WebKit) gets a short timer instead. A page
  // already loaded when this mounts — hydration after `load` is the Slow 4G
  // case — goes straight to the idle wait.
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    let idle = 0;
    let timer = 0;
    const register = () => {
      navigator.serviceWorker.register("/sw.js").catch(() => { /* unsupported/blocked — app works without it */ });
    };
    const whenIdle = () => {
      if (typeof window.requestIdleCallback === "function") idle = window.requestIdleCallback(register, { timeout: 5000 });
      else timer = window.setTimeout(register, 2000);
    };
    if (document.readyState === "complete") whenIdle();
    else window.addEventListener("load", whenIdle, { once: true });
    return () => {
      window.removeEventListener("load", whenIdle);
      if (idle) window.cancelIdleCallback(idle);
      if (timer) window.clearTimeout(timer);
    };
  }, []);

  // Push: put the server back in step with whatever endpoint this browser
  // actually holds.
  //
  // A push service rotates an endpoint without asking anyone, and the page is
  // the only thing that can tell the server about it — /api/push/subscribe
  // wants a bearer token and public/sw.js has no session. This used to sit in
  // components/PushAsk, which is drawn on a session summary and nowhere else.
  // So the browser it existed for — one that granted permission months ago
  // and has been opening the app to its dashboard ever since — was the one
  // browser that never ran it, and a rotated endpoint stayed rotated until
  // that student happened to finish a review. The reminders just stopped.
  // Here it runs on every app open, which is the cadence the worker's comment
  // already promises.
  //
  // Gated before the import and not inside it. `syncPush` returns immediately
  // without a granted permission, but by then the chunk has been fetched —
  // and the great majority of loads are marketing pages with no account at
  // all. Signed-out visitors and everyone who never granted pay nothing.
  useEffect(() => {
    if (!userId) return;
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    let gone = false;
    let detach = () => {};
    void import("@/lib/push-client").then(({ PUSH_RESUBSCRIBE_MESSAGE, syncPush }) => {
      // Unmounted, or signed out, while the module was in flight. The next
      // open runs this again for whoever is signed in then.
      if (gone) return;
      void syncPush(userId);
      // The worker re-subscribes on `pushsubscriptionchange` and posts a
      // message because it cannot reach the server itself. This is the ear,
      // and it has to be somewhere always mounted for the same reason.
      const onMessage = (event: MessageEvent) => {
        if ((event.data as { type?: string } | null)?.type === PUSH_RESUBSCRIBE_MESSAGE) void syncPush(userId);
      };
      navigator.serviceWorker.addEventListener("message", onMessage);
      detach = () => navigator.serviceWorker.removeEventListener("message", onMessage);
    });
    return () => {
      gone = true;
      detach();
    };
  }, [userId]);

  // The give-up on the reader's words. Disarmed the moment they arrive.
  useEffect(() => {
    if (!startedBehindSplash || ready) return;
    const lateTimer = setTimeout(() => setWordsLate(true), SPLASH_WORDS_WAIT_MS);
    return () => clearTimeout(lateTimer);
  }, [startedBehindSplash, ready]);

  // The splash's exit. Its own effect, and not part of the mount effect below,
  // because it has to wait for something that happens after mount.
  // `wordsSettled` only ever goes from false to true, so this arms once.
  useEffect(() => {
    if (!startedBehindSplash || !wordsSettled) return;
    // Counted from navigation, not from here: lib/splash-timer.ts has why.
    const { exitIn, doneIn } = splashTimers(sinceNavigation());
    const exitTimer = setTimeout(() => setSplash("exit"), exitIn);
    const doneTimer = setTimeout(() => setSplash("done"), doneIn);
    return () => {
      clearTimeout(exitTimer);
      clearTimeout(doneTimer);
    };
  }, [startedBehindSplash, wordsSettled]);

  useEffect(() => {
    // getSession, not getUser. getUser asks the auth server, so a phone that
    // lost signal for a moment answers "no user" — and now that this decides a
    // redirect, that would throw a signed-in student out to the sign-in page
    // over one dropped request. getSession reads the stored session and
    // refreshes it if it has expired, which is the question actually being
    // asked: does this browser hold a session.
    //
    // Awaited rather than statically imported: this wrapper is in the root
    // layout, so a static import puts the auth SDK in front of first paint on
    // the marketing pages too — for visitors who by definition have no session.
    // The extra module fetch costs nothing on the signed-in screens, which pull
    // the same client into their own route bundle anyway.
    let unsubscribe = () => {};
    let unwatchHint = () => {};
    let gone = false;
    let asked = false;
    // Read now, synchronously, and not inside the async block below. The query
    // is what says *what brought them back* — a reminder, a push, the installed
    // icon — and by the time the auth SDK has loaded and answered, a signed-in
    // student may already have been replaced onto another route with a bare
    // URL. The landing page's own stripping does the same. One string, captured
    // at the only moment it is still true.
    const arrivedWith = typeof window === "undefined" ? "" : window.location.search;
    // The signed-in settle, reached from the read below and from the listener
    // it attaches, and the same from both: lib/shell-session.ts has why. The
    // listener used to set "in" and stop, so a student whose read got no answer
    // and whose refresh then worked had their nav back and neither of these.
    const settle = signedInSettle<Awaited<ReturnType<typeof loadSupabase>>>(
      (user) => {
        setVerified(true);
        setAuth("in");
        setUserId(user.id);
      },
      (user, client) => {
        // The one line every signed-in page passes, which is what makes it
        // the place a return is counted. Synchronous, guarded per day per
        // account, and it sends nothing on the day the account was made —
        // see lib/return-visit.ts.
        trackReturnVisit(user, arrivedWith);
        // The one place a free default is the right one: this is chrome, and
        // hiding a tab is a smaller wrong than showing a locked one. But it is
        // the *initial* value that says so — writing a failed read in as free
        // is a different claim, and it would take the tutor and the sidebar
        // away from a subscriber until they reloaded. Leave it; usePlanRefresh
        // above re-reads on the next tab switch. A read that throws rather
        // than answering null (readProfile's `reduce`, on a 200 whose body is
        // not an array) is the same failed read, so it stops here too.
        readPlan(client, user.id).then(
          (p) => { if (p && !gone) setPlan(p); },
          (planError) => console.error("[shell] couldn't read the plan:", planError),
        );
      },
    );
    // The signed-out settle, written once: it is what the SDK's own answer for
    // a browser with no session sets, minus the round trip that fetches the SDK
    // to reach it.
    const settleSignedOut = () => {
      settle.out();
      setAuth("out");
      setUserId(null);
      setPlan("free");
      setBuiltPack(null);
      builtPackFor.current = null;
    };
    // One onAuthStateChange listener for the life of this wrapper. The read
    // below can run again after a read that got no answer, and a second
    // listener would be one that nothing unsubscribes.
    let listening = false;
    const readSession = () => {
      // Both the hint watcher and the navigation effect below can call this,
      // and more than once. One read at a time, and another only after a read
      // that got no answer.
      if (asked) return;
      asked = true;
      // lib/shell-session.ts decides what the read proved, and it never
      // rejects. This used to end in a `.catch` that settled "out" for any
      // throw at all, including one from the plan read below, which says
      // nothing about who is signed in. "out" is what the gate bounces on,
      // /auth found the session and sent the student straight back, and the
      // shell had latched, so the gate bounced again: 74 trips to /auth in 15
      // seconds, for as long as the throw lasted.
      void readShellSession(loadSupabase, authHint).then(({ verdict, user, client, error }) => {
        // Unmounted while the read was in flight: the cleanup below has already
        // run, and a listener attached now would stay attached for good.
        if (gone) return;
        if (verdict === null) {
          // Don't know, so nothing is settled. The gate bounces only on a
          // verified "out", and the page under this shell does its own reads
          // and shows its own failure. The next navigation asks again.
          console.error("[shell] couldn't check the session:", error);
          asked = false;
        } else if (verdict === "out") {
          setVerified(true);
          settleSignedOut();
        } else if (client && user) {
          settle.in(user, client);
        }
        // Signing out, or a refresh token that expired while a tab sat open, has
        // to move the gate too — otherwise the shell keeps showing Pro chrome to
        // someone the database stopped recognising an hour ago. Attached after a
        // read with no answer too: supabase-js goes on retrying the refresh, and
        // its TOKEN_REFRESHED or SIGNED_OUT is the answer that read didn't get.
        if (client && !listening) {
          listening = true;
          const { data: sub } = client.auth.onAuthStateChange((event, session) => {
            // The read above already asked what INITIAL_SESSION answers, and
            // when a read fails supabase-js emits it with no session at all:
            // the same don't-know dressed as "out". A TOKEN_REFRESHED after
            // that read is its answer, and settles the whole way, plan and
            // return visit included, once per account.
            const verdict = authEventVerdict(event, Boolean(session?.user));
            if (verdict === null) return;
            if (verdict === "in" && session?.user) settle.in(session.user, client);
            else settleSignedOut();
          });
          unsubscribe = () => sub.subscription.unsubscribe();
        }
      });
    };
    // Handed to the navigation effect below, which has to be able to start this
    // read without the mount effect re-running.
    readSessionRef.current = readSession;
    // This wrapper is in the root layout, so every visitor the ad sends to a
    // marketing page was downloading the 58 KB auth chunk to be told they have
    // no session. lib/auth-hint answers that from the keys supabase-js leaves in
    // localStorage — no network, no SDK — and a browser holding no token has no
    // session for `getSession` to find. The SDK still loads on "in", because a
    // token is not a session until it has been read, and for an address that
    // carries a sign-in to finish: a page that never creates the client never
    // exchanges a provider's `?code=` or the recovery fragment. app/try/page.tsx
    // makes the same call for the same visitor.
    const finishingSignIn = addressCarriesSignIn();
    if (authHint() === "out" && !finishingSignIn) {
      settleSignedOut();
      // onAuthStateChange was what caught a sign-in in another tab, and the
      // browser that skips the SDK skips that listener too. `storage` fires here
      // when the other tab writes the token — the same write the hint reads —
      // and from there this shell does want the real session, so it loads the
      // SDK after all.
      unwatchHint = subscribeAuthHint(() => {
        if (!gone && authHint() === "in") readSession();
      });
    } else {
      readSession();
    }
    const handleOpen = () => {
      setCollapsed(false);
      setMobileSheetOpen(true);
    };
    window.addEventListener("open-ai-tutor", handleOpen);
    return () => {
      gone = true;
      unsubscribe();
      unwatchHint();
      window.removeEventListener("open-ai-tutor", handleOpen);
    };
  }, []);

  // The half of the hint the `storage` event cannot cover: a sign-in in *this*
  // tab. `storage` fires in the other tabs, never in the one that wrote — and
  // signing in is exactly that write. /auth calls `router.push`, which is a
  // client-side navigation, so no new document loads and this wrapper does not
  // remount: the shell would still be holding the guess it made before the
  // student had an account. Signed-out chrome for a subscriber, and worse, the
  // gate below sending them back to the page they just signed in on — which
  // sends them straight here again.
  //
  // A navigation is the moment worth re-asking on, and re-asking is a
  // localStorage read. `readSessionRef` latches, so this is a no-op on every
  // screen where the SDK is already loaded.
  useEffect(() => {
    if (authHint() === "in") readSessionRef.current();
  }, [pathname]);

  // The crown's own read, asked again on each navigation until the account is
  // seen to own a pack it built. The first pack is made on /upload, or claimed
  // from the demo, without this wrapper remounting — and it is that pack that
  // earns the tab, so the tab belongs on the very next screen rather than after
  // a reload. Once it is true the ref latches and a navigation asks nothing. A
  // paid plan never asks: its fifth tab is the tutor whatever it owns.
  //
  // `ownsBuiltPack`, not `ownsAnyPack`: that one counts the sample, on purpose,
  // for the ready-made offer it gates — and read here it put the price on
  // every screen of a student who had only studied our deck.
  useEffect(() => {
    if (!userId || plan !== "free" || builtPackFor.current === userId) return;
    let alive = true;
    void loadSupabase()
      .then((sb) => ownsBuiltPack(sb, userId))
      .then((built) => {
        if (!alive) return;
        if (built === true) builtPackFor.current = userId;
        setBuiltPack(built);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [userId, plan, pathname]);

  // The gate. One place, rather than seventeen screens each deciding on their
  // own — which is how four of them ended up deciding nothing at all.
  //
  // `pathname` is a dependency because this wrapper doesn't remount on a
  // client-side navigation: signing out on /settings and then walking back into
  // /dashboard through the nav has to be caught too.
  useEffect(() => {
    // Dev-only design previews (/?mockhome, /review?mock) render an app screen
    // with sample data and no account, so the gate would bounce them to sign-in
    // before the screen ever mounted. Most of this product is behind the gate,
    // and a screen nobody can look at is a screen nobody checks. `process.env`
    // is inlined at build time, so this whole branch is gone from production.
    if (process.env.NODE_ENV === "development" && typeof window !== "undefined" &&
        new URLSearchParams(window.location.search).has("mock")) return;
    if (auth !== "out" || !pathname || !needsSession(pathname)) return;
    // "out" from the hint is not "out" from the session, and this is the one
    // place that difference decides something a visitor cannot undo. So ask,
    // and decide on the answer.
    //
    // This used to wait only when the hint said "in" — a stale token, where the
    // read was already running and bouncing on the guess would have raced it.
    // It let the opposite case through, and that one does not terminate. When
    // localStorage is present but not writable — storage full, site data
    // blocked, some in-app webviews — supabase-js silently swaps in a memory
    // store, so a sign-up succeeds and no `sb-*-auth-token` key is ever
    // written. The hint reads the keys, so it says "out" forever. The mount
    // effect believed it and never loaded the SDK, so nothing ever verified
    // anything; this gate replaced /onboarding with /auth; /auth asked the SDK,
    // found the session sitting in memory, and replaced back. Neither side ever
    // learned, and a student with a real account and no pack sat in that circuit
    // until they gave up. It is exactly the shape of an account that never made
    // one.
    //
    // Starting the read here rather than arming one for every visitor keeps the
    // hint doing the job it was added for: this runs only where
    // `needsSession` is true, and the SDK loads on those screens anyway. The
    // marketing pages an advert pays for still never fetch it.
    if (!verified) readSessionRef.current();
    // Where they were going, so they land there instead of on a generic
    // dashboard after signing in. `signInHref` vets and encodes it, and its
    // neighbour `hereNow` is where the argument for carrying the query lives —
    // this gate was the place that got it right and the four screens that can
    // lose a session mid-visit were the places that didn't.
    //
    // Not `hereNow()` itself: the path comes from `usePathname`, which is what
    // re-runs this effect, so reading it anywhere else would be reading a
    // second source for the value this effect is about. Only the query is taken
    // off the location, because `usePathname` drops it and `useSearchParams`
    // suspends — and this wrapper is above every page, so a boundary here would
    // put one around the whole app. The mock check above reads it for the same
    // reason.
    // Everywhere but here, "no session" means somebody walked into their own
    // app and needs to sign back in, and the sign-in form is the right answer.
    // A `/pack/` URL is the one route a person can be handed by somebody else,
    // and the sign-in form is a wrong answer given confidently: it says nothing
    // about what they were sent, and it is not what they were sent. The
    // explainer names the situation and offers both readings of it — the
    // stranger's and the lapsed owner's, whose way back carries the same
    // destination the bounce would have carried.
    //
    // No id is read to decide this, so it cannot be asked which ids exist.
    //
    // Written out at both navigations rather than hoisted into a variable
    // above them: tests/sign-in-return reads the destination where the
    // navigation is, and a gate whose destination is a name it cannot follow
    // is one the sweep stops being able to check.
    // The cascading render the rule is about is the one this branch replaces:
    // a `router.replace` re-renders the whole app and then loads another
    // screen. It happens once, for a signed-out visitor on one route, and the
    // decision needs the session read and the stale-token check above it —
    // neither of which can be answered while rendering.
    if (pathname.startsWith("/pack/")) {
      // Drawn on the guess, because this one is reversible: `showsStrangerPack`
      // re-reads `auth` on every render, so the explainer goes the moment a
      // session turns up, and the read above is what makes sure one can. The
      // bounce below waits; this does not, because a stranger following a
      // shared link is the common case and the explainer is the whole page.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStrangerPack(signInHref(`${pathname}${window.location.search}`));
      return;
    }
    // Not yet: the read above is in flight, and `verified` is a dependency, so
    // this effect runs again the moment it lands.
    if (!verified) return;
    router.replace(signInHref(`${pathname}${window.location.search}`));
  }, [auth, pathname, router, verified]);


  // Every signed-in student, free included — see the note on AITutorChrome
  // above. `plan` still decides the fifth tab in BottomNav, which is a nudge
  // rather than a gate: free gets a crown that opens /upgrade — once it owns a
  // pack — where paid gets the mic, and both reach this same tutor through the
  // home card.
  // Not on /auth or /onboarding: lib/owns-screen.ts is where the argument is,
  // and it is the same one lib/bottom-nav.ts already made about the nav.
  const showSidebar = loggedIn && !ownsScreen(pathname);

  return (
    <>
      {/* The first tab stop on every screen, and for a long time only the
          landing page had one. Everywhere else a keyboard user tabbed through
          the wordmark, the nav links, the language selector and the theme
          picker again on every single navigation before reaching the page —
          and on a phone the bottom nav after that. WCAG 2.4.1.

          It lives here rather than on each page for the reason the splash list
          does: one copy that covers every route, instead of a rule 32 files
          have to remember. `sr-only` until focused, so it costs a sighted
          student nothing.

          The target is `<main id="main" tabIndex={-1}>`, which every screen now
          renders — `tests/skip-link.test.ts` is what keeps that true. Without
          the tabIndex the browser scrolls there but leaves focus on the link,
          so the next Tab resumes at the top of the nav: exactly the block this
          exists to bypass. */}
      <a href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] rounded-lg px-4 py-2 text-sm font-medium"
        style={{ background: S.primary, color: S.primaryDark }}>
        {t("common.skipToContent")}
      </a>
      {loading && <LoadingScreen exiting={splash === "exit"} />}
      {/* The page's own language, which is not always the reader's.
          <body> carries the reader's locale, because everything else this
          wrapper renders — the skip link above, the bottom nav, the tutor, the
          install banner — is chrome and is translated on every route. The page
          inside is not: the seven routes in ENGLISH_ONLY_PATHS are English
          whichever language was picked. One attribute here, rather than one on
          each piece of chrome, so a component added to the wrapper tomorrow
          gets the right answer without knowing this rule exists. WCAG 3.1.2.

          Server-rendered as "en" on every route, matching the markup: the
          provider starts on DEFAULT_LOCALE, so the HTML that ships really is
          English until the dictionary chunk lands and re-renders this. */}
      <div
        lang={pageLanguage(pathname, locale)}
        className={`main-content${showsBottomNav(loggedIn, pathname) ? " has-bottom-nav" : ""}`}
        style={{
          // Content fades in underneath the splash while it fades out (crossfade)
          opacity: splash === "show" ? 0 : 1,
          transition: "opacity var(--dur-slow) var(--ease-out)",
          marginRight: railReserve(showSidebar, collapsed),
        }}>
        {showsStrangerPack ? <PackNotYours signIn={strangerPack!} /> : children}
      </div>
      {/* Chrome appears as soon as the splash starts fading, so it crossfades in with the content */}
      {/* Desktop sidebar and mobile bottom sheet, off one conversation */}
      {splash !== "show" && showSidebar && (
        <AITutorChrome
          collapsed={collapsed}
          setCollapsed={setCollapsed}
          sheetOpen={mobileSheetOpen}
          onCloseSheet={closeMobileSheet}
        />
      )}
      {/* Mobile bottom nav */}
      {splash !== "show" && <BottomNav loggedIn={loggedIn} plan={plan} builtPack={builtPack} />}
      {/* Mobile install banner (self-hides on desktop, standalone, or after dismiss) */}
      {splash === "done" && <InstallPrompt />}
      {/* Desktop: the floating theme picker, in the bottom left corner.

          It was in the top right for as long as it existed, which is where
          every signed-in screen puts its header's right-hand button: the pill
          covered half of "+ New pack" on the dashboard and of the Back link
          on the pack page, /upgrade, /review and the rest, and a click aimed
          at the middle of either opened this menu instead. The bottom left is
          the one corner nothing is pinned to at this width (the bottom nav
          and the install banner are a phone's, the rail is on the right), and
          what passes under it there is the page's own scrolling content.

          `dropUp` because the menu has nowhere to go but up, and the two
          listbox classes because the picker hangs its menu from its right
          edge: the menu is wider than the pill, so from this corner that put
          its first 52px off the left of the screen. Both offsets carry the
          safe-area inset, for a notched phone on its side. */}
      {splash !== "show" && loggedIn && !ownsScreen(pathname) && (
        <div className="fixed z-50 hidden md:block [&_[role=listbox]]:left-0 [&_[role=listbox]]:right-auto"
          style={{ left: "calc(1rem + var(--safe-left))", bottom: "calc(1rem + var(--safe-bottom))" }}>
          <ThemePicker dropUp />
        </div>
      )}
    </>
  );
}
