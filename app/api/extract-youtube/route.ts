import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { enforceRateLimit, refundRateLimit } from "@/lib/rate-limit";
import { unreadableBody } from "@/lib/ai-error";
import { YoutubeTranscript } from "youtube-transcript";

function extractVideoId(url: string): string | null {
  const match = url.match(/(?:v=|\/embed\/|\/shorts\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  return match?.[1] ?? null;
}

async function fetchViaSupadata(videoId: string): Promise<string | null> {
  const apiKey = process.env.SUPADATA_API_KEY;
  if (!apiKey) return null;

  const res = await fetch(
    `https://api.supadata.ai/v1/youtube/transcript?videoId=${videoId}&text=true`,
    { headers: { "x-api-key": apiKey } }
  );
  if (!res.ok) {
    console.error("[youtube] supadata error:", res.status, await res.text().catch(() => ""));
    return null;
  }
  const data = await res.json() as { content?: string; lang?: string };
  return data?.content?.trim() || null;
}

async function fetchViaInnerTube(videoId: string): Promise<string | null> {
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
  console.log("[youtube] innertube tracks:", tracks?.length ?? 0);
  if (!tracks?.length) return null;

  const track =
    tracks.find((t) => t.languageCode === "en" && t.kind !== "asr") ||
    tracks.find((t) => t.languageCode === "en") ||
    tracks.find((t) => t.languageCode.startsWith("en")) ||
    tracks[0];

  const captionRes = await fetch(track.baseUrl, {
    headers: { "User-Agent": "com.google.android.youtube/20.10.38 (Linux; U; Android 14)" },
  });
  const xml = await captionRes.text();
  console.log("[youtube] innertube caption xml len:", xml.length);
  if (xml.length < 50) return null;

  return xml
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\s+/g, " ").trim();
}

async function fetchViaLibrary(url: string): Promise<string | null> {
  const attempts = [
    () => YoutubeTranscript.fetchTranscript(url),
    () => YoutubeTranscript.fetchTranscript(url, { lang: "en" }),
    () => YoutubeTranscript.fetchTranscript(url, { lang: "en-US" }),
  ];
  for (const attempt of attempts) {
    try {
      const transcript = await attempt();
      if (transcript?.length) {
        return transcript.map((i) => i.text).join(" ").replace(/\s+/g, " ").trim();
      }
    } catch (err) {
      console.error("[youtube] library attempt failed:", err instanceof Error ? err.message : err);
    }
  }
  return null;
}

export async function POST(req: Request) {
  const { user, errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  // A URL we can't even parse never reaches a transcript provider, so it is
  // checked before the limiter logs a usage row.
  let body;
  try {
    body = await req.json();
  } catch {
    return unreadableBody("youtube");
  }
  const { url } = body;
  if (!url) return NextResponse.json({ error: "No URL provided", code: "bad_request" }, { status: 400 });

  const videoId = extractVideoId(url);
  if (!videoId) return NextResponse.json({ error: "Invalid YouTube URL", code: "bad_youtube_url" }, { status: 400 });

  const limited = await enforceRateLimit(req, user.id, "youtube");
  if (limited) return limited;

  // 1. Supadata (bypasses IP blocks — requires SUPADATA_API_KEY env var)
  try {
    const text = await fetchViaSupadata(videoId);
    if (text) { console.log("[youtube] supadata success"); return NextResponse.json({ text }); }
  } catch (err) {
    console.error("[youtube] supadata threw:", err instanceof Error ? err.message : err);
  }

  // 2. Direct InnerTube ANDROID API
  try {
    const text = await fetchViaInnerTube(videoId);
    if (text) { console.log("[youtube] innertube success"); return NextResponse.json({ text }); }
  } catch (err) {
    console.error("[youtube] innertube threw:", err instanceof Error ? err.message : err);
  }

  // 3. youtube-transcript library fallback
  try {
    const text = await fetchViaLibrary(url);
    if (text) { console.log("[youtube] library success"); return NextResponse.json({ text }); }
  } catch (err) {
    console.error("[youtube] library threw:", err instanceof Error ? err.message : err);
  }

  // All three providers came back empty. Whatever the cause — captions off, a
  // private video, YouTube blocking us — the student has no transcript, so the
  // attempt goes back.
  await refundRateLimit(user.id, "youtube");
  return NextResponse.json(
    {
      error:
        "Couldn't fetch the transcript. The video may be private, have captions disabled, or YouTube is rate limiting. Try another video or paste the transcript manually.",
      code: "transcript_failed",
    },
    { status: 400 }
  );
}
