import { ImageResponse } from "next/og";
import { OgCard, OG_SIZE, OG_CONTENT_TYPE } from "@/lib/og-card";
import { OG_CARDS } from "@/lib/og-copy";

/**
 * The card for the page whose whole argument is "look before you commit" — so
 * the one most likely to be pasted as an answer to "is it any good?". Without
 * its own image it would unfurl with the site card, which asks for the sale
 * this page deliberately doesn't. See lib/og-card.tsx.
 */

const card = OG_CARDS["/example"];

export const alt = card.alt;
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function OpenGraphImage() {
  return new ImageResponse(<OgCard {...card} />, { ...size });
}
