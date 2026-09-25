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
 * The first half runs lib/pending-topic.ts against a fake store. The second
 * half reads the two screens, because "only under the mark" and "only once"
 * are facts about where a call sits, and nothing about the call itself.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  PENDING_TOPIC_MAX_AGE_MS,
  clearPendingTopic,
  savePendingTopic,
  takePendingTopic,
} from "../lib/pending-topic";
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

// ── The two screens ─────────────────────────────────────────────────────────

const ONBOARDING = withoutComments(src("app/onboarding/page.tsx"));
const UPLOAD = withoutComments(src("app/upload/page.tsx"));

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
  for (const [screen, source] of [["onboarding", ONBOARDING], ["upload", UPLOAD]] as const) {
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

test("only onboarding stashes a subject and only /upload takes one", () => {
  const callers = (name: string) =>
    sources().filter(([file, text]) => file !== "lib/pending-topic.ts" && withoutComments(text).includes(`${name}(`)).map(([file]) => file);
  assert.deepEqual(callers("savePendingTopic"), ["app/onboarding/page.tsx"]);
  assert.deepEqual(callers("takePendingTopic"), ["app/upload/page.tsx"]);
});

test("/upload reads the stash only on an arrival marked ?draft=topic", () => {
  assert.match(UPLOAD, /const topicArrival = useRef\(searchParams\.get\("draft"\) === "topic"\);/);
  const takes = UPLOAD.match(/takePendingTopic\(/g) ?? [];
  assert.equal(takes.length, 1, "one read of the stash, and it is the guarded one");
  assert.match(UPLOAD, /=\s*topicArrival\.current \? takePendingTopic\(uid\) : null;/);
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
  // Held — not started — when a refusal is already on the screen.
  assert.match(effect, /if \(topicCarry === "start" && !error\) void handleGenerate\(\);/);
});
