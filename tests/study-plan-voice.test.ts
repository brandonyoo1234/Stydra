/**
 * A study plan reads as a person wrote it for one student: no ordered dash on
 * every day line, no markdown, no stock encouragement to close on.
 *
 * `/api/study-plan` used to tell the model `Format each day as: "Day N —
 * [Date label]: [2-3 concrete tasks]"` and `End with a short motivational note
 * (1 sentence).`, so every plan in every language had an em dash in each day
 * heading and ended on a pep line, by instruction. Nothing forbade markdown,
 * the route handed the reply back untouched, and the pack screen prints a plan
 * line as typed, so `## Day 1 — Monday` and `---` reached the student, on the
 * one piece of generated text they re-read every day until the exam.
 *
 * Three things are held here. The prompt asks for plain text, a colon after
 * the day and nothing after the last day. The route cleans what comes back
 * anyway (`plainPlan`), because a prompt is a request. And a plan stored in
 * the old shape before this shipped is still read as having its days.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { isPlanDayHeading, plainPlan } from "../lib/study-plan-text";

const STUDENT = "5e5e5e5e-5e5e-4e5e-8e5e-5e5e5e5e5e5e";

type Sent = { system: string; messages: { role: string; content: string }[] };
let sent: Sent[] = [];
/** What the stub provider answers with, and how it says it stopped. */
let reply = "";
let stopReason = "end_turn";
/** Writes that moved the meter after the count: a void or a refund. */
let meterWrites: string[] = [];
let server: Server;
const realFetch = globalThis.fetch;

before(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? "";
    const method = req.method ?? "GET";
    req.on("data", () => {});
    req.on("end", () => {
      const json = (status: number, body: unknown, headers: Record<string, string> = {}) => {
        res.writeHead(status, { "Content-Type": "application/json", ...headers });
        res.end(JSON.stringify(body));
      };
      if (url.startsWith("/auth/v1/user")) {
        return json(200, { id: STUDENT, email: "voice@school.test", aud: "authenticated" });
      }
      if (url.startsWith("/rest/v1/profiles")) return json(200, [{ plan: "max" }]);
      if (url.startsWith("/rest/v1/api_usage")) {
        if (method === "HEAD") return json(200, [], { "Content-Range": "0-0/1" });
        if (method === "POST") return json(201, []);
        if (method === "PATCH" || method === "DELETE") {
          meterWrites.push(method);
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
      sent.push(JSON.parse(String(init?.body)) as Sent);
      return Response.json({
        model: "claude-haiku-4-5-20251001",
        stop_reason: stopReason,
        usage: { input_tokens: 100, output_tokens: 50 },
        content: [{ type: "text", text: reply }],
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

/** One plan request with the provider answering `text`. */
async function planFrom(text: string, extra: Record<string, unknown> = {}, stop = "end_turn") {
  const { POST } = (await import("../app/api/study-plan/route")) as {
    POST: (req: Request) => Promise<Response>;
  };
  sent = [];
  meterWrites = [];
  reply = text;
  stopReason = stop;
  const res = await POST(
    new Request("https://stydra.test/api/study-plan", {
      method: "POST",
      headers: { authorization: "Bearer header.payload.signature", "content-type": "application/json" },
      body: JSON.stringify({
        flashcards: [{ question: "What is osmosis?", answer: "Water crossing a membrane." }],
        packTitle: "Osmosis",
        examDate: "2031-05-20",
        totalCards: 48,
        daysLeft: 3,
        hardCount: 7,
        mediumCount: 11,
        easyCount: 13,
        unstudied: 17,
        ...extra,
      }),
    }),
  );
  return { res, system: sent[0]?.system ?? "" };
}

/** The reply a model gives when it decorates: every habit the screen cannot hide. */
const DECORATED = [
  "# Study plan for Osmosis",
  "",
  "## Day 1 — Monday, May 17",
  "- **Review** the 7 cards you forgot for 20 minutes",
  "- Then `10` new cards",
  "",
  "---",
  "",
  "**Day 2 – Tuesday, May 18**",
  "> Go through all 17 unstudied cards",
  "",
  "***",
  "Day 3 - Wednesday, May 19: the whole deck once",
  "",
  "You've got this!",
].join("\n");

const CLEAN = [
  "Study plan for Osmosis",
  "",
  "Day 1: Monday, May 17",
  "Review the 7 cards you forgot for 20 minutes",
  "Then 10 new cards",
  "",
  "Day 2: Tuesday, May 18",
  "Go through all 17 unstudied cards",
  "",
  "Day 3: Wednesday, May 19: the whole deck once",
  "",
  "You've got this!",
].join("\n");

// ── (a) what the model is asked for ────────────────────────────────────────

test("the prompt asks for plain text, a colon after the day, and no pep line", async () => {
  const { res, system } = await planFrom("Day 1: Monday\nGo through the 7 cards you forgot.");
  assert.equal(res.status, 200);

  assert.doesNotMatch(system, /[—–―]/u, "the prompt is written with a dash, which a model reads as the format asked for");
  assert.doesNotMatch(system, /motivational/i, "the plan is told to end on encouragement");
  assert.match(system, /plain text/i);
  assert.match(system, /no markdown/i);
  assert.match(system, /no asterisks/i);
  assert.match(system, /no bullet/i);
  assert.match(system, /Do not use dashes/i);
  assert.match(system, /"Day N: \[date label\]"/, "each day opens with the day, a colon, then the date");
  assert.match(system, /Write nothing before Day 1/);
  assert.match(system, /no closing encouragement/i);
  assert.match(system, /"you"/, "the tasks are said to the student");
});

test("the language instruction is still the last thing the prompt says", async () => {
  const english = (await planFrom("Day 1: Monday\nCards.")).system;
  const korean = (await planFrom("1일차: 월요일\n카드.", { language: "ko" })).system;

  assert.match(english, /no sign-off\.$/, "with nothing to add for English, the format rules end the prompt");
  assert.ok(korean.startsWith(english), "the same format rules in every language");
  const note = korean.slice(english.length);
  assert.match(note, /^\n\n\S/, "the language note follows as its own paragraph");
  assert.match(note, /Korean|한국어/);
  assert.doesNotMatch(note, /Day N:/, "nothing about the format comes after it");
});

// ── (b) what the student is handed ─────────────────────────────────────────

test("a decorated reply reaches the student as plain lines with the days intact", async () => {
  const { res } = await planFrom(DECORATED);
  assert.equal(res.status, 200);
  const body = (await res.json()) as { plan: string; truncated: boolean };

  assert.equal(body.plan, CLEAN);
  assert.equal(body.truncated, false);
  assert.deepEqual(
    body.plan.split("\n").filter(isPlanDayHeading),
    ["Day 1: Monday, May 17", "Day 2: Tuesday, May 18", "Day 3: Wednesday, May 19: the whole deck once"],
    "the screen draws exactly three day pills, and this is what they say",
  );
  assert.deepEqual(meterWrites, [], "a plan that was delivered is neither voided nor refunded");
});

test("a plan cut off at the ceiling is still cleaned and still says it stops early", async () => {
  const { res } = await planFrom("## Day 1 — Monday\n- **Review** 5 cards\n## Day 2 — Tues", {}, "max_tokens");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { plan: "Day 1: Monday\nReview 5 cards\nDay 2: Tues", truncated: true });
});

// ── the cleaner on its own ─────────────────────────────────────────────────

test("the brief's plan: no hash, no stars, no dash, no rule, and a first line that is a day", () => {
  const plan = plainPlan("## Day 1 — Monday\n- **Review** 5 cards\n---\nYou've got this!");
  assert.equal(plan, "Day 1: Monday\nReview 5 cards\nYou've got this!");
  assert.ok(isPlanDayHeading(plan.split("\n")[0]));
});

test("a plan already in the shape asked for comes back as it went in", () => {
  const asked =
    "Day 1: Monday, May 17\nGo through the 7 cards you forgot, about 20 minutes.\n\n" +
    "Day 2: Tuesday, May 18\nLearn the 17 new cards, 10 at a time.";
  assert.equal(plainPlan(asked), asked);
  assert.equal(plainPlan(plainPlan(DECORATED)), plainPlan(DECORATED), "cleaning twice is cleaning once");
});

test("every way a day heading is written keeps its day, in every language, and loses its dash", () => {
  const labels = ["Day 3", "Día 3", "Jour 3", "Dia 3", "Tag 3", "दिन 3", "दिन ३", "දින 3", "第3天", "3日目", "3일차"];
  const dates = ["Monday, Aug 18", "segunda-feira, 18 de agosto", "8月18日(月)", "8월 18일 월요일"];
  const separators = [" — ", " – ", "—", " ― ", " - ", ": ", "："];
  const decorations: ((l: string) => string)[] = [
    (l) => l,
    (l) => `**${l}**`,
    (l) => `## ${l}`,
    (l) => `### **${l}**`,
    (l) => `> ${l}`,
    (l) => `**${l}:**`,
  ];
  let seen = 0;
  for (const label of labels) {
    for (const date of dates) {
      for (const separator of separators) {
        for (const decorate of decorations) {
          const raw = decorate(`${label}${separator}${date}`);
          assert.ok(isPlanDayHeading(raw), `the corpus line is a day to begin with: ${raw}`);
          const clean = plainPlan(raw);
          assert.ok(isPlanDayHeading(clean), `${raw} stopped being a day: ${clean}`);
          assert.doesNotMatch(clean, /[—–―#*>`]/u, `${raw} kept its decoration: ${clean}`);
          const colon = separator === "：" ? "：" : ": ";
          assert.ok(clean.startsWith(`${label}${colon}${date}`), `${raw} → ${clean}`);
          seen += 1;
        }
      }
    }
  }
  assert.equal(seen, 11 * 4 * 7 * 6);
});

test("a hyphen that is a range or part of a word is not the heading's dash", () => {
  assert.equal(plainPlan("Day 1-2: the forgotten cards"), "Day 1-2: the forgotten cards");
  assert.equal(plainPlan("Dia 1: segunda-feira"), "Dia 1: segunda-feira");
  assert.equal(
    plainPlan("Day 1: Monday — the forgotten cards"), "Day 1: Monday, the forgotten cards",
    "only the dash after the label is the format's; one further along joins two thoughts, and is read as every other screen reads it",
  );
});

test("cleaning does not make a day out of a task", () => {
  const tasks = [
    "- Step 2: free recall on the key terms",
    "- 第2章：细胞呼吸",
    "- Review the 20 cards you forgot",
    "1. Cards: 20 from chapter 3",
    "- 20 - 30 cards each evening",
    "Chapter 3: mitosis and meiosis",
    "**Focus areas**",
  ];
  for (const task of tasks) {
    assert.equal(isPlanDayHeading(task), false, `${task} is not a day as written`);
    assert.equal(isPlanDayHeading(plainPlan(task)), false, `${task} became a day: ${plainPlan(task)}`);
  }
  assert.equal(plainPlan("- Review the 20 cards you forgot"), "Review the 20 cards you forgot");
  assert.equal(
    plainPlan("- Step 2: free recall on the key terms"), "- Step 2: free recall on the key terms",
    "the hyphen is all that keeps this from being drawn as a day, so it stays",
  );
  assert.equal(
    plainPlan("* 3 * 4 = 12 is the one to remember"), "3 * 4 = 12 is the one to remember",
    "the bullet goes and the multiplication stays",
  );
  assert.equal(plainPlan("- 5 * 2 and **bold**"), "5 * 2 and bold");
});

test("bold before a Korean or Japanese particle comes off, and rules of any kind are dropped", () => {
  assert.equal(plainPlan("**전자전달계**를 20분 동안 복습하세요"), "전자전달계를 20분 동안 복습하세요");
  assert.equal(plainPlan("**浸透**について復習する"), "浸透について復習する");
  assert.equal(plainPlan("a\n---\nb\n* * *\nc\n___\nd\n———\ne\n===\nf"), "a\nb\nc\nd\ne\nf");
  assert.equal(plainPlan("a\n\n---\n\n\nb"), "a\n\nb", "the gap a rule leaves is one blank line");
  assert.equal(plainPlan("-- not a rule"), "-- not a rule");
});

// ── (c) plans already on a student's device ────────────────────────────────

test("a plan stored in the old shape still has its days", () => {
  const stored = [
    "Day 1 — Monday, Aug 18: Review chapter 3, then 20 flashcards",
    "Día 1 — lunes 18 de agosto: Repasar el capítulo 3 y 20 tarjetas",
    "Jour 2 — mardi 19 août : Réviser 20 cartes",
    "Dia 1 — segunda-feira, 18 de agosto: Revisar 20 cartões",
    "Tag 1 — Montag, 18. August: 20 Karten wiederholen",
    "दिन 1 — सोमवार, 18 अगस्त: 20 कार्ड दोहराएं",
    "දින 1 — අගෝස්තු 18 සඳුදා: කාඩ්පත් 20ක්",
    "第1天 — 8月18日星期一：复习20张卡片",
    "1日目 — 8月18日(月)",
    "1일차 — 8월 18일 월요일: 카드 20장 복습",
    "**Day 4 — Thursday**: full deck",
  ];
  for (const line of stored) {
    assert.ok(isPlanDayHeading(line), `a stored plan lost a day: ${line}`);
  }
});
