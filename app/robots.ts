import type { MetadataRoute } from "next";

/**
 * Allow indexing of public pages; keep authed app + API out of the index.
 * Share pages ARE allowed — their rich previews are the acquisition surface.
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
      ],
    },
    sitemap: "https://stydra.xyz/sitemap.xml",
  };
}
