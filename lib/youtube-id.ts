/**
 * The eleven-character video id inside whatever a student pasted.
 *
 * This lived in the import route as one regex that knew four shapes: `v=`,
 * `/embed/`, `/shorts/` and `youtu.be/`. A recorded livestream has a fifth.
 * YouTube's Share button hands out `https://www.youtube.com/live/<id>?si=…`
 * for every stream replay, and a recorded lecture is very often exactly that,
 * so the student who did what our own error message says — "copy the URL
 * straight from the Share button" — was told it did not look like a YouTube
 * link.
 *
 * A parser, not an allow-list of hosts. The four old shapes are read exactly
 * as they were, anywhere in the string, which is what lets a missing scheme,
 * surrounding spaces, `m.`, `music.` and `youtube-nocookie.com` through with
 * no rule of their own; nothing the route accepted is refused here, and
 * tests/youtube-url-forms.test.ts holds the old regex beside this one to say
 * so. The two added shapes are `/live/<id>` and the old player path
 * `/v/<id>`.
 *
 * The added shapes end where the id ends. `/live/` is a word a URL can hold
 * for other reasons, and the first eleven characters of a longer path segment
 * are not a video; an id nobody uploaded is not refused as a bad link, it is
 * sent to the transcript providers and counted as a failed import.
 */
const ID = "[a-zA-Z0-9_-]";

const VIDEO_ID = new RegExp(
  `(?:v=|\\/embed\\/|\\/shorts\\/|youtu\\.be\\/)(${ID}{11})` + `|\\/(?:live|v)\\/(${ID}{11})(?!${ID})`,
);

export function youtubeVideoId(url: string): string | null {
  const match = VIDEO_ID.exec(url);
  return match?.[1] ?? match?.[2] ?? null;
}
