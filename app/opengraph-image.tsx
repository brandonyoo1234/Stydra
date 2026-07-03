import { ImageResponse } from "next/og";

export const alt = "Stydra — Stop re-reading. Start remembering.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// OG images are rendered to a static PNG at build time — CSS variables don't
// exist here, so this file uses the forest brand palette directly.
const BG = "#0A1510";
const SURFACE = "#111D16";
const BORDER = "#1E3028";
const PRIMARY = "#10B981";
const TEXT = "#F0FDF4";
const MUTED = "#4B7A5E";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: BG,
          backgroundImage: `radial-gradient(720px 480px at 18% 0%, rgba(16,185,129,0.16), transparent 70%), radial-gradient(560px 420px at 92% 100%, rgba(16,185,129,0.10), transparent 70%)`,
          padding: "72px 80px",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 16,
              background: PRIMARY,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: BG,
              fontSize: 34,
              fontWeight: 800,
            }}
          >
            S
          </div>
          <div style={{ color: TEXT, fontSize: 40, fontWeight: 700 }}>Stydra</div>
          <div
            style={{
              marginLeft: 12,
              color: PRIMARY,
              fontSize: 22,
              letterSpacing: 4,
              textTransform: "uppercase",
            }}
          >
            The AI study workspace
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <div style={{ color: TEXT, fontSize: 96, fontWeight: 800, lineHeight: 1.02, letterSpacing: -3 }}>
            Stop re-reading.
          </div>
          <div style={{ color: PRIMARY, fontSize: 96, fontWeight: 800, lineHeight: 1.02, letterSpacing: -3 }}>
            Start remembering.
          </div>
        </div>

        <div style={{ display: "flex", gap: 14 }}>
          {["Flashcards in seconds", "Spaced repetition", "AI tutor", "Audio recaps"].map((chip) => (
            <div
              key={chip}
              style={{
                display: "flex",
                padding: "12px 24px",
                borderRadius: 999,
                background: SURFACE,
                border: `1px solid ${BORDER}`,
                color: MUTED,
                fontSize: 24,
              }}
            >
              {chip}
            </div>
          ))}
        </div>
      </div>
    ),
    { ...size }
  );
}
