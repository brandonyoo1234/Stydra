/**
 * The answer nobody hears, when the answer isn't held in a message.
 *
 * tests/status-announced.test.ts made this app's rule: a message rendered from
 * state is announced, `role="alert"` for something that went wrong and
 * `role="status"` for something that went right, because nothing on these
 * screens moves focus and a paragraph appearing below the button somebody just
 * pressed is silence to a screen reader. It finds the messages by the name of
 * the state holding one — `error`, `avatarMsg`, `usernameMsg`, `saveError` —
 * which is the only signal available in a suite with no DOM, and it is a good
 * one: this app names its message state consistently.
 *
 * It is not the only way a screen keeps an answer. /settings' "Download my
 * data" holds its answer in a state machine —
 *
 *   const [exportState, setExportState] =
 *     useState<"idle" | "working" | "done" | "partial" | "failed">("idle");
 *
 * — and paints one of three sentences from it. Not one of the three carried a
 * role. They were the only messages left on that page without one, and not
 * because anyone decided it: `exportState` is not named like a message, and
 * `{exportState === "failed" && (` is not shaped like one, so the net went past
 * them twice over. Pressing the button and hearing nothing was the entire
 * experience of it whether the file arrived, arrived short, or never came.
 *
 * The short read is the one worth interrupting for. That file is the copy of an
 * account somebody keeps *after* deleting it — the privacy policy points them
 * at this screen to get it — and "some of it is missing" is the one thing about
 * it that cannot wait for them to happen to look.
 *
 * So this is the same rule over the shape the other one cannot see: **a screen
 * that reports the outcome of an action through a state machine announces it
 * too.** Which states those are is worked out rather than listed. A union of
 * string literals is a state machine; a member of it is an *outcome* when every
 * place that sets it sits after an `await` in the async function doing the work
 * — which is what separates the result of a round trip from a mode the student
 * picked (a tab, an input mode) or a flag raised on the way in ("working").
 * That classifier is checked against both sides below before it is trusted, so
 * a scan that has quietly stopped discriminating fails rather than passes.
 *
 * There is no DOM in this suite, so the wiring is checked by reading it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import en from "../lib/i18n/dictionaries/en";
import { withoutComments } from "./strip-comments";
import { sources, block, blockEnd, typeArgsEnd } from "./source-scan";

/** A live region: a literal role, or a conditional that can only be one. */
const ANNOUNCED = /role="(status|alert)"|role=\{[^}]*"(status|alert)"|aria-live=/;
/** The half of it that interrupts. */
const INTERRUPTS = /role="alert"|role=\{[^}]*"alert"|aria-live="assertive"/;
/**
 * The one red this app paints a failure in — the same value in every card,
 * every field message and every banner. It is how a sentence says which of the
 * two roles it is owed without a word list deciding for it.
 */
const FAILURE_RED = "#F87171";

/* ---------------------------------------------------- finding the machines */

type Machine = {
  rel: string;
  code: string;
  name: string;
  members: string[];
  /** The members that only ever get set after a round trip. */
  outcomes: string[];
};

/**
 * Every async function body in a file.
 *
 * The unit an `await` is measured inside. Measuring against the nearest
 * enclosing brace instead would call `setExportState("partial")` a mode,
 * because the `if` block it sits in has no await of its own; measuring against
 * the whole component would call everything an outcome, because a component
 * with any async work in it has an `await` somewhere above every line.
 */
function asyncBodies(code: string): string[] {
  const out: string[] = [];
  for (const m of code.matchAll(
    /async\s+function\s+\w+\s*\(|async\s*\([^)]*\)\s*=>\s*\{|async\s+\w+\s*=>\s*\{/g,
  )) {
    const open = code.indexOf("{", m.index + m[0].length - 1);
    if (open >= 0) out.push(block(code, open));
  }
  return out;
}

/** Every literal `setX("m")` in the file, wherever it is. */
function assignments(code: string, setter: string, member: string): number {
  const call = `${setter}("${member}")`;
  return [...code.matchAll(new RegExp(call.replace(/[()"]/g, "\\$&"), "g"))].length;
}

function machines(): Machine[] {
  const out: Machine[] = [];
  for (const [rel, raw] of sources()) {
    if (!rel.endsWith(".tsx")) continue;
    const code = withoutComments(raw);
    const bodies = asyncBodies(code);
    for (const d of code.matchAll(/const \[(\w+), (set\w+)\] = useState</g)) {
      const [name, setter] = [d[1], d[2]];
      // `typeArgsEnd`, not `[^>]*`: a union holding a generic — `Foo<Bar> |
      // null` — ends the regex early and loses half its members.
      const lt = d.index + d[0].length - 1;
      const args = code.slice(lt + 1, Math.max(lt + 1, typeArgsEnd(code, lt) - 1));
      const members = [...args.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
      if (members.length < 2) continue;

      const outcomes = members.filter((mem) => {
        const call = `${setter}("${mem}")`;
        let inBodies = 0;
        let afterAwait = 0;
        for (const body of bodies) {
          let i = body.indexOf(call);
          while (i >= 0) {
            inBodies++;
            if (/\bawait\b/.test(body.slice(0, i))) afterAwait++;
            i = body.indexOf(call, i + 1);
          }
        }
        // Every assignment, and every one of them past a round trip. One set
        // from a click handler — or from anywhere with no `await` before it —
        // and this is something the student chose, not something we found out.
        return inBodies > 0 && inBodies === afterAwait && inBodies === assignments(code, setter, mem);
      });
      out.push({ rel, code, name, members, outcomes });
    }
  }
  return out;
}

/* --------------------------------------------------- finding the sentences */

type Shown = {
  rel: string;
  line: number;
  name: string;
  member: string;
  jsx: string;
};

/**
 * The elements that exist *because* an outcome happened.
 *
 * The test has to start the container — `{exportState === "failed" && (` — not
 * merely appear inside one. /friends words one banner with
 * `t(actionError === "request" ? … : …)`, and the element around that already
 * carries its role from the state the other rule found; a scan that counted the
 * inner ternary would be reading the wrong element's attributes and would
 * report a miss on a screen that got it right.
 *
 * `t(` is required, because this is a rule about a sentence being spoken. A
 * branch that swaps a colour or an icon on the same state is not one.
 */
function shown(m: Machine): Shown[] {
  const out: Shown[] = [];
  for (const member of m.outcomes) {
    for (const j of m.code.matchAll(
      new RegExp(`\\{\\s*${m.name} === "${member}"\\s*(&&|\\?)`, "g"),
    )) {
      const jsx = block(m.code, j.index);
      if (!/\bt\(/.test(jsx)) continue;
      out.push({
        rel: m.rel,
        line: m.code.slice(0, j.index).split("\n").length,
        name: m.name,
        member,
        jsx,
      });
    }
  }
  return out;
}

const MACHINES = machines();
const SHOWN = MACHINES.flatMap(shown);

/** Resolves a dotted key against the dictionary the app is written in. */
function phrase(key: string): string | undefined {
  let node: unknown = en;
  for (const part of key.split(".")) {
    if (typeof node !== "object" || node === null) return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === "string" ? node : undefined;
}

/* ------------------------------------------------------------------ guards */

test("the walk reaches the app's screens, not one of them", () => {
  const files = new Set(MACHINES.map((m) => m.rel));
  assert.ok(
    MACHINES.length >= 6,
    `only found ${MACHINES.length} string-union states in the whole app — the scan has stopped finding them`,
  );
  assert.ok(
    files.size >= 4,
    `every string-union state found is in ${files.size} file(s); this rule is meant to reach every screen`,
  );
});

test("a mode the student picked is not read as an outcome", () => {
  const modeOnly = MACHINES.filter((m) => m.outcomes.length === 0);
  const withOutcomes = MACHINES.filter((m) => m.outcomes.length > 0);
  // Both sides have to be populated for the classifier to be doing any work: a
  // rule that called everything an outcome would be a rule about tabs, and one
  // that called nothing an outcome would pass by not looking.
  assert.ok(
    modeOnly.length >= 3,
    `only ${modeOnly.length} of ${MACHINES.length} state machines were read as modes — the "after an await" test has stopped discriminating`,
  );
  assert.ok(
    withOutcomes.length >= 1,
    "no state machine in the app reports the result of anything — the classifier finds nothing",
  );
  // And inside a machine that has outcomes, the members set on the way in are
  // still modes. `idle` and `working` are not answers.
  assert.ok(
    withOutcomes.some((m) => m.outcomes.length < m.members.length),
    "every member of every machine was read as an outcome, including the ones set before the request",
  );
});

test("an outcome a student is shown is announced", () => {
  assert.ok(SHOWN.length > 0, "no outcome sentence found anywhere — the finder sees nothing to check");
  const silent = SHOWN.filter((s) => !ANNOUNCED.test(s.jsx));
  assert.deepEqual(
    silent.map((s) => `${s.rel}:${s.line} ${s.name}==="${s.member}"`),
    [],
    "these sentences appear in answer to a press and are never spoken",
  );
});

test("an outcome that went wrong interrupts", () => {
  const wrong = SHOWN.filter((s) => s.jsx.includes(FAILURE_RED));
  assert.ok(
    wrong.length > 0,
    "no outcome sentence is painted in the failure colour — the colour test has stopped matching",
  );
  for (const s of wrong) {
    assert.ok(
      INTERRUPTS.test(s.jsx),
      `${s.rel}:${s.line} ${s.name}==="${s.member}" is painted as a failure and left as a polite status`,
    );
  }
});

test("an outcome that went right does not", () => {
  const right = SHOWN.filter((s) => !s.jsx.includes(FAILURE_RED));
  assert.ok(
    right.length > 0,
    "every outcome sentence reads as a failure — this side of the rule is checking nothing",
  );
  for (const s of right) {
    assert.ok(
      ANNOUNCED.test(s.jsx) && !INTERRUPTS.test(s.jsx),
      `${s.rel}:${s.line} ${s.name}==="${s.member}" is good news and cuts across whatever was being read`,
    );
  }
});

test("the last answer is taken down before the next attempt", () => {
  for (const m of MACHINES) {
    if (m.outcomes.length === 0) continue;
    if (!shown(m).length) continue;
    // A live region is only safe while the element carrying it mounts fresh for
    // each answer. That holds because the action puts the machine back to a
    // member that renders nothing before its first await — so the previous
    // sentence is off the screen while this attempt is in flight, rather than
    // its text changing under a reader already holding it. Without that step
    // the role is a promise the markup can't keep.
    const resets = m.members.filter((mem) => !m.outcomes.includes(mem));
    const cleared = resets.some((mem) =>
      asyncBodies(m.code).some((body) => {
        const at = body.indexOf(`${m.name.replace(/^(\w)/, (c) => "set" + c.toUpperCase())}("${mem}")`);
        return at >= 0 && !/\bawait\b/.test(body.slice(0, at));
      }),
    );
    assert.ok(
      cleared,
      `${m.rel}: ${m.name} announces its answers but never goes back to a quiet state, so one answer replaces another inside a live element`,
    );
  }
});

test("an outcome says something the app can actually say", () => {
  for (const s of SHOWN) {
    const keys = [...s.jsx.matchAll(/\bt\(\s*"([^"]+)"/g)].map((m) => m[1]);
    assert.ok(keys.length > 0, `${s.rel}:${s.line} renders no key at all`);
    for (const key of keys) {
      assert.ok(
        phrase(key),
        `${s.rel}:${s.line} ${s.name}==="${s.member}" says "${key}", which is not in the dictionary`,
      );
    }
  }
});

test("every answer /settings gives to a press is announced", () => {
  const [, raw] = sources().find(([rel]) => rel === "app/settings/page.tsx")!;
  const code = withoutComments(raw);

  // Both shapes at once, which is the point: the page keeps four of its answers
  // in message state and three in a state machine, and a student pressing a
  // button has no idea which kind of state is behind the sentence they are
  // owed. The name-matched half is tests/status-announced.test.ts's rule,
  // re-read here so a role removed from either half fails on this screen.
  const answers: { line: number; jsx: string }[] = [];
  for (const decl of code.matchAll(/const \[(\w*(?:[Mm]sg|[Ee]rror)\w*), set\w+\]/g)) {
    for (const m of code.matchAll(new RegExp(`\\{\\s*${decl[1]}\\s*&&[^(<]*[(<]`, "g"))) {
      const open = code.lastIndexOf("{", m.index);
      answers.push({ line: code.slice(0, m.index).split("\n").length, jsx: code.slice(m.index, blockEnd(code, open)) });
    }
  }
  for (const s of SHOWN) if (s.rel === "app/settings/page.tsx") answers.push({ line: s.line, jsx: s.jsx });

  assert.ok(
    answers.length >= 6,
    `only found ${answers.length} answers on /settings — the page has more than that and the scan is missing some`,
  );
  const silent = answers.filter((a) => !ANNOUNCED.test(a.jsx)).map((a) => `app/settings/page.tsx:${a.line}`);
  assert.deepEqual(silent, [], "/settings answers a press here without saying anything out loud");
});

test("the containers being read are whole", () => {
  for (const s of SHOWN) {
    assert.equal(
      blockEnd(s.jsx, 0),
      s.jsx.length,
      `${s.rel}:${s.line} the braces of the container walked to the wrong place`,
    );
    assert.ok(
      s.jsx.length < 2000,
      `${s.rel}:${s.line} the container is ${s.jsx.length} chars — the walker has swallowed the rest of the page`,
    );
  }
});
