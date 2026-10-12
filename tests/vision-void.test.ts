/**
 * A photo or a scanned PDF the provider may have read is not free to send again.
 *
 * PREMISE ADDED 2026-10-02. tests/ai-void.test.ts pins the fork for the eight
 * routes that call the model themselves: an attempt that delivered nothing is
 * deleted (`refundRateLimit`) only when the provider refused it, and moved to
 * `<route>:void` when it may have been billed — a 2xx whose body was no use, or
 * the 504 `anthropicFetch` reports for a call that never came back. The three
 * routes that read a picture were not on that list, because they do not see a
 * Response: `lib/vision-extract.ts` threw a plain Error for every ending, and
 * each caller refunded on any throw.
 *
 * So a timeout — which a caller can produce at will by dropping the socket, and
 * which says nothing about whether the provider finished reading — left no row
 * anywhere. Signed in, an 8 MB scan or five photos per request never met the
 * monthly extract meter or the per-minute burst cap. Signed out it was worse:
 * /api/try/photo has no account behind it, and the only things between a script
 * and a vision bill are three counters on one table, all of which the refund
 * deleted the row from.
 *
 * Driven end to end, like ai-void: each route's own POST, a local server
 * standing in for Supabase that records every write, a fetch stub standing in
 * for the provider. Nothing leaves the process. The statuses and codes are
 * pinned alongside because the change is in the bookkeeping and must not show.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { src, blockEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";

const STUDENT = "5c5c5c5c-5c5c-4c5c-8c5c-5c5c5c5c5c5c";

type Provider = "ok" | "blank" | "notjson" | "500" | "timeout";
/** What the provider answers call by call; the last entry repeats. */
let script: Provider[] = ["ok"];
let calls = 0;

/** Every PATCH and DELETE, on either meter table. */
let writes: { table: string; method: string; body: string }[] = [];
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
    case "500":
      return Response.json({ type: "error", error: { type: "api_error", message: "Internal" } }, { status: 500 });
    case "timeout":
      // A deadline or a dropped socket: the fetch rejects, and anthropicFetch
      // turns that into its 504 after asking once more.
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
        // Closed after every answer. A kept-alive socket this server times out
        // while one slow test runs is handed to the next request and resets
        // under it, which reads as "couldn't reach the sign-in service".
        res.writeHead(status, { "Content-Type": "application/json", Connection: "close", ...headers });
        res.end(JSON.stringify(body));
      };
      if (url.startsWith("/auth/v1/user")) {
        return json(200, { id: STUDENT, email: "scan@school.test", aud: "authenticated" });
      }
      if (url.startsWith("/rest/v1/profiles")) return json(200, [{ plan: "max" }]);
      for (const table of ["api_usage", "anon_try_usage"]) {
        if (!url.startsWith(`/rest/v1/${table}`)) continue;
        if (method === "HEAD") return json(200, [], { "Content-Range": "0-0/1" });
        if (method === "POST") return json(201, [{ id: 42 }]);
        if (method === "PATCH" || method === "DELETE") {
          writes.push({ table, method, body: raw });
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

// ── What each route is sent ───────────────────────────────────────────────

const photo = (name = "page.jpg", type = "image/jpeg") =>
  new File([new Uint8Array(2048)], name, { type });

/**
 * One blank page and no text layer, which is what a scan is to `unpdf`: it
 * parses, it has a page, and there is nothing on it to select. Built here
 * rather than kept as a binary so the offsets in the xref are visibly the
 * ones the objects sit at.
 */
function scannedPdf(pad = 0): File {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << >> >>",
    "<< /Length 0 >>\nstream\n\nendstream",
  ];
  // What makes a scan heavy is its pictures: a stream no page draws, `pad`
  // bytes long, is the same weight without a picture to encode.
  if (pad > 0) objects.push(`<< /Length ${pad} >>\nstream\n${"x".repeat(pad)}\nendstream`);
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

type Route = "extract-image" | "extract-pdf" | "try/photo";
type Post = (req: Request) => Promise<Response>;
const handlers: Partial<Record<Route, Post>> = {};
async function handler(route: Route): Promise<Post> {
  if (!handlers[route]) {
    const mod = (await import(`../app/api/${route}/route`)) as { POST: Post };
    handlers[route] = mod.POST;
  }
  return handlers[route]!;
}

const FILES: Record<Route, () => File[]> = {
  "extract-image": () => [photo()],
  "extract-pdf": () => [scannedPdf()],
  "try/photo": () => [photo()],
};

/** One request to `route` against the scripted provider, and what it did to the meter. */
async function ask(route: Route, provider: Provider | Provider[], files: File[] = FILES[route]()) {
  const POST = await handler(route);
  script = Array.isArray(provider) ? provider : [provider];
  calls = 0;
  writes = [];
  const form = new FormData();
  for (const file of files) form.append("file", file);
  const quiet = { error: console.error, log: console.log, warn: console.warn };
  console.error = () => {};
  console.log = () => {};
  console.warn = () => {};
  try {
    const res = await POST(
      new Request(`https://stydra.test/api/${route}`, {
        method: "POST",
        headers: { authorization: "Bearer header.payload.signature", "x-forwarded-for": "203.0.113.7" },
        body: form,
      }),
    );
    const payload = (await res.json().catch(() => null)) as { code?: string; text?: string } | null;
    const table = route === "try/photo" ? "anon_try_usage" : "api_usage";
    const mine = writes.filter((w) => w.table === table);
    return {
      status: res.status,
      code: payload?.code,
      text: payload?.text,
      voided: mine.filter((w) => w.method === "PATCH" && w.body.includes('"extract:void"')).length,
      refunded: mine.filter((w) => w.method === "DELETE").length,
      model: calls,
    };
  } finally {
    console.error = quiet.error;
    console.log = quiet.log;
    console.warn = quiet.warn;
  }
}

// ── The transcriber says which kind of failure it was ─────────────────────

test("a failed read says whether the provider may have billed for it", async () => {
  const { transcribeImage, visionBilled } = await import("../lib/vision-extract");
  const quiet = console.error;
  console.error = () => {};
  const read = async (kind: Provider) => {
    script = [kind];
    calls = 0;
    try {
      await transcribeImage("AAAA", "image/jpeg", new AbortController().signal);
      return "read";
    } catch (err) {
      return visionBilled(err);
    }
  };
  try {
    assert.equal(await read("ok"), "read");
    assert.equal(await read("500"), false, "a call the provider refused is marked as billed");
    assert.equal(await read("timeout"), true, "a call that never came back is marked as free");
    assert.equal(await read("notjson"), true, "a 2xx whose body could not be read is marked as free");
  } finally {
    console.error = quiet;
  }
  // Anything that is not the transcriber's own error says nothing about the
  // provider, and nothing is what a refund needs to be honest.
  assert.equal(visionBilled(new Error("socket hang up")), false);
  assert.equal(visionBilled(null), false);
});

// ── Signed in: the monthly extract meter and the burst cap ────────────────

for (const route of ["extract-image", "extract-pdf"] as const) {
  // Since w56 a scan the provider refused or never answered is an outage on
  // both routes; only an answer that arrived unusable is still about the PDF
  // (tests/extract-pdf-outage.test.ts).
  const failed = "ai_unavailable";
  const unusable = route === "extract-image" ? "ai_unavailable" : "pdf_unreadable";

  test(`${route}: a read that came back keeps the attempt counted`, async () => {
    const r = await ask(route, "ok");
    assert.equal(r.status, 200);
    assert.equal(r.text, READ);
    assert.deepEqual([r.voided, r.refunded], [0, 0], "a success handed the attempt back");
  });

  test(`${route}: a timeout may have been billed, so it is voided`, async () => {
    const r = await ask(route, "timeout");
    assert.deepEqual([r.status, r.code], [502, failed], "the student-facing answer moved");
    assert.equal(r.refunded, 0, "the row was deleted for a read the provider may have finished");
    assert.equal(r.voided, 1, "no extract:void row — the read left the burst and fair-use meters");
  });

  test(`${route}: a 2xx body that is not JSON is voided, not refunded`, async () => {
    const r = await ask(route, "notjson");
    assert.deepEqual([r.status, r.code], [502, unusable], "the student-facing answer moved");
    assert.deepEqual([r.voided, r.refunded], [1, 0]);
  });

  test(`${route}: a provider 500 wrote nothing, so the whole attempt comes back`, async () => {
    const r = await ask(route, "500");
    assert.deepEqual([r.status, r.code], [502, failed]);
    assert.deepEqual([r.voided, r.refunded], [0, 1]);
  });

  test(`${route}: a page the model read and found nothing on stays counted`, async () => {
    const r = await ask(route, "blank");
    assert.equal(r.status, 400);
    assert.deepEqual([r.voided, r.refunded], [0, 0]);
  });
}

test("extract-image: a file refused before the model call costs nothing and writes nothing", async () => {
  const r = await ask("extract-image", "ok", [photo("notes.heic", "image/heic")]);
  assert.deepEqual([r.status, r.code, r.model], [400, "unsupported_image", 0]);
  assert.deepEqual([r.voided, r.refunded], [0, 0]);
});

test("extract-pdf: a scan over the cap is refused before the meter and the model", async () => {
  const { MAX_PDF_BYTES } = await import("../lib/vision-extract");
  // A real scan, one byte or more over. It used to be MAX_PDF_BYTES + 1 zero
  // bytes, which is not a PDF, and since w54 a file that is not a PDF is told
  // so (pdf_invalid, tests/extract-pdf-locked.test.ts) and never gets here.
  const big = scannedPdf(MAX_PDF_BYTES);
  assert.ok(big.size > MAX_PDF_BYTES);
  const r = await ask("extract-pdf", "ok", [big]);
  assert.deepEqual([r.status, r.code, r.model], [400, "pdf_scan_too_large", 0]);
  assert.deepEqual([r.voided, r.refunded], [0, 0]);
});

test("extract-image: one call that may have billed is enough to void all five", async () => {
  // Four refusals and one timeout. The refund is honest only when every call
  // was refused: one unanswered call is one the provider may have finished.
  // The third photo takes two entries because a dropped socket is asked once
  // more before it is reported (lib/ai-error.ts).
  const five = () => [photo("1.jpg"), photo("2.jpg"), photo("3.jpg"), photo("4.jpg"), photo("5.jpg")];
  const mixed = await ask("extract-image", ["500", "500", "timeout", "timeout", "500"], five());
  assert.deepEqual([mixed.status, mixed.code], [502, "ai_unavailable"]);
  assert.deepEqual([mixed.voided, mixed.refunded], [1, 0]);

  const refused = await ask("extract-image", "500", five());
  assert.equal(refused.model, 5, "the five photos are no longer each sent once");
  assert.deepEqual([refused.voided, refused.refunded], [0, 1]);
});

test("extract-image: a photo that was read carries the request, whatever the others did", async () => {
  const r = await ask("extract-image", ["ok", "timeout"], [photo("1.jpg"), photo("2.jpg")]);
  assert.equal(r.status, 200);
  assert.deepEqual([r.voided, r.refunded], [0, 0]);
});

test("the extract routes' last-resort catch forks the same way", () => {
  // Reached only by a throw nothing above caught — a file whose bytes could not
  // be read after an earlier photo had gone out. Not reachable through a
  // request built here, so it is read off the source.
  for (const file of ["app/api/extract-image/route.ts", "app/api/extract-pdf/route.ts"]) {
    const route = withoutComments(src(file));
    const at = route.lastIndexOf("} catch (error) {");
    assert.ok(at > 0, `${file}: the outer catch moved`);
    const outer = route.slice(at, blockEnd(route, route.indexOf("{", at)));
    assert.match(
      outer,
      /if \(billed\) await voidRateLimit\(user\.id, "extract"\);\s*else if \(metered\) await refundRateLimit\(user\.id, "extract"\);/,
      `${file}: the outer catch refunds whatever was spent before it`,
    );
  }
});

// ── Signed out: the demo's hourly, daily and global ceilings ──────────────

test("try/photo: a photo that was read writes nothing back", async () => {
  const r = await ask("try/photo", "ok");
  assert.equal(r.status, 200);
  assert.equal(r.text, READ);
  assert.equal(r.refunded, 0);
});

test("try/photo: a timeout keeps its place on the demo's ceilings", async () => {
  const r = await ask("try/photo", "timeout");
  assert.deepEqual([r.status, r.code], [502, "ai_unavailable"], "the visitor-facing answer moved");
  assert.equal(r.refunded, 0, "a dropped socket is an unmetered vision call on a route with no account");
});

test("try/photo: a 2xx body that is not JSON keeps its place too", async () => {
  const r = await ask("try/photo", "notjson");
  assert.deepEqual([r.status, r.code], [502, "ai_unavailable"]);
  assert.equal(r.refunded, 0);
});

test("try/photo: a provider 500 wrote nothing, so the visitor gets the try back", async () => {
  const r = await ask("try/photo", "500");
  assert.deepEqual([r.status, r.code], [502, "ai_unavailable"]);
  assert.equal(r.refunded, 1);
});
