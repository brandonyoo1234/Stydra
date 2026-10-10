/**
 * Every shape of YouTube link a student can paste, and the id inside it.
 *
 * The import route read the id with one private regex, so nothing held which
 * links it took. It took four shapes and missed the one YouTube's Share button
 * gives for a recorded livestream — `youtube.com/live/<id>?si=…` — which is
 * what a recorded lecture very often is. The student was answered "That
 * doesn't look like a YouTube link. Copy the URL straight from … the Share
 * button", about the link the Share button had just given them.
 *
 * `ON_MAIN` below is that regex, byte for byte as the route had it. It is kept
 * for two things: to show the livestream link coming back null from it, and to
 * hold that the parser which replaced it (lib/youtube-id.ts) answers every
 * link the old one answered with the same id — the fix adds shapes and takes
 * none away.
 *
 * The last test is about the third transcript provider. The youtube-transcript
 * library reads the id out of a URL itself, with a pattern that knows neither
 * `/live/` nor `/shorts/`, and gives up before sending anything. So the route
 * hands it the id it already has. `globalThis.fetch` is replaced for that
 * test; nothing leaves the process.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { YoutubeTranscript } from "youtube-transcript";

import { youtubeVideoId } from "../lib/youtube-id";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** The route's own parser before this file existed. */
const ON_MAIN = /(?:v=|\/embed\/|\/shorts\/|youtu\.be\/)([a-zA-Z0-9_-]{11})/;
const onMain = (url: string) => url.match(ON_MAIN)?.[1] ?? null;

const ID = "dQw4w9WgXcQ";
const DASHED = "a-b_C3d-E_9";

/** A link, and whether the route already took it before `/live/` was read. */
const LINKS: [link: string, id: string, tookItBefore: boolean][] = [
  [`https://www.youtube.com/watch?v=${ID}`, ID, true],
  [`https://www.youtube.com/watch?feature=x&v=${ID}`, ID, true],
  [`https://www.youtube.com/watch?v=${ID}&t=42s`, ID, true],
  [`https://www.youtube.com/watch?v=${ID}&list=PLabcdefghijklmnop&index=3`, ID, true],
  [`https://www.youtube.com/watch?v=${ID}#t=1m`, ID, true],
  [`https://youtu.be/${ID}?si=AbCdEfGhIjKlMnOp`, ID, true],
  [`https://youtu.be/${ID}`, ID, true],
  [`https://www.youtube.com/shorts/${ID}`, ID, true],
  [`https://www.youtube.com/shorts/${ID}?feature=share`, ID, true],
  [`https://www.youtube.com/embed/${ID}`, ID, true],
  [`https://www.youtube-nocookie.com/embed/${ID}?start=10`, ID, true],
  [`https://m.youtube.com/watch?v=${ID}`, ID, true],
  [`https://music.youtube.com/watch?v=${ID}&si=abc`, ID, true],
  [`youtube.com/watch?v=${ID}`, ID, true],
  [`  https://www.youtube.com/watch?v=${ID}  `, ID, true],
  [`\thttps://youtu.be/${ID}\n`, ID, true],
  [`https://www.youtube.com/watch?v=${DASHED}`, DASHED, true],

  [`https://www.youtube.com/live/${ID}?si=abc`, ID, false],
  [`https://www.youtube.com/live/${ID}`, ID, false],
  [`https://youtube.com/live/${ID}?feature=share`, ID, false],
  [`https://www.youtube.com/live/${ID}?si=abc&t=3600s`, ID, false],
  [`https://www.youtube.com/live/${ID}#chat`, ID, false],
  [`https://www.youtube.com/live/${ID}/`, ID, false],
  [`https://m.youtube.com/live/${ID}?si=abc`, ID, false],
  [`youtube.com/live/${ID}?si=abc`, ID, false],
  [`  https://www.youtube.com/live/${ID}?si=abc \n`, ID, false],
  [`https://www.youtube.com/live/${DASHED}?si=abc`, DASHED, false],
  [`https://www.youtube.com/v/${ID}`, ID, false],
  [`https://www.youtube.com/v/${ID}?version=3`, ID, false],
];

const NOT_A_VIDEO = [
  "https://example.com/watch",
  "",
  "   ",
  "youtube.com/live/short",
  "youtube.com/@name/live",
  "https://www.youtube.com/@name/live",
  "https://www.youtube.com/@name/streams",
  "https://www.youtube.com/live/",
  "https://www.youtube.com/live",
  // A path segment that only starts like an id is not one.
  `https://www.youtube.com/live/${ID}extra`,
  `https://example.com/v/${ID}andmore`,
  "https://www.youtube.com/",
  "https://www.youtube.com/watch?v=tooshort",
  "biology lecture 4",
];

test("the Share link of a recorded livestream was not a YouTube link to the route", () => {
  assert.equal(onMain(`https://www.youtube.com/live/${ID}?si=abc`), null);
  for (const [link, , tookItBefore] of LINKS) {
    assert.equal(onMain(link) !== null, tookItBefore, `this table is wrong about what main did with ${JSON.stringify(link)}`);
  }
});

for (const [link, id] of LINKS) {
  test(`${JSON.stringify(link)} is video ${id}`, () => {
    assert.equal(youtubeVideoId(link), id);
  });
}

for (const text of NOT_A_VIDEO) {
  test(`${JSON.stringify(text)} is not a video`, () => {
    assert.equal(youtubeVideoId(text), null);
  });
}

test("every link the route took before is still taken, as the same video", () => {
  const odd = [
    // What the old regex took without it being a YouTube address at all. The
    // parser is not a host allow-list, and does not become one here.
    `https://example.com/embed/${ID}`,
    `v=${ID}`,
    `see youtu.be/${ID} from 12:30`,
    // Eleven characters out of a longer run: taken then, taken now.
    `https://www.youtube.com/watch?v=${ID}xyz`,
    `https://youtu.be/${ID}xyz`,
    // The query wins where it did, with a livestream path nowhere in sight.
    `https://www.youtube.com/watch?list=PLxyz&v=${ID}&pp=abc`,
    `https://www.youtube.com/attribution_link?u=%2Fwatch%3Fv=${ID}`,
  ];
  for (const link of [...LINKS.map(([l]) => l), ...NOT_A_VIDEO, ...odd]) {
    const before = onMain(link);
    if (before !== null) assert.equal(youtubeVideoId(link), before, link);
  }
  for (const link of odd) assert.notEqual(onMain(link), null, `${link} was meant to be one main accepted`);
});

test("the route reads the id with this parser and keeps no pattern of its own", () => {
  const route = withoutComments(src("app/api/extract-youtube/route.ts"));
  assert.match(route, /import \{ youtubeVideoId \} from "@\/lib\/youtube-id";/);
  assert.match(route, /const videoId = youtubeVideoId\(url\);/);
  assert.doesNotMatch(route, /extractVideoId/);
  assert.doesNotMatch(route, /\{11\}/, "a second id pattern in the route is a second opinion about which links are videos");
  assert.doesNotMatch(route, /youtu\\?\.be|\\\/shorts\\\/|\\\/embed\\\//, "the route is matching URL shapes itself again");
});

test("the last provider is handed the id, because it cannot find one in a livestream link", async () => {
  const live = `https://www.youtube.com/live/${ID}?si=abc`;
  const realFetch = globalThis.fetch;
  let asked = 0;
  globalThis.fetch = (async () => {
    asked++;
    return new Response("", { status: 404 });
  }) as typeof fetch;
  try {
    await assert.rejects(YoutubeTranscript.fetchTranscript(live), /video ID/i);
    assert.equal(asked, 0, "the library found an id in the link after all — this test's premise is gone");

    await YoutubeTranscript.fetchTranscript(youtubeVideoId(live)!).catch(() => null);
    assert.ok(asked > 0, "given the id, the library asks YouTube");
  } finally {
    globalThis.fetch = realFetch;
  }

  const route = withoutComments(src("app/api/extract-youtube/route.ts"));
  assert.match(route, /await fetchViaLibrary\(videoId, locale, outbound\)/);
  assert.doesNotMatch(route, /fetchTranscript\(url\b/, "the library is being handed the pasted text again");
});
