/**
 * The one panel on /share/[share_id] that is about the reader, not the pack.
 *
 * "Save this pack to your account", with **Save to my packs** under it, is a
 * sentence addressed to somebody who does not have the pack. The person it was
 * said to most often is the one person it is false about: you paste your own
 * link into the group chat and then open it to check it worked, and the page
 * offers you a copy of your own notes. Pressing it takes one — a second row in
 * the library under the same title, with empty `card_progress`, and
 * `runSavePack` then navigates to the fork rather than the original. Nothing on
 * any screen afterwards says which of the two is the pack they have been
 * studying.
 *
 * So there are three claims here and each one is checked against what raised
 * it, rather than against a list of screenshots:
 *
 *  1. **The route's answer is a fact.** `owner` is `verified reader id ===
 *     packs.user_id`, decided in the only place that holds both halves, and it
 *     appears only in the branch where GoTrue actually answered. Driven here by
 *     running the real handler against a Supabase that is a local HTTP server
 *     answering as PostgREST and GoTrue — including its `select=` projection,
 *     because a read that forgets to name the owner column is exactly the way
 *     this answer turns into a quiet "no" for everybody.
 *  2. **The page's panel is a function of that fact.** Both panels' render
 *     conditions are lifted out of the page's own JSX, compiled, and driven
 *     over a seeded corpus of component states. The rule asserted is that
 *     exactly one panel is drawn and that neither ever addresses the wrong
 *     reader — not that any particular sentence appears.
 *  3. **The state behind the panel may only be raised by the route.** Its
 *     initial value is `false`, and every write to it is a strict `=== true`
 *     against a field of the parsed response body. The field's *name* is read
 *     off the page and then used to address the route's answer in (1), so the
 *     two halves of the contract cannot drift apart without this file failing.
 *
 * `null` is not `false` here in the usual way: a body with no such field — an
 * older deployment answering a newly-loaded page — is not evidence of
 * ownership, and falls to the Save button, which is where this page has always
 * been. Wrong in the direction that offers a duplicate rather than the one that
 * tells a stranger the pack in front of them is theirs.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { SupabaseClient } from "@supabase/supabase-js";

import { GET } from "../app/api/share/[share_id]/route";
import { readSharedPack } from "../lib/shared-pack";
import { src, skipString, blockEnd, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** Deterministic, so a failure is the same failure on the next run. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

// ── 1. reading the page's own wiring ─────────────────────────────────────────

const PAGE = "app/share/[share_id]/SharePackView.tsx";
const SRC = withoutComments(src(PAGE));

/**
 * The region of the file that is the screen.
 *
 * Bounded rather than swept, because the brace walk below cannot tell a JSX
 * expression container from a function body, and a top-level `a ? b : c` in the
 * component's statements would read as a render condition nothing is drawn
 * under.
 */
const [JSX_OPEN, JSX_CLOSE] = (() => {
  const decl = SRC.indexOf("export default function SharePackView");
  assert.ok(decl >= 0, `${PAGE} no longer exports SharePackView as its default`);
  // The widest one: `return () => { alive = false; }` is also a `return (`, and
  // picking the first match reads the effect's teardown as the screen.
  let best: [number, number] = [-1, -1];
  for (let i = SRC.indexOf("return (", decl); i >= 0; i = SRC.indexOf("return (", i + 1)) {
    const open = i + "return ".length;
    const close = closeParen(SRC, open);
    if (close - open > best[1] - best[0]) best = [open, close];
  }
  assert.ok(best[0] > decl, "SharePackView no longer returns a parenthesised tree");
  return best;
})();

/** One condition a position is drawn under, and which side of it the position is on. */
type Guard = { cond: string; arm: "then" | "else" };

/**
 * The index of the `:` belonging to the `?` at `q`.
 *
 * Nested ternaries are counted rather than assumed away — `a ? b : c ? d : e`
 * is one line of this page's copy button — and `?.` / `??` are not ternaries.
 */
function ternaryColon(source: string, q: number): number {
  let depth = 0;
  let pending = 0;
  for (let i = q + 1; i < source.length; i++) {
    const c = source[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(source, i); continue; }
    if (c === "{") { i = blockEnd(source, i) - 1; continue; }
    if (c === "(" || c === "[") { depth++; continue; }
    if (c === ")" || c === "]") { if (depth === 0) return source.length; depth--; continue; }
    if (depth !== 0) continue;
    if (c === "?" && source[i + 1] !== "." && source[i + 1] !== "?") { pending++; continue; }
    if (c === ":") { if (pending === 0) return i; pending--; }
  }
  return source.length;
}

/**
 * The render condition of the expression container opening at `open`, if it has
 * one, and the arm `at` sits in.
 *
 * An arm begins where an operator just ended, which is what separates the `(`
 * of `cond && (` from the `(` of `(a || b) && …`. A container whose first
 * top-level token is JSX with no operator in front of it guards nothing.
 */
function headGuard(source: string, open: number, at: number): Guard | null {
  let depth = 0;
  let lastOp: "&&" | "||" | null = null;
  let lastOpEnd = -1;
  for (let i = open + 1; i < at; i++) {
    const c = source[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(source, i); continue; }
    if (c === "{") { i = blockEnd(source, i) - 1; continue; }
    if (depth === 0 && (c === "(" || c === "<")) {
      if (lastOp && source.slice(lastOpEnd, i).trim() === "") {
        return { cond: source.slice(open + 1, lastOpEnd - 2).trim(), arm: lastOp === "&&" ? "then" : "else" };
      }
      if (c === "<") return null;
      depth++;
      continue;
    }
    if (c === "(" || c === "[") { depth++; continue; }
    if (c === ")" || c === "]") { depth--; continue; }
    if (depth !== 0) continue;
    if (c === "?" && source[i + 1] !== "." && source[i + 1] !== "?") {
      return { cond: source.slice(open + 1, i).trim(), arm: at < ternaryColon(source, i) ? "then" : "else" };
    }
    if ((c === "&" && source[i + 1] === "&") || (c === "|" && source[i + 1] === "|")) {
      lastOp = c === "&" ? "&&" : "||";
      i += 1;
      lastOpEnd = i + 1;
    }
  }
  // Inside the operand of an `&&` / `||` whose arm was not parenthesised.
  if (lastOp) return { cond: source.slice(open + 1, lastOpEnd - 2).trim(), arm: lastOp === "&&" ? "then" : "else" };
  return null;
}

/** Every condition, outermost first, that has to hold for `at` to be drawn. */
function guardChain(at: number): Guard[] {
  const opens: number[] = [];
  for (let i = JSX_OPEN; i < at; i++) {
    const c = SRC[i];
    if (c === '"' || c === "'" || c === "`") { i = skipString(SRC, i); continue; }
    if (c === "{") opens.push(i);
    else if (c === "}") opens.pop();
  }
  const out: Guard[] = [];
  for (const open of opens) {
    const g = headGuard(SRC, open, at);
    if (g) out.push(g);
  }
  return out;
}

/** The single occurrence of a marker in the screen, as an offset. */
function only(marker: string): number {
  let count = 0;
  let at = -1;
  for (let i = SRC.indexOf(marker); i >= 0; i = SRC.indexOf(marker, i + 1)) {
    if (i >= JSX_OPEN && i < JSX_CLOSE) { count++; at = i; }
  }
  assert.equal(count, 1, `${marker} should appear exactly once in ${PAGE}'s tree, found ${count}`);
  return at;
}

/**
 * What this screen can be in the middle of.
 *
 * Every name a lifted condition is allowed to mention. A rewiring that reaches
 * for something else fails `compile` below by name rather than passing quietly
 * on a condition nothing evaluated.
 */
const STATE_KEYS = [
  "loading", "pack", "loadError", "signedIn",
  "ownPack", "savedId", "savingPack", "saveError", "copied",
] as const;
type State = Record<(typeof STATE_KEYS)[number], unknown>;

const RESERVED = new Set(["true", "false", "null", "undefined", "typeof", "void", "in", "instanceof"]);

/** The free names a condition reads, property accesses and literals excluded. */
function identifiers(cond: string): string[] {
  const bare = cond.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""');
  return [...new Set(bare.match(/(?<![.\w$])[A-Za-z_$][\w$]*/g) ?? [])].filter((n) => !RESERVED.has(n));
}

function compile(cond: string): (s: State) => boolean {
  for (const name of identifiers(cond)) {
    assert.ok(
      (STATE_KEYS as readonly string[]).includes(name),
      `the render condition ${JSON.stringify(cond)} reads ${name}, which this test knows nothing about — ` +
      "add it to STATE_KEYS and to the corpus so the rule below is still being driven over it",
    );
  }
  const fn = new Function(...STATE_KEYS, `return Boolean(${cond});`) as (...args: unknown[]) => boolean;
  return (s) => fn(...STATE_KEYS.map((k) => s[k]));
}

/** Is the marker at `at` on the screen in state `s`? */
function renders(chain: Guard[], s: State): boolean {
  return chain.every(({ cond, arm }) => compile(cond)(s) === (arm === "then"));
}

// The two panels, named by the claim each one makes rather than by its markup.
const OWN_CLAIM = guardChain(only("invite.ownPack"));
const OWN_LINK = guardChain(only("/pack/${pack.id}"));
const OFFER_INTRO = guardChain(only(`{t("share.saveIntro")}`));
const OFFER_BUTTON = guardChain(only("share.saveToMyPacks"));
const OFFER_COPY = guardChain(only("share.openMyCopy"));
const OFFERS = [OFFER_INTRO, OFFER_BUTTON, OFFER_COPY];

/** The conditions both panels are drawn under — "the pack is on the screen". */
const SHARED: Guard[] = (() => {
  const out: Guard[] = [];
  for (let i = 0; i < Math.min(OWN_CLAIM.length, OFFER_INTRO.length); i++) {
    const a = OWN_CLAIM[i];
    const b = OFFER_INTRO[i];
    if (a.cond !== b.cond || a.arm !== b.arm) break;
    out.push(a);
  }
  return out;
})();

// ── 2. the corpus of screen states ───────────────────────────────────────────

type Named = { state: State; onScreen: boolean };

function corpus(): Named[] {
  const rand = rng(20260820);
  const pick = <T,>(xs: T[]): T => xs[Math.floor(rand() * xs.length) % xs.length];
  const out: Named[] = [];
  for (let i = 0; i < 240; i++) {
    const packLoaded = rand() < 0.72;
    const state: State = {
      loading: rand() < 0.2,
      pack: packLoaded ? { id: 3 + i, title: `Pack ${i}`, flashcards: [] } : null,
      loadError: !packLoaded && rand() < 0.4,
      signedIn: pick([true, false, null]),
      ownPack: rand() < 0.45,
      savedId: rand() < 0.3 ? 900 + i : null,
      savingPack: rand() < 0.25,
      saveError: rand() < 0.15 ? "Couldn't save" : null,
      copied: pick(["idle", "ok", "failed"]),
    };
    out.push({ state, onScreen: renders(SHARED, state) });
  }
  return out;
}

const STATES = corpus();

test("the corpus reaches every shape this rule is about", () => {
  assert.ok(SHARED.length > 0, "the two panels share no condition — the XOR below would be a claim about the whole file");
  assert.ok(
    OWN_CLAIM.length > SHARED.length && OFFER_INTRO.length > SHARED.length,
    "nothing tells the two panels apart, so one of them is drawn beside the other",
  );

  const on = STATES.filter((c) => c.onScreen);
  const owner = on.filter((c) => c.state.ownPack === true);
  const reader = on.filter((c) => c.state.ownPack !== true);
  assert.ok(owner.length >= 12, `only ${owner.length} states put the pack in front of its owner`);
  assert.ok(reader.length >= 12, `only ${reader.length} states put the pack in front of a reader`);
  assert.ok(STATES.length - on.length >= 8, "no state in the corpus keeps the pack off the screen");

  // The states a fix that only relabelled the button would still fail: an owner
  // who has already pressed Save this visit, and one mid-press.
  assert.ok(owner.filter((c) => c.state.savedId !== null).length >= 4, "no owner in the corpus has a saved copy");
  assert.ok(owner.filter((c) => c.state.savingPack === true).length >= 4, "no owner in the corpus is mid-save");
  assert.ok(reader.filter((c) => c.state.savedId !== null).length >= 4, "no reader in the corpus has a saved copy");
});

test("nothing on this screen ever offers the owner a copy of their own pack", () => {
  for (const { state } of STATES) {
    if (state.ownPack !== true) continue;
    for (const [i, chain] of OFFERS.entries()) {
      assert.equal(
        renders(chain, state), false,
        `offer #${i} is drawn for the pack's own owner in ${JSON.stringify(state)}`,
      );
    }
  }
});

test("nothing on this screen ever tells a reader the pack is already theirs", () => {
  for (const { state } of STATES) {
    if (state.ownPack === true) continue;
    assert.equal(renders(OWN_CLAIM, state), false, `the ownership claim is drawn in ${JSON.stringify(state)}`);
    assert.equal(renders(OWN_LINK, state), false, `the link to "the original" is drawn in ${JSON.stringify(state)}`);
  }
});

test("a pack on the screen carries exactly one panel about its reader", () => {
  for (const { state, onScreen } of STATES) {
    const own = renders(OWN_CLAIM, state);
    const offer = renders(OFFER_INTRO, state);
    if (!onScreen) {
      assert.equal(own || offer, false, `a panel is drawn with no pack under it in ${JSON.stringify(state)}`);
      continue;
    }
    assert.equal(own !== offer, true, `${own ? "both" : "neither"} panel is drawn in ${JSON.stringify(state)}`);
  }
});

test("the ownership claim and the way into the original are one panel", () => {
  for (const { state } of STATES) {
    assert.equal(
      renders(OWN_LINK, state), renders(OWN_CLAIM, state),
      `"this is your own pack" and the link into it disagree in ${JSON.stringify(state)}`,
    );
  }
});

// ── 3. where that state is allowed to come from ──────────────────────────────

/** The condition that tells the two panels apart, and the state behind it. */
const DISCRIMINATOR = (() => {
  const own = OWN_CLAIM[SHARED.length];
  const offer = OFFER_INTRO[SHARED.length];
  assert.equal(own.cond, offer.cond, "the two panels are drawn under two different conditions rather than two arms of one");
  assert.notEqual(own.arm, offer.arm, "the two panels are drawn under the same arm of the same condition");
  const names = identifiers(own.cond);
  assert.deepEqual(names.length, 1, `the panel condition ${JSON.stringify(own.cond)} is not a single piece of state`);
  return { cond: own.cond, name: names[0], ownArm: own.arm };
})();

/** The name of the field on the response body that the page reads it out of. */
const OWNER_FIELD = (() => {
  const decl = new RegExp(
    `const\\s*\\[\\s*${DISCRIMINATOR.name}\\s*,\\s*(\\w+)\\s*\\]\\s*=\\s*useState(?:<[^>]*>)?\\s*\\(([^)]*)\\)`,
  ).exec(SRC);
  assert.ok(decl, `${DISCRIMINATOR.name} is not a useState in ${PAGE}`);
  assert.equal(
    decl[2].trim(), "false",
    "the page starts out claiming something about the reader it has not been told yet",
  );

  const setter = decl[1];
  const fields = new Set<string>();
  for (let i = SRC.indexOf(`${setter}(`); i >= 0; i = SRC.indexOf(`${setter}(`, i + 1)) {
    if (i > 0 && /[\w$.]/.test(SRC[i - 1])) continue;
    const open = i + setter.length;
    const arg = SRC.slice(open + 1, closeParen(SRC, open) - 1).trim();
    // Taking the claim back is not making it: the literal `false`, and nothing
    // that could evaluate to anything else, is what the page says when whoever
    // is reading changes and the route has not yet been heard from about them.
    if (arg === "false") continue;
    const read = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\.([A-Za-z_$][\w$]*)\s*===\s*true$/.exec(arg);
    assert.ok(
      read,
      `${setter} is raised from ${JSON.stringify(arg)}. This state decides whether the screen tells the ` +
      "reader they wrote the pack, so the only thing allowed to raise it is the route saying so, strictly.",
    );
    fields.add(read[1]);
  }
  assert.equal(fields.size, 1, `${setter} reads ${fields.size} different fields off the response`);
  return [...fields][0];
})();

test("the panel is chosen by one piece of state, raised only by the route saying so", () => {
  // Both halves are asserted while they are derived, above — this names what
  // came out so a failure reads as a sentence rather than as a module that
  // threw on import.
  assert.equal(DISCRIMINATOR.ownArm, "then", "the ownership panel is the negative arm of its own condition");
  assert.match(OWNER_FIELD, /^[A-Za-z_$][\w$]*$/);
});

// ── 4. the route, against a Supabase that answers ────────────────────────────

const CARDS = [
  { question: "What does chlorophyll absorb?", answer: "Light" },
  { question: "What gas is released?", answer: "Oxygen" },
];

type Scene = { owner: unknown; reader: string | null; auth: "user" | "rejected" | "unreachable" };

let scene: Scene = { owner: null, reader: null, auth: "user" };
let server: Server;

/**
 * The columns the read that fetched the pack asked for.
 *
 * The first `packs` read of a request, not the last: the route makes a second,
 * unrelated one for the share-open counter when the reader turns out to own
 * the pack, and "the last projection" would then be that one — an assertion
 * about the owner column passing or failing on a query that has nothing to do
 * with it.
 */
let selected: string[] = [];
let projections = 0;

before(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };

    if (url.pathname.startsWith("/auth/v1/user")) {
      if (scene.auth === "unreachable") return void req.socket.destroy();
      if (scene.auth === "rejected") return json(401, { code: 401, msg: "invalid claim: token is expired" });
      return json(200, { id: scene.reader, email: "reader@school.test", aud: "authenticated" });
    }

    if (url.pathname.startsWith("/rest/v1/packs")) {
      // PostgREST returns the columns it was asked for and no others, which is
      // the half of this that a stub answering the whole row would hide: a read
      // that forgets to name the owner column comes back without one, and the
      // owner of every pack in the app is then a stranger to it.
      const cols = (url.searchParams.get("select") ?? "").split(",").map((c) => c.trim()).filter(Boolean);
      if (projections++ === 0) selected = cols;
      const row: Record<string, unknown> = { id: 7, user_id: scene.owner, title: "Photosynthesis", flashcards: CARDS };
      const projected: Record<string, unknown> = {};
      for (const col of cols) if (col in row) projected[col] = row[col];
      return json(200, [projected]);
    }

    return json(404, {});
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "test-publishable-key";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role-key";
});

after(() => {
  server.closeAllConnections();
  server.close();
});

type Answer = { status: number; body: Record<string, unknown>; text: string };

/** One request to the real handler, with the console captured. */
async function open(token: string | null): Promise<Answer> {
  const real = console.error;
  console.error = () => {};
  projections = 0;
  try {
    const req = new Request("https://stydra.test/api/share/sh_abcdef", {
      headers: token ? { authorization: `Bearer ${token}` } : {},
    });
    const res = await GET(req, { params: Promise.resolve({ share_id: "sh_abcdef" }) });
    const text = await res.text();
    return { status: res.status, body: JSON.parse(text) as Record<string, unknown>, text };
  } finally {
    console.error = real;
  }
}

const TOKEN = "header.payload.signature";

/** A uuid-shaped id, so the corpus looks like the column it stands for. */
function uuid(rand: () => number): string {
  const hex = (n: number) => Array.from({ length: n }, () => "0123456789abcdef"[Math.floor(rand() * 16) % 16]).join("");
  return `${hex(8)}-${hex(4)}-4${hex(3)}-8${hex(3)}-${hex(12)}`;
}

/**
 * Every shape the two halves of this comparison arrive in, generated.
 *
 * `user_id` is typed `unknown` on the way through lib/shared-pack.ts on
 * purpose, so the corpus carries the values a column can hold that a uuid
 * comparison must simply fail against rather than throw on.
 */
function scenes(): { scene: Scene; owns: boolean; label: string }[] {
  const rand = rng(20260820);
  const out: { scene: Scene; owns: boolean; label: string }[] = [];
  for (let i = 0; i < 44; i++) {
    const owner = uuid(rand);
    const roll = rand();
    if (roll < 0.34) out.push({ scene: { owner, reader: owner, auth: "user" }, owns: true, label: "the owner" });
    else if (roll < 0.68) out.push({ scene: { owner, reader: uuid(rand), auth: "user" }, owns: false, label: "a classmate" });
    else {
      const odd = [null, undefined, 0, 42, "", "  ", { id: owner }, [owner], false][i % 9];
      out.push({ scene: { owner: odd, reader: uuid(rand), auth: "user" }, owns: false, label: `owner column ${JSON.stringify(odd) ?? "undefined"}` });
    }
  }
  return out;
}

const SCENES = scenes();

test("the route's corpus reaches the owner, a classmate, and a column that is neither", () => {
  assert.ok(SCENES.filter((s) => s.owns).length >= 8, "no owner reads their own link");
  assert.ok(SCENES.filter((s) => !s.owns && typeof s.scene.owner === "string" && s.scene.owner).length >= 8, "no classmate reads a link");
  assert.ok(SCENES.filter((s) => typeof s.scene.owner !== "string").length >= 8, "the owner column is a uuid in every case");
  const owners = new Set(SCENES.filter((s) => s.owns).map((s) => s.scene.owner));
  assert.equal(owners.size, SCENES.filter((s) => s.owns).length, "the owning cases share an id, so a stuck answer would pass");
});

test(`the route answers ${OWNER_FIELD} from the verified reader and the owner column`, async () => {
  for (const { scene: s, owns, label } of SCENES) {
    scene = s;
    const r = await open(TOKEN);
    assert.equal(r.status, 200, `${label} was not handed the pack`);
    assert.ok(r.body.pack, `${label} was not handed the pack`);
    assert.equal(
      r.body[OWNER_FIELD], owns,
      `${label} (owner ${JSON.stringify(s.owner)}, reader ${JSON.stringify(s.reader)}) was told ${JSON.stringify(r.body[OWNER_FIELD])}`,
    );
    assert.equal(typeof r.body[OWNER_FIELD], "boolean", `${label} got an answer the page cannot read as a fact`);
    // The same fact, spent: how many people opened this link is the sender's
    // feedback and nobody else's business, so it rides on exactly the branch
    // that just proved who is asking. Null here rather than a number, because
    // the stub has no such column — which is also production today; see
    // tests/share-open-count.test.ts for the counter itself.
    assert.equal(
      "opens" in r.body, owns,
      `${label} ${owns ? "was not told" : "was told"} how many times the link has been opened`,
    );
  }
});

test("the read names the owner column, so the answer is not a quiet no for everybody", async () => {
  scene = SCENES.find((s) => s.owns)!.scene;
  const r = await open(TOKEN);
  assert.equal(r.body[OWNER_FIELD], true, "the owner of the pack is a stranger to it");
  assert.ok(selected.includes("user_id"), `the packs read asked for ${JSON.stringify(selected)} and no owner column`);
});

test("nobody is handed the owner's account id", async () => {
  let asked = 0;
  for (const { scene: s, owns } of SCENES) {
    // A blank column is a substring of every response there is, so it is not a
    // case this can be asked about.
    if (owns || typeof s.owner !== "string" || s.owner.trim() === "") continue;
    scene = s;
    const r = await open(TOKEN);
    assert.equal(r.text.includes(s.owner), false, "a link pasted into a group chat hands out its author's account id");
    asked++;
  }
  assert.ok(asked >= 8, `only ${asked} scenes had an account id to look for`);
});

test("a reader the route could not identify is told nothing about who owns the pack", async () => {
  const owner = SCENES.find((s) => s.owns)!.scene.owner;

  // No token at all: the cards, which anyone holding the link may read, and
  // not a word about who wrote them.
  scene = { owner, reader: null, auth: "user" };
  const anonymous = await open(null);
  assert.equal(anonymous.status, 200);
  assert.ok(anonymous.body.pack, "a signed-out reader is sent the pack");
  assert.equal(OWNER_FIELD in anonymous.body, false, `a signed-out answer states ${OWNER_FIELD}`);

  // A token GoTrue read and refused: the same answer as no token.
  scene = { owner, reader: null, auth: "rejected" };
  const refused = await open(TOKEN);
  assert.equal(refused.status, 200);
  assert.equal(OWNER_FIELD in refused.body, false, `a refused token's answer states ${OWNER_FIELD}`);

  // A GoTrue nobody reached: not an answer about anybody, and not a 200 either.
  scene = { owner, reader: null, auth: "unreachable" };
  const outage = await open(TOKEN);
  assert.equal(outage.status, 503);
  assert.equal(OWNER_FIELD in outage.body, false, `an outage states ${OWNER_FIELD}`);
});

// ── 5. the column, on the way out of the read ────────────────────────────────

type Row = Record<string, unknown>;

/** A client that projects to the selected columns, as PostgREST does. */
function projectingClient(row: Row) {
  const seen: { columns: string } = { columns: "" };
  const client = {
    from() {
      return {
        select(columns: string) {
          seen.columns = columns;
          const cols = columns.split(",").map((c) => c.trim()).filter(Boolean);
          const projected: Row = {};
          for (const col of cols) if (col in row) projected[col] = row[col];
          const chain = {
            eq: () => chain,
            limit: () => chain,
            then: (res: (v: { data: Row[]; error: null }) => unknown) =>
              Promise.resolve({ data: [projected], error: null }).then(res),
          };
          return chain;
        },
      };
    },
  } as unknown as SupabaseClient;
  return { client, seen };
}

test("the owner column reaches the caller exactly as the row held it", async () => {
  const rand = rng(20260820);
  const values: unknown[] = [];
  for (let i = 0; i < 40; i++) {
    const roll = rand();
    if (roll < 0.5) values.push(uuid(rand));
    else if (roll < 0.6) values.push(null);
    else if (roll < 0.7) values.push(undefined);
    else if (roll < 0.8) values.push(Math.floor(rand() * 1e6));
    else if (roll < 0.9) values.push("");
    else values.push({ id: uuid(rand) });
  }
  assert.ok(values.filter((v) => typeof v === "string" && v).length >= 12, "no real owner id in the corpus");
  assert.ok(values.filter((v) => typeof v !== "string").length >= 8, "every owner id in the corpus is a string");

  for (const value of values) {
    const row: Row = { id: 7, user_id: value, title: "Photosynthesis", flashcards: CARDS, share_id: "sh_abcdef" };
    const { client, seen } = projectingClient(row);
    const result = await readSharedPack("test", "sh_abcdef", client);
    assert.equal(result.status, "ok");
    if (result.status !== "ok") return;
    assert.ok(
      Object.is(result.pack.ownerId, value),
      `the read asked for ${JSON.stringify(seen.columns)} and turned ${JSON.stringify(value)} into ` +
      `${JSON.stringify(result.pack.ownerId)}`,
    );
    // The projection is doing work: a column nobody selected does not arrive.
    assert.equal("share_id" in (result.pack as unknown as Row), false);
  }
});
