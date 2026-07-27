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

export const IMAGE_MIME = ["image/jpeg", "image/png", "image/gif", "image/webp"] as const;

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

async function transcribe(block: Block, maxTokens: number): Promise<string> {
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

  const data = await res.json();
  const text: string = data?.content?.[0]?.text ?? "";
  return text.trim();
}

/** Transcribe a single image (photo of notes, slide screenshot, whiteboard). */
export function transcribeImage(base64: string, mimeType: string): Promise<string> {
  return transcribe(
    { type: "image", source: { type: "base64", media_type: mimeType, data: base64 } },
    4000,
  );
}

/**
 * Transcribe a scanned PDF by handing the whole file to the model, which reads
 * it as page images. Only call this once the text-layer path has come back
 * empty — it costs roughly a vision call per page.
 */
export function transcribeScannedPdf(base64: string): Promise<string> {
  return transcribe(
    { type: "document", source: { type: "base64", media_type: "application/pdf", data: base64 } },
    8000,
  );
}
