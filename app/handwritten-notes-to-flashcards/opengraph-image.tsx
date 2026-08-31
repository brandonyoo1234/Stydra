import { ImageResponse } from "next/og";
import { OgCard, OG_SIZE, OG_CONTENT_TYPE } from "@/lib/og-card";
import { OG_CARDS } from "@/lib/og-copy";

/** Link preview for the "handwritten notes to flashcards" search-intent page. See lib/og-card.tsx. */

const card = OG_CARDS["/handwritten-notes-to-flashcards"];

export const alt = card.alt;
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

export default function OpenGraphImage() {
  return new ImageResponse(<OgCard {...card} />, { ...size });
}
