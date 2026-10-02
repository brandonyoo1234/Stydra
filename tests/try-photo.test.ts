/**
 * The demo reads a photograph, and what it costs to refuse one.
 *
 * PREMISE ADDED 2026-09-07. Everything /try could take was text somebody had
 * already typed. The advert delivers a phone, the notes on that phone are a
 * photograph of a page, and the funnel's whole answer to that visitor was a
 * sentence asking them to sign up first — honest, and the largest leak on the
 * paid path. `/api/try/photo` is the answer: unauthenticated, metered, and not
 * a stream, because the `truncated` flag a vision call has to report cannot
 * ride on one (tests/answer-truncated.test.ts is that rule).
 *
 * Two things are worth pinning and they are both about order.
 *
 * The first is what a refusal costs. A request that was never going to be read
 * — no file, a PDF dressed as a photo, one over the cap — must be refused
 * before a byte is metered and long before a token is spent, so the visitor who
 * picked the wrong thing still has their demo. The suite runs with no Supabase
 * configured, which is exactly the state in which `claimDemoRead` fails closed
 * with a 503: any 400 or 413 out of this route is therefore proof the check
 * that produced it ran *before* the meter, and the 503 itself is proof the
 * route will not call a model it cannot count.
 *
 * The second is what a failure costs. A provider that refused the call did not
 * bill for it, so that attempt goes back; a photo that was read and turned out
 * to be a blurry desk does not, because those tokens went out. That split is
 * the one thing here no HTTP status can show, so it is read off the source.
 *
 * PREMISE CHANGED 2026-10-02. "The call threw" used to be read as "the
 * provider refused it", and the catch refunded unconditionally. A throw is
 * also what a timeout looks like — a call the provider may have finished and
 * billed, and one a script can produce on demand by dropping its socket — so
 * the refund is now conditional on `visionBilled`. The meter itself is driven
 * end to end in tests/vision-void.test.ts; what stays here is the shape.
 */
// First, so the routes below load into the unconfigured state on any machine.
import { refusedRequests } from "./unconfigured";
import { test } from "node:test";
import assert from "node:assert/strict";
import { POST } from "../app/api/try/photo/route";
import { MAX_IMAGE_BYTES } from "../lib/vision-extract";
import { apiErrorMessage, readApi } from "../lib/api-response";
import en from "../lib/i18n/dictionaries/en";
import { src, blockEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ROUTE = "app/api/try/photo/route.ts";

/**
 * The header bound as the route computes it, read from the source rather than
 * exported — the sibling cap in tests/funnel-try-body-cap.test.ts is read the
 * same way and for the same reason: a literal here is a number nothing
 * enforces the day the envelope allowance changes.
 */
function maxBodyBytes(): number {
  const route = withoutComments(src(ROUTE));
  const match = route.match(/const MAX_BODY_BYTES = MAX_IMAGE_BYTES \+ (\d+) \* 1024;/);
  assert.ok(match, "MAX_BODY_BYTES is no longer the image cap plus a literal; update this test's reading of it");
  return MAX_IMAGE_BYTES + Number(match[1]) * 1024;
}

/** A request carrying no multipart body, so a `formData()` that runs, throws. */
function headerOnly(declared: string | undefined): Request {
  const headers: Record<string, string> = { "Content-Type": "multipart/form-data" };
  if (declared !== undefined) headers["Content-Length"] = declared;
  return new Request("http://localhost/api/try/photo", { method: "POST", headers, body: "not a photo" });
}

/** A request carrying one picked file, the way the button sends it. */
function withFile(file: File | null): Request {
  const form = new FormData();
  if (file) form.append("file", file);
  return new Request("http://localhost/api/try/photo", { method: "POST", body: form });
}

const photo = (bytes: number, type = "image/jpeg") =>
  new File([new Uint8Array(bytes)], "page.jpg", { type });

async function code(res: Response): Promise<string> {
  const body = (await res.json()) as { code?: unknown; error?: unknown };
  assert.equal(typeof body.error, "string", "no English sentence for the logs");
  assert.ok((body.error as string).length > 0, "the English sentence for logs is empty");
  return String(body.code);
}

function translator(dict: unknown) {
  return (key: string, vars?: Record<string, string | number>) => {
    const value = key
      .split(".")
      .reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], dict);
    if (typeof value !== "string") return key;
    return vars ? value.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`)) : value;
  };
}

// ── what a refusal costs ───────────────────────────────────────────────────

test("a photo declared past the bound is refused before it is read", async () => {
  const bound = maxBodyBytes();
  for (const declared of [String(bound + 1), String(bound * 20), "999999999999"]) {
    const request = headerOnly(declared);
    const res = await POST(request);
    assert.equal(res.status, 413, `content-length ${declared} was not refused`);
    assert.equal(await code(res), "photo_too_large");
    assert.equal(request.bodyUsed, false, `the body was buffered for content-length ${declared}`);
  }
});

test("the bound is a bound: at it, and without a header, the body is read as before", async () => {
  const bound = maxBodyBytes();
  for (const declared of [String(bound), "5", undefined, "lots", ""]) {
    const res = await POST(headerOnly(declared));
    assert.notEqual(res.status, 413, `content-length ${JSON.stringify(declared)} was refused as oversized`);
    assert.equal(res.status, 400, `content-length ${JSON.stringify(declared)} did not reach the parse`);
    assert.equal(await code(res), "no_image");
  }
});

test("a pick the route cannot read costs the visitor nothing", async () => {
  // Each of these would be metered if the claim came first, and the visitor
  // who pointed at the wrong file would have paid their one demo for a
  // sentence telling them so. The 503 the meter answers with in this suite is
  // what makes that visible: these are 400s, so the meter was never asked.
  const cases: [string, Request, number, string][] = [
    ["nothing picked", withFile(null), 400, "no_image"],
    ["an empty file", withFile(photo(0)), 400, "no_image"],
    ["a PDF", withFile(photo(1024, "application/pdf")), 400, "unsupported_image"],
    ["a file with no type at all", withFile(photo(1024, "")), 400, "unsupported_image"],
    ["a photo over the cap", withFile(photo(MAX_IMAGE_BYTES + 1)), 413, "file_too_large"],
  ];
  for (const [what, request, status, expected] of cases) {
    const res = await POST(request);
    assert.equal(res.status, status, `${what} answered ${res.status}`);
    assert.equal(await code(res), expected, `${what} answered the wrong code`);
  }
});

test("with the meter down, no photo is read at all", async () => {
  // Fails closed, which for an unauthenticated route that spends tokens is the
  // only safe direction: a metering outage must not become an open door. A
  // 200 here would mean a model was called with nothing counting the call.
  const res = await POST(withFile(photo(2048)));
  assert.equal(res.status, 503, "an unmeterable photo was read anyway");
  assert.equal(await code(res), "demo_unavailable");
  // Unconfigured means no client at all: the meter was never sent the claim.
  // Before ./unconfigured, a machine with the real project's URL and service
  // key exported wrote this claim to it.
  assert.deepEqual(refusedRequests, [], "the meter tried to reach a backend");
});

test("every refusal is one the page can say, in every locale", async () => {
  // The client path exactly: app/try/page.tsx reads with `readApi` and renders
  // `apiErrorMessage(answer, t, "growth.try.failed")`. A code with no
  // CODE_KEYS entry falls through to the generic line and tells the visitor
  // holding a PDF nothing about what to do with it.
  const t = translator(en);
  const generic = en.growth.try.failed;
  const seen: string[] = [];
  for (const request of [
    headerOnly(String(maxBodyBytes() + 1)),
    withFile(null),
    withFile(photo(1024, "application/pdf")),
    withFile(photo(2048)),
  ]) {
    const failure = await readApi<unknown>(await POST(request));
    assert.equal(failure.ok, false);
    if (failure.ok) continue;
    seen.push(failure.code ?? "");
    const said = apiErrorMessage(failure, t, "growth.try.failed");
    assert.notEqual(said, generic, `${failure.code} reaches the visitor as the generic failure line`);
    // `translator` returns the key itself when it resolves to nothing, so a
    // dotted path coming back out is a dictionary entry that does not exist.
    assert.doesNotMatch(said, /^[a-z]+(?:\.[a-zA-Z]+)+$/, `${failure.code} rendered a key, not a sentence`);
    // And every hole in it was filled. `interpolate` leaves a placeholder it
    // was given no value for exactly as written, so this is what tells a
    // sentence apart from one that reads "“{name}” is too large" — which is
    // what the oversized-photo refusal said to every visitor until the code it
    // answers with was the one whose sentence asks only for the limit.
    assert.doesNotMatch(said, /\{[a-zA-Z]+\}/, `${failure.code} reaches the visitor with an unfilled placeholder`);
  }
  assert.deepEqual(seen, ["photo_too_large", "no_image", "unsupported_image", "demo_unavailable"]);
});

// ── what a failure costs ───────────────────────────────────────────────────

test("a call the provider refused is given back, and one it billed for is not", () => {
  const route = withoutComments(src(ROUTE));

  const at = route.indexOf("} catch (error) {");
  assert.ok(at > 0, "the transcription's own catch moved");
  const failed = route.slice(at, blockEnd(route, route.indexOf("{", at)));
  assert.match(failed, /if \(!visionBilled\(error\)\) await refundDemo\(claim\.attemptId\)/,
    "the failed read is refunded whether or not the provider may have billed it, or is never refunded at all");
  assert.equal(failed.match(/refundDemo\(/g)?.length, 1,
    "a second refund in the catch gives back a read the provider may have billed");

  // The other half. `materialChars` is the unreadable-photo branch, and the
  // tokens for it went out — a refund there is a free retry loop on an
  // unauthenticated route that calls a model.
  const unreadable = route.indexOf("if (materialChars(text) < 40)");
  assert.ok(unreadable > 0, "the unreadable-photo branch moved");
  const branch = route.slice(unreadable, blockEnd(route, route.indexOf("{", unreadable)));
  assert.doesNotMatch(branch, /refundDemo/,
    "a read that cost tokens is refunded, so a blurry photo is an unlimited free retry");
});

test("reading the photo does not spend the pack the photo is for", () => {
  // `claimDemo` is the lifetime one — one pack per address, ever. Charging it
  // here would mean the visitor photographs their notes and is then told they
  // have already had their demo, holding the text of it in the box.
  const route = withoutComments(src(ROUTE));
  assert.match(route, /claimDemoRead\(hashIp\(clientIp\(request\)\)\)/, "the photo read is not metered on the read claim");
  assert.doesNotMatch(route, /\bclaimDemo\(/, "reading a photo spends the visitor's one demo pack");
  assert.doesNotMatch(route, /claimAnonPack/, "the photo read charges the pack ceiling");
});
