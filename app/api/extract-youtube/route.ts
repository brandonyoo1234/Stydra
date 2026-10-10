import { NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth-api";
import { enforceRateLimit, refundRateLimit, voidRateLimit } from "@/lib/rate-limit";
import { unreadableBody } from "@/lib/ai-error";
import { fetchWithDeadline, raceDeadline } from "@/lib/fetch-deadline";
import { captionLangs, pickCaptionTrack } from "@/lib/caption-track";
import { youtubeVideoId } from "@/lib/youtube-id";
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

/**
 * How many requests this one import has sent to a transcript provider.
 *
 * Counted where each request is made rather than worked out afterwards from
 * which providers are configured, because it decides what a failed import
 * costs: see the fall-through at the bottom of POST. One per request, so a
 * provider added later has to say when it has left the building too.
 */
type Outbound = { sent: number };

async function fetchViaSupadata(videoId: string, locale: Locale, outbound: Outbound): Promise<string | null> {
  const apiKey = process.env.SUPADATA_API_KEY;
  if (!apiKey) return null;

  // Asked for by language, not just by video. Left unasked this provider
  // answers with the video's default track, which for a Sinhala student
  // watching an English lecture with Sinhala captions is the wrong one — and
  // it is the first provider tried, so it decides for the other two.
  outbound.sent++;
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

async function fetchViaInnerTube(videoId: string, locale: Locale, outbound: Outbound): Promise<string | null> {
  outbound.sent++;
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

  outbound.sent++;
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

// Given the id, not what the student pasted. The library looks for an id in a
// URL with a pattern of its own, which knows neither `/live/` nor `/shorts/`
// and throws before asking YouTube anything; eleven characters it takes as
// they are. One parser decides which links are videos (lib/youtube-id.ts).
async function fetchViaLibrary(videoId: string, locale: Locale, outbound: Outbound): Promise<string | null> {
  const attempts = [
    () => YoutubeTranscript.fetchTranscript(videoId),
    ...captionLangs(locale).map((lang) => () => YoutubeTranscript.fetchTranscript(videoId, { lang })),
  ];
  for (const attempt of attempts) {
    try {
      // raceDeadline, not fetchWithDeadline: this library opens its own
      // connection and takes no signal, so the wait is what gets bounded and
      // the request itself is left to finish into nothing. Worth it anyway —
      // three attempts that can each hang forever is three ways for the route
      // to end in a platform kill instead of an answer.
      outbound.sent++;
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
  // Typed, not just truthy. The id was read with `url.match`, so anything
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

  const videoId = youtubeVideoId(url);
  if (!videoId) return NextResponse.json({ error: "Invalid YouTube URL", code: "bad_youtube_url" }, { status: 400 });

  const limited = await enforceRateLimit(req, user.id, "youtube");
  if (limited) return limited;

  const outbound: Outbound = { sent: 0 };

  // 1. Supadata (bypasses IP blocks — requires SUPADATA_API_KEY env var)
  try {
    const text = await fetchViaSupadata(videoId, locale, outbound);
    if (text) { console.log("[youtube] supadata success"); return NextResponse.json({ text }); }
  } catch (err) {
    console.error("[youtube] supadata threw:", err instanceof Error ? err.message : err);
  }

  // 2. Direct InnerTube ANDROID API
  try {
    const text = await fetchViaInnerTube(videoId, locale, outbound);
    if (text) { console.log("[youtube] innertube success"); return NextResponse.json({ text }); }
  } catch (err) {
    console.error("[youtube] innertube threw:", err instanceof Error ? err.message : err);
  }

  // 3. youtube-transcript library fallback
  try {
    const text = await fetchViaLibrary(videoId, locale, outbound);
    if (text) { console.log("[youtube] library success"); return NextResponse.json({ text }); }
  } catch (err) {
    console.error("[youtube] library threw:", err instanceof Error ? err.message : err);
  }

  // All three providers came back empty. Whatever the cause — captions off, a
  // private video, YouTube blocking us — the student has no transcript.
  //
  // The attempt used to go back whole: `refundRateLimit` deletes the usage row,
  // and a deleted row is on neither the per-minute count nor the month's. So a
  // request that fails was never counted by anything, and a request can be made
  // to fail on purpose — any eleven characters that aren't a video will do. One
  // free account looping this route reached Supadata on every turn, twelve
  // times in under a second in the test that found it, with no ceiling: the
  // paid key's shared allowance, which is every other student's YouTube import,
  // and YouTube's patience with our address, spent by somebody who was never
  // metered at all.
  //
  // So once anything has been sent, the row is voided instead: it stops being a
  // `youtube` row and stays on the minute's count, which reads the whole
  // family (`spendRoutes` in lib/rate-limit.ts) — four a minute, worked or not.
  //
  // The month is given back. This route has no plan quota apart from the
  // month's fair-use ceiling, ten imports for a free account, and for a while
  // the voided row sat on that too: ten links with captions off, or ten honest
  // retries while our own provider was down, and YouTube import was closed
  // until the 1st for a student who had been handed nothing. So the month
  // counts `youtube` rows alone (`MONTH_FORGIVES_FAILURE`, same file), which
  // are the imports that worked. The price is that the minute is then the only
  // bound on a loop of links that can never work — four lookups a minute per
  // account, with no monthly stop behind it. That is accepted: no model tokens
  // are spent here, and the other choice charged every honest failure.
  //
  // The plain refund is kept for the import that never left the process, which
  // is the only kind that provably cost nothing. With InnerTube unconditional
  // that is no request today; it is here so that a provider chain that can be
  // skipped whole — every key missing, a kill switch — does not start charging
  // for nothing.
  if (outbound.sent > 0) await voidRateLimit(user.id, "youtube");
  else await refundRateLimit(user.id, "youtube");
  return NextResponse.json(
    {
      error:
        "Couldn't fetch the transcript. The video may be private, have captions disabled, or YouTube is rate limiting. Try another video or paste the transcript manually.",
      code: "transcript_failed",
    },
    { status: 400 }
  );
}
