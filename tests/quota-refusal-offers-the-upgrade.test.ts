/**
 * A refusal that says "upgrade" has to arrive with the upgrade to press.
 *
 * /notes can refuse a generation for a spent pack quota from two independent
 * places, and they are not two readings of one fact — they are two round trips
 * against two different clients:
 *
 *   - the browser's own courtesy check, `readAllowance` before the fetch; and
 *   - `enforceGenerateQuota` inside /api/generate, which has the service role
 *     and the last word.
 *
 * Both end at the same sentence — the local branch writes
 * `t("upload.errQuotaFree", …)` and the route sends `quota_packs_free`, which
 * `CODE_KEYS` maps to that same key — so a student meets identical words either
 * way. But the upgrade control is drawn from one piece of state, and the screen
 * raised it from only the first of the two. Every path the courtesy check is
 * blind on therefore printed "You've used all 3 free packs this month. Upgrade
 * to Pro for unlimited packs" with nothing on the screen to press, and the
 * courtesy check is blind more often than it looks: it is skipped whole when
 * the session read hasn't handed over a user id, it stands down when either of
 * its two supabase reads fails, and it cannot see a pack spent in another tab
 * between its count and the route's. Part A below measures all three against a
 * stub PostgREST rather than asserting them from memory.
 *
 * THE RULE, and it is one rule holding over both channels:
 *
 *     the upgrade is offered exactly when the sentence shown is the one that
 *     tells the student to upgrade — never for any other refusal.
 *
 * The second half is not decoration. A fair-use 429 reaches the same line, and
 * upgrading does not lift a fair-use cap, so selling the upgrade there would be
 * a lie; components/UpgradePrompt.tsx says so in its own docblock. Part C runs
 * the screen's compiled guard over every code in the real `CODE_KEYS` table, so
 * a blanket raise fails as loudly as no raise at all.
 *
 * Nothing here restates the screen's logic. The two conditions are lifted out
 * of app/notes/page.tsx as source text — every `if` head enclosing each place
 * the screen raises the offer — and compiled, so the test asks the shipped
 * expression what it does. The sentences are measured by calling the real
 * `apiErrorMessage` with an echoing `t`, and the premise by calling the real
 * `readAllowance` and the real `enforceGenerateQuota` against a stub PostgREST.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { src, block, blockEnd, closeParen, skipString } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { readApi, apiErrorMessage, type ApiFailure } from "../lib/api-response";
import { readAllowance, type Allowance } from "../lib/usage-month";
import { PLAN_PACK_QUOTA } from "../lib/plan";

const NOTES = withoutComments(src("app/notes/page.tsx"));
const API = withoutComments(src("lib/api-response.ts"));

/** A `t` that hands back the key, so a "sentence" here is the key it resolved to. */
const echo = (key: string) => key;

/* ------------------------------------------------------------------ *
 * Lifting the screen's two guards out of the source.
 * ------------------------------------------------------------------ */

/**
 * The open braces enclosing `to`, outermost first, quotes stepped over.
 *
 * Forwards rather than backwards on purpose: walking back from a position
 * cannot tell a `}` inside a string from one that closes a block, and this file
 * is scanning a function whose body holds both.
 */
function enclosingBraces(source: string, from: number, to: number): number[] {
  const stack: number[] = [];
  for (let i = from; i < to; i++) {
    const c = source[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(source, i); continue; }
    if (c === "{") stack.push(i);
    else if (c === "}") stack.pop();
  }
  return stack;
}

/**
 * The condition of the `if` whose block opens at `brace`, or null when that
 * block is something else — a `try`, a function body, an `else`.
 *
 * Matched by the `)` sitting immediately before the `{` rather than by
 * proximity, so `if (a) foo(); {` and a `)` belonging to some earlier call both
 * read as no head. `else if` is found by the same search: the `if` is the same
 * token.
 */
function ifHead(source: string, brace: number): string | null {
  const before = source.slice(0, brace);
  for (const m of [...before.matchAll(/\bif\s*\(/g)].reverse()) {
    const open = m.index + m[0].length - 1;
    const close = closeParen(source, open);
    if (close <= brace && source.slice(close, brace).trim() === "") {
      return source.slice(open + 1, close - 1);
    }
  }
  return null;
}

/** The `{…}` body of every `async function` declared in `source`. */
function asyncFunctionBodies(source: string): { open: number; end: number }[] {
  const out: { open: number; end: number }[] = [];
  for (const m of source.matchAll(/\basync function\s+\w+\s*\(/g)) {
    const open = source.indexOf("{", closeParen(source, m.index + m[0].length - 1));
    if (open < 0) continue;
    out.push({ open, end: blockEnd(source, open) });
  }
  return out;
}

/** The one function on this screen that asks /api/generate for a pack. */
const FLOW = (() => {
  const hits = asyncFunctionBodies(NOTES).filter((f) =>
    NOTES.slice(f.open, f.end).includes('"/api/generate"')
  );
  assert.equal(hits.length, 1, "expected exactly one function on /notes to call /api/generate");
  return hits[0];
})();

const FETCH_AT = NOTES.indexOf('"/api/generate"', FLOW.open);

/** `raw` split on its top-level commas, quotes and nesting stepped over. */
function argList(raw: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(raw, i); continue; }
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (c === "," && depth === 0) { out.push(raw.slice(start, i).trim()); start = i + 1; }
  }
  out.push(raw.slice(start).trim());
  return out;
}

/**
 * The one function on this screen that writes the upgrade prompt's state.
 *
 * Both halves of the red box — the sentence and whether the upgrade sits under
 * it — go through a single writer, so that the offer cannot outlive the
 * sentence that earned it; tests/upgrade-offer-follows-the-sentence.test.ts
 * holds that rule. Found here by the setter it owns rather than by its name, so
 * renaming it does not quietly empty this scan instead of failing it.
 */
const WRITER = (() => {
  const found: { name: string; open: number; end: number }[] = [];
  for (const m of NOTES.matchAll(/\bfunction (\w+)\s*\([^)]*\)\s*\{/g)) {
    const open = m.index + m[0].length - 1;
    const end = blockEnd(NOTES, open);
    if (/\bsetQuota\(/.test(NOTES.slice(open, end))) found.push({ name: m[1], open, end });
  }
  // The component itself contains every one of them; what is wanted is the
  // innermost, the one holding no other candidate.
  const inner = found.filter((f) => !found.some((g) => g !== f && g.open > f.open && g.end < f.end));
  assert.equal(inner.length, 1, `functions writing the upgrade state: ${inner.map((f) => f.name).join(", ")}`);
  return inner[0];
})();

/** Every place the generation flow raises the upgrade prompt's state. */
const RAISES = (() => {
  const out: number[] = [];
  // Through the writer, carrying the offer …
  for (const m of NOTES.matchAll(new RegExp(`\\b${WRITER.name}\\(`, "g"))) {
    if (m.index <= FLOW.open || m.index >= FLOW.end) continue;
    const open = m.index + m[0].length - 1;
    const last = argList(NOTES.slice(open + 1, closeParen(NOTES, open) - 1)).slice(-1)[0];
    if (last === '"free"') out.push(m.index);
  }
  // … or past it, which is the other way this screen could get it wrong.
  for (const m of NOTES.matchAll(/\bsetQuota\(\s*"free"\s*\)/g)) {
    if (m.index > FLOW.open && m.index < FLOW.end) out.push(m.index);
  }
  return out.sort((a, b) => a - b);
})();

/**
 * A raise, with the condition that has to hold for it and the sentence set
 * beside it — all three read off the source rather than assumed.
 */
function raiseAt(at: number) {
  const braces = enclosingBraces(NOTES, FLOW.open, at);
  const conds = braces.map((b) => ifHead(NOTES, b)).filter((h): h is string => h !== null);
  const open = NOTES.indexOf("(", at);
  const parts = argList(NOTES.slice(open + 1, closeParen(NOTES, open) - 1));
  const sentence = parts[0].match(/^t\("([\w.]+)"/);
  return { conds, parts, sentence: sentence?.[1] ?? null };
}

test("the flow raises the upgrade from both of the places that can refuse it", () => {
  // The defect this file exists for: there used to be one of these, before the
  // fetch. A refusal that arrives from the route is the same refusal.
  assert.equal(RAISES.length, 2, "places the generation flow offers the upgrade");
  assert.ok(RAISES[0] < FETCH_AT, "one raise belongs to the local check, before the request");
  assert.ok(RAISES[1] > FETCH_AT, "and one to the answer the route sends back");
});

const LOCAL = raiseAt(RAISES[0]);
const REMOTE = raiseAt(RAISES[1]);

/** The key both channels have to land on for the upgrade to be honest. */
const UPGRADE_KEY = LOCAL.sentence;

test("the local refusal names a sentence, and it is the one this file is about", () => {
  assert.ok(UPGRADE_KEY, "the local branch sets an error message");
  assert.ok(LOCAL.conds.length >= 2, "and it is guarded, not unconditional");
  assert.ok(REMOTE.conds.length >= 2, "so is the remote one — a blanket raise is the other bug");
});

test("the remote refusal shows the words the code table gave it", () => {
  // Part C measures the remote sentence by calling apiErrorMessage itself. That
  // only stands for the screen if the screen shows what apiErrorMessage
  // returned, so the binding is checked here rather than assumed: an upgrade
  // prompt raised beside a different sentence — or beside none — is the same
  // contradiction as a sentence raised beside no upgrade.
  const shown = REMOTE.parts[0];
  assert.ok(shown, "the remote branch sets an error message");
  const from = NOTES.slice(FLOW.open, RAISES[1]).match(/\b(?:const|let)\s+(\w+)\s*=\s*apiErrorMessage\(/);
  assert.ok(from, "and that message is read out of the failure by apiErrorMessage");
  assert.equal(
    shown,
    from[1],
    `the sentence shown is "${shown}", not the one apiErrorMessage returned`
  );
});

type LocalGuard = (uid: string | null, allowance: Allowance | null, userPlan: string | null) => boolean;
type RemoteGuard = (r: { ok: boolean; code?: string }) => boolean;

/** Outermost condition first, so `allowance` short-circuits `allowance.used`. */
const conjunction = (conds: string[]) => conds.map((c) => `(${c})`).join(" && ");

const localRefuses = new Function(
  "uid",
  "allowance",
  "userPlan",
  `return Boolean(${conjunction(LOCAL.conds)});`
) as LocalGuard;

const remoteRaises = new Function("r", `return Boolean(${conjunction(REMOTE.conds)});`) as RemoteGuard;

/* ------------------------------------------------------------------ *
 * Part C — the code table. Which refusals may sell an upgrade.
 * ------------------------------------------------------------------ */

/** The real code → i18n key contract, read out of lib/api-response.ts. */
const CODE_KEYS = new Map<string, string>(
  [...block(API, API.indexOf("{", API.indexOf("const CODE_KEYS"))).matchAll(/(\w+):\s*"([\w.]+)"/g)]
    .map((m) => [m[1], m[2]] as [string, string])
);

const rng = (seed: number) => {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
};

/** A failure exactly as the browser reads one: parsed from a real Response. */
async function failureFor(code: string | undefined): Promise<ApiFailure & { ok: false }> {
  const body = JSON.stringify({
    error: "You've used all 3 free packs this month.",
    ...(code === undefined ? {} : { code }),
    vars: { quota: 3 },
  });
  const r = await readApi<unknown>(
    new Response(body, { status: 403, headers: { "Content-Type": "application/json" } })
  );
  assert.equal(r.ok, false);
  return r as ApiFailure & { ok: false };
}

test("the upgrade is offered for the quota refusal and for no other", async () => {
  assert.ok(CODE_KEYS.size > 20, `only ${CODE_KEYS.size} codes parsed — the scan missed the table`);
  const spelling = [...CODE_KEYS].filter(([, key]) => key === UPGRADE_KEY).map(([code]) => code);
  assert.equal(spelling.length, 1, `codes that mean "${UPGRADE_KEY}": ${spelling.join(", ")}`);

  const pick = rng(20260819);
  const junk = [undefined, "", "quota", "quota_packs", "QUOTA_PACKS_FREE", spelling[0] + "_"];
  for (let i = 0; i < 12; i++) junk.push(`code_${Math.floor(pick() * 1e6).toString(36)}`);

  let offered = 0;
  let withheld = 0;
  for (const code of [...CODE_KEYS.keys(), ...junk]) {
    const r = await failureFor(code);
    const sentence = apiErrorMessage(r, echo, "errors.failed");
    // The rule, at the granularity of a single reply: the control and the words
    // are the same claim, so they agree or the screen contradicts itself.
    assert.equal(
      remoteRaises(r),
      sentence === UPGRADE_KEY,
      `code ${String(code)} says "${sentence}" — upgrade offered: ${remoteRaises(r)}`
    );
    if (remoteRaises(r)) offered++;
    else withheld++;
  }
  assert.equal(offered, 1, "exactly one code in the whole table sells the upgrade");
  assert.ok(withheld > 20, "and the rest are refusals upgrading would not lift");

  // Named, because these are the two that are most tempting to lump in: a fair
  // use cap is not a paywall and no payment clears it.
  for (const rate of ["rate_burst", "rate_month"]) {
    assert.ok(CODE_KEYS.has(rate), `${rate} should be in the table`);
    assert.equal(remoteRaises(await failureFor(rate)), false, `${rate} must not sell an upgrade`);
  }
});

/* ------------------------------------------------------------------ *
 * Part A — the premise, measured. A stub PostgREST behind both real clients.
 * ------------------------------------------------------------------ */

let profileRows: Record<string, unknown>[] = [];
let usageCount = 0;
let failProfiles = false;
let failUsage = false;

const server: Server = createServer((req, res) => {
  const usage = (req.url ?? "").includes("api_usage");
  if (usage ? failUsage : failProfiles) {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end('{"message":"boom"}');
    return;
  }
  if (usage) {
    // An exact head-count: PostgREST puts the total in Content-Range.
    res.writeHead(200, { "Content-Type": "application/json", "Content-Range": `0-0/${usageCount}` });
    res.end("[]");
    return;
  }
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify(profileRows));
});

let browser: SupabaseClient;
let enforceGenerateQuota: typeof import("../lib/rate-limit")["enforceGenerateQuota"];

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  // Set before the import: lib/rate-limit reads these when it builds a client.
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "stub-key";
  browser = createClient(`http://127.0.0.1:${port}`, "stub-key");
  ({ enforceGenerateQuota } = await import("../lib/rate-limit"));
});

after(() => server.close());

/** How a profile can read, including the two shapes that have no plan in them. */
const PROFILE: Record<string, Record<string, unknown>[]> = {
  free: [{ plan: "free" }],
  pro: [{ plan: "pro" }],
  max: [{ plan: "max" }],
  legend: [{ plan: "legend" }],
  blank: [{}],
  missing: [],
};

type World = {
  profile: keyof typeof PROFILE;
  used: number;
  hasUid: boolean;
  planRead: "ok" | "down";
  countRead: "ok" | "down";
};

const WORLDS: World[] = (() => {
  const out: World[] = [];
  for (const profile of Object.keys(PROFILE) as (keyof typeof PROFILE)[])
    for (const used of [0, 1, 2, 3, 4, 5])
      for (const hasUid of [true, false])
        for (const planRead of ["ok", "down"] as const)
          for (const countRead of ["ok", "down"] as const)
            out.push({ profile, used, hasUid, planRead, countRead });
  // Seeded shuffle: the order a failure is reported in stays the same run to run.
  const pick = rng(20260819);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(pick() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
})();

/** The route's own answer. Its reads are healthy; it is a separate round trip. */
const serverAnswers = new Map<string, (ApiFailure & { ok: false }) | null>();
async function serverAnswer(w: World) {
  const key = `${w.profile}|${w.used}`;
  if (!serverAnswers.has(key)) {
    profileRows = PROFILE[w.profile];
    usageCount = w.used;
    failProfiles = false;
    failUsage = false;
    const res = await enforceGenerateQuota(
      new Request("http://localhost/api/generate", {
        method: "POST",
        headers: { Authorization: "Bearer stub-jwt" },
      }),
      "user-1"
    );
    serverAnswers.set(key, res ? ((await readApi<unknown>(res)) as ApiFailure & { ok: false }) : null);
  }
  return serverAnswers.get(key)!;
}

/** What the browser's own check can see, with this world's two reads. */
async function localRead(w: World) {
  if (!w.hasUid) return { allowance: null, plan: null };
  profileRows = PROFILE[w.profile];
  usageCount = w.used;
  failProfiles = w.planRead === "down";
  failUsage = w.countRead === "down";
  const { allowance, plan } = await readAllowance(browser, "user-1", "generate", PLAN_PACK_QUOTA);
  failProfiles = false;
  failUsage = false;
  return { allowance, plan };
}

test("neither channel refuses a lecture the other would have allowed", async () => {
  // The premise underneath everything below: the two counts are two round
  // trips, and where both can be taken they have to come out the same. A screen
  // that refuses what the route would have run costs a free student a pack they
  // still had; one that lets through what the route refuses is where the whole
  // problem starts.
  let refused = 0;
  let allowed = 0;
  for (const w of WORLDS) {
    if (!w.hasUid || w.planRead === "down" || w.countRead === "down") continue;
    const { allowance, plan } = await localRead(w);
    const reply = await serverAnswer(w);
    const here = localRefuses("user-1", allowance, plan);
    assert.equal(
      here,
      reply !== null,
      `${w.profile} with ${w.used} used: screen refuses ${here}, route refuses ${reply !== null}`
    );
    if (here) {
      refused++;
      // And about the same number, so the two sentences read identically.
      assert.equal(reply!.vars?.quota, allowance!.quota);
    } else allowed++;
  }
  assert.ok(refused >= 6, `only ${refused} refused worlds — the corpus never meets the cap`);
  assert.ok(allowed >= 20, `only ${allowed} allowed worlds`);
});

test("a refusal that says upgrade arrives with the upgrade, whichever side raised it", async () => {
  let locally = 0;
  let blindly = 0;
  let noUid = 0;
  let quiet = 0;

  for (const w of WORLDS) {
    const { allowance, plan } = await localRead(w);
    const reply = await serverAnswer(w);

    // The screen, in order: the courtesy check, then the route's answer.
    let sentence: string | null = null;
    let upgrade = false;
    if (localRefuses(w.hasUid ? "user-1" : null, allowance, plan)) {
      sentence = LOCAL.sentence;
      upgrade = true; // this raise is the one lifted from before the fetch
      locally++;
    } else if (reply) {
      sentence = apiErrorMessage(reply, echo, "errors.failed");
      upgrade = remoteRaises(reply);
      if (!w.hasUid) noUid++;
      else if (allowance === null) blindly++;
    } else {
      quiet++;
    }

    assert.equal(
      upgrade,
      sentence === UPGRADE_KEY,
      `${w.profile}/${w.used} uid:${w.hasUid} plan:${w.planRead} count:${w.countRead} — ` +
        `said ${sentence}, upgrade ${upgrade}`
    );
  }

  // Discrimination: the corpus has to contain the shapes the rule is about, or
  // it passes by never reaching them.
  assert.ok(locally >= 6, `${locally} worlds refused by the local check`);
  assert.ok(noUid >= 4, `${noUid} worlds where the session had no id and only the route refused`);
  assert.ok(blindly >= 4, `${blindly} worlds where a supabase read failed and only the route refused`);
  assert.ok(quiet >= 20, `${quiet} worlds with nothing to refuse`);
});
