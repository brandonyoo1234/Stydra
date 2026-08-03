"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Books } from "@phosphor-icons/react";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";
import { readPendingPack } from "@/lib/pending-pack";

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
    <div
      className="relative mb-8 rounded-2xl p-5 sm:p-6 overflow-hidden"
      style={{
        background: "color-mix(in srgb, var(--primary) 8%, var(--surface))",
        border: "1px solid color-mix(in srgb, var(--primary) 35%, transparent)",
      }}
    >
      <div
        className="pointer-events-none absolute inset-0"
        aria-hidden
        style={{ background: "radial-gradient(420px 200px at 100% 0%, color-mix(in srgb, var(--primary) 12%, transparent), transparent 70%)" }}
      />
      <div className="relative flex items-start gap-4">
        <div
          className="hidden sm:flex h-11 w-11 rounded-xl items-center justify-center shrink-0"
          style={{
            background: "color-mix(in srgb, var(--primary) 14%, transparent)",
            border: "1px solid color-mix(in srgb, var(--primary) 35%, transparent)",
          }}
        >
          <Books aria-hidden size={20} weight="duotone" color="var(--primary)" />
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="font-display text-lg font-bold tracking-tight" style={{ color: S.text }}>
            {t("growth.pending.heading")}
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed" style={{ color: S.muted }}>
            {t("growth.pending.body", { title: pack.title, count: pack.count })}
          </p>
          <Link
            href="/claim"
            className="btn-glow mt-4 inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm"
            style={{ background: S.primary, color: S.primaryDark, fontWeight: 600 }}
          >
            {t("growth.pending.cta")} <ArrowRight aria-hidden size={14} weight="bold" />
          </Link>
        </div>
      </div>
    </div>
  );
}
