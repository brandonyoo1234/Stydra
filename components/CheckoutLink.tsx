"use client";

import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore, type ComponentType, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { loadSupabase } from "@/lib/supabase-lazy";
import { S } from "@/lib/theme-tokens";
import { copyText, reportCopy, type CopyState } from "@/lib/clipboard";
import { billingFor, checkoutUrl, firstPaymentUsd, type Billing, type CheckoutMeta, type PaidPlan } from "@/lib/checkout";
import { useSingleFlight } from "@/lib/single-flight";
import { markUpgradeStarted } from "@/lib/plan-refresh";
import { rememberCheckoutOrigin } from "@/lib/checkout-origin";
import { hereNow, signInHref } from "@/lib/safe-path";
import { NewTabLink } from "@/components/NewTabLink";
import { listPriceUsd } from "@/lib/plan";
import { track } from "@/lib/pixel-boot";
import { readCookie } from "@/lib/funnel";
import { useInAppBrowser } from "@/lib/use-in-app-browser";
import { buyBlocked, NOT_PENDING, paidPending, type PaidPending } from "@/lib/paid-pending";
import { PAID_ARRIVAL_FORGOTTEN } from "@/lib/paid-arrival";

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

/** The server has no tab and no receipt: every button is drawn, and hydrates, as a button. */
function serverPaidPending(): PaidPending {
  return NOT_PENDING;
}

/**
 * Has a receipt already brought this account to this browser, with the plan still
 * on its way? Read the way the cookies below are read, and for the same
 * reason: the record is in the browser's storage, the server has none, and the first
 * client render has to produce the markup the server sent. React hydrates
 * against `serverPaidPending` and re-reads here straight after.
 *
 * The record is written and forgotten by the home (app/signed-in-home.tsx),
 * which is another page, and most screens that draw a button mount after the
 * write. Not all of them: see `subscribePaidPending`.
 */
function usePaidPending(userId: string | null | undefined): PaidPending {
  return useSyncExternalStore(subscribePaidPending, () => paidPending(userId), serverPaidPending);
}

/**
 * The moments a page that was drawn before the receipt can learn of it.
 *
 * Storage does not announce a write made in the same tab, so there is no
 * event that is the record itself. What there is: the page being shown again
 * (`pageshow`, which is the back/forward cache handing back a screen exactly
 * as it was left, Buy button and all, after Back through the receipt), the
 * tab or the window coming back to the front (`visibilitychange`, `focus`),
 * and another tab changing storage (`storage`). At each of them React reads
 * the snapshot again, and a button whose account has paid since becomes the
 * sentence.
 *
 * This and not only the refusal on the press below, because a middle-click
 * and a cmd-click open the href without a click event for anybody to refuse.
 *
 * And one moment that is this file's own: a press that was refused (see
 * `press` in CheckoutLink). The link that was pressed knows the account has
 * paid, and every other Buy link on the screen is as stale as it was, so the
 * refusal tells them all (`reaskPaidPending`) and /upgrade is not left saying
 * the payment is received beside a live link to the other plan.
 *
 * And one that runs the other way: a plan read on this screen found the
 * account paid and dropped the record (lib/paid-forget.ts), in this tab, which
 * `storage` does not report. It says so by name, and a sentence that outlived
 * its record goes.
 *
 * Exported for tests/paid-pending-no-buy.test.ts, which has no browser to
 * fire these in.
 */
const reaskers = new Set<() => void>();

function reaskPaidPending(): void {
  for (const onChange of [...reaskers]) onChange();
}

export function subscribePaidPending(onChange: () => void): () => void {
  reaskers.add(onChange);
  window.addEventListener("pageshow", onChange);
  window.addEventListener("focus", onChange);
  window.addEventListener("storage", onChange);
  window.addEventListener(PAID_ARRIVAL_FORGOTTEN, onChange);
  document.addEventListener("visibilitychange", onChange);
  return () => {
    reaskers.delete(onChange);
    window.removeEventListener("pageshow", onChange);
    window.removeEventListener("focus", onChange);
    window.removeEventListener("storage", onChange);
    window.removeEventListener(PAID_ARRIVAL_FORGOTTEN, onChange);
    document.removeEventListener("visibilitychange", onChange);
  };
}

/**
 * The sentence that stands where a buy button would have, for an account that
 * has paid (components/PaidPendingLine.tsx). Fetched when it is first owed and
 * not before: this file is in the first scripts of every screen that sells
 * anything, and the sentence is drawn for one hour of one account. Until it
 * arrives nothing is drawn, which is the safe half of the change already: the
 * button is gone.
 *
 * And if it never arrives, nothing goes on being drawn. A tab older than the
 * last deploy asks for a file that is no longer served, and a phone between
 * two networks gets no answer; a lazy component whose import rejected throws
 * on every render, there is no boundary between here and the route's crash
 * screen, and this is drawn on every selling page in the minutes after
 * somebody paid.
 */
const PaidPendingLine = lazy(() =>
  import("@/components/PaidPendingLine")
    .then((m): { default: ComponentType<{ late: boolean }> } => ({ default: m.PaidPendingLine }))
    .catch(() => ({ default: () => null })),
);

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
 * The value is derived from `PRICE_USD[plan]`, from lib/plan.ts, and never a
 * number written here. A price typed into an analytics call is a price that
 * goes on drifting from the one being charged, and the number it puts into an
 * ad account's return-on-spend is a number nobody can trace.
 *
 * Derived, specifically, through `firstPaymentUsd` — the same function
 * `settledUsd` in lib/purchase.ts puts through the Purchase — because every
 * checkout this app opens carries LAUNCH30 and opens at 30% off. This used to
 * report the list price while the Purchase reported the discounted one, so an
 * InitiateCheckout of $7.99 was followed by a Purchase of $5.59 for the same
 * buyer. Meta reads that pair against each other, and two different numbers
 * for one purchase read as a broken integration rather than a cheap product.
 * One function so the two can no longer disagree: change the discount and both
 * events move together, in the same deploy.
 *
 * This is intent, not revenue. The Purchase that settles is sent by the Lemon
 * Squeezy webhook, which is the only thing in this system that knows a payment
 * went through — and which knows the actual amount, so it prefers that over
 * this arithmetic when it has it.
 */
function recordCheckout(
  plan: PaidPlan,
  userId: string,
  email?: string | null,
  billing: Billing = "monthly",
  surface?: string,
): void {
  track("initiate_checkout", {
    userId,
    email: email ?? undefined,
    value: firstPaymentUsd(listPriceUsd(plan, billing)),
    currency: "USD",
    // Which offer was pressed. See the `surface` prop below: this is the
    // other half of shown→checkout, and it is the half that makes the rate
    // divisible by anything.
    refusalCode: surface,
  });
}

export function CheckoutLink({
  plan,
  userId,
  email,
  billing = "monthly",
  surface,
  alt = false,
  className,
  style,
  children,
}: {
  plan: PaidPlan;
  /** The buyer, when the screen already knows them. Null means "look it up on click". */
  userId: string | null | undefined;
  email?: string | null;
  /**
   * Which offer this button belongs to, carried into the funnel row.
   *
   * `upgrade_shown` fires from ten screens under one name, and `path`
   * separates only some of them — `/upload` draws the quota prompt and the
   * last-free-pack line, `/pack/[id]` draws the under-cards panel and the
   * recall summary. So "which surface produces checkouts" was a question the
   * table could not answer, in either the numerator or the denominator. The
   * impressions name themselves through `useFunnelOnce`; this is the other
   * half, and it is the half that makes the rate divisible by anything.
   *
   * The label rides in `refusalCode`, which is unconstrained `text` on every
   * row and already accepted by the ingest route on any event — lib/funnel.ts
   * and db/funnel-events.sql both say what overloading it costs. A `surface`
   * column would be cleaner and is a migration, and a migration is an owner
   * action; this ships the same answer today.
   *
   * Optional, and a plain string rather than a union, on purpose. A button
   * that does not name itself reports exactly what it always reported and its
   * row is still readable by `path`: a coarser row, not a broken one.
   */
  surface?: string;
  /**
   * Which period to buy. Defaults to the month, so every button that has
   * never heard of the year keeps opening the link it always opened — and
   * `billingFor` puts a yearly ask back on the month wherever there is no
   * yearly variant configured, so the href and the price below can never
   * disagree about which one this is.
   */
  billing?: Billing;
  /**
   * A second way to buy, drawn under a button that is itself a CheckoutLink:
   * the yearly line (components/YearlyAlt.tsx). For an account that has just
   * paid, the button above becomes the sentence and this draws nothing, so the
   * sentence is not printed twice, one under the other. Every refusal still
   * applies to it; it only leaves the saying to its neighbour.
   */
  alt?: boolean;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  const [pending, setPending] = useState(false);
  // The account a press resolved, when the screen did not know it and that
  // account turned out to have paid already: see the refusal in `go` below.
  const [paidBuyer, setPaidBuyer] = useState<string | null>(null);
  const inApp = useInAppBrowser();
  const period = billingFor(plan, billing);
  // Has this account just paid? Then nothing below may lead to a checkout.
  const paid = usePaidPending(userId ?? paidBuyer);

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
      //
      // The client is asked for on the press rather than imported at the top
      // of the file, because /upgrade draws this button for a signed-out
      // reader and the import put the auth SDK in front of that page's first
      // paint. Wherever the client is already loaded (every signed-in screen)
      // this resolves at once. Where the file cannot be fetched, the press
      // goes where it goes when no session is found: the sign-in page, which
      // sends a signed-in student straight back here.
      const supabase = await loadSupabase().catch(() => null);
      const user = supabase ? (await supabase.auth.getSession()).data.session?.user : undefined;
      if (user) {
        // The same refusal as the anchor's, at the last moment it can be made:
        // this screen did not know its viewer, so only now is there an id to
        // ask the record about. They have paid and the plan is on its way; the
        // button gives way to the sentence and nothing is opened, marked or
        // reported.
        if (buyBlocked(user.id)) {
          setPaidBuyer(user.id);
          return;
        }
        // The plan-refresh listener spots a purchase by the href of the anchor
        // that was clicked (lib/use-plan-refresh.ts), and there is no anchor on
        // this path. Marking it by hand means someone who comes back to a page
        // restored from the back/forward cache still gets the post-checkout
        // poll instead of a stale Free badge.
        markUpgradeStarted();
        recordCheckout(plan, user.id, user.email, period, surface);
        rememberCheckoutOrigin(user.id, hereNow());
        window.location.href = checkoutUrl(plan, user.id, user.email, metaCookies(), period);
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

  // Before either branch, so no href to the checkout is built, let alone
  // drawn, for an account whose payment has already arrived.
  if (paid !== NOT_PENDING) return alt ? null : <Suspense fallback={null}><PaidPendingLine late={paid === "late"} /></Suspense>;

  if (userId) {
    const href = checkoutUrl(plan, userId, email, meta, period);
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
     *
     * Beside it, the page this press came from (lib/checkout-origin.ts), so
     * the home the receipt sends them to can offer the way back to it.
     *
     * Before either, the record is asked once more. This anchor carries its
     * href in the markup, and the render that put it there may be older than
     * the receipt: a page handed back by the back/forward cache, a tab left
     * open on /upgrade while the payment was made in another. The other two
     * ways to a checkout ask on the press (`go` above, `copy` below) and so
     * does this one. An account that has paid goes nowhere, nothing is marked
     * or reported, and every Buy link on the screen is told to read the
     * record again, which draws the sentence where this one was.
     */
    const press = (e: MouseEvent<HTMLAnchorElement>) => {
      if (buyBlocked(userId)) {
        e.preventDefault();
        reaskPaidPending();
        return;
      }
      markUpgradeStarted();
      recordCheckout(plan, userId, email, period, surface);
      rememberCheckoutOrigin(userId, hereNow());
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

/**
 * The same checkout, as a link the student can hand to whoever holds the card.
 *
 * This is not a second way to pay. It is the one already documented in
 * lib/checkout.ts made reachable: the URL carries
 * `checkout[custom][user_id]`, the webhook matches the payment to that id, and
 * the plan lands on this account whatever device the form was filled in on. A
 * parent opening the link on their own phone upgrades the student correctly
 * today — there was simply no way to give it to them. The buttons above
 * navigate *this* device to the form, and the audience these ads buy is
 * teenagers: META-ADS-BATCH-1.md's "11pm, exam at 9" does not have a card.
 *
 * What it must not become is a way of putting a purchase in front of somebody
 * who has not asked for one. So: nothing is sent by this app, nothing is
 * pre-filled with a name that is not the account holder's, nothing claims the
 * payer has agreed to anything, and the sentence under the button says plainly
 * what the link is before it is copied. The student sends it themselves, in
 * their own message, or it does not go.
 *
 * `userId` is required and not nullable here, unlike the button above. The
 * "resolve it on the click" path exists so a press can still navigate; there
 * is no equivalent for a string that has to be *correct* before it leaves the
 * device, and a checkout URL without an id is a payment that cannot be
 * matched to anyone. A screen that does not know its viewer yet renders
 * nothing.
 *
 * The labels are props rather than a `useI18n()` in here, because this file is
 * imported by every screen that sells anything and none of the rest of it
 * needs the dictionary.
 */
export function CopyCheckoutLink({
  plan,
  userId,
  email,
  billing = "monthly",
  surface,
  label,
  copied,
  failed,
  note,
  className,
  style,
}: {
  plan: PaidPlan;
  /** The buyer this link upgrades. Required: see the note above. */
  userId: string;
  email?: string | null;
  /** The period the button beside this one is offering. See CheckoutLink. */
  billing?: Billing;
  /**
   * Which offer this link was copied from. See CheckoutLink's own `surface`.
   *
   * The copy reports an `initiate_checkout` like the other two branches, so
   * leaving it unlabelled would put this third path — the one the docblock
   * above calls the way a teenager pays — into the unattributed bucket while
   * the buttons beside it named themselves.
   */
  surface?: string;
  /** At rest, after a successful copy, and after a refused one. */
  label: string;
  copied: string;
  failed: string;
  /** The one true sentence about what the link does. Always drawn. */
  note: string;
  className?: string;
  style?: CSSProperties;
}) {
  const [state, setState] = useState<CopyState>("idle");
  // Held only to put on screen when the clipboard refused it — see below.
  const [refused, setRefused] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  const paid = usePaidPending(userId);

  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);

  async function copy() {
    // The press asks again, as the button above does on its own late path: a
    // page restored from the back/forward cache was drawn before the receipt
    // came to this tab, and a second checkout for an account that has paid is
    // not handed to anybody. And it says so to every link on the screen, this
    // button among them: a press that did nothing and left the button drawn
    // reads as a broken button, and the next render takes it away.
    if (buyBlocked(userId)) {
      reaskPaidPending();
      return;
    }
    // Built on the press and not during the render, for the reason the anchor
    // above uses `useSyncExternalStore`: the cookies do not exist on the
    // server. Nothing about this URL is in the markup, so there is no
    // hydration mismatch to avoid — and a press is the last moment Meta's two
    // cookies and this browser's user agent are readable at all.
    const period = billingFor(plan, billing);
    const href = checkoutUrl(plan, userId, email, metaCookies(), period);
    const ok = await copyText(href);
    // The third branch, and it reports like the other two.
    //
    // `recordCheckout`'s own note above says why both of the others were
    // instrumented — half the branches is a conversion rate over a
    // self-selected half of the buyers — and this one was left out of that
    // count while /upgrade renders it under both paid cards. It is not a minor
    // path: the docblock on this component says the audience these ads buy is
    // teenagers, and handing the link to whoever holds the card is the way that
    // audience pays. Reporting nothing here makes the one buying path they have
    // invisible to Meta and to the funnel table, so the campaign optimises
    // towards the half of the audience that already has a card.
    //
    // Only on the successful copy: `href` is on this device's clipboard, which
    // is this device initiating that checkout. The URL is byte-identical to the
    // one the anchor navigates to, built from the same `checkoutUrl` call with
    // the same cookies, so the value, the event id and the deduplication are
    // the ones the other two branches already send — nothing new is claimed and
    // no second name is invented. A refused copy reports nothing, because
    // nothing left the page.
    if (ok) recordCheckout(plan, userId, email, period, surface);
    // Every other copy button in this app can say "Copy failed" and stop,
    // because the thing it copies is on screen beside it. This one is the only
    // route to a URL nothing else displays, so a refusal has to produce the
    // link itself rather than an apology for not having produced it.
    setRefused(ok ? null : href);
    reportCopy(timer, setState, ok ? "ok" : "failed");
  }

  // This account has paid and the plan is on its way: there is no checkout to
  // hand to whoever holds the card. Nothing is drawn, and not the sentence a
  // second time: this sits under a CheckoutLink on the one screen that draws
  // it (/upgrade), and that button has already become the sentence.
  if (paid !== NOT_PENDING) return null;

  return (
    <div className={className} style={style}>
      <button
        type="button"
        onClick={() => void copy()}
        className="btn-ghost relative tap mt-3 w-full px-3 py-1.5 text-xs"
        style={{ minHeight: 40 }}
      >
        {state === "ok" ? copied : state === "failed" ? failed : label}
      </button>
      <p className="mt-1.5 text-xs leading-relaxed" style={{ color: S.prose }}>{note}</p>
      {state === "failed" && refused !== null && (
        // Read-only and selected on focus, which is the manual copy the
        // message above just asked for. `inputMode="none"` so a phone does not
        // open a keyboard for a field nobody types into.
        <input
          readOnly
          // Named rather than identified: both paid cards on /upgrade render
          // one of these, and two elements answering to the same `id` is a
          // page that lies to every lookup after it. It has to be nameable at
          // all because tests/keyboard-hints.test.ts keys its census of every
          // field on a name, and a field it cannot name is one nobody has
          // ruled on.
          name="checkout-link"
          inputMode="none"
          aria-label={label}
          value={refused}
          onFocus={(e) => e.currentTarget.select()}
          className="mono mt-1.5 w-full rounded-lg px-2 py-1.5 text-xs"
          style={{ background: S.bg, border: `1px solid ${S.border}`, color: S.text }}
        />
      )}
    </div>
  );
}
