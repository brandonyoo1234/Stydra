import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { YoutubeTranscript } from "youtube-transcript";
import { Innertube } from "youtubei.js";

function extractVideoId(url: string): string | null {
  const patterns = [
    /(?:v=|\/embed\/|\/shorts\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/,
  ];
  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match) return match[1];
  }
  return null;
}

async function fetchViaInnertube(url: string): Promise<string | null> {
  const videoId = extractVideoId(url);
  if (!videoId) return null;

  const yt = await Innertube.create({ retrieve_player: false });
  const info = await yt.getInfo(videoId);
  const transcriptData = await info.getTranscript();
  const segments = transcriptData?.transcript?.content?.body?.initial_segments;
  if (!segments || segments.length === 0) return null;

  const text = segments
    .map((s: { snippet?: { text?: string } }) => s?.snippet?.text ?? "")
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

  return text.length > 0 ? text : null;
}

async function fetchViaYoutubeTranscript(url: string): Promise<string | null> {
  const attempts = [
    () => YoutubeTranscript.fetchTranscript(url, { lang: "en" }),
    () => YoutubeTranscript.fetchTranscript(url, { lang: "en-US" }),
    () => YoutubeTranscript.fetchTranscript(url),
  ];

  for (const attempt of attempts) {
    try {
      const transcript = await attempt();
      if (transcript && transcript.length > 0) {
        return transcript
          .map((item) => item.text)
          .join(" ")
          .replace(/\s+/g, " ")
          .trim();
      }
    } catch {
      // try next
    }
  }
  return null;
}

export async function POST(req: Request) {
  const { errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  const { url } = await req.json();

  if (!url) {
    return NextResponse.json({ error: "No URL provided" }, { status: 400 });
  }

  // Try youtubei.js first (handles auto-generated captions, more reliable)
  try {
    const text = await fetchViaInnertube(url);
    if (text) return NextResponse.json({ text });
  } catch {
    // fall through to legacy library
  }

  // Fallback: youtube-transcript library
  try {
    const text = await fetchViaYoutubeTranscript(url);
    if (text) return NextResponse.json({ text });
  } catch {
    // fall through to error
  }

  return NextResponse.json(
    {
      error:
        "Couldn't fetch the transcript. The video may have captions disabled, be private, or YouTube may be rate limiting. Try a different video or paste the transcript manually.",
    },
    { status: 400 }
  );
}
