/**
 * A password box that asks for the wrong password.
 *
 * `autocomplete` on a password field is not styling and not a nicety. It is
 * the field's statement, to the browser and to the student's password manager,
 * about *which* password it is asking for — the one they already have, or one
 * they are about to choose. `new-password` is the token that turns on offering
 * to generate one and offering to save it; `current-password` is the token
 * that turns that off and offers what is already stored instead.
 *
 * /auth is one form doing both jobs, with one password box, and that box said
 * `current-password` on both of them. On the create-an-account half the
 * statement is false, and a manager acts on it: on a shared or family laptop,
 * or for a student who already has an account and is opening a second one, it
 * silently fills a saved password into a box that is about to create an
 * account with it. The length check passes, the account exists, and its owner
 * never saw the password they just set. Signup with an unconfirmed address
 * then lands on "check your email" rather than signed in — and a box the page
 * called `current-password`, prefilled with what the manager already held, is
 * the weakest possible shape for a browser's save-password heuristic, so
 * nothing was offered to save either.
 *
 * The rule this checks, which is bigger than that one box:
 *
 *   Every password input in this tree states which password it is asking for,
 *   and the statement has to match the job the form actually does. A box on a
 *   form that only authenticates says `current-password`. A box on a form that
 *   only sets a password says `new-password`. A box on a form that does BOTH
 *   may not state a constant at all — whichever way it is pinned it is false
 *   half the time — so it has to be derived from whatever the rest of that
 *   page derives the job from.
 *
 * Which job a box is on is read out of the code rather than off a filename:
 * the box is bound to some state, and that state is either handed to a call
 * that proves a password (`signInWithPassword`) or to one that sets one
 * (`signUp`, `updateUser`), or to both. A confirmation box, which no call ever
 * sees, inherits from the box it is compared against. So a password field
 * added next month is covered the day it lands, and nothing here has to be
 * told where the screens are.
 *
 * A clean result is an empty list, which is also what a scan that has gone
 * blind reports. So: floors on how much was found, a demand that every field
 * found was actually classified, and synthetic forms — one of each job, right
 * and wrong — put through the same functions, so a classifier that stops
 * telling a constant from a derivation fails here rather than passing in
 * silence.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { blockEnd, closeParen, sources, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");

/** What a form can do with a password. */
type Job = "authenticates" | "sets";

/** The token each job asks a manager for. */
const WANTED: Record<Job, string> = { authenticates: "current-password", sets: "new-password" };

const OPPOSITE: Record<Job, Job> = { authenticates: "sets", sets: "authenticates" };

type Field = {
  rel: string;
  line: number;
  /** The state the box is bound to — the thread from the box to the calls. */
  value: string | null;
  /** A stated constant, if it states one. */
  token: string | null;
  /** The expression it derives one from, if it derives one. */
  expr: string | null;
  jobs: Set<Job>;
};

/**
 * Every call in a file that does something to a password, with its arguments.
 *
 * `updateUser` is also how this app changes an address, so a call only counts
 * when a password is in what it was handed. Arguments are taken with the paren
 * walker rather than a regex: the signup call carries an `emailRedirectTo`
 * built from a template literal, and a scan that stops at the first `)` reads
 * a third of it.
 */
function passwordCalls(code: string): [Job, string][] {
  const out: [Job, string][] = [];
  for (const m of code.matchAll(/\.(signUp|signInWithPassword|updateUser)\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    const args = code.slice(open, closeParen(code, open));
    if (!/\bpassword\b/.test(args)) continue;
    out.push([m[1] === "signInWithPassword" ? "authenticates" : "sets", args]);
  }
  return out;
}

/**
 * `type="password"` and `type={showPassword ? "text" : "password"}` are the
 * same box. The second is how /auth and /reset-password write theirs, so a
 * rule that only saw the literal would skip the screen this was written about.
 */
function isPassword(t: string): boolean {
  if (/\btype="password"/.test(t)) return true;
  return /"password"/.test(t.match(/\btype=\{([^}]*)\}/)?.[1] ?? "");
}

/** What the box states its purpose to be: a constant, a derivation, or nothing. */
function purpose(t: string): { token: string | null; expr: string | null } {
  const literal = t.match(/\bautoComplete="([^"]*)"/);
  if (literal) return { token: literal[1], expr: null };
  const at = t.search(/\bautoComplete=\{/);
  if (at < 0) return { token: null, expr: null };
  const open = t.indexOf("{", at);
  return { token: null, expr: t.slice(open + 1, blockEnd(t, open) - 1).trim() };
}

const IDENT = /^[A-Za-z_$][\w$]*$/;

/**
 * The password boxes in one file, each with the jobs its value reaches.
 *
 * Comments come out first. A `type="password"` inside a docblock is prose
 * about a field, not a field, and this file's own header is full of it.
 */
function fieldsIn(rel: string, raw: string): Field[] {
  const code = withoutComments(raw);
  const calls = passwordCalls(code);
  const out: Field[] = [];

  for (const m of code.matchAll(/<input\b/g)) {
    const t = tag(code, m.index);
    if (!isPassword(t)) continue;
    const bound = t.match(/\bvalue=\{([^}]*)\}/)?.[1]?.trim() ?? null;
    const value = bound && IDENT.test(bound) ? bound : null;
    const jobs = new Set<Job>();
    if (value) {
      for (const [job, args] of calls) if (new RegExp(`\\b${value}\\b`).test(args)) jobs.add(job);
    }
    out.push({ rel, line: code.slice(0, m.index).split("\n").length, value, jobs, ...purpose(t) });
  }

  // A confirmation box is handed to nothing — it exists to be compared with
  // the box beside it, and holds whatever that one holds. Repeated to a fixed
  // point so a chain of them settles rather than depending on source order.
  for (let moved = true; moved;) {
    moved = false;
    for (const f of out) {
      if (f.jobs.size > 0 || !f.value) continue;
      for (const g of out) {
        if (g === f || !g.value || g.jobs.size === 0) continue;
        const paired = new RegExp(`\\b${f.value}\\b\\s*[!=]==\\s*${g.value}\\b|\\b${g.value}\\b\\s*[!=]==\\s*${f.value}\\b`);
        if (!paired.test(code)) continue;
        for (const j of g.jobs) f.jobs.add(j);
        moved = true;
      }
    }
  }

  return out;
}

/** Where a box states the wrong thing, or nothing, in words a reader can act on. */
function misstated(f: Field): string | null {
  const where = `${f.rel}:${f.line}`;
  const said = f.expr !== null ? `{${f.expr}}` : f.token === null ? "nothing" : `"${f.token}"`;
  if (f.jobs.size === 0) return null;
  if (f.jobs.size === 1) {
    const [job] = [...f.jobs];
    if (f.token === WANTED[job]) return null;
    return `${where} says ${said} on a box its form only ${job} with — that box wants "${WANTED[job]}"`;
  }
  if (f.expr === null) {
    return `${where} says ${said} on a box its form both authenticates with and sets — pinned either way it is false on one of the two jobs, so it has to follow whatever the page decides the job from`;
  }
  return null;
}

/** Every `x === "lit"` in a file, as identifier → the literals it is compared to. */
function comparedLiterals(code: string): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const m of code.matchAll(/\b([A-Za-z_$][\w$]*)\s*===\s*"([^"]*)"/g)) {
    const seen = out.get(m[1]) ?? new Set<string>();
    seen.add(m[2]);
    out.set(m[1], seen);
  }
  return out;
}

/**
 * Which word the page spells each of its two jobs with, read off the branch
 * that chooses between them.
 *
 * Not a list of words this file knows. The function that holds both calls is
 * found by holding both calls; the value its `if` guards the authenticating
 * call with is whatever that `if` compares its parameter to; and the rest of
 * that parameter's vocabulary is the other job. A guard that hardcoded
 * "signup" would still pass on a page that had renamed it, having checked
 * nothing.
 */
function jobSpelling(code: string): Map<string, Job> {
  const compared = comparedLiterals(code);
  for (const m of code.matchAll(/function\s+\w+\s*\(([^)]*)\)\s*\{/g)) {
    const open = m.index + m[0].length - 1;
    const body = code.slice(open, blockEnd(code, open));
    if (new Set(passwordCalls(body).map(([j]) => j)).size < 2) continue;
    const param = m[1].split(",")[0].split(":")[0].trim();
    if (!IDENT.test(param)) continue;

    const out = new Map<string, Job>();
    for (const i of body.matchAll(/\bif\s*\(/g)) {
      const o = i.index + i[0].length - 1;
      const end = closeParen(body, o);
      const lit = body.slice(o, end).match(new RegExp(`\\b${param}\\b\\s*===\\s*"([^"]*)"`))?.[1];
      if (lit === undefined) continue;
      const brace = body.indexOf("{", end);
      if (brace < 0 || body.slice(end, brace).trim() !== "") continue;
      const guarded = new Set(passwordCalls(body.slice(brace, blockEnd(body, brace))).map(([j]) => j));
      if (guarded.size === 1) out.set(lit, [...guarded][0]);
    }
    if (out.size !== 1) continue;

    const [[known, job]] = [...out];
    for (const lit of compared.get(param) ?? []) if (lit !== known) out.set(lit, OPPOSITE[job]);
    return out;
  }
  return new Map();
}

/** The `from "…"` a name arrives through, or null if it is local. */
function importSpec(code: string, name: string): string | null {
  for (const m of code.matchAll(/import\s*\{([^}]*)\}\s*from\s*"([^"]+)"/g)) {
    const names = m[1].split(",").map((s) => s.replace(/^\s*type\s+/, "").trim().split(/\s+as\s+/)[0].trim());
    if (names.includes(name)) return m[2];
  }
  return null;
}

async function load(rel: string, spec: string): Promise<Record<string, unknown>> {
  const base = spec.startsWith("@/") ? join(ROOT, spec.slice(2))
    : spec.startsWith(".") ? resolve(dirname(join(ROOT, rel)), spec)
      : null;
  assert.ok(base, `${rel} derives its password purpose from ${spec}, which isn't this app's code`);
  for (const ext of [".ts", ".tsx", "/index.ts"]) {
    if (existsSync(base + ext)) return await import(pathToFileURL(base + ext).href) as Record<string, unknown>;
  }
  return assert.fail(`${rel} imports from ${spec}, which is not on disk`);
}

/**
 * The derivation, as something that runs.
 *
 * Read rather than trusted: a token that is right in the source and wrong when
 * it runs is the same false claim. Two shapes, because both are honest answers
 * to the rule — a named function of the signal, and the comparison written out
 * where the attribute is. A third shape fails loudly instead of being waved
 * through, because a derivation nothing can evaluate is a derivation nobody
 * has checked.
 */
async function derivation(rel: string, code: string, expr: string, signal: string): Promise<(v: string) => unknown> {
  const call = expr.match(/^([A-Za-z_$][\w$]*)\s*\(\s*([A-Za-z_$][\w$]*)\s*\)$/);
  if (call) {
    const spec = importSpec(code, call[1]);
    assert.ok(spec, `${rel}: ${call[1]} is not imported from anywhere this can read`);
    const fn = (await load(rel, spec))[call[1]];
    assert.equal(typeof fn, "function",
      `${call[1]} is not something that runs — a type or a constant states the purpose without deciding it`);
    return (v) => (fn as (x: string) => unknown)(v);
  }
  const inline = expr.match(/^([A-Za-z_$][\w$]*)\s*===\s*"([^"]*)"\s*\?\s*"([^"]*)"\s*:\s*"([^"]*)"$/);
  if (inline) return (v) => (v === inline[2] ? inline[3] : inline[4]);
  return assert.fail(`${rel}: nothing here can work out what {${expr}} comes to — the signal is ${signal}`);
}

// ── The tree ────────────────────────────────────────────────────────────────

const FIELDS: Field[] = [];
const FILES = new Map<string, string>();
for (const [rel, raw] of sources()) {
  const found = fieldsIn(rel, raw);
  if (found.length === 0) continue;
  FILES.set(rel, withoutComments(raw));
  FIELDS.push(...found);
}

const BOTH = FIELDS.filter((f) => f.jobs.size > 1);

test("every password box says which password it is asking for", () => {
  assert.deepEqual(FIELDS.map(misstated).filter((m) => m !== null), [],
    "a password manager reads this and does what it says: current-password offers what the student already has and will not generate one, new-password generates and offers to save");
});

test("a box on a form that does both jobs comes to the right word on each", async () => {
  // The shape being derived is not the same question as the derivation being
  // right. Inverted, it is the same false claim with a conditional in front of
  // it — and worse on the login half, where it now suppresses the fill.
  for (const f of BOTH) {
    const code = FILES.get(f.rel)!;
    assert.ok(f.expr !== null, `${f.rel}:${f.line} states a constant`);
    const spelling = jobSpelling(code);
    assert.equal(new Set(spelling.values()).size, 2,
      `${f.rel}: both jobs run on this page but only ${[...new Set(spelling.values())].join(", ") || "neither"} could be read off the branch that chooses between them`);

    // Derived from what the page itself decides the job from, not from
    // something that merely varies. The signal is the one name in the
    // expression the page also weighs against one of its two job words.
    const names = new Set(f.expr.match(/[A-Za-z_$][\w$]*/g) ?? []);
    const compared = comparedLiterals(code);
    const signals = [...names].filter((n) => [...(compared.get(n) ?? [])].some((l) => spelling.has(l)));
    assert.equal(signals.length, 1,
      `${f.rel}:${f.line} derives its purpose from {${f.expr}}, and ${signals.length === 0 ? "nothing in it is what the page decides the job from" : `more than one thing in it is (${signals.join(", ")})`}`);

    const run = await derivation(f.rel, code, f.expr, signals[0]);
    for (const [word, job] of spelling) {
      assert.equal(run(word), WANTED[job],
        `${f.rel}:${f.line} asks for ${String(run(word))} on the visit that ${job}`);
    }
  }
});

test("nothing found a job for these", () => {
  // Empty because everything was classified, not because nothing was looked
  // at. A password box whose value reaches neither kind of call is either dead
  // or reached by a call shape passwordCalls has never seen — and the second
  // one is how this whole file quietly stops applying.
  assert.deepEqual(
    FIELDS.filter((f) => f.jobs.size === 0).map((f) => `${f.rel}:${f.line} value={${f.value}}`), [],
    "this box is bound to state no password call ever receives — teach passwordCalls the call, or the rule above is not being applied to it",
  );
});

// ── The scan is still a scan ─────────────────────────────────────────────────

test("the boxes are still there to be read", () => {
  // Not targets. What was there when the rule was written, so a scan that
  // stops matching the shape it looks for is noticed rather than reported as a
  // clean tree.
  assert.ok(FIELDS.length >= 6, `only ${FIELDS.length} password boxes found — did the scan stop matching?`);
  assert.ok(new Set(FIELDS.map((f) => f.rel)).size >= 3,
    `${new Set(FIELDS.map((f) => f.rel)).size} screens carry password boxes — one stopped being scanned`);
  assert.ok(BOTH.length >= 1,
    "no form in this tree reads as doing both jobs any more — either one stopped, or the detector that finds them did");
  const only = (j: Job) => FIELDS.filter((f) => f.jobs.size === 1 && f.jobs.has(j)).length;
  assert.ok(only("authenticates") >= 1, `${only("authenticates")} boxes only authenticate — the constant half of the rule has nothing to hold`);
  assert.ok(only("sets") >= 4, `${only("sets")} boxes only set a password — the constant half of the rule has nothing to hold`);
});

// ── Forms this suite made up, through the same functions ────────────────────

/** A form that authenticates and creates, on one box, the way /auth does. */
const bothJobs = (attr: string) => `
  async function run(job: "login" | "signup") {
    if (job === "login") {
      await supabase.auth.signInWithPassword({ email: address, password: secret });
      return;
    }
    await supabase.auth.signUp({ email: address, password: secret });
  }
  <input type={reveal ? "text" : "password"} value={secret} autoComplete=${attr} />
`;

/** A form that only sets one, and a form that only proves one. */
const setsOnly = (attr: string) => `
  async function save() { await supabase.auth.updateUser({ password: chosen }); }
  <input type="password" value={chosen} autoComplete=${attr} />
  <input type="password" value={again} autoComplete=${attr} />
  ${"const ok = chosen === again;"}
`;
const checksOnly = (attr: string) => `
  async function verify() { await supabase.auth.signInWithPassword({ email, password: held }); }
  <input type="password" value={held} autoComplete=${attr} />
`;

const verdicts = (source: string) => fieldsIn("made-up.tsx", source).map(misstated);

test("a constant on a form doing both jobs is caught, whichever way it is pinned", () => {
  for (const pinned of ['"current-password"', '"new-password"']) {
    const [said] = verdicts(bothJobs(pinned));
    assert.ok(said, `${pinned} on a box on both jobs read as fine`);
    assert.match(said, /both authenticates with and sets/);
  }
});

test("a derivation on that same form is not caught", () => {
  assert.deepEqual(verdicts(bothJobs('{job === "signup" ? "new-password" : "current-password"}')), [null],
    "the rule can no longer tell a derived purpose from a pinned one, so the only fix it accepts is the defect");
});

test("a form doing one job is held to the constant for that job", () => {
  assert.deepEqual(verdicts(setsOnly('"new-password"')), [null, null]);
  assert.deepEqual(verdicts(checksOnly('"current-password"')), [null]);
  // The confirmation box is reached by no call at all and is judged by the box
  // it is compared with — without that it would be unclassified, and the rule
  // would be silent about half the boxes on this app's two set-a-password forms.
  for (const [source, wrong] of [[setsOnly('"current-password"'), "sets"], [checksOnly('"new-password"'), "authenticates"]] as const) {
    const said = verdicts(source);
    assert.equal(said.filter((s) => s !== null).length, said.length, `a wrong constant on a ${wrong}-only form read as fine`);
    for (const s of said) assert.match(s!, new RegExp(`only ${wrong} with`));
  }
});

test("the branch that names the jobs is read, not assumed", () => {
  const spelling = jobSpelling(withoutComments(bothJobs('"new-password"')));
  assert.equal(spelling.get("login"), "authenticates");
  assert.equal(spelling.get("signup"), undefined, "nothing compares that form's parameter to signup, so nothing should claim to know it");
  // With the word in play, both halves come back — and the derivation that
  // reads them backwards is the same wrong claim wearing a conditional.
  const derived = withoutComments(bothJobs('{job === "signup" ? "new-password" : "current-password"}'));
  assert.equal(jobSpelling(derived).get("signup"), "sets");
  assert.equal(jobSpelling(derived).get("login"), "authenticates");
});

test("a derivation that runs backwards is caught by running it", async () => {
  const inverted = '{job === "signup" ? "current-password" : "new-password"}';
  const code = withoutComments(bothJobs(inverted));
  const [field] = fieldsIn("made-up.tsx", bothJobs(inverted));
  const run = await derivation("made-up.tsx", code, field.expr!, "job");
  const spelling = jobSpelling(code);
  const wrong = [...spelling].filter(([word, job]) => run(word) !== WANTED[job]);
  assert.equal(wrong.length, 2, "an inverted derivation read as right on at least one of the two jobs");
});

test("prose about a password box is not a password box", () => {
  // The words in this very file's header, and in the docblocks over the code
  // it checks. Read without stripping, they are a form doing both jobs with a
  // pinned token — a failure invented out of a comment, which is how a guard
  // gets deleted.
  const talk = `
    /**
     * <input type="password" autoComplete="current-password" value={secret} />
     * sits on a form calling supabase.auth.signUp({ password }) and
     * supabase.auth.signInWithPassword({ password }).
     */
    // <input type="password" autoComplete="new-password" value={secret} />
    export const NOTE = "current-password";
  `;
  assert.deepEqual(fieldsIn("made-up.tsx", talk), []);
  assert.deepEqual(passwordCalls(withoutComments(talk)), []);
});

test("a field that is not a password box is left alone", () => {
  const other = `
    <input type="text" value={query} autoComplete="off" />
    <input type="email" value={address} autoComplete="email" />
    <textarea value={notes} />
  `;
  assert.deepEqual(fieldsIn("made-up.tsx", other), []);
});
