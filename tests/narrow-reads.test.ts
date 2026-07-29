/**
 * `select("*")` keeps coming back, and it costs more than bandwidth.
 *
 * Twice before, a sweep replaced the wide reads on the study data with the
 * columns each screen actually renders. Both times a new read arrived later
 * asking for the whole row again, because `*` is what every Supabase example
 * is written with and nothing here disagreed out loud.
 *
 * The third round found the one that isn't about size. `/profile` read the
 * profile row with `*` to render four fields — and `profiles` is where the
 * Lemon Squeezy columns live: `plan_subscription_id`, the customer id,
 * `plan_updated_at`. None of them is rendered anywhere. All of them were in
 * the page's network response, on the screen where a student is most likely to
 * be sitting next to somebody else.
 *
 * So this file is two guards. The narrow one is a sweep: no `select("*")`
 * survives in a screen or a library, comments aside, unless it is a `head`
 * count that ships no rows at all. The specific ones are for the reads whose
 * columns are a decision rather than an accident.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { updateOrInsert } from "../lib/upsert";
import { fakeWriteClient } from "./fake-write-client";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

/** Every file the app is built from, so a new read can't quietly opt out. */
function sources(): [string, string][] {
  const out: [string, string][] = [];
  for (const dir of ["app", "components", "lib"]) {
    for (const rel of readdirSync(join(ROOT, dir), { recursive: true }) as string[]) {
      if (rel.endsWith(".ts") || rel.endsWith(".tsx")) {
        out.push([`${dir}/${rel}`, src(`${dir}/${rel}`)]);
      }
    }
  }
  return out;
}

test("no read asks for every column of a row it isn't going to render", () => {
  // `head: true` is the exception and the only one: PostgREST answers it with
  // the count in a header and no body, so what the select names never leaves
  // the database. Asking for `*` there is how you say "any row will do".
  const allowed = /^\s*,\s*\{\s*count:\s*"exact",\s*head:\s*true\s*\}/;
  const offenders: string[] = [];
  let checked = 0;

  for (const [rel, code] of sources()) {
    const bare = withoutComments(code);
    for (let at = bare.indexOf('select("*"'); at >= 0; at = bare.indexOf('select("*"', at + 1)) {
      checked++;
      if (!allowed.test(bare.slice(at + 'select("*"'.length))) offenders.push(rel);
    }
  }

  assert.deepEqual(
    offenders, [],
    "these read every column of a row to use a few of them — name the columns, " +
    "or the next one added to the table ships to the browser too",
  );
  // Non-vacuity: the sweep is worthless if the scan found nothing to scan. One
  // `select("*")` is left in the tree on purpose — the existence check in
  // lib/upsert.ts — so a search that returns zero means the search broke.
  assert.equal(checked, 1, "the scan stopped finding select(\"*\") at all, so it proves nothing");
});

/**
 * The end of the statement starting at `at`: the first `)` with a `;` behind
 * it. Not the first `;` — the type argument on `readProfile<{ … }>` is full of
 * them, and a slice that stops at one of those finds no column list at all and
 * reports every field as dropped.
 */
function endOfStatement(code: string, at: number): number {
  const end = code.indexOf(");", at);
  return end === -1 ? code.length : end + 2;
}

test("the settings screen doesn't send the browser a subscription id", () => {
  // The Lemon Squeezy columns are on this row and this screen renders none of
  // them. They are named here rather than pattern-matched because the point
  // isn't that the list is short — it's which fields must stay off the wire.
  // The read moved behind readProfile — the screen was taking whichever row
  // was oldest, which on a duplicate showed a subscriber the free badge — but
  // the column list is still written here and still ships to this browser.
  const code = withoutComments(src("app/profile/page.tsx"));
  const at = code.indexOf("readProfile<");
  assert.ok(at > 0, "the profile screen no longer reads profiles");
  const read = code.slice(at, endOfStatement(code, at));
  assert.match(read, /"username, avatar_url, plan, customer_portal_url"/);
  for (const column of ["plan_subscription_id", "plan_updated_at", "customer_id"]) {
    assert.doesNotMatch(read, new RegExp(column), `${column} is being sent to the browser again`);
  }
});

test("an update that only counts rows doesn't ask for them", async () => {
  // updateOrInsert reads `updated.length` and nothing else — whether the UPDATE
  // matched a row is the entire question. `*` answered it by shipping the row.
  const { client, calls } = fakeWriteClient([{ data: [{ user_id: "u1" }] }]);
  await updateOrInsert(client, "profiles", { user_id: "u1" }, { username: "sam" });
  assert.equal(calls[0].op, "update");
  assert.equal(
    calls[0].columns, "user_id",
    "the update asks for the whole profile row back to find out whether it matched one",
  );
});

test("the retry after a lost race counts the same cheap way", async () => {
  // The second UPDATE is the one that runs when a webhook and a settings save
  // land together, so it is the one most likely to be running against a row
  // somebody is mid-subscription on.
  const { client, calls } = fakeWriteClient([
    { data: [] },
    { data: null, error: { code: "23505", message: "duplicate key" } },
    { data: [{ user_id: "u1", pack_id: 7 }] },
  ]);
  await updateOrInsert(client, "exam_dates", { user_id: "u1", pack_id: 7 }, { exam_date: "2026-08-01" });
  assert.deepEqual(calls.map((c) => c.op), ["update", "insert", "update"]);
  assert.equal(
    calls[2].columns, "user_id, pack_id",
    "the retry asks for the whole row back",
  );
});

test("the columns a write asks back are ones the table has", async () => {
  // Any string would satisfy the assertions above; this is the reason it is the
  // match columns and not a literal like "id". A table this runs against need
  // not have an `id` — exam_dates is keyed on (user_id, pack_id) — but it has
  // every column in `match` by construction, because the UPDATE is already
  // filtering on them, so PostgREST can never reject the projection.
  const { client, calls } = fakeWriteClient([{ data: [{}] }]);
  await updateOrInsert(client, "card_progress", { user_id: "u1", pack_id: 7, card_index: 3 }, { ease: 2.5 });
  const asked = (calls[0].columns ?? "").split(", ");
  assert.deepEqual(
    asked, calls[0].filters.map(([col]) => col),
    "the write asks for columns it isn't filtering on, which it has no guarantee exist",
  );
});

test("a narrowed read still names every column the screen reads off it", () => {
  // The risk that comes with the fix. Replacing `*` with a list is the one edit
  // that can drop a field the code below still reaches for, and the failure is
  // quiet: `undefined` renders as an empty heading or a countdown that never
  // appears, not as an error. So each narrowed read is pinned to the fields its
  // own consumer touches.
  const reads: [string, string, string[]][] = [
    // The mapping at the bottom of the load builds { id, title, content,
    // pack_id }; the title of the *pack* comes from the other read.
    ["app/deepdive/page.tsx", '.from("deepdives")', ["id", "title", "content", "pack_id"]],
    // getExamForPack matches on pack_id and the countdown reads exam_date —
    // together the whole ExamDate type.
    ["app/dashboard/page.tsx", '.from("exam_dates")', ["pack_id", "exam_date"]],
    // Behind readProfile rather than a bare select, so the column list is the
    // last argument instead of a .select() — same list, same risk.
    ["app/profile/page.tsx", "readProfile<", ["username", "avatar_url", "plan", "customer_portal_url"]],
  ];

  for (const [rel, from, needed] of reads) {
    const code = withoutComments(src(rel));
    const at = code.indexOf(from);
    assert.ok(at > 0, `${rel} no longer contains ${from}`);
    const read = code.slice(at, endOfStatement(code, at));
    const list =
      /\.select\("([^"]*)"\)/.exec(read)?.[1] ??
      [...read.matchAll(/"([^"]*)"/g)].at(-1)?.[1] ??
      "";
    const columns = list.split(/\s*,\s*/);
    for (const column of needed) {
      assert.ok(
        columns.includes(column),
        `${rel} reads ${column} off this row but no longer asks for it — it will be undefined`,
      );
    }
  }
});
