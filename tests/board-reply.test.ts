/**
 * The tutor's reply carries its whiteboard (w67, SPEC67 sections 2-5).
 *
 * The same request writes the reply and, on its last line, `BOARD: {json}`.
 * Four things are held here. The line never reaches a student, whatever the
 * JSON is. A reply the ceiling cut keeps no board and, when its board had
 * started, is not called cut. A screen that did not ask for a board sends the
 * model exactly what it sent before the board existed. And the gate: Pro and
 * Max get the whole board, Free gets one whole board, then step 1 and a count,
 * and every database failure on the way is the locked board, never an error.
 *
 * Run against the real handlers, a stub Supabase and a stub Anthropic.
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { POST as chatPOST } from "../app/api/chat/route";
import { POST as solvePOST } from "../app/api/solve/route";
import { outputTokens } from "../lib/i18n/content-language";
import { validateBoard } from "../lib/whiteboard/validate";
import {
  BOARD_EXAMPLES,
  BOARD_EXTRA_TOKENS,
  BOARD_RULE,
  boardFromModel,
  splitBoardReply,
  takeBoard,
} from "../lib/whiteboard/reply";
import { readFileSync } from "node:fs";

/** Two real w67 live-test replies, verbatim (calls.jsonl n=11 and n=27). */
const fixture = (name: string) => readFileSync(new URL(`./fixtures/board-replies/${name}.txt`, import.meta.url), "utf8");

const USER = "66666666-6666-4666-8666-666666666666";

const LINEAR = BOARD_EXAMPLES[0];
const PROSE = "Take 5 from both sides, then divide by 3. So x = 5. What would you do first with 2x + 1 = 7?";

// ── the split ───────────────────────────────────────────────────────────────

test("a reply with no BOARD line is left exactly as it is", () => {
  assert.deepEqual(splitBoardReply(PROSE), { prose: PROSE, json: null, trailing: "" });
});

test("a BOARD last line leaves the prose and hands back its JSON", () => {
  assert.deepEqual(splitBoardReply(`${PROSE}\nBOARD: ${LINEAR}`), { prose: PROSE, json: LINEAR, trailing: "" });
});

test("a fenced board is read without its fence", () => {
  const got = splitBoardReply(`${PROSE}\nBOARD: \`\`\`json\n${LINEAR}\n\`\`\``);
  assert.equal(got.prose, PROSE);
  assert.equal(got.json, LINEAR);
  assert.equal(splitBoardReply(`${PROSE}\nBOARD: \`\`\`json${LINEAR}\`\`\``).json, LINEAR);
});

test("of two BOARD lines the last one wins, and both leave the prose", () => {
  const got = splitBoardReply(`${PROSE}\nBOARD: {"v":1,"steps":[]}\nBOARD: ${LINEAR}`);
  assert.equal(got.prose, PROSE);
  assert.equal(got.json, LINEAR);
});

test("prose written after a BOARD line stays in the reply, and only the JSON leaves", () => {
  const got = splitBoardReply(`${PROSE}\n  BOARD: ${LINEAR}\nHope that helps!`);
  assert.equal(got.prose, `${PROSE}\n\nHope that helps!`);
  assert.equal(got.json, LINEAR);
  assert.equal(got.trailing, "Hope that helps!");
  assert.ok(boardFromModel(got.json));
});

test("a } or a BOARD: inside a string in the board does not end it", () => {
  const tricky = '{"v":1,"steps":[{"say":"Close it with } and say \\"BOARD: }\\" {","write":"x = 5"}]}';
  assert.ok(boardFromModel(tricky), "the hand-written board is valid");
  const got = splitBoardReply(`${PROSE}\nBOARD: ${tricky} What is 2x + 1 = 7?`);
  assert.equal(got.json, tricky);
  assert.equal(got.trailing, "What is 2x + 1 = 7?");
  assert.equal(got.prose, `${PROSE}\n\nWhat is 2x + 1 = 7?`);
});

test("a fenced board followed by a question keeps both, the fence gone", () => {
  const got = splitBoardReply(`${PROSE}\nBOARD: \`\`\`json\n${LINEAR}\n\`\`\`\nWhat would you do with 4x = 12?`);
  assert.equal(got.json, LINEAR);
  assert.equal(got.trailing, "What would you do with 4x = 12?");
  const kept = takeBoard(`${PROSE}\nBOARD: \`\`\`json\n${LINEAR}\n\`\`\`\nWhat would you do with 4x = 12?`, false);
  assert.ok(kept.checked, "one closing question keeps the board");
  assert.equal(kept.text, `${PROSE}\n\nWhat would you do with 4x = 12?`);
});

test("w67's incline reply: the correction after the board is kept, and the board that disagreed is dropped", () => {
  const raw = fixture("incline-corrected-after-board");
  const got = takeBoard(raw, false);
  assert.equal(got.checked, null, "the text wins over a board written before the model corrected itself");
  assert.match(got.text, /The block actually does slide/);
  assert.match(got.text, /what value would you need to just barely keep it from sliding\?$/);
  assert.ok(got.text.startsWith("The block won't slide."));
  assert.ok(!got.text.includes("BOARD"));
  assert.ok(!got.text.includes('"steps"'));
  assert.equal(got.truncated, false);
});

test("w67's Lewis reply: one closing question after the board keeps the question and the board", () => {
  const got = splitBoardReply(fixture("question-after-board"));
  assert.ok(got.json && JSON.parse(got.json));
  assert.equal(got.trailing, "Now, can you tell me why carbon forms double bonds with each oxygen instead of single bonds?");
  assert.match(got.prose, /^Carbon dioxide has one carbon atom/);
  assert.match(got.prose, /Here's what it looks like:\n\nNow, can you tell me why/);
  const taken = takeBoard(`${PROSE}\nBOARD: ${LINEAR}\n\n${got.trailing}`, false);
  assert.ok(taken.checked);
  assert.equal(taken.text, `${PROSE}\n\n${got.trailing}`);
});

test("two paragraphs, a long note or a statement after the board drop it, and keep every word", () => {
  for (const after of [
    "Wait, I made a mistake: x is 5.\n\nWhat is 2x + 1 = 7?",
    "That is the whole method.",
    `${"Why ".repeat(70)}?`,
  ]) {
    const got = takeBoard(`${PROSE}\nBOARD: ${LINEAR}\n${after}`, false);
    assert.equal(got.checked, null, after);
    assert.equal(got.text, `${PROSE}\n\n${after}`, after);
  }
});

test("a cut in the prose after a whole board is still called cut, and keeps no board", () => {
  const got = takeBoard(`${PROSE}\nBOARD: ${LINEAR}\nAnd now we check by putting five back in`, true);
  assert.equal(got.checked, null);
  assert.equal(got.truncated, true);
  assert.equal(got.text, `${PROSE}\n\nAnd now we check by putting five back in`);
});

test("a reply that is only its board and a question is its spoken lines, then the question", () => {
  const said = (JSON.parse(LINEAR) as { steps: { say: string }[] }).steps.map((s) => s.say).join(" ");
  const got = takeBoard(`BOARD: ${LINEAR}\nWhat is 2x = 8?`, false);
  assert.ok(got.checked);
  assert.equal(got.text, `${said}\n\nWhat is 2x = 8?`);
});

test("a board past 16,000 characters is not read, and still leaves the reply", () => {
  const huge = `{"v":1,"steps":[{"say":"${"a".repeat(16_100)}"}]}`;
  assert.deepEqual(splitBoardReply(`${PROSE}\nBOARD: ${huge}`), { prose: PROSE, json: null, trailing: "" });
});

test("the rule carries w68's lines and stays inside its length budget", () => {
  const rule = BOARD_RULE("chat");
  assert.ok(rule.length <= 3300, `chat rule is ${rule.length} chars`);
  assert.ok(BOARD_RULE("solve").length <= 3300 + 100);
  for (const line of [
    "chemistry working (balancing, moles)",
    "Numbers are JSON numbers, never quoted.",
    "size is relative, 1-5 (equal forces, equal size); newtons go in its label",
    'surface "incline" with incline, and always its normal force',
    "Draw the one figure once, in step 1; later steps only write, label, highlight, underline or box.",
    "names, never coordinates or descriptions",
    "the reply and the board give the same final answer, and nothing comes after the BOARD line",
  ]) {
    assert.ok(rule.includes(line), line);
    assert.ok(BOARD_RULE("solve").includes(line), line);
  }
});

test("every example in the rule is a board the validator passes whole", () => {
  assert.equal(BOARD_EXAMPLES.length, 2);
  for (const e of BOARD_EXAMPLES) {
    const checked = validateBoard(JSON.parse(e));
    assert.ok(checked, e);
    assert.deepEqual(checked.steps.filter((s) => s.degraded), [], e);
    assert.equal(checked.steps.length, 4);
  }
  for (const kind of ["chat", "solve"] as const) {
    const rule = BOARD_RULE(kind);
    assert.ok(rule.length <= 3400, `${kind} rule is ${rule.length} chars`);
    for (const e of BOARD_EXAMPLES) assert.ok(rule.includes(e));
  }
  assert.ok(BOARD_RULE("solve").includes("numbered solution step"));
  assert.ok(!BOARD_RULE("chat").includes("numbered solution step"));
});

// ── the stub world ──────────────────────────────────────────────────────────

let plan = "free";
/** Board rows this account already has; null is a count that fails. */
let boardRows: number | null = 0;
let boardInsertFails = false;
/** Routes of the usage rows written, in order. */
let inserted: string[] = [];
let modelBodies: Record<string, unknown>[] = [];
let modelText = "";
let modelStop = "end_turn";
let server: Server;
const realFetch = globalThis.fetch;

before(async () => {
  server = createServer((req, res) => {
    const url = decodeURIComponent(req.url ?? "");
    const method = req.method ?? "GET";
    const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      res.writeHead(status, { "Content-Type": "application/json", ...headers });
      res.end(JSON.stringify(body));
    };
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      if (url.startsWith("/auth/v1/user")) return json(200, { id: USER, email: "board@school.test", aud: "authenticated" });
      if (url.startsWith("/rest/v1/profiles")) return json(200, [{ plan }]);
      if (url.startsWith("/rest/v1/api_usage")) {
        const isBoard = url.includes("route=eq.board");
        if (method === "HEAD") {
          if (isBoard) {
            return boardRows === null
              ? json(500, { message: "boom", code: "XX000" })
              : json(200, [], { "Content-Range": `0-0/${boardRows}` });
          }
          return json(200, [], { "Content-Range": "0-0/1" });
        }
        if (method === "POST") {
          const row = JSON.parse(raw || "{}") as { route?: string } | { route?: string }[];
          const route = String((Array.isArray(row) ? row[0] : row).route);
          if (route === "board" && boardInsertFails) return json(500, { message: "boom", code: "XX000" });
          inserted.push(route);
          return json(201, []);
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
    if (url.startsWith("https://api.anthropic.com/")) {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      modelBodies.push(body);
      const isHint = String(init?.body).includes("HINT:");
      const text = isHint ? "SUBJECT: Algebra\nPROBLEM: Solve it\nHINT: Move the 5." : modelText;
      return new Response(
        JSON.stringify({
          content: text ? [{ type: "text", text }] : [],
          stop_reason: isHint ? "end_turn" : modelStop,
          usage: { input_tokens: 1200, output_tokens: 321 },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (!url.startsWith("http://127.0.0.1:")) throw new Error(`blocked outside request: ${url}`);
    return realFetch(input, init);
  }) as typeof fetch;
});

after(() => {
  globalThis.fetch = realFetch;
  server.closeAllConnections();
  server.close();
});

beforeEach(() => {
  plan = "free";
  boardRows = 0;
  boardInsertFails = false;
  inserted = [];
  modelBodies = [];
  modelText = `${PROSE}\nBOARD: ${LINEAR}`;
  modelStop = "end_turn";
});

async function quietly<T>(run: () => Promise<T>): Promise<T> {
  const saved = { error: console.error, log: console.log, info: console.info };
  console.error = () => {};
  console.log = () => {};
  console.info = () => {};
  try {
    return await run();
  } finally {
    Object.assign(console, saved);
  }
}

async function chat(extra: Record<string, unknown> = { board: true }): Promise<{ status: number; body: Record<string, unknown> }> {
  return quietly(async () => {
    const res = await chatPOST(
      new Request("https://stydra.test/api/chat", {
        method: "POST",
        headers: { authorization: "Bearer header.payload.signature", "content-type": "application/json" },
        body: JSON.stringify({ message: "Solve 3x + 5 = 20", packs: [], history: [], language: "en", ...extra }),
      }),
    );
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  });
}

async function solve(extra: Record<string, unknown> = { board: true }): Promise<{ status: number; body: Record<string, unknown> }> {
  return quietly(async () => {
    const res = await solvePOST(
      new Request("https://stydra.test/api/solve", {
        method: "POST",
        headers: { authorization: "Bearer header.payload.signature", "content-type": "application/json" },
        body: JSON.stringify({
          imageBase64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
          mimeType: "image/png",
          language: "en",
          ...extra,
        }),
      }),
    );
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  });
}

/** The chat route sends its system prompt as blocks (w71); this is all their text. */
const systemText = (body: { system?: unknown }) =>
  Array.isArray(body.system) ? body.system.map((b: { text: string }) => b.text).join("\n\n") : String(body.system);

const steps = (body: Record<string, unknown>) => (body.board as { steps: unknown[] }).steps;

// ── the request ─────────────────────────────────────────────────────────────

test("a screen that does not ask for a board sends the model what it always did", async () => {
  modelText = PROSE;
  await chat({});
  await chat({ board: false });
  await chat({ board: "yes" });
  await chat({ board: true });
  const [none, off, yes, on] = modelBodies.map((b) => JSON.stringify(b));
  assert.equal(off, none);
  assert.equal(yes, none, "only the literal true asks for a board");
  assert.equal(modelBodies[0].max_tokens, outputTokens(1000, "en"));
  assert.ok(!systemText(modelBodies[0]).includes("WHITEBOARD"));
  assert.ok(!systemText(modelBodies[0]).includes("board"), "the flag reached the prompt");
  assert.notEqual(on, none);
  assert.equal(modelBodies[3].max_tokens, outputTokens(1000 + BOARD_EXTRA_TOKENS, "en"));
  assert.ok(systemText(modelBodies[3]).includes(BOARD_RULE("chat")));
});

test("the tutor's fixed rules are the one cached block, and nothing per-turn is in it", async () => {
  modelText = PROSE;
  await chat({});
  await chat({ board: true, voiceMode: true, lectureMode: true, language: "ko" });
  const [plain, every] = modelBodies.map((b) => b.system as { type: string; text: string; cache_control?: unknown }[]);
  for (const system of [plain, every]) {
    assert.equal(system.length, 2);
    assert.deepEqual(system[0].cache_control, { type: "ephemeral" });
    assert.equal(system[1].cache_control, undefined, "only the stable prefix carries the breakpoint");
    assert.match(system[0].text, /FEYNMAN TECHNIQUE/);
    assert.ok(system[1].text.startsWith("The student's study packs:"));
  }
  assert.equal(every[0].text, plain[0].text, "a mode, the board or a language changed the cached prefix");
  assert.ok(!every[0].text.includes("WHITEBOARD") && !every[0].text.includes("SPOKEN ANSWER") && !every[0].text.includes("LECTURE MODE"));
  assert.ok(every[1].text.includes(BOARD_RULE("chat")));
});

test("/solve puts the rule on the solution only, and leaves the hint alone", async () => {
  await solve({});
  const plain = modelBodies.map((b) => JSON.stringify(b)).sort();
  modelBodies = [];
  await solve();
  const hintOf = (bs: Record<string, unknown>[]) => JSON.stringify(bs.find((b) => JSON.stringify(b).includes("HINT:")));
  const solOf = (bs: Record<string, unknown>[]) => bs.find((b) => !JSON.stringify(b).includes("HINT:"))!;
  assert.equal(hintOf(modelBodies), plain.find((b) => b.includes("HINT:")));
  assert.ok(JSON.stringify(solOf(modelBodies)).includes("numbered solution step"));
  // The old last-line rule ("nothing after it") forbade the BOARD line the board rule asks for.
  const solText = JSON.stringify(solOf(modelBodies));
  assert.ok(solText.includes("The final answer is the last line of the solution; the BOARD line, when there is one, comes after it."));
  assert.ok(!solText.includes("The last line is the final answer on its own, with nothing after it."));
  const plainSol = plain.find((b) => !b.includes("HINT:"))!;
  assert.ok(plainSol.includes("The last line is the final answer on its own, with nothing after it."));
  assert.ok(!plainSol.includes("BOARD"));
  assert.equal(solOf(modelBodies).max_tokens, outputTokens(2000 + BOARD_EXTRA_TOKENS, "en"));
});

// ── the reply ───────────────────────────────────────────────────────────────

test("the board leaves the reply and arrives beside it", async () => {
  const { status, body } = await chat();
  assert.equal(status, 200);
  assert.equal(body.reply, PROSE);
  assert.equal(body.truncated, false);
  assert.equal(steps(body).length, 4);
  assert.equal(body.boardSteps, 4);
  assert.equal(body.boardLocked, undefined);
});

test("a reply cut after its BOARD line started keeps no board and is not called cut", async () => {
  modelText = `${PROSE}\nBOARD: {"v":1,"steps":[{"say":"We want x on`;
  modelStop = "max_tokens";
  const { status, body } = await chat();
  assert.equal(status, 200);
  assert.equal(body.reply, PROSE);
  assert.equal(body.truncated, false);
  assert.equal(body.board, undefined);
  assert.ok(!inserted.includes("board"));
});

test("a reply cut before any BOARD line is still called cut", async () => {
  modelText = PROSE;
  modelStop = "max_tokens";
  const { body } = await chat();
  assert.equal(body.truncated, true);
  assert.equal(body.board, undefined);
});

test("a corrupt or invalid board is the reply alone, never an error", async () => {
  for (const bad of ["{not json", '{"v":2,"steps":[{"say":"x"}]}', '{"v":1,"steps":[]}']) {
    modelText = `${PROSE}\nBOARD: ${bad}`;
    const { status, body } = await chat();
    assert.equal(status, 200, bad);
    assert.equal(body.reply, PROSE, bad);
    assert.equal(body.board, undefined, bad);
    assert.equal(body.boardSteps, undefined, bad);
  }
  assert.ok(!inserted.includes("board"), "a turn with no board wrote a board row");
});

test("a reply that was only its board is its spoken lines", async () => {
  modelText = `BOARD: ${LINEAR}`;
  const { body } = await chat();
  assert.equal(
    body.reply,
    (JSON.parse(LINEAR) as { steps: { say: string }[] }).steps.map((s) => s.say).join(" "),
  );
  assert.equal(steps(body).length, 4);
});

test("a voice reply is cleaned after the board is off it", async () => {
  modelText = `**Take** 5 from both sides.\nBOARD: ${LINEAR}`;
  const { body } = await chat({ board: true, voiceMode: true });
  assert.equal(body.reply, "Take 5 from both sides.");
  assert.equal(steps(body).length, 4);
});

// ── the gate ────────────────────────────────────────────────────────────────

test("Free's first board is whole, and is remembered", async () => {
  const { body } = await chat();
  assert.equal(steps(body).length, 4);
  assert.equal(body.boardLocked, undefined);
  assert.deepEqual(inserted, ["chat", "board"]);
});

test("Free's next board is step 1 and a count", async () => {
  boardRows = 1;
  const { status, body } = await chat();
  assert.equal(status, 200);
  assert.equal(body.reply, PROSE);
  assert.equal(steps(body).length, 1);
  assert.equal(body.boardLocked, true);
  assert.equal(body.boardSteps, 4);
  assert.deepEqual(inserted, ["chat", "board"]);
});

test("a free board whose row did not land is locked, and the reply still arrives", async () => {
  boardInsertFails = true;
  const { status, body } = await chat();
  assert.equal(status, 200);
  assert.equal(body.reply, PROSE);
  assert.equal(body.boardLocked, true);
  assert.equal(steps(body).length, 1);
  assert.deepEqual(inserted, ["chat"], "the chat turn itself was refunded or doubled");
});

test("a board count that cannot be read is locked, never an error", async () => {
  boardRows = null;
  const { status, body } = await chat();
  assert.equal(status, 200);
  assert.equal(body.boardLocked, true);
  assert.equal(body.boardSteps, 4);
});

test("Pro and Max always get the whole board, inside the turn they already spent", async () => {
  for (const p of ["pro", "max"]) {
    plan = p;
    boardRows = 7;
    inserted = [];
    const { body } = await chat();
    assert.equal(steps(body).length, 4, p);
    assert.equal(body.boardLocked, undefined, p);
    assert.deepEqual(inserted, ["chat", "board"], p);
  }
  plan = "pro";
  boardInsertFails = true;
  inserted = [];
  const { body } = await chat();
  assert.equal(steps(body).length, 4, "a paid board waited on its row");
});

test("a turn that draws nothing writes no board row", async () => {
  modelText = PROSE;
  const { body } = await chat();
  assert.equal(body.board, undefined);
  assert.deepEqual(inserted, ["chat"]);
});

test("/solve's solution carries the board, gated the same way", async () => {
  modelText = `1. Take 5: 3x = 15\n2. Divide: x = 5\nBOARD: ${LINEAR}`;
  const first = await solve();
  assert.equal(first.status, 200);
  let { body } = first;
  assert.equal(body.solution, "1. Take 5: 3x = 15\n2. Divide: x = 5");
  assert.equal(body.solutionTruncated, false);
  assert.equal(steps(body).length, 4);
  assert.deepEqual(inserted, ["solve", "board"]);

  boardRows = 1;
  inserted = [];
  ({ body } = await solve());
  assert.equal(body.boardLocked, true);
  assert.equal(steps(body).length, 1);

  modelText = "1. x = 5";
  inserted = [];
  ({ body } = await solve({}));
  assert.equal(body.board, undefined);
  assert.equal(body.boardLocked, undefined);
  assert.deepEqual(inserted, ["solve"]);
});
