/**
 * "No packs yet" is a claim about a student's library, and `[]` is not evidence.
 *
 * /voice-tutor is gated on the *plan*, not on the packs. The orb, the Start
 * talking button and the subject picker are all drawn the moment the plan
 * lands, and `readOwnedAndShared` goes on running behind them — a read of
 * `packs`, a read of `pack_members`, and a chunked read per hundred joined ids.
 * For the whole of that the menu held `[]`, and it drew the sentence it draws
 * for an empty account: "No packs yet — create one to study with your tutor."
 *
 * The student's next move is what makes this expensive rather than merely
 * wrong. The row above that sentence is General, the tutor answers under it
 * from general knowledge, and it answers fluently — so a session spent being
 * taught nothing out of their own notes is indistinguishable, out loud, from
 * the product working. It is the harm lib/pack-content.ts refuses a turn over,
 * reached one screen earlier and through a sentence instead of an answer.
 *
 * The rule this file encodes is not "add a spinner". It is that each of the
 * four things the menu can say belongs to exactly one state of the read, and
 * that the three which are not claims about the library — looking, failed,
 * here they are — can never be spoken as the one that is:
 *
 *   empty   ⟺ the read landed, it did not fail, and it returned nothing
 *   list    ⟺ the read landed, it did not fail, and it returned something
 *   failed  ⟺ the read failed          (whether or not `loaded` was ever raised)
 *   loading ⟺ the read has not landed  (and has not failed)
 *
 * Four iffs rather than four examples: each one is false under a different
 * single-token slip, and between them they pin the function completely. The
 * corpus is generated so that the shapes which separate them — a failure that
 * beat the `loaded` flag, rows in hand before the flag went up — are actually
 * present, and the guards at the bottom fail if a future generator stops
 * producing them.
 *
 * The last two tests are about the wiring, because a rule kept in a module the
 * screen doesn't call is not kept at all: the menu has to route through
 * `subjectMenu`, and the loader's `.catch` has to say the read is over. That
 * catch is the second way in and the one that never came back — a throw below
 * the plan read leaves `plan` set, so the screen is the tutor rather than
 * PlanUnknown, and `packsLoaded` stayed false for the rest of the visit.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { subjectMenu } from "../lib/subject-menu";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/** Deterministic, so a failure here is a failure anyone else can reproduce. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

type Pack = { id: number; title: string };

type Case = {
  packs: Pack[];
  loaded: boolean;
  failed: boolean;
};

/**
 * Every combination of the two flags against libraries of several sizes.
 *
 * The flags are drawn independently of the rows on purpose. Three of the four
 * combinations are reachable on the screen today; `failed` before `loaded` is
 * the one the throw path produces, and rows-before-loaded is the shape that
 * tells an ordering slip apart from the real thing. A corpus that only
 * contained the states the current loader happens to raise would pass under a
 * function that is right for the wrong reason.
 */
function corpus(): Case[] {
  const rand = rng(20260818);
  const out: Case[] = [];
  for (let i = 0; i < 320; i++) {
    // An empty library is one shape out of seven if the length is drawn flat,
    // and it is one of the two the whole rule turns on — so it gets a third of
    // the draws rather than a seventh, and the guard at the bottom checks that
    // this is still true of whatever generator is here later.
    const n = rand() < 0.32 ? 0 : 1 + Math.floor(rand() * 6);
    out.push({
      packs: Array.from({ length: n }, (_, k) => ({
        id: 1 + Math.floor(rand() * 900) + k * 1000,
        title: `pack ${k}`,
      })),
      loaded: rand() < 0.5,
      failed: rand() < 0.5,
    });
  }
  return out;
}

const CASES = corpus();
const of = (c: Case) => subjectMenu(c.packs, c.loaded, c.failed);
const shown = (c: Case) => `packs=${c.packs.length} loaded=${c.loaded} failed=${c.failed}`;

test('"there are none" is said only where a read landed and returned none', () => {
  for (const c of CASES) {
    const said = of(c).state === "empty";
    const earned = c.loaded && !c.failed && c.packs.length === 0;
    assert.equal(
      said, earned,
      said
        ? `the menu told a student their library is empty at ${shown(c)}`
        : `a genuinely empty library was not offered the invitation at ${shown(c)}`,
    );
  }
});

test("a list is drawn exactly when a clean read handed rows over", () => {
  for (const c of CASES) {
    assert.equal(
      of(c).state === "list",
      c.loaded && !c.failed && c.packs.length > 0,
      `the plain list state is wrong at ${shown(c)}`,
    );
  }
});

test("a failed read is reported as failed, whatever the loaded flag says", () => {
  for (const c of CASES) {
    assert.equal(
      of(c).state === "failed", c.failed,
      // The interesting half is `failed && !loaded`: a throw raises both in the
      // loader now, but an order that checked `loaded` first would answer a
      // dead read with "Loading…" — a spinner over nothing running.
      `a read that failed was not reported as failed at ${shown(c)}`,
    );
  }
});

test("looking is claimed only while a read is genuinely still out", () => {
  for (const c of CASES) {
    assert.equal(
      of(c).state === "loading", !c.loaded && !c.failed,
      `the menu claimed to still be reading at ${shown(c)}`,
    );
  }
});

test("no pack a read handed over is ever hidden by the state it arrived in", () => {
  for (const c of CASES) {
    const menu = of(c);
    // Rows are dropped only where there are none to drop, or where nothing has
    // been read at all — which on this screen cannot carry rows.
    if (menu.state === "list" || menu.state === "failed") {
      assert.deepEqual(menu.packs, c.packs, `the rows drawn are not the rows read at ${shown(c)}`);
      // A copy, so the menu cannot be mutated through the array the caller
      // still holds in state.
      assert.notEqual(menu.packs, c.packs, `the menu handed back the caller's own array at ${shown(c)}`);
    } else {
      assert.equal(c.packs.length > 0 && (c.loaded || c.failed), false,
        `rows that had arrived were dropped at ${shown(c)}`);
    }
  }
});

test("the corpus exercises all four states, and the shapes that tell them apart", () => {
  const seen = new Map<string, number>();
  for (const c of CASES) seen.set(of(c).state, (seen.get(of(c).state) ?? 0) + 1);
  for (const state of ["loading", "failed", "empty", "list"]) {
    assert.ok((seen.get(state) ?? 0) >= 12, `only ${seen.get(state) ?? 0} generated cases reach ${state}`);
  }
  // A failure that arrived before anything raised `loaded` — the throw path,
  // and the case that separates "check failed first" from "check loaded first".
  const failedEarly = CASES.filter((c) => c.failed && !c.loaded);
  assert.ok(failedEarly.length >= 20, `only ${failedEarly.length} cases fail before the read is marked over`);
  // Rows in hand while the flag is still down — the case that separates a
  // length test from a flag test.
  const rowsEarly = CASES.filter((c) => !c.loaded && c.packs.length > 0);
  assert.ok(rowsEarly.length >= 20, `only ${rowsEarly.length} cases hold rows before the read is marked over`);
  // And the two library sizes the empty sentence turns on, under a clean read.
  const cleanEmpty = CASES.filter((c) => c.loaded && !c.failed && c.packs.length === 0);
  const cleanFull = CASES.filter((c) => c.loaded && !c.failed && c.packs.length > 0);
  assert.ok(cleanEmpty.length >= 15, `only ${cleanEmpty.length} clean reads of an empty library`);
  assert.ok(cleanFull.length >= 20, `only ${cleanFull.length} clean reads of a library with packs in it`);
});

/* ── The screen that has to ask ──────────────────────────────────── */

const SCREEN = "app/voice-tutor/page.tsx";
const screen = () => withoutComments(src(SCREEN));

test("the subject menu decides what it may say through subjectMenu", () => {
  const code = screen();
  assert.match(code, /import \{ subjectMenu \} from "@\/lib\/subject-menu"/,
    "/voice-tutor stopped asking lib/subject-menu.ts what it is allowed to say");
  assert.match(code, /subjectMenu\(packs, packsLoaded, packsFailed\)/,
    "the menu is no longer built from the read's own flags");
  // The sentence, on the one branch entitled to it. Anchored on the state
  // rather than on the string's neighbours, because the defect was the string
  // sitting on a branch that only knew the array was empty.
  const claim = code.indexOf('t("voiceTutor.noPacksYet")');
  assert.ok(claim > 0, "the empty-library sentence is gone from /voice-tutor");
  const decides = code.lastIndexOf('menu.state === "loading"', claim);
  assert.ok(decides > 0 && claim - decides < 400,
    '"No packs yet" is no longer chosen by the state of the read');
  // And the shape it replaced must not come back. `packs.length === 0` is the
  // exact test that cannot tell an unread library from an empty one.
  assert.doesNotMatch(code, /packs\.length\s*===?\s*0/,
    "/voice-tutor is drawing a conclusion from the length of an array again");
});

test("a throw in the loader ends the read rather than leaving it pending", () => {
  const code = screen();
  const start = code.indexOf(".catch((e) => {");
  assert.ok(start > 0, "the loader's catch was renamed — this test is about it");
  const body = code.slice(start, code.indexOf("});", start));
  assert.match(body, /setPacksFailed\(true\)/,
    "a throw in the load no longer tells the subject menu the read went wrong");
  assert.match(body, /setPacksLoaded\(true\)/,
    // Without this the menu sits on `loading` for the rest of the visit and the
    // lecture effect — which returns on `!packsLoaded` — waits under "Starting
    // lecture…" for a read that has already stopped.
    "a throw in the load no longer tells the screen the read is over");
});
