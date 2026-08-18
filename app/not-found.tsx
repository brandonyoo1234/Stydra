import type { Metadata } from "next";
import { failureMeta } from "@/lib/public-pages";
import NotFoundView from "./not-found-view";

/**
 * The 404's own words, in the tab and on the card.
 *
 * This file is a server component and holds nothing but the metadata: the
 * screen itself is app/not-found-view.tsx, which needs the reader's language
 * and so has to be a client component, and a client component cannot export
 * `metadata`. That is why this page had none, and why it inherited the
 * homepage's — see `failureMeta` in lib/public-pages.ts.
 *
 * English, unlike the screen below it. The head is rendered on the server
 * before any dictionary chunk has loaded, and `<html lang>` is English here for
 * the same reason.
 */
export const metadata: Metadata = failureMeta({
  title: "Page not found",
  description:
    "This address isn't a page on Stydra. It may have moved, or the link may have been copied short — your packs are where you left them.",
});

export default function NotFound() {
  return <NotFoundView />;
}
