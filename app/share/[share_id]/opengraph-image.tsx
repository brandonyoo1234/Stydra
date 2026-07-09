import { ImageResponse } from "next/og";
import { createClient } from "@supabase/supabase-js";

/**
 * Dynamic link-preview image for a shared pack (1200×630). This is the picture
 * that shows up when a share link is pasted anywhere — it's the free ad. Kept
 * text-only (no external fonts/images) so it renders fast and never fails.
 */

export const alt = "Stydra study pack";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!
);

export default async function Image({ params }: { params: Promise<{ share_id: string }> }) {
  const { share_id } = await params;
  const { data } = await supabase
    .from("packs")
    .select("title, flashcards")
    .eq("share_id", share_id)
    .single();

  const title = data?.title || "Shared study pack";
  const count = Array.isArray(data?.flashcards) ? data!.flashcards.length : 0;
  const clamped = title.length > 90 ? title.slice(0, 88) + "…" : title;

  return new ImageResponse(
    (
      <div
        style={{
          height: "100%",
          width: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: "#0a0a0a",
          padding: "72px",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              background: "#10B981",
              display: "flex",
            }}
          />
          <div style={{ color: "#ffffff", fontSize: 34, fontWeight: 700, letterSpacing: -1 }}>Stydra</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ color: "#10B981", fontSize: 26, fontWeight: 600, marginBottom: 14 }}>
            Shared study pack
          </div>
          <div style={{ color: "#ffffff", fontSize: 68, fontWeight: 800, lineHeight: 1.08, letterSpacing: -2 }}>
            {clamped}
          </div>
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end" }}>
          <div style={{ color: "#a1a1aa", fontSize: 30 }}>
            {count} flashcard{count === 1 ? "" : "s"} · quiz · spaced repetition
          </div>
          <div style={{ color: "#04120c", background: "#10B981", fontSize: 26, fontWeight: 700, padding: "14px 28px", borderRadius: 9999 }}>
            Study free →
          </div>
        </div>
      </div>
    ),
    size
  );
}
