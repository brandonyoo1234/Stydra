"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { S } from "@/lib/theme-tokens";
import { NavLogo } from "@/components/NavLogo";
import LanguageSelector from "@/components/LanguageSelector";
import { PushAsk } from "@/components/PushAsk";
import { NewTabLink } from "@/components/NewTabLink";
import { Icon } from "@/components/Icon";
import { useI18n } from "@/app/language-provider";
import { browserOffersCalendarFile, reviewCalendarLink } from "@/lib/calendar-link";
import { isIOSAgent, markFirstSessionDone } from "@/lib/install-boot";
import { isInAppBrowser } from "@/lib/webview";
import { SITE_ORIGIN } from "@/lib/public-pages";
import { signInHref } from "@/lib/safe-path";
import { splitAddress } from "@/lib/account-address";
import {
  decideArrival,
  forgetHandoffFragment,
  HANDOFF_DEFAULT_NEXT,
  parseHandoff,
  readHandoffFragment,
  redeemHandoff,
  type Arrival,
  type Handoff,
} from "@/lib/handoff";

/**
 * The real browser's side of "Open in Safari/Chrome" (lib/handoff.ts).
 *
 * The layout's script has already taken the fragment off the address. This
 * page decides what it means, once — `decideArrival` has the cases: signed in
 * already, another account here (asked, never switched silently), or the token
 * spent, with a refused one headed to the sign-in page for where the link was.
 *
 * Signed in, it offers what the in-app browser could not: the reminder
 * permission, the iOS home-screen line, and the next review in a calendar —
 * then the way on to the page the student pressed from.
 */

type Phase = { phase: "checking" } | Arrival | { phase: "switching"; handoff: Handoff };

/**
 * The shell read "signed out" from storage when this document loaded, and a
 * write from this same tab never raises `storage` here. Raising it is what
 * lib/auth-hint's subscribers are waiting for; nothing else listens to it.
 */
function announceSignIn() {
  try {
    window.dispatchEvent(new StorageEvent("storage"));
  } catch {
    // An old engine without the constructor: the shell catches up on the
    // next navigation instead.
  }
}

/**
 * One decision per fragment. React may run the effect twice for one mount, and
 * a token is good once: the second run has to get the first run's answer, not
 * a second `verifyOtp` that GoTrue will refuse and that would then read as an
 * expired link to somebody who was just signed in.
 */
const decided = new Map<string, Promise<Arrival>>();

function arrive(fragment: string): Promise<Arrival> {
  let outcome = decided.get(fragment);
  if (!outcome) {
    outcome = decideArrival(fragment, supabase.auth, announceSignIn).catch(
      (): Arrival => ({ phase: "expired", next: parseHandoff(fragment).next }),
    );
    decided.set(fragment, outcome);
  }
  return outcome;
}

export default function ContinuePage() {
  const { t } = useI18n();
  const [state, setState] = useState<Phase>({ phase: "checking" });

  useEffect(() => {
    let alive = true;
    const fragment = readHandoffFragment(window);
    void arrive(fragment).then((outcome) => {
      // Spent or refused, it has no more use on this page.
      forgetHandoffFragment(window);
      if (alive) setState(outcome);
    });
    return () => {
      alive = false;
    };
  }, []);

  async function switchAccount(h: Handoff) {
    setState({ phase: "switching", handoff: h });
    const outcome = await redeemHandoff(h, supabase.auth, announceSignIn).catch(
      (): Arrival => ({ phase: "expired", next: h.next }),
    );
    setState(outcome);
  }

  return (
    <div className="min-h-screen font-sans" style={{ background: S.bg, color: S.text }}>
      <nav className="mx-auto flex max-w-md items-center justify-between px-6 py-4 sm:py-6">
        <Link href="/" className="relative tap flex min-w-0 items-center gap-2">
          <NavLogo size={40} />
          <span className="truncate text-xl font-semibold tracking-tight font-display">Stydra</span>
        </Link>
        <LanguageSelector />
      </nav>

      <main id="main" tabIndex={-1} className="mx-auto max-w-md px-6 pb-24">
        {(state.phase === "checking" || state.phase === "switching") && (
          <p className="mt-12 text-sm" style={{ color: S.muted }} role="status">
            {t("growth.handoff.checking")}
          </p>
        )}

        {state.phase === "expired" && (
          <div className="panel mt-6 p-6 sm:mt-12 sm:p-8">
            <h1 className="font-display text-2xl sm:text-3xl font-bold">{t("growth.handoff.expired")}</h1>
            <Link
              href={signInHref(state.next)}
              className="btn-glow mt-6 inline-flex min-h-11 items-center justify-center px-5 py-2.5 text-sm"
            >
              {t("common.signIn")}
            </Link>
          </div>
        )}

        {state.phase === "other" && (
          <div className="panel mt-6 p-6 sm:mt-12 sm:p-8">
            <h1 className="font-display text-2xl sm:text-3xl font-bold">{t("growth.handoff.otherTitle")}</h1>
            <p className="mt-3 text-base leading-relaxed" style={{ color: S.prose }}>
              {t("growth.handoff.otherBody")}
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <button
                data-switch
                onClick={() => void switchAccount(state.handoff)}
                className="btn-glow min-h-11 px-5 py-2.5 text-sm"
              >
                {t("growth.handoff.switch")}
              </button>
              <Link
                href={HANDOFF_DEFAULT_NEXT}
                className="btn-ghost inline-flex min-h-11 items-center justify-center px-5 py-2.5 text-sm"
              >
                {t("growth.handoff.stay")}
              </Link>
            </div>
          </div>
        )}

        {state.phase === "ready" && <SignedIn userId={state.userId} email={state.email} next={state.next} day={state.day} />}
      </main>
    </div>
  );
}

/**
 * Signed in, in a browser that keeps it. Mounted only once the session is
 * read, so the questions below are asked of a real browser, never of the
 * server render.
 */
function SignedIn({
  userId,
  email,
  next,
  day,
}: {
  userId: string;
  email: string | null;
  next: string;
  day: string | null;
}) {
  const { locale, t } = useI18n();
  // The same question components/SessionNextSteps asks, the same way: the
  // home-screen line is for iOS in a real browser tab, and untrue anywhere
  // else, including the app already installed.
  const [iosHint] = useState(
    () =>
      typeof navigator !== "undefined" &&
      isIOSAgent(navigator.userAgent) &&
      !isInAppBrowser(navigator.userAgent) &&
      !(
        window.matchMedia("(display-mode: standalone)").matches ||
        (navigator as unknown as { standalone?: boolean }).standalone === true
      ),
  );
  // The install banner waits for a session on this device, and the one that
  // led here happened in the in-app browser, whose storage this browser does
  // not share — so a student who studied there and pressed across arrived as
  // brand new, and was not offered the install in the one browser of the two
  // that can do it. Carrying the account across is carrying the session.
  // The offer itself waits for the screen Continue leads to
  // (`offersInstallOn` in lib/install-boot.ts): this one already asks for
  // reminders, and on a short phone the banner sat on top of Continue.
  useEffect(() => {
    markFirstSessionDone();
  }, []);
  // The event opens the pack's study screen, as the session's own calendar
  // link does: the press is days away, and it is for studying.
  const back = /^\/pack\/[^/?#]+$/.test(next) ? `${next}?study=1` : next;
  // Safari on an iPhone gets the calendar file, with its alarm, and everything
  // else Google's page (`reviewCalendarLink`). This is the screen that needs
  // it most: the student who lands here just left Instagram's browser for
  // Safari, and on that phone Google's page is a sign-in. Decided in a lazy
  // initialiser — this component mounts in the browser only — so the row is
  // drawn once, at the height it keeps.
  const [appleFile] = useState(browserOffersCalendarFile);
  const address = email ? splitAddress(email) : null;
  const review = day
    ? reviewCalendarLink(
        { title: t("pack.calendarReviewTitle", { pack: "Stydra" }), day, path: back, origin: SITE_ORIGIN, locale },
        appleFile,
      )
    : null;

  return (
    <div className="panel mt-6 p-6 sm:mt-12 sm:p-8">
      <h1 className="font-display text-2xl sm:text-3xl font-bold">{t("growth.handoff.signedIn")}</h1>
      {/* As whom. The link signed this browser in without asking, and it may
          not be the reader's own: the address is the one thing on the screen
          that says whose account the notes and the purchase land on. Bare,
          so there is nothing to translate; one line, cut by CSS, and
          left-to-right in every language. Cut in the name, never the
          domain: on a narrow phone the "@school.edu" is what tells one
          account of the reader's from another (lib/account-address). */}
      {email && (
        <p data-account dir="ltr" title={email} className="mt-2 flex min-w-0 text-sm" style={{ color: S.muted }}>
          {address ? (
            <>
              <span className="min-w-0 truncate">{address.local}</span>
              <span className="min-w-0 max-w-[70%] shrink-0 truncate">{address.domain}</span>
            </>
          ) : (
            <span className="min-w-0 truncate">{email}</span>
          )}
        </p>
      )}
      <p className="mt-3 text-base leading-relaxed" style={{ color: S.prose }}>
        {t("growth.handoff.signedInBody")}
      </p>

      <PushAsk userId={userId} className="mt-6" />

      {iosHint && (
        <p className="mt-4 text-sm" style={{ color: S.muted }}>
          {t("pwa.getTheApp")} — {t("pwa.iosHint")}
        </p>
      )}

      {/* A plain anchor in this tab for the file: Safari answers it with its
          own "Add to Calendar" sheet over this page, and a new tab would be a
          blank one left behind it. 44px tall, as on the pack's summary. */}
      {review?.kind === "file" && (
        <a
          href={review.href}
          className="relative tap mt-4 flex min-h-11 items-center gap-1.5 text-sm underline"
          style={{ color: S.primary }}
        >
          <Icon name="plus" size={14} /> {t("pack.addReviewToAppleCalendar")}
        </a>
      )}
      {review?.kind === "google" && (
        <NewTabLink
          href={review.href}
          className="relative tap mt-4 flex items-center gap-1.5 text-sm underline"
          style={{ color: S.primary }}
        >
          <Icon name="plus" size={14} /> {t("pack.addReviewToCalendar")}
        </NewTabLink>
      )}

      <Link
        data-continue
        href={next}
        className="btn-glow mt-6 inline-flex min-h-11 w-full items-center justify-center px-5 py-2.5 text-sm"
      >
        {t("growth.handoff.continue")}
      </Link>
    </div>
  );
}
