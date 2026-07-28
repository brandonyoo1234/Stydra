import type { Metadata } from "next";

/**
 * `/quiz` is a client component, so its metadata lives here.
 *
 * A distinct title is the point: without one every screen in the app shares the
 * root title, and a user with several Stydra tabs open can't tell them apart.
 * `noindex` because this is an app surface, not a search landing page — it
 * prerenders as a static shell, so a crawler would otherwise index a dozen
 * near-identical empty pages competing with `/` and `/try`.
 *
 * This one also wraps `/quiz/[id]`, which is the only layout in the app that
 * does. Metadata merges shallowly from the root down, deepest segment winning
 * per key, so the child's own layout still names itself — see
 * app/quiz/[id]/layout.tsx.
 */
export const metadata: Metadata = {
  title: "Quiz yourself",
  description: "Pick a pack and get quizzed on what's in it.",
  robots: { index: false, follow: false },
};

export default function QuizSectionLayout({ children }: { children: React.ReactNode }) {
  return children;
}
