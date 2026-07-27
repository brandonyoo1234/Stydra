import type { Metadata } from "next";

/**
 * `/onboarding` is a client component, so its metadata lives here.
 *
 * A distinct title is the point: without one every screen in the app shares the
 * root title, and a user with several Stydra tabs open can't tell them apart.
 * `noindex` because this is an app surface, not a search landing page — it
 * prerenders as a static shell, so a crawler would otherwise index a dozen
 * near-identical empty pages competing with `/` and `/try`.
 */
export const metadata: Metadata = {
  title: "Get started",
  description: "Set up Stydra and build your first study pack.",
  robots: { index: false, follow: false },
};

export default function OnboardingLayout({ children }: { children: React.ReactNode }) {
  return children;
}
