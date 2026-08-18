/**
 * "No one found with that username." — said about a username nobody searched.
 *
 * The /friends search box holds two strings and the page only ever kept one.
 * `searchResults`, `searched` and `searchFailed` were raised when Search was
 * pressed and then left alone; none of them remembered what had been searched.
 * So the moment the student typed anything else, all three went on answering a
 * question that was no longer on the screen.
 *
 * The student searches `sam`, is told nobody has that username, realises they
 * meant `samuel`, types it — and the sentence underneath, which has been asked
 * nothing about `samuel`, still says nobody has that username. It reads as an
 * answer, so they stop. The red failure line does the same under a name that
 * was never sent anywhere, which reads as that name being what went wrong. And
 * the rows are the same defect wearing controls: Add friend, Accept, a status
 * pill — claims about particular pairs of people, left sitting under a box that
 * names somebody else. A search still in flight when the box is typed over
 * lands into exactly that state on its own.
 *
 * The rule is the doctrine one: a message that describes an input has to be
 * about that input. So the answer carries the query it was raised for
 * (lib/search-answer.ts, pure), and the panel draws it only while the box still
 * holds that query — up to the whitespace the search itself trims, because a
 * trailing space is not a second question and blanking a true answer for one
 * would be this rule causing the same harm from the other side.
 *
 * Checked as a property over a generated corpus rather than as a handful of
 * examples: the interesting part is the boundary between "still about this" and
 * "about something else", and a boundary is not tested by naming two points.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { answerFor, searchTerm, type SearchAnswer } from "../lib/search-answer";
import { src, guardsAt } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ── the corpus ─────────────────────────────────────────────────────────────

/** Deterministic, so a failure is the same failure tomorrow. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

type Found = { user_id: string; username: string; avatar_url: string };

/**
 * The shapes a username query actually comes in. Prefixes and extensions of one
 * another on purpose — `sam` / `samuel` is the exact edit the defect is about —
 * plus the ones that are not letters at all, because a username may be `jo_e`
 * and Postgres reads `_` as a wildcard.
 */
const QUERIES = [
  "sam", "samuel", "sa", "s", "Sam", "SAM", "sAm",
  "jo_e", "jo e", "zed", "zedwina", "abe_zed",
  "élan", "Élan", "日", "日本", "a".repeat(30), "%", "_", "", "   ",
];

/** Whitespace the search itself would have stripped before asking anything. */
const PADS = ["", " ", "  ", "\t", "\n", " \t "];

const pick = <T,>(r: () => number, xs: T[]): T => xs[Math.floor(r() * xs.length) % xs.length];

/** The same letters, other case — a different question with a different answer. */
const flipCase = (s: string) =>
  [...s].map((c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase())).join("");

const person = (tag: string): Found => ({
  user_id: `user-${tag}`,
  username: `name-${tag}`,
  avatar_url: "",
});

type Case = {
  answer: SearchAnswer<Found>;
  typed: string;
  /** How this `typed` was made, for the guards below. */
  how: "exact" | "padded" | "case" | "other" | "cleared" | "prefix";
};

function corpus(): Case[] {
  const r = rng(20260818);
  const out: Case[] = [];
  for (let i = 0; i < 90; i++) {
    const query = pick(r, QUERIES) + (r() < 0.25 ? pick(r, PADS) : "");
    const failed = r() < 0.4;
    // Failures carry rows sometimes: a read that failed is not the same claim
    // as a read that found nobody, whatever came back alongside the error.
    const count = failed ? (r() < 0.3 ? 2 : 0) : pick(r, [0, 0, 1, 3, 10]);
    const rows = Array.from({ length: count }, (_, k) => person(`${i}-${k}`));
    const answer: SearchAnswer<Found> = { query, failed, rows };

    const trimmed = searchTerm(query);
    const others = QUERIES.filter((q) => searchTerm(q) !== trimmed);
    const variants: Case[] = [
      { answer, typed: query, how: "exact" },
      { answer, typed: `${pick(r, PADS)}${trimmed}${pick(r, PADS)}`, how: "padded" },
      { answer, typed: flipCase(trimmed), how: "case" },
      { answer, typed: pick(r, others), how: "other" },
      { answer, typed: pick(r, ["", " ", "\t", "  \n "]), how: "cleared" },
      { answer, typed: trimmed.slice(0, Math.max(0, trimmed.length - 1)), how: "prefix" },
    ];
    out.push(...variants);
  }
  return out;
}

const CASES = corpus();

/** The rule, stated straight, as the oracle every case is read against. */
function expected(answer: SearchAnswer<Found> | null, typed: string): string {
  if (answer === null) return "idle";
  const term = typed.trim();
  if (term === "") return "idle";
  if (term !== answer.query.trim()) return "idle";
  if (answer.failed) return "failed";
  if (answer.rows.length === 0) return "none";
  return "results";
}

const matches = (c: Case) => expected(c.answer, c.typed) !== "idle";

// ── the corpus is worth running ────────────────────────────────────────────

test("the generated cases actually reach every shape the rule turns on", () => {
  const kinds = new Set(CASES.map((c) => answerFor(c.answer, c.typed).kind));
  assert.deepEqual([...kinds].sort(), ["failed", "idle", "none", "results"],
    "the corpus never reaches one of the four answers, so the rule is untested there");

  const live = CASES.filter(matches);
  const stale = CASES.filter((c) => !matches(c));
  assert.ok(live.length >= 60, `only ${live.length} cases still describe the box`);
  assert.ok(stale.length >= 200, `only ${stale.length} cases have been typed over`);

  // The three edits that must silence the panel, separately — a corpus that
  // only ever swapped one whole word for another would pass a rule that stops
  // at the first character.
  for (const how of ["other", "cleared", "prefix", "case"] as const) {
    const n = CASES.filter((c) => c.how === how && !matches(c)).length;
    assert.ok(n >= 15, `only ${n} '${how}' cases are stale`);
  }

  // And the one edit that must NOT silence it, which is what stops the rule
  // being satisfied by blanking the panel on every keystroke.
  const padded = CASES.filter((c) => c.how === "padded" && c.typed !== c.answer.query && matches(c));
  assert.ok(padded.length >= 30, `only ${padded.length} padded cases differ from the stored query yet still match`);

  // Both halves of "a failure is not an emptiness".
  const failedEmpty = CASES.filter((c) => matches(c) && c.answer.failed && c.answer.rows.length === 0);
  const failedRows = CASES.filter((c) => matches(c) && c.answer.failed && c.answer.rows.length > 0);
  const readEmpty = CASES.filter((c) => matches(c) && !c.answer.failed && c.answer.rows.length === 0);
  assert.ok(failedEmpty.length >= 10, `only ${failedEmpty.length} live failures came back with nothing`);
  assert.ok(failedRows.length >= 5, `only ${failedRows.length} live failures came back with rows`);
  assert.ok(readEmpty.length >= 10, `only ${readEmpty.length} live searches found nobody`);
});

// ── the rule ───────────────────────────────────────────────────────────────

test("every case answers the box, or answers nothing", () => {
  for (const c of CASES) {
    assert.equal(
      answerFor(c.answer, c.typed).kind,
      expected(c.answer, c.typed),
      `${JSON.stringify(c.answer)} vs ${JSON.stringify(c.typed)} (${c.how})`,
    );
  }
});

test("a box nobody has searched is answered with nothing", () => {
  for (const c of CASES) {
    assert.deepEqual(answerFor(null, c.typed), { kind: "idle" },
      `something was said about ${JSON.stringify(c.typed)} before anyone searched it`);
  }
});

test("an answer to another query is not shown, and brings no rows with it", () => {
  for (const c of CASES.filter((x) => !matches(x))) {
    const out = answerFor(c.answer, c.typed);
    assert.deepEqual(out, { kind: "idle" },
      `${JSON.stringify(c.answer.query)}'s answer survived into ${JSON.stringify(c.typed)}`);
    assert.equal("rows" in out, false, "a panel with nothing to say handed over rows anyway");
  }
});

test("whitespace is not an edit, because the search trimmed it too", () => {
  // The other side of the rule. Blanking the panel whenever the raw strings
  // differ would pass every test above and lose a true answer to a stray space.
  for (const c of CASES.filter((x) => x.how === "padded" && matches(x))) {
    assert.notEqual(answerFor(c.answer, c.typed).kind, "idle",
      `a true answer was thrown away over whitespace: ${JSON.stringify(c.typed)}`);
    assert.deepEqual(
      answerFor(c.answer, c.typed),
      answerFor(c.answer, searchTerm(c.answer.query)),
      "padding changed the answer",
    );
  }
});

test("the same letters in another case is another question", () => {
  // `ilike` finds the same people either way, but the ranking that picks which
  // ten of them are shown is not case-blind — so this really is a query nobody
  // has asked, and the panel has no answer to it.
  const seen = CASES.filter((c) => c.how === "case" && searchTerm(c.typed) !== searchTerm(c.answer.query));
  assert.ok(seen.length >= 15, `only ${seen.length} case-flipped queries actually differ`);
  for (const c of seen) {
    assert.deepEqual(answerFor(c.answer, c.typed), { kind: "idle" },
      `${JSON.stringify(c.typed)} was answered with what ${JSON.stringify(c.answer.query)} found`);
  }
});

test("a search that failed never reads as a username nobody has", () => {
  // The doctrine line, on this screen: nothing came back is not nobody exists.
  for (const c of CASES.filter((x) => matches(x) && x.answer.failed)) {
    assert.deepEqual(answerFor(c.answer, c.typed), { kind: "failed" },
      `a failed search was reported as ${answerFor(c.answer, c.typed).kind}`);
  }
});

test("a search that landed and found nobody says so", () => {
  for (const c of CASES.filter((x) => matches(x) && !x.answer.failed && x.answer.rows.length === 0)) {
    assert.deepEqual(answerFor(c.answer, c.typed), { kind: "none" });
  }
});

test("the people found are handed over whole, in the order they were ranked", () => {
  const live = CASES.filter((x) => matches(x) && !x.answer.failed && x.answer.rows.length > 0);
  assert.ok(live.length >= 25, `only ${live.length} cases have rows to hand over`);
  for (const c of live) {
    const out = answerFor(c.answer, c.typed);
    assert.equal(out.kind, "results");
    assert.deepEqual(out.kind === "results" ? out.rows : null, c.answer.rows,
      "the rows that came back are not the rows that go on the screen");
  }
});

test("an empty box is never an answer, whatever is stored", () => {
  for (const c of CASES) {
    for (const blank of ["", " ", "\t\n", "     "]) {
      assert.deepEqual(answerFor(c.answer, blank), { kind: "idle" },
        `a cleared box was answered from ${JSON.stringify(c.answer.query)}`);
    }
  }
});

// ── the screen asks the box, not the last press ────────────────────────────

const PAGE = "app/friends/page.tsx";
const page = withoutComments(src(PAGE));

test("the panel is drawn from the answer checked against the text in the box", () => {
  const call = /const (\w+) = answerFor\((\w+), (\w+)\);/.exec(page);
  assert.ok(call, `${PAGE} no longer checks its search answer against anything`);
  const [, outcome, stored, typed] = call;

  // The live box, not the query the answer was filed under — handing it its
  // own query back is the check written so that it always passes.
  assert.match(
    page,
    new RegExp(`value=\\{${typed}\\}`),
    `answerFor is asked about ${typed}, which is not what the search input renders`,
  );
  assert.match(
    page,
    new RegExp(`onChange=\\{\\(e\\) => set${typed[0].toUpperCase()}${typed.slice(1)}\\(e\\.target\\.value\\)\\}`),
    `${typed} is not the state the student's typing writes`,
  );

  // Nothing reads the raw answer's rows. That is the defect available in one
  // word: `searchAnswer?.rows ?? []` renders the last search's people under
  // whatever the box says now, and it type-checks.
  assert.doesNotMatch(
    page,
    new RegExp(`${stored}[\\s?.!]*\\.rows`),
    "the stored rows reach the screen without being checked against the box",
  );
  assert.match(
    page,
    new RegExp(`const searchResults = ${outcome}\\.kind === "results" \\? ${outcome}\\.rows : \\[\\]`),
    "the rows on screen are no longer the ones the check allowed",
  );

  // Both sentences, found by looking for them rather than by naming the
  // branches, so a third thing this panel says has to join them or fail here.
  const claims = [...page.matchAll(/t\("friends\.(noResults|searchFailed)"\)/g)];
  assert.equal(claims.length, 2, `${claims.length} answer sentences in ${PAGE}, expected 2`);
  for (const claim of claims) {
    const guards = guardsAt(page, claim.index);
    assert.ok(
      guards.some((g) => g.includes(`${outcome}.kind ===`)),
      `${claim[0]} is drawn without asking whether it is about the box: ${JSON.stringify(guards)}`,
    );
  }
});

test("no piece of the old answer is left behind to be shown on its own", () => {
  // Three separate flags were three separate ways to describe the wrong query.
  // One value, or the rule has a way around it.
  assert.doesNotMatch(page, /\bconst \[search(?:ed|Failed|Results)\b/,
    "a piece of the search answer is back in state on its own");
  assert.match(
    page,
    /const \[searchAnswer, setSearchAnswer\] = useState<SearchAnswer<\w+> \| null>\(null\)/,
    "the answer no longer travels with the query it was raised for",
  );
  // Every write files the answer under a query. A write missing one would not
  // type-check, but a write filing it under the wrong string would.
  const writes = [...page.matchAll(/setSearchAnswer\(\{ query, failed: (true|false), rows:/g)];
  assert.equal(
    writes.length,
    4,
    `${writes.length} answers are raised, expected 4 (no id, error, found, threw)`,
  );
  assert.deepEqual(writes.map((w) => w[1]).sort(), ["false", "true", "true", "true"]);
  // Whatever `query` is bound from, it is not the raw box: a trailing space in
  // the box would otherwise stale every answer the moment it landed.
  const filed = /\n +const query = ([\w.()]+);/.exec(page);
  assert.ok(filed, "the query an answer is filed under is not bound in one place any more");
  assert.notEqual(filed[1], "searchQuery", "an answer is filed under the untrimmed box");
});
