/**
 * readApi / apiErrorMessage — the contract every client fetch goes through.
 *
 * The cases that matter are the ones that aren't our JSON: a platform 413, a
 * gateway's HTML 504, a body that parsed but says nothing. Those used to reach
 * the student as "Unexpected token '<'".
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readApi, apiErrorMessage, apiTextOr } from "../lib/api-response";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import en from "../lib/i18n/dictionaries/en";
import si from "../lib/i18n/dictionaries/si";
import { PLAN_SOLVE_QUOTA } from "../lib/plan";

/** A stand-in for the app's `t`, with the same interpolation rules. */
function translator(dict: unknown) {
  return (key: string, vars?: Record<string, string | number>) => {
    const value = key
      .split(".")
      .reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], dict);
    if (typeof value !== "string") return key;
    return vars ? value.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? `{${k}}`)) : value;
  };
}

const t = translator(en);
const tSi = translator(si);

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const html = (status: number) =>
  new Response("<!DOCTYPE html><html><body>Request Entity Too Large</body></html>", {
    status,
    headers: { "Content-Type": "text/html" },
  });

async function failure(res: Response) {
  const r = await readApi<unknown>(res);
  assert.equal(r.ok, false, "expected a failure");
  return r as Extract<typeof r, { ok: false }>;
}

test("a 2xx JSON body comes back as data", async () => {
  const r = await readApi<{ reply: string }>(json(200, { reply: "hello" }));
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.data.reply, "hello");
});

test("a 2xx that isn't JSON is a failure, not a throw", async () => {
  const r = await readApi(new Response("not json", { status: 200 }));
  assert.equal(r.ok, false);
});

test("an HTML error page never throws and gets a message from its status", async () => {
  const tooLarge = await failure(html(413));
  assert.equal(tooLarge.error, null);
  assert.equal(apiErrorMessage(tooLarge, t, "errors.failed"), en.errors.tooLarge);

  const timeout = await failure(html(504));
  assert.equal(apiErrorMessage(timeout, t, "errors.failed"), en.errors.timeout);
});

test("a known code beats the server's English sentence", async () => {
  // Both numbers, because this refusal sends both: the free allowance that has
  // run out, and Pro's — see `enforceSolveQuota`. `pro` used to be a literal 40
  // inside all ten translations, so a stub that sent only `quota` was a
  // faithful copy of the route. It is not one any more, and the assertion at
  // the bottom is the one that would have gone quiet: a sentence with a hole
  // nobody fills reads as "{pro}" to a student.
  const vars = { quota: 5, pro: PLAN_SOLVE_QUOTA.pro };
  const r = await failure(
    json(403, {
      error: `You've used all 5 free problem solves this month. Pro gives you ${PLAN_SOLVE_QUOTA.pro} solves a month — your packs and progress stay exactly as they are.`,
      code: "quota_solve_free",
      vars,
    })
  );
  const message = apiErrorMessage(r, tSi, "errors.failed");
  assert.notEqual(message, r.error, "should not have used the English sentence");
  assert.equal(message, tSi("errors.quotaSolveFree", vars));
  assert.ok(message.includes("5"), "the quota should be interpolated, not left as {quota}");
  assert.ok(!message.includes("{"), `unsubstituted placeholder in: ${message}`);
});

test("an unknown code falls through to the server's sentence", async () => {
  const r = await failure(json(400, { error: "Paste some notes first.", code: "not_a_real_code" }));
  assert.equal(apiErrorMessage(r, t, "errors.failed"), "Paste some notes first.");
});

test("an uncoded 4xx with no sentence lands on the caller's fallback", async () => {
  const r = await failure(json(400, {}));
  assert.equal(apiErrorMessage(r, t, "upload.errQuotaFree"), en.upload.errQuotaFree);
});

test("status beats the caller's fallback when it knows better", async () => {
  const r = await failure(json(429, {}));
  assert.equal(apiErrorMessage(r, t, "errors.failed"), en.errors.busy);
});

test("vars that aren't strings or numbers are dropped", async () => {
  const r = await failure(
    json(403, { code: "quota_solve_free", vars: { quota: { evil: true }, ok: 7 } })
  );
  assert.deepEqual(r.vars, { ok: 7 });
  // The message still renders — the placeholder just stays visible rather than
  // interpolating an object into the sentence.
  assert.equal(typeof apiErrorMessage(r, t, "errors.failed"), "string");
});

test("a non-object vars is ignored entirely", async () => {
  const r = await failure(json(403, { code: "rate_burst", vars: ["nope"] }));
  assert.equal(r.vars, undefined);
});

test("the raw body survives for routes that answer with more than an error", async () => {
  // A 401 that names what it is guarding — the shape /api/share answered with
  // back when a shared pack sat behind a sign-in gate.
  const r = await failure(json(401, { requiresAuth: true, title: "Photosynthesis", cardCount: 18 }));
  const body = r.body as { requiresAuth?: boolean; title?: string; cardCount?: number };
  assert.equal(body.requiresAuth, true);
  assert.equal(body.title, "Photosynthesis");
  assert.equal(body.cardCount, 18);
});

test("body is null when there wasn't one to parse", async () => {
  const r = await failure(html(500));
  assert.equal(r.body, null);
});

test("every AI failure code produces a translated sentence, not a code", async () => {
  for (const code of [
    "ai_busy",
    "ai_unavailable",
    "ai_empty",
    "ai_timeout",
    "server_error",
    "pro_required",
  ]) {
    const r = await failure(json(503, { error: "English fallback", code }));
    const message = apiErrorMessage(r, tSi, "errors.failed");
    assert.notEqual(message, "English fallback", `${code} fell through to English`);
    // An unresolved key renders as the key itself — "errors.aiBusy".
    assert.ok(!/^[a-z]+\.[a-zA-Z]+$/.test(message), `${code} rendered a raw key: ${message}`);
  }
});

// ── prose a 2xx sent, or ours when it sent none ────────────────────────
//
// apiErrorMessage covers the failure path. A 200 has no such convention:
// whatever text is in the body goes straight onto the screen, in whatever
// language the route wrote it in. /api/grade used to answer every upstream
// failure — a bad gateway, a 45s timeout, model output JSON.parse choked on —
// with a 200 carrying an English sentence, on a screen whose other two failure
// branches both read pack.gradeFailed in the student's own language.

test("a sentence the route sent is the one the student reads", () => {
  assert.equal(apiTextOr("You nailed the key idea.", "fallback"), "You nailed the key idea.");
});

test("a route that said nothing gets our words instead of a blank", () => {
  // The whole point: an empty string renders as empty space where an
  // explanation belongs, and it is what a route sends when it has none.
  assert.equal(apiTextOr("", "Couldn't grade that"), "Couldn't grade that");
  assert.equal(apiTextOr(undefined, "Couldn't grade that"), "Couldn't grade that");
  assert.equal(apiTextOr(null, "Couldn't grade that"), "Couldn't grade that");
});

test("whitespace is not a sentence", () => {
  // A model reply of "\n\n" is not an answer, and `||` alone would keep it.
  assert.equal(apiTextOr("   ", "fallback"), "fallback");
  assert.equal(apiTextOr("\n\t ", "fallback"), "fallback");
});

test("a value that isn't text at all falls back rather than rendering", () => {
  // React refuses to render an object child; a number is not a sentence.
  assert.equal(apiTextOr({ text: "hi" }, "fallback"), "fallback");
  assert.equal(apiTextOr(42, "fallback"), "fallback");
  assert.equal(apiTextOr(["a"], "fallback"), "fallback");
});

// ── the routes and screens this rule exists for ───────────────────────

const ROOT = join(import.meta.dirname, "..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

test("the grader stands aside with no verdict and no words of its own", () => {
  // The sentence lives in ten dictionaries on the other side. A route that
  // writes its own is a route that writes it in one language. And the verdict
  // is `null` for the reason in tests/grade-verdict.test.ts: anything else here
  // is a grade nobody gave, and the screen spends grades.
  const grade = read("app/api/grade/route.ts");
  assert.match(grade, /return NextResponse\.json\(\{ verdict: null, feedback: "" \}\);/);
  assert.doesNotMatch(grade, /feedback: "[^"]+"/, "the route is writing prose again");
});

test("every model-written string a screen renders has a translated fallback", () => {
  // `?? ""` and `|| ""` both leave a blank on the screen, and `?? t(...)` keeps
  // an empty string. One helper so there is one rule rather than five spellings.
  for (const [file, field] of [
    ["app/pack/[id]/page.tsx", "feedback"],
    ["app/pack/[id]/page.tsx", "plan"],
    ["app/ai-tutor-chrome.tsx", "reply"],
    ["app/quiz/[id]/page.tsx", "explanation"],
    ["app/voice-tutor/page.tsx", "reply"],
  ] as const) {
    const src = read(file);
    assert.match(
      src,
      new RegExp(`apiTextOr\\(r\\.data\\.${field},`),
      `${file}: ${field} is rendered without a translated fallback`,
    );
  }
});

test("the grader's fallback is the sentence the screen already had in nine languages", () => {
  // Not a tenth translation of the same idea: pack.gradeFailed is what the
  // network-failure and error-response branches on that screen already use.
  // Only the key is named here. Whether the read reaches for it at all is a
  // question about what was graded, and tests/grade-says-one-thing.test.ts owns
  // that: a sentence about the grading may only be shown where there is no
  // grade, so this fallback is conditional and its condition belongs there.
  const pack = read("app/pack/[id]/page.tsx");
  assert.match(pack, /apiTextOr\(r\.data\.feedback,[^;]*t\("pack\.gradeFailed"\)/);
  assert.equal(
    (pack.match(/pack\.gradeFailed/g) ?? []).length,
    3,
    "all three grading failures should read the same key",
  );
});
