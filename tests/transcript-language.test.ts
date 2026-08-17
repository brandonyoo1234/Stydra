/**
 * A transcript is study material. It has to be in the language the student
 * reads.
 *
 * /upload's link box fetches a YouTube video's captions and puts them in the
 * notes box a pack is generated from. Which captions it fetched was decided by
 * matching the literal string "en" — three times over in the InnerTube
 * provider, and again in the library fallback, which asked YouTube for `en` and
 * then `en-US` by name. The route had no other answer available to it, because
 * /upload never told it one: that call sent the URL alone, and it was the only
 * call on the screen that didn't carry `language: locale`.
 *
 * So a student reading Sinhala pasted a lecture that publishes captions in both
 * Sinhala and English, and the box filled with English. Not a rougher version
 * of their material — material they cannot read, sitting under a Generate
 * button, on the screen whose entire promise is that the studying happens in
 * their language. What came back was a pack translated out of a translation,
 * with the words the lecturer actually said having been in the same response
 * the whole time. Nine of this app's ten locales were in that position, and the
 * tenth is the one the string was written for.
 *
 * The rule this file holds is the one thing the old ladder never asked: the
 * track is chosen by the reader. A caption track is theirs when its code names
 * their language — `es`, `es-ES`, `es-419`, `PT_BR` and `ZH-Hant` are one
 * answer each, which is `localeFromParam`'s question and not a second copy of
 * it. Preferring a human-written track to the speech recogniser's is real, and
 * it sits *under* the language rather than over it: a machine transcript a
 * student can read beats a flawless one they can't. And when the video has
 * nothing in their language, the video's own published track stands, because a
 * track chosen for being in *our* language is a translation into a third
 * party's — worse source material than the original, and no more readable.
 *
 * Checked over every language the app ships in, crossed with every other, in
 * every spelling a caption index writes a language code in — and the corpus is
 * put on trial first: the chooser this replaced is reimplemented below, and the
 * sweep is not trusted unless it is caught handing English to nine audiences.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { captionLangs, pickCaptionTrack, type CaptionTrack } from "../lib/caption-track";
import { LOCALES, bcp47, localeFromParam, type Locale } from "../lib/i18n/config";
import { block, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/**
 * The ways a caption index spells one language.
 *
 * YouTube writes some of these and not others, and which ones is not a fact
 * this app gets to depend on: the index is keyed by whatever the uploader's
 * captioning tool wrote, and the shapes below are the ones any BCP-47 producer
 * emits — the bare subtag, the region-qualified tag, either in either case,
 * with the separator either way round, and a UN-M49 region for the languages
 * that are spoken in more countries than they have codes for.
 */
function codeShapes(locale: Locale): string[] {
  const tag = bcp47(locale);
  return [locale, locale.toUpperCase(), tag, tag.toUpperCase(), tag.replace("-", "_"), `${locale}-419`];
}

/** A track in `code`, distinct from every other so a pick can be identified. */
function trackIn(code: string, kind?: string): CaptionTrack {
  return { baseUrl: `https://captions.test/${code}/${kind ?? "human"}`, languageCode: code, ...(kind ? { kind } : {}) };
}

/**
 * The chooser this replaced, so the corpus can be measured against something
 * known to be wrong rather than only against the code that has to pass.
 */
function englishFirst(tracks: readonly CaptionTrack[]): CaptionTrack {
  return tracks.find((t) => t.languageCode === "en" && t.kind !== "asr")
    ?? tracks.find((t) => t.languageCode === "en")
    ?? tracks.find((t) => t.languageCode.startsWith("en"))
    ?? tracks[0];
}

// ── The corpus, before it is trusted ───────────────────────────────────────

test("each language is spelled the several ways a caption index spells it", () => {
  for (const locale of LOCALES) {
    const shapes = codeShapes(locale);
    assert.equal(new Set(shapes).size, shapes.length, `${locale}: the same spelling counted twice`);
    assert.ok(
      shapes.filter((s) => s !== locale).length >= 4,
      `${locale}: the corpus is the bare code and little else, so it asks nothing`,
    );
    for (const shape of shapes) {
      assert.equal(localeFromParam(shape), locale, `${shape} does not name ${locale} — the corpus is wrong, not the code`);
    }
  }
});

test("the chooser this replaced fails the sweep, so the sweep is asking something", () => {
  let caught = 0;
  for (const reader of LOCALES) {
    if (reader === "en") continue;
    for (const mine of codeShapes(reader)) {
      const list = [trackIn("en"), trackIn(mine)];
      if (englishFirst(list).languageCode !== mine) caught++;
    }
  }
  assert.equal(
    caught, (LOCALES.length - 1) * codeShapes("es").length,
    "the old chooser handed the reader their own language — then this sweep proves nothing",
  );
});

// ── The rule ───────────────────────────────────────────────────────────────

test("the transcript a student is handed is in the language they read", () => {
  let checked = 0;
  for (const reader of LOCALES) {
    for (const other of LOCALES) {
      if (other === reader) continue;
      for (const mine of codeShapes(reader)) {
        for (const theirs of codeShapes(other)) {
          const ours = trackIn(mine);
          const alien = trackIn(theirs);
          for (const tracks of [[ours, alien], [alien, ours]]) {
            assert.equal(
              pickCaptionTrack(tracks, reader), ours,
              `a reader of ${reader} was handed ${theirs} while ${mine} was on the same video`,
            );
            checked++;
          }
        }
      }
    }
  }
  assert.ok(checked >= LOCALES.length * 100, `only ${checked} videos were put in front of a reader`);
});

test("a machine transcript a student can read beats a written one they can't", () => {
  let checked = 0;
  for (const reader of LOCALES) {
    for (const other of LOCALES) {
      if (other === reader) continue;
      const auto = trackIn(bcp47(reader), "asr");
      const written = trackIn(bcp47(other));
      for (const tracks of [[written, auto], [auto, written]]) {
        assert.equal(
          pickCaptionTrack(tracks, reader), auto,
          `a reader of ${reader} was handed a hand-written ${other} track over their own`,
        );
        checked++;
      }
    }
  }
  assert.ok(checked >= LOCALES.length * 2, `only ${checked} comparisons`);
});

test("within a student's own language the written track beats the recogniser's", () => {
  for (const reader of LOCALES) {
    const auto = trackIn(reader, "asr");
    const written = trackIn(bcp47(reader));
    for (const tracks of [[auto, written], [written, auto]]) {
      assert.equal(
        pickCaptionTrack(tracks, reader), written,
        `a reader of ${reader} got YouTube's guess at the audio while a real transcript was listed`,
      );
    }
  }
});

test("a video with none of the reader's language falls back to its own track, not to ours", () => {
  let checked = 0;
  for (const reader of LOCALES) {
    const others = LOCALES.filter((l) => l !== reader);
    for (const first of others) {
      for (const second of others) {
        if (second === first) continue;
        const tracks = [trackIn(first), trackIn(second)];
        assert.equal(
          pickCaptionTrack(tracks, reader), tracks[0],
          `a reader of ${reader} got ${second} — a language picked for not being theirs either`,
        );
        checked++;
      }
    }
  }
  assert.ok(checked >= LOCALES.length * 50, `only ${checked} videos`);
  assert.equal(pickCaptionTrack([], "en"), null, "a video with no captions has no track to hand over");
});

test("the language a transcript API is asked for is the reader's, in both spellings", () => {
  for (const locale of LOCALES) {
    const asked = captionLangs(locale);
    for (const lang of asked) {
      assert.equal(localeFromParam(lang), locale, `a reader of ${locale} has ${lang} asked for on their behalf`);
    }
    assert.ok(asked.includes(locale), `${locale}: the bare code is how half of these indexes are keyed`);
    assert.ok(asked.includes(bcp47(locale)), `${locale}: the region-qualified tag is how the other half are`);
  }
});

// ── The wiring, which no unit test can reach ───────────────────────────────

test("nothing on the transcript path names a language the reader didn't", () => {
  const route = withoutComments(src("app/api/extract-youtube/route.ts"));

  for (const locale of LOCALES) {
    assert.doesNotMatch(
      route, new RegExp(`["'\`]${locale}(?:[-_][A-Za-z0-9]+)?["'\`]`, "i"),
      `the route spells ${locale} out — a language it did not get from the student`,
    );
  }

  const coerced = [...route.matchAll(/coerceLocale\(([^)]*)\)/g)].map((m) => m[1].trim());
  assert.deepEqual(
    coerced, ["language"],
    "the locale this route works in is the one the request carried, or it is a guess about a person",
  );

  for (const provider of ["fetchViaSupadata", "fetchViaInnerTube", "fetchViaLibrary"]) {
    assert.match(
      route, new RegExp(`await ${provider}\\([^)]*\\blocale\\b`),
      `${provider} is not told what the student reads, so whatever it answers first decides for the rest`,
    );
  }
  assert.match(
    route, /lang=\$\{locale\}/,
    "the first provider is asked by video and not by language, so it settles the question before the others see it",
  );
});

test("/upload tells the transcript route who is waiting for it", () => {
  const upload = withoutComments(src("app/upload/page.tsx"));

  const at = upload.indexOf('"/api/extract-youtube"');
  assert.notEqual(at, -1, "/upload no longer asks for a transcript — this guard has stopped guarding");

  const init = block(upload, upload.indexOf("{", at));
  assert.match(
    init, /language:\s*locale/,
    "the link box asks for a transcript without saying who reads it, which is how English became the answer",
  );
});
