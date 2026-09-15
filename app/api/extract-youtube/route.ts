import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { enforceRateLimit, refundRateLimit } from "@/lib/rate-limit";
import { unreadableBody } from "@/lib/ai-error";
import { fetchWithDeadline, raceDeadline } from "@/lib/fetch-deadline";
import { captionLangs, pickCaptionTrack } from "@/lib/caption-track";
import { coerceLocale } from "@/lib/i18n/content-language";
import type { Locale } from "@/lib/i18n/config";
import { YoutubeTranscript } from "youtube-transcript";

/**
 * How long any one transcript provider gets before the next one is tried.
 *
 * The three below run in sequence and each has its own catch, which reads like
 * a fallback chain and wasn't one: none of them could time out, so a provider
 * that accepted the connection and went quiet — YouTube throttling us is the
 * common way — took the whole route with it. The student waited out the
 * platform's own kill on a video whose captions the *second* provider would
 * have handed over in a second.
 *
 * Sized so all three plus the library's three attempts still finish inside the
 * client's own budget for this route, which is what decides whether anybody is
 * still there to receive the answer.
 */
const PROVIDER_DEADLINE_MS = 20_000;

function extractVideoId(url: string): string | null {
  const match = url.match(/(?:v=|\/embed\/|\/shorts\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
  return match?.[1] ?? null;
}

async function fetchViaSupadata(videoId: string, locale: Locale): Promise<string | null> {
  const apiKey = process.env.SUPADATA_API_KEY;
  if (!apiKey) return null;

  // Asked for by language, not just by video. Left unasked this provider
  // answers with the video's default track, which for a Sinhala student
  // watching an English lecture with Sinhala captions is the wrong one — and
  // it is the first provider tried, so it decides for the other two.
  const res = await fetchWithDeadline(
    `https://api.supadata.ai/v1/youtube/transcript?videoId=${videoId}&text=true&lang=${locale}`,
    { headers: { "x-api-key": apiKey } },
    { ms: PROVIDER_DEADLINE_MS },
  );
  if (!res.ok) {
    console.error("[youtube] supadata error:", res.status, await res.text().catch(() => ""));
    return null;
  }
  const data = await res.json() as { content?: string; lang?: string };
  return data?.content?.trim() || null;
}

async function fetchViaInnerTube(videoId: string, locale: Locale): Promise<string | null> {
  const playerRes = await fetchWithDeadline("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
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
  }, { ms: PROVIDER_DEADLINE_MS });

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

  const track = pickCaptionTrack(tracks, locale);
  if (!track) return null;

  const captionRes = await fetchWithDeadline(track.baseUrl, {
    headers: { "User-Agent": "com.google.android.youtube/20.10.38 (Linux; U; Android 14)" },
  }, { ms: PROVIDER_DEADLINE_MS });
  const xml = await captionRes.text();
  console.log("[youtube] innertube caption xml len:", xml.length);
  if (xml.length < 50) return null;

  return xml
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\s+/g, " ").trim();
}

async function fetchViaLibrary(url: string, locale: Locale): Promise<string | null> {
  const attempts = [
    () => YoutubeTranscript.fetchTranscript(url),
    ...captionLangs(locale).map((lang) => () => YoutubeTranscript.fetchTranscript(url, { lang })),
  ];
  for (const attempt of attempts) {
    try {
      // raceDeadline, not fetchWithDeadline: this library opens its own
      // connection and takes no signal, so the wait is what gets bounded and
      // the request itself is left to finish into nothing. Worth it anyway —
      // three attempts that can each hang forever is three ways for the route
      // to end in a platform kill instead of an answer.
      const transcript = await raceDeadline(attempt(), PROVIDER_DEADLINE_MS);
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
  let body: { url?: unknown; language?: unknown } | null;
  try {
    body = await req.json();
  } catch {
    return unreadableBody("youtube");
  }
  const { url, language } = body ?? {};
  // The language the answer is for. Every other call /upload makes carries it;
  // this one didn't, so the transcript was fetched for nobody in particular
  // and English got the benefit of the doubt.
  const locale = coerceLocale(language);
  // Typed, not just truthy. `extractVideoId` calls `url.match`, so anything
  // truthy that isn't a string — `{}`, `["…"]`, a number — walked past `!url`
  // and threw a TypeError out of POST, which the platform answers with a bare
  // 500 instead of the `{ error, code }` this route is supposed to speak. This
  // was the one field in the API that reached a String method without being
  // proved a string first; every other route gets there through `checkText` in
  // lib/input-limits.ts, which takes `unknown` precisely so it can refuse a
  // non-string rather than trust one. A body of literal `null` parses to `null`
  // and used to throw on the destructure a line above, for the same reason and
  // with the same result, so it is read through `?? {}`.
  //
  // Both reuse the `bad_request` a missing URL already answered rather than
  // adding a code: `errors.badRequest` is "the route couldn't parse the body",
  // which is what a URL that isn't a string is, and no real client can send
  // one — /upload posts `youtubeUrl` from a text input.
  if (typeof url !== "string" || !url.trim()) {
    return NextResponse.json({ error: "No URL provided", code: "bad_request" }, { status: 400 });
  }

  const videoId = extractVideoId(url);
  if (!videoId) return NextResponse.json({ error: "Invalid YouTube URL", code: "bad_youtube_url" }, { status: 400 });

  const limited = await enforceRateLimit(req, user.id, "youtube");
  if (limited) return limited;

  // 1. Supadata (bypasses IP blocks — requires SUPADATA_API_KEY env var)
  try {
    const text = await fetchViaSupadata(videoId, locale);
    if (text) { console.log("[youtube] supadata success"); return NextResponse.json({ text }); }
  } catch (err) {
    console.error("[youtube] supadata threw:", err instanceof Error ? err.message : err);
  }

  // 2. Direct InnerTube ANDROID API
  try {
    const text = await fetchViaInnerTube(videoId, locale);
    if (text) { console.log("[youtube] innertube success"); return NextResponse.json({ text }); }
  } catch (err) {
    console.error("[youtube] innertube threw:", err instanceof Error ? err.message : err);
  }

  // 3. youtube-transcript library fallback
  try {
    const text = await fetchViaLibrary(url, locale);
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
