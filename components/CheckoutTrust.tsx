"use client";

import Link from "next/link";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { DISCOUNT_PERCENT, type PaidPlan } from "@/lib/checkout";
import { firstPaymentOf, PRICE_KEY } from "@/lib/launch-price";

/**
 * The three things a buyer wants to know in the half-second before they tap a
 * checkout button, wherever that button happens to be.
 *
 * They already existed — the refund promise, the processor's name and the
 * launch discount are all on /upgrade, written out at length beside the plan
 * cards. The trouble is that /upgrade is one of ten places this app opens a
 * Lemon Squeezy checkout from, and the other nine are the interesting ones:
 * the wall a refused feature raises, the nudge on the home screen, the buttons
 * under a quota refusal, the line beside the packs meter. Somebody who taps
 * one of those has never seen the pricing page, and used to meet the name
 * "Lemon Squeezy" for the first time on a form asking for their card number,
 * with nothing anywhere saying the payment could be undone.
 *
 * So this is a relocation, not a new promise. Every sentence here is one the
 * pricing page already makes, in the same words, from the same keys — and the
 * discount line is guarded by the same `DISCOUNT_PERCENT` that puts the code
 * on the URL, so retiring the code retires the sentence with it. Nothing here
 * has a deadline, because there isn't one.
 */
export function CheckoutTrust({ className = "mt-4", plan }: {
  className?: string;
  /**
   * The plan whose button this sits under, when that button states the *first*
   * payment rather than the recurring one.
   *
   * Left off, the discount line says how big the discount is and the button
   * above it says what the plan costs, which is how every one of these
   * surfaces read until now. Passed, the two swap jobs: the button carries the
   * number the form will actually charge, and the recurring price — the one
   * that arrives in month two and every month after — moves down here, where
   * it is the answer to the question a lower first payment raises. Two numbers
   * on one button is a decision; a number on the button and a number in the
   * line under it is a sentence.
   *
   * The condition is computed here rather than passed as a flag, from the same
   * `firstPaymentOf` the button calls, so the two cannot disagree about which
   * shape they are in.
   */
  plan?: PaidPlan;
}) {
  const { t } = useI18n();

  // Non-null exactly when the button above took the first-payment label. A
  // locale whose price label has no numeral to rewrite gets `null` from both
  // ends, and both fall back together to the pair they have always drawn.
  const statesFirst = plan ? firstPaymentOf(plan, t(PRICE_KEY[plan])) !== null : false;

  // One translated sentence with two holes, split so each hole becomes a link
  // in the reader's own word order. Same shape as app/upgrade/page.tsx and
  // app/auth/page.tsx, deliberately: three copies of a split is worse than
  // three copies of a paragraph, and this is the file that removes two of them
  // from the surfaces below.
  //
  // The two links sit under every checkout button in the app. As plain inlines
  // each was the font's 15px, and broke across two lines wherever the sentence
  // ran out of room, which left its `::after` no box to grow. Each is now a
  // box the height of the sentence's line (19.5px under `leading-relaxed`):
  // `py-0.5` adds 2px each way to the box the region grows from, `-my-0.5`
  // takes it back out of the line so the line is as tall as it was, and
  // `.tap-tall` grows it 12px each way: 47.5px. Up is the refund sentence and
  // down the discount line, neither of which has anything to press.
  //
  // The two go in one `inline-flex` row with the " · " between them, and that
  // is what keeps them apart. Loose, "Privacy Policy" could start the line
  // under "Terms of Service", and being painted later its region took the
  // lower half of Terms' (Sinhala at 320, in the home nudge). As one row the
  // pair moves to the next line whole, as a long word would, and sits side by
  // side. Only where the pair is wider than the whole sentence (French or
  // German on a narrow card) does the row wrap, and then its rows sit 24px
  // apart (`gap-y-6`), with the second link growing 8px up and 16px down
  // (`.tap-tall-under`): 47.5 each. That is the one case where this moves
  // anything: the block is 24px taller there, because two stacked 19.5px
  // lines cannot both answer 44 without room between them. Every locale puts
  // {terms} first, which tests/pay-path-thumb holds, along with these sums.
  const parts = t("upgrade.paymentTrust").split(/(\{terms\}|\{privacy\})/);
  const isHole = (part: string) => part === "{terms}" || part === "{privacy}";
  const from = parts.findIndex(isHole);
  const to = parts.findLastIndex(isHole);
  const piece = (part: string, i: number) =>
    part === "{terms}" ? (
      <Link key={i} href="/terms" className="relative tap tap-tall py-0.5 -my-0.5 underline underline-offset-4" style={{ color: S.accent }}>{t("auth.termsOfService")}</Link>
    ) : part === "{privacy}" ? (
      <Link key={i} href="/privacy" className="relative tap tap-tall-under py-0.5 -my-0.5 underline underline-offset-4" style={{ color: S.accent }}>{t("auth.privacyPolicy")}</Link>
    ) : (
      // Between the links it is a flex item, whose edge spaces would
      // otherwise collapse to nothing and glue "Terms·Privacy" together.
      <span key={i} className={i > from && i < to ? "whitespace-pre" : undefined}>{part}</span>
    );
  const trustLine = from < 0 ? parts.map(piece) : (
    <>
      {parts.slice(0, from).map(piece)}
      <span className="inline-flex flex-wrap gap-y-6">{parts.slice(from, to + 1).map((part, k) => piece(part, from + k))}</span>
      {parts.slice(to + 1).map((part, k) => piece(part, to + 1 + k))}
    </>
  );

  return (
    <div className={className}>
      <p className="text-xs leading-relaxed" style={{ color: S.prose }}>{t("upgrade.trustShort")}</p>
      <p className="mt-1.5 text-xs leading-relaxed" style={{ color: S.prose }}>{trustLine}</p>
      {DISCOUNT_PERCENT > 0 && (
        <p className="tnum mt-1.5 text-xs" style={{ color: S.primary }}>
          {statesFirst && plan
            ? t("upgrade.discountThen", { percent: DISCOUNT_PERCENT, price: t(PRICE_KEY[plan]) })
            : t("upgrade.discountLine", { percent: DISCOUNT_PERCENT })}
        </p>
      )}
    </div>
  );
}
