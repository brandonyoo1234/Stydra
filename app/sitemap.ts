import type { MetadataRoute } from "next";

/**
 * Public, indexable marketing/legal pages. (App routes behind auth are
 * intentionally excluded — they're not useful search landing pages.)
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = "https://stydra.xyz";
  const now = new Date();
  return [
    { url: `${base}/`, lastModified: now, changeFrequency: "weekly", priority: 1 },
    { url: `${base}/auth`, lastModified: now, changeFrequency: "monthly", priority: 0.5 },
    { url: `${base}/privacy`, lastModified: now, changeFrequency: "yearly", priority: 0.2 },
    { url: `${base}/terms`, lastModified: now, changeFrequency: "yearly", priority: 0.2 },
  ];
}
