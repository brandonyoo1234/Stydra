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
  canOfferInstall,
  FIRST_SESSION_EVENT,
  firstSessionDone,
  clearStashedInstallEvent,
  installDismissed,
  isIOSAgent,
  offersInstallOn,
  onInstallOffer,
  rememberInstallDismissed,
  requestInstall,
  type BeforeInstallPromptEvent,
} from "@/lib/install-boot";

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
    // worth catching, and this side alone decides when to ask.
    if (firstSessionDone()) return arm();

    // Not yet — but this banner is mounted on the very screen the first card
    // is rated on, and that rating is the best moment there will be to ask.
    // Reading the flag once at mount meant never hearing it get set: the
    // student finished studying with the offer stashed and nothing drawn, and
    // was asked on some later load if at all. lib/install-boot.ts announces
    // the flag the moment it flips.
    let disarm: (() => void) | undefined;
    const onFirstSession = () => {
      window.removeEventListener(FIRST_SESSION_EVENT, onFirstSession);
      if (firstSessionDone()) disarm = arm();
    };
    window.addEventListener(FIRST_SESSION_EVENT, onFirstSession);
    return () => {
      window.removeEventListener(FIRST_SESSION_EVENT, onFirstSession);
      disarm?.();
    };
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
  // returning student lands on — the first is a sign-up with no room for a
  // second thing to press, the second is where the offer belongs.
  const visible = show && offersInstallOn(pathname, signedIn);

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
      {/* It wraps, because four things share 264px on a 320px phone and only
          one of them is text. The icon, the Install button and the dismiss
          cross are all `shrink-0` and rightly so — each is already its own
          minimum — which left the words with whatever remained: a 59.6px
          column, and `overflow-wrap: break-word` in app/globals.css then did
          the only thing left to it and broke "schnelleren" across two lines.
          Seven lines of hint, a banner 189.5px tall, and a quarter of the
          screen spent on an offer. Wrapped, the sentence gets 210px and two
          lines; the buttons travel together on a second row rather than one at
          a time, because they wrap by the group's width and not their own. */}
      <div
        className="pointer-events-auto rounded-xl p-4 flex flex-wrap items-center gap-3"
        style={{
          background: S.surface,
          border: `1px solid ${S.border}`,
          animation: "splashRise 0.3s var(--ease-out) both",
        }}
        role="region"
        aria-label={t("pwa.installStydra")}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- fixed 40px local icon in a transient banner; next/image adds no value at this size. */}
        <img src="/icon-192.png" alt="" className="h-10 w-10 rounded-lg shrink-0" />
        {/* `basis-40` is the width below which this is not worth wrapping for:
            asked for 160px the row cannot seat the buttons beside it and puts
            them on their own line, and the `flex-1` then hands the whole of
            the first line back to the words. */}
        <div className="flex-1 basis-40 min-w-0">
          <p className="text-sm font-semibold" style={{ color: S.text }}>{t("pwa.getTheApp")}</p>
          <p className="text-xs leading-snug" style={{ color: S.muted }}>
            {isIOS
              ? t("pwa.iosHint")
              : t("pwa.installHint")}
          </p>
        </div>
        {/* One box, so Install and the cross break to the next line together and
            the cross is never left stranded on a row of its own. `ml-auto` is
            what keeps them against the right edge once they get there; on a
            line they share with the text it is inert, because `flex-1` has
            already taken the free space it would have eaten. */}
        <div className="flex shrink-0 items-center gap-3 ml-auto">
          {!isIOS && (
            <button
              onClick={install}
              className="btn-glow px-4 py-2 text-xs shrink-0"
            >
              {t("pwa.install")}
            </button>
          )}
          <button
            onClick={dismiss}
            aria-label={t("common.dismiss")}
            className="shrink-0 h-7 w-7 rounded-lg flex items-center justify-center text-sm"
            style={{ color: S.muted, border: `1px solid ${S.border}` }}
          >
            <Icon name="x" size={16} weight={2} />
          </button>
        </div>
      </div>
    </div>
  );
}
