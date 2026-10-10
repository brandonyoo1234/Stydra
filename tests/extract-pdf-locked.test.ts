/**
 * A PDF that cannot be read is told so, and is not sent to the vision model.
 *
 * PREMISE ADDED 2026-10-10. /api/extract-pdf read the text layer inside a
 * `catch {}` that turned every throw into "no text", and "no text" is what a
 * scan looks like. So a password-protected textbook chapter, a .zip somebody
 * renamed to .pdf and a 0-byte download all went the way a scan goes: one
 * attempt taken from the student's extract meter, one paid vision call on
 * bytes no model can open, and a 502 that said "Please try again". Trying
 * again spent another attempt and another call and could never work.
 *
 * The same file picked at over the wire cap is read in the browser
 * (lib/pdf-in-browser.ts), where every throw was "that file is too large",
 * which sent the student to a PDF splitter that would also ask for the
 * password.
 *
 * Driven end to end like vision-void: the route's own POST, a local server
 * standing in for Supabase that records every request to the meter, a fetch
 * stub standing in for the provider. Nothing leaves the process. The PDFs are
 * built here so the reason each one fails is in the text of the test.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { readPdfInBrowser } from "../lib/pdf-in-browser";
import { apiErrorMessage, type ApiResult } from "../lib/api-response";
import { translate } from "../lib/i18n";
import { LOCALES } from "../lib/i18n/config";
import en from "../lib/i18n/dictionaries/en";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const STUDENT = "6d6d6d6d-6d6d-4d6d-8d6d-6d6d6d6d6d6d";

/** Provider calls, and every request that touched the extract meter. */
let model = 0;
let meter: string[] = [];
let server: Server;
const realFetch = globalThis.fetch;

const READ =
  "Osmosis is the movement of water across a semi-permeable membrane, from a dilute solution to a concentrated one.";

before(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? "";
    const method = req.method ?? "GET";
    req.on("data", () => {});
    req.on("end", () => {
      const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
        res.writeHead(status, { "Content-Type": "application/json", Connection: "close", ...headers });
        res.end(JSON.stringify(body));
      };
      if (url.startsWith("/auth/v1/user")) {
        return json(200, { id: STUDENT, email: "locked@school.test", aud: "authenticated" });
      }
      if (url.startsWith("/rest/v1/profiles")) return json(200, [{ plan: "max" }]);
      if (url.startsWith("/rest/v1/api_usage")) {
        meter.push(method);
        if (method === "HEAD") return json(200, [], { "Content-Range": "0-0/1" });
        if (method === "POST") return json(201, [{ id: 42 }]);
        if (method === "PATCH" || method === "DELETE") return json(204, []);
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
      model++;
      return Response.json({
        model: "claude-haiku-4-5-20251001",
        stop_reason: "end_turn",
        usage: { input_tokens: 1500, output_tokens: 60 },
        content: [{ type: "text", text: READ }],
      });
    }
    throw new Error(`test: blocked request to ${url}`);
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = realFetch;
  server.closeAllConnections();
  server.close();
});

// ── The files ─────────────────────────────────────────────────────────────

/** A PDF from its objects, with the xref offsets the objects really sit at. */
function pdf(objects: string[], trailer = ""): Uint8Array<ArrayBuffer> {
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const at of offsets) out += `${String(at).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${trailer} >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

/** One blank page: it parses, and there is nothing on it to select. */
const BLANK_PAGE = [
  "<< /Type /Catalog /Pages 2 0 R >>",
  "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
  "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << >> >>",
  "<< /Length 0 >>\nstream\n\nendstream",
];

const hex = (bytes: number, seed: number) =>
  Array.from({ length: bytes }, (_, i) => ((i * 37 + seed) & 255).toString(16).padStart(2, "0")).join("");

/**
 * The same page behind the standard security handler. /O and /U are the
 * hashes a reader checks a typed password against; these are noise, so no
 * password opens it — the empty one a reader tries first included, which is
 * what makes this "needs a password" and not "opens for anyone".
 */
const locked = () =>
  pdf(
    [...BLANK_PAGE, `<< /Filter /Standard /V 1 /R 2 /O <${hex(32, 11)}> /U <${hex(32, 97)}> /P -4 >>`],
    ` /Encrypt 5 0 R /ID [<${hex(16, 3)}> <${hex(16, 3)}>]`,
  );

/** A .zip with .pdf on the end: the local-file header, then anything. */
const renamedZip = () => new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...new Array<number>(400).fill(7)]);

/** A download that never finished. */
const empty = () => new Uint8Array(0);

/**
 * A real PDF whose page tree names a page that is not in the file. pdf.js
 * gives up on the text layer with neither of the two errors above, and a
 * model shown the file may still read it — so this one keeps going to vision.
 */
const brokenTextLayer = () =>
  pdf(["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [9 0 R] /Count 1 >>"]);

const fileOf = (bytes: Uint8Array<ArrayBuffer>, name: string) => new File([bytes], name, { type: "application/pdf" });

// ── The route ─────────────────────────────────────────────────────────────

type Post = (req: Request) => Promise<Response>;
let POST: Post | null = null;

async function ask(bytes: Uint8Array<ArrayBuffer>, name: string) {
  POST ??= ((await import("../app/api/extract-pdf/route")) as { POST: Post }).POST;
  model = 0;
  meter = [];
  const form = new FormData();
  form.append("file", fileOf(bytes, name));
  const quiet = { error: console.error, log: console.log, warn: console.warn };
  console.error = () => {};
  console.log = () => {};
  console.warn = () => {};
  try {
    const res = await POST(
      new Request("https://stydra.test/api/extract-pdf", {
        method: "POST",
        headers: { authorization: "Bearer header.payload.signature", "x-forwarded-for": "203.0.113.9" },
        body: form,
      }),
    );
    const payload = (await res.json().catch(() => null)) as { code?: string; text?: string; error?: string } | null;
    return { status: res.status, code: payload?.code, text: payload?.text, error: payload?.error, model, meter: meter.length };
  } finally {
    console.error = quiet.error;
    console.log = quiet.log;
    console.warn = quiet.warn;
  }
}

test("the parser names a locked file and a file that is not a PDF the way the fix reads them", async () => {
  // The classification hangs on two `name`s that belong to pdf.js. If an
  // unpdf upgrade renames either, this is the test that says so, rather than
  // every locked PDF quietly going back to the vision model.
  const { extractText } = await import("unpdf");
  const nameOf = async (bytes: Uint8Array) => {
    try {
      await extractText(bytes, { mergePages: true });
      return "read";
    } catch (err) {
      return (err as { name?: string }).name;
    }
  };
  assert.equal(await nameOf(locked()), "PasswordException");
  assert.equal(await nameOf(renamedZip()), "InvalidPDFException");
  assert.equal(await nameOf(empty()), "InvalidPDFException");
  const other = await nameOf(brokenTextLayer());
  assert.notEqual(other, "read", "the broken-text-layer fixture now parses, so it tests nothing");
  assert.ok(other !== "PasswordException" && other !== "InvalidPDFException", `the fixture now fails as ${other}`);
});

test("a password-protected PDF is named as one, before the meter and the model", async () => {
  const r = await ask(locked(), "chapter-04.pdf");
  assert.deepEqual([r.status, r.code], [400, "pdf_locked"]);
  assert.equal(r.model, 0, "a file no model can open was sent to the vision model");
  assert.equal(r.meter, 0, "an attempt was taken from the student's meter for a file that was never read");
  assert.match(r.error ?? "", /password/i);
});

test("a file that is not a PDF inside is named as one, before the meter and the model", async () => {
  const r = await ask(renamedZip(), "slides.pdf");
  assert.deepEqual([r.status, r.code], [400, "pdf_invalid"]);
  assert.deepEqual([r.model, r.meter], [0, 0]);
});

test("an empty PDF is refused the same way, before its bytes are read", async () => {
  const r = await ask(empty(), "download.pdf");
  assert.deepEqual([r.status, r.code], [400, "pdf_invalid"]);
  assert.deepEqual([r.model, r.meter], [0, 0]);

  const route = withoutComments(src("app/api/extract-pdf/route.ts"));
  const check = route.indexOf("file.size === 0");
  assert.ok(check > 0, "the route no longer refuses an empty file on its size");
  assert.ok(check < route.indexOf("file.arrayBuffer()"), "an empty file is buffered and parsed before it is refused");
});

test("a scan still goes to the vision model, and is still metered", async () => {
  const r = await ask(pdf(BLANK_PAGE), "scan.pdf");
  assert.equal(r.status, 200);
  assert.equal(r.text, READ);
  assert.equal(r.model, 1);
  assert.ok(r.meter > 0, "a vision read was not counted");
});

test("a PDF whose text layer breaks some other way still goes to the vision model", async () => {
  // Not every throw is a file nobody can read. Only the two the parser is
  // sure about are refused; the rest keep the chance they had.
  const r = await ask(brokenTextLayer(), "export.pdf");
  assert.equal(r.status, 200, `refused as ${r.code}`);
  assert.equal(r.model, 1);
});

// ── The same files, too big to send ───────────────────────────────────────

type Refusal = Extract<ApiResult<unknown>, { ok: false }>;
const refused = (r: ApiResult<unknown>): Refusal => {
  assert.equal(r.ok, false, "a file that cannot be read came back as text");
  return r as Refusal;
};

test("read in the browser, a locked PDF is told it is locked and a broken one that it is broken", async () => {
  const lockedHere = refused(await readPdfInBrowser(fileOf(locked(), "chapter-04.pdf")));
  assert.deepEqual([lockedHere.status, lockedHere.code, lockedHere.vars], [400, "pdf_locked", {}]);

  const zipHere = refused(await readPdfInBrowser(fileOf(renamedZip(), "slides.pdf")));
  assert.deepEqual([zipHere.status, zipHere.code, zipHere.vars], [400, "pdf_invalid", {}]);

  // And what /upload prints for them is the sentence, not the generic one.
  const t = (key: string, vars?: Record<string, string | number>) => translate("en", key, vars);
  assert.equal(apiErrorMessage(lockedHere, t, "uploads.failed"), en.errors.pdfLocked);
  assert.equal(apiErrorMessage(zipHere, t, "uploads.failed"), en.errors.pdfInvalid);
});

test("a parser that never arrived, or failed some other way, is still the size refusal", async () => {
  type Load = NonNullable<Parameters<typeof readPdfInBrowser>[1]>;
  const file = fileOf(locked(), "chapter-04.pdf");

  // The chunk did not download. Nothing has looked at the file, so nothing
  // may be said about what is in it — even though this one is locked.
  const noParser = refused(
    await readPdfInBrowser(file, (() => Promise.reject(new Error("Loading chunk 812 failed"))) as Load),
  );
  assert.equal(noParser.code, "file_too_large");
  assert.equal(noParser.status, 413);
  assert.equal(noParser.vars?.name, "chapter-04.pdf");

  // The parser ran and threw something it has no name for.
  const odd = refused(
    await readPdfInBrowser(file, (async () => ({
      extractText: async () => {
        throw new Error("Worker was destroyed");
      },
    })) as unknown as Load),
  );
  assert.equal(odd.code, "file_too_large");

  // A failed download whose error happens to carry a parser's name is still a
  // failed download: the two are told apart by where they were thrown.
  const disguised = refused(
    await readPdfInBrowser(
      file,
      (() => Promise.reject(Object.assign(new Error("x"), { name: "PasswordException" }))) as Load,
    ),
  );
  assert.equal(disguised.code, "file_too_large");
});

// ── The words ─────────────────────────────────────────────────────────────

test("which throws are a refusal, and which are not", async () => {
  const { pdfRefusal } = await import("../lib/pdf-refusal");
  assert.equal(pdfRefusal({ name: "PasswordException" }), "pdf_locked");
  assert.equal(pdfRefusal({ name: "InvalidPDFException" }), "pdf_invalid");
  assert.equal(pdfRefusal({ name: "UnknownErrorException" }), null);
  assert.equal(pdfRefusal(new Error("socket hang up")), null);
  assert.equal(pdfRefusal(null), null);
  assert.equal(pdfRefusal("PasswordException"), null);
});

test("every language says what to do about it, and none says try again", async () => {
  for (const locale of LOCALES) {
    // The file itself, not `translate`: only English is loaded in this
    // process, and a locale that is not loaded answers in English.
    const { default: dict } = (await import(`../lib/i18n/dictionaries/${locale}`)) as { default: typeof en };
    const lockedLine: string = dict.errors.pdfLocked;
    const invalidLine: string = dict.errors.pdfInvalid;
    for (const [key, line] of [["pdfLocked", lockedLine], ["pdfInvalid", invalidLine]] as const) {
      assert.ok(line.length > 30 && line.includes("PDF"), `${locale} errors.${key} is missing or does not name the PDF`);
      assert.doesNotMatch(line, /[—–{}]/, `${locale} errors.${key} carries a dash or a placeholder`);
      assert.notEqual(line, dict.errors.pdfUnreadable);
    }
    assert.notEqual(lockedLine, invalidLine, `${locale} says the same thing for a locked file and a broken one`);
    if (locale !== "en") {
      assert.notEqual(lockedLine, en.errors.pdfLocked, `${locale} errors.pdfLocked is the English line`);
      assert.notEqual(invalidLine, en.errors.pdfInvalid, `${locale} errors.pdfInvalid is the English line`);
    }
  }
  assert.match(en.errors.pdfLocked, /password/);
  assert.doesNotMatch(en.errors.pdfLocked + en.errors.pdfInvalid, /try again/i);
});
