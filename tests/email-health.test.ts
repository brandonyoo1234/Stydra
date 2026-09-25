/**
 * Whether a reminder email reaches an inbox, asked of Resend by code running in
 * production — because nothing else can ask.
 *
 * The cron counts a send when Resend answers 2xx, which means accepted, not
 * delivered; on 2026-09-13 5 of 7 mails from this domain bounced at Gmail for
 * the domain's reputation with DKIM, SPF and DMARC all passing. The production
 * key can't be read and the dashboard needs the owner's login, so
 * `/api/health/email` pages through a week of sent mail, logs the counts, and
 * answers one boolean that a daily workflow fails on.
 *
 * Three things are held here. The verdict: which counts are an alarm, at the
 * exact thresholds, and that "unknown" never reads as "bouncing". The privacy
 * of the log: counts and our own sender addresses only — never a recipient, a
 * subject or an id. And the wiring nothing else would notice going: the route
 * is dynamic (a prerendered health check answers with the day it was built),
 * the pages are spaced and capped, and the workflow fails only on `false`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { closeParen, src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import {
  checkEmailHealth, emailVerdict, summarizeEmails, loggableBody,
  MAX_PAGES, PAGE_GAP_MS, type EmailSummary,
} from "../lib/email-health";

const ROUTE = "app/api/health/email/route.ts";
const LIB = "lib/email-health.ts";
const WORKFLOW = ".github/workflows/email-health.yml";

const NOW = Date.parse("2026-09-25T15:37:00Z");
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** A `created_at` in the shape Resend documents: `2026-04-03 22:13:42.674981+00`. */
const ago = (ms: number) => new Date(NOW - ms).toISOString().replace("T", " ").replace("Z", "000+00");

let seq = 0;
/** One email as `GET /emails` lists it, with a recipient, subject and id to leak. */
function email(from: string, lastEvent: string, age: number) {
  seq++;
  return {
    id: `4ef9a417-02e9-4d39-ad75-${String(seq).padStart(12, "0")}`,
    message_id: `<msg-${seq}@email.example.com>`,
    to: [`student${seq}@gmail.com`],
    from,
    created_at: ago(age),
    subject: `Secret subject ${seq}`,
    bcc: null, cc: null, reply_to: null,
    last_event: lastEvent,
    scheduled_at: null,
  };
}

const REMINDERS = "Stydra <reminders@stydra.xyz>";
const AUTH = "Stydra <noreply@stydra.xyz>";

/** A summary with one sender, for the verdict at its thresholds. */
function oneSender(total: number, undelivered: number): EmailSummary {
  return { senders: { "reminders@stydra.xyz": { total, undelivered, events: {} } }, older: 0 };
}

// ── the summary ────────────────────────────────────────────────────────────

test("a week of mail is counted by sender and by last event", () => {
  const list = [
    email(REMINDERS, "delivered", 1 * DAY),
    email(REMINDERS, "delivered", 2 * DAY),
    email(REMINDERS, "opened", 2 * DAY),
    email(REMINDERS, "bounced", 3 * DAY),
    email(REMINDERS, "failed", 3 * DAY),
    email(REMINDERS, "suppressed", 4 * DAY),
    email(REMINDERS, "complained", 5 * DAY),
    email(REMINDERS, "delivery_delayed", 1 * HOUR),
    // The bare address and the display-name form are one sender.
    email("reminders@stydra.xyz", "delivered", 6 * DAY),
    email(AUTH, "delivered", 1 * HOUR),
    email(AUTH, "delivered", 2 * HOUR),
  ];
  const s = summarizeEmails(list, NOW);
  assert.ok(s, "a list in the documented shape was refused");
  assert.deepEqual(Object.keys(s.senders).sort(), ["noreply@stydra.xyz", "reminders@stydra.xyz"],
    "mail from two senders was not kept apart, or one sender became two");
  assert.deepEqual(s.senders["reminders@stydra.xyz"], {
    total: 9,
    // bounced, failed and suppressed never reached an inbox; complained and
    // delivery_delayed are logged but are not delivery failures.
    undelivered: 3,
    events: { delivered: 3, opened: 1, bounced: 1, failed: 1, suppressed: 1, complained: 1, delivery_delayed: 1 },
  });
  assert.deepEqual(s.senders["noreply@stydra.xyz"], { total: 2, undelivered: 0, events: { delivered: 2 } });
  assert.equal(s.older, 0);
});

test("mail older than seven days is left out of the counts", () => {
  const list = [
    email(REMINDERS, "delivered", 1 * DAY),
    email(REMINDERS, "bounced", 7 * DAY - 60_000),
    email(REMINDERS, "bounced", 7 * DAY + 60_000),
    email(REMINDERS, "bounced", 30 * DAY),
  ];
  const s = summarizeEmails(list, NOW);
  assert.ok(s);
  assert.equal(s.senders["reminders@stydra.xyz"].total, 2, "last month's bounces were counted as this week's");
  assert.equal(s.senders["reminders@stydra.xyz"].undelivered, 1);
  assert.equal(s.older, 2);
});

test("a list that isn't the documented shape is unknown, not healthy", () => {
  assert.equal(summarizeEmails(null, NOW), null);
  assert.equal(summarizeEmails({ data: [] }, NOW), null);
  assert.equal(summarizeEmails([{ from: REMINDERS, last_event: "bounced" }], NOW), null,
    "an email with no created_at was placed in the window anyway");
  assert.equal(summarizeEmails([{ ...email(REMINDERS, "bounced", DAY), created_at: "yesterday" }], NOW), null);
  assert.equal(summarizeEmails(["not an email"], NOW), null);
});

// ── the verdict ────────────────────────────────────────────────────────────

test("fewer than five emails is too few to alarm on, even if all bounced", () => {
  assert.equal(emailVerdict(oneSender(4, 4)), true);
});

test("five emails with two undelivered is an alarm", () => {
  assert.equal(emailVerdict(oneSender(5, 2)), false, "40% undelivered passed");
});

test("one in five undelivered is not above 20%", () => {
  assert.equal(emailVerdict(oneSender(5, 1)), true, "exactly 20% was read as above it");
  assert.equal(emailVerdict(oneSender(15, 3)), true);
  assert.equal(emailVerdict(oneSender(15, 4)), false);
});

test("a week with no mail at all is healthy", () => {
  assert.equal(emailVerdict({ senders: {}, older: 0 }), true);
  assert.equal(emailVerdict(summarizeEmails([], NOW)), true);
});

test("one failing sender is an alarm however healthy the other is", () => {
  const s: EmailSummary = {
    senders: {
      "noreply@stydra.xyz": { total: 100, undelivered: 0, events: {} },
      "reminders@stydra.xyz": { total: 10, undelivered: 5, events: {} },
    },
    older: 0,
  };
  assert.equal(emailVerdict(s), false, "the reminders' bounces were averaged away by the auth mail");
});

test("nothing to judge is unknown", () => {
  assert.equal(emailVerdict(null), null);
});

// ── the check, against a stub Resend ───────────────────────────────────────

type Call = { url: string; auth: string | null };

/** Resend, answering from `pages` in order, and a record of what was asked. */
function stubResend(pages: { status?: number; body: unknown }[]) {
  const calls: Call[] = [];
  const order: string[] = [];
  const get = async (url: string, init: RequestInit) => {
    calls.push({ url, auth: new Headers(init.headers).get("authorization") });
    order.push("get");
    const p = pages[Math.min(calls.length - 1, pages.length - 1)];
    const text = typeof p.body === "string" ? p.body : JSON.stringify(p.body);
    return new Response(text, { status: p.status ?? 200 });
  };
  const sleep = async (ms: number) => void order.push(`sleep ${ms}`);
  const lines: string[] = [];
  const log = (line: string) => void lines.push(line);
  return { calls, order, get, sleep, lines, log };
}

const page = (data: unknown[], hasMore: boolean) => ({ body: { object: "list", has_more: hasMore, data } });

test("a healthy week answers true, and logs counts per sender and how far it read", async () => {
  const r = stubResend([
    page([email(REMINDERS, "delivered", HOUR), email(REMINDERS, "delivered", DAY), email(AUTH, "delivered", DAY)], true),
    page([email(REMINDERS, "bounced", 2 * DAY), email(REMINDERS, "delivered", 8 * DAY)], true),
  ]);
  const ok = await checkEmailHealth({ key: "re_test", nowMs: NOW, get: r.get, sleep: r.sleep, log: r.log });
  assert.equal(ok, true);
  assert.equal(r.calls.length, 2, "kept paging past an email older than the window");
  assert.equal(r.calls[0].auth, "Bearer re_test");
  assert.match(r.calls[0].url, /^https:\/\/api\.resend\.com\/emails\?limit=100$/);
  assert.match(r.calls[1].url, /&after=4ef9a417-02e9-4d39-ad75-\d{12}$/, "the second page wasn't asked for after the first one's last id");
  assert.ok(r.lines.includes("[health/email] 7d from=noreply@stydra.xyz total=1 undelivered=0 share=0% delivered=1"), r.lines.join("\n"));
  assert.ok(r.lines.includes("[health/email] 7d from=reminders@stydra.xyz total=3 undelivered=1 share=33% delivered=2 bounced=1"), r.lines.join("\n"));
  assert.ok(r.lines.includes("[health/email] 7d pages=2 window=complete senders=2 older=1 ok=true"), r.lines.join("\n"));
});

test("a bouncing week answers false", async () => {
  const bounced = Array.from({ length: 6 }, (_, i) => email(REMINDERS, i < 2 ? "bounced" : "delivered", i * HOUR));
  const r = stubResend([page(bounced, false)]);
  assert.equal(await checkEmailHealth({ key: "re_test", nowMs: NOW, get: r.get, sleep: r.sleep, log: r.log }), false);
  assert.equal(r.calls.length, 1, "asked for another page after has_more was false");
});

test("the log never carries a recipient, a subject or an id", async () => {
  const list = [
    email(REMINDERS, "bounced", HOUR), email(REMINDERS, "delivered", HOUR),
    email("Someone <odd sender>", "delivered", HOUR), email(AUTH, "failed", 9 * DAY),
  ];
  const r = stubResend([page(list, false)]);
  await checkEmailHealth({ key: "re_test", nowMs: NOW, get: r.get, sleep: r.sleep, log: r.log });
  const out = r.lines.join("\n");
  assert.ok(r.lines.length >= 2, "nothing was logged, so this test proves nothing");
  for (const e of list) {
    assert.ok(!out.includes(e.to[0]), `a recipient reached the log: ${e.to[0]}`);
    assert.ok(!out.includes(e.subject), "a subject reached the log");
    assert.ok(!out.includes(e.id), "an email id reached the log");
    assert.ok(!out.includes(e.message_id), "a message id reached the log");
  }
  assert.doesNotMatch(out, /gmail\.com|Secret subject|4ef9a417/);
  assert.match(out, /from=unknown /, "a sender that isn't an address was printed as given");
});

test("the pages are spaced at least 600ms apart, never before the first", async () => {
  const recent = Array.from({ length: 3 }, (_, i) => email(REMINDERS, "delivered", i * HOUR));
  const r = stubResend([page(recent, true), page(recent, true), page(recent, false)]);
  await checkEmailHealth({ key: "re_test", nowMs: NOW, get: r.get, sleep: r.sleep, log: r.log });
  assert.ok(PAGE_GAP_MS >= 600);
  assert.deepEqual(r.order, ["get", `sleep ${PAGE_GAP_MS}`, "get", `sleep ${PAGE_GAP_MS}`, "get"],
    "page requests went out back to back against the cron's own rate limit");
});

test("the default wait really waits", async () => {
  // The stub above proves the call is made; this proves the call does
  // something. Two pages, real timers.
  const r = stubResend([page([email(REMINDERS, "delivered", HOUR)], true), page([], false)]);
  const at: number[] = [];
  const get = async (url: string, init: RequestInit) => (at.push(Date.now()), r.get(url, init));
  await checkEmailHealth({ key: "re_test", nowMs: NOW, get, log: r.log });
  assert.equal(at.length, 2);
  assert.ok(at[1] - at[0] >= 590, `pages were ${at[1] - at[0]}ms apart`);
});

test("at most five pages are read, and a week that doesn't fit says so", async () => {
  const recent = Array.from({ length: 3 }, (_, i) => email(REMINDERS, "delivered", i * HOUR));
  const r = stubResend([page(recent, true)]);
  const ok = await checkEmailHealth({ key: "re_test", nowMs: NOW, get: r.get, sleep: r.sleep, log: r.log });
  assert.equal(MAX_PAGES, 5);
  assert.equal(r.calls.length, 5, "an endless has_more was followed past the cap");
  assert.equal(ok, true, "the mail that was read still has a verdict");
  assert.ok(r.lines.some((l) => l.includes("pages=5 window=partial")), r.lines.join("\n"));
});

test("no key, a refusal, a timeout or a strange body is unknown", async () => {
  const run = async (pages: { status?: number; body: unknown }[], noKey = false) => {
    const r = stubResend(pages);
    const ok = await checkEmailHealth({ key: noKey ? undefined : "re_test", nowMs: NOW, get: r.get, sleep: r.sleep, log: r.log });
    return { ok, r };
  };

  const none = await run([page([], false)], true);
  assert.equal(none.ok, null);
  assert.equal(none.r.calls.length, 0, "asked Resend with no key");
  assert.ok(none.r.lines.some((l) => l.includes("RESEND_API_KEY is not set")));

  // What Resend answers a key made with sending_access.
  const restricted = await run([{
    status: 401,
    body: { statusCode: 401, message: "This API key is restricted to only send emails", name: "restricted_api_key" },
  }]);
  assert.equal(restricted.ok, null, "a key that can't list mail read as bouncing or as healthy");
  assert.ok(restricted.r.lines.some((l) => l.startsWith("[health/email] unknown: resend answered 401 on page 1: {")),
    restricted.r.lines.join("\n"));

  // What Resend answered a key that isn't one, tried from a dev server.
  const invalid = await run([{
    status: 400,
    body: { statusCode: 400, message: "API key is invalid", name: "validation_error" },
  }]);
  assert.equal(invalid.ok, null);
  assert.ok(invalid.r.lines.some((l) => l.startsWith("[health/email] unknown: resend answered 400 on page 1: {")));

  // A refusal on a later page is still unknown, not a verdict on the first.
  const second = await run([page([email(REMINDERS, "bounced", HOUR)], true), { status: 429, body: "slow down" }]);
  assert.equal(second.ok, null);

  assert.equal((await run([{ body: "<html>gateway</html>" }])).ok, null);
  assert.equal((await run([{ body: { object: "list" } }])).ok, null);
  assert.equal((await run([page([{ from: REMINDERS, last_event: "bounced" }], false)])).ok, null);

  const lines: string[] = [];
  const timedOut = await checkEmailHealth({
    key: "re_test", nowMs: NOW, log: (l) => void lines.push(l),
    get: async () => { throw Object.assign(new Error("https://api.resend.com/emails?after=4ef9a417"), { name: "RequestTimeoutError" }); },
  });
  assert.equal(timedOut, null);
  assert.deepEqual(lines, ["[health/email] unknown: RequestTimeoutError on page 1"],
    "a thrown error's message — which can carry the cursor id — reached the log");
});

test("a Resend error body is logged cut short and without an address or id", () => {
  const body = `{"message":"no such email 4ef9a417-02e9-4d39-ad75-000000000001 for student@gmail.com","ref":"65f1c0ffee00ab12cd34ef56"}${"x".repeat(400)}`;
  const out = loggableBody(body);
  assert.ok(out.length <= 200);
  assert.doesNotMatch(out, /student@gmail\.com|4ef9a417|65f1c0ffee/);
  assert.match(out, /^\{"message":"no such email <id> for <address>","ref":"<id>"\}x+$/,
    "the redaction ate the words around what it took out");
  assert.equal(loggableBody('{"name":"restricted_api_key","statusCode":401}'), '{"name":"restricted_api_key","statusCode":401}');
});

// ── the route ──────────────────────────────────────────────────────────────

test("the route answers only `ok`, always 200, cached, and checks once per ten minutes", async () => {
  const saved = process.env.RESEND_API_KEY;
  delete process.env.RESEND_API_KEY;
  const real = console.log;
  const lines: string[] = [];
  console.log = (...args: unknown[]) => void lines.push(args.map(String).join(" "));
  try {
    const { GET } = await import("../app/api/health/email/route");
    const first = await GET();
    assert.equal(first.status, 200);
    assert.equal(first.headers.get("cache-control"), "public, s-maxage=3600");
    const body = await first.json();
    assert.deepEqual(Object.keys(body), ["ok"], "the body carries more than the boolean");
    assert.equal(body.ok, null);
    const second = await GET();
    assert.deepEqual(await second.json(), { ok: null });
    assert.equal(lines.filter((l) => l.startsWith("[health/email]")).length, 1,
      "the second request checked again instead of answering from the last check");
  } finally {
    console.log = real;
    if (saved !== undefined) process.env.RESEND_API_KEY = saved;
  }
});

test("the route is dynamic, reads no request, and logs through the counts only", () => {
  const route = withoutComments(src(ROUTE));
  assert.match(route, /^export const dynamic = "force-dynamic";$/m,
    "without it the build may run the handler once and serve that answer for ever");
  assert.match(route, /export async function GET\(\)/, "the handler takes the request, so a query string could reach it");

  // The lib reads `id` for the cursor and nothing else about an email's
  // identity; it never needs a recipient or a subject at all.
  const lib = withoutComments(src(LIB));
  for (const code of [route, lib]) {
    assert.doesNotMatch(code, /\.(to|subject|message_id)\b|\[\s*["'](to|subject|message_id)["']\s*\]/,
      "the health check reads a recipient or a subject");
  }
  // What each log call prints: the `${…}` inside a template, or the whole
  // argument when it isn't one. None of it may be an email, its id, the
  // cursor, the URL that carries the cursor, or Resend's body unredacted.
  let calls = 0;
  for (const m of lib.matchAll(/\blog\(/g)) {
    calls++;
    const args = lib.slice(m.index + 3, closeParen(lib, m.index + 3));
    const printed = args.trimStart().startsWith("(`")
      ? [...args.matchAll(/\$\{([^}]*)\}/g)].map((x) => x[1])
      : [args];
    for (const expr of printed) {
      assert.doesNotMatch(expr.replace(/\bloggableBody\(text\)/g, ""),
        /\.(id|to|subject|message_id)\b|\b(cursor|url|last|body|data|e\.\w+)\b|\bemails\b(?!\.length)|\btext\b(?!\.length)/,
        `a log line prints something about an email: log${args}`);
    }
  }
  assert.ok(calls >= 5, `only ${calls} log calls found — the scan is not reading the file`);
  assert.doesNotMatch(lib + route, /console\.(log|info|warn|error)\([^)]*\b(to|subject)\b/);
});

// ── the workflow ───────────────────────────────────────────────────────────

/** The job's shell script, as the YAML `run: |` block holds it. */
function runScript(yaml: string): string {
  const lines = yaml.split("\n");
  const at = lines.findIndex((l) => /^\s*run:\s*\|\s*$/.test(l));
  assert.ok(at >= 0, "no run: | block in the workflow");
  const body: string[] = [];
  let indent = -1;
  for (const l of lines.slice(at + 1)) {
    if (l.trim() === "") { body.push(""); continue; }
    const lead = l.length - l.trimStart().length;
    if (indent < 0) indent = lead;
    if (lead < indent) break;
    body.push(l.slice(indent));
  }
  return body.join("\n");
}

test("the workflow runs daily after the cron, and by hand, against the route", () => {
  const yaml = src(WORKFLOW);
  assert.match(yaml, /^\s+schedule:\s*\n\s+- cron: "37 15 \* \* \*"\s*$/m);
  assert.match(yaml, /^\s+workflow_dispatch:\s*$/m);
  assert.match(yaml, /^\s+timeout-minutes: 3\s*$/m);
  assert.match(yaml, /runs-on: ubuntu-latest/);
  const script = runScript(yaml);
  assert.match(script, /curl [^\n]*--max-time 60[^\n]*https:\/\/stydra\.xyz\/api\/health\/email\b/);
  assert.match(script, /jq -r '\.ok'/);
  // jq's `//` alternative treats false like null — `.ok // "x"` turns the
  // one alarm into a missing value.
  assert.doesNotMatch(script, /jq[^\n]*\/\//, "jq's `//` reads false as missing");
});

test("the workflow fails on false and on nothing else", () => {
  // Read off the text as well as run below, so a machine without jq still
  // holds the one rule that matters.
  const script = runScript(src(WORKFLOW));
  const arms = [...script.matchAll(/^\s*([^\s()]+)\)\s*$([\s\S]*?);;/gm)].map((m) => ({ label: m[1], body: m[2] }));
  assert.deepEqual(arms.map((a) => a.label), ["true", "false", "null", "*"]);
  for (const a of arms) {
    assert.equal(/exit 1\b/.test(a.body), a.label === "false", `the ${a.label} arm ${a.label === "false" ? "doesn't fail" : "fails"} the run`);
  }
  assert.equal(script.match(/exit 1\b/g)?.length, 1, "a second way to fail the run");
  assert.match(arms[1].body, /::error title=Stydra reminder emails are bouncing::/);
  assert.match(arms[1].body, /reputation/);
  assert.match(arms[1].body, /vercel logs --query \\"health\/email\\"/);
  assert.match(arms[1].body, /Postmaster/);
  assert.match(arms[2].body, /::warning[^\n]*sending-only/);
});

const hasJq = spawnSync("jq", ["--version"]).status === 0;

test("the workflow's script, run against each answer", { skip: !hasJq && "jq is not installed" }, () => {
  const script = runScript(src(WORKFLOW));
  const dir = mkdtempSync(join(tmpdir(), "email-health-"));
  try {
    // A curl that writes FAKE_BODY where -o says and prints FAKE_STATUS for -w,
    // or fails the way a timeout does.
    writeFileSync(join(dir, "curl"), [
      "#!/bin/bash",
      'out=""',
      'while [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift 2;; *) shift;; esac; done',
      'if [ "$FAKE_EXIT" != "0" ]; then printf 000; exit "$FAKE_EXIT"; fi',
      'printf "%s" "$FAKE_BODY" > "$out"',
      'printf "%s" "$FAKE_STATUS"',
    ].join("\n"));
    chmodSync(join(dir, "curl"), 0o755);
    const run = (status: string, body: string, exit = "0") => {
      // GitHub runs `run:` as `bash --noprofile --norc -eo pipefail`. A bare
      // environment, so nothing from this machine's reaches the script.
      const r = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", script], {
        cwd: dir,
        env: {
          NODE_ENV: "test", PATH: `${dir}:${process.env.PATH}`,
          FAKE_STATUS: status, FAKE_BODY: body, FAKE_EXIT: exit,
        },
        encoding: "utf8",
      });
      return { code: r.status, out: r.stdout };
    };

    const healthy = run("200", '{"ok":true}');
    assert.equal(healthy.code, 0);
    assert.doesNotMatch(healthy.out, /::(error|warning)/);

    const bouncing = run("200", '{"ok":false}');
    assert.equal(bouncing.code, 1, "bouncing mail didn't fail the run, so nobody is emailed");
    assert.match(bouncing.out, /^::error title=Stydra reminder emails are bouncing::/m);

    const unknown = run("200", '{"ok":null}');
    assert.equal(unknown.code, 0, "unknown was treated as bouncing");
    assert.match(unknown.out, /^::warning /m);

    for (const [status, body, exit] of [["503", "", "0"], ["404", "<html>", "0"], ["000", "", "28"], ["200", "{}", "0"], ["200", "not json", "0"]]) {
      const r = run(status, body, exit);
      assert.equal(r.code, 0, `${status} ${body} failed the run`);
      assert.match(r.out, /^::warning /m, `${status} ${body} passed silently`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
