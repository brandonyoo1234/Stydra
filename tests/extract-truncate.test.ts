/**
 * A long Word file or PDF is cut to the ceiling and says so, not refused.
 *
 * /upload reads a PDF over the wire cap in the browser (lib/pdf-in-browser.ts)
 * and keeps the first MAX_EXTRACTED_CHARS characters with `truncated: true`,
 * which the page turns into its cut-short notice. The two routes that read a
 * file small enough to send used to answer the same text with a 413 and "split
 * it into smaller files" — so a 3 MB course reader left an empty box and a
 * 6 MB copy of the same book left a usable one.
 *
 * Driven end to end: each route's own POST, a local server standing in for
 * Supabase, and every other request blocked. Neither path calls a model — the
 * fetch stub throws if one is attempted. The archives and the PDFs are built
 * here.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { crc32, deflateRawSync } from "node:zlib";

import { fitExtracted, MAX_EXTRACTED_CHARS } from "../lib/input-limits";
import { extractDocx, DOCX_MIME } from "../lib/office-text";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const STUDENT = "5e5e5e5e-5e5e-4e5e-8e5e-5e5e5e5e5e5e";

let server: Server;
/** Every api_usage request the routes made, so metering can be compared. */
let usage: string[] = [];
const realFetch = globalThis.fetch;

before(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? "";
    const method = req.method ?? "GET";
    req.resume();
    req.on("end", () => {
      const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
        res.writeHead(status, { "Content-Type": "application/json", ...headers });
        res.end(JSON.stringify(body));
      };
      if (url.startsWith("/auth/v1/user")) {
        return json(200, { id: STUDENT, email: "reader@school.test", aud: "authenticated" });
      }
      if (url.startsWith("/rest/v1/profiles")) return json(200, [{ plan: "free" }]);
      if (url.startsWith("/rest/v1/api_usage")) {
        usage.push(method);
        if (method === "HEAD") return json(200, [], { "Content-Range": "0-0/1" });
        if (method === "POST") return json(201, []);
        return json(200, []);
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
    throw new Error(`test: blocked request to ${url}`);
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = realFetch;
  server.closeAllConnections();
  server.close();
});

// ── Fixtures ───────────────────────────────────────────────────────────────

/** A ZIP with a real central directory — what lib/office-text.ts parses. */
function zip(entries: { name: string; data: Buffer }[]): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const body = deflateRawSync(data);
    const sum = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(sum, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    locals.push(local, nameBuf, body);

    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0);
    cen.writeUInt16LE(20, 4);
    cen.writeUInt16LE(20, 6);
    cen.writeUInt16LE(8, 10);
    cen.writeUInt32LE(sum, 16);
    cen.writeUInt32LE(body.length, 20);
    cen.writeUInt32LE(data.length, 24);
    cen.writeUInt16LE(nameBuf.length, 28);
    cen.writeUInt32LE(offset, 42);
    central.push(cen, nameBuf);

    offset += local.length + nameBuf.length + body.length;
  }
  const cd = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

/** Numbered sentences, so a cut in the wrong place shows as a wrong ending. */
function sentences(chars: number): string {
  let out = "";
  for (let n = 1; out.length < chars; n++) out += `Fact ${n}: the mitochondrion makes ATP. `;
  return out.slice(0, chars);
}

function docxWith(body: string): Buffer {
  return zip([
    { name: "[Content_Types].xml", data: Buffer.from("<Types/>") },
    {
      name: "word/document.xml",
      data: Buffer.from(
        `<?xml version="1.0"?><w:document xmlns:w="x"><w:body><w:p><w:r><w:t xml:space="preserve">${body}</w:t></w:r></w:p></w:body></w:document>`
      ),
    },
  ]);
}

/** A .docx whose extracted text is exactly `chars` code units long. */
function docxOf(chars: number): Buffer {
  // One paragraph ending in a letter, so the extractor's own trimming and
  // paragraph breaks cannot move the count.
  const archive = docxWith(sentences(chars - 1) + "z");
  assert.equal(extractDocx(archive).length, chars, "the fixture is not the length it claims");
  return archive;
}

/** A text-only PDF: Helvetica, one line per sentence. */
function pdfOf(pages: number, linesPerPage: number): Buffer {
  const objects: string[] = [];
  const kids: string[] = [];
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = "";
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  let line = 0;
  for (let p = 0; p < pages; p++) {
    let stream = "BT /F1 6 Tf 7 TL 20 800 Td\n";
    for (let l = 0; l < linesPerPage; l++) {
      line++;
      stream += `(Fact ${line}: the mitochondrion makes ATP and the ribosome makes protein in every living cell.) Tj T*\n`;
    }
    stream += "ET";
    const content = objects.length;
    objects[content] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
    const page = objects.length;
    objects[page] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${content} 0 R >>`;
    kids.push(`${page} 0 R`);
  }
  objects[2] = `<< /Type /Pages /Count ${pages} /Kids [${kids.join(" ")}] >>`;

  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let i = 1; i < objects.length; i++) {
    offsets[i] = out.length;
    out += `${i} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xref = out.length;
  out += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objects.length; i++) out += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

/** What the route's text-layer read hands it, for the same bytes. */
async function textLayer(pdf: Buffer): Promise<string> {
  const { extractText } = await import("unpdf");
  return ((await extractText(new Uint8Array(pdf), { mergePages: true })).text ?? "").trim();
}

async function post(route: "extract-doc" | "extract-pdf", bytes: Buffer, name: string, type: string) {
  const { POST } = (await import(`../app/api/${route}/route`)) as { POST: (req: Request) => Promise<Response> };
  const form = new FormData();
  form.append("file", new File([new Uint8Array(bytes)], name, { type }));
  usage = [];
  const res = await POST(
    new Request(`http://localhost/api/${route}`, {
      method: "POST",
      headers: { Authorization: "Bearer test-token" },
      body: form,
    })
  );
  return { status: res.status, body: (await res.json()) as Record<string, unknown>, usage: [...usage] };
}

// ── The helper ─────────────────────────────────────────────────────────────

test("text at the ceiling is handed back as it is, with no flag", () => {
  for (const n of [0, 1, MAX_EXTRACTED_CHARS - 1, MAX_EXTRACTED_CHARS]) {
    const text = "a".repeat(n);
    const got = fitExtracted(text);
    assert.deepEqual(got, { text }, `${n} characters`);
    assert.ok(!("truncated" in got), `${n} characters: a flag on a whole read`);
  }
});

test("text one character over is cut to the ceiling and flagged", () => {
  const text = sentences(MAX_EXTRACTED_CHARS) + "!";
  const got = fitExtracted(text);
  assert.equal(got.text.length, MAX_EXTRACTED_CHARS);
  assert.equal(got.text, text.slice(0, MAX_EXTRACTED_CHARS), "keeps the start of the file, not some other part");
  assert.equal(got.truncated, true);
});

test("the cut is the one the in-browser reader makes", () => {
  // Two readers for one box: which of them read the file is decided by its
  // size in bytes, which the student neither sees nor chose.
  const browser = withoutComments(src("lib/pdf-in-browser.ts"));
  assert.match(browser, /if \(text\.length <= MAX_EXTRACTED_CHARS\) return \{ ok: true, data: \{ text \} \};/);
  assert.match(browser, /data: \{ text: text\.slice\(0, MAX_EXTRACTED_CHARS\), truncated: true \}/);
});

// ── /api/extract-doc ───────────────────────────────────────────────────────

test("a Word file one character over the ceiling comes back cut, not refused", async () => {
  const archive = docxOf(MAX_EXTRACTED_CHARS + 1);
  const r = await post("extract-doc", archive, "course-reader.docx", DOCX_MIME);
  assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 200));
  assert.equal((r.body.text as string).length, MAX_EXTRACTED_CHARS);
  assert.equal(r.body.text, extractDocx(archive).slice(0, MAX_EXTRACTED_CHARS));
  assert.equal(r.body.truncated, true);
  assert.deepEqual(Object.keys(r.body).sort(), ["text", "truncated"]);
});

test("a Word file at the ceiling, and one under it, answer exactly what they did", async () => {
  for (const n of [MAX_EXTRACTED_CHARS, MAX_EXTRACTED_CHARS - 1]) {
    const archive = docxOf(n);
    const r = await post("extract-doc", archive, "lecture.docx", DOCX_MIME);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body, { text: extractDocx(archive) }, `${n} characters`);
  }
});

test("a long Word file is metered exactly as a short one is", async () => {
  const short = await post("extract-doc", docxOf(5_000), "short.docx", DOCX_MIME);
  const long = await post("extract-doc", docxOf(MAX_EXTRACTED_CHARS + 500), "long.docx", DOCX_MIME);
  assert.equal(long.status, 200);
  assert.ok(short.usage.length > 0, "the stub never saw the limiter");
  assert.deepEqual(long.usage, short.usage);
});

// ── /api/extract-pdf ───────────────────────────────────────────────────────

test("a text PDF over the ceiling comes back cut, not refused", async () => {
  const pdf = pdfOf(50, 100);
  const whole = await textLayer(pdf);
  assert.ok(whole.length > MAX_EXTRACTED_CHARS, `the fixture only holds ${whole.length} characters`);

  const r = await post("extract-pdf", pdf, "textbook.pdf", "application/pdf");
  assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 200));
  assert.equal((r.body.text as string).length, MAX_EXTRACTED_CHARS);
  assert.equal(r.body.text, whole.slice(0, MAX_EXTRACTED_CHARS));
  assert.equal(r.body.truncated, true);
  // The text layer was read, so this is not the vision path: no `scanned`,
  // and nothing was counted against the student.
  assert.deepEqual(Object.keys(r.body).sort(), ["text", "truncated"]);
  assert.deepEqual(r.usage, []);
});

test("a text PDF under the ceiling answers exactly what it did", async () => {
  const pdf = pdfOf(3, 40);
  const whole = await textLayer(pdf);
  assert.ok(whole.length > 5_000 && whole.length < MAX_EXTRACTED_CHARS, `${whole.length}`);

  const r = await post("extract-pdf", pdf, "chapter.pdf", "application/pdf");
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { text: whole });
  assert.deepEqual(r.usage, []);
});

// ── What must not have moved ───────────────────────────────────────────────

test("neither route answers 'split it' for text any more, and generate still does", () => {
  for (const rel of ["app/api/extract-doc/route.ts", "app/api/extract-pdf/route.ts"]) {
    const code = withoutComments(src(rel));
    assert.doesNotMatch(code, /text_too_long|checkExtracted/, rel);
    assert.match(code, /NextResponse\.json\(fitExtracted\(text\)\)/, rel);
  }
  // A pack is still never built from a silently shortened box: the cut is
  // announced on /upload, and the route that spends tokens still refuses.
  assert.match(withoutComments(src("app/api/generate/route.ts")), /checkText\(/);
  assert.match(withoutComments(src("lib/input-limits.ts")), /code: "text_too_long"/);
});
