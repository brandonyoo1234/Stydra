/**
 * The subject typed at onboarding, and the pack /upload builds from it.
 *
 * Step 2 asks "What are you studying?" and sends the answer to /upload, where
 * topic mode builds a pack from it without a second press. The type check sees
 * none of what can go wrong across that hop:
 *
 *  - the subject is the student's own words, and a query string is recorded
 *    in `funnel_events.path` on every page view, so it must not ride in one;
 *  - the start spends a generation — a third of a free month — so it happens
 *    once: the stash is taken as it is read, and a ref latches the start;
 *  - it is written on the shared school computer this app keeps being written
 *    for, so the next student must not open /upload and find a pack already
 *    being built on somebody else's subject;
 *  - /upload without `?draft=topic` must behave exactly as it did, whatever
 *    the store happens to hold.
 *
 *  - once taken, the subject exists nowhere but on the page that took it, so
 *    every way out of that page's reads — a count that failed, a plan that
 *    didn't come back, a read that threw, a `getUser()` that named nobody —
 *    ends with it on screen, started or held with Generate focused;
 *  - the reads can take seconds, and a student who moved in that time (another
 *    tab, notes typed, an edit to the subject) is left alone rather than
 *    started over, both before the subject is taken and after.
 *
 * The first half runs lib/pending-topic.ts against a fake store, and its carry
 * rules against the real `readAllowance` over a stub PostgREST. The second
 * half reads the two screens, because "only under the mark" and "only once"
 * are facts about where a call sits, and nothing about the call itself.
 */
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  PENDING_TOPIC_MAX_AGE_MS,
  carryAfterRead,
  carryFromArrival,
  carryOnFire,
  clearPendingTopic,
  savePendingTopic,
  settleCarriedTopic,
  takePendingTopic,
  takePendingTopicForSession,
  type Carrier,
  type CarryScreen,
} from "../lib/pending-topic";
import { readAllowance } from "../lib/usage-month";
import { PLAN_PACK_QUOTA } from "../lib/plan";
import { scopedKey } from "../lib/user-scope";
import { block, closeParen, sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const USER = "8f14e45f-ceea-467a-9f4d-4e0b3f0a1a11";
const OTHER = "b1946ac9-2eb1-4a7d-9c6e-9f1a7a2b3c4d";
const MINE = scopedKey("stydra-pending-topic", USER)!;
const SUBJECT = "AP Biology: cell respiration";

/** Node has no Web Storage. `fail` is the private window: every call throws. */
function installStorage(): { store: Map<string, string>; fail: (on: boolean) => void } {
  const store = new Map<string, string>();
  let failing = false;
  const guard = () => {
    if (failing) throw new DOMException("denied", "SecurityError");
  };
  const fake = {
    getItem: (k: string) => (guard(), store.get(k) ?? null),
    setItem: (k: string, v: string) => (guard(), void store.set(k, String(v))),
    removeItem: (k: string) => (guard(), void store.delete(k)),
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(globalThis, "localStorage", { value: fake, configurable: true });
  return { store, fail: (on) => void (failing = on) };
}

let storage = installStorage();
beforeEach(() => {
  storage = installStorage();
});

// ── lib/pending-topic.ts ────────────────────────────────────────────────────

test("the subject typed at onboarding is the subject /upload gets", () => {
  assert.equal(savePendingTopic(USER, `  ${SUBJECT} `), true);
  assert.ok(storage.store.has(MINE), "under this account's key, not a shared one");
  assert.equal(takePendingTopic(USER), SUBJECT, "trimmed, as /upload sends it");
});

test("the next student on the same computer does not inherit the subject", () => {
  savePendingTopic(USER, SUBJECT);

  assert.equal(takePendingTopic(OTHER), null);
  assert.equal(takePendingTopic(USER), SUBJECT, "and the first student still has theirs");
});

test("nothing is stashed without an account to key it to", () => {
  assert.equal(savePendingTopic(null, SUBJECT), false);
  assert.equal(savePendingTopic(undefined, SUBJECT), false);
  assert.equal(storage.store.size, 0);
  assert.equal(takePendingTopic(null), null);
});

test("taking it clears it, so a reload or the back button cannot start a second pack", () => {
  savePendingTopic(USER, SUBJECT);

  assert.equal(takePendingTopic(USER), SUBJECT);
  assert.equal(storage.store.has(MINE), false, "gone from the store on the first read");
  assert.equal(takePendingTopic(USER), null);
});

test("a stash older than its lifetime is not acted on, and is cleared all the same", () => {
  storage.store.set(MINE, JSON.stringify({ topic: SUBJECT, savedAt: Date.now() - PENDING_TOPIC_MAX_AGE_MS - 1_000 }));
  assert.equal(takePendingTopic(USER), null);
  assert.equal(storage.store.has(MINE), false);

  // Unknown age is not enough to spend a pack either.
  storage.store.set(MINE, JSON.stringify({ topic: SUBJECT }));
  assert.equal(takePendingTopic(USER), null);

  // And one just inside the window still carries.
  storage.store.set(MINE, JSON.stringify({ topic: SUBJECT, savedAt: Date.now() - PENDING_TOPIC_MAX_AGE_MS + 5_000 }));
  assert.equal(takePendingTopic(USER), SUBJECT);
});

test("what the store hands back is checked, not trusted", () => {
  for (const raw of ["not json", "null", JSON.stringify({ topic: 42, savedAt: Date.now() }), JSON.stringify({ topic: "A", savedAt: Date.now() }), JSON.stringify({ topic: "x".repeat(201), savedAt: Date.now() })]) {
    storage.store.set(MINE, raw);
    assert.equal(takePendingTopic(USER), null, raw.slice(0, 40));
    assert.equal(storage.store.has(MINE), false, `cleared even when refused: ${raw.slice(0, 40)}`);
  }
});

test("a subject the route would refuse is not stashed", () => {
  assert.equal(savePendingTopic(USER, ""), false);
  assert.equal(savePendingTopic(USER, " A "), false);
  assert.equal(savePendingTopic(USER, "x".repeat(201)), false);
  assert.equal(storage.store.size, 0);
});

test("a store that throws costs the head start and nothing else", () => {
  savePendingTopic(USER, SUBJECT);
  storage.fail(true);

  assert.doesNotThrow(() => takePendingTopic(USER));
  assert.equal(takePendingTopic(USER), null);
  assert.equal(savePendingTopic(USER, SUBJECT), false, "and says so, so onboarding sends them to plain /upload");
  assert.doesNotThrow(() => clearPendingTopic(USER));
});

test("clearing forgets it without reading it, and only for this account", () => {
  savePendingTopic(USER, SUBJECT);
  savePendingTopic(OTHER, "Organic chemistry");

  clearPendingTopic(USER);

  assert.equal(takePendingTopic(USER), null);
  assert.equal(takePendingTopic(OTHER), "Organic chemistry");
});

// ── What /upload does with the subject once it has it ───────────────────────
//
// The real `readAllowance`, over a stub PostgREST, rather than hand-built
// answers: "a count error", "a null plan" and "a read that threw" are shapes
// that function produces, and a test that invents them can drift from it.

let planRead: "free" | "pro" | "down" | "shapeless" = "free";
let countRead: "ok" | "down" = "ok";

const postgrest: Server = createServer((req, res) => {
  const url = req.url ?? "";
  if (url.includes("/api_usage")) {
    if (countRead === "down") {
      // 500 rather than 503: postgrest-js retries a 503 after 1, 2 and 4 s,
      // and this is about what the answer is, not how long it takes.
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end('{"message":"count down"}');
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json", "Content-Range": "0-0/1" });
    res.end("[]");
    return;
  }
  if (planRead === "down") {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end('{"message":"plan down"}');
    return;
  }
  res.writeHead(200, { "Content-Type": "application/json" });
  // A 200 whose body is not the array a list read expects: the read does not
  // answer, it throws, and that is the way out w19 left without a word.
  res.end(planRead === "shapeless" ? "{}" : JSON.stringify([{ plan: planRead }]));
});

let client: SupabaseClient;

before(async () => {
  await new Promise<void>((resolve) => postgrest.listen(0, "127.0.0.1", resolve));
  const { port } = postgrest.address() as { port: number };
  client = createClient(`http://127.0.0.1:${port}`, "stub-key", {
    auth: { persistSession: false, autoRefreshToken: false },
  });
});

after(() => postgrest.close());

/** The mount's read, through the settle, and every carry it announced. */
async function mountRead(carried: string | null) {
  const settled: ("start" | "hold")[] = [];
  const read = settleCarriedTopic(
    readAllowance(client, USER, "generate", PLAN_PACK_QUOTA),
    carried,
    (carry) => settled.push(carry),
  );
  const answer = await read.then((a) => ({ ok: true as const, a }), (e: unknown) => ({ ok: false as const, e }));
  return { settled, answer };
}

test("a carried subject starts only when the plan and this month's count both came back", async () => {
  planRead = "free";
  countRead = "ok";
  const free = await mountRead(SUBJECT);
  assert.deepEqual(free.settled, ["start"]);
  assert.ok(free.answer.ok && free.answer.a.plan === "free" && free.answer.a.allowance?.used === 1);

  // An unlimited plan has no meter — a null allowance with the plan in it —
  // and that is an answer, not a failure.
  planRead = "pro";
  const pro = await mountRead(SUBJECT);
  assert.deepEqual(pro.settled, ["start"]);
  assert.ok(pro.answer.ok && pro.answer.a.plan === "pro" && pro.answer.a.allowance === null);
});

test("a count that failed holds the subject — it does not start on a guess", async () => {
  planRead = "free";
  countRead = "down";
  const { settled, answer } = await mountRead(SUBJECT);
  assert.ok(answer.ok && answer.a.error, "the stub failed to fail the count");
  assert.deepEqual(settled, ["hold"]);
});

test("a plan read that failed holds the subject — a null plan is not an unlimited one", async () => {
  planRead = "down";
  countRead = "ok";
  const { settled, answer } = await mountRead(SUBJECT);
  assert.ok(answer.ok && answer.a.plan === null && answer.a.error === null,
    "readAllowance's shape for a failed plan read changed — carryAfterRead has to be re-read against it");
  assert.deepEqual(settled, ["hold"]);
});

test("a read that throws still holds the subject, and the throw still reaches the page", async () => {
  planRead = "shapeless";
  countRead = "ok";
  const { settled, answer } = await mountRead(SUBJECT);
  assert.equal(answer.ok, false, "the stub failed to make the read throw");
  // Held on the way out — the `finally` — so the effect that focuses Generate
  // hears about it. A branch after the `await` is exactly what a throw skips.
  assert.deepEqual(settled, ["hold"]);
});

test("without a carried subject the settle is the plain read and says nothing", async () => {
  for (const [p, c] of [["free", "ok"], ["free", "down"], ["down", "ok"], ["shapeless", "ok"]] as const) {
    planRead = p;
    countRead = c;
    const { settled, answer } = await mountRead(null);
    assert.deepEqual(settled, [], `${p}/${c}: plain /upload was told about a subject it never had`);
    const bare = await readAllowance(client, USER, "generate", PLAN_PACK_QUOTA).then(
      (a) => ({ ok: true as const, a }), (e: unknown) => ({ ok: false as const, e }));
    assert.equal(answer.ok, bare.ok, `${p}/${c}: the settle changed whether the read throws`);
    if (answer.ok && bare.ok) assert.deepEqual(answer.a, bare.a, `${p}/${c}: the settle changed the read's answer`);
  }
  planRead = "free";
  countRead = "ok";
});

test("the carry is decided once, when the read answers, and not before", async () => {
  const settled: string[] = [];
  let answer!: (v: { error: null; plan: string | null }) => void;
  const pending = new Promise<{ error: null; plan: string | null }>((resolve) => (answer = resolve));
  const read = settleCarriedTopic(pending, SUBJECT, (c) => settled.push(c));
  await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(settled, [], "settled before the reads answered");
  answer({ error: null, plan: "free" });
  await read;
  assert.deepEqual(settled, ["start"]);
});

test("carryAfterRead: start needs every answer; everything else holds", () => {
  assert.equal(carryAfterRead({ error: null, plan: "free" }), "start");
  assert.equal(carryAfterRead({ error: null, plan: "max" }), "start");
  assert.equal(carryAfterRead({ error: { message: "count down" }, plan: "free" }), "hold");
  assert.equal(carryAfterRead({ error: null, plan: null }), "hold");
  assert.equal(carryAfterRead({ error: { message: "both" }, plan: null }), "hold");
  assert.equal(carryAfterRead(null), "hold", "a read that threw");
});

/** `supabase.auth.getSession()`, answering as `userId` — or throwing. */
const sessionAs = (userId: string | null | Error) => async () => {
  if (userId instanceof Error) throw userId;
  return { data: { session: userId ? { user: { id: userId } } : null } };
};

test("a getUser() that named nobody still hands over the subject waiting for this session", async () => {
  savePendingTopic(USER, SUBJECT);
  assert.equal(await takePendingTopicForSession(sessionAs(USER)), SUBJECT);
  assert.equal(storage.store.has(MINE), false, "taken as it is read, like every other take");
});

test("with no session to key it to, nothing is taken and the stash is left to expire", async () => {
  savePendingTopic(USER, SUBJECT);
  assert.equal(await takePendingTopicForSession(sessionAs(null)), null);
  assert.equal(await takePendingTopicForSession(sessionAs(new Error("storage denied"))), null);
  assert.equal(storage.store.has(MINE), true);
  // And never somebody else's: the session is the key, as the user id was.
  assert.equal(await takePendingTopicForSession(sessionAs(OTHER)), null);
  assert.equal(takePendingTopic(USER), SUBJECT);
});

// ── The take itself, on every way out of the auth read ──────────────────────
//
// /upload's mount is `getUser().then(…).catch(carry.lookupFailed)`, with
// `carry.forUser(uid)` before the account guard (pinned against the page
// below). `mount` is that chain, run against the real carrier, so a way out
// that drops the subject fails here by what it does, not by how it reads.

/** The form a `?draft=topic` arrival first draws: the notes tab, empty. */
const ARRIVED: CarryScreen = { mode: "text", topicOpen: false, topic: "", notes: "", files: 0, youtube: "" };

/** A carrier wired as /upload wires it, recording what it did to the page. */
function carrierFor(opts: { arrival?: CarryScreen | null; session?: string | null | Error } = {}) {
  const did: string[] = [];
  const failures: unknown[] = [];
  let now: CarryScreen = { ...ARRIVED };
  let sessionReads = 0;
  const session = sessionAs(opts.session === undefined ? USER : opts.session);
  const carry = carryFromArrival({
    arrival: opts.arrival === undefined ? { ...ARRIVED } : opts.arrival,
    getSession: () => (sessionReads++, session()),
    screen: () => now,
    show: (subject) => void did.push(`show:${subject}`),
    keep: (subject) => void did.push(`keep:${subject}`),
    hold: () => void did.push("hold"),
    failed: (e) => void failures.push(e),
  });
  return {
    carry,
    did,
    failures,
    sessionReads: () => sessionReads,
    move: (to: Partial<CarryScreen>) => void (now = { ...now, ...to }),
  };
}

type Lookup = { data: { user: { id: string } | null } };
const answersAs = (id: string | null) => async (): Promise<Lookup> => ({ data: { user: id ? { id } : null } });
const throwsWith = (e: unknown) => async (): Promise<Lookup> => {
  throw e;
};
const ticks = () => new Promise((r) => setTimeout(r, 5));

/** /upload's mount chain; `after` is the page's work past the account guard. */
async function mount(carry: Carrier, getUser: () => Promise<Lookup>, after?: () => Promise<void>) {
  const settles: (string | null)[] = [];
  await getUser()
    .then(async ({ data }) => {
      const uid = data.user?.id ?? null;
      settles.push(carry.forUser(uid));
      if (!uid) return;
      await after?.();
    })
    .catch(carry.lookupFailed);
  // The user-less take is not awaited by the page either.
  await ticks();
  return settles;
}

test("a subject taken for the account goes on screen and waits on the allowance read", async () => {
  savePendingTopic(USER, SUBJECT);
  const c = carrierFor();
  assert.deepEqual(await mount(c.carry, answersAs(USER)), [SUBJECT], "the settle is not given the subject");
  assert.deepEqual(c.did, [`show:${SUBJECT}`]);
  assert.equal(storage.store.has(MINE), false);
  assert.deepEqual(c.failures, []);
});

test("getUser() without a user: the subject for this session is shown and held, never started", async () => {
  savePendingTopic(USER, SUBJECT);
  const c = carrierFor();
  assert.deepEqual(await mount(c.carry, answersAs(null)), [null], "a user-less arrival armed a start");
  assert.deepEqual(c.did, [`show:${SUBJECT}`, "hold"]);
  assert.equal(storage.store.has(MINE), false);
});

test("getUser() that throws: the lookup is logged, and the subject is still shown and held", async () => {
  for (const thrown of [new Error("fetch failed"), new TypeError("Load failed"), "a string", undefined]) {
    storage = installStorage();
    savePendingTopic(USER, SUBJECT);
    const c = carrierFor();
    assert.deepEqual(await mount(c.carry, throwsWith(thrown)), [], "the chain reached the take it never got to");
    assert.deepEqual(c.failures, [thrown], `${String(thrown)}: the failure went unlogged`);
    assert.deepEqual(c.did, [`show:${SUBJECT}`, "hold"], `${String(thrown)}: the subject was dropped`);
    assert.equal(storage.store.has(MINE), false);
  }
});

test("with no session either, nothing is taken, and the subject waits in the store to expire", async () => {
  for (const session of [null, new Error("storage denied")]) {
    storage = installStorage();
    savePendingTopic(USER, SUBJECT);
    for (const getUser of [answersAs(null), throwsWith(new Error("fetch failed"))]) {
      const c = carrierFor({ session });
      await mount(c.carry, getUser);
      assert.deepEqual(c.did, []);
      assert.equal(storage.store.has(MINE), true);
    }
  }
});

test("a throw after the take takes nothing twice and holds nothing", async () => {
  savePendingTopic(USER, SUBJECT);
  const c = carrierFor();
  const late = new Error("allowance read threw");
  await mount(c.carry, answersAs(USER), async () => {
    throw late;
  });
  assert.deepEqual(c.failures, [late]);
  // Held by the allowance read's own settle, which the page runs; not here.
  assert.deepEqual(c.did, [`show:${SUBJECT}`]);
  assert.equal(c.sessionReads(), 0, "a second take after the first");
});

test("a student who moved before the take keeps their screen, and nothing starts", async () => {
  const moves: [string, Partial<CarryScreen>][] = [
    ["tapped the File tab", { mode: "pdf" }],
    ["tapped the YouTube tab", { mode: "youtube" }],
    ["started typing notes", { notes: "Glycolysis happens in the cytoplasm" }],
    ["picked a file and came back", { files: 1 }],
    ["pasted a link and came back", { youtube: "https://youtu.be/abc" }],
    ["opened topic mode", { topicOpen: true }],
    ["opened topic mode and typed", { topicOpen: true, topic: "Krebs" }],
    ["typed a subject of their own and closed it again", { topic: "Krebs" }],
  ];
  for (const [what, to] of moves) {
    for (const [how, getUser] of [
      ["with an account", answersAs(USER)],
      ["without one", answersAs(null)],
      ["with getUser() throwing", throwsWith(new Error("fetch failed"))],
    ] as const) {
      storage = installStorage();
      savePendingTopic(USER, SUBJECT);
      const c = carrierFor();
      c.move(to);
      const settles = await mount(c.carry, getUser);
      assert.ok(settles.every((x) => x === null), `${what}, ${how}: the allowance read was told to start it`);
      assert.deepEqual(c.did, [`keep:${SUBJECT}`], `${what}, ${how}: pulled into topic mode, or the subject dropped`);
      assert.equal(storage.store.has(MINE), false, `${what}, ${how}: left in the store to start on a reload`);
    }
  }
});

test("the form is compared when the subject is taken, not when the page mounted", async () => {
  savePendingTopic(USER, SUBJECT);
  const c = carrierFor();
  let answer!: (v: Lookup) => void;
  const pending = new Promise<Lookup>((resolve) => (answer = resolve));
  const ran = mount(c.carry, () => pending);
  await ticks();
  c.move({ mode: "pdf" });
  answer({ data: { user: { id: USER } } });
  assert.deepEqual(await ran, [null]);
  assert.deepEqual(c.did, [`keep:${SUBJECT}`]);

  // And the form they arrived on is the one given, not the one on screen now.
  storage = installStorage();
  savePendingTopic(USER, SUBJECT);
  const back = carrierFor();
  back.move({ mode: "pdf" });
  back.move({ mode: "text" });
  assert.deepEqual(await mount(back.carry, answersAs(USER)), [SUBJECT], "a tab tapped and tapped back is where they arrived");
  assert.deepEqual(back.did, [`show:${SUBJECT}`]);
});

test("without ?draft=topic nothing is taken, however the lookup ends", async () => {
  for (const getUser of [answersAs(USER), answersAs(null), throwsWith(new Error("fetch failed"))]) {
    storage = installStorage();
    savePendingTopic(USER, SUBJECT);
    const c = carrierFor({ arrival: null });
    const settles = await mount(c.carry, getUser);
    assert.ok(settles.every((x) => x === null));
    assert.deepEqual(c.did, []);
    assert.equal(c.sessionReads(), 0);
    assert.equal(storage.store.has(MINE), true, "plain /upload read the stash");
  }
  // The log line plain /upload has always written is still written.
  const c = carrierFor({ arrival: null });
  const e = new Error("fetch failed");
  await mount(c.carry, throwsWith(e));
  assert.deepEqual(c.failures, [e]);
});

const AT_ARRIVAL = { carry: "start", refused: false, mode: "text", topicOpen: true, topic: SUBJECT, carried: SUBJECT } as const;

test("the automatic turn starts only a subject still standing where it arrived", () => {
  assert.equal(carryOnFire(AT_ARRIVAL), "start");
  assert.equal(carryOnFire({ ...AT_ARRIVAL, carry: "hold" }), "focus");
  assert.equal(carryOnFire({ ...AT_ARRIVAL, refused: true }), "focus", "a refusal on screen is read first");
});

test("a student who moved while the reads were out is left alone — no start, no focus", () => {
  for (const carry of ["start", "hold"] as const) {
    for (const mode of ["pdf", "image", "youtube"]) {
      assert.equal(carryOnFire({ ...AT_ARRIVAL, carry, mode }), "leave", `${carry}: switched to ${mode}`);
    }
    assert.equal(carryOnFire({ ...AT_ARRIVAL, carry, topicOpen: false }), "leave", `${carry}: "I have notes after all"`);
    assert.equal(carryOnFire({ ...AT_ARRIVAL, carry, topic: `${SUBJECT} and the Krebs cycle` }), "leave",
      `${carry}: still typing — the caret stays where it is`);
    assert.equal(carryOnFire({ ...AT_ARRIVAL, carry, carried: null }), "leave", `${carry}: nothing was carried`);
  }
});

// ── The two screens ─────────────────────────────────────────────────────────

const ONBOARDING = withoutComments(src("app/onboarding/page.tsx"));
const UPLOAD = withoutComments(src("app/upload/page.tsx"));
const TOPIC_START = withoutComments(src("components/TopicStart.tsx"));

/** The body of `function name(…) {…}`. */
function fnBody(source: string, name: string): string {
  const at = source.indexOf(`function ${name}(`);
  assert.ok(at >= 0, `function ${name} not found`);
  return block(source, source.indexOf("{", at));
}

/** Every argument list handed to something that changes the address. */
function navigationArgs(source: string): string[] {
  const out: string[] = [];
  const re = /\b(?:router\.(?:push|replace)|location\.(?:assign|replace)|history\.(?:pushState|replaceState))\(/g;
  for (let m; (m = re.exec(source)); ) {
    const open = m.index + m[0].length - 1;
    out.push(source.slice(open, closeParen(source, open)));
  }
  return out;
}

const QUOTED = /"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g;

test("onboarding sends the student to /upload?draft=topic and the subject nowhere near the address", () => {
  const body = fnBody(ONBOARDING, "buildFromTopic");
  assert.match(body, /router\.push\([^;]*"\/upload\?draft=topic"/, "the mark /upload starts on");

  // Every literal that carries the mark is the mark and nothing else — no
  // `&topic=`, no concatenation onto the end of it.
  const marks = (ONBOARDING.match(QUOTED) ?? []).filter((s) => s.includes("draft="));
  assert.deepEqual(marks, ['"/upload?draft=topic"']);
  assert.doesNotMatch(ONBOARDING, /"\/upload\?draft=topic"\s*\+/);

  // And no navigation on either screen builds its address out of the subject,
  // in a template or out of one. (The first line is the scan proving it looks:
  // one that found no calls at all would pass everything below.)
  assert.ok(navigationArgs(ONBOARDING).some((args) => args.includes('"/upload?draft=topic"')));
  for (const [screen, source] of [["onboarding", ONBOARDING], ["upload", UPLOAD], ["sample summary", TOPIC_START]] as const) {
    for (const args of navigationArgs(source)) {
      assert.ok(!args.includes("`"), `${screen}: a template in ${args}`);
      assert.doesNotMatch(args.replace(QUOTED, '""'), /\btopic\b/i, `${screen}: ${args}`);
    }
    assert.doesNotMatch(source, /href=\{[^}]*\btopic\b/, `${screen}: a link built from the subject`);
  }
});

test("the subject waits in the stash, which onboarding writes before it navigates", () => {
  const body = fnBody(ONBOARDING, "buildFromTopic");
  const stash = body.indexOf("savePendingTopic(userId, topic)");
  const push = body.indexOf("router.push(");
  assert.ok(stash >= 0, "the subject is stashed for the account");
  assert.ok(push > stash, "and the stash is written before the page is left");
  // A stash that didn't stick sends them to plain /upload, not to a mark with
  // nothing behind it.
  assert.match(body, /const (\w+) = savePendingTopic\(userId, topic\);[\s\S]*router\.push\(\1 \? "\/upload\?draft=topic" : "\/upload"\)/);
});

test("the topic path keeps the exam date, as the Create button does", () => {
  const body = fnBody(ONBOARDING, "buildFromTopic");
  const exam = body.indexOf("saveExamIntent(userId, examInput)");
  assert.ok(exam >= 0, "the date given on this step goes with the subject");
  assert.ok(exam < body.indexOf("router.push("), "before the page is left, not after");
});

test("the topic path saves the date the student gave, and only when they gave one", () => {
  // Run, not read: `buildFromTopic` with the component's state handed in. A
  // guard written the wrong way round reads almost the same and drops every
  // date anybody types, while saving nothing for the students who left it
  // blank — so the scan above passes it and only running it tells.
  const body = fnBody(ONBOARDING, "buildFromTopic").slice(1, -1);
  const run = (examInput: string) => {
    const saved: unknown[][] = [];
    const pushed: string[] = [];
    const build = new Function(
      "topicFits", "examInput", "saveExamIntent", "userId", "savePendingTopic", "topic", "router", body,
    );
    try {
      build(() => true, examInput, (...a: unknown[]) => void saved.push(a), USER, () => true, SUBJECT,
        { push: (to: string) => void pushed.push(to) });
    } catch (e) {
      assert.fail(`buildFromTopic reads something this run does not hand it: ${String(e)}`);
    }
    return { saved, pushed };
  };

  const dated = run("2026-12-01");
  assert.deepEqual(dated.saved, [[USER, "2026-12-01"]], "the date given on this step is dropped");
  assert.deepEqual(dated.pushed, ["/upload?draft=topic"]);
  const blank = run("");
  assert.deepEqual(blank.saved, [], "a blank date field is saved as an exam");
  assert.deepEqual(blank.pushed, ["/upload?draft=topic"], "and the subject goes either way");

  // The Create button carries the same guard, the same way round, and so does
  // the ready-made pack door (w51; run in tests/exam-intent.test.ts).
  const calls = ONBOARDING.match(/[^\n]*\bsaveExamIntent\([^\n]*/g) ?? [];
  const writes = calls.filter((line) => !/\bimport\b/.test(line));
  assert.equal(writes.length, 3, "a fourth place saves the exam date, or one of the three doors stopped");
  for (const line of writes) assert.equal(line.trim(), "if (examInput) saveExamIntent(userId, examInput);");
  assert.doesNotMatch(ONBOARDING, /!\s*examInput\b/);
});

test("only onboarding and the sample's summary stash a subject, and only /upload takes one", () => {
  const callers = (name: string) =>
    sources().filter(([file, text]) => file !== "lib/pending-topic.ts" && withoutComments(text).includes(`${name}(`)).map(([file]) => file);
  // The sample's summary asks onboarding's question of the sampler who owns no
  // pack, through components/TopicStart; tests/topic-bridge runs it.
  assert.deepEqual(callers("savePendingTopic"), ["app/onboarding/page.tsx", "components/TopicStart.tsx"]);
  // Taken only through the carrier, which checks the form before it shows
  // anything; a bare take on a page would skip that check.
  assert.deepEqual(callers("takePendingTopic"), []);
  assert.deepEqual(callers("takePendingTopicForSession"), []);
  assert.deepEqual(callers("carryFromArrival"), ["app/upload/page.tsx"]);
  assert.deepEqual(callers("settleCarriedTopic"), ["app/upload/page.tsx"]);
  assert.deepEqual(callers("carryOnFire"), ["app/upload/page.tsx"]);
});

/** The body of the mount's `getUser().then(…)`, and the effect around it. */
function mountEffect(): { then: string; effect: string } {
  const head = "sharedGetUser(supabase).then(async ({ data }) =>";
  const at = UPLOAD.indexOf(head);
  assert.ok(at >= 0, "the mount's auth read moved");
  const open = UPLOAD.indexOf("{", at + head.length);
  const then = block(UPLOAD, open);
  const rest = UPLOAD.slice(open + then.length);
  // The carrier's own handler, and nothing between: the tests above run it
  // against a getUser() that throws, and a page-side catch would be a way out
  // they never see.
  assert.match(rest, /^\)\.catch\(carry\.lookupFailed\);/, "the mount's read lost its catch, or wrapped it");
  const effectAt = UPLOAD.lastIndexOf("useEffect(() => {", at);
  const effect = block(UPLOAD, UPLOAD.indexOf("{", effectAt));
  return { then, effect };
}

test("every way out of the mount's allowance read settles the carried subject", () => {
  const { then } = mountEffect();
  // The read goes through the settle, which answers in a `finally` — the
  // throw included — and holds on anything but a clean plan and count.
  assert.match(then,
    /await settleCarriedTopic\(\s*readAllowance\(supabase, uid, "generate", PLAN_PACK_QUOTA\),\s*carriedTopic,\s*(?:\/\/[^\n]*\s*)?\(carry\) => setTopicCarry\(carryBesideHeldPack\(carry, lost !== null\)\),?\s*\);/);
  assert.equal((then.match(/readAllowance\(/g) ?? []).length, 1, "a second mount read the settle does not see");

  // Nothing else says "start". The only other writer is the no-user path, and
  // it can only hold.
  const calls = [...UPLOAD.matchAll(/\bsetTopicCarry\(([^)]*)\)/g)].map((m) => m[1]);
  // The settle's answer passes through `carryBesideHeldPack`, which can only
  // turn a start into a hold: beside an unsaved pack put back on this visit
  // the subject waits, because a run would delete that pack.
  assert.deepEqual([...calls].sort(), ['"hold"', "carryBesideHeldPack(carry, lost !== null"],
    "topicCarry is written somewhere the settle does not decide");
  assert.equal((UPLOAD.match(/\bsetTopicCarry\b/g) ?? []).length, 3,
    "the declaration, the settle and the no-user hold — and nothing else");
});

test("/upload runs the carrier the tests above run: taken before the account guard, caught by it", () => {
  const { then, effect } = mountEffect();
  const take = then.indexOf("const carriedTopic = carry.forUser(uid);");
  const guard = then.indexOf("if (!uid) return;");
  assert.ok(guard >= 0, "the mount no longer waits for an account id");
  assert.ok(take >= 0 && take < guard, "a user-less arrival returns before its subject is taken");
  assert.equal((then.match(/carry\.forUser\(/g) ?? []).length, 1);
  assert.equal((UPLOAD.match(/\bcarry\.\w+/g) ?? []).length, 2, "the carrier is driven from somewhere the tests do not model");

  // Wired as `carrierFor` wires it: the arrival only on ?draft=topic, the live
  // form to compare, and each outcome doing exactly one thing to the page.
  assert.match(effect, new RegExp([
    /const carry = carryFromArrival\(\{/,
    /arrival: topicArrival\.current \? arrival : null,/,
    /getSession: \(\) => supabase\.auth\.getSession\(\),/,
    /screen: \(\) => carryScreen\.current,/,
    /show: \(subject\) => \{\s*topicCarried\.current = subject;\s*setMode\("text"\);\s*setTopic\(subject\);\s*setTopicOpen\(true\);\s*\},/,
    /keep: \(subject\) => setTopic\(\(typed\) => typed \|\| subject\),/,
    /hold: \(\) => setTopicCarry\("hold"\),/,
    /failed: \(e\) => console\.error\("\[upload\] session lookup failed:", e\),/,
    /\}\);/,
  ].map((r) => r.source).join("\\s*")));
  assert.equal((UPLOAD.match(/topicCarried\.current\s*=[^=]/g) ?? []).length, 1, "the carried subject is rewritten after it arrived");
});

test("the form a subject is compared against is the one the student arrived on, kept live", () => {
  const { effect } = mountEffect();
  // Copied as the mount runs — the first render — so a later move is a move.
  assert.ok(effect.slice(1).trimStart().startsWith("const arrival: CarryScreen = { ...carryScreen.current };"),
    "the arrival is read after something else has run");
  // Nothing writes to it. (The sample prefill used to, from a sessionStorage
  // handoff nothing had written since onboarding stopped; it was removed when
  // the sample notes stopped being a generation — tests/try-sample-free.test.ts.)
  const writes = [...effect.matchAll(/\barrival\.(\w+)\s*=[^=]/g)].map((m) => m[1]);
  assert.deepEqual(writes, []);

  // Every field `movedSince` compares, from state, on every change to it.
  const fields = "mode, topicOpen, topic, notes, files: docFiles.length, youtube: youtubeUrl";
  const screen = UPLOAD.indexOf("const carryScreen = useRef<CarryScreen>({");
  assert.ok(screen >= 0);
  const tail = UPLOAD.slice(screen);
  const mirrored = `useEffect(() => {\n    carryScreen.current = { ${fields} };\n  }, [mode, topicOpen, topic, notes, docFiles, youtubeUrl]);`;
  assert.ok(tail.includes(mirrored), "the form the carrier sees is missing a field, or goes stale");
  assert.match(tail, new RegExp(`^const carryScreen = useRef<CarryScreen>\\(\\{\\s*${fields.replace(/\./g, "\\.")},\\s*\\}\\);`));
  assert.equal((UPLOAD.match(/carryScreen\.current\s*=[^=]/g) ?? []).length, 1);
});

test("/upload reads the stash only on an arrival marked ?draft=topic", () => {
  assert.match(UPLOAD, /const topicArrival = useRef\(searchParams\.get\("draft"\) === "topic"\);/);
  assert.equal((UPLOAD.match(/takePendingTopic/g) ?? []).length, 0, "a read of the stash the carrier does not guard");
  assert.equal((UPLOAD.match(/topicArrival\.current/g) ?? []).length, 1, "read somewhere other than the carrier's arrival");
  // Nothing else sets the arrival: it is a fact about how they got here.
  assert.equal((UPLOAD.match(/topicArrival\.current\s*=[^=]/g) ?? []).length, 0);
});

test("the automatic start is latched, so it happens once whatever re-runs the effect", () => {
  const at = UPLOAD.search(/useEffect\(\(\) => \{\s*if \(topicCarry === "none"/);
  assert.ok(at >= 0, "the effect that starts a carried subject");
  const effect = block(UPLOAD, UPLOAD.indexOf("{", at));

  assert.match(effect, /if \(topicCarry === "none" \|\| topicStarted\.current\) return;/);
  const thrown = effect.indexOf("topicStarted.current = true;");
  const start = effect.indexOf("handleGenerate()");
  assert.ok(thrown >= 0, "the latch is thrown");
  assert.ok(start > thrown, "before the call is made, not after it answers");
  assert.equal((UPLOAD.match(/topicStarted\.current = false/g) ?? []).length, 0, "and never re-armed");

  // The subject is on screen before the reads answer, so a press can come
  // first. Every run throws the latch too — before its first await — or the
  // automatic start lands after the student's own press as a second pack.
  const run = fnBody(UPLOAD, "runGenerate");
  const latched = run.indexOf("topicStarted.current = true;");
  assert.ok(latched >= 0 && latched < run.indexOf("await "), "a press is the start");
  assert.equal((UPLOAD.match(/topicStarted\.current = true/g) ?? []).length, 2, "the effect and the run, and nowhere else");

  // Through the same guarded run a press makes, declared after it so the
  // effect sees the render with the subject in the box.
  assert.ok(UPLOAD.indexOf("const handleGenerate = useSingleFlight(runGenerate)") < at);
  // Decided when it fires, against what is on screen then: held — not
  // started — when a refusal is already showing, and neither started nor
  // focused when the student has moved to another tab or edited the subject.
  assert.match(effect,
    /const turn = carryOnFire\(\{\s*carry: topicCarry,\s*refused: !!error,\s*mode,\s*topicOpen,\s*topic,\s*carried: topicCarried\.current,?\s*\}\);/);
  assert.match(effect,
    /if \(turn === "start"\) void handleGenerate\(\);\s*else if \(turn === "focus"\) topicGenerateButton\.current\?\.focus\(\);/);
  assert.equal((effect.match(/handleGenerate\(\)/g) ?? []).length, 1, "a start the fire-time check does not guard");
  assert.equal((effect.match(/\.focus\(\)/g) ?? []).length, 1, "a focus the fire-time check does not guard");
});
