/**
 * Vision transcription for study material that has no text layer:
 * photos of handwritten notes, phone snaps of a whiteboard or textbook page,
 * and scanned PDFs where `unpdf` comes back empty.
 *
 * Deliberately uses Haiku. The job is transcription, not reasoning, and this
 * runs on multi-page scans where a stronger model would cost real money for no
 * gain — /api/generate still builds the pack with the better model afterwards.
 */

import { anthropicFetch, AI_VISION_DEADLINE_MS, AI_MODEL } from "./ai-error";
import { mayHaveBilled } from "./ai-billed";
import { readProse, type Prose } from "./model-json";

// The caps themselves live in lib/vision-limits.ts, and are re-exported here so
// the routes that enforce them go on importing them from the module that does
// the transcribing. They moved because this file reaches Anthropic through
// lib/ai-error.ts, which imports `next/server` — and /upload's file picker,
// which is a client component, has to know the photo cap *before* it lets a
// student upload something the route will refuse. See lib/vision-limits.ts.
export { MAX_IMAGE_BYTES, MAX_PDF_BYTES } from "./vision-limits";

const PROMPT = `You are transcribing study material so a student can turn it into flashcards.

Write out everything on the page(s) as clean, readable text:
- Keep headings, numbered lists and bullet structure.
- Transcribe handwriting as faithfully as you can. If a word is genuinely illegible, write [?] rather than guessing.
- Write maths and formulas in plain readable notation (e.g. "x^2 + 3x - 4 = 0", "ΔH = -92 kJ/mol").
- For diagrams, charts or tables: describe what they show and include the labels and values, so the content is still studiable.
- Skip page furniture — page numbers, headers, footers, watermarks, slide template text.

Output the transcription only. No preamble, no commentary, no markdown code fences.`;

type Block =
  | { type: "image"; source: { type: "base64"; media_type: string; data: string } }
  | { type: "document"; source: { type: "base64"; media_type: "application/pdf"; data: string } };

/**
 * A read that failed, and whether the provider may have charged for it.
 *
 * The three routes that call this file never see the Response, so the fork
 * every other AI route makes on it (lib/ai-billed.ts) has to travel on the
 * error. It used to be a plain `Error` for every ending, and each caller gave
 * the attempt back on any throw — including the 504 `anthropicFetch` reports
 * for a call that never came back, which a caller can produce at will by
 * dropping the socket and which says nothing about whether the provider
 * finished reading. On /api/try/photo, which has no account behind it, that
 * was an unmetered vision call per request.
 *
 * `billed` is `mayHaveBilled`'s answer for a response that was not ok, and
 * `true` for a 2xx whose body could not be used: the provider answered, and
 * the tokens went out whatever came back.
 *
 * `status` is the provider's own, and is there only for a response that was
 * not ok. "Refused" turned out to be three different things to say to a
 * student: a 413 or a 400 about the document is this file and will be refused
 * the same way on every retry, a 529 is a minute's wait, and the rest is an
 * outage. A 2xx that could not be read carries none, so a caller cannot mistake
 * an answer for a refusal. It is also what `anthropicFetch` reports for a call
 * that never reached the provider (503) or never came back (504), so those two
 * numbers are not the provider's word for anything.
 */
export class VisionError extends Error {
  readonly billed: boolean;
  readonly status?: number;
  constructor(message: string, billed: boolean, status?: number) {
    super(message);
    this.name = "VisionError";
    this.billed = billed;
    this.status = status;
  }
}

/**
 * Whether a failed read may have been billed. Anything that is not this file's
 * own error says nothing about the provider — the call may never have gone out
 * — so it reads as unbilled, which is what a refund needs to be honest.
 */
export function visionBilled(err: unknown): boolean {
  return err instanceof VisionError && err.billed;
}

/**
 * What one vision call came back with.
 *
 * `readProse` is the reading, and it is `lib/model-json.ts`'s rather than this
 * file's because six other routes want the same two facts. Both mattered here
 * first. `data.content[0].text` takes one block where the API answers with an
 * array, so anything after the first is dropped without a trace. And it ignores
 * `stop_reason`, which is the only place the API says the answer is unfinished:
 * `max_tokens` means the model hit its ceiling partway down the page, and what
 * comes back is half a document that reads like a whole one. A student
 * uploading a 40-page scan gets the first dozen pages, is charged for the read,
 * and builds a pack out of material that stops mid-sentence — with nothing
 * anywhere saying the rest exists.
 *
 * `signal` is the uploading student's own request. Required rather than optional
 * so the two routes that call this have to hand one over: a multi-page scan is
 * the longest single model call in the app and the one somebody is most likely
 * to give up on, and see anthropicFetch for what carries on happening if they
 * do and nothing was passed.
 */
async function transcribe(block: Block, maxTokens: number, signal: AbortSignal): Promise<Prose> {
  const res = await anthropicFetch("vision-extract", {
    method: "POST",
    signal,
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY!,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: AI_MODEL,
      max_tokens: maxTokens,
      messages: [{ role: "user", content: [block, { type: "text", text: PROMPT }] }],
    }),
  }, AI_VISION_DEADLINE_MS);

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const msg = (err as { error?: { message?: string } })?.error?.message ?? `API error ${res.status}`;
    throw new VisionError(msg, mayHaveBilled(res), res.status);
  }

  // Past this line the provider has answered. A body that will not parse is
  // still an answer it wrote and charged for.
  try {
    return readProse(await res.json());
  } catch (err) {
    throw new VisionError(
      `unreadable ${res.status} body: ${err instanceof Error ? err.message : String(err)}`,
      true,
    );
  }
}

/** Transcribe a single image (photo of notes, slide screenshot, whiteboard). */
export function transcribeImage(
  base64: string,
  mimeType: string,
  signal: AbortSignal,
): Promise<Prose> {
  return transcribe(
    { type: "image", source: { type: "base64", media_type: mimeType, data: base64 } },
    4000,
    signal,
  );
}

/**
 * Transcribe a scanned PDF by handing the whole file to the model, which reads
 * it as page images. Only call this once the text-layer path has come back
 * empty — it costs roughly a vision call per page.
 *
 * 8000 tokens is somewhere around a dozen dense pages, and MAX_PDF_BYTES lets
 * through scans several times that. The ceiling stays where it is — raising it
 * trades a truncation for a timeout on a route that already runs for a minute —
 * so the answer is to say what happened, which is what `truncated` is for.
 */
export function transcribeScannedPdf(base64: string, signal: AbortSignal): Promise<Prose> {
  return transcribe(
    { type: "document", source: { type: "base64", media_type: "application/pdf", data: base64 } },
    8000,
    signal,
  );
}
