/**
 * Taking your work with you.
 *
 * The settings screen had one control that acted on a student's data and it
 * deleted all of it, while /privacy told the reader they can "get a copy of"
 * their personal data and pointed them at that same screen. These cover the
 * two halves that now back that up: a CSV of a pack's cards that Anki, Quizlet
 * and Excel can all read, and a JSON copy of the whole account.
 *
 * The parts worth testing are the ones that quietly corrupt or quietly omit:
 * a card containing a comma, a card starting with `=` that a spreadsheet
 * executes, a Japanese card that Excel renders as mojibake without a byte-order
 * mark, a pack title that turns into a path, and a read that came back capped
 * at a thousand rows and would otherwise be handed over as "everything".
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";

import { csvCell, toCsv, cardsToCsv, exportFilename, CSV_BOM } from "../lib/export";
import {
  buildAccountExport,
  EXPORT_TABLES,
  EXPORT_SELECTS,
  type ExportTable,
} from "../lib/account-export";

const ROOT = join(import.meta.dirname, "..");
const SETTINGS = readFileSync(join(ROOT, "app/settings/page.tsx"), "utf8");
const PACK = readFileSync(join(ROOT, "app/pack/[id]/page.tsx"), "utf8");

// ── the CSV a student opens in something else ─────────────────────────

test("a card containing a comma stays one card", () => {
  // Unquoted, "Paris, France" is two fields and every card after it on that
  // row shifts — the answer column of a whole deck moving up by one.
  assert.equal(csvCell("Paris, France"), '"Paris, France"');
  assert.equal(toCsv([["Capital?", "Paris, France"]]), 'Capital?,"Paris, France"');
});

test("a quote inside an answer is doubled, not left to end the field", () => {
  assert.equal(csvCell('She said "no"'), '"She said ""no"""');
});

test("an answer with a line break survives as one field", () => {
  assert.equal(csvCell("line one\nline two"), '"line one\nline two"');
  assert.equal(csvCell("carriage\rreturn"), '"carriage\rreturn"');
});

test("a formula in a card is not executed by the spreadsheet that opens it", () => {
  // Packs get shared, so the person who wrote the text and the person opening
  // the file are not always the same person.
  assert.equal(csvCell("=1+1"), "'=1+1");
  assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(csvCell("=cmd|'/c calc'!A1"), "'=cmd|'/c calc'!A1");
  assert.equal(csvCell("\tstarts with a tab"), "'\tstarts with a tab");
});

test("a negative number is still a number, not a quoted string", () => {
  // -273.15 and +44 are answers to real flashcards. Quoting them would corrupt
  // the card for the Anki import this file mostly exists for.
  assert.equal(csvCell("-273.15 °C"), "-273.15 °C");
  assert.equal(csvCell("+44 7911 123456"), "+44 7911 123456");
  assert.equal(csvCell("-1"), "-1");
  // ...but a leading dash with a letter after it is a formula again.
  assert.equal(csvCell("-cmd|calc"), "'-cmd|calc");
});

test("a payload cannot buy the number exemption by starting with a digit", () => {
  // The exemption above reads the whole cell, not its first character. Excel
  // does too: a sign and a digit in front of an expression is still a formula,
  // and this is the DDE payload in the shape that used to walk through.
  assert.equal(csvCell("-2+3+cmd|'/C calc'!A0"), "'-2+3+cmd|'/C calc'!A0");
  assert.equal(csvCell("+1*cmd|'/C calc'!A0"), "'+1*cmd|'/C calc'!A0");
  assert.equal(csvCell("-1+1"), "'-1+1");
  assert.equal(csvCell("=2+2"), "'=2+2");
  // A unit, a thousands separator and a space are not syntax, so the cards
  // that motivated the exemption keep it.
  assert.equal(csvCell("-40 °F"), "-40 °F");
  assert.equal(csvCell("-1,5 m"), '"-1,5 m"');
});

test("an empty answer is an empty field rather than the word undefined", () => {
  assert.equal(csvCell(null), "");
  assert.equal(csvCell(undefined), "");
  assert.equal(csvCell(""), "");
  assert.equal(csvCell(7), "7");
});

test("rows are separated the way every reader of a CSV expects", () => {
  assert.equal(toCsv([["a", "b"], ["c", "d"]]), "a,b\r\nc,d");
  assert.equal(toCsv([]), "");
});

test("the column names are instructions to Anki, not a first card", () => {
  const csv = cardsToCsv([{ question: "Q1", answer: "A1" }]);
  assert.ok(csv.startsWith("#separator:comma\r\n"), csv.slice(0, 40));
  assert.match(csv, /#columns:Question,Answer/);
  assert.match(csv, /\r\nQ1,A1\r\n$/);
});

test("every card in the pack is in the file", () => {
  const csv = cardsToCsv([
    { question: "Q1", answer: "A1" },
    { question: "Q2, with a comma", answer: "A2" },
    { question: "Q3", answer: "" },
  ]);
  const rows = csv.split("\r\n").filter((line) => line && !line.startsWith("#"));
  assert.equal(rows.length, 3);
  assert.equal(rows[1], '"Q2, with a comma",A2');
});

// The data rows of an export: what is left after Anki's `#` instruction lines.
const dataRows = (csv: string) => {
  const lines = csv.split("\r\n");
  assert.equal(lines.pop(), "", "the file ends on a line break");
  assert.deepEqual(lines.slice(0, 3), ["#separator:comma", "#html:false", "#columns:Question,Answer"]);
  return lines.slice(3);
};

test("a removed card is not a row in the file", () => {
  // Remove empties a slot and leaves it in the list so no rating moves
  // (lib/pack-edit.ts). Every slot was written, so the removed card was the
  // row `,` — a note with nothing on either side once Anki has imported it.
  const rows = dataRows(cardsToCsv([
    { question: "Q1", answer: "A1" },
    { question: "", answer: "" },
    { question: "Q3", answer: "A3" },
  ]));
  assert.deepEqual(rows, ["Q1,A1", "Q3,A3"]);
});

test("a slot holding only spaces and tabs is a removed card too", () => {
  const rows = dataRows(cardsToCsv([
    { question: "Q1", answer: "A1" },
    { question: "  ", answer: " \t" },
    { question: "Q3", answer: "A3" },
  ]));
  assert.deepEqual(rows, ["Q1,A1", "Q3,A3"]);
});

test("a card with one side typed is still a row, and is written as typed", () => {
  const rows = dataRows(cardsToCsv([
    { question: "Only a question", answer: "" },
    { question: " ", answer: "Only an answer" },
    { question: "", answer: "" },
  ]));
  assert.deepEqual(rows, ["Only a question,", " ,Only an answer"]);
});

test("a pack with every card removed is the three header lines and nothing after", () => {
  const header = "#separator:comma\r\n#html:false\r\n#columns:Question,Answer\r\n";
  assert.equal(cardsToCsv([{ question: "", answer: "" }, { question: " ", answer: "" }]), header);
  assert.equal(cardsToCsv([]), header);
});

test("the export leaves out what the pack page calls removed, by the same rule", () => {
  const EXPORT = readFileSync(join(ROOT, "lib/export.ts"), "utf8");
  assert.match(EXPORT, /import \{ isRemoved \} from "\.\/pack-edit";/);
  assert.match(EXPORT, /cards\.filter\(\(c\) => !isRemoved\(c\)\)/);
});

test("a Japanese card does not open as mojibake", () => {
  // Excel on Windows reads a file with no byte-order mark as the local
  // codepage, and this app is in nine languages.
  assert.equal(CSV_BOM, "﻿");
  assert.equal(CSV_BOM.length, 1);
});

// ── the filename the download lands under ─────────────────────────────

test("a pack title does not become a path", () => {
  assert.equal(exportFilename("Biology/Unit 3", "csv"), "Biology Unit 3.csv");
  assert.equal(exportFilename("a\\b:c*d?e", "csv"), "a b c d e.csv");
});

test("a pack title cannot make the download a hidden file", () => {
  assert.equal(exportFilename("..", "csv", "cards"), "cards.csv");
  assert.equal(exportFilename(".zshrc", "csv"), "zshrc.csv");
});

test("a title made only of punctuation still produces a named file", () => {
  assert.equal(exportFilename("", "json", "stydra"), "stydra.json");
  assert.equal(exportFilename("   ", "json"), "stydra.json");
  assert.equal(exportFilename("///", "csv", "cards"), "cards.csv");
});

test("a title in the student's own script is kept", () => {
  assert.equal(exportFilename("生物学 第3章", "csv"), "生物学 第3章.csv");
  assert.equal(exportFilename("ජීව විද්‍යාව", "csv"), "ජීව විද්‍යාව.csv");
});

test("an essay pasted in as a title is not a filename", () => {
  const name = exportFilename("x".repeat(400), "csv");
  assert.ok(name.length <= 90, `${name.length} characters`);
  assert.ok(name.endsWith(".csv"));
});

test("a title ending in a dot does not collide with one that doesn't", () => {
  // Windows drops trailing dots and spaces silently.
  assert.equal(exportFilename("notes.", "csv"), "notes.csv");
  assert.equal(exportFilename("notes ", "csv"), "notes.csv");
  assert.equal(exportFilename(" notes", "csv"), "notes.csv");
});

// ── the copy of the whole account ─────────────────────────────────────

type Op = {
  table: string;
  columns: string;
  eq: [string, unknown][];
  /** The `or()` expression, for the one table where a row names you twice. */
  or: string | null;
  /** The key the page was sorted on, which is what makes the pages line up. */
  order: string | null;
  range: [number, number];
};

/** `from(t).select(cols).eq(c, v).order(k).range(a, b)`, recording what was asked for. */
function fakeDb(
  reply: (op: Op) => { data: unknown[] | null; error: unknown } | Promise<never>,
) {
  const ops: Op[] = [];
  const db = {
    from(table: string) {
      return {
        select(columns: string) {
          const op: Op = { table, columns, eq: [], or: null, order: null, range: [0, 0] };
          const chain = {
            eq(column: string, value: unknown) {
              op.eq.push([column, value]);
              return chain;
            },
            or(filters: string) {
              op.or = filters;
              return chain;
            },
            order(column: string) {
              op.order = column;
              return chain;
            },
            range(from: number, to: number) {
              op.range = [from, to];
              ops.push(op);
              return Promise.resolve(reply({ ...op })) as never;
            },
          };
          return chain;
        },
      };
    },
  } as unknown as SupabaseClient;
  return { db, ops };
}

// A real uuid: `friends` is filtered through `eitherSide`, which refuses to
// build a filter out of anything that isn't one — see lib/friendship.ts.
const USER = { id: "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa", email: "student@example.com" };
const PROFILE = { username: "sam", plan: "pro", language: "si" };
const empty = () => ({ data: [], error: null });

test("every table a student would call theirs is in the copy", () => {
  // A list, deliberately, and the only one left: tests/export-covers-account
  // holds the rule that put `pack_members` and `friends` here — every table the
  // app touches is read into the copy or written down in NOT_EXPORTED with the
  // reason. This is the canary for someone editing that list without meaning to.
  assert.deepEqual([...EXPORT_TABLES].sort(), [
    "card_progress",
    "deepdives",
    "exam_dates",
    "friends",
    "pack_members",
    "packs",
    "study_sessions",
  ]);
});

test("the copy is read table by table, not one table five times", async () => {
  const { db, ops } = fakeDb(empty);
  const { bundle } = await buildAccountExport(db, USER, PROFILE);
  assert.deepEqual(ops.map((o) => o.table), [...EXPORT_TABLES]);
  assert.deepEqual(Object.keys(bundle.data).sort(), [...EXPORT_TABLES].sort());
});

test("the copy contains this account's rows and nobody else's", async () => {
  const { db, ops } = fakeDb(empty);
  await buildAccountExport(db, USER, PROFILE);
  for (const op of ops) {
    if (op.table === "friends") {
      // Two columns can name you here, so the scoping is an or() — built by
      // lib/friendship, never here. Both sides have to be in it or the copy is
      // missing everyone who sent the request rather than received it.
      assert.deepEqual(op.eq, [], "friends was narrowed by eq as well as or");
      assert.equal(op.or, `user_id.eq.${USER.id},friend_id.eq.${USER.id}`);
      continue;
    }
    assert.deepEqual(op.eq, [["user_id", USER.id]], `${op.table} was not scoped`);
    assert.equal(op.or, null, `${op.table} was scoped by an or() it does not need`);
  }
});

test("the copy asks for named columns, never a whole row of everything", async () => {
  const { db, ops } = fakeDb(empty);
  await buildAccountExport(db, USER, PROFILE);
  for (const op of ops) {
    assert.equal(op.columns, EXPORT_SELECTS[op.table as ExportTable]);
    assert.ok(!op.columns.includes("*"), `${op.table} selected *`);
  }
});

test("and every one of them is sorted, so the pages line up", async () => {
  // Offset paging asks the same question twice and assumes the two answers come
  // back in the same order. Postgres promises nothing of the sort without an
  // ORDER BY: a row rewritten between page one and page two moves to the end of
  // the heap, and the row on the boundary is never read. In a file someone keeps
  // *because they are deleting their account* that is a row nobody gets back.
  const { db, ops } = fakeDb(empty);
  await buildAccountExport(db, USER, PROFILE);
  for (const op of ops) {
    assert.equal(op.order, "id", `${op.table} was paged without an order`);
  }
});

test("a student with more than a thousand rows gets all of them", async () => {
  // PostgREST caps a select at 1000 and says nothing, so an account with two
  // years of study sessions would have come back cut off at the first page.
  const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ i }));
  const { db } = fakeDb((op) => {
    if (op.table !== "study_sessions") return empty();
    return { data: op.range[0] === 0 ? rows(1000) : rows(7), error: null };
  });
  const { bundle, missing } = await buildAccountExport(db, USER, PROFILE);
  assert.equal(bundle.data.study_sessions.length, 1007);
  assert.deepEqual(missing, []);
});

test("a table that failed is named, not silently left out", async () => {
  const { db } = fakeDb((op) =>
    op.table === "deepdives" ? { data: null, error: { message: "nope" } } : empty(),
  );
  const { bundle, missing } = await buildAccountExport(db, USER, PROFILE);
  assert.deepEqual(missing, ["deepdives"]);
  assert.deepEqual(bundle.incomplete, ["deepdives"]);
});

test("a copy that came back short says so inside the file itself", async () => {
  // This is the file someone keeps after deleting their account. If it is
  // missing a table, the file has to be the thing that admits it.
  const { db } = fakeDb((op) =>
    op.table === "packs" ? { data: null, error: { message: "nope" } } : empty(),
  );
  const { bundle } = await buildAccountExport(db, USER, PROFILE);
  assert.deepEqual(bundle.incomplete, ["packs"]);
  assert.equal(bundle.format, "stydra-account-export");
});

test("a connection that drops mid-read still hands over what did arrive", async () => {
  const { db } = fakeDb((op) => {
    if (op.table === "card_progress") return Promise.reject(new Error("offline"));
    return { data: [{ ok: true }], error: null };
  });
  const { bundle, missing } = await buildAccountExport(db, USER, PROFILE);
  assert.deepEqual(missing, ["card_progress"]);
  assert.deepEqual(bundle.data.card_progress, []);
  assert.equal(bundle.data.packs.length, 1);
});

test("the copy says whose account it is", async () => {
  const { db } = fakeDb(empty);
  const { bundle } = await buildAccountExport(db, USER, PROFILE);
  assert.equal(bundle.account.id, USER.id);
  assert.equal(bundle.account.email, "student@example.com");
  assert.equal(bundle.account.username, "sam");
  assert.equal(bundle.account.plan, "pro");
  assert.equal(bundle.account.language, "si");
  assert.match(bundle.exportedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(bundle.version, 1);
});

test("an account with no profile row still exports", async () => {
  const { db } = fakeDb(empty);
  const { bundle } = await buildAccountExport(db, { id: "u-2" }, null);
  assert.equal(bundle.account.username, null);
  assert.equal(bundle.account.email, null);
  assert.equal(bundle.account.id, "u-2");
});

// ── the two screens ───────────────────────────────────────────────────

test("settings offers the copy as well as the deletion", () => {
  assert.match(SETTINGS, /buildAccountExport\(/);
  assert.match(SETTINGS, /t\("settings\.downloadData"\)/);
  assert.match(SETTINGS, /t\("settings\.dataBlurb"\)/);
});

test("a short copy is reported to the student, not called a success", () => {
  assert.match(SETTINGS, /if \(missing\.length > 0\) \{/);
  assert.match(SETTINGS, /setExportState\("partial"\)/);
  assert.match(SETTINGS, /t\("settings\.dataPartial"\)/);
  assert.match(SETTINGS, /t\("settings\.dataFailed"\)/);
});

test("the export button cannot be pressed twice into two downloads", () => {
  assert.match(SETTINGS, /const downloadData = useSingleFlight\(runDownloadData\)/);
  assert.match(SETTINGS, /disabled=\{exportState === "working"\}/);
});

test("the pack screen writes a file a spreadsheet can read", () => {
  assert.match(PACK, /CSV_BOM \+ cardsToCsv\(flashcards\)/);
  assert.match(PACK, /t\("pack\.exportCards"\)/);
  assert.match(PACK, /exportFilename\(pack\?\.title \?\? "", "csv"/);
});

test("the third pill beside the flashcards heading doesn't run off a phone", () => {
  // "Export cards" is "Karten exportieren" in German and longer in Sinhala,
  // next to a heading and two existing buttons on a 375px screen.
  assert.match(
    PACK,
    /<div className="flex flex-wrap justify-end gap-2">[\s\S]{0,700}?onClick=\{exportCards\}/,
  );
});
