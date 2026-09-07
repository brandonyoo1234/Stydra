"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { authHint } from "@/lib/auth-hint";
import { showsBottomNav } from "@/lib/bottom-nav";
import { bootPixel, readConsent, setConsent, type ConsentState } from "@/lib/pixel-boot";

/**
 * The question, for the only visitors this app is required to ask.
 *
 * Stage 1 put the rule in one place — `consentFrom` in lib/funnel.ts — and
 * wired the three readers to it: the pre-hydration script that decides whether
 * Meta's library loads at all, the events route that decides whether a beacon
 * becomes a row, and `readConsent()` here. "pending" is the single state that
 * means *nobody has answered and somebody has to*, and it is reachable only
 * behind the region cookie proxy.ts writes from `x-vercel-ip-country`. So this
 * renders nothing for the overwhelming majority of an ad campaign's traffic,
 * and the strip is not a tax on the funnel it protects.
 *
 * Two things it must not do, both of them funnel-shaped rather than legal:
 *
 * It must not move the page. /try is a paste box and a stream, and the whole
 * ad spend is on getting a stranger to the end of that stream; a bar that
 * reflows the layout the moment the region cookie lands would push the box
 * under the fold on the one screen that matters. `position: fixed` is the
 * requirement, not the styling choice.
 *
 * But fixed with nothing reserved under it is a bar that sits *on top of* the
 * controls at the bottom of a short page, and on a 375x600 webview it does:
 * measured, it covered the whole of /upgrade's Get Pro button and most of
 * /try's "use sample notes". The bottom nav has had a reserve since it was
 * built — `.has-bottom-nav` in app/globals.css — and this is the same reserve
 * for the same reason. It is padding at the end of the document rather than a
 * shove upward, so nothing on screen jumps when the strip appears; what it
 * buys is that every control can be scrolled clear of the bar instead of
 * being trapped beneath it. Moving the strip somewhere quieter was the other
 * option and is the worse one: a consent notice that can be scrolled past
 * unseen has not been shown.
 *
 * And it must not sit on top of the signed-in bottom nav, which is also fixed,
 * also at the bottom, and also only there sometimes. Rather than measuring the
 * DOM for it, this asks the same two questions app/loading-wrapper.tsx asks —
 * lib/bottom-nav.ts's `showsBottomNav`, and the 767px the `md:` prefix means —
 * so the bar and the reserve under it cannot drift apart.
 */
export default function ConsentStrip() {
  const { t } = useI18n();
  const pathname = usePathname();
  const [state, setState] = useState<ConsentState | null>(null);
  const [overNav, setOverNav] = useState(false);
  const barRef = useRef<HTMLDivElement | null>(null);

  // In an effect and not during render: `readConsent()` answers "granted" on
  // the server so that no prerendered page varies by it, which is exactly the
  // answer that would make this component render the wrong thing during
  // hydration. `null` is "not asked yet", and it draws nothing.
  useEffect(() => {
    const narrow = window.matchMedia("(max-width: 767px)");
    const sync = () => {
      setState(readConsent());
      setOverNav(narrow.matches && showsBottomNav(authHint() === "in", pathname));
    };
    sync();
    // Guarded rather than assumed: `MediaQueryList` only grew the
    // EventTarget methods in Safari 14, and this app's ad traffic arrives
    // inside Instagram's webview on whatever phone somebody still has. An
    // exception thrown out of an effect in the root layout takes the whole
    // page with it, and all this listener buys is a strip that re-seats
    // itself when a tablet is rotated across 767px.
    if (typeof narrow.addEventListener !== "function") return;
    narrow.addEventListener("change", sync);
    return () => narrow.removeEventListener("change", sync);
  }, [pathname]);

  /**
   * The room under the bar, so nothing ends up permanently beneath it.
   *
   * Measured rather than hard-coded, because the height is the sentence's:
   * one row of text on a wide screen, two or three at 375px, and German and
   * French run a line longer than English on both. A number written here
   * would be right for one locale at one width.
   *
   * Padding on `<body>` and not on any page's own wrapper: the strip lives in
   * app/layout.tsx outside LoadingWrapper precisely so it survives every
   * client-side navigation, so the reserve has to be somewhere every route
   * shares. It is additive with `.has-bottom-nav`, which is what a signed-in
   * phone needs — the nav's reserve covers the nav, and this covers the bar
   * sitting on top of it.
   *
   * Cleared on the way out, in the same effect that set it. An answered
   * visitor never sees this component again, and leaving a hundred pixels of
   * dead scroll under every page for the rest of the session would be a worse
   * bug than the one being fixed.
   *
   * A hook, so it is above the `return null` below and runs in the same order
   * on every render; `barRef.current` is null on the renders that draw
   * nothing, which is the whole of the condition.
   */
  useEffect(() => {
    const bar = state === "pending" ? barRef.current : null;
    if (!bar) return;
    const body = document.body.style;
    const apply = () => {
      body.paddingBottom = `${bar.offsetHeight}px`;
    };
    apply();
    // Guarded the same way the media query above is, and for the same
    // audience: ResizeObserver landed in Safari 13.1, and the bar has to be
    // clear of the buttons on the phone that predates it too — it just does
    // not re-measure itself when that phone is rotated.
    if (typeof ResizeObserver !== "function") {
      return () => {
        body.paddingBottom = "";
      };
    }
    const observer = new ResizeObserver(apply);
    observer.observe(bar);
    return () => {
      observer.disconnect();
      body.paddingBottom = "";
    };
  }, [state]);

  // The one gate. "granted" and "denied" are both answers, and an answered
  // visitor is never asked again — `setConsent` writes a cookie and a
  // localStorage copy, and `consentFrom` puts a stored answer above every
  // other signal, including the region that raised the question.
  if (state !== "pending") return null;

  const accept = () => {
    setConsent("granted");
    // The head script parked its loader and did not call it. This is the call.
    bootPixel();
    setState("granted");
  };

  const decline = () => {
    setConsent("denied");
    setState("denied");
  };

  // Identical, deliberately. The two answers are worth the same to us at the
  // moment of asking, and any difference in fill, size or weight between them
  // is the thing regulators call a dark pattern and students call a trick.
  const button = "rounded-full px-4 text-sm font-semibold transition hover:opacity-80 w-full sm:w-auto";
  const buttonStyle = {
    background: S.bg,
    color: S.text,
    border: `1px solid ${S.border}`,
    // 44px, because this is a phone and both of these are one-tap decisions.
    minHeight: 44,
  };

  // z-60 puts it above components/InstallPrompt.tsx, which is also fixed near
  // the bottom and sits at z-55. Two transient bars can be on screen at once,
  // and the one that has to stay readable is the question — the install banner
  // is an offer and carries its own dismiss. Still under the splash (z-80) and
  // the skip link (z-100), neither of which it should outrank.
  return (
    <div
      ref={barRef}
      role="region"
      aria-label={t("consent.label")}
      className="fixed left-0 right-0 z-[60]"
      style={{
        // Above the nav when the nav is drawn, flush to the bottom when it is
        // not. `--safe-bottom` is already inside the nav's own box, so it is
        // added once in each branch and never twice.
        bottom: overNav ? "calc(4rem + var(--safe-bottom))" : 0,
        paddingTop: "0.625rem",
        paddingBottom: overNav ? "0.625rem" : "calc(0.625rem + var(--safe-bottom))",
        paddingLeft: "calc(1rem + var(--safe-left))",
        paddingRight: "calc(1rem + var(--safe-right))",
        background: S.surface,
        borderTop: `1px solid ${S.border}`,
      }}
    >
      <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-x-4 gap-y-2.5">
        {/* Full width on a 375px phone, so the sentence gets its own row and
            the two buttons get a row of equal halves; one row from `sm` up. */}
        <p className="w-full sm:flex-1 sm:w-auto min-w-0 text-xs leading-snug" style={{ color: S.muted }}>
          {t("consent.body")}{" "}
          <Link
            href="/privacy#choices"
            className="underline underline-offset-2"
            style={{ color: S.accent }}
          >
            {t("consent.privacy")}
          </Link>
        </p>
        <div className="flex w-full sm:w-auto shrink-0 items-center gap-2">
          <button type="button" onClick={accept} className={button} style={buttonStyle}>
            {t("consent.accept")}
          </button>
          <button type="button" onClick={decline} className={button} style={buttonStyle}>
            {t("consent.decline")}
          </button>
        </div>
      </div>
    </div>
  );
}
