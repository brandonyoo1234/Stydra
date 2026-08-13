/**
 * Half a lecture, handed over as a whole one.
 *
 * The vision path exists for the material students actually have: a photo of a
 * notebook, a scan with no text layer. It transcribes with `max_tokens: 8000`
 * for a PDF and 4000 for a photo, and `MAX_PDF_BYTES` lets through a scan
 * several times longer than that ceiling. When the model reaches it, the
 * Messages API says so — `stop_reason: "max_tokens"` — and the transcription
 * simply stops, mid-sentence, wherever it got to.
 *
 * `lib/vision-extract.ts` never looked. It read `data.content[0].text`,
 * trimmed it, and answered as if that were the document. So a student uploading
 * a 40-page scan got the first dozen pages, was charged a rate-limit slot for
 * the read, and watched /upload drop the fragment into the notes box with
 * nothing anywhere saying the rest existed. They then built a pack out of it.
 * The failure is invisible at every step: the request is a 200, the text looks
 * like text, and the only clue is that the last sentence doesn't finish — which
 * is exactly what a page break looks like in a transcription.
 *
 * Two bugs, one read:
 *
 *   1. `stop_reason` was never checked, so "unfinished" and "finished" were
 *      the same answer.
 *   2. `content[0]` takes one block from an array, so anything after the first
 *      was dropped without a trace.
 *
 * The parsing is now `readProse`, pure and shared — the alternative is stubbing
 * `anthropicFetch` and mostly testing the stub. It lives in `lib/model-json.ts`
 * because six other routes read a model's prose the same way and used to make
 * the same two mistakes; these tests are written in the vision path's terms
 * because that is where both were found, and they hold for all seven. The rest
 * of this file follows the flag from there to the sentence the student reads,
 * because a `truncated` nobody passes on is the original bug with more code in
 * it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readProse } from "../lib/model-json";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** A Messages answer, shaped like the API's. */
const reply = (content: unknown, stop_reason = "end_turn") => ({
  id: "msg_1",
  type: "message",
  role: "assistant",
  model: "claude-haiku-4-5-20251001",
  content,
  stop_reason,
  usage: { input_tokens: 900, output_tokens: 8000 },
});

const text = (t: string) => ({ type: "text", text: t });

// ── The parse ──────────────────────────────────────────────────────────────

test("a finished transcription comes back whole and unflagged", () => {
  const got = readProse(reply([text("Photosynthesis converts light into sugar.")]));
  assert.deepEqual(got, { text: "Photosynthesis converts light into sugar.", truncated: false });
});

test("a transcription that ran out of room says so", () => {
  const got = readProse(reply([text("Chapter 1. The mitochondrion is the")], "max_tokens"));
  assert.equal(got.truncated, true);
  // The fragment is still worth having — it is most of a lecture, and the
  // student has already paid for the read.
  assert.equal(got.text, "Chapter 1. The mitochondrion is the");
});

test("every other stop reason is a finished answer", () => {
  for (const reason of ["end_turn", "stop_sequence", "tool_use", "pause_turn", "refusal"]) {
    assert.equal(readProse(reply([text("x")], reason)).truncated, false, reason);
  }
});

test("an answer with no stop reason at all is not called truncated", () => {
  // Truncation is a claim about the student's material. Guessing it from a
  // missing field would put the warning on every page of a file that is fine.
  const got = readProse({ content: [text("A whole page of notes.")] });
  assert.deepEqual(got, { text: "A whole page of notes.", truncated: false });
});

test("every text block is read, not just the first", () => {
  // The original bug's other half: `content[0]` on a two-block answer is a
  // silent 50% loss, and it looks exactly like a short document.
  const got = readProse(reply([text("Page one."), text("Page two."), text("Page three.")]));
  assert.equal(got.text, "Page one.\nPage two.\nPage three.");
});

test("blocks that aren't text are skipped rather than stringified", () => {
  // The type is what says a block is the transcription. Anything carrying a
  // `text` field would be a looser rule and a worse one: a block the API adds
  // later — thinking, a citation, a tool result — would splice the model's own
  // working into the middle of somebody's lecture notes.
  const got = readProse(
    reply([
      { type: "thinking", thinking: "the handwriting is faint", text: "guessing at the third word" },
      text("Newton's second law: F = ma"),
      { type: "tool_use", id: "t1", name: "calc", input: {} },
    ]),
  );
  assert.equal(got.text, "Newton's second law: F = ma");
});

test("a text block whose text isn't a string contributes nothing", () => {
  // Not "undefined" or "[object Object]" in the middle of somebody's notes.
  const got = readProse(reply([text("Real notes."), { type: "text", text: { a: 1 } }]));
  assert.equal(got.text, "Real notes.");
  assert.doesNotMatch(got.text, /undefined|\[object/);
});

test("the transcription is trimmed", () => {
  assert.equal(readProse(reply([text("  \n Trimmed. \n\n ")])).text, "Trimmed.");
});

test("a malformed answer reads as empty rather than throwing", () => {
  // The routes treat a short transcription as "we couldn't read that", which is
  // an answer the student can act on. A throw here would be a 500 instead, and
  // the outer catch refunds the slot — so the difference is also whether they
  // are charged.
  for (const junk of [null, undefined, {}, [], "text", 7, { content: null }, { content: "hi" }, { content: [null, 3] }]) {
    const got = readProse(junk);
    assert.deepEqual(got, { text: "", truncated: false }, JSON.stringify(junk ?? null));
  }
});

test("a malformed answer that ran out of room still says it ran out of room", () => {
  // The empty half of this is what the route reports; the flag is not what
  // decides that, so the two are read independently.
  assert.deepEqual(readProse({ stop_reason: "max_tokens" }), { text: "", truncated: true });
});

// ── The wiring ─────────────────────────────────────────────────────────────

const lib = () => withoutComments(src("lib/vision-extract.ts"));

test("the library parses through readProse and nowhere else", () => {
  const code = lib();
  assert.match(code, /return readProse\(await res\.json\(\)\)/);
  // The bug, written down: any index into `content` is the thing this fixed.
  assert.doesNotMatch(code, /content\s*\??\.?\[0\]/, "reads one block out of an array again");
});

/**
 * Both extraction routes, and the fact that they call vision at all.
 *
 * Listed rather than discovered because there are two of them and the list is
 * the point: a third route that transcribes has to appear here to be checked.
 */
const ROUTES = ["app/api/extract-image/route.ts", "app/api/extract-pdf/route.ts"];

test("the routes that transcribe are the ones being checked", () => {
  for (const rel of ROUTES) {
    assert.match(withoutComments(src(rel)), /transcribe(Image|ScannedPdf)\(/, `${rel}: doesn't transcribe`);
  }
});

test("neither route drops the flag on the way out", () => {
  for (const rel of ROUTES) {
    const code = withoutComments(src(rel));
    // Read out of the transcription, and put into the JSON the browser gets.
    assert.match(code, /\btruncated\b/, `${rel}: never mentions truncation`);
    assert.match(
      code,
      /NextResponse\.json\(\{[^}]*\btruncated\b/,
      `${rel}: knows the answer was cut off and doesn't say so in its response`,
    );
  }
});

test("neither route answers with a truncation it decided in advance", () => {
  // `truncated: false` in the response passes the rule above and is the
  // original bug with a field name on it: the read still knows the scan was
  // cut off, and the student still doesn't. So the value has to be an
  // expression — something the transcription produced — rather than a literal.
  //
  // Scoped to the response, because extract-pdf legitimately opens with
  // `let vision: Transcription = { text: "", truncated: false }` for the case
  // where the call throws before it answers anything.
  for (const rel of ROUTES) {
    for (const body of withoutComments(src(rel)).matchAll(/NextResponse\.json\(\{([^}]*)\}/g)) {
      const field = /\btruncated:\s*([^,}\n]+)/.exec(body[1]);
      if (!field) continue;
      assert.doesNotMatch(
        field[1].trim(),
        /^(true|false)$/,
        `${rel}: answers truncated: ${field[1].trim()} without asking the transcription`,
      );
    }
  }
});

test("a photo that ran out of room counts for the whole batch", () => {
  // /api/extract-image transcribes up to five photos in a loop and joins them.
  // One truncated page in the middle is the same missing material as a
  // truncated scan, so the flag has to survive the loop rather than be the
  // last photo's answer.
  const code = withoutComments(src("app/api/extract-image/route.ts"));
  assert.match(code, /let truncated = false;/, "the flag isn't accumulated across the loop");
  assert.match(code, /if \(cut\) truncated = true;/);
});

test("the upload screen turns the flag into a sentence", () => {
  // The sentence is drawn from the flag at render rather than stored when the
  // flag arrives — see tests/partial-extraction.test.ts, which is where the
  // rest of what the screen does with it lives.
  const code = withoutComments(src("app/upload/page.tsx"));
  assert.match(code, /readApi<\{[^}]*truncated\?: boolean[^}]*\}>/, "doesn't read the flag off the response");
  assert.match(code, /if \(r\.data\.truncated\) setCutShortAt\(cutShortTail\(r\.data\.text\)\);/);
  assert.match(code, /\{cutShort && \(/, "nothing on the screen reads the flag");
  assert.match(code, /\{t\("uploads\.partial"\)\}/, "the sentence isn't drawn where it's read");
});

test("the notice is cleared before anything replaces the notes it is about", () => {
  // It outlives a render, unlike `error`, so the ways it can go stale are the
  // ways the notes box gets new content: another extraction, or another file.
  // The third way — the student typing over it — is the derived `cutShort`,
  // which tests/partial-extraction.test.ts holds.
  const code = withoutComments(src("app/upload/page.tsx"));
  const clears = [...code.matchAll(/setCutShortAt\(null\)/g)].length;
  assert.ok(clears >= 3, `only ${clears} places clear the notice`);
  for (const fn of ["runExtractFromFiles", "runExtractFromYoutube"]) {
    const start = code.indexOf(`async function ${fn}(`);
    assert.notEqual(start, -1, `${fn} is gone`);
    assert.match(
      code.slice(start, start + 400),
      /setCutShortAt\(null\)/,
      `${fn} starts without clearing the last extraction's notice`,
    );
  }
});

test("the sentence exists in the language the reader picked", async () => {
  // tests/i18n.test.ts holds the other eight locales to this one's shape; what
  // is checked here is that the key the screen asks for is a key at all.
  const en = (await import("../lib/i18n/dictionaries/en")).default;
  assert.equal(typeof en.uploads.partial, "string");
  assert.ok(en.uploads.partial.length > 20, "too short to explain what happened");
});
