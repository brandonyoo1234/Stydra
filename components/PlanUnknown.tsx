"use client";

import Link from "next/link";

import LoadFailed from "@/components/LoadFailed";
import { backToAppHref } from "@/lib/protected-routes";
import { S } from "@/lib/theme-tokens";
import { useI18n } from "@/app/language-provider";

/**
 * What a paywalled screen shows before it knows which plan is looking at it.
 *
 * Four screens put their whole body behind a plan check, and all four used to
 * write `readPlan(...) ?? "free"` — collapsing "this account is free" into "the
 * query failed", which is the one thing readPlan's docblock says a caller must
 * not do. A dropped request then put the upgrade wall, with a live checkout
 * button on it, in front of somebody already subscribed: a second subscription
 * is one click away and the feature they already pay for is unreachable.
 *
 * So the plan stays null until an answer arrives and this stands in its place.
 * The retry is the point. Without one, a subscriber looking at a wall has
 * exactly two options — reload the page by hand, or buy what they own.
 *
 * Full-screen on purpose: it replaces the wall, it doesn't sit above it. A
 * banner over a locked screen would be a retry next to a checkout button.
 */
export default function PlanUnknown({
  failed,
  onRetry,
  loadingText,
}: {
  /** The read answered with a failure rather than with a plan. */
  failed: boolean;
  /** Re-runs the read. Bump the loader's key — see any of the three callers. */
  onRetry: () => void;
  /** Overrides the generic line shown while the read is still in flight. */
  loadingText?: string;
}) {
  const { t } = useI18n();

  return (
    <main id="main" tabIndex={-1} className="min-h-screen flex items-center justify-center px-6" style={{ background: S.bg }}>
      {failed ? (
        // LoadFailed is built to sit above content and carries its own top
        // margin; centred alone on a page it needs a width to wrap inside.
        <div className="w-full max-w-md">
          <LoadFailed onRetry={onRetry} />
          {/* A way off the screen, not just a way to ask again.
              Retry re-runs the read that just failed, so when the failure is
              the connection rather than the moment, this screen answers every
              press with itself. Nothing around it helps on a desktop: the
              chrome a signed-in student gets there is the tutor rail and the
              theme picker, and neither goes anywhere. The mobile bottom nav
              does — but it draws on `auth === "in"`, and whether we are signed
              in is precisely what this screen is here to say we could not
              read. An exit that appears only when the failure was partial is
              not an exit, so this one does not come from the chrome.

              Home rather than the dashboard, for the same reason crashExit
              gives: the defining condition here is that we could not read the
              session, so "signed in" is exactly what this screen does not
              know, and /dashboard is a route the gate bounces to /auth. `/`
              works for whoever is reading it. */}
          <div className="mt-4 flex justify-center">
            <Link href={backToAppHref(false)} className="btn-ghost inline-flex min-h-11 items-center px-5 text-sm">
              {t("common.backHome")}
            </Link>
          </div>
        </div>
      ) : (
        <p className="text-sm" style={{ color: S.muted }}>{loadingText ?? t("common.loading")}</p>
      )}
    </main>
  );
}
