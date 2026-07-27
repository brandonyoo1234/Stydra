import type { Metadata } from "next";

/**
 * `/pack/[id]` is a client component, so its metadata lives here.
 *
 * A distinct title is the point: without one every screen in the app shares the
 * root title, and a user with several Stydra tabs open can't tell them apart.
 * `noindex` because this is an app surface, not a search landing page — it
 * prerenders as a static shell, so a crawler would otherwise index a dozen
 * near-identical empty pages competing with `/` and `/try`.
 */
export const metadata: Metadata = {
  title: "Study pack",
  description: "Flashcards, study guide, key concepts and quizzes for this pack.",
  robots: { index: false, follow: false },
};

export default function PackLayout({ children }: { children: React.ReactNode }) {
  return children;
}
