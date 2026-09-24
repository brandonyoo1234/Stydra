"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { readPendingPack } from "@/lib/pending-pack";
import { Icon } from "@/components/Icon";

/**
 * "The pack you made on the demo is still here."
 *
 * /try writes the pack a stranger watched being built, and /claim saves it to
 * the account they then create. The straight line between those two runs
 * through an email, and an email is the least reliable step in any funnel:
 *
 *  - the confirmation link opens on a phone while the pack is on a laptop;
 *  - the link lands on the Site URL because the redirect wasn't allowlisted in
 *    the Supabase dashboard, and Supabase falls back silently;
 *  - they close the tab, and sign in properly a day later.
 *
 * In every one of those the pack is still in this browser, still valid for a
 * week, and worth more to this person than anything else on the screen — it's
 * their own material, and generating it already cost us the tokens. So rather
 * than making /claim the only door, the signed-in home checks for one and
 * offers it.
 *
 * No dismiss button: claiming is the way out, and the seven-day expiry in
 * lib/pending-pack.ts bounds how long it can nag. A dismissal would need its
 * own per-account key (see lib/user-scope.ts) to throw away the one thing the
 * visitor asked us to keep.
 *
 * Every one of the three cases above is a brand-new account, which is what
 * `accountCreated` is for: the key holding the pack has nobody's name on it,
 * and this banner is the sentence that turns it into somebody's. Handed the
 * wrong person, it says a stranger's notes are theirs.
 */
export default function PendingPackBanner({ accountCreated }: { accountCreated: string | null }) {
  const { t } = useI18n();
  const [pack, setPack] = useState<{ title: string; count: number } | null>(null);

  // In an effect, not during render: localStorage doesn't exist on the server,
  // and this component is inside a tree that hydrates.
  useEffect(() => {
    const pending = readPendingPack(accountCreated);
    if (pending) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads localStorage once on mount; nothing renders until then
      setPack({ title: pending.title, count: pending.flashcards.length });
    }
  }, [accountCreated]);

  if (!pack) return null;

  return (
    <div className="panel-quiet mb-8 p-5 sm:p-6">
      <h2 className="flex items-center gap-2 font-display text-lg font-semibold" style={{ color: S.text }}>
        <Icon name="book" size={16} weight={2} aria-hidden style={{ color: S.primary }} />
        {t("growth.pending.heading")}
      </h2>
      <p className="mt-1.5 text-sm leading-relaxed" style={{ color: S.prose }}>
        {t("growth.pending.body", { title: pack.title, count: pack.count })}
      </p>
      {/* `py-2` alone drew this 35px — `.btn-glow`'s own line-height
          undercuts the one `text-sm` brings — so the floor is stated. */}
      <Link href="/claim" className="btn-glow mt-4 inline-flex min-h-11 items-center gap-2 px-4 py-2 text-sm">
        {t("growth.pending.cta")} <Icon name="arrowRight" weight={2.25} aria-hidden size={14} />
      </Link>
    </div>
  );
}
