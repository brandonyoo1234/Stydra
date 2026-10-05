import type { Metadata } from "next";
import { Suspense } from "react";
import { authFirstPaintScript, authFirstPaintStyle, authFirstPaintTable, authLoginFirstPaintStyle } from "@/lib/i18n/first-paint-script";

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
  // Rewrites the prerendered English in the reader's language. It comes after
  // the page so that the form has been parsed when the script runs. See
  // lib/i18n/first-paint.ts.
  //
  // The script is in its own Suspense boundary so that its ~5.6 KB are not in
  // the HTML's shell. React streams a finished boundary inline only while the
  // bytes sent so far plus the boundary stay under its 12,800-byte chunk
  // budget; with the script in the shell, the page's boundary went over it and
  // React sent the "Loading" fallback first, then the form in a hidden segment
  // at the end of the HTML. On Slow 4G the form painted about 0.3 s later and
  // this script ran before the form existed. Here the page's boundary is
  // streamed inline as before, and this one is sent after it.
  //
  // The same script makes the static sign-up form the login form for a login
  // visit, and the second half of the stylesheet is what then shows it. Both
  // are here and not in the page for the same reason: the page's boundary
  // has to stay the bytes it is.
  const script = authFirstPaintScript(authFirstPaintTable());
  return (
    <>
      {children}
      <Suspense fallback={null}>
        <style dangerouslySetInnerHTML={{ __html: authFirstPaintStyle() + authLoginFirstPaintStyle() }} />
        <script dangerouslySetInnerHTML={{ __html: script }} />
      </Suspense>
    </>
  );
}
