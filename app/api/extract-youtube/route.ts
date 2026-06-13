import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { YoutubeTranscript } from "youtube-transcript";

export async function POST(req: Request) {
  const { errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  const { url } = await req.json();
  if (!url) return NextResponse.json({ error: "No URL provided" }, { status: 400 });

  // Try InnerTube ANDROID API directly — more reliable than the library on cloud IPs
  try {
    const videoIdMatch = url.match(/(?:v=|\/embed\/|\/shorts\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
    const videoId = videoIdMatch?.[1];
    if (videoId) {
      const playerRes = await fetch("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "com.google.android.youtube/20.10.38 (Linux; U; Android 14)",
          "X-YouTube-Client-Name": "3",
          "X-YouTube-Client-Version": "20.10.38",
        },
        body: JSON.stringify({
          context: { client: { clientName: "ANDROID", clientVersion: "20.10.38" } },
          videoId,
        }),
      });
      const playerData = await playerRes.json() as {
        captions?: {
          playerCaptionsTracklistRenderer?: {
            captionTracks?: Array<{ baseUrl: string; languageCode: string; kind?: string }>;
          };
        };
      };
      const tracks = playerData?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
      console.log("[youtube] innertube tracks:", tracks?.length ?? 0, "status:", playerRes.status);

      if (tracks && tracks.length > 0) {
        const track =
          tracks.find((t) => t.languageCode === "en" && t.kind !== "asr") ||
          tracks.find((t) => t.languageCode === "en") ||
          tracks.find((t) => t.languageCode.startsWith("en")) ||
          tracks[0];

        const captionRes = await fetch(track.baseUrl, {
          headers: {
            "User-Agent": "com.google.android.youtube/20.10.38 (Linux; U; Android 14)",
          },
        });
        const xml = await captionRes.text();
        console.log("[youtube] caption xml len:", xml.length);

        const text = xml
          .replace(/<[^>]+>/g, " ")
          .replace(/&amp;/g, "&")
          .replace(/&lt;/g, "<")
          .replace(/&gt;/g, ">")
          .replace(/&quot;/g, '"')
          .replace(/&#39;/g, "'")
          .replace(/\s+/g, " ")
          .trim();

        if (text.length > 50) {
          return NextResponse.json({ text });
        }
        console.log("[youtube] caption text too short, falling back");
      }
    }
  } catch (err) {
    console.error("[youtube] innertube error:", err instanceof Error ? err.message : err);
  }

  // Fallback: youtube-transcript library
  const attempts = [
    () => YoutubeTranscript.fetchTranscript(url),
    () => YoutubeTranscript.fetchTranscript(url, { lang: "en" }),
    () => YoutubeTranscript.fetchTranscript(url, { lang: "en-US" }),
  ];

  for (const attempt of attempts) {
    try {
      const transcript = await attempt();
      if (transcript && transcript.length > 0) {
        const text = transcript
          .map((item) => item.text)
          .join(" ")
          .replace(/\s+/g, " ")
          .trim();
        console.log("[youtube] library success, segments:", transcript.length);
        return NextResponse.json({ text });
      }
    } catch (err) {
      console.error("[youtube] library attempt failed:", err instanceof Error ? err.message : err);
    }
  }

  return NextResponse.json(
    { error: "Couldn't fetch the transcript. The video may be private, have no captions, or YouTube may be rate limiting. Try again or paste the transcript manually." },
    { status: 400 }
  );
}
