"use client";

import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";

/**
 * How much of this month's allowance a student has spent.
 *
 * /podcast has had one of these since the recap quota shipped. /upload and
 * /solve had nothing: the free plan's three packs and five solves were
 * invisible until the moment a student had already pasted in a lecture or
 * photographed a problem, and the first mention of the limit was a refusal.
 * That is the worst moment to introduce a price — the student has done the
 * work, and the app answers by asking for money.
 *
 * Shown only when the quota is finite. "1 of ∞" is noise, and an unlimited
 * plan drawing a bar that never fills invents a ceiling the plan doesn't have.
 * That sentence was true of two of the three screens: /upload and /solve read
 * a plan-dependent quota and return before counting when it is infinite, and
 * /podcast — whose quota is a constant today — had nothing. So the rule lived
 * in its callers, which is one place per caller and none for the next one.
 * It lives here now. The callers keep their early return, which is worth
 * something else: it saves a query nobody will read.
 *
 * The bar is `aria-hidden`: it is the sentence beside it, redrawn. A screen
 * reader that announced both would read the same fact twice, once as a number
 * and once as nothing at all.
 */
export default function UsageMeter({
  used,
  quota,
  label,
}: {
  used: number;
  quota: number;
  /** Names what is being counted. /podcast omits it — its heading says so. */
  label?: string;
}) {
  const { t } = useI18n();
  // Before the hooks-free early return: `useI18n` above is the only hook here,
  // so this one is unconditional and the rule below is not.
  if (!isFinite(quota)) return null;
  const spent = used >= quota;
  // Amber before the wall, not at it. A student who sees the last one coming
  // can decide what to spend it on; one who doesn't just hits a refusal.
  const nearly = used >= quota * 0.7;

  return (
    // Wrapping, because the label is a translated noun phrase and German and
    // Sinhala are not English's width. The bar drops to its own line; the label
    // and the count it belongs to stay in one <p> and travel together.
    <div className="flex items-center gap-2 flex-wrap">
      <p className="text-xs" style={{ color: spent ? "#F87171" : S.muted }}>
        {label && <span style={{ color: S.muted }}>{label} </span>}
        {t("common.usedThisMonth", { used, quota })}
      </p>
      <div aria-hidden="true" className="h-1.5 w-20 rounded-full" style={{ background: S.border }}>
        <div
          className="h-1.5 rounded-full transition-all"
          style={{
            width: `${Math.min(1, used / quota) * 100}%`,
            background: spent ? "#F87171" : nearly ? "#F59E0B" : S.primary,
          }}
        />
      </div>
    </div>
  );
}
