import type { Metadata } from "next";

/**
 * `/reset-password` is a client component, so its metadata lives here.
 *
 * `noindex, nofollow`: this page is only ever reached from a link in an email
 * and shows nothing to anyone without one. It prerenders as a static shell, so
 * without this a crawler that found the URL would index an empty page
 * competing with `/` and `/try` for brand queries.
 */
export const metadata: Metadata = {
  title: "Choose a new password",
  description: "Set a new password for your Stydra account.",
  robots: { index: false, follow: false },
};

export default function ResetPasswordLayout({ children }: { children: React.ReactNode }) {
  return children;
}
