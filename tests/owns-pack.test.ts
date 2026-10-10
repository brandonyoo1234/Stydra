/**
 * The ready-made pack on /upload, for the student who arrived with no notes.
 *
 * Onboarding's one primary button, "Create my first pack", sends everybody to
 * /upload, and the no-notes offer sat under it after an "or". So the student
 * who pressed the big button with nothing to paste landed on a 200-character
 * floor and a file picker, and the screen's only DemoPackOffer was inside the
 * `carry=lost` notice — shown after a failed claim and to nobody else.
 *
 * Now an account that owns no pack at all sees onboarding's line and the same
 * component under the tabs. What this pins is who does NOT: an account that
 * owns any pack (a sample included, so the button can never write a second
 * sample), a visit whose read is still out or failed, and a visit that already
 * shows a carry notice — `carry=lost` has the button in its notice, and two of
 * the same button is one too many.
 *
 * And the other question, asked by the bottom nav's crown: does this account
 * own a pack it built — `ownsBuiltPack`, which leaves the sample out. The two
 * reads answer different questions and each has exactly one reader; swapped
 * either way, a sample owner gets a second sample or a price.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BUILT_PACK_PAGE, ownsAnyPack, ownsBuiltPack } from "../lib/owns-pack";
import { fifthTab } from "../lib/fifth-tab";
import { ownPackCount } from "../lib/own-pack-count";
import { SAMPLE_PACK_TITLES } from "../lib/demo-packs/titles";
import { block, blockEnd, sources, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ME = "11111111-1111-4111-8111-111111111111";

type Fail = "error" | "null" | "throw" | "reject";

/**
 * `packs` as far as `ownsAnyPack` and `ownsBuiltPack` reach into it: from →
 * select → eq → limit, with the limit resolving to what PostgREST would send
 * back. Records what it was asked, so the table and the column are checked
 * rather than assumed.
 */
function packsTable(rows: readonly object[], fail?: Fail) {
  const asked: { table: string; columns: string; column: string; value: unknown; limit: number }[] = [];
  const client = {
    from(table: string) {
      return {
        select(columns: string) {
          return {
            eq(column: string, value: unknown) {
              return {
                limit(count: number) {
                  asked.push({ table, columns, column, value, limit: count });
                  if (fail === "throw") throw new TypeError("fetch failed");
                  if (fail === "reject") return Promise.reject(new TypeError("fetch failed"));
                  if (fail === "error") {
                    return Promise.resolve({
                      data: null,
                      error: { code: "57014", message: "canceling statement due to statement timeout" },
                    });
                  }
                  if (fail === "null") return Promise.resolve({ data: null, error: null });
                  return Promise.resolve({ data: rows.slice(0, count), error: null });
                },
              };
            },
          };
        },
      };
    },
  };
  return { db: client as unknown as SupabaseClient, asked };
}

// ── the read ──────────────────────────────────────────────────────────────

test("an account with no pack rows owns none", async () => {
  const { db } = packsTable([]);
  assert.equal(await ownsAnyPack(db, ME), false);
});

test("an account with a pack row owns one, whatever the row is", async () => {
  // A sample counts. The offer this gates inserts the sample, and an account
  // that already holds one is exactly who must not be handed a second.
  const { db } = packsTable([{ id: 1 }]);
  assert.equal(await ownsAnyPack(db, ME), true, "a pack in the library read as an empty library");
});

test("a read that did not answer is \"don't know\", never \"none\"", async () => {
  // "None" is the answer that shows the offer, and a timeout is not evidence
  // of an empty library.
  for (const fail of ["error", "null", "throw", "reject"] as const) {
    const { db } = packsTable([{ id: 1 }], fail);
    assert.equal(await ownsAnyPack(db, ME), null, `a read that ended in ${fail} was given an answer`);
  }
});

test("it asks packs, by owner, for one id", async () => {
  const { db, asked } = packsTable([{ id: 1 }, { id: 2 }]);
  await ownsAnyPack(db, ME);
  assert.deepEqual(asked, [{ table: "packs", columns: "id", column: "user_id", value: ME, limit: 1 }]);
});

// ── the crown's read: a pack the student built ────────────────────────────

const SAMPLE = SAMPLE_PACK_TITLES.en;
const titled = (...titles: (string | null)[]) => titles.map((title) => ({ title }));

test("an account holding only the sample has built nothing", async () => {
  const { db } = packsTable(titled(SAMPLE));
  assert.equal(await ownsBuiltPack(db, ME), false, "the sample was read as a pack the student built");
  // And `ownsAnyPack` still says it owns one, which is what keeps the offer
  // from writing a second.
  assert.equal(await ownsAnyPack(packsTable([{ id: 1, title: SAMPLE }]).db, ME), true);
});

test("an empty library has built nothing", async () => {
  assert.equal(await ownsBuiltPack(packsTable([]).db, ME), false);
});

test("the sample beside a pack of their own is a pack built, in either order", async () => {
  for (const rows of [titled(SAMPLE, "Cell biology — mitosis"), titled("Cell biology — mitosis", SAMPLE)]) {
    assert.equal(await ownsBuiltPack(packsTable(rows).db, ME), true, "a pack the student made was missed beside the sample");
  }
});

test("every locale's sample is the sample, and a renamed or untitled pack is theirs", async () => {
  // A row keeps the title it was written under, so a student who has switched
  // language still holds the sample in the old one.
  assert.equal(await ownsBuiltPack(packsTable(titled(...Object.values(SAMPLE_PACK_TITLES))).db, ME), false,
    "a sample in some locale was read as a pack the student built");
  assert.equal(await ownsBuiltPack(packsTable(titled(`${SAMPLE} `)).db, ME), true, "the sample is matched loosely");
  assert.equal(await ownsBuiltPack(packsTable(titled(null)).db, ME), true, "an untitled pack stopped counting");
});

test("the crown and the home's banner agree about who has built a pack", async () => {
  // `ownPackCount` is what the home's Free-plan banner and the upgrade nudges
  // count; the crown's read has to reach the same answer from the same rows.
  for (const rows of [
    [], titled(SAMPLE), titled(SAMPLE, SAMPLE_PACK_TITLES.ko), titled(null), titled("Mine"),
    titled(SAMPLE, "Mine"), titled(...Object.values(SAMPLE_PACK_TITLES), "Mine"),
  ]) {
    const counted = ownPackCount(rows.map((r, i) => ({ id: i + 1, ...r })), new Set());
    assert.equal(await ownsBuiltPack(packsTable(rows).db, ME), counted! > 0,
      `the crown and the banner disagree over ${JSON.stringify(rows)}`);
  }
});

test("a page that came back full of samples is \"don't know\", not \"none\"", async () => {
  // It reads one page. A page with room left in it holding only samples is the
  // whole library; a full one may have the student's pack on the next page.
  const full = Array.from({ length: BUILT_PACK_PAGE + 5 }, () => ({ title: SAMPLE }));
  assert.equal(await ownsBuiltPack(packsTable(full).db, ME), null, "a full page of samples was read as a library with nothing built");
  assert.equal(await ownsBuiltPack(packsTable(full.slice(0, BUILT_PACK_PAGE - 1)).db, ME), false);
  assert.equal(await ownsBuiltPack(packsTable([...full.slice(0, BUILT_PACK_PAGE - 1), { title: "Mine" }]).db, ME), true);
});

test("a crown read that did not answer is \"don't know\", never an answer", async () => {
  for (const fail of ["error", "null", "throw", "reject"] as const) {
    const { db } = packsTable(titled("Mine"), fail);
    assert.equal(await ownsBuiltPack(db, ME), null, `a read that ended in ${fail} was given an answer`);
  }
});

test("the crown's read asks packs, by owner, for one page of titles", async () => {
  const { db, asked } = packsTable(titled(SAMPLE, "Mine"));
  await ownsBuiltPack(db, ME);
  assert.deepEqual(asked, [{ table: "packs", columns: "title", column: "user_id", value: ME, limit: BUILT_PACK_PAGE }]);
  // Small enough to be one short read on every navigation until it is true.
  assert.ok(BUILT_PACK_PAGE >= Object.keys(SAMPLE_PACK_TITLES).length && BUILT_PACK_PAGE <= 50, `page of ${BUILT_PACK_PAGE}`);
});

test("the fifth tab, from the read: sample only gets no crown, a built pack gets it", async () => {
  // What the shell does with the two answers, end to end.
  const tab = async (plan: string, rows: readonly object[], fail?: Fail) =>
    fifthTab(plan, await ownsBuiltPack(packsTable(rows, fail).db, ME));
  assert.equal(await tab("free", titled(SAMPLE)), null, "a free account holding only the sample is shown the crown");
  assert.equal(await tab("free", titled(SAMPLE, "Mine")), "upgrade", "a free account with a pack it built lost the crown");
  assert.equal(await tab("free", titled("Mine"), "error"), null, "a failed read shows the crown");
  assert.equal(await tab("pro", titled(SAMPLE)), "tutor");
  assert.equal(await tab("pro", titled("Mine"), "throw"), "tutor");
});

test("each ownership read has its one reader", () => {
  // `ownsAnyPack` gates the ready-made offer and must count the sample, or a
  // sample owner is handed a second; `ownsBuiltPack` gates the crown and must
  // not, or a sample owner is handed a price. The offer is drawn on /upload
  // and on onboarding's second step, and each asks for itself. The only safe
  // number of other callers of each is zero.
  const callers = (name: string) => sources()
    .filter(([, text]) => new RegExp(`(?<!function )\\b${name}\\(`).test(withoutComments(text)))
    .map(([rel]) => rel)
    .sort();
  assert.deepEqual(callers("ownsAnyPack"), ["app/onboarding/page.tsx", "app/upload/page.tsx"],
    "the sample-counting read is asked by something other than the ready-made offer");
  assert.deepEqual(callers("ownsBuiltPack"), ["app/loading-wrapper.tsx"],
    "the read that leaves the sample out is asked by something other than the crown");
});

// ── the offer on /upload ──────────────────────────────────────────────────

const UPLOAD = withoutComments(src("app/upload/page.tsx"));
const OFFER = "<DemoPackOffer userId={userId} />";
const GATE = "ownsPack === false && !carryLost && !carryNotYours";

/** Every index at which `needle` starts in `s`. */
function all(s: string, needle: string): number[] {
  const out: number[] = [];
  for (let at = s.indexOf(needle); at >= 0; at = s.indexOf(needle, at + 1)) out.push(at);
  return out;
}

/**
 * The condition of the nearest `{cond && (` expression around `at` — the gate
 * the element at `at` is drawn under. Walks back through every `{` before it
 * and takes the first whose block reaches past it, skipping attribute values
 * and `{t(…)}` that close before it starts.
 */
function gateAround(s: string, at: number): string | null {
  for (let open = s.lastIndexOf("{", at); open >= 0; open = s.lastIndexOf("{", open - 1)) {
    if (blockEnd(s, open) <= at) continue;
    const cond = /^\{\s*([^{}]*?)\s*&&\s*\(/.exec(block(s, open));
    if (cond) return cond[1];
  }
  return null;
}

test("the page offers the ready-made pack in exactly two places", () => {
  const offers = all(UPLOAD, OFFER);
  assert.equal(offers.length, 2, `${offers.length} offers on /upload — one in the carry-lost notice and one under the tabs`);

  const notice = /\{carryLost && \(([\s\S]{0,900}?)\n {12}\)\}/.exec(UPLOAD);
  assert.ok(notice, "the carry-lost notice is gone");
  const noticeStart = notice.index;
  const noticeEnd = notice.index + notice[0].length;
  const outside = offers.filter((at) => at < noticeStart || at >= noticeEnd);
  assert.equal(outside.length, 1, "the carry-lost notice lost its offer, or the new one moved inside it");

  // Exactly this gate, conjunct by conjunct. `!== true` would draw it while
  // the read is out and after it failed; without `!carryLost` a claim-lost
  // visit gets the same button twice. Written once as `noNotesOffer` (w41)
  // and drawn in one of two places — see the next test.
  const decl = UPLOAD.indexOf(`const noNotesOffer = ${GATE} ? (`);
  assert.ok(decl >= 0, "the offer under the tabs is drawn under a different gate");
  const declEnd = UPLOAD.indexOf(") : null;", decl);
  assert.ok(outside[0] > decl && outside[0] < declEnd, "the offer under the tabs is not the one behind the gate");
  assert.equal(all(UPLOAD, GATE).length, 1);

  // And the one in the notice asks the same question (w22). It used to be
  // drawn for anyone whose carried pack went missing, so a student who
  // already held the sample, or packs of their own, was offered it again and
  // one tap wrote a second copy. `false` and nothing looser, for the reason
  // above; the notice's sentence stays outside the gate.
  const inside = offers.filter((at) => at >= noticeStart && at < noticeEnd);
  assert.equal(inside.length, 1);
  assert.equal(gateAround(UPLOAD, inside[0]), "ownsPack === false", "the carry-lost offer is drawn without asking whether the account owns a pack");
  assert.equal(gateAround(UPLOAD, UPLOAD.indexOf('t("upload.carryLost")', noticeStart)), "carryLost", "the carry-lost sentence went behind the ownership gate");
});

test("the offer sits under the photo hint and above the paste box, on every tab — under the box on a phone", () => {
  // Drawn in exactly two places, on opposite answers to one question, so one
  // of them and never both: the button writes a pack (w41).
  const above = UPLOAD.indexOf("{!offerAfterBox && noNotesOffer}");
  const below = UPLOAD.indexOf("{offerAfterBox && noNotesOffer}");
  assert.equal(all(UPLOAD, "noNotesOffer}").length, 2, "the offer is drawn somewhere else as well");
  assert.match(UPLOAD, /const offerAfterBox = useBelowSm\(\);/);
  const hint = UPLOAD.indexOf('t("uploads.photoHint")');
  const box = UPLOAD.indexOf('id="upload-notes"');
  const youtube = UPLOAD.indexOf('{mode === "youtube" && (');
  assert.ok(above >= 0 && below >= 0 && hint >= 0 && box >= 0 && youtube >= 0, "one of the anchors is gone");
  assert.ok(hint < above, "the offer moved above the photo hint");
  assert.ok(above < box, "from sm up, the offer moved below the paste box");
  assert.ok(below > blockEnd(UPLOAD, youtube), "on a phone, the offer is still above a tab's input");
  // Its own expression rather than inside the text tab's: the student with
  // no notes may be on any tab when they give up.
  assert.equal(gateAround(UPLOAD, above - 1), "!hasContent && !streaming",
    "the offer is nested inside another gate, such as one tab's");
  assert.equal(gateAround(UPLOAD, below - 1), "!hasContent && !streaming",
    "the offer is nested inside another gate, such as one tab's");
  // Onboarding's sentence, in the language the page already has for it.
  const decl = UPLOAD.indexOf("const noNotesOffer = ");
  assert.match(UPLOAD.slice(decl, UPLOAD.indexOf(") : null;", decl)), /\{t\("onboarding\.noNotesHint"\)\}/, "the offer lost its one line of explanation");
});

test("the read runs on mount, once the account is known, apart from the monthly one", () => {
  const getUser = UPLOAD.indexOf("sharedGetUser(supabase).then(async ({ data }) => {");
  assert.ok(getUser >= 0, "the mount's auth read is gone");
  const effect = UPLOAD.lastIndexOf("useEffect(() => {", getUser);
  assert.ok(effect >= 0 && blockEnd(UPLOAD, UPLOAD.indexOf("{", effect)) > getUser, "the auth read left its effect");
  assert.match(UPLOAD.slice(blockEnd(UPLOAD, UPLOAD.indexOf("{", effect))), /^,\s*\[\]\)/, "that effect no longer runs once, on mount");

  const body = block(UPLOAD, UPLOAD.indexOf("{", getUser + "sharedGetUser(supabase).then(async ({ data }) =>".length));
  const guard = body.indexOf("if (!uid) return;");
  // `ownsAnyPack`, the read that counts the sample: the offer inserts one.
  const read = body.indexOf("void ownsAnyPack(supabase, uid).then(setOwnsPack);");
  const monthly = body.indexOf("readAllowance(");
  assert.ok(guard >= 0, "the mount no longer waits for an account id");
  assert.ok(read > guard, "the read runs before there is an account to ask about, or not at all");
  // Before the allowance read, which returns early on an error: this answer
  // is lifetime, that one is this month's, and neither waits on the other.
  assert.ok(monthly > read, "the read waits on, or depends on, this month's usage");
});

test("only the read can say \"none\"; a saved pack says \"owns one\"", () => {
  // Starts unknown, and nothing but the read answers `false`: a stray
  // setOwnsPack(false) would show the offer to an account nobody asked about.
  assert.match(UPLOAD, /const \[ownsPack, setOwnsPack\] = useState<boolean \| null>\(null\);/);
  const setters = UPLOAD.match(/\bsetOwnsPack\b[^;]*/g) ?? [];
  const calls = setters.filter((s) => !s.startsWith("setOwnsPack] ="));
  assert.deepEqual(
    calls.filter((s) => s !== "setOwnsPack)" && s !== "setOwnsPack(true)"),
    [],
    "something other than the read, or a save, decides whether the offer shows",
  );
  // Both save paths that land a row mark the account as owning one, so the
  // form "New pack" brings back does not offer the sample to it.
  const saves = all(UPLOAD, "setSaved(true);");
  assert.ok(saves.length >= 2, "a save path is gone");
  for (const at of saves) {
    assert.match(UPLOAD.slice(Math.max(0, at - 80), at), /setOwnsPack\(true\);\s*$/,
      "a save that landed a pack leaves the offer up for the next one");
  }
});

// ── the offer on onboarding's second step ─────────────────────────────────

const ONBOARDING = withoutComments(src("app/onboarding/page.tsx"));

test("onboarding offers the sample only to an account the read says owns none", () => {
  // Step 2 drew the offer for every account that reached it, and the button
  // inserts a pack. An account that fails its username read, or built on
  // /upload before it named itself, owns one already: it was handed a second
  // copy of the sample or a pack it had not asked for. /upload's rule, here.
  // By the tag's name, not `OFFER`: onboarding's carries an `onOpen` since w51
  // (the exam date typed on this step; tests/exam-intent.test.ts).
  const offers = all(ONBOARDING, "<DemoPackOffer");
  assert.equal(offers.length, 1, `${offers.length} offers on onboarding`);
  // `false` exactly. `!== true` or `!ownsPack` would draw it while the read
  // is out and after one that failed, which is the account nobody asked about.
  assert.equal(gateAround(ONBOARDING, offers[0]), "ownsPack === false",
    "the sample is offered without the ownership read's answer");
  const gate = ONBOARDING.indexOf("{ownsPack === false && (");
  assert.equal(all(ONBOARDING, "{ownsPack === false && (").length, 1);
  // The divider and the line under the button are the offer's, and a divider
  // over nothing reads as a missing option.
  const drawn = block(ONBOARDING, gate);
  assert.match(drawn, /t\("onboarding\.or"\)/, "the divider stays up when the offer is gone");
  assert.match(drawn, /t\("onboarding\.noNotesHint"\)/, "the offer's explanation stays up without it");
  // Two dividers on the step: the one between the primary button and the
  // subject box stands whatever the read says, and the offer's goes with it.
  const dividers = all(ONBOARDING, 't("onboarding.or")');
  assert.equal(dividers.length, 2, `${dividers.length} dividers on onboarding`);
  assert.equal(gateAround(ONBOARDING, dividers[0]), null, "the subject box's divider went behind the offer's gate");
  assert.equal(gateAround(ONBOARDING, dividers[1]), "ownsPack === false");
});

test("onboarding asks the ownership read once it knows the account, and only it answers", () => {
  assert.match(ONBOARDING, /const \[ownsPack, setOwnsPack\] = useState<boolean \| null>\(null\);/,
    "the answer starts as something other than unknown");
  const setters = (ONBOARDING.match(/\bsetOwnsPack\b[^;]*/g) ?? [])
    .filter((s) => !s.startsWith("setOwnsPack] ="));
  assert.deepEqual(setters, ["setOwnsPack(owns)"], "something other than the read decides whether the offer shows");
  const read = /useEffect\(\(\) => \{\s*if \(!userId\) return;\s*let alive = true;\s*void ownsAnyPack\(supabase, userId\)\.then\(\(owns\) => \{ if \(alive\) setOwnsPack\(owns\); \}\);\s*return \(\) => \{ alive = false; \};\s*\}, \[userId\]\);/;
  assert.match(ONBOARDING, read,
    "the read runs without an account, answers after the page moved on, or is not asked again for a new one");
});
