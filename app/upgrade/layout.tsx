import type { Metadata } from "next";

/**
 * `/upgrade` is a client component, so its metadata lives here.
 *
 * A distinct title is the point: without one every screen in the app shares the
 * root title, and a user with several Stydra tabs open can't tell them apart.
 * `noindex` because this is an app surface, not a search landing page — the
 * public pricing story for a stranger is the table on `/#pricing`, and two
 * near-identical pricing pages competing in the index helps neither.
 */
export const metadata: Metadata = {
  title: "Upgrade your plan",
  description: "Compare Free, Pro and Max — unlimited packs, the AI tutor, deep dives and audio recaps.",
  robots: { index: false, follow: false },
};

export default function UpgradeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
