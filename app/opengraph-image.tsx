import { ImageResponse } from "next/og";
import { OgCard, OG_SIZE, OG_CONTENT_TYPE } from "@/lib/og-card";
import { OG_CARDS } from "@/lib/og-copy";

/**
 * The homepage's link preview. Layout in lib/og-card.tsx, words in
 * lib/og-copy.ts — see the note in the first for why they were split out of
 * this file, which used to be the only one of these we had.
 */

const card = OG_CARDS["/"];

export const alt = card.alt;
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function OpenGraphImage() {
  return new ImageResponse(<OgCard {...card} />, { ...size });
}
