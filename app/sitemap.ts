import type { MetadataRoute } from "next";

/**
 * Public, indexable marketing/legal pages. (App routes behind auth are
 * intentionally excluded — they're not useful search landing pages.)
 *
 * Only pages that are actually indexable belong here. /auth used to be listed
 * and its own layout sets robots.index = false, which Search Console reports
 * as "Submitted URL marked noindex" — an error on the property for a page we
 * never wanted in the index anyway.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const base = "https://stydra.xyz";
  const now = new Date();
  return [
    { url: `${base}/`, lastModified: now, changeFrequency: "weekly", priority: 1 },
    // The no-signup demo is the highest-intent entry point we have.
    { url: `${base}/try`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    // Non-branded search intent — someone with this problem who has never
    // heard of Stydra. See components/UseCasePage.tsx.
    { url: `${base}/free-flashcard-maker`, lastModified: now, changeFrequency: "monthly", priority: 0.8 },
    { url: `${base}/pdf-to-flashcards`, lastModified: now, changeFrequency: "monthly", priority: 0.8 },
    { url: `${base}/youtube-to-notes`, lastModified: now, changeFrequency: "monthly", priority: 0.8 },
    { url: `${base}/vs/turbolearn`, lastModified: now, changeFrequency: "monthly", priority: 0.7 },
    { url: `${base}/privacy`, lastModified: now, changeFrequency: "yearly", priority: 0.2 },
    { url: `${base}/terms`, lastModified: now, changeFrequency: "yearly", priority: 0.2 },
  ];
}
