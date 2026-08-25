"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import { supabase } from "@/lib/supabase";
import { checkoutUrl, type PaidPlan } from "@/lib/checkout";
import { useSingleFlight } from "@/lib/single-flight";
import { markUpgradeStarted } from "@/lib/plan-refresh";
import { hereNow, signInHref } from "@/lib/safe-path";
import { NewTabLink } from "@/components/NewTabLink";
import { PRICE_USD } from "@/lib/plan";
import { track } from "@/lib/pixel-boot";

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
        window.location.href = checkoutUrl(plan, user.id, user.email);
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
    return (
      <NewTabLink
        href={checkoutUrl(plan, userId, email)}
        onClick={() => recordCheckout(plan, userId, email)}
        className={className}
        style={style}
      >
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
