/**
 * A scanned PDF uploaded while the AI is down is told the AI is down.
 *
 * PREMISE ADDED 2026-10-12. /api/extract-pdf sends a PDF with no text layer
 * to the vision model, and answered every way that call could fail with one
 * sentence: "This PDF has no selectable text and we couldn't read it as
 * images. Please try again, or paste the text directly." (`pdf_unreadable`).
 * That is true of a file the model was shown and could make nothing of. It is
 * not true when the provider refused the call, and on the day this was written
 * production's provider was answering 400 "Your credit balance is too low" to
 * everything: a student with scanned slides was told their file was the
 * problem and to retype it. /api/extract-image has answered the same failure
 * `ai_unavailable` since it learned to tell an outage from a bad photo.
 *
 * So the route now forks on what the failure was. The provider refusing,
 * failing, timing out or never being reached is `ai_unavailable`, which says
 * to try again in a moment. A 2xx whose body could not be used stays
 * `pdf_unreadable`, and a page the model read and found nothing on stays
 * `pdf_no_text`. What the attempt cost is decided as before, by `visionBilled`,
 * and is asserted here beside every answer.
 *
 * PREMISE ADDED 2026-10-12 (w57). "The provider refused" is not one thing. A
 * 413, and a 400 that is not about our account, are the provider declining
 * this file: it is over the request size, or over the 100 pages a PDF may
 * have, and the route checks bytes and never pages, so a long low-resolution
 * scan reaches the model and is refused the same way every time. w56 told
 * that student "Try again in a moment", each try refunded, and nothing ever
 * said the one thing that works. Those two are `pdf_unreadable` again, which
 * says to paste the text. A 529 is the provider shedding load and is
 * `ai_busy`. A 400 about credit, a 401, a 403, any other 5xx and a connection
 * nobody accepted stay `ai_unavailable`.
 *
 * Driven end to end like vision-void: the route's own POST, a local server
 * standing in for Supabase that records what happened to the extract meter, a
 * fetch stub standing in for the provider. Nothing leaves the process.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { apiErrorMessage, type ApiFailure } from "../lib/api-response";
import { translate } from "../lib/i18n";
import en from "../lib/i18n/dictionaries/en";

const STUDENT = "7e7e7e7e-7e7e-4e7e-8e7e-7e7e7e7e7e7e";

/** What the provider's own bodies say. None of it may reach the student. */
const CREDIT = "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.";
const OVERLOADED = "Overloaded";
const TOO_LARGE = "Request exceeds the maximum allowed number of bytes.";
const TOO_MANY_PAGES = "A maximum of 100 PDF pages may be provided.";
const FORBIDDEN = "unreadable 200 body: this API key does not have permission to use documents";

type Provider = "credit" | "413" | "pages" | "401" | "529" | "500" | "lookalike" | "refused" | "hangup" | "notjson" | "blank" | "ok";
/** What the provider answers call by call; the last entry repeats. */
let script: Provider[] = ["ok"];
let calls = 0;
/** Every PATCH and DELETE on the extract meter. */
let writes: { method: string; body: string }[] = [];
let server: Server;
const realFetch = globalThis.fetch;

const READ =
  "Osmosis is the movement of water across a semi-permeable membrane, from a dilute solution to a concentrated one.";

function answer(kind: Provider): Response {
  const body = (text: string) => ({
    model: "claude-haiku-4-5-20251001",
    stop_reason: "end_turn",
    usage: { input_tokens: 1500, output_tokens: 60 },
    content: text ? [{ type: "text", text }] : [],
  });
  switch (kind) {
    case "ok":
      return Response.json(body(READ));
    case "blank":
      return Response.json(body(""));
    case "notjson":
      return new Response("<html>gateway</html>", { status: 200, headers: { "content-type": "application/json" } });
    case "credit":
      return Response.json(
        { type: "error", error: { type: "invalid_request_error", message: CREDIT } },
        { status: 400 },
      );
    case "413":
      return Response.json(
        { type: "error", error: { type: "request_too_large", message: TOO_LARGE } },
        { status: 413 },
      );
    case "pages":
      return Response.json(
        { type: "error", error: { type: "invalid_request_error", message: TOO_MANY_PAGES } },
        { status: 400 },
      );
    case "401":
      return Response.json(
        { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } },
        { status: 401 },
      );
    case "529":
      return Response.json({ type: "error", error: { type: "overloaded_error", message: OVERLOADED } }, { status: 529 });
    case "500":
      return Response.json({ type: "error", error: { type: "api_error", message: "Internal server error" } }, { status: 500 });
    case "lookalike":
      // A refusal whose own message opens the way the transcriber words an
      // unusable 2xx. Nothing was written and nothing billed. A 403 and not a
      // 400: since w57 a 400 that is not about our account is the file's.
      return Response.json(
        { type: "error", error: { type: "permission_error", message: FORBIDDEN } },
        { status: 403 },
      );
    case "refused":
      // The request never left: undici's error for a connection nobody
      // accepted. anthropicFetch reports it as a 503 after asking once more.
      throw Object.assign(new TypeError("fetch failed"), {
        cause: Object.assign(new Error("connect ECONNREFUSED 160.79.104.10:443"), { code: "ECONNREFUSED" }),
      });
    case "hangup":
      // Sent, and the socket dropped before an answer: a 504, which may have
      // been read and charged for.
      throw new Error("socket hang up");
  }
}

before(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? "";
    const method = req.method ?? "GET";
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
        res.writeHead(status, { "Content-Type": "application/json", Connection: "close", ...headers });
        res.end(JSON.stringify(body));
      };
      if (url.startsWith("/auth/v1/user")) {
        return json(200, { id: STUDENT, email: "outage@school.test", aud: "authenticated" });
      }
      if (url.startsWith("/rest/v1/profiles")) return json(200, [{ plan: "max" }]);
      if (url.startsWith("/rest/v1/api_usage")) {
        if (method === "HEAD") return json(200, [], { "Content-Range": "0-0/1" });
        if (method === "POST") return json(201, [{ id: 42 }]);
        if (method === "PATCH" || method === "DELETE") {
          writes.push({ method, body: raw });
          return json(204, []);
        }
        return json(200, [{ id: 42 }]);
      }
      return json(200, []);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
  process.env.ANTHROPIC_API_KEY = "test-anthropic-key";

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.startsWith("http://127.0.0.1:")) return realFetch(input, init);
    if (url.startsWith("https://api.anthropic.com/")) {
      const kind = script[Math.min(calls, script.length - 1)];
      calls++;
      return answer(kind);
    }
    throw new Error(`test: blocked request to ${url}`);
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = realFetch;
  server.closeAllConnections();
  server.close();
});

/**
 * One blank page and no text layer, which is what a scan is to `unpdf`: it
 * parses, it has a page, and there is nothing on it to select.
 */
function scannedPdf(): File {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << >> >>",
    "<< /Length 0 >>\nstream\n\nendstream",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const at of offsets) pdf += `${String(at).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new File([pdf], "scan.pdf", { type: "application/pdf" });
}

type Post = (req: Request) => Promise<Response>;
let POST: Post | null = null;

/** One scanned PDF sent to the route against the scripted provider. */
async function ask(provider: Provider) {
  POST ??= ((await import("../app/api/extract-pdf/route")) as { POST: Post }).POST;
  script = [provider];
  calls = 0;
  writes = [];
  const form = new FormData();
  form.append("file", scannedPdf());
  const quiet = { error: console.error, log: console.log, warn: console.warn };
  console.error = () => {};
  console.log = () => {};
  console.warn = () => {};
  try {
    const res = await POST(
      new Request("https://stydra.test/api/extract-pdf", {
        method: "POST",
        headers: { authorization: "Bearer header.payload.signature", "x-forwarded-for": "203.0.113.56" },
        body: form,
      }),
    );
    const raw = await res.text();
    const payload = JSON.parse(raw) as { code?: string; error?: string; text?: string };
    return {
      status: res.status,
      code: payload.code,
      error: payload.error ?? "",
      text: payload.text,
      raw,
      voided: writes.filter((w) => w.method === "PATCH" && w.body.includes('"extract:void"')).length,
      refunded: writes.filter((w) => w.method === "DELETE").length,
      model: calls,
    };
  } finally {
    console.error = quiet.error;
    console.log = quiet.log;
    console.warn = quiet.warn;
  }
}

/** What /upload puts on the screen for an answer, in English. */
const shown = (r: { status: number; code?: string; error: string }) =>
  apiErrorMessage(
    { status: r.status, error: r.error, code: r.code, body: null } satisfies ApiFailure,
    (key, vars) => translate("en", key, vars),
    "uploads.failed",
  );

test("an out-of-credit provider is an outage, not an unreadable file, and the attempt comes back", async () => {
  const r = await ask("credit");
  assert.deepEqual(
    [r.status, r.code],
    [502, "ai_unavailable"],
    "a provider that refused the call was reported as a PDF nobody could read",
  );
  // No provider text, and nothing about our account, in any field of the body.
  assert.doesNotMatch(r.raw, /credit|balance|billing|anthropic|purchase/i);
  assert.ok(!r.raw.includes(CREDIT));
  // Refused before a token was written: the row is deleted, once.
  assert.deepEqual([r.voided, r.refunded], [0, 1]);
  assert.equal(r.model, 1, "a 400 about the request is not asked twice");
  // And the sentence on the screen is the one that says to wait, not to retype.
  assert.equal(shown(r), en.errors.aiUnavailable);
  assert.notEqual(shown(r), en.errors.pdfUnreadable);
});

test("a scan over the provider's request size is told to paste the text, and the attempt comes back", async () => {
  const r = await ask("413");
  assert.deepEqual(
    [r.status, r.code],
    [400, "pdf_unreadable"],
    "a file the provider will refuse every time was told to try again in a moment",
  );
  assert.ok(!r.raw.includes(TOO_LARGE), "the provider's own sentence reached the body");
  assert.doesNotMatch(r.raw, /maximum allowed|bytes|anthropic/i);
  // Refused before a token was written: the row is deleted, once.
  assert.deepEqual([r.voided, r.refunded], [0, 1]);
  assert.equal(r.model, 1, "a 413 about the request is not asked twice");
  assert.equal(shown(r), en.errors.pdfUnreadable);
  assert.match(shown(r), /paste the text/);
});

test("a scan over the provider's page limit is told to paste the text, and the attempt comes back", async () => {
  const r = await ask("pages");
  assert.deepEqual(
    [r.status, r.code],
    [400, "pdf_unreadable"],
    "a 120-page scan was told to try again in a moment, which cannot work",
  );
  assert.ok(!r.raw.includes(TOO_MANY_PAGES), "the provider's own sentence reached the body");
  assert.doesNotMatch(r.raw, /maximum of|100|pages may/i);
  assert.deepEqual([r.voided, r.refunded], [0, 1]);
  assert.equal(r.model, 1);
  assert.equal(shown(r), en.errors.pdfUnreadable);
});

test("a rejected key is an outage, not the file's", async () => {
  const r = await ask("401");
  assert.deepEqual([r.status, r.code], [502, "ai_unavailable"]);
  assert.doesNotMatch(r.raw, /api-key|invalid/i);
  assert.deepEqual([r.voided, r.refunded], [0, 1]);
});

test("an overloaded provider is told as busy and the attempt comes back", async () => {
  const r = await ask("529");
  assert.deepEqual(
    [r.status, r.code],
    [503, "ai_busy"],
    "a provider shedding load was told as one that is down",
  );
  assert.ok(!r.raw.includes(OVERLOADED), "the provider's own word reached the body");
  assert.deepEqual([r.voided, r.refunded], [0, 1]);
  assert.equal(shown(r), en.errors.aiBusy);
});

test("a provider 500 is an outage and the attempt comes back", async () => {
  const r = await ask("500");
  assert.deepEqual([r.status, r.code], [502, "ai_unavailable"]);
  assert.doesNotMatch(r.raw, /internal server error/i);
  assert.deepEqual([r.voided, r.refunded], [0, 1]);
});

test("a provider that could not be reached is an outage, refunded because nothing was sent", async () => {
  const r = await ask("refused");
  assert.deepEqual([r.status, r.code], [502, "ai_unavailable"]);
  assert.doesNotMatch(r.raw, /ECONNREFUSED|fetch failed|160\.79/);
  assert.deepEqual([r.voided, r.refunded], [0, 1]);
});

test("a call that never came back is an outage, voided because it may have been read", async () => {
  const r = await ask("hangup");
  assert.deepEqual([r.status, r.code], [502, "ai_unavailable"]);
  assert.doesNotMatch(r.raw, /socket|hang up/i);
  assert.deepEqual([r.voided, r.refunded], [1, 0]);
});

test("an answer the provider wrote and nobody could use is still the file's sentence, voided", async () => {
  // The provider answered and charged; the outage wording would be a guess.
  // This is also the pin on the one string the fork reads: if
  // lib/vision-extract.ts words its unusable-2xx error differently, this
  // fails rather than the case quietly becoming "the AI is down".
  const r = await ask("notjson");
  assert.deepEqual([r.status, r.code], [502, "pdf_unreadable"]);
  assert.doesNotMatch(r.raw, /gateway|unreadable 200|JSON/);
  assert.deepEqual([r.voided, r.refunded], [1, 0]);
});

test("a refusal that is not about the file is an outage whatever the provider's message happens to say", async () => {
  // The fork reads the transcriber's wording, and a refusal's message is the
  // provider's to write. What keeps the two apart is that a refusal was never
  // billed.
  const r = await ask("lookalike");
  assert.deepEqual([r.status, r.code], [502, "ai_unavailable"]);
  assert.ok(!r.raw.includes("unreadable 200"));
  assert.deepEqual([r.voided, r.refunded], [0, 1]);
});

test("a page the model read and found nothing on is still about the page, and still counted", async () => {
  const r = await ask("blank");
  assert.deepEqual([r.status, r.code], [400, "pdf_no_text"]);
  assert.deepEqual([r.voided, r.refunded], [0, 0]);
});

test("a scan the model read is still read", async () => {
  const r = await ask("ok");
  assert.equal(r.status, 200);
  assert.equal(r.text, READ);
  assert.deepEqual([r.voided, r.refunded], [0, 0]);
});
