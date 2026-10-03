import { cache } from "react";
import { readSharedPack } from "@/lib/shared-pack";

/**
 * One read of the pack per request, shared by the metadata, the page and the
 * layout's first-paint script.
 *
 * All three need it — the metadata to name the pack, the page to answer a dead
 * link with a real 404 and draw the cards, the layout to count them in the
 * reader's language — and `readSharedPack` goes through supabase-js rather
 * than a bare `fetch`, so nothing memoizes it for us. In a module of its own
 * so ./page.tsx and ./layout.tsx hold the same `cache`d function: two copies
 * would be two reads.
 */
export const readShare = cache((shareId: string) => readSharedPack("share-page", shareId));
