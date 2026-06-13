import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { YoutubeTranscript } from "youtube-transcript";

export async function POST(req: Request) {
  const { errorResponse } = await requireAuth(req);
  if (errorResponse) return errorResponse;

  const { url } = await req.json();

  if (!url) {
    return NextResponse.json({ error: "No URL provided" }, { status: 400 });
  }

  // Try no-lang first — catches auto-generated captions regardless of language code.
  // Then fall back to explicit en / en-US for manually uploaded caption tracks.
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
        return NextResponse.json({ text });
      }
    } catch {
      // try next
    }
  }

  return NextResponse.json(
    {
      error:
        "Couldn't fetch the transcript. The video may have captions disabled, be private, or YouTube may be rate limiting. Try a different video or paste the transcript manually.",
    },
    { status: 400 }
  );
}
