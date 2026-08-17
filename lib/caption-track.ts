/**
 * Which of a video's caption tracks belongs to the student who pasted the link.
 *
 * /upload takes a YouTube URL, fetches a transcript, and drops it in the notes
 * box a pack is generated from. Picking the track was four lines inside the
 * route, and three of them said "en":
 *
 *     tracks.find((t) => t.languageCode === "en" && t.kind !== "asr") ||
 *     tracks.find((t) => t.languageCode === "en") ||
 *     tracks.find((t) => t.languageCode.startsWith("en")) ||
 *     tracks[0]
 *
 * with the library fallback behind it asking YouTube for `en` and then `en-US`
 * by name. The route was never told what the student reads: /upload sent it the
 * URL and nothing else, alone among the calls on that screen, every other one
 * of which carries `language: locale`.
 *
 * So a lecture published with captions in both Sinhala and English handed the
 * Sinhala student the English ones. Not a worse rendering of their material —
 * material they cannot read, in the box they are about to press Generate on,
 * on a screen whose whole promise is that the studying happens in their
 * language. What came back afterwards was a pack built by translating a
 * translation, when the words the lecturer actually said had been sitting in
 * the same response all along.
 *
 * The rule is that the transcript is chosen by the language the reader reads,
 * and English is not that language nine times out of ten. A caption track is
 * the reader's when its code names their language — `es`, `es-ES`, `es-419`,
 * `PT_BR` are all one answer, which is `localeFromParam`'s question and not a
 * second copy of it. Among the reader's own tracks a human-written one beats
 * YouTube's speech recogniser, but that preference is *under* the language and
 * not over it: a machine transcript a student can read beats a perfect one
 * they can't.
 *
 * When the video has nothing in their language, the video's own track stands —
 * `captionTracks[0]`, the one the uploader published — rather than whichever
 * track happens to be in ours. That is the narrowing this file makes, and it is
 * deliberate. For nine of the ten locales an English track is neither what the
 * student reads nor what the lecture is; it is a translation into a third
 * party's language, and handing that to /api/generate — which is separately
 * told to teach in the student's language — is strictly worse source material
 * than the original. A rung that exists only because English was once the only
 * language this app had is not a fallback, it is a leftover.
 */
import { bcp47, localeFromParam, type Locale } from "./i18n/config";

/** One caption track, as YouTube's player lists it. */
export type CaptionTrack = { baseUrl: string; languageCode: string; kind?: string };

/**
 * The track to fetch for a reader of `locale`, or null when the video has none.
 *
 * Total on purpose. The one caller already checks for an empty list before it
 * gets here, and a chooser that throws on the list it was written to handle is
 * a chooser whose caller has to know the order of its own checks.
 */
export function pickCaptionTrack<T extends CaptionTrack>(
  tracks: readonly T[],
  locale: Locale,
): T | null {
  const mine = tracks.filter((t) => localeFromParam(t.languageCode) === locale);
  return mine.find((t) => t.kind !== "asr") ?? mine[0] ?? tracks[0] ?? null;
}

/**
 * The `lang` values to ask a transcript API for, best first.
 *
 * Two, because the providers disagree about which they take: the bare ISO code
 * and the full BCP-47 tag are the same request written the two ways a caption
 * index gets keyed. For English this is `["en", "en-US"]`, which is the pair
 * the route asked for when English was the only thing it could ask for.
 */
export function captionLangs(locale: Locale): string[] {
  return [locale, bcp47(locale)];
}
