"use client";

import Link from "next/link";
import { managePlanUrl } from "@/lib/checkout";
import { CheckoutLink } from "@/components/CheckoutLink";
import { CheckoutTrust } from "@/components/CheckoutTrust";
import { YearlyAlt } from "@/components/YearlyAlt";
import { NewTabLink } from "@/components/NewTabLink";
import { BillingHint } from "@/components/BillingHint";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { firstPaymentOf, PRICE_KEY } from "@/lib/launch-price";
import { useFunnelOnce } from "@/lib/use-funnel";
import { useAiDown } from "@/lib/use-ai-health";
import { AiDownNote } from "@/components/AiDownNote";

/**
 * Which offer these rows are about, on both halves of shown→checkout.
 *
 * One constant rather than the string twice, because the impression and the
 * click have to agree or the rate divides two different populations. See the
 * `surface` prop in components/CheckoutLink.tsx for why the label rides in
 * `refusalCode` and what that costs.
 */
const SURFACE = "quota_prompt";

/**
 * The buttons that go under a "you've used all your free X" message.
 *
 * Shown only when a server quota is what refused the request — never for a rate
 * limit, which upgrading wouldn't lift. Offering an upgrade that doesn't fix the
 * thing in front of the student is worse than offering nothing.
 *
 * `userId` is threaded into the checkout URL because the Lemon Squeezy webhook
 * matches the purchase back to an account by that custom field. Without it the
 * payment succeeds and the plan never changes. It is allowed to be null here —
 * /upload reaches this branch before it has ever needed the id — and
 * CheckoutLink looks it up on the click rather than falling back to a link
 * that takes the money and drops it.
 */
export function UpgradePrompt({
  kind,
  userId,
  email,
  portalUrl,
}: {
  /** "free" — out of a free allowance. "plan" — a paid plan's own cap. */
  kind: "free" | "plan";
  userId: string | null;
  /**
   * The viewer's address, for the checkout form. Same rules as `userId`: the
   * screen passes it when it has it, null is not a broken state, and the URL
   * is built without it. It is worth threading because of where these buttons
   * are — under a refusal, at the one moment in the app where somebody has
   * work in front of them they cannot finish, and every field of a payment
   * form standing between them and finishing it is a chance to give up.
   */
  email?: string | null;
  /**
   * The viewer's own `profiles.customer_portal_url`. Only the "plan" branch
   * uses it — /upload only ever reaches the free one and passes nothing. See
   * managePlanUrl for what happens when it's missing.
   */
  portalUrl?: string | null;
}) {
  const { t } = useI18n();

  // What the form will actually charge on the first payment, or null when
  // there is no discount running. See firstPaymentOf: the checkout URL has
  // always carried the launch code, so the recurring price was never the
  // number this button opened.
  const first = firstPaymentOf("pro", t(PRICE_KEY.pro));

  // The denominator for wall→checkout. Fired only for the branch that offers
  // a price: the "plan" branch sends an existing subscriber to their billing
  // portal, which is not an upgrade being shown to anybody.
  //
  // First-party only. `upgrade_shown` has no Meta name, because seeing a price
  // is not an interest signal an ad account should be optimising towards.
  useFunnelOnce("upgrade_shown", kind === "free", { userId: userId ?? undefined, refusalCode: SURFACE });

  // The wall stays through an AI outage, because the allowance really is
  // spent. What changes is that the button under it sells a plan whose first
  // Generate would fail today, so the same sentence /upgrade carries is said
  // here, above the button. Asked only on the branch that names a price.
  const aiDown = useAiDown(kind === "free");

  // A paid subscriber switching tiers goes through the customer portal, which
  // prorates. Sending them to a second checkout would charge them twice.
  if (kind === "plan") {
    return (
      <div className="mt-3">
        <div className="flex items-center gap-2 flex-wrap">
          <NewTabLink href={managePlanUrl(portalUrl)} className="btn-glow px-3 py-1.5 text-xs">
            {t("upload.switchToMax")}
          </NewTabLink>
          <span className="text-xs" style={{ color: S.prose }}>
            {t("upload.switchToMaxHint")}
          </span>
        </div>
        {/* The hint beside the button says the portal prorates. It doesn't say
            what to do when the portal link has aged out into a lookup form,
            which is most of the time. */}
        <BillingHint portalUrl={portalUrl} className="mt-2 text-xs" />
      </div>
    );
  }

  return (
    <>
      {/* One price. This appears mid-task, on somebody who came to finish a
          piece of work and has been stopped — the moment with the least room
          in it for a comparison. Max is still a click away on /upgrade, where
          somebody who is shopping for a plan can read all three; here a second
          tier at three times the price is a decision, and a decision is what
          this screen cannot afford to ask for. */}
      {/* `.tap-tall` on the button too: `text-xs` with `py-1.5` draws it 28px
          tall, and this is the one control on the wall that does what the
          student came for. The region grows 12px each way, which reaches the
          sentence above and the trust block below (both `mt-3`) and no
          further, so nothing moves and nothing is covered. When the link
          wraps under it, the rows sit 16px apart (`gap-y-4`): the link's
          region takes the lower 8px of that and this keeps the upper 8,
          which leaves it 46 where a 12px gap left it 40. Side by side the
          gap is still 12. */}
      {aiDown && <AiDownNote className="mt-3" text={t("upgrade.aiDownNote")} />}
      <div className="mt-3 flex items-center gap-x-3 gap-y-4 flex-wrap">
        <CheckoutLink plan="pro" userId={userId} email={email} surface={SURFACE} className="btn-glow relative tap tap-tall px-3 py-1.5 text-xs">
          {/* The first payment, not the recurring one — the discount is on the
              URL this button opens, and a price that drops on the next screen
              buys nothing but suspicion. What happens in month two is the line
              underneath, which is where a second number belongs. */}
          {first ? t("common.upgradeProFirst", { first }) : t("common.upgradePro")}
        </CheckoutLink>
        {/* The rest of Pro, one tap away and in this tab. The sentence above
            names only the limit Pro lifts — the one the reader just hit — so
            somebody who wants the whole plan before paying for it needs a way
            to it that is not the buy button. Same tab because /upgrade is ours
            and the in-app browsers the adverts land in handle a second tab
            badly. `.tap-tall-under` rather than `.tap-tall`: where the row
            is too narrow for both (English at 390 and at 320) this wraps
            under the buy button, and it is painted after it, so whatever
            part of the gap both regions reach is this link's. Growing 8px
            up and 16px down leaves the button its 44 and makes this 44; the
            16px lands in the trust block's 12px margin and the top 4px of
            its first sentence, which has nothing to press
            (tests/pay-path-thumb). */}
        <Link href="/upgrade" className="relative tap tap-tall-under text-sm underline underline-offset-4"
          style={{ color: S.accent }}>
          {t("common.whatProIncludes")}
        </Link>
      </div>
      {/* The year, under the row, and nothing at all unless a yearly variant
          is configured. Outside the row, because inside it the row's 16px
          gap leaves this line 40px to a thumb. `mt-6` is the reach of the
          lowest thing above it — "What Pro includes" wrapped under the button
          grows 16px down — plus this one's 8px up, so the two regions meet
          and neither takes the other's. Its 16px down lands in the trust
          block's margin and first sentence, which has nothing to press. */}
      <YearlyAlt surface={SURFACE} userId={userId} email={email}
        className="mt-6 relative tap tap-tall-under block w-fit text-sm underline underline-offset-4" />
      {/* Under the buttons rather than beside them. These two appear the
          instant a quota refuses the work somebody is in the middle of, which
          is the furthest they will ever be from having read /upgrade — and the
          three questions that page answers are the ones a refusal raises. */}
      <CheckoutTrust className="mt-3" plan="pro" />
    </>
  );
}
