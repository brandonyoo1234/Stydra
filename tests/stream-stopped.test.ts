/**
 * A pack whose provider went away partway is not a finished pack.
 *
 * Anthropic answers a streaming request 200 and then writes events. If it runs
 * out of capacity after that it says so the only way it still can, with an
 * `error` event (`overloaded_error`) where the rest of the answer should be,
 * and closes. A dropped socket or a stall ends the same way minus the event.
 * The relay never throws — the status is long gone — so all three used to come
 * out of it looking exactly like a model that had finished: whatever arrived,
 * and a stream that closed. /upload saved the half as the whole and never
 * offered the rest; /notes did the same and cleared the draft the rest was in.
 *
 * `message_stop` is the provider's last frame on an answer it finished, and a
 * `max_tokens` stop still sends it. So the relay reports whether it saw one,
 * the route says so in-band with lib/pack-stream's STOPPED_LINE when it didn't,
 * and both screens send that line down the path a connection that threw takes.
 * These are the three hops, each held on its own, because a break in any one
 * of them is silent in the way the bug was.
 *
 * The demo had the same gap, on the page every paid click lands on: /api/try
 * read the relay's answer for billing and never asked whether the model had
 * finished, so four cards arrived on /try as the whole demo and latched it
 * spent. The route says so with the same line now, /try takes it down its
 * own dropped-stream path, and the route releases the demo that path invites
 * the visitor to try again with.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { POST } from "../app/api/generate/route";
import { createJsonObjectStream } from "../lib/jsonl-stream";
import { STOPPED_LINE, STOPPED_T, TRUNCATED_LINE, TRUNCATED_T, isKeptItem } from "../lib/pack-stream";
import { relayTextDeltas } from "../lib/sse-relay";
import { block, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const TITLE = '{"t":"title","title":"Photosynthesis"}';
const CARD = '{"t":"card","question":"Q1","answer":"A1"}';

/** One Anthropic SSE frame. */
const frame = (obj: unknown) => `event: x\ndata: ${JSON.stringify(obj)}\n\n`;
const delta = (text: string) => frame({ type: "content_block_delta", delta: { type: "text_delta", text } });
const START = frame({ type: "message_start", message: { model: "claude-sonnet-5-20260801", usage: { input_tokens: 900 } } });
const END_TURN = frame({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 40 } });
const CEILING = frame({ type: "message_delta", delta: { stop_reason: "max_tokens" }, usage: { output_tokens: 8000 } });
const STOP = frame({ type: "message_stop" });
/** What Anthropic sends in place of the rest of the answer when it is out of capacity. */
const OVERLOADED = frame({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } });

/**
 * A reader over `chunks`. `boom` makes the read after the last one throw,
 * which is the socket going rather than the provider saying anything.
 */
function readerOf(chunks: string[], boom = false): ReadableStreamDefaultReader<Uint8Array> {
  const encoder = new TextEncoder();
  let i = 0;
  return {
    async read() {
      if (i < chunks.length) return { done: false, value: encoder.encode(chunks[i++]) };
      if (boom) throw new Error("upstream died");
      return { done: true, value: undefined };
    },
  } as unknown as ReadableStreamDefaultReader<Uint8Array>;
}

async function relay(chunks: string[], boom = false) {
  const out: string[] = [];
  const result = await relayTextDeltas(readerOf(chunks, boom), (t) => out.push(t), isKeptItem);
  return { ...result, text: out.join("") };
}

// ── The relay says whether the model finished ───────────────────────────────

test("an answer the model finished is finished", async () => {
  const r = await relay([START, delta(`${TITLE}\n${CARD}\n`), END_TURN, STOP]);
  assert.equal(r.finished, true);
  assert.equal(r.upstreamError, null);
  assert.equal(r.ceiling, false);
});

test("a stream that just ends, with no message_stop, is not finished", async () => {
  // The whole defect in one fixture: cards arrived, the stream closed cleanly,
  // and nothing about it was different from a pack that was done.
  const r = await relay([START, delta(`${TITLE}\n${CARD}\n`)]);
  assert.equal(r.kept, true, "the cards that did arrive still count");
  assert.equal(r.finished, false);
  assert.equal(r.upstreamError, null, "no error event arrived, so none is named");
});

test("an error event after the 200 is not finished, and is named", async () => {
  const r = await relay([START, delta(`${TITLE}\n${CARD}\n`), OVERLOADED]);
  assert.equal(r.finished, false);
  assert.equal(r.upstreamError, "overloaded_error");
  assert.equal(r.kept, true);
  assert.equal(r.text, `${TITLE}\n${CARD}\n`, "the error frame leaked into the student's stream");
});

test("only the error's type is taken, never its sentence", async () => {
  // The message beside it is the provider talking about our account. It goes
  // to nobody, the operator's log included, so it can't be reached from here.
  const r = await relay([
    delta(CARD),
    frame({ type: "error", error: { type: "api_error", message: "Your credit balance is too low" } }),
  ]);
  assert.equal(r.upstreamError, "api_error");
  // An error frame that forgot its type is still an error frame.
  const bare = await relay([delta(CARD), frame({ type: "error" })]);
  assert.equal(bare.upstreamError, "error");
  assert.equal(bare.finished, false);
});

test("a read that throws is not finished", async () => {
  const r = await relay([START, delta(`${TITLE}\n${CARD}\n`)], true);
  assert.equal(r.finished, false);
  assert.equal(r.kept, true);
});

test("a ceiling hit is the model finishing short, not the provider going away", async () => {
  // `max_tokens` still ends in `message_stop`, so the two notices can never
  // both be owed: a pack is either cut off by its budget or by its provider.
  const r = await relay([START, delta(`${TITLE}\n${CARD}\n{"t":"card","que`), CEILING, STOP]);
  assert.deepEqual({ ceiling: r.ceiling, finished: r.finished }, { ceiling: true, finished: true });
});

// ── The line is the route talking ───────────────────────────────────────────

test("the stop notice is not a pack and is not billed as one", () => {
  // Written after the relay has decided, but if it were ever counted, a
  // title-then-overloaded stream would bill itself for its own apology.
  assert.equal(isKeptItem({ t: STOPPED_T }), false);
  let seen = false;
  const scan = createJsonObjectStream((o) => {
    if (isKeptItem(o)) seen = true;
  });
  scan.push(TITLE + STOPPED_LINE);
  scan.flush();
  assert.equal(seen, false);
});

test("the stop notice and the ceiling notice are different words", () => {
  // Each screen answers them differently — one says "shorter than it should
  // be" under a pack it keeps, the other offers the rest again — so a shared
  // word would give one of them the other's answer.
  assert.notEqual(STOPPED_T, TRUNCATED_T);
});

// ── The route says so, and only when there is someone to tell ──────────────

const ROUTE = withoutComments(src("app/api/generate/route.ts"));

test("the route says a stream stopped when the relay says it didn't finish", () => {
  const relayed = /const \{([^}]*)\} = await relayTextDeltas/.exec(ROUTE);
  assert.ok(relayed, "the route stopped reading the relay's answer by name");
  const fields = relayed[1].split(",").map((s) => s.trim());
  assert.ok(fields.includes("finished"), "the route no longer asks the relay whether the model finished");

  // The notice, and the condition it is under. An `else` of the ceiling
  // branch, because a ceiling hit ends in message_stop anyway and the two
  // notices are never both true.
  const notice = /\} else if \(([^{]*)\) \{([^}]*)encoder\.encode\(STOPPED_LINE\)/.exec(ROUTE);
  assert.ok(notice, "nothing writes STOPPED_LINE — a pack whose provider went away is saved as finished again");
  const cond = notice[1];
  assert.match(cond, /!finished\b/, "the stop notice is sent on something other than the relay's answer");
  // Not when the student left. `request.signal` is what cut the provider off
  // then, the reader is gone, and every closed tab would log as an outage.
  assert.match(cond, /!request\.signal\.aborted\b/, "a closed tab is now reported as the provider failing");
  // Nor when our own write threw. The relay hangs up on the provider itself
  // then, so `finished` is false for a student who simply left — the runtime
  // need not have aborted the signal yet, or at all. Set by the failed enqueue
  // and rethrown, because the rethrow is what stops the relay paying on.
  assert.match(cond, /!lost\b/, "a student who closes the tab mid-pack is now logged as the provider failing");
  assert.match(
    ROUTE,
    /catch \(error\) \{\s*lost = true;\s*throw error;/,
    "the route's record of its own write throwing is set by something other than a failed enqueue, or no longer stops the relay",
  );

  const ifCeiling = ROUTE.lastIndexOf("if (ceiling) {", notice.index);
  assert.ok(ifCeiling > 0, "the stop notice stopped being the other branch of the ceiling notice");
  assert.ok(
    !ROUTE.slice(ifCeiling, notice.index).includes("if (", "if (ceiling) {".length),
    "something now sits between the ceiling notice and the stop notice",
  );

  // Logged, by the type the relay read — the one line that tells an overload
  // from a stall in the runtime logs, since the student sees the same thing.
  assert.match(notice[2], /console\.error\([^;]*\bupstreamError\b/, "the stop is no longer logged with what the provider said");
});

test("the stop notice is written after the relay and before the stream closes", () => {
  const at = ROUTE.indexOf("encoder.encode(STOPPED_LINE)");
  assert.ok(ROUTE.indexOf("await relayTextDeltas") < at, "the route's own notice can reach the counter that decides");
  assert.ok(at < ROUTE.indexOf("controller.close()"), "the notice is enqueued after the stream is closed, where it throws");
});

// ── Both screens take it down the path a dropped connection takes ──────────

/** A screen's generate function, comments out, braces balanced. */
function generate(rel: string, name: string): string {
  const page = withoutComments(src(rel));
  const at = page.indexOf(`async function ${name}(`);
  assert.ok(at > 0, `${rel}: ${name} moved`);
  return block(page, page.indexOf("{", at));
}

/**
 * Where each screen saves a pack it believes is whole — the thing a stopped
 * stream must never reach — what its catch does with a pack that isn't, and
 * how it refuses a stream that carried nothing at all.
 *
 * /try saves nothing; what it does with a pack it believes is whole is latch
 * the one demo as spent, and what its catch does is say "please try again in a
 * moment" under the cards that arrived.
 */
const UNKEPT = 'throw new UserFacingError(t("upload.errEmpty"))';
const SCREENS = [
  { rel: "app/upload/page.tsx", fn: "runGenerate", save: ".insert(", caught: "setGenFailed(true)", empty: UNKEPT },
  { rel: "app/notes/page.tsx", fn: "runGenerateFromTranscript", save: "savePack(data)", caught: "setCutOff(true)", empty: UNKEPT },
  {
    rel: "app/try/page.tsx",
    fn: "runGenerate",
    save: "markDemoSpent()",
    caught: 'userMessage(err, t("growth.try.failed"))',
    empty: 'throw new Error("stream carried no usable card")',
  },
];

for (const { rel, fn, save, caught, empty: unkept } of SCREENS) {
  const body = generate(rel, fn);

  test(`${rel} notes the stop notice when it lands`, () => {
    const branch = /obj\.t === STOPPED_T\)?\s*\{([^}]*)\}/.exec(body);
    assert.ok(branch, `${rel} has no branch for STOPPED_T — the notice is parsed and silently skipped`);
    assert.match(branch[1], /\bacc\.stopped = true\b/, `${rel} reads the stop notice and does nothing with it`);
  });

  test(`${rel} sends a stopped pack down the dropped-connection path, not the finished one`, () => {
    const flushed = body.indexOf("items.flush()");
    assert.ok(flushed > 0, `${rel} stopped flushing its stream`);
    const after = body.slice(flushed);

    const check = /if \(acc\.stopped\) throw new (\w+)\(/.exec(after);
    assert.ok(check, `${rel} no longer turns a stopped stream into a failure — half a pack is saved as whole`);
    // A plain Error on purpose. The catch shows a UserFacingError's own words
    // and anything else as the sentence a dropped socket gets, and this is a
    // dropped socket by another name: no new copy, and nothing to drift.
    assert.equal(check[1], "Error", `${rel} gives a stopped stream words of its own`);

    // After the empty check, so a provider that died before the first card
    // is still refunded and still told as "nothing came back".
    const empty = after.indexOf(unkept);
    assert.ok(empty > 0, `${rel} stopped refusing an empty pack`);
    assert.ok(empty < check.index, `${rel} checks for a stop before it checks for nothing at all — an empty stop is no longer told as one`);

    // Before anything that treats the pack as whole.
    const saved = after.indexOf(save);
    assert.ok(saved > 0, `${rel}: ${save} moved`);
    assert.ok(check.index < saved, `${rel} saves a stopped pack as a finished one before it checks`);

    // And inside the try, where the throw reaches the catch that keeps what
    // arrived and offers the rest.
    const catchAt = after.indexOf("} catch (err) {");
    assert.ok(catchAt > check.index, `${rel} checks for a stop outside the try, where nothing catches it`);
    const handler = block(after, after.indexOf("{", catchAt + 2));
    assert.ok(handler.includes(caught), `${rel}'s catch stopped keeping a pack that was cut off`);
  });
}

test("/try leaves a stopped demo unspent, as the route left it", () => {
  // The catch is where a stopped demo lands, and the route released the demo
  // when it sent the line. A latch written there would retire the button on
  // the next visit for a demo the visitor still has — the retry this whole
  // path exists to offer, taken back by the page that offered it.
  const body = generate("app/try/page.tsx", "runGenerate");
  const catchAt = body.lastIndexOf("} catch (err) {");
  assert.ok(catchAt > 0, "/try's generate lost its catch");
  const handler = block(body, body.indexOf("{", catchAt + 2));
  assert.ok(!handler.includes("markDemoSpent("), "/try latches a demo as spent in the catch the route released it for");
});

// ── The demo says so, and gives back the demo it tells to try again ────────

const DEMO_ROUTE = withoutComments(src("app/api/try/route.ts"));

/** The `{…}` body of the demo's `if (stopped)`. */
function stoppedBlock(): string {
  const at = DEMO_ROUTE.indexOf("if (stopped) {");
  assert.ok(at > 0, "/api/try no longer acts on a stream that stopped — four cards read as the whole demo again");
  return block(DEMO_ROUTE, DEMO_ROUTE.indexOf("{", at));
}

test("the demo says a stream stopped when the relay says it didn't finish", () => {
  const relayed = /const \{([^}]*)\} = await relayTextDeltas/.exec(DEMO_ROUTE);
  assert.ok(relayed, "the demo stopped reading the relay's answer by name");
  const fields = relayed[1].split(",").map((s) => s.trim());
  assert.ok(fields.includes("finished"), "the demo no longer asks the relay whether the model finished");

  const decided = /const stopped = ([^;]*);/.exec(DEMO_ROUTE);
  assert.ok(decided, "the demo no longer decides whether its provider stopped");
  // A conjunction and nothing else: every term narrows it, so none of them
  // can widen it into something a visitor could reach on their own.
  assert.doesNotMatch(decided[1], /\|\|/, "the demo's stop has a second way in");
  const terms = decided[1].split("&&").map((s) => s.trim());
  assert.ok(terms.includes("!finished"), "the stop is decided on something other than the relay's answer");
  // Not when the visitor left, and this is the term with money on it. The
  // abort is what cut the provider off when they closed the tab, and a stop
  // that counted it would release the demo for anyone who reads five cards and
  // hangs up — as many times as they like.
  assert.ok(
    terms.includes("!request.signal.aborted"),
    "a visitor who closes the tab mid-demo now reads as the provider failing, and gets the demo back",
  );
  // Nor when our own write threw. That demo is released on its own term, and
  // logging it as an outage would bury the stops that are the provider's.
  assert.ok(terms.includes("!lost"), "a visitor going is now logged as the provider failing");

  const said = stoppedBlock();
  assert.ok(said.includes("encoder.encode(STOPPED_LINE)"), "nothing writes STOPPED_LINE on /try — a stopped demo reads as finished again");
  // Logged by the type the relay read, the one line that tells an overload
  // from a stall when the visitor sees the same thing either way.
  assert.match(said, /console\.error\([^;]*\bupstreamError\b/, "the demo's stop is no longer logged with what the provider said");
});

test("the demo's stop notice can't cost the visitor the release", () => {
  const at = DEMO_ROUTE.indexOf("encoder.encode(STOPPED_LINE)");
  assert.ok(DEMO_ROUTE.indexOf("await relayTextDeltas") < at, "the route's own notice can reach the counter that decides");
  assert.ok(at < DEMO_ROUTE.indexOf("controller.close()"), "the notice is enqueued after the stream is closed, where it throws");

  // Guarded. The visitor can go between the relay's last write and this one,
  // and an enqueue that throws out of `start` skips everything under it — the
  // release included — leaving the demo spent on the stream that stopped.
  const said = stoppedBlock();
  const tried = said.indexOf("try {");
  assert.ok(tried >= 0, "the stop notice is enqueued bare, where a closed tab can throw past the release");
  const opened = said.indexOf("{", tried);
  const guarded = block(said, opened);
  assert.ok(guarded.includes("encoder.encode(STOPPED_LINE)"), "the stop notice sits outside the try that guards it");
  assert.match(said.slice(opened + guarded.length), /^\s*catch\b/, "the try around the stop notice lost its catch");
});

test("the demo gives back the demo it tells to try again", () => {
  // The page answers a stopped stream with "please try again in a moment",
  // and without this the retry is refused as "you've already used your free
  // demo pack" — a paid click told a lie about a pack it saw half of.
  const release = /if \(([^)]*)\) await releaseDemo/.exec(DEMO_ROUTE);
  assert.ok(release, "the demo stopped releasing anything");
  const terms = release[1].split("||").map((s) => s.trim());
  assert.ok(terms.includes("stopped"), "a demo whose provider stopped stays spent, and the retry /try offers is refused");
  // Released, not refunded: the tokens were spent, and the row is also both
  // spend ceilings. A stop is no more ours to delete than an empty stream is.
  assert.doesNotMatch(DEMO_ROUTE, /\bstopped\b[^;]*await refundDemo/, "a stopped demo deletes its row — both spend ceilings, gone");
});

// ── A student who leaves before the notice still gets the pack back ────────

/**
 * Each notice is the route's last write, and it was the one thing in `start`
 * that could throw. `enqueue` on a stream the browser has cancelled throws, and
 * a throw out of `start` skips everything under it — the void included. So a
 * student who closed the tab after the title and before the notice was charged
 * one of three monthly packs for a stream that carried nothing. /api/try had
 * already guarded its own copy; this route had not.
 *
 * Run against the real handler, a stub Supabase and a stub Anthropic whose
 * answer waits at a gate: the test reads what arrived, cancels, and only then
 * lets the provider finish, so the notice is written into a stream that is
 * already gone. "Voided" is a count of PATCHes on api_usage.
 */
const STUDENT = "66666666-6666-4666-8666-666666666666";

/** What the provider sends before the gate, and after it. */
let head: string[] = [];
let tail: string[] = [];
let openGate: () => void = () => {};
let voids = 0;
let refunds = 0;
/** Times the route hung up on the provider's body, and what it logged as an error. */
let hungUp = 0;
let errors: string[] = [];
let server: Server;
const realFetch = globalThis.fetch;

async function until(done: () => boolean, ms: number): Promise<void> {
  const by = Date.now() + ms;
  while (!done() && Date.now() < by) await new Promise((r) => setTimeout(r, 5));
}

/** The provider's streamed answer: `head`, then nothing until the gate opens, then `tail`. */
function answer(): Response {
  const encoder = new TextEncoder();
  const gate = new Promise<void>((resolve) => {
    openGate = resolve;
  });
  const body = new ReadableStream<Uint8Array>({
    async start(c) {
      for (const f of head) c.enqueue(encoder.encode(f));
      await gate;
      for (const f of tail) c.enqueue(encoder.encode(f));
      c.close();
    },
    cancel() {
      hungUp++;
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

before(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? "";
    const method = req.method ?? "GET";
    const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      res.writeHead(status, { "Content-Type": "application/json", ...headers });
      res.end(JSON.stringify(body));
    };
    req.resume();

    if (url.startsWith("/auth/v1/user")) {
      return json(200, { id: STUDENT, email: "leaver@school.test", aud: "authenticated" });
    }
    if (url.startsWith("/rest/v1/profiles")) return json(200, [{ plan: "free" }]);
    if (url.startsWith("/rest/v1/api_usage")) {
      // One generation this month, this one: not the first pack, under every cap.
      if (method === "HEAD") return json(200, [], { "Content-Range": "0-0/1" });
      if (method === "POST") return json(201, []);
      if (method === "PATCH") {
        voids++;
        return json(204, []);
      }
      if (method === "DELETE") {
        refunds++;
        return json(204, []);
      }
      // The void's lookup of the row it settles.
      return json(200, [{ id: 42 }]);
    }
    return json(200, []);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
  process.env.ANTHROPIC_API_KEY = "test-anthropic-key";

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    return url.startsWith("https://api.anthropic.com/") ? answer() : realFetch(input, init);
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = realFetch;
  server.closeAllConnections();
  server.close();
});

/**
 * One streamed generation. The student reads the first chunk and then, if
 * `leaves`, cancels before the provider finishes. Returns what reached them.
 *
 * When they leave there is no end of stream to wait for, so the wait is on the
 * usage line: the route writes it after the relay and before the notice, and
 * from there the rest of `start` is the notice, the void if one is owed, and
 * the close. Then on the void, for as long as one could take.
 */
async function stream({ leaves }: { leaves: boolean }): Promise<string> {
  voids = 0;
  refunds = 0;
  hungUp = 0;
  errors = [];
  let logged = false;
  const quiet = { error: console.error, log: console.log };
  console.error = (...args: unknown[]) => {
    errors.push(args.map(String).join(" "));
  };
  console.log = (...args: unknown[]) => {
    if (String(args[0]).includes("[usage]")) logged = true;
  };
  try {
    const res = await POST(
      new Request("https://stydra.test/api/generate", {
        method: "POST",
        headers: { authorization: "Bearer header.payload.signature", "content-type": "application/json" },
        body: JSON.stringify({ notes: "Photosynthesis turns light into sugar.", stream: true, language: "en" }),
      }),
    );
    assert.equal(res.status, 200, "the generation was refused before it streamed, so nothing below is tested");
    assert.ok(res.body, "a streamed generation came back with no body");
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    const first = await reader.read();
    assert.equal(first.done, false, "the title never reached the student");
    let text = decoder.decode(first.value, { stream: true });
    if (leaves) {
      // The tab closes between the relay's last write and the notice.
      await reader.cancel();
      openGate();
      await until(() => logged, 2000);
      assert.ok(logged, "the route never finished reading the provider");
      await until(() => voids > 0, 1000);
      // And a moment more, so a second void — a real attempt taken off the
      // meter along with this one — is counted rather than raced.
      await new Promise((r) => setTimeout(r, 100));
      return text;
    }
    openGate();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
    }
    return text;
  } finally {
    // A gate left shut holds the relay's read open on a 60-second stall clock.
    openGate();
    console.error = quiet.error;
    console.log = quiet.log;
  }
}

/** A title and a card the ceiling cut in half: nothing the screen keeps. */
const HALF_A_CARD = delta(`${TITLE}\n{"t":"card","question":"What ha`);

test("a ceiling hit before any card, read to the end, is voided", async () => {
  // The control for the cancelled cases below. Without it, a void count of
  // zero could be a harness that never saw a PATCH rather than a route that
  // never sent one.
  head = [START, HALF_A_CARD];
  tail = [CEILING, STOP];
  const text = await stream({ leaves: false });
  assert.ok(text.endsWith(TRUNCATED_LINE), "the ceiling notice never reached a student who stayed");
  assert.equal(voids, 1, "a stream that carried nothing was billed as a pack");
  assert.equal(refunds, 0, "the attempt was deleted, burst and fair-use caps with it");
});

test("a student who leaves before the ceiling notice is not charged the pack", async () => {
  head = [START, HALF_A_CARD];
  tail = [CEILING, STOP];
  await stream({ leaves: true });
  assert.equal(voids, 1, "the ceiling notice threw into the cancelled stream and skipped the void");
  assert.equal(refunds, 0, "the attempt was deleted, burst and fair-use caps with it");
});

test("a student who leaves before the stop notice is not charged the pack", async () => {
  head = [START, delta(`${TITLE}\n`)];
  tail = [OVERLOADED];
  await stream({ leaves: true });
  assert.equal(voids, 1, "the stop notice threw into the cancelled stream and skipped the void");
  assert.equal(refunds, 0, "the attempt was deleted, burst and fair-use caps with it");
});

test("a pack cut short stays billed when the student leaves before the notice", async () => {
  // The other half of the rule, which the guard must not widen: a card
  // arrived, so the pack is real, and a closed tab is not a reason to hand it
  // back. The void would be the first request after the usage line, so the
  // wait above has already given it the time it would take.
  head = [START, delta(`${TITLE}\n${CARD}\n`)];
  tail = [CEILING, STOP];
  await stream({ leaves: true });
  assert.equal(voids, 0, "a pack the student received was handed back because they closed the tab");
  assert.equal(refunds, 0, "a pack the student received was deleted from the meters");
});

test("a student who leaves mid-pack stops the provider writing it", async () => {
  // The rest of the pack arrives after they have gone. The relay used to
  // swallow the write that threw and read the provider to its last token for a
  // socket that had closed — every card after the tab, paid for. Now the throw
  // ends the relay and cancels the provider's body, and none of that may move
  // the bill: a card reached them, so the pack stays a pack.
  head = [START, delta(`${TITLE}\n${CARD}\n`)];
  // A second card and not the first again: lib/card-repair sends a card once,
  // so a copy would be written nowhere and no write would find the tab closed.
  tail = [delta(`${CARD.replace("Q1", "Q2")}\n`), END_TURN, STOP];
  await stream({ leaves: true });
  assert.equal(hungUp, 1, "the student left and the route read on — the provider kept writing a pack nobody would see");
  assert.equal(voids, 0, "a pack the student received was handed back because the route hung up");
  assert.equal(refunds, 0, "a pack the student received was deleted from the meters");
  // The relay's `finished` is false here, as it is for a provider that went
  // away, and only the route's record of its own write tells them apart.
  assert.deepEqual(
    errors.filter((line) => line.includes("message_stop")),
    [],
    "a student closing the tab mid-pack was logged as the provider failing",
  );
});
