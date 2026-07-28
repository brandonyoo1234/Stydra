import type { Metadata } from "next";

/**
 * `/claim` is a client component, so its metadata lives here.
 *
 * A distinct title is the point: without one every screen in the app shares the
 * root title, and a user with several Stydra tabs open can't tell them apart.
 * `noindex` because this is an app surface, not a search landing page — it
 * prerenders as a static shell, so a crawler would otherwise index a dozen
 * near-identical empty pages competing with `/` and `/try`.
 *
 * The title used to read "Claim your username", copied from /onboarding — the
 * screen that really does pick one. This screen saves the pack a visitor built
 * on /try into the account they just made, and the tab it opens in is very
 * often the one they came back to from a confirmation email.
 */
export const metadata: Metadata = {
  title: "Saving your pack",
  description: "Moving the pack you built on the demo into your library.",
  robots: { index: false, follow: false },
};

export default function ClaimLayout({ children }: { children: React.ReactNode }) {
  return children;
}
