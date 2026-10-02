/**
 * The signed-in home's reads, started beside the session check — and the rules
 * that keep a result read early from reaching anybody it was not read for.
 *
 * lib/home-reads.ts holds one result in flight. What makes that safe is small
 * and easy to lose in an edit: it is handed over once, only for the id it was
 * read for, and only by the check that primed it. Each rule below is one of
 * those, run against stand-ins: nothing here opens a connection.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { primeHome, startHomeSession, takeHome } from "../lib/home-reads";
import { withoutComments } from "./strip-comments";

const src = (file: string) => readFileSync(join(__dirname, "..", file), "utf8");
/** Long enough for every microtask and a turn of the loop: rejections are reported by then. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 10));

type Read<T> = (client: unknown, userId: string) => Promise<T>;

/** A reader that counts its calls and answers with whatever it is told to. */
const reader = <T>(answer: (userId: string) => Promise<T>) => {
  const calls: string[] = [];
  const read: Read<T> = (_client, userId) => { calls.push(userId); return answer(userId); };
  return { calls, read };
};

/** A reader that is not here yet: the promise of the home's chunk, and the hand that delivers it. */
const pending = <T>() => {
  let arrive: (read: Read<T> | null) => void = () => {};
  const chunk = new Promise<Read<T> | null>((resolve) => { arrive = resolve; });
  return { chunk, arrive: (read: Read<T> | null) => arrive(read) };
};

/**
 * The auth half of a client: a stored session, and a `getUser()` that answers
 * when released. Every call still waiting is answered, not only the newest: a
 * check that asked twice must fail on the count, not hang on the first answer.
 */
const client = (stored: string | null, token: string | null = stored ? `token-${stored}` : null) => {
  type UserAnswer = { data: { user: { id: string } | null }; error: unknown };
  const waiting: { resolve: (answer: UserAnswer) => void; reject: (error: unknown) => void }[] = [];
  const asked = { getUser: 0 };
  return {
    asked,
    answer: (id: string | null, error: unknown = null) => {
      for (const w of waiting.splice(0)) w.resolve({ data: { user: id ? { id } : null }, error });
    },
    fail: (error: unknown) => {
      for (const w of waiting.splice(0)) w.reject(error);
    },
    auth: {
      getSession: async () => ({
        data: { session: stored ? { access_token: token, user: { id: stored } } : null },
      }),
      getUser: () => {
        asked.getUser++;
        return new Promise<UserAnswer>((resolve, reject) => { waiting.push({ resolve, reject }); });
      },
    },
  };
};

test("a primed result is handed to the id it was read for, once", async () => {
  const { calls, read } = reader(async (id) => `rows of ${id}`);
  primeHome({}, "student-a", read);
  assert.deepEqual(calls, ["student-a"], "priming did not start the read");

  const first = takeHome<string>("student-a");
  assert.ok(first, "the primed result was not there to take");
  assert.equal(await first, "rows of student-a");
  assert.equal(takeHome("student-a"), null, "a second take was handed the same rows: a Retry would never read again");
  assert.deepEqual(calls, ["student-a"], "taking read again");
});

test("another student's id takes nothing, and nothing is left for the first", async () => {
  const { read } = reader(async (id) => `rows of ${id}`);
  primeHome({}, "student-a", read);
  assert.equal(takeHome("student-b"), null, "student-b was handed rows read for student-a");
  assert.equal(takeHome("student-a"), null, "a mismatched take left the result held");
});

test("nothing primed, nothing to take", () => {
  assert.equal(takeHome("student-a"), null);
});

test("a newer prime replaces the older one", async () => {
  const { read } = reader(async (id) => `rows of ${id}`);
  primeHome({}, "student-a", read);
  primeHome({}, "student-b", read);
  assert.equal(takeHome("student-a"), null, "the older result outlived the newer prime");
  primeHome({}, "student-a", read);
  primeHome({}, "student-b", read);
  assert.equal(await takeHome<string>("student-b"), "rows of student-b");
});

test("a read that fails with nobody to take it is not an unhandled rejection", async () => {
  const unhandled: unknown[] = [];
  const note = (reason: unknown) => { unhandled.push(reason); };
  process.on("unhandledRejection", note);
  try {
    primeHome({}, "student-a", reader<string>(async () => { throw new Error("read dropped"); }).read);
    await settle();
    // And one that throws before it returns a promise at all.
    primeHome({}, "student-a", (() => { throw new Error("threw synchronously"); }) as () => Promise<string>);
    await settle();
    assert.deepEqual(unhandled, [], "an untaken failed read was reported as unhandled");
  } finally {
    process.off("unhandledRejection", note);
    takeHome("student-a");
  }
});

test("a read that fails still fails for the home that takes it", async () => {
  primeHome({}, "student-a", reader<string>(async () => { throw new Error("read dropped"); }).read);
  await settle();
  const taken = takeHome<string>("student-a");
  assert.ok(taken, "a failed read was not handed over");
  await assert.rejects(taken, /read dropped/, "the home was not told its read failed");
});

test("the session check primes from the stored id before the auth server answers", async () => {
  const c = client("student-a");
  const { calls, read } = reader(async (id) => `rows of ${id}`);
  const user = startHomeSession(c, read).auth.getUser();
  await settle();
  assert.deepEqual(calls, ["student-a"], "the reads waited for getUser()");
  assert.equal(c.asked.getUser, 1);

  c.answer("student-a");
  assert.equal((await user).data.user?.id, "student-a");
  await settle();
  assert.equal(await takeHome<string>("student-a"), "rows of student-a", "the home had nothing to take after a confirmed check");
});

test("a reader that arrives before the answer starts the reads then", async () => {
  // What the landing page hands over is the promise of the home's chunk.
  const c = client("student-a");
  const { calls, read } = reader(async (id) => `rows of ${id}`);
  const { chunk, arrive } = pending<string>();
  const user = startHomeSession(c, chunk).auth.getUser();
  await settle();
  assert.deepEqual(calls, [], "read before there was a reader");
  assert.equal(c.asked.getUser, 1, "the check waited for the chunk");
  arrive(read);
  await settle();
  assert.deepEqual(calls, ["student-a"], "the reads did not start when the chunk arrived");
  c.answer("student-a");
  await user;
  await settle();
  assert.equal(await takeHome<string>("student-a"), "rows of student-a");
});

test("a reader that arrives after the answer primes nothing", async () => {
  // By then the home is mounting and reads for itself. A result primed now
  // would sit held until a Retry took it: rows from before the press.
  const c = client("student-a");
  const { calls, read } = reader(async (id) => `rows of ${id}`);
  const { chunk, arrive } = pending<string>();
  const user = startHomeSession(c, chunk).auth.getUser();
  await settle();
  c.answer("student-a");
  await user;
  await settle();
  arrive(read);
  await settle();
  assert.deepEqual(calls, [], "the reads started after the check had answered");
  assert.equal(takeHome("student-a"), null, "a late prime was left held for a Retry to take");
});

test("a chunk that never arrived primes nothing, and the check still answers", async () => {
  const c = client("student-a");
  const user = startHomeSession(c, pending<string>().chunk.then(() => null, () => null)).auth.getUser();
  const none = startHomeSession(c, Promise.resolve(null)).auth.getUser();
  await settle();
  c.answer("student-a");
  assert.equal((await user).data.user?.id, "student-a");
  assert.equal((await none).data.user?.id, "student-a");
  await settle();
  assert.equal(takeHome("student-a"), null);
});

test("an older check's reader primes nothing once a newer check has started", async () => {
  const first = client("student-a");
  const { calls, read } = reader(async (id) => `rows of ${id}`);
  const { chunk, arrive } = pending<string>();
  const old = startHomeSession(first, chunk).auth.getUser();
  const second = client(null);
  const now = startHomeSession(second, null).auth.getUser();
  arrive(read);
  await settle();
  assert.deepEqual(calls, [], "the superseded check started the reads");
  first.answer("student-a");
  second.answer(null);
  await old;
  await now;
  await settle();
  assert.equal(takeHome("student-a"), null);
});

test("the check and the shell ask the auth server once between them", async () => {
  const { sharedGetUser } = await import("../lib/shared-user");
  const c = client("student-a");
  const shell = sharedGetUser(c);
  const page = startHomeSession(c, reader(async () => "rows").read).auth.getUser();
  await settle();
  assert.equal(c.asked.getUser, 1, "the landing page's check did not share the shell's getUser()");
  c.answer("student-a");
  assert.equal((await shell).data.user?.id, "student-a");
  assert.equal((await page).data.user?.id, "student-a");
  takeHome("student-a");
});

test("a check that names nobody lets go of what it primed", async () => {
  const c = client("student-a");
  const user = startHomeSession(c, reader(async () => "rows read with a refused token").read).auth.getUser();
  await settle();
  c.answer(null, { name: "AuthApiError", status: 403 });
  assert.equal((await user).data.user, null, "the caller did not see getUser()'s own answer");
  await settle();
  assert.equal(takeHome("student-a"), null, "rows read for a refused session were still waiting to be taken");
});

test("a check that names somebody else lets go of what it primed", async () => {
  const c = client("student-a");
  const user = startHomeSession(c, reader(async () => "rows").read).auth.getUser();
  await settle();
  c.answer("student-b");
  await user;
  await settle();
  assert.equal(takeHome("student-a"), null);
  assert.equal(takeHome("student-b"), null);
});

test("a check that rejects lets go of what it primed, and rejects for its caller", async () => {
  const c = client("student-a");
  const user = startHomeSession(c, reader(async () => "rows").read).auth.getUser();
  await settle();
  c.fail(new Error("network down"));
  await assert.rejects(user, /network down/, "the outage branch would never run");
  await settle();
  assert.equal(takeHome("student-a"), null);
});

test("a new check lets go of what an earlier one left", async () => {
  const { read } = reader(async (id) => `rows of ${id}`);
  primeHome({}, "student-a", read);
  const c = client(null);
  const user = startHomeSession(c, read).auth.getUser();
  assert.equal(takeHome("student-a"), null, "an earlier check's rows survived the start of a new one");
  await settle();
  c.answer(null);
  await user;
});

test("no stored session primes nothing, and the check is still asked", async () => {
  const c = client(null);
  const { calls, read } = reader(async () => "rows");
  const user = startHomeSession(c, read).auth.getUser();
  await settle();
  assert.deepEqual(calls, [], "read with no id to read for");
  assert.equal(c.asked.getUser, 1);
  c.answer(null);
  assert.equal((await user).data.user, null);
});

test("a stored session that cannot be read primes nothing and breaks nothing", async () => {
  const c = client("student-a");
  let sessions = 0;
  // The first getSession() is the prime's; the check's own token read is the second.
  c.auth.getSession = async () => {
    if (sessions++ === 0) throw new Error("storage refused");
    return { data: { session: null } };
  };
  const { calls, read } = reader(async () => "rows");
  const user = startHomeSession(c, read).auth.getUser();
  await settle();
  assert.deepEqual(calls, []);
  c.answer("student-a");
  assert.equal((await user).data.user?.id, "student-a");
});

test("the reads are the home's own, written where each one is checked", () => {
  const home = withoutComments(src("app/signed-in-home.tsx"));
  assert.match(
    home,
    /export async function readHome\(supabase: Awaited<ReturnType<typeof loadSupabase>>, userId: string\) \{\s*const \[profileRes, packsRes, progressRes, sessionsRes, examRes\] = await Promise\.all\(\[/,
    "readHome is no longer the home's five reads",
  );
  assert.match(home, /return \{ profileRes, packsRes, progressRes, sessionsRes, examRes \};/);
  // Nothing in it may depend on the screen: it runs before there is one.
  const body = home.slice(home.indexOf("export async function readHome("), home.indexOf("type HomeReads"));
  assert.doesNotMatch(body, /\buse[A-Z]\w*\(|\bset[A-Z]\w*\(|\bwindow\b|\bdocument\b/);
  // And lib/home-reads.ts pulls neither the home nor the reads' own modules
  // into what the landing page loads for the check.
  const lib = withoutComments(src("lib/home-reads.ts"));
  assert.deepEqual(
    [...lib.matchAll(/^import .* from "([^"]+)";$/gm)].map((m) => m[1]).sort(),
    ["@/lib/pack-load", "@/lib/shared-user"],
  );
});

test("the landing page starts the check through startHomeSession, only for a browser holding a token", () => {
  const page = src("app/landing-page.tsx");
  assert.match(
    page,
    /const session = home && warm \? home\.startHomeSession\(supabase, warm\) : supabase;\s*const \{ data, error \} = await session\.auth\.getUser\(\);/,
    "the session check no longer primes the home's reads",
  );
  assert.match(page, /const early = authHint\(\) === "in" && !homeUp\.current;/, "priming is no longer gated on the stored token");
  assert.match(page, /early \? import\("@\/lib\/home-reads"\)\.then\(\(m\) => m, \(\) => null\) : null/,
    "the reads module is no longer loaded only for a browser holding a token, or its failure is no longer tolerated");
  assert.match(page, /const warm = early \? warmHome\(\) : null;/, "the home's chunk no longer starts with the check");
  assert.ok(page.indexOf("const warm = early ?") < page.indexOf("await Promise.all(["),
    "the home's chunk waits for the client before it is asked for");
  // Rendered through the lazy boundary alone, the home suspends once and React
  // holds it ~300 ms behind an empty fallback; and the boundary stays as the
  // way back when the chunk did not arrive.
  assert.match(page, /return Home\s+\? <Home [^>]*accountCreated=\{user\.createdAt\} \/>\s+: <SignedInHome /,
    "the home is drawn only through the lazy boundary again");
  assert.match(page, /\(m\) => \{ homeNow = m\.default; return m\.readHome; \}/, "the chunk no longer hands its reads to the check");
  assert.match(page, /\(\) => \{ homeWarm = null; return null; \}/, "a chunk that failed to arrive is never asked for again");
  // Statically imported, the home and everything under it would ride in the
  // bundle every signed-out visitor downloads.
  assert.doesNotMatch(page, /^import .*home-reads/m, "lib/home-reads is statically imported into the landing page");
  assert.doesNotMatch(page, /^import .*signed-in-home/m);
  // The outage and signed-out branches read the answer as they did.
  assert.match(page, /if \(isSessionOutage\(error\) && authHint\(\) === "in"\)/);
});

test("the home takes the primed reads and otherwise reads for itself", () => {
  const home = src("app/signed-in-home.tsx");
  assert.match(
    home,
    /const \{ profileRes, packsRes, progressRes, sessionsRes, examRes \} =\s*await \(takeHome<HomeReads>\(userId\) \?\? readHome\(supabase, userId\)\);/,
  );
  assert.equal(withoutComments(home).match(/\breadHome\(/g)?.length, 2,
    "the reads are written, or made, somewhere else on the home as well");
});
