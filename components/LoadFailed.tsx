"use client";

import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";

/**
 * "We couldn't load this" — said out loud, above the content it applies to.
 *
 * Every screen in this app reads its data with supabase-js, which reports
 * failure in `error` rather than by throwing. Left unchecked, a timeout or a
 * dropped connection arrives as an empty result and the page renders its
 * empty state: a student with a full library is told they have no packs, and a
 * profile reports zero XP. Both look like we lost their work.
 *
 * Just the banner — where it goes is the page's call, and the two placements
 * mean different things. Above the content (friends, leaderboard, podcast) it
 * says "some of this is missing" and leaves what did arrive on screen. In place
 * of the content (profile, knowledge) it says "none of this is real", which is
 * the honest answer when every number on the screen came from the read that
 * failed.
 *
 * Screens with something more specific to say — app/dashboard, app/pack/[id],
 * app/deepdive — say it themselves. This is for the ones whose only other
 * option is a silent lie.
 */
export default function LoadFailed({ onRetry }: { onRetry?: () => void }) {
  const { t } = useI18n();
  return (
    <div role="alert" className="mt-6 flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 text-sm"
      style={{
        background: "color-mix(in srgb, #F87171 12%, var(--bg))",
        border: "1px solid color-mix(in srgb, #F87171 40%, var(--bg))",
        color: "#F87171",
      }}>
      {/* `min-w-0` alone let the sentence squeeze down to a 20-character
          column beside the button rather than sending the button to the next
          line. Inside the home hero's padded card on a phone that is five
          wrapped lines of a one-line message. */}
      <span className="flex-1 min-w-[12rem]">{t("common.loadFailed")}</span>
      {onRetry && (
        <button onClick={onRetry} className="shrink-0 rounded-full px-4 py-1.5 text-sm font-medium transition"
          style={{ border: `1px solid ${S.border}`, color: S.accent }}>
          {t("common.retry")}
        </button>
      )}
    </div>
  );
}
