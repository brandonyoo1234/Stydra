import type { MetadataRoute } from "next";

/**
 * Allow indexing of public pages; keep authed app + API out of the index.
 * Share pages ARE allowed — their rich previews are the acquisition surface.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/dashboard", "/settings", "/review", "/upload", "/pack/"],
    },
    sitemap: "https://stydra.xyz/sitemap.xml",
  };
}
