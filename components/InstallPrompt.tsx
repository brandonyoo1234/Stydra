"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { Icon } from "@/components/Icon";
import { authHint, readerBeforeAsking, readerNow, subscribeAuthHint } from "@/lib/auth-hint";
import { showsBottomNav } from "@/lib/bottom-nav";
import { holdBottomReserve } from "@/lib/bottom-reserve";
import {
  afterFirstSession,
  canOfferInstall,
  clearStashedInstallEvent,
  installDismissed,
  installWaitsForScroll,
  isIOSAgent,
  offersInstallOn,
  onInstallOffer,
  rememberInstallDismissed,
  requestInstall,
  whilePastOpening,
  type BeforeInstallPromptEvent,
} from "@/lib/install-boot";

/**
 * The banner's own class lists, named so tests/install-banner.test.ts can do
 * the sums on them.
 *
 * Install is drawn 34px tall and answers 44. `.btn-glow` would make it 44 by
 * itself under a thumb (the floor in app/globals.css), and the card would then
 * be 62px instead of 54.5; `h-8.5` opts out of that floor, which is what the
 * floor's own `:not()` is for, and `.tap` with `.tap-y` puts the rest back as
 * a region rather than as height. `.tap-y` because it grows up and down only:
 * `.tap` alone also reaches 8px out of each side, and the cross is right
 * there.
 *
 * 34 and not 32, because the region grows from inside the border and
 * `.btn-glow` has 1px of one: `h-8` is a 32px box, 30px inside it, and 30 + 12
 * is a 42px region that a test fed the 32 called 44. 34 is 32 inside and 44 to
 * press, and the row is still as tall as its 36.5px of type, so the card is
 * not a pixel taller for it.
 */
const INSTALL_CLASS = "btn-glow relative tap tap-y shrink-0 h-8.5 px-3 text-xs";

/**
 * The cross: 44px each way to press, 28px to look at.
 *
 * It was `h-7 w-7` — a 28px square, 12px from an Install button more than
 * twice its size, so a thumb aimed at "no" was as likely to land on "yes".
 * The button is now a 44px box and the bordered square is a face inside it.
 * `-m-2` takes back the 8px a side the box grew by, so the row is laid out
 * around the 28px it shows and the card is no wider or taller for it; the
 * spare 8px lands in the card's own padding and in the gap before Install,
 * which is 12px, so the two regions never touch.
 */
const DISMISS_CLASS = "shrink-0 h-11 w-11 -m-2 flex items-center justify-center";
const DISMISS_FACE_CLASS = "h-7 w-7 rounded-lg flex items-center justify-center text-sm";

const TITLE_CLASS = "text-sm font-semibold truncate";
const ANDROID_HINT_CLASS = "text-xs leading-snug truncate";
const IOS_HINT_CLASS = "text-xs leading-snug";
const ANDROID_ICON_CLASS = "h-10 w-10 rounded-lg shrink-0 hidden min-[400px]:block";
const IOS_ICON_CLASS = "h-10 w-10 rounded-lg shrink-0";

/**
 * "Install the app" banner shown on mobile browsers only.
 * - Chromium/Android: prompts with the `beforeinstallprompt` event caught by
 *   the head script in lib/install-boot.ts. It cannot be caught here — this
 *   component mounts a second into the page, and the event fires long before
 *   that and is never repeated.
 * - iOS Safari: shows Share → "Add to Home Screen" instructions (iOS has no
 *   install API).
 * Hidden when already running standalone or after the user dismisses it.
 *
 * It is an offer, and an offer is the thing on a screen with the least claim
 * to be in front of anything. It used to be at z-55, above the two full-screen
 * `aria-modal` study overlays on /pack/[id] and above the tutor sheet, all
 * three of which are z-50: measured at 375x812, the banner landed across the
 * Hard/Medium/Easy row a student presses on every card. It also covered the
 * theme popover, which opens upward out of the bottom nav's z-30 and so paints
 * inside it. z-20 is above the page and below every one of them, and it is the
 * whole fix for all four — the banner is seated clear of the nav rather than
 * on top of it, so there is nothing it needs to outrank.
 *
 * Seated by the same question app/loading-wrapper.tsx asks before it draws
 * that nav, rather than by assuming the nav is there: `4.75rem` was 4rem of
 * navigation plus a gap, and on every signed-out phone — which is everyone an
 * advert delivers — and on /, /auth and /onboarding there is no navigation
 * under it, so the banner floated 64px above nothing and covered whatever was
 * at the foot of the page instead.
 *
 * And it reserves the room it occupies, through lib/bottom-reserve.ts, for the
 * reason components/ConsentStrip.tsx does: fixed with nothing reserved under
 * it is a bar that sits permanently on top of the last control on a short page.
 */
export function InstallPrompt() {
  const { t } = useI18n();
  const pathname = usePathname();
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [show, setShow] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [overNav, setOverNav] = useState(false);
  const barRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function arm(): (() => void) | undefined {
      const offerable = canOfferInstall({
        dismissed: installDismissed(),
        standalone:
          window.matchMedia("(display-mode: standalone)").matches ||
          // iOS Safari exposes standalone on navigator
          (navigator as unknown as { standalone?: boolean }).standalone === true,
        width: window.innerWidth,
      });
      if (!offerable) return;

      const ios = isIOSAgent(navigator.userAgent);
      setIsIOS(ios);

      if (ios) {
        // No install event on iOS — show instructions after a short delay
        const t = setTimeout(() => setShow(true), 2500);
        return () => clearTimeout(t);
      }

      // Almost always already caught: this component mounts a second into the
      // page and the event arrives in the first hundred milliseconds.
      return onInstallOffer((e) => {
        if (installDismissed()) return; // dismissed after mount, in another tab
        setInstallEvent(e);
        setShow(true);
      });
    }

    // Before the capture rules, because it is the cheapest and the newest:
    // the head script still stashes the event for a student who has not
    // studied yet — `beforeinstallprompt` fires once, early, and an event not
    // caught then is gone for that page load — but nothing draws a banner from
    // it until there is a session behind them. So the two agree about what is
    // worth catching, and this side alone decides when to ask: at mount if the
    // session is already behind them, and otherwise the moment the first card
    // is rated on this page, which lib/install-boot.ts announces.
    return afterFirstSession(arm);
  }, []);

  // The same two questions components/ConsentStrip.tsx asks, for the same
  // reason: lib/bottom-nav.ts's `showsBottomNav` and the 767px the `md:`
  // prefix means, so the banner and the navigation it parks above cannot drift
  // apart. Re-run on a rotation, because a phone turned sideways is often past
  // 767px and the nav goes with it while this banner stays mounted.
  useEffect(() => {
    const narrow = window.matchMedia("(max-width: 767px)");
    const sync = () => setOverNav(narrow.matches && showsBottomNav(authHint() === "in", pathname));
    sync();
    // Guarded: `MediaQueryList` only grew the EventTarget methods in Safari 14.
    if (typeof narrow.addEventListener !== "function") return;
    narrow.addEventListener("change", sync);
    return () => narrow.removeEventListener("change", sync);
  }, [pathname]);

  // Whether the session in this browser is signed in, kept current by the same
  // `storage` subscription app/error.tsx reads it through — /continue signs a
  // student in on this very page and says so that way.
  const signedIn = useSyncExternalStore(subscribeAuthHint, readerNow, readerBeforeAsking) === true;

  // An offer is not the same thing as a place to make it. /auth and
  // /onboarding are one decision each and this banner is a second one beside
  // it — on the username screen it drew an Install button next to Continue.
  // "/" and "/try" are not in `OWNS_SCREEN` and must not be: `ownsScreen` also
  // gates the sidebar, and the signed-in home lives at "/", so adding them
  // there would strip the navigation off the home screen. `offersInstallOn`
  // names them instead, and tells "/" the landing page from "/" the home a
  // returning student lands on. It is the whole list, with the reason for each
  // entry beside it in lib/install-boot.ts: those, /continue, a review in
  // progress, and the two screens this app is paid for on. Every refusal there
  // means "not on this screen" — the banner stays mounted and is drawn on the
  // next screen that has room for it.
  //
  // The two home screens have room for it only below their opening, so there
  // it is drawn only while the page is scrolled past that
  // (`installWaitsForScroll`). `pastOpeningOn` is the path the page is
  // scrolled on rather than a yes or a no, so leaving the screen spends it:
  // a student who scrolled a pack and then went home has not scrolled the
  // home, and one who comes back to the dashboard arrives at its top.
  const [pastOpeningOn, setPastOpeningOn] = useState<string | null>(null);
  useEffect(() => {
    // Not before there is a banner to draw: nothing is listening to a
    // student's scrolling on behalf of an offer that was dismissed last week.
    if (!show) return;
    const stop = whilePastOpening(pathname, signedIn, (past) => setPastOpeningOn(past ? pathname : null));
    return () => {
      stop();
      // Leaving and coming back to the same path is a new arrival at its top.
      setPastOpeningOn(null);
    };
  }, [show, pathname, signedIn]);

  const scrolledIn = pastOpeningOn === pathname || !installWaitsForScroll(pathname, signedIn, 0);
  const visible = show && scrolledIn && offersInstallOn(pathname, signedIn);

  // Above the `return null` below, so the hook order is the same on every
  // render; `barRef.current` is null on the renders that draw nothing.
  useEffect(() => {
    const bar = visible ? barRef.current : null;
    if (!bar) return;
    return holdBottomReserve("install", bar);
  }, [visible]);

  function dismiss() {
    setShow(false);
    rememberInstallDismissed();
  }

  async function install() {
    const e = installEvent;
    if (!e) return;
    // Spent the moment it is used: `prompt()` may only be called once, so a
    // second press — or a second mount — must not find it and offer a button
    // that does nothing.
    setInstallEvent(null);
    clearStashedInstallEvent();
    const outcome = await requestInstall(e);
    setShow(false);
    // A browser refusal is not a student dismissal. The event is spent for
    // this page load, but a later load must still be allowed to offer a fresh
    // one instead of remembering a choice nobody made.
    if (outcome === "dismissed") rememberInstallDismissed();
  }

  if (!visible) return null;

  return (
    // The outer box is the banner's footprint — the card plus the gap around
    // it — and it is what gets measured for the reserve, so the 0.75rem is
    // written once and counted. `pointer-events-none` on it and back on for
    // the card: it spans the width of the screen, and without that the strip
    // of gap beside the card swallows taps aimed at whatever is behind it.
    <div
      ref={barRef}
      className="fixed left-0 right-0 z-20 pointer-events-none"
      style={{
        // On top of the nav where the nav is drawn, at the foot of the screen
        // where it is not. `--safe-bottom` is already inside the nav's own box,
        // so it is added once in each branch and never twice.
        bottom: overNav ? "calc(4rem + var(--safe-bottom))" : 0,
        paddingLeft: "calc(0.75rem + var(--safe-left))",
        paddingRight: "calc(0.75rem + var(--safe-right))",
        paddingBottom: overNav ? "0.75rem" : "calc(0.75rem + var(--safe-bottom))",
      }}
    >
      {/* A banner, not a dialog: nothing is behind it, focus is not moved into it
          and Escape does not close it. Calling it a dialog told a screen reader to
          expect all three. */}
      {/* One row, and a short one. It used to wrap: the sentence on a line of
          its own and the buttons under it, 143px of card on a 320px phone in
          English and 159.5px in Sinhala or German, seated on top of the
          navigation. Measured at 320x568 that was the whole of the dashboard's
          Daily Review button and the whole of /review's Forgot, Got it and
          Easy; at 360x640 it was Jump to a pack and the home's Start review.
          An offer that has to be closed before the screen can be used is not
          an offer. (A short card turned out not to be enough for those three
          screens: /review is refused outright now and the two homes wait for
          a scroll, both in lib/install-boot.ts. It is still what keeps the
          card off the foot of every other page.)

          So nothing here wraps and the card is as tall as its two lines of
          type: the words take what the buttons leave (`min-w-0`, or a flex
          item refuses to be narrower than its longest word and pushes the
          cross off the card), and what does not fit is cut with an ellipsis
          rather than given a second line. The padding is the smaller for the
          same reason: every pixel of this card is a pixel of somebody's
          button. */}
      <div
        className="pointer-events-auto rounded-xl px-3 py-2 flex items-center gap-3"
        style={{
          background: S.surface,
          border: `1px solid ${S.border}`,
          animation: "splashRise 0.3s var(--ease-out) both",
        }}
        role="region"
        aria-label={t("pwa.installStydra")}
      >
        {/* The picture is the first thing to go where there is no room for it.
            On Android the row also seats an Install button — 129px of it in
            Sinhala — and under 400px that leaves the words less than the
            title needs. iOS has no such button, so it keeps the icon at every
            width. */}
        {/* eslint-disable-next-line @next/next/no-img-element -- fixed 40px local icon in a transient banner; next/image adds no value at this size. */}
        <img
          src="/icon-192.png"
          alt=""
          className={isIOS ? IOS_ICON_CLASS : ANDROID_ICON_CLASS}
        />
        <div className="flex-1 min-w-0">
          <p className={TITLE_CLASS} style={{ color: S.text }}>{t("pwa.getTheApp")}</p>
          {/* Cut to a line on Android, where the Install button beside it says
              what to do and the sentence only says why. Never on iOS: there the
              sentence is the instruction — press Share, then "Add to Home
              Screen" — and half of it is no instruction at all. */}
          <p className={isIOS ? IOS_HINT_CLASS : ANDROID_HINT_CLASS} style={{ color: S.muted }}>
            {isIOS
              ? t("pwa.iosHint")
              : t("pwa.installHint")}
          </p>
        </div>
        {!isIOS && (
          <button onClick={install} className={INSTALL_CLASS}>
            {t("pwa.install")}
          </button>
        )}
        <button onClick={dismiss} aria-label={t("common.dismiss")} className={DISMISS_CLASS}>
          <span
            aria-hidden="true"
            className={DISMISS_FACE_CLASS}
            style={{ color: S.muted, border: `1px solid ${S.border}` }}
          >
            <Icon name="x" size={16} weight={2} />
          </span>
        </button>
      </div>
    </div>
  );
}
