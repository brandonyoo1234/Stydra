import type { MetadataRoute } from "next";
import { PUBLIC_PAGES, canonicalUrl } from "@/lib/public-pages";
import { CURATED, sharePath } from "@/lib/public-library";

/**
 * Public, indexable marketing/legal pages. (App routes behind auth are
 * intentionally excluded — they're not useful search landing pages.)
 *
 * Only pages that are actually indexable belong here. /auth used to be listed
 * and its own layout sets robots.index = false, which Search Console reports
 * as "Submitted URL marked noindex" — an error on the property for a page we
 * never wanted in the index anyway.
 *
 * The list itself lives in lib/public-pages.ts, next to the `canonicalUrl` a
 * page resolves to, so a URL cannot be submitted in one spelling and declared
 * canonical in another. That file also explains why `lastModified` is a
 * hand-set date rather than `new Date()`.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    ...PUBLIC_PAGES.map((page) => ({
      url: canonicalUrl(page.path),
      lastModified: page.updated,
      changeFrequency: page.changeFrequency,
      priority: page.priority,
    })),
    /**
     * The curated packs — the only `/share/[share_id]` URLs that are ever
     * submitted. Empty today, and lib/public-library.ts says at length why:
     * pressing Share hands a link to a group chat, and this app's own FAQ
     * promises a shared pack stays visible only to the people it was sent to.
     * Every other share link keeps its `index: false`.
     *
     * Not routed through `PUBLIC_PAGES`, which holds pages: `/share/abc` is a
     * concrete URL of a dynamic route, and the list up there is checked against
     * the route tree on disk, where this address does not appear.
     *
     * The URL is built by the same `sharePath` the page builds its canonical
     * from, so the two strings cannot drift into being two pages. `0.5` puts
     * these below every marketing page: a pack is what the site has to offer,
     * but the pages that ask for the sale are the ones to crawl first.
     */
    ...CURATED.map((pack) => ({
      url: canonicalUrl(sharePath(pack.shareId)),
      lastModified: pack.updated,
      changeFrequency: "monthly" as const,
      priority: 0.5,
    })),
  ];
}
