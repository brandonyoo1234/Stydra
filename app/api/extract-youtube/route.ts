import { NextResponse } from "next/server";
import { YoutubeTranscript } from "youtube-transcript";

export async function POST(req: Request) {
  try {
    const { url } = await req.json();

    if (!url) {
      return NextResponse.json({ error: "No URL provided" }, { status: 400 });
    }

    let transcript;

    // Try English first, then fall back to any available language
    try {
      transcript = await YoutubeTranscript.fetchTranscript(url, { lang: "en" });
    } catch {
      try {
        transcript = await YoutubeTranscript.fetchTranscript(url, { lang: "en-US" });
      } catch {
        transcript = await YoutubeTranscript.fetchTranscript(url);
      }
    }

    if (!transcript || transcript.length === 0) {
      return NextResponse.json(
        { error: "No captions found for this video. Try a video with subtitles enabled." },
        { status: 400 }
      );
    }

    const text = transcript
      .map((item) => item.text)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();

    return NextResponse.json({ text });
  } catch (error) {
    console.error(error);
    return NextResponse.json(
      { error: "Could not fetch transcript. Make sure the video has English captions enabled." },
      { status: 500 }
    );
  }
}