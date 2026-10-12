/**
 * "General" is a subject a student chose, not the answer to a question we
 * haven't asked yet.
 *
 * /voice-tutor takes its subject from `?pack=` — that is how the Lecture button
 * on /pack/[id] hands a pack over — and resolved it with
 * `packs.find((p) => p.id === selectedPackId) ?? null`. `packs` is `[]` until
 * `readOwnedAndShared` lands, and that read starts *after* the plan read the
 * screen is gated on, so the first paint of every lecture arrival has an empty
 * library: the picker printed "General — no specific pack" over a screen the
 * student reached by pressing Lecture on their own pack, and printed it for the
 * rest of the visit if the read failed.
 *
 * The label is the smaller half. The orb is live in that window too, and
 * `sendToAI` read the same `null` to decide what to upload — `packs: chosen ?
 * [...] : []` — so the turn reached /api/chat with no cards and the model
 * answered it fluently from general knowledge. That is #101, the tutor teaching
 * out of nothing while the student believes it is reading their notes, arriving
 * through a subject that was never resolved rather than through cards that
 * failed to load. The screen already refuses a turn when a chosen pack's cards
 * can't be fetched; this is the same refusal one step earlier.
 *
 * The rule, as five iffs over the pack that was asked for and the read that was
 * meant to resolve it:
 *
 *   general     ⟺ no pack was named
 *   chosen      ⟺ a pack was named and the rows in hand contain it
 *   pending     ⟺ named, not in hand, and the read has neither landed nor failed
 *   unavailable ⟺ named, not in hand, and the read failed
 *   missing     ⟺ named, not in hand, and the read landed without failing
 *
 * plus the one that decides what leaves the device: a turn may be sent without
 * a pack only from `general` or `missing`, and with a pack only from `chosen` —
 * so a pack that may still be there is never answered as if it were not.
 *
 * `missing` used to be folded into `unavailable`, and the screen printed "check
 * your connection" for the whole visit to a student who followed an old link to
 * a pack they had deleted, over a read that had just succeeded. A clean read
 * without the pack is an answer: the pack is gone, and the tutor is on General.
 *
 * Rows in hand beat a failed read on purpose, and the corpus insists on cases
 * where both are true: `subjectMenu` keeps whatever a partial read returned so
 * a student can still pick from it, and a pack they can see in that list has to
 * be one they can be taught from.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mayAnswerGenerally, tutorSubject } from "../lib/tutor-subject";
import type { TutorSubject } from "../lib/tutor-subject";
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
  packId: number | null;
};

/**
 * Libraries crossed with the three things `?pack=` can name: nothing, a pack
 * that is in hand, and a pack that is not.
 *
 * The flags are drawn independently of the rows, because the shapes that
 * separate the four states are exactly the ones a loader happens not to raise
 * together — a failure that beat the `loaded` flag, and rows still in hand
 * after a read that failed partway. A corpus built only from what the current
 * effect emits would pass under a function that is right by accident.
 */
function corpus(): Case[] {
  const rand = rng(20260819);
  const out: Case[] = [];
  for (let i = 0; i < 360; i++) {
    // Empty libraries get a fifth of the draws: they are the state the whole
    // defect lived in, and a flat length would make them rare.
    const n = rand() < 0.2 ? 0 : 1 + Math.floor(rand() * 5);
    const packs = Array.from({ length: n }, (_, k) => ({
      id: 100 + k + i * 10, title: `pack ${k}` }));
    const pick = rand();
    const packId =
      pick < 0.25 ? null
        : pick < 0.7 && packs.length > 0 ? packs[Math.floor(rand() * packs.length)].id
        : 900_000 + Math.floor(rand() * 1000);
    out.push({ packs, loaded: rand() < 0.5, failed: rand() < 0.5, packId });
  }
  return out;
}

const CASES = corpus();
const of = (c: Case): TutorSubject<Pack> => tutorSubject(c.packs, c.loaded, c.failed, c.packId);
const inHand = (c: Case) => c.packId !== null && c.packs.some((p) => p.id === c.packId);
/** Named, and a clean finished read came back without it: the pack is gone. */
const gone = (c: Case) => c.packId !== null && !inHand(c) && c.loaded && !c.failed;
const shown = (c: Case) =>
  `asked=${c.packId} packs=[${c.packs.map((p) => p.id).join(",")}] loaded=${c.loaded} failed=${c.failed}`;

test("General is claimed only where the student asked for no pack", () => {
  for (const c of CASES) {
    const said = of(c).state === "general";
    assert.equal(
      said, c.packId === null,
      said
        ? `the tutor called itself General while a pack was asked for at ${shown(c)}`
        : `a student who asked for no pack was not put on General at ${shown(c)}`,
    );
  }
});

test("a pack is the subject exactly when the read actually handed it over", () => {
  for (const c of CASES) {
    const s = of(c);
    assert.equal(s.state === "chosen", inHand(c), `the chosen state is wrong at ${shown(c)}`);
    // Including after a read that failed partway: a pack a student can see in
    // the menu is one the tutor has to be able to teach from.
    if (s.state === "chosen") {
      assert.equal(s.pack.id, c.packId, `the wrong pack was handed back at ${shown(c)}`);
      assert.equal(s.pack, c.packs.find((p) => p.id === c.packId), `a copy, not the row, at ${shown(c)}`);
    }
  }
});

test("waiting is claimed only while a read that could still resolve it is out", () => {
  for (const c of CASES) {
    assert.equal(
      of(c).state === "pending",
      c.packId !== null && !inHand(c) && !c.loaded && !c.failed,
      // The interesting half is `failed && !loaded`: the loader raises both
      // together today, but an order that asked `loaded` first would leave the
      // picker on "Loading…" over a read that has already stopped.
      `the picker claimed to still be looking for a pack at ${shown(c)}`,
    );
  }
});

test("a pack whose read failed is reported, not quietly dropped", () => {
  for (const c of CASES) {
    assert.equal(
      of(c).state === "unavailable",
      c.packId !== null && !inHand(c) && c.failed,
      `a named pack the read cannot supply was mishandled at ${shown(c)}`,
    );
  }
});

test("a pack a clean read came back without is missing, which is not a broken connection", () => {
  for (const c of CASES) {
    const s = of(c);
    assert.equal(s.state === "missing", gone(c), `the missing state is wrong at ${shown(c)}`);
    if (s.state === "missing") assert.equal(s.packId, c.packId, `the wrong id was kept at ${shown(c)}`);
  }
  // The corners by hand, so the rule does not rest on the generator.
  assert.equal(tutorSubject([], true, false, 999999).state, "missing",
    "a deleted pack after a healthy read is still being blamed on the connection");
  assert.equal(tutorSubject([{ id: 1 }], true, false, 999999).state, "missing");
  assert.equal(tutorSubject([], true, true, 9).state, "unavailable",
    "a failed read was taken as proof the pack is gone");
  assert.equal(tutorSubject([], false, true, 9).state, "unavailable",
    "a failure that beat the loaded flag was taken as something else");
  assert.equal(tutorSubject([], false, false, 9).state, "pending",
    "a read that has not landed was taken as an answer");
});

test("a turn is only sent when the subject is something the student chose", () => {
  for (const c of CASES) {
    const s = of(c);
    // What /voice-tutor does with this: upload the pack when there is one,
    // upload nothing when the student is on General, and refuse otherwise.
    const cardless = mayAnswerGenerally(s);
    const withPack = s.state === "chosen";
    // Cardless is honest in two places: the student chose General, or the
    // pack they named is known to be gone and the picker says General. Never
    // while the pack might still be there — pending, or behind a failed read.
    assert.equal(cardless, c.packId === null || gone(c), `a cardless turn was allowed at ${shown(c)}`);
    assert.equal(
      cardless || withPack, c.packId === null || inHand(c) || gone(c),
      `a turn was sent about a pack this screen had not resolved at ${shown(c)}`,
    );
    // And the pack that is gone is not what the turn is about: there is no
    // pack on a missing subject to upload, only the id the link named.
    if (s.state === "missing") assert.equal("pack" in s, false, `a missing subject carries a pack at ${shown(c)}`);
    assert.equal(cardless && withPack, false, `both branches at once at ${shown(c)}`);
  }
});

test("the corpus reaches all five states, and the shapes that tell them apart", () => {
  const seen = new Map<string, number>();
  for (const c of CASES) {
    const k = of(c).state;
    seen.set(k, (seen.get(k) ?? 0) + 1);
  }
  for (const state of ["general", "chosen", "pending", "unavailable", "missing"]) {
    assert.ok((seen.get(state) ?? 0) >= 12, `only ${seen.get(state) ?? 0} generated cases reach ${state}`);
  }
  // A pack in hand from a read that failed — the case that separates "the rows
  // decide" from "a failure wipes the subject".
  const heldAfterFailure = CASES.filter((c) => inHand(c) && c.failed);
  assert.ok(heldAfterFailure.length >= 20,
    `only ${heldAfterFailure.length} cases hold the asked-for pack after a failed read`);
  // Named and missing while nothing has landed — the defect's own window.
  const missingUnread = CASES.filter((c) => c.packId !== null && !inHand(c) && !c.loaded && !c.failed);
  assert.ok(missingUnread.length >= 20,
    `only ${missingUnread.length} cases name a pack before any read has landed`);
  // Named and missing after a failure that beat the loaded flag.
  const missingFailedEarly = CASES.filter((c) => c.packId !== null && !inHand(c) && c.failed && !c.loaded);
  assert.ok(missingFailedEarly.length >= 20,
    `only ${missingFailedEarly.length} cases fail before the read is marked over`);
  // Named and missing after a clean, finished read — the deleted or unshared
  // pack, which is not the same thing as a broken connection.
  const missingCleanly = CASES.filter((c) => c.packId !== null && !inHand(c) && c.loaded && !c.failed);
  assert.ok(missingCleanly.length >= 15,
    `only ${missingCleanly.length} cases finish a clean read without the pack`);
  // And General asked for over a library that is not empty, so "no pack named"
  // cannot be confused with "no packs".
  const generalWithLibrary = CASES.filter((c) => c.packId === null && c.packs.length > 0);
  assert.ok(generalWithLibrary.length >= 20,
    `only ${generalWithLibrary.length} cases choose General with packs in hand`);
});

/* ── The screen that has to ask ──────────────────────────────────── */

const SCREEN = "app/voice-tutor/page.tsx";
const screen = () => withoutComments(src(SCREEN));

test("the voice tutor takes its subject from tutorSubject", () => {
  const code = screen();
  assert.match(code, /import \{ mayAnswerGenerally, tutorSubject \} from "@\/lib\/tutor-subject"/,
    "/voice-tutor stopped asking lib/tutor-subject.ts what it is on");
  assert.match(code, /tutorSubject\(packs, packsLoaded, packsFailed, selectedPackId\)/,
    "the subject is no longer resolved against the read's own flags");
  // The shape it replaced. `find(...) ?? null` is the exact expression that
  // cannot tell "the student chose General" from "nothing has been read".
  assert.doesNotMatch(code, /packs\.find\([^)]*\)\s*\?\?\s*null/,
    "/voice-tutor is resolving its subject out of an unread array again");
  // And the trigger must not print a subject off a truthiness test.
  assert.doesNotMatch(code, /selectedPack \? selectedPack\.title : t\("voiceTutor\.generalPack"\)/,
    "the picker is claiming General for a pack it has not read again");
  const label = code.indexOf("const subjectLabel");
  assert.ok(label > 0, "the picker's label is no longer decided in one place");
  const general = code.indexOf('t("voiceTutor.generalPack")', label);
  assert.ok(general > 0 && general - label < 400,
    '"General — no specific pack" is not chosen by the state of the subject');
});

/** The `subjectLabel` expression, from its `const` to the semicolon that ends it. */
function labelExpression(code: string): string {
  const from = code.indexOf("const subjectLabel");
  assert.ok(from > 0, "the picker's label is no longer decided in one place");
  return code.slice(from, code.indexOf(";", from) + 1);
}

test("a pack that is gone reads as General, never as a failed load", () => {
  const label = labelExpression(screen());
  // Each run of `state === "…"` tests in the chain, with the arm it selects:
  // the text from its `?` to the `:` that starts the next arm.
  const arms = [...label.matchAll(/((?:subject\.state === "\w+"(?: \|\| )?)+) \? ([^:]+)/g)]
    .map((m) => ({ states: [...m[1].matchAll(/"(\w+)"/g)].map((x) => x[1]), shows: m[2].trim() }));
  const armFor = (state: string) => arms.find((a) => a.states.includes(state));
  assert.equal(armFor("missing")?.shows, 't("voiceTutor.generalPack")',
    "a deleted pack's label is not General — a missing pack falls through to the connection sentence");
  assert.equal(armFor("general")?.shows, 't("voiceTutor.generalPack")');
  assert.equal(armFor("pending")?.shows, 't("common.loading")');
  // What is left for the last arm is `unavailable` alone, and it still says so.
  assert.match(label, /: t\("common\.loadFailed"\);$/,
    "a failed packs read no longer says the load failed");
  assert.equal(armFor("unavailable"), undefined,
    "the chain changed shape — check that a failed read still ends on common.loadFailed");
});

test("the General row is the one marked selected when the tutor is answering generally", () => {
  const code = screen();
  assert.match(code, /const onGeneral = mayAnswerGenerally\(subject\)/,
    "whether the tutor is on General is no longer asked of the subject");
  const row = code.indexOf('t("voiceTutor.generalNoPack")');
  assert.ok(row > 0, "the General row was renamed — this test is about it");
  const option = code.lastIndexOf('role="option"', row);
  assert.match(code.slice(option, row), /aria-selected=\{onGeneral\}/,
    "with a deleted pack named in the link, no option in the subject list is marked selected");
});

test("no turn carries the id of a pack that is not in hand", () => {
  const code = screen();
  const send = code.indexOf("const sendToAI");
  const end = code.indexOf("packs: chosen ?", send);
  assert.ok(send > 0 && end > send, "sendToAI no longer uploads the chosen pack — check this test");
  // The request, and a few lines past the deck: the id it is metered under.
  const body = code.slice(send, end + 600);
  assert.match(body, /const chosen = onSubject\.state === "chosen" \? onSubject\.pack : null/,
    "the pack a turn uploads is no longer the chosen subject's own");
  assert.match(body, /packId: chosen\?\.id/, "the turn's pack id no longer comes from the chosen pack");
  assert.doesNotMatch(body, /selectedPackId|urlPackId|onSubject\.packId/,
    "a turn is naming a pack by the link's id rather than by the row in hand");
});

test("a turn about an unresolved pack is refused rather than answered generally", () => {
  const code = screen();
  const send = code.indexOf("const sendToAI");
  assert.ok(send > 0, "sendToAI was renamed — this test is about it");
  const upload = code.indexOf("packs: chosen ?", send);
  assert.ok(upload > 0, "the turn no longer uploads the chosen pack — check this test");
  const body = code.slice(send, upload);
  assert.match(body, /mayAnswerGenerally\(/,
    "sendToAI decides on an empty deck without asking whether the student chose General");
  const guard = body.indexOf("mayAnswerGenerally(");
  const thrown = body.indexOf("throw new UserFacingError", guard);
  assert.ok(thrown > 0 && thrown - guard < 400,
    "a subject the screen has not resolved no longer stops the turn");
});
