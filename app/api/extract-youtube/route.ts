import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { YoutubeTranscript } from "youtube-transcript";

function userFriendlyError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes("disabled") || msg.includes("no captions") || msg.includes("Could not get transcripts")) {
    return "This video doesn't have captions enabled. Try a different video or paste the transcript manually.";
  }
  if (msg.includes("unavailable") || msg.includes("private") || msg.includes("404")) {
    return "This video is unavailable or private. Check the URL and try again.";
  }
  if (msg.includes("Too Many Requests") || msg.includes("429")) {
    return "YouTube is rate limiting requests right now. Wait a minute and try again.";
  }
  return "Couldn't fetch the transcript. Make sure the video has captions enabled, or paste the transcript manually.";
}

export async function POST(req: Request) {
  const { errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  const { url } = await req.json();

  if (!url) {
    return NextResponse.json({ error: "No URL provided" }, { status: 400 });
  }

  const attempts = [
    () => YoutubeTranscript.fetchTranscript(url, { lang: "en" }),
    () => YoutubeTranscript.fetchTranscript(url, { lang: "en-US" }),
    () => YoutubeTranscript.fetchTranscript(url),
  ];

  let lastError: unknown;

  for (const attempt of attempts) {
    try {
      const transcript = await attempt();
      if (transcript && transcript.length > 0) {
        const text = transcript
          .map((item) => item.text)
          .join(" ")
          .replace(/\s+/g, " ")
          .trim();
        return NextResponse.json({ text });
      }
    } catch (err) {
      lastError = err;
      // If it's clearly a "no captions" error, no point trying other languages
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("disabled") || msg.includes("Could not get transcripts")) break;
    }
  }

  return NextResponse.json(
    { error: userFriendlyError(lastError) },
    { status: 400 }
  );
}
