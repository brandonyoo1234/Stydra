import type { Metadata } from "next";

/**
 * `/friends` is a client component, so its metadata lives here.
 *
 * A distinct title is the point: without one every screen in the app shares the
 * root title, and a user with several Stydra tabs open can't tell them apart.
 * `noindex` because this is an app surface, not a search landing page — it
 * prerenders as a static shell, so a crawler would otherwise index a dozen
 * near-identical empty pages competing with `/` and `/try`.
 */
export const metadata: Metadata = {
  title: "Friends",
  description: "Study together and see what your friends are learning.",
  robots: { index: false, follow: false },
};

export default function FriendsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
