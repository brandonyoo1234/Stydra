import type { MetadataRoute } from "next";
import { canonicalUrl } from "@/lib/public-pages";

/**
 * Allow indexing of public pages; keep authed app + API out of the index.
 *
 * Share pages are deliberately NOT disallowed here, and are still not indexed.
 * Those are two different things and this file can only express one of them: a
 * Disallow stops the crawler fetching the page at all, and Facebook, X and
 * Discord all honour it — which would kill the link preview in the group chat
 * the pack was shared into, the one acquisition surface this app has. So they
 * stay fetchable, and app/share/[share_id]/page.tsx carries `index: false`
 * instead. To an anonymous visitor that page is a sign-in wall; there is
 * nothing on it worth indexing, and the pack title in its <title> comes
 * straight off a student's own uploaded notes.
 *
 * Every route listed here also carries `robots: { index: false }` in its own
 * layout. The belt-and-braces is deliberate: these pages prerender as static
 * shells, so a crawler that reaches one anyway (an inbound link, a sitemap
 * someone else generated) still gets told not to index it.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/api/",
        "/dashboard",
        "/settings",
        "/review",
        "/upload",
        "/pack/",
        "/quiz/",
        "/profile",
        "/friends",
        "/leaderboard",
        "/knowledge",
        "/notes",
        "/solve",
        "/deepdive",
        "/podcast",
        "/voice-tutor",
        "/weak-spots",
        "/feedback",
        "/onboarding",
        "/claim",
        "/invite/",
        "/offline",
        "/reset-password",
      ],
    },
    // Through the same helper the sitemap builds its own URLs with: the origin
    // is written down once, so a domain change can't leave this line pointing
    // at the old one.
    sitemap: canonicalUrl("/sitemap.xml"),
  };
}
