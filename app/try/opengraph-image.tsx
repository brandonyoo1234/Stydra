import { ImageResponse } from "next/og";
import { OgCard, OG_SIZE, OG_CONTENT_TYPE } from "@/lib/og-card";
import { OG_CARDS } from "@/lib/og-copy";

/**
 * /try is the highest-intent URL we own — it is the one pasted into a Reddit
 * comment or a group chat as "just try it, no signup" — and it was going out
 * with `twitter:card = summary_large_image` and no image at all.
 * See lib/og-card.tsx.
 */

const card = OG_CARDS["/try"];

export const alt = card.alt;
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function OpenGraphImage() {
  return new ImageResponse(<OgCard {...card} />, { ...size });
}
