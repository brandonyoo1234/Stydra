/**
 * Vision transcription for study material that has no text layer:
 * photos of handwritten notes, phone snaps of a whiteboard or textbook page,
 * and scanned PDFs where `unpdf` comes back empty.
 *
 * Deliberately uses Haiku. The job is transcription, not reasoning, and this
 * runs on multi-page scans where a stronger model would cost real money for no
 * gain — /api/generate still builds the pack with the better model afterwards.
 */

import { anthropicFetch, AI_VISION_DEADLINE_MS } from "./ai-error";

const MODEL = "claude-haiku-4-5-20251001";

// The Anthropic API rejects images over 5MB base64-encoded. Base64 inflates by
// ~4/3, so cap the raw bytes below that with room to spare.
export const MAX_IMAGE_BYTES = 3.5 * 1024 * 1024;
// Scanned PDFs go over the wire whole. Keeping this modest also keeps the page
// count (and therefore the token bill) sane.
export const MAX_PDF_BYTES = 8 * 1024 * 1024;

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

/** What one vision call came back with. */
export type Transcription = {
  text: string;
  /** The model ran out of room before it ran out of page. */
  truncated: boolean;
};

function isTextBlock(b: unknown): b is { type: "text"; text: string } {
  const block = b as { type?: unknown; text?: unknown } | null;
  return block?.type === "text" && typeof block.text === "string";
}

/**
 * Read a Messages response into a transcription.
 *
 * Two things `data.content[0].text` gets wrong. It takes one block where the
 * API answers with an array, so anything after the first is dropped without a
 * trace. And it ignores `stop_reason`, which is the only place the API says the
 * answer is unfinished: `max_tokens` means the model hit its ceiling partway
 * down the page, and what comes back is half a document that reads like a whole
 * one. A student uploading a 40-page scan gets the first dozen pages, is
 * charged for the read, and builds a pack out of material that stops mid-
 * sentence — with nothing anywhere saying the rest exists.
 *
 * Exported because this is the part worth testing, and stubbing `anthropicFetch`
 * to reach it would mostly be testing the stub.
 */
export function readTranscription(data: unknown): Transcription {
  const body = data as { content?: unknown; stop_reason?: unknown } | null | undefined;
  const blocks = Array.isArray(body?.content) ? body.content : [];
  const text = blocks.filter(isTextBlock).map((b) => b.text).join("\n").trim();
  return { text, truncated: body?.stop_reason === "max_tokens" };
}

async function transcribe(block: Block, maxTokens: number): Promise<Transcription> {
  const res = await anthropicFetch("vision-extract", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY!,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: maxTokens,
      messages: [{ role: "user", content: [block, { type: "text", text: PROMPT }] }],
    }),
  }, AI_VISION_DEADLINE_MS);

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const msg = (err as { error?: { message?: string } })?.error?.message ?? `API error ${res.status}`;
    throw new Error(msg);
  }

  return readTranscription(await res.json());
}

/** Transcribe a single image (photo of notes, slide screenshot, whiteboard). */
export function transcribeImage(base64: string, mimeType: string): Promise<Transcription> {
  return transcribe(
    { type: "image", source: { type: "base64", media_type: mimeType, data: base64 } },
    4000,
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
export function transcribeScannedPdf(base64: string): Promise<Transcription> {
  return transcribe(
    { type: "document", source: { type: "base64", media_type: "application/pdf", data: base64 } },
    8000,
  );
}
