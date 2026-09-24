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
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ownsAnyPack } from "../lib/owns-pack";
import { block, blockEnd, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ME = "11111111-1111-4111-8111-111111111111";

type Fail = "error" | "null" | "throw" | "reject";

/**
 * `packs` as far as `ownsAnyPack` reaches into it: from → select → eq → limit,
 * with the limit resolving to what PostgREST would send back. Records what it
 * was asked, so the table and the column are checked rather than assumed.
 */
function packsTable(rows: { id: number }[], fail?: Fail) {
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
  // visit gets the same button twice.
  assert.equal(gateAround(UPLOAD, outside[0]), GATE, "the offer under the tabs is drawn under a different gate");
  assert.equal(all(UPLOAD, `{${GATE} && (`).length, 1);
});

test("the offer sits under the photo hint and above the paste box, on every tab", () => {
  const gate = UPLOAD.indexOf(`{${GATE} && (`);
  const hint = UPLOAD.indexOf('t("uploads.photoHint")');
  const box = UPLOAD.indexOf('id="upload-notes"');
  assert.ok(gate >= 0 && hint >= 0 && box >= 0, "one of the three anchors is gone");
  assert.ok(hint < gate, "the offer moved above the photo hint");
  assert.ok(gate < box, "the offer moved below the paste box");
  // Its own expression rather than inside the text tab's: the student with
  // no notes may be on any tab when they give up.
  assert.equal(gateAround(UPLOAD, gate - 1), "!hasContent && !streaming",
    "the offer is nested inside another gate, such as one tab's");
  // Onboarding's sentence, in the language the page already has for it.
  assert.match(block(UPLOAD, gate), /\{t\("onboarding\.noNotesHint"\)\}/, "the offer lost its one line of explanation");
});

test("the read runs on mount, once the account is known, apart from the monthly one", () => {
  const getUser = UPLOAD.indexOf("supabase.auth.getUser().then(async ({ data }) => {");
  assert.ok(getUser >= 0, "the mount's auth read is gone");
  const effect = UPLOAD.lastIndexOf("useEffect(() => {", getUser);
  assert.ok(effect >= 0 && blockEnd(UPLOAD, UPLOAD.indexOf("{", effect)) > getUser, "the auth read left its effect");
  assert.match(UPLOAD.slice(blockEnd(UPLOAD, UPLOAD.indexOf("{", effect))), /^,\s*\[\]\)/, "that effect no longer runs once, on mount");

  const body = block(UPLOAD, UPLOAD.indexOf("{", getUser + "supabase.auth.getUser().then(async ({ data }) =>".length));
  const guard = body.indexOf("if (!uid) return;");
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
