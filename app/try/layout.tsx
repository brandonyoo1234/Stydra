import type { Metadata } from "next";

/**
 * `/try` is a client component, so it can't export `metadata` itself. This
 * server layout supplies it instead.
 *
 * Worth getting right: the sitemap ranks /try at 0.9 — the highest-intent
 * public page we have — but without this it inherited the generic site-wide
 * title, so every search result for it read exactly like the homepage. The copy
 * here targets the actual query behind that intent ("no signup", "free",
 * "flashcards from notes") rather than restating the brand tagline.
 */
export const metadata: Metadata = {
  title: "Try it free — flashcards from your notes, no signup",
  description:
    "Paste any notes and watch Stydra build real flashcards in seconds. No account, no card, no email — see the actual output before you sign up for anything.",
  alternates: { canonical: "/try" },
  openGraph: {
    title: "Try Stydra free — flashcards from your notes, no signup",
    description:
      "Paste your notes, get real flashcards in seconds. No account needed — see the output first.",
    url: "/try",
  },
  twitter: {
    card: "summary_large_image",
    title: "Try Stydra free — flashcards from your notes, no signup",
    description: "Paste your notes, get real flashcards in seconds. No account needed.",
  },
};

export default function TryLayout({ children }: { children: React.ReactNode }) {
  return children;
}
