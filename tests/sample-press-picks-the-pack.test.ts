/**
 * The Generate press on /try and on /upload, run for real.
 *
 * tests/try-sample-free.test.ts proves the route answers the sample without
 * the model and reads the two pages' source for the branch that sends the
 * sample elsewhere. This file runs that branch: each page's own
 * `runGenerate`, lifted out of the page, with every name it reads supplied
 * here, and the page's own decisions (`sampleNotesLocale`, `samplePackLocale`,
 * `demoTooShort`, `openSamplePack`) left real.
 *
 *   - /try: the notes box still holds the English sample when a visitor on a
 *     Hindi page opens the topic field. A notes press is the sample and goes
 *     to the Hindi sample pack, with no request. A topic press is a topic, and
 *     reaches the model — `asked === null` is what tells the two apart, and
 *     without it the topic press would be swallowed as the sample.
 *   - /upload: every locale's sample opens that locale's own pack, whichever
 *     page it was pasted on, and the English sample on a locale's page opens
 *     that page's pack — the language the model would have answered in.
 *
 * Nothing leaves the process: the model and the database are the stubs below.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";

import { LOCALES, type Locale } from "../lib/i18n/config";
import { EN_SAMPLE_NOTES, sampleNotes } from "../lib/demo-packs/sample-notes";
import { SAMPLE_PACK_TITLES } from "../lib/demo-packs/titles";
import { sampleNotesLocale, samplePackLocale } from "../lib/sample-match";
import { demoCharsToGo, demoTooShort } from "../lib/demo-limits";
import { openSamplePack, samplePackHref } from "../lib/open-demo-pack";
import { src, block } from "./source-scan";
import { withoutComments } from "./strip-comments";

// A configured /api/try, so a press that gets through reaches the model stub.
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://supabase.fake.test";
process.env.SUPABASE_SERVICE_ROLE_KEY = "fake-service-role";
process.env.ANTHROPIC_API_KEY = "sk-fake-not-a-key";
delete process.env.ANON_COOKIE_SECRET;
delete process.env.ANON_TRY_COOKIE_SECRET;

const calls = { anthropic: 0, other: 0 };
const modelSaw: string[] = [];
const frame = (o: unknown) => `event: x\ndata: ${JSON.stringify(o)}\n\n`;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  if (url.host === "api.anthropic.com") {
    calls.anthropic++;
    modelSaw.push(String(init?.body ?? ""));
    const body = [
      frame({ type: "message_start", message: { model: "stub", usage: { input_tokens: 1 } } }),
      frame({ type: "content_block_delta", delta: { type: "text_delta", text: '{"t":"title","title":"Stub"}\n{"t":"card","question":"Q?","answer":"A."}\n' } }),
      frame({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } }),
      frame({ type: "message_stop" }),
    ].join("");
    return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
  }
  if (url.host === "supabase.fake.test") {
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

async function sampleText(locale: Locale): Promise<string> {
  return locale === "en" ? EN_SAMPLE_NOTES : ((await sampleNotes(locale)) as string);
}

/* ---------------------------------------------------------------- lifting */

/**
 * `async function runGenerate() { ... }` from `page`, as a function whose free
 * names are looked up in `given` first. A name `given` does not have and the
 * process's global scope does not either is a recorder — a setter, a ref, a
 * scroll helper — that notes the call and returns nothing.
 */
function lift(page: string) {
  const source = withoutComments(src(page));
  const at = source.indexOf("async function runGenerate()");
  assert.ok(at > 0, `${page} no longer has a runGenerate`);
  const fn = `(async function runGenerate() ${block(source, source.indexOf("{", at))})`;
  const js = ts
    .transpileModule(fn, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None, jsx: ts.JsxEmit.React } })
    .outputText.replace(/^\s*"use strict";/, "");
  const build = new Function("scope", `with (scope) { return ${js.trim().replace(/;$/, "")}; }`);
  return (given: Record<string, unknown>) => {
    const recorded: [string, unknown[]][] = [];
    const recorder = (name: string) => {
      const f = (...args: unknown[]) => { recorded.push([name, args]); };
      return f;
    };
    const made = new Map<string, unknown>();
    const scope = new Proxy({} as Record<string, unknown>, {
      has: (_, k) => typeof k === "string" && (k in given || !(k in globalThis)),
      get: (_, k) => {
        if (typeof k !== "string") return undefined;
        if (k in given) return given[k];
        if (!made.has(k)) made.set(k, recorder(k));
        return made.get(k);
      },
      set: (_, k, v) => { made.set(String(k), v); return true; },
    });
    const run = build(scope) as () => Promise<void>;
    return { run, recorded, called: (name: string) => recorded.filter(([n]) => n === name).map(([, a]) => a) };
  };
}

const tryPress = lift("app/try/page.tsx");
const uploadPress = lift("app/upload/page.tsx");

/** Stops a lifted press at the request, once the request has been answered. */
class Stop extends Error {}

/* ------------------------------------------------------------------- /try */

async function pressOnTry(opts: { page: Locale; box: string; topic?: string }) {
  const sent: { url: string; body: unknown }[] = [];
  const { POST } = await import("../app/api/try/route");
  const press = tryPress({
    notes: opts.box,
    notesRef: { current: { value: opts.box } },
    topicOpen: opts.topic !== undefined,
    topic: opts.topic ?? "",
    locale: opts.page,
    accountId: null,
    attempted: { current: false },
    revealed: { current: false },
    t: (key: string) => key,
    // The page logs the stop below as a failed run; that line is not news.
    console: { ...console, error: () => {} },
    demoTooShort, demoCharsToGo, sampleNotesLocale, samplePackLocale,
    // The page's request helper, answered by the route itself: the body the
    // press built is what the route reads, and the model stub counts what
    // got through. Then the press is stopped — how the page draws a stream is
    // not this file's business.
    fetchWithDeadline: async (url: string, init: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init.body)) });
      const res = await POST(new Request(`http://localhost${url}`, { method: init.method, headers: init.headers, body: init.body }));
      await res.text();
      throw new Stop();
    },
  });
  await press.run().catch((e) => { if (!(e instanceof Stop)) throw e; });
  return { sent, runSample: press.called("runSample") };
}

test("/try: the English sample pressed on a Hindi page opens the Hindi sample pack and asks nobody", async () => {
  const before = calls.anthropic;
  const { sent, runSample } = await pressOnTry({ page: "hi", box: EN_SAMPLE_NOTES });
  assert.deepEqual(runSample, [["hi"]], "the sample was not shown, or not in the page's language");
  assert.deepEqual(sent, [], "the sample was sent to /api/try");
  assert.equal(calls.anthropic - before, 0);
  assert.equal(calls.other, 0);
});

test("/try: a topic pressed with the sample still in the box is a topic, and reaches the model", async () => {
  const before = calls.anthropic;
  const { sent, runSample } = await pressOnTry({ page: "hi", box: EN_SAMPLE_NOTES, topic: "  The French Revolution " });
  assert.deepEqual(runSample, [], "the topic press was taken for the sample notes still in the box");
  assert.deepEqual(sent, [{ url: "/api/try", body: { topic: "The French Revolution", language: "hi" } }]);
  assert.equal(calls.anthropic - before, 1, "the topic did not reach the model");
  assert.match(modelSaw.at(-1) ?? "", /TOPIC:\\nThe French Revolution/, "the model was not asked about the topic");
  assert.equal(calls.other, 0);
});

test("/try: a topic press never sends the notes in the box, and a notes press never sends a topic", async () => {
  const own = "Mitochondria make ATP by oxidative phosphorylation across the inner membrane. ".repeat(3);
  const notes = await pressOnTry({ page: "fr", box: own });
  assert.deepEqual(notes.sent.map((s) => s.body), [{ notes: own, language: "fr" }]);
  const topic = await pressOnTry({ page: "fr", box: own, topic: "Cell respiration" });
  assert.deepEqual(topic.sent.map((s) => s.body), [{ topic: "Cell respiration", language: "fr" }]);
});

/* ----------------------------------------------------------------- /upload */

type Row = { id: number; user_id: string; title: string };

/** Just enough of supabase-js for the press up to the sample: a session and a `packs` table. */
function fakeSupabase(uid: string) {
  const rows: Row[] = [];
  let nextId = 900;
  return {
    rows,
    client: {
      auth: { getSession: async () => ({ data: { session: { user: { id: uid, email: "s@example.com" } } }, error: null }) },
      from(table: string) {
        assert.equal(table, "packs");
        const filters: ((r: Row) => boolean)[] = [];
        let inserted: Row | null = null;
        const q = {
          select() { return q; },
          eq(col: keyof Row, v: unknown) { filters.push((r) => r[col] === v); return q; },
          in(col: keyof Row, vs: unknown[]) { filters.push((r) => vs.includes(r[col])); return q; },
          order() { return q; },
          limit() { return q; },
          insert(row: Omit<Row, "id">) { inserted = { ...row, id: nextId++ }; rows.push(inserted); return q; },
          single() { return Promise.resolve({ data: inserted ? { id: inserted.id } : null, error: null }); },
          then(resolve: (v: unknown) => void) {
            resolve({ data: rows.filter((r) => filters.every((f) => f(r))).reverse().map((r) => ({ id: r.id })), error: null });
          },
        };
        return q;
      },
    },
  };
}

async function pressOnUpload(page: Locale, box: string) {
  const db = fakeSupabase("u1");
  const pushed: string[] = [];
  const press = uploadPress({
    notes: box, mode: "text", topicOpen: false, topic: "", locale: page, userId: "u1",
    topicStarted: { current: false },
    t: (key: string) => key,
    supabase: db.client,
    sampleNotesLocale, samplePackLocale, openSamplePack, samplePackHref,
    router: { push: (href: string) => { pushed.push(href); } },
    // Past the sample branch is the meter; a sample that gets there was missed.
    readAllowance: async () => { throw new Stop(); },
  });
  let metered = false;
  await press.run().catch((e) => { if (e instanceof Stop) metered = true; else throw e; });
  return { rows: db.rows, pushed, metered, errors: press.called("setError").filter(([e]) => e !== null) };
}

test("/upload: each locale's sample opens that locale's own pack, on its own page and on an English one", async () => {
  for (const locale of LOCALES) {
    const text = await sampleText(locale);
    for (const page of [locale, "en"] as Locale[]) {
      const label = `${locale} sample on a ${page} page`;
      const got = await pressOnUpload(page, text);
      assert.equal(got.metered, false, `${label}: went on to the meter and /api/generate`);
      assert.deepEqual(got.errors, [], `${label}: ${JSON.stringify(got.errors)}`);
      assert.deepEqual(got.rows.map((r) => r.title), [SAMPLE_PACK_TITLES[locale]], `${label}: opened the wrong pack`);
      assert.deepEqual(got.pushed, [samplePackHref(got.rows[0].id)]);
    }
  }
});

test("/upload: the English sample on a locale's page opens that page's pack", async () => {
  for (const page of LOCALES) {
    const got = await pressOnUpload(page, EN_SAMPLE_NOTES);
    assert.equal(got.metered, false, `${page}: went on to the meter`);
    assert.deepEqual(got.rows.map((r) => r.title), [SAMPLE_PACK_TITLES[page]], `en sample on a ${page} page`);
  }
});

test("/upload: notes that are not the sample go on to the meter", async () => {
  const got = await pressOnUpload("ko", "Mitochondria make ATP by oxidative phosphorylation across the inner membrane.");
  assert.equal(got.metered, true);
  assert.deepEqual(got.rows, []);
});
