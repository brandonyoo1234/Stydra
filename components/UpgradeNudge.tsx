"use client";

import { useEffect, useState } from "react";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { scopedKey } from "@/lib/user-scope";
import { writtenWithin } from "@/lib/dates";
import { nudgeApplies, nudgeShows, nudgeThreshold } from "@/lib/upgrade-nudge";
import { PLAN_CARDS } from "@/lib/plan";
import { CheckoutLink } from "@/components/CheckoutLink";
import { CheckoutTrust } from "@/components/CheckoutTrust";
import { YearlyAlt } from "@/components/YearlyAlt";
import { firstPaymentOf, PRICE_KEY } from "@/lib/launch-price";
import { Icon } from "@/components/Icon";
import { useFunnelOnce } from "@/lib/use-funnel";
import { useOfferVerdict } from "@/lib/use-ai-health";

/**
 * Which offer these rows are about, on both halves of shown→checkout.
 *
 * The card and the dashboard's other price surfaces share one `path`, so the
 * label is the only thing that tells this impression from theirs. See the
 * `surface` prop in components/CheckoutLink.tsx.
 */
const SURFACE = "nudge";

const DISMISS_KEY = "stydra_upgrade_nudge_dismissed_at";
// Re-surface at most once every 7 days after a dismiss, so it nudges without nagging.
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

type Props = {
  /** Whatever the profile row says, which is not necessarily a plan this build
   *  knows — the `=== "free"` in `nudgeApplies` is what makes that safe here. */
  plan: string;
  packsCount: number;
  /**
   * Whose dismissal to remember. Per-account rather than per-browser: on a
   * school computer one student clicking "later" used to silence this for
   * everyone who signed in on that machine for the next week.
   */
  userId: string | null;
  /**
   * The viewer's address, forwarded to the checkout so Lemon Squeezy's form
   * arrives with it filled in. Optional, and null is not a broken state — the
   * URL is simply built without it, which is what this component did until
   * now. Typing an address is the single largest step in that form, and this
   * panel is shown to someone who was not trying to buy anything a moment ago.
   */
  email?: string | null;
  /**
   * Free users who've built at least this many packs are engaged upgrade
   * candidates. Left to the default at the one call site, which is how the
   * deployment's own `NEXT_PUBLIC_UPGRADE_NUDGE_AT` reaches this — a prop is
   * still what the tests pass, because the environment is fixed at build time
   * and a threshold that could only be read from it could only be tested at 3.
   */
  threshold?: number;
  /**
   * Whether the screen around this card has already counted the offer.
   *
   * `upgrade_shown` is the denominator of shown→checkout, so one screen has to
   * write one row. The dashboard fires its own from the render condition that
   * draws its five checkout buttons (app/signed-in-home.tsx), and this card is
   * strictly inside that condition — free plan, past the threshold, and only
   * ever mounted once the plan read has answered — so the card's own event on
   * that screen was a second row for the same impression, halving the rate the
   * pricing surface is judged by. Left `false` by default, because the other
   * host of this card, app/dashboard/page.tsx, holds no `<CheckoutLink` of its
   * own and fires nothing: there this event is the only one there is.
   *
   * It suppresses the count and nothing else. The card still draws, and the
   * checkout still reports `initiate_checkout` from CheckoutLink either way.
   */
  reported?: boolean;
};

/**
 * Contextual, dismissible upgrade prompt for engaged free users.
 *
 * Deliberately value-framed (what Pro unlocks) rather than a hard paywall or a
 * fear-based "you hit your limit" wall — the product is pre-PMF, so the priority
 * is keeping the core loop unblocked while surfacing Pro at a moment the user is
 * clearly getting value (they've built several packs). Renders nothing for
 * non-free plans, for users below the engagement threshold, or once dismissed.
 *
 * The only thing held in state is the dismissal. It used to hold the *answer*
 * — a `hidden` flag that an effect turned off once and nothing ever turned back
 * on — and the props that answer depends on are the two this screen changes
 * under it while it is mounted:
 *
 *  - `plan`, because `usePlanRefresh` exists precisely to notice that a student
 *    came back from Lemon Squeezy having paid, and it reports that by calling
 *    `setPlan` on the home screen this nudge lives on. Nothing remounts. So the
 *    reader who had just bought Pro was still being sold Pro, by a panel headed
 *    "you're in a groove" with a live checkout link reading "$7.99/mo" under
 *    it — one click from a second subscription to what they had already bought,
 *    beside a nav badge that by then said Pro.
 *  - `packsCount`, which falls when packs are deleted, leaving the engagement
 *    claim in the heading describing a library that isn't there any more.
 *
 * So the question is asked of the props on every render (`nudgeShows`) rather
 * than answered once and remembered.
 */
// The default is `nudgeThreshold()` rather than the literal 3 it returns when
// nothing is configured: an owner deciding to ask a pack earlier or later sets
// one variable and redeploys, and nothing here changes. See
// MONETIZATION-DECISION.md for what that decision is between.
export default function UpgradeNudge({
  plan,
  packsCount,
  userId,
  email,
  threshold = nudgeThreshold(),
  reported = false,
}: Props) {
  const { t } = useI18n();
  /** Recently dismissed? `null` until the read below has answered. */
  const [dismissed, setDismissed] = useState<boolean | null>(null);

  const applies = nudgeApplies(plan, packsCount, threshold);

  useEffect(() => {
    // Not the render gate — that is below, on the props. This only decides
    // whether it is worth touching storage on someone's behalf at all.
    if (!applies) return;
    const key = scopedKey(DISMISS_KEY, userId);
    // No account resolved yet: wait for one rather than showing this to nobody
    // in particular, since the dismissal would have nowhere to go.
    if (!key) return;
    try {
      // Through the one reader for a moment this app wrote down, because the
      // `Number(… || 0)` here answered "dismissed" to every value it couldn't
      // read: NaN, and `Date.now() - NaN > SNOOZE_MS` is false, so the nudge
      // stayed hidden — not for a week, for good. Fail-closed on the only
      // place the app asks to be paid, one line above a `catch` that fails
      // open on the same question. See writtenWithin in lib/dates.ts.
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the dismissal from localStorage once; nothing shows until then
      setDismissed(writtenWithin(localStorage.getItem(key), SNOOZE_MS));
    } catch {
      setDismissed(false);
    }
  }, [applies, userId]);

  function dismiss() {
    setDismissed(true);
    const key = scopedKey(DISMISS_KEY, userId);
    if (!key) return;
    try {
      localStorage.setItem(key, String(Date.now()));
    } catch {
      /* ignore quota/private-mode errors — worst case it re-shows next load */
    }
  }

  const shows = nudgeShows(plan, packsCount, threshold, dismissed);

  // Not while the AI is down (lib/use-ai-health.ts), and not until the route
  // has said whether it is. Every line of this card is about what Pro
  // generates, and through an outage the first Generate a new payer presses
  // fails; /upgrade says so beside its prices, and a card on the home screen
  // has no room to. Asked only when the card would be drawn, so a paid plan, a
  // small library and a dismissal still cost no request.
  //
  // The card waits for the answer. Drawn first and taken back on a "down", it
  // was on the dashboard for as long as the route took, with its checkout
  // link, and then the list of packs under it jumped up by its height: on
  // every visit of the outage. It already arrives after the plan, the pack
  // count and the storage read above, so on an ordinary day this is the same
  // one arrival, a cached request later.
  const { clear, counted } = useOfferVerdict(shows);

  // The denominator for nudge→checkout. Fired on the render that shows the
  // card, which is not the mount: `dismissed` is null until a storage read has
  // answered, and this component draws nothing until it has.
  //
  // Nothing reports the dismissal. The taxonomy in lib/funnel.ts is closed and
  // matches a check constraint in db/funnel-events.sql, and inventing an
  // eleventh name for it is a migration, not an instrumentation call. The rate
  // this surface is judged by is shown→checkout either way.
  //
  // `&& !reported` is the de-duplication described on the prop: the screen that
  // already counted this impression passes it, and the count stays one per
  // screen rather than one per component that happens to hold a price.
  //
  // `counted` and not `clear`: `clear` draws the card, and it is also true on
  // 2.5 s of silence from the health route and on an answer the tab heard
  // hours ago, either of which a 503 can take back a moment later. A row
  // written then stays, for a card that was withdrawn. `counted` is `clear`
  // on an answer the route has given (lib/use-ai-health.ts), so a card that
  // is not on screen is never a row, and neither is one drawn on a guess.
  useFunnelOnce("upgrade_shown", shows && counted && !reported, { userId: userId ?? undefined, refusalCode: SURFACE });

  const first = firstPaymentOf("pro", t(PRICE_KEY.pro));

  if (!shows || !clear) return null;

  return (
    <div className="relative rounded-xl p-5 sm:p-6 overflow-hidden"
      style={{
        background: "color-mix(in srgb, var(--primary) 8%, var(--surface))",
        border: `1px solid color-mix(in srgb, var(--primary) 25%, transparent)`,
      }}>
      {/* Full opacity. `opacity-60` on a `--muted` glyph is under the 3:1
          WCAG 1.4.11 asks of a control's icon, and this is the dismiss.

          `z-10`: the row below is `relative` and comes later, so it was
          painted over this button, and its `pr-6`, the room kept clear for
          the X, is padding of the very box that covered it. A press on the
          middle of the X landed on that padding and the card stayed up;
          only Tab and Enter could close it. Nothing in the row is layered,
          so one step is above all of it.

          The `after:` region is what answers a press: 44px each way around
          a 27x36 box that has not moved. 12px right is the card's edge
          (`right-3`, and `overflow-hidden` ends it there); 5px left is
          where the heading's column ends at `p-5` (20 + 24 of `pr-6`, less
          the 12 + 27 this box takes), so it is over no text; 4px up and
          down. tests/upgrade-nudge-dismiss.test.ts adds these up. */}
      <button onClick={dismiss} aria-label={t("common.dismiss")}
        className="absolute top-3 right-3 z-10 rounded-lg p-1.5 after:absolute after:-inset-y-[4px] after:-left-[5px] after:-right-[12px] after:content-['']"
        style={{ color: S.muted }}>
        <Icon name="x" weight={2.25} aria-hidden size={15} />
      </button>

      <div className="relative flex items-start gap-4">
        <div className="flex-1 min-w-0 pr-6">
          <h3 className="font-display text-lg font-bold tracking-tight" style={{ color: S.text }}>
            {t("nudge.heading", { count: packsCount })}
          </h3>
          {/* The card count is PLAN_CARDS's, not the sentence's. This is the
              highest-intent moment in the funnel and the number in it is a
              promise the generator has to keep, so it arrives through a hole
              rather than being typed into ten translations — see
              tests/a-number-is-sent-not-spelled.test.ts. */}
          <p className="mt-1.5 max-w-[var(--measure)] text-sm leading-relaxed" style={{ color: S.prose }}>
            {t("nudge.body", { cards: PLAN_CARDS.pro })}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <CheckoutLink plan="pro" userId={userId} email={email} surface={SURFACE}
              className="btn-glow relative tap tap-tall inline-flex items-center gap-2 px-4 py-2 text-sm">
              {/* What the checkout this opens will actually charge. The
                  recurring price is in the trust block below, which is
                  already on this card. */}
              {first ? t("nudge.ctaFirst", { first }) : t("nudge.cta")} <Icon name="arrowRight" weight={2.25} aria-hidden size={14} />
            </CheckoutLink>
            {/* `.tap-tall`, not `.tap`: the button is its line, 20px at
                `text-sm`, and `.tap` made that a 32px strip. 12px each way is
                44. Wrapped under the buy button, it is painted later and takes
                the row's 12px gap, which leaves the buy button its 12px above
                and its own box: still 44 (tests/pay-path-thumb). */}
            <button onClick={dismiss} className="relative tap tap-tall text-sm font-medium transition hover:underline"
              style={{ color: S.muted }}>
              {t("nudge.later")}
            </button>
          </div>
          {/* The year, under the buy button's row, and nothing at all unless
              a yearly variant is configured. `mt-5`: both controls above grow
              12px down and this grows 8px up, so the regions meet. The 16px
              it grows down is the trust block's own 16px margin. */}
          <YearlyAlt surface={SURFACE} userId={userId} email={email}
            className="mt-5 relative tap tap-tall-under block w-fit text-sm underline underline-offset-4" />
          {/* The card is on the home screen, which is where somebody who has
              never opened /upgrade buys from. The refund, the processor and
              the discount are that page's answers to the three things asked
              at a card form; this is the same answers, at the button. */}
          <CheckoutTrust plan="pro" />
        </div>
      </div>
    </div>
  );
}
