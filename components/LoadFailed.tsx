"use client";

import { useI18n } from "@/app/language-provider";
import { retryOrReload } from "@/lib/chunk-error";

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
 *
 * The retry reloads the page instead of calling `onRetry` once a chunk has
 * failed to download in this tab (lib/chunk-error.ts): the build's runtime
 * never asks for a failed chunk again, so a re-read in place gets the same
 * rejection back with no request. That is how the signed-in home — the
 * installed app's start screen, which has no reload button of its own — sat
 * on this banner with a dead Try again after one dropped download.
 */
export default function LoadFailed({ onRetry }: { onRetry?: () => void }) {
  const { t } = useI18n();
  return (
    <div role="alert" className="mt-6 flex flex-wrap items-center gap-3 rounded-xl px-4 py-3 text-sm"
      style={{
        background: "color-mix(in srgb, #F87171 12%, var(--bg))",
        border: "1px solid color-mix(in srgb, #F87171 40%, var(--bg))",
        color: "#F87171",
      }}>
      {/* `min-w-0` alone let the sentence squeeze down to a 20-character
          column beside the button rather than sending the button to the next
          line. Inside the home hero's padded card on a phone that is five
          wrapped lines of a one-line message.

          The floor is 12rem or the row, whichever is smaller. A bare 12rem is
          230px once the reader's text is set to 120%, and that same hero card
          on a 320px phone leaves the row about 170px: the sentence then stood
          up to 46px past the banner's own red border. A percentage here is a
          share of the row's content box, so the sentence can ask for the whole
          row and never for more than it. */}
      <span className="flex-1 min-w-[min(12rem,100%)]">{t("common.loadFailed")}</span>
      {onRetry && (
        <button onClick={() => retryOrReload(onRetry)} className="btn-ghost shrink-0 px-3 py-1.5 text-xs">
          {t("common.retry")}
        </button>
      )}
    </div>
  );
}
