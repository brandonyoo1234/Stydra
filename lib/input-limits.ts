/**
 * Request-size caps for the routes that spend Anthropic tokens.
 *
 * lib/rate-limit.ts caps how MANY calls a user can make. It says nothing about
 * how big each one is, and the cost of a model call is driven almost entirely
 * by input length — so without this, one user inside their quota could spend
 * hundreds of times what the limits were sized for. The generate route is the
 * sharp end: it runs Sonnet, and a pasted textbook is ~500k tokens in a single
 * request that the per-minute and per-month counters both see as "one call".
 *
 * The caps are deliberately generous — well past what produces a good study
 * pack — so a real student with a long lecture transcript never sees them.
 * They exist to stop the outlier, not to shape normal use.
 *
 * Client-side slicing does not count. Every one of these routes is reachable
 * with nothing but a valid JWT and curl.
 */
import { NextResponse } from "next/server";

import { MAX_NOTES_CHARS } from "./notes-limits";

/**
 * Re-exported, not defined here, so the ten routes and tests that import it
 * from this module keep working while the browser can read the same number
 * without pulling `next/server` into its bundle. See lib/notes-limits.ts —
 * /upload disables Generate on exactly the value this file answers 413 on.
 */
export { MAX_NOTES_CHARS };

/**
 * Numbers in `vars` travel as numbers, never as text.
 *
 * A route has no idea who is reading it. It names a failure with a `code`, the
 * browser picks the words (lib/api-response.ts), and `interpolate` in lib/i18n
 * prints each numeric var the way the reader's language writes it — 80.000 to a
 * German reader, 8,50,000 to a Hindi one. It can only do that to a value that is
 * still a number when it arrives.
 *
 * These two counts used to be rounded to "80k" and "1.5M" here, which
 * translated the sentence and left the number inside it in English — an English
 * magnitude suffix and a full stop, in the middle of a Japanese message, on the
 * upload screen a student meets before anything else.
 *
 * Exact rather than rounded, which also retires the reason the rounding needed a
 * direction: at 80,001 characters "80k, and the limit is 80k" read as the app
 * refusing something it had just said was allowed. Two exact numbers can't
 * collide, and grouped digits are no harder to read than a suffix.
 */

/** The English `error` sentence is for logs and non-browser callers, so it is
 *  the one place a number here is formatted rather than sent. */
const enUs = (n: number) => n.toLocaleString("en-US");

/** Quiz and podcast are built from a pack that already went through generate. */
export const MAX_PACK_TEXT_CHARS = 40_000;

/** Deep dive gets a topic list, not source material. */
export const MAX_TOPICS_CHARS = 4_000;

/** One tutor turn, and one free-recall answer. Both are things a person types. */
export const MAX_MESSAGE_CHARS = 4_000;

/** Flashcard question/answer pairs passed back for grading or explaining. */
export const MAX_CARD_TEXT_CHARS = 4_000;

/** Turns of tutor history replayed to the model on each message. */
export const MAX_HISTORY_TURNS = 20;

/**
 * Ceiling on an uploaded PDF, checked against `file.size` BEFORE the body is
 * buffered. /api/extract-pdf used to check a size only on its scanned-PDF
 * branch, which is reached after `arrayBuffer()` and a full unpdf parse have
 * already happened — so an arbitrarily large upload was read into memory and
 * parsed before anything looked at how big it was.
 *
 * Generous on purpose: a scanned lecture course legitimately runs to tens of
 * megabytes, and the vision path caps itself far lower anyway.
 *
 * Much larger than the browser-side ceiling in lib/upload-limits.ts, and that
 * is not an oversight to reconcile. Vercel refuses a body over 4.5 MB before
 * this route runs at all, so this number never applies to an upload from our
 * own form — it's the backstop for a request that didn't come from one, and
 * the limit that would still be doing the work on a host without an edge cap.
 */
export const MAX_PDF_UPLOAD_BYTES = 40 * 1024 * 1024;

/**
 * Ceiling on the text an extraction route hands back to the browser.
 *
 * Deliberately several times MAX_NOTES_CHARS rather than equal to it: extracted
 * text lands in an editable textarea, and someone with a 90k-character deck
 * should get the chance to trim it into a pack rather than be refused at upload
 * time. Past this the textarea itself stops being usable and splitting the file
 * is the only real answer, so say so here rather than after another round trip.
 */
export const MAX_EXTRACTED_CHARS = MAX_NOTES_CHARS * 5;

/** Shared by every extraction route, so they can't drift on the message. */
export function checkExtracted(text: string): NextResponse | null {
  if (text.length <= MAX_EXTRACTED_CHARS) return null;
  return NextResponse.json(
    {
      error: `That file has ${enUs(
        text.length
      )} characters of text in it — too much for one study pack. Split it into smaller files (a chapter or a lecture each) and you'll get better cards anyway.`,
      code: "text_too_long",
      vars: { size: text.length, limit: MAX_EXTRACTED_CHARS },
    },
    { status: 413 }
  );
}

/**
 * Rejects `value` if it isn't a non-empty string within `max` characters.
 * Returns null when it's fine, so call sites read:
 *
 *   const bad = checkText(notes, MAX_NOTES_CHARS, "notes");
 *   if (bad) return bad;
 *
 * Rejecting rather than truncating is the deliberate choice: silently building
 * a pack from the first 40 pages of a 300-page upload looks to the student like
 * the app just ignored most of their material, and they'd have no way to tell
 * that from a bad generation.
 */
export function checkText(
  value: unknown,
  max: number,
  label: string
): NextResponse | null {
  if (typeof value !== "string" || value.trim().length === 0) {
    return NextResponse.json(
      { error: `No ${label} received.`, code: "text_missing" },
      { status: 400 }
    );
  }
  if (value.length > max) {
    return NextResponse.json(
      {
        error: `That's a lot of material — ${enUs(value.length)} characters, and the limit is ${enUs(
          max
        )}. Split it into a few smaller uploads and you'll get better packs anyway.`,
        code: "text_too_long",
        // The two numbers are the whole point of this message, and the label
        // ("notes", "topics") is ours rather than the student's — so the sizes
        // travel and the label doesn't.
        vars: { size: value.length, limit: max },
      },
      { status: 413 }
    );
  }
  return null;
}

/**
 * The tutor replays the user's whole library as context on every turn, so its
 * budget has to hold 30 packs' worth of trimmed cards, not one pack's.
 */
export const MAX_TUTOR_CONTEXT_CHARS = 150_000;

/**
 * Same idea for an array: caps both how many entries and how much text.
 * A count limit alone is not enough — ten cards with a megabyte of text each
 * is still a megabyte, and `slice()` on the server happens after the request
 * has already been read.
 */
export function checkCards(
  value: unknown,
  maxItems: number,
  maxChars: number,
  label: string
): NextResponse | null {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value)) {
    return NextResponse.json(
      { error: `Invalid ${label}.`, code: "bad_request" },
      { status: 400 }
    );
  }
  if (value.length > maxItems) {
    return NextResponse.json(
      { error: `Too many ${label} in one request.`, code: "payload_too_large" },
      { status: 413 }
    );
  }
  const total = value.reduce(
    (n: number, c: unknown) => n + JSON.stringify(c ?? "").length,
    0
  );
  if (total > maxChars) {
    return NextResponse.json(
      { error: `Those ${label} are too large for one request.`, code: "payload_too_large" },
      { status: 413 }
    );
  }
  return null;
}

/**
 * A number a request states, read as a count or not at all.
 *
 * The two checks above refuse; this one reads. That is the right shape for the
 * fields it exists for: `/api/study-plan` is handed eight numbers describing a
 * deck it already has — how many cards, how many hard, how many days until the
 * exam — and every one of them is decoration around the material rather than
 * the material. A plan built from the right cards with one count wrong is worth
 * more to the student than a 400, so these are read into range instead.
 *
 * `Number(value)` is the wrong reader for the same reason it was wrong for a
 * quiz's correct index: `null`, `""`, `[]` and `false` all come out as 0, and
 * everything else comes out as NaN — which is not a number a prompt refuses, it
 * is the word "NaN" printed into a paid generation. A field that simply isn't
 * sent did exactly that: "Total flashcards: undefined", and on the line that
 * decides what gets written, "Write a NaN-day study plan".
 *
 * Floored at zero and truncated because these count flashcards and calendar
 * days. There is no such thing as minus four cards or four and a half, and a
 * negative arrives for a real reason: an exam date stays set after the day goes
 * by, so the browser's own `getDaysUntilExam` returns -3 and the prompt asked
 * for a "-3-day study plan".
 */
export function requestCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(Math.trunc(value), 0)
    : 0;
}
