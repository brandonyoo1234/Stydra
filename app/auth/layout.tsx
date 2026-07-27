import type { Metadata } from "next";

/**
 * `/auth` is a client component, so its metadata lives here.
 *
 * Explicitly `noindex`: a sign-in form is not a useful search landing page, and
 * letting it compete with `/` and `/try` for brand queries only splits them.
 * (robots.ts allows crawling here, which is what we want — the crawler should
 * reach the page and read this directive rather than be blocked from seeing it.)
 */
export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to Stydra to reach your study packs, streak and review queue.",
  alternates: { canonical: "/auth" },
  robots: { index: false, follow: true },
};

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return children;
}
