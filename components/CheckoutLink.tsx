"use client";

import { useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import { checkoutUrl, type CheckoutMeta, type PaidPlan } from "@/lib/checkout";
import { useSingleFlight } from "@/lib/single-flight";
import { markUpgradeStarted } from "@/lib/plan-refresh";
import { hereNow, signInHref } from "@/lib/safe-path";
import { NewTabLink } from "@/components/NewTabLink";
import { PRICE_USD } from "@/lib/plan";
import { track } from "@/lib/pixel-boot";
import { readCookie } from "@/lib/funnel";
import { useInAppBrowser } from "@/lib/use-in-app-browser";

/**
 * Meta's own cookies, read here because here is where they still exist.
 *
 * `_fbp` and `_fbc` are written by the pixel — `_fbc` the moment an ad click
 * lands, `_fbp` on the first page view — and they are what lets Meta join a
 * payment to the ad that produced it. The Purchase is reported by the webhook,
 * from a request that has neither, so they ride through the checkout as custom
 * data and come back on the other side (lib/purchase.ts).
 *
 * Both are null with no pixel configured, and `checkoutUrl` then builds the
 * URL it has always built.
 */
function metaCookies(): CheckoutMeta {
  return { fbp: readCookie("_fbp"), fbc: readCookie("_fbc"), ua: userAgent() };
}

/**
 * The browser's own description of itself, carried for the same reason as the
 * cookies: Meta scores a website event without a user agent as barely matched,
 * and the webhook's request has Lemon Squeezy's, not this one.
 */
function userAgent(): string | null {
  if (typeof navigator === "undefined") return null;
  return navigator.userAgent || null;
}

/**
 * The three values as one string, so React can compare snapshots by identity.
 * Newline-joined: a cookie value never holds one, and neither does a user
 * agent, whereas `|` has been seen in the wild in the latter.
 */
function readMetaCookies(): string {
  return `${readCookie("_fbp") ?? ""}\n${readCookie("_fbc") ?? ""}\n${userAgent() ?? ""}`;
}

/** The server has no cookies and no browser, and says so with a constant. */
function serverMetaCookies(): string {
  return "\n\n";
}

/** Cookies do not announce themselves, and these values never change under us. */
function noSubscription(): () => void {
  return () => {};
}

function parseMetaCookies(snapshot: string): CheckoutMeta {
  const [fbp, fbc, ua] = snapshot.split("\n");
  return { fbp: fbp || null, fbc: fbc || null, ua: ua || null };
}

/**
 * The only way to send someone to Lemon Squeezy.
 *
 * A checkout URL has to carry the buyer's id, because that is the sole thing
 * the webhook matches a payment to an account by. Without it the charge goes
 * through, the webhook logs `unmatched`, and the student who just paid us is
 * still on the free plan with no sign anything went wrong.
 *
 * Every button used to write that risk itself, as `userId ? withUser : bare`.
 * The bare branch is not a degraded path, it's a broken one, and it was the
 * *default* on the screen that matters most: /upload only learned the id after
 * a successful save, so the buttons under "you've used all your free packs"
 * never had it. This component exists so no screen has to decide again.
 *
 * When the id isn't known at render time the button doesn't guess and doesn't
 * disable itself — a dead upgrade button is its own kind of lost sale. It
 * resolves the session on the click instead, which is a local read and fast,
 * and navigates in this tab. `target="_blank"` is deliberately dropped on that
 * path: a window opened after an await is a popup, and browsers block it.
 *
 * Someone with no session at all is sent to sign in first, carrying where they
 * were. There is nothing to attach a payment to yet, and taking their money
 * before there's an account to put the plan on is the exact bug this fixes.
 */
/**
 * Report the checkout, from whichever of the two branches was pressed.
 *
 * Both of them, and not one: the anchor branch is what every screen that knows
 * its viewer renders, and the button branch is what /upload and the walls
 * render, which are the presses most likely to be the first one somebody makes.
 * Instrumenting one branch would measure a self-selected half of the buyers and
 * read as a conversion rate.
 *
 * The value is `PRICE_USD[plan]`, from lib/plan.ts, and never a number written
 * here. A price typed into an analytics call is a price that goes on drifting
 * from the one being charged, and the number it puts into an ad account's
 * return-on-spend is a number nobody can trace.
 *
 * This is intent, not revenue. The Purchase that settles is sent by the Lemon
 * Squeezy webhook, which is the only thing in this system that knows a payment
 * went through.
 */
function recordCheckout(plan: PaidPlan, userId: string, email?: string | null): void {
  track("initiate_checkout", {
    userId,
    email: email ?? undefined,
    value: PRICE_USD[plan],
    currency: "USD",
  });
}

export function CheckoutLink({
  plan,
  userId,
  email,
  className,
  style,
  children,
}: {
  plan: PaidPlan;
  /** The buyer, when the screen already knows them. Null means "look it up on click". */
  userId: string | null | undefined;
  email?: string | null;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const [pending, setPending] = useState(false);
  const inApp = useInAppBrowser();

  // The cookies, read the way a render is allowed to read something outside
  // React.
  //
  // The anchor below carries its href in the markup, and this component is
  // rendered on the server too. Reading a cookie during render answers null
  // there and a value here — a hydration mismatch, on an attribute, and the
  // attribute is the URL somebody is about to be charged through.
  // `useSyncExternalStore` is the shape for exactly this: React renders the
  // server snapshot, hydrates against it, and then re-reads on the client, so
  // the markup agrees and the href still ends up with the cookies in it.
  //
  // The snapshot is a string rather than the object, because React compares
  // snapshots by identity and a fresh object every call is an infinite loop.
  // Nothing subscribes: these two cookies are written by the pixel before this
  // component ever renders and do not change under it.
  const cookieSnapshot = useSyncExternalStore(noSubscription, readMetaCookies, serverMetaCookies);
  const meta = parseMetaCookies(cookieSnapshot);

  // The click resolves a session and then navigates. Without the guard a
  // double-tap starts two lookups and the second one wins the navigation —
  // harmless, but the flag is also what puts the button in its pending state.
  const go = useSingleFlight(async () => {
    setPending(true);
    try {
      // getSession() reads local storage. getUser() is a network round-trip
      // that can transiently answer null, which here would mean bouncing a
      // signed-in student to the sign-in page mid-purchase.
      const { data } = await supabase.auth.getSession();
      const user = data.session?.user;
      if (user) {
        // The plan-refresh listener spots a purchase by the href of the anchor
        // that was clicked (lib/use-plan-refresh.ts), and there is no anchor on
        // this path. Marking it by hand means someone who comes back to a page
        // restored from the back/forward cache still gets the post-checkout
        // poll instead of a stale Free badge.
        markUpgradeStarted();
        recordCheckout(plan, user.id, user.email);
        window.location.href = checkoutUrl(plan, user.id, user.email, metaCookies());
        return;
      }
      window.location.href = signInHref(hereNow());
    } finally {
      // The navigations above leave the page, so this only really runs when one
      // of them didn't happen. Resetting anyway keeps a blocked or cancelled
      // navigation from leaving the button stuck.
      setPending(false);
    }
  });

  if (userId) {
    const href = checkoutUrl(plan, userId, email, meta);
    /**
     * Both marks, on the press, on either branch.
     *
     * `markUpgradeStarted` is what tells the plan poll in
     * lib/use-plan-refresh.ts that the next return to this tab is a return
     * from a checkout. That hook does already catch this anchor by its href,
     * from a capture-phase listener on the document — but that listener is a
     * safety net for links written anywhere in the app, and it is mounted by
     * the root layout, which is a lot of distance between a press and the
     * thing that has to notice it. The mark is idempotent and consumed once,
     * so saying it here as well costs nothing and removes the distance.
     */
    const press = () => {
      markUpgradeStarted();
      recordCheckout(plan, userId, email);
    };

    /**
     * In a webview the checkout replaces this page instead of opening beside
     * it.
     *
     * `target="_blank"` inside Instagram's browser does not do what it does in
     * a browser. Depending on the app and the version it opens a second
     * webview with no address bar and no way back to this one, or it is
     * ignored outright, or it hands the visitor to the system browser where
     * there is no session — and the last of those is a payment that cannot be
     * matched to an account. Same-tab is the boring path and the one that
     * survives: the visitor comes back to this page, the poll above notices,
     * and the plan updates in front of them.
     *
     * The disclosure goes with the new tab, because there is no longer one to
     * disclose. It is the only reason this branch is not a NewTabLink.
     */
    if (inApp) {
      return (
        <a href={href} onClick={press} className={className} style={style}>
          {children}
        </a>
      );
    }

    return (
      <NewTabLink href={href} onClick={press} className={className} style={style}>
        {children}
      </NewTabLink>
    );
  }

  return (
    <button
      type="button"
      onClick={() => void go()}
      aria-busy={pending || undefined}
      className={className}
      style={style}
    >
      {children}
    </button>
  );
}
