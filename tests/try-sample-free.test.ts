/**
 * The sample notes cost nothing wherever they are pressed.
 *
 * Most of the packs new accounts made were the sample pack, and every one that
 * did not come from /try's own "Use sample notes" button was a full Anthropic
 * run of four paragraphs we wrote: the sample pasted with a phone's line
 * breaks, pasted from another locale's page, sent by a bundle older than the
 * page's matcher, or pasted into /upload by a signed-in student. The pack for
 * those paragraphs already exists in lib/demo-packs. So:
 *
 *   - /api/try answers the sample, in any locale and however it was spaced,
 *     from that pack — no model call, and no demo claimed, so the visitor's
 *     one demo is still theirs for their own notes. One word changed and it is
 *     their notes, and the model runs as it always did.
 *   - /upload opens the sample pack (the one the account already holds, if it
 *     holds one) instead of calling /api/generate.
 *
 * The route is called in-process with every outbound request answered by a
 * stub below; nothing leaves the process.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { LOCALES, type Locale } from "../lib/i18n/config";
import { EN_SAMPLE_NOTES, sampleNotes } from "../lib/demo-packs/sample-notes";
import { SAMPLE_PACK_TITLES } from "../lib/demo-packs/titles";
import { demoPack } from "../lib/demo-pack";
import { createJsonObjectStream } from "../lib/jsonl-stream";
import { coerceCard, coerceTitle, type Flashcard } from "../lib/pack-shape";
import { samplePackLocale } from "../lib/sample-match";
import { insertDemoPack, openSamplePack, samplePackHref } from "../lib/open-demo-pack";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

// A configured route, so that the paths which do spend would reach the cap and
// the model — both of which are the stub below. Set before the route loads.
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://supabase.fake.test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "fake-service-role";
process.env.ANTHROPIC_API_KEY = "sk-fake-not-a-key";
delete process.env.ANON_COOKIE_SECRET;
delete process.env.ANON_TRY_COOKIE_SECRET;

const calls = { anthropic: 0, supabase: 0, supabaseWrites: 0, other: 0 };
const frame = (o: unknown) => `event: x\ndata: ${JSON.stringify(o)}\n\n`;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  if (url.host === "api.anthropic.com") {
    calls.anthropic++;
    const body = [
      frame({ type: "message_start", message: { model: "stub", usage: { input_tokens: 1 } } }),
      frame({ type: "content_block_delta", delta: { type: "text_delta", text: '{"t":"title","title":"Stub"}\n{"t":"card","question":"Q?","answer":"A."}\n' } }),
      frame({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } }),
      frame({ type: "message_stop" }),
    ].join("");
    return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
  }
  if (url.host === "supabase.fake.test") {
    calls.supabase++;
    if (method !== "GET" && method !== "HEAD") calls.supabaseWrites++;
    if (method === "POST") return new Response(JSON.stringify([{ id: 1 }]), { status: 201, headers: { "content-type": "application/json" } });
    if (method === "DELETE" || method === "PATCH") return new Response("[]", { status: 200, headers: { "content-type": "application/json" } });
    return new Response(null, { status: 200, headers: { "content-range": "0-0/1" } });
  }
  calls.other++;
  throw new Error(`test: blocked request to ${url.host}`);
}) as typeof fetch;
test.after(() => {
  globalThis.fetch = realFetch;
});

type Post = (req: Request) => Promise<Response>;
let routePost: Post | null = null;
async function route(): Promise<Post> {
  // Loaded on first use, after the env above is in place.
  routePost ??= (await import("../app/api/try/route")).POST as Post;
  return routePost;
}

async function sampleText(locale: Locale): Promise<string> {
  return locale === "en" ? EN_SAMPLE_NOTES : ((await sampleNotes(locale)) as string);
}

async function post(notes: string, language: string): Promise<Response> {
  return (await route())(new Request("http://localhost/api/try", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ notes, language }),
  }));
}

/** What app/try/page.tsx makes of a body: its stream parser and its coercions. */
function asTheClientReadsIt(body: string): { title: string; cards: Flashcard[] } {
  let title = "";
  const cards: Flashcard[] = [];
  const stream = createJsonObjectStream((parsed: unknown) => {
    const obj = parsed as { t?: unknown; title?: unknown };
    if (obj?.t === "title") title = coerceTitle(obj.title, "");
    else if (obj?.t === "card") {
      const card = coerceCard(obj);
      if (card) cards.push(card);
    }
  });
  stream.push(body);
  stream.flush();
  return { title, cards };
}

test("the sample, in every locale and however it was spaced, is answered without the model or the cap", async () => {
  for (const locale of LOCALES) {
    const text = await sampleText(locale);
    const ways: Record<string, string> = {
      exact: text,
      crlf: text.replace(/\n/g, "\r\n"),
      "extra spaces": `  ${text.replace(/ /g, "  ")}\n\n`,
    };
    for (const page of ["en", locale] as Locale[]) {
      for (const [way, notes] of Object.entries(ways)) {
        const before = { ...calls };
        const res = await post(notes, page);
        const label = `${locale} sample (${way}) on a ${page} page`;
        assert.equal(res.status, 200, `${label}: ${res.status}`);
        assert.equal(res.headers.get("set-cookie"), null, `${label}: a cap cookie was minted for a demo that spent nothing`);
        const body = await res.text();
        assert.equal(calls.anthropic - before.anthropic, 0, `${label}: the model was called`);
        assert.equal(calls.supabase - before.supabase, 0, `${label}: the demo cap was read or written`);
        assert.equal(calls.other, 0);

        const got = asTheClientReadsIt(body);
        const pack = await demoPack(samplePackLocale(locale, page));
        assert.equal(got.title, pack.title, `${label}: the wrong pack, or no title`);
        assert.deepEqual(got.cards, pack.flashcards.slice(0, 6), `${label}: not the pack's first six cards`);
      }
    }
  }
});

test("one word changed is the visitor's own notes, and they get a real run", async () => {
  for (const locale of ["en", "fr", "ko", "si"] as Locale[]) {
    const edited = (await sampleText(locale)).replace(/\p{L}{3,}/u, "banana");
    const before = { ...calls };
    const res = await post(edited, locale);
    await res.text();
    assert.equal(res.status, 200, `${locale}: ${res.status}`);
    assert.equal(calls.anthropic - before.anthropic, 1, `${locale}: an edited sample was not sent to the model`);
    assert.ok(calls.supabaseWrites - before.supabaseWrites >= 1, `${locale}: an edited sample did not claim a demo`);
  }
});

// ── /upload ────────────────────────────────────────────────────────────────

type Row = { id: number; user_id: string; title: string };

/**
 * Just enough of supabase-js for lib/open-demo-pack: a `packs` table held in
 * memory, filtered by `eq`/`in`, newest first, and an insert that returns the
 * new id through `.select("id").single()`.
 */
function fakeDb(rows: Row[], opts: { failLook?: boolean } = {}) {
  const log: string[] = [];
  let nextId = 5000 + rows.length;
  const db = {
    from(table: string) {
      assert.equal(table, "packs");
      const filters: ((r: Row) => boolean)[] = [];
      let limit = Infinity;
      let inserted: Row | null = null;
      const q = {
        select() { return q; },
        eq(col: keyof Row, v: unknown) { filters.push((r) => r[col] === v); return q; },
        in(col: keyof Row, vs: unknown[]) { filters.push((r) => vs.includes(r[col])); return q; },
        order() { return q; },
        limit(n: number) { limit = n; return q; },
        insert(row: Omit<Row, "id">) {
          log.push("insert");
          inserted = { ...row, id: nextId++ };
          rows.push(inserted);
          return q;
        },
        single() {
          return Promise.resolve({ data: inserted ? { id: inserted.id } : null, error: null });
        },
        then(resolve: (v: unknown) => void) {
          log.push("look");
          if (opts.failLook) return resolve({ data: null, error: { code: "PGRST000", message: "down" } });
          const hit = rows.filter((r) => filters.every((f) => f(r))).reverse().slice(0, limit);
          resolve({ data: hit.map((r) => ({ id: r.id })), error: null });
        },
      };
      return q;
    },
  };
  return { db: db as never, rows, log };
}

test("/upload's sample press adds one sample pack, and the next press opens it again", async () => {
  const { db, rows, log } = fakeDb([{ id: 1, user_id: "u1", title: "My own biology" }]);
  const first = await openSamplePack(db, "u1", "hi");
  assert.equal(typeof first, "number");
  assert.equal(log.filter((x) => x === "insert").length, 1);
  const row = rows.find((r) => r.id === first)!;
  assert.equal(row.user_id, "u1");
  assert.equal(row.title, SAMPLE_PACK_TITLES.hi, "the row is not titled as the sample, so the meter would count it");

  const second = await openSamplePack(db, "u1", "en");
  assert.equal(second, first, "a second press did not open the sample the account already holds");
  assert.equal(log.filter((x) => x === "insert").length, 1, "a second press wrote a second copy");
});

test("another account's sample is not this account's", async () => {
  const { db, log } = fakeDb([{ id: 7, user_id: "someone-else", title: SAMPLE_PACK_TITLES.en }]);
  const id = await openSamplePack(db, "u1", "en");
  assert.notEqual(id, 7);
  assert.equal(log.filter((x) => x === "insert").length, 1);
});

test("a look that fails still opens a pack", async () => {
  const { db, log } = fakeDb([], { failLook: true });
  const original = console.error;
  console.error = () => {};
  try {
    assert.equal(typeof (await openSamplePack(db, "u1", "en")), "number");
  } finally {
    console.error = original;
  }
  assert.equal(log.filter((x) => x === "insert").length, 1);
});

test("one insert behind both sample buttons", () => {
  const offer = withoutComments(src("components/DemoPackOffer.tsx"));
  assert.match(offer, /insertDemoPack\(supabase, userId, pack\)/, "DemoPackOffer writes the sample some other way");
  assert.doesNotMatch(offer, /from\("packs"\)/, "DemoPackOffer has its own insert again");
  assert.equal(typeof insertDemoPack, "function");
  // Opened in its cards (?study=1), and marked as ours (?sample=1) — the same
  // address the offer pushes, spelled once for /upload.
  assert.equal(samplePackHref(42), "/pack/42?study=1&sample=1");
});

test("/upload opens the sample before the meter and before /api/generate", () => {
  const page = withoutComments(src("app/upload/page.tsx"));
  const body = page.slice(page.indexOf("async function runGenerate()"));
  const check = body.indexOf("sampleNotesLocale(notes)");
  const open = body.indexOf("openSamplePack(supabase, uid,");
  const meter = body.indexOf("readAllowance(");
  const generate = body.indexOf('"/api/generate"');
  assert.ok(check > 0, "runGenerate no longer asks whether the notes are the sample");
  assert.ok(open > check, "runGenerate does not open the sample pack when they are");
  assert.ok(open < meter, "the sample is metered: a free account at its cap is refused a pack that costs nothing");
  assert.ok(open < generate, "the sample reaches /api/generate");
  const branch = body.slice(body.lastIndexOf("const pastedSample", check), meter);
  assert.match(branch, /!fromTopic && mode === "text"/, "a topic press or a file could be taken for the sample");
  assert.match(branch, /const pastedSample = !fromTopic && mode === "text" && uid \? sampleNotesLocale\(notes\) : null;\s*if \(uid && pastedSample !== null\) \{\s*const sampleId = await openSamplePack\(/, "the sample check does not decide whether the pack is opened");
  assert.match(branch, /router\.push\(samplePackHref\(sampleId\)\)/, "the sample does not open in its cards, marked as the sample");
  assert.match(branch, /return;\s*\}/, "the sample press goes on to generate after opening the pack");
  assert.doesNotMatch(page, /stydra-sample-notes/, "the dead onboarding handoff is back");
});

test("/try decides the sample with the shared matcher", () => {
  const page = withoutComments(src("app/try/page.tsx"));
  assert.doesNotMatch(page, /isSampleNotes/, "the page's own exact-trim comparison is back");
  assert.match(page, /sampleNotesLocale\(typed\)/, "the press does not ask the matcher");
  assert.match(page, /runSample\(samplePackLocale\(pastedLocale, locale\)\)/, "a pasted sample is not shown in the language the model would have used");
  assert.match(page, /sampleNotesLocale\(notes\) !== null\) return;/, "the sample is carried into signup as the visitor's own notes");
});
