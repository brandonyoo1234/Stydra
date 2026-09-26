import type { Metadata } from "next";
import { HANDOFF_STRIP_SCRIPT } from "@/lib/handoff";

/**
 * `/continue` is where "Open in Safari/Chrome" lands: the real browser, with a
 * one-time sign-in token in the fragment. lib/handoff.ts has the whole flow.
 *
 * `noindex, nofollow`, and disallowed in app/robots.ts: it is only ever reached
 * from that press and shows nothing to anyone without one.
 *
 * The script is the first thing this segment puts in the HTML, and it runs
 * while the document is still parsing: it keeps the fragment in memory and
 * takes it off the address before hydration, analytics or anything else on
 * the page can read `location`. The token is spent by the page below; until
 * then it is nowhere a Referer, a history entry or a pasted address can carry
 * it.
 */
export const metadata: Metadata = {
  title: "Signing you in",
  description: "Opening your Stydra account in this browser.",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function ContinueLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: HANDOFF_STRIP_SCRIPT }} />
      {children}
    </>
  );
}
