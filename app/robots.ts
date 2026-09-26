import type { MetadataRoute } from "next";
import { canonicalUrl } from "@/lib/public-pages";

/**
 * Allow indexing of public pages; keep authed app + API out of the index.
 *
 * Share and invite pages are deliberately NOT disallowed here, and are still
 * not indexed. Those are two different things and this file can only express
 * one of them: a Disallow stops the crawler fetching the page at all, and
 * Facebook, X, KakaoTalk and Discord all honour it — which would kill the link
 * preview in the group chat the pack was shared into, the one acquisition
 * surface this app has. So they stay fetchable, and
 * app/share/[share_id]/page.tsx and app/invite/[token]/layout.tsx carry
 * `index: false` instead. What is on them is a student's own notes (or, for an
 * invite, the door to them), and the pack title in the <title> comes straight
 * off what they uploaded — not this site's pages to put in an index.
 *
 * `/invite/` was on the list below until the invite head learned to name its
 * pack. Blocked, every invite link pasted into a chat previewed as a bare URL.
 *
 * Every route listed here also carries `robots: { index: false }` — in its own
 * layout, or in its page, which is where /offline and the share route keep
 * theirs. The belt-and-braces is deliberate: these pages prerender as static
 * shells, so a crawler that reaches one anyway (an inbound link, a sitemap
 * someone else generated) still gets told not to index it.
 *
 * Each entry is a prefix, not a path: "/notes" blocks /notes and /notesapp
 * alike, and "/quiz" blocks /quiz/[id] as well as the picker above it. The
 * trailing slash on "/quiz/" is what let the picker screen — behind the sign-in
 * gate, nothing on it for a crawler — stay fetchable for as long as it did.
 * tests/crawl-contract.test.ts reads this list the way Googlebot does and holds
 * it against the route tree, `needsSession` and the sitemap, so neither half of
 * that pairing can drift again.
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
        "/quiz",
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
        "/upgrade",
        "/feedback",
        "/onboarding",
        "/claim",
        "/offline",
        "/reset-password",
        "/continue",
      ],
    },
    // Through the same helper the sitemap builds its own URLs with: the origin
    // is written down once, so a domain change can't leave this line pointing
    // at the old one.
    sitemap: canonicalUrl("/sitemap.xml"),
  };
}
