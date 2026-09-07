/**
 * The retention policy for Meta's click id, held to the schema it is a policy
 * about.
 *
 * `db/fbclid-retention.sql` clears `fbclid` once the 7-day attribution window
 * has long closed. It is the only file in `db/` that removes data rather than
 * adding somewhere to put it, and it fails in two directions that nothing else
 * would notice:
 *
 *  1. **It scrubs too little.** `fbclid` is stored in two places today. A third
 *     — the next table that captures a click, or a rename to `signup_fbclid_2`
 *     — would be a column the policy silently does not cover, and the only
 *     symptom is an identifier that is kept forever while a document says it
 *     is cleared after thirty days. So the columns are discovered from the
 *     schema rather than listed here, and every one of them has to be named by
 *     an `update` in the scrub.
 *  2. **It scrubs too much.** The whole argument for this shape, written out in
 *     the file and again in the fbclid section of HANDOFF-CONVERSION.md, is
 *     that no row is
 *     deleted: the funnel rows are the denominator of every rate the ad spend
 *     is judged on, and deleting the pre-sign-in ones makes the conversion rate
 *     climb for a reason no readout can name. A `delete` that arrives here
 *     later would be that mistake, and it would look like tidying.
 *
 * And the window is checked against the document, because the document is what
 * the owner reads before pasting: a file that says seven under a section that
 * says thirty is a wrong instruction, not a typo.
 *
 * This reads source rather than running SQL — there is no Postgres in this
 * suite — so it can only hold the shape of the file. What it cannot see is
 * whether the statement does what it says against real rows; that is the check
 * query in that section, run once by the person who pastes it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { src } from "./source-scan";

const SCRUB = src("db/fbclid-retention.sql");
const HANDOFF = src("HANDOFF-CONVERSION.md");

/** SQL comments come off first: this file argues about column names in prose. */
const withoutSqlComments = (sql: string) => sql.replace(/^\s*--.*$/gm, "");

/**
 * Every column in `db/` whose name holds `fbclid`, as `table.column`.
 *
 * Two spellings, because the schema uses both: a column inside a
 * `create table (…)` body, and an `alter table … add column`. A file that
 * introduces a third table's click id in either form is found by being written,
 * which is the only way this guard can outlive the two columns it was written
 * against.
 */
function fbclidColumns(): string[] {
  const out = new Set<string>();
  for (const file of readdirSync(new URL("../db", import.meta.url)).filter((f) => f.endsWith(".sql"))) {
    const sql = withoutSqlComments(src(`db/${file}`));

    for (const m of sql.matchAll(/alter\s+table\s+(?:only\s+)?(\w+)\s+add\s+column\s+(?:if\s+not\s+exists\s+)?(\w+)/gi)) {
      if (m[2].toLowerCase().includes("fbclid")) out.add(`${m[1]}.${m[2]}`);
    }

    for (const m of sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(\w+)\s*\(/gi)) {
      // The body, to the matching paren. A create-table can hold parenthesised
      // types and check constraints, so the close is counted rather than found.
      let depth = 0;
      let end = m.index + m[0].length;
      for (let i = m.index + m[0].length - 1; i < sql.length; i++) {
        if (sql[i] === "(") depth++;
        else if (sql[i] === ")" && --depth === 0) { end = i; break; }
      }
      for (const line of sql.slice(m.index + m[0].length, end).split(",")) {
        const col = line.trim().match(/^(\w+)\s+\w/);
        if (col && col[1].toLowerCase().includes("fbclid")) out.add(`${m[1]}.${col[1]}`);
      }
    }
  }
  return [...out].sort();
}

test("the schema holds exactly the two click-id columns the scrub knows about", () => {
  // The discovery proves it discovered. A regex that stopped matching would
  // find nothing, and "every column found is covered" is trivially true of
  // nothing at all — which is the shape of a guard that passes by not looking.
  assert.deepEqual(fbclidColumns(), ["funnel_events.fbclid", "profiles.signup_fbclid"]);
});

test("every click-id column in the schema is one the scrub clears", () => {
  const code = withoutSqlComments(SCRUB);
  const uncovered = fbclidColumns().filter((qualified) => {
    const [table, column] = qualified.split(".");
    return !new RegExp(`update\\s+${table}\\s+set\\s+${column}\\s*=\\s*null`, "i").test(code);
  });
  assert.deepEqual(uncovered, [], "click-id columns nothing ever clears");
});

test("the scrub removes an identifier and never a row", () => {
  // The rows are the denominator. This is the mistake the policy was written
  // twice to avoid, and it is the one that would arrive looking like tidying.
  const code = withoutSqlComments(SCRUB);
  assert.doesNotMatch(code, /\bdelete\s+from\b/i, "the scrub deletes rows");
  assert.doesNotMatch(code, /\bdrop\s+table\b/i, "the scrub drops a table");
  assert.doesNotMatch(code, /\btruncate\b/i, "the scrub truncates");
});

test("the scrub is not an endpoint the browser's keys may call", () => {
  // A function in `public` is a PostgREST route, and Postgres grants EXECUTE on
  // a new one to PUBLIC. Three revokes, and all three are load-bearing: `anon`
  // and `authenticated` are the roles the publishable key carries, and PUBLIC
  // is what they inherit it from.
  const code = withoutSqlComments(SCRUB);
  for (const role of ["public", "anon", "authenticated"]) {
    assert.match(
      code,
      new RegExp(`revoke\\s+all\\s+on\\s+function\\s+public\\.scrub_fbclid\\(interval\\)\\s+from\\s+${role}\\s*;`, "i"),
      `scrub_fbclid is still executable by ${role}`,
    );
  }
});

test("the window the file uses is the window the handoff tells the owner it is", () => {
  // The owner reads that section and pastes the file. A section that says thirty
  // over a default of seven is a wrong instruction — and it is wrong in the
  // direction where the data is already gone by the time anybody reads
  // carefully.
  const declared = withoutSqlComments(SCRUB).match(/older_than\s+interval\s+default\s+interval\s+'(\d+) days'/i);
  assert.ok(declared, "the scrub stopped taking a window");
  const days = Number(declared[1]);

  // Found by the anchor its table of contents links to, not by a section number
  // or a title. That document is renumbered as items are finished — this step
  // was § 5 and is § 1 today — and a guard keyed to the number goes red saying
  // "the handoff stopped having a section 5" every time an earlier item is
  // done, which is a failure about nothing and trains a reader to ignore it.
  const anchor = HANDOFF.indexOf('<a id="fbclid-retention"></a>');
  assert.notEqual(anchor, -1, "the handoff stopped having an fbclid-retention section");
  const heading = HANDOFF.indexOf("\n## ", anchor);
  assert.notEqual(heading, -1, "the fbclid anchor no longer sits above a section");
  const section = HANDOFF.slice(heading + 1);
  // The document spells the window out — "after thirty days" reads as prose and
  // "after 30 days" reads as a setting, and this section is prose. Only the
  // windows anybody would plausibly choose have a spelling here; any other
  // number has to be written as a numeral, and a section carrying neither fails,
  // which is the direction that costs a line in this table rather than a stale
  // instruction.
  const SPELLED: Record<number, string> = { 7: "seven", 14: "fourteen", 30: "thirty", 60: "sixty", 90: "ninety" };
  const spelled = `${SPELLED[days] ?? days} days`;
  assert.ok(
    section.slice(0, section.indexOf("\n## ")).includes(spelled),
    `the handoff's fbclid section never says "${spelled}"`,
  );

  // And the check query the owner runs afterwards, in both places it appears,
  // has to ask about the same window — a query that asks about seven and comes
  // back non-empty reads as the scrub having failed.
  for (const [name, text] of [["the scrub", SCRUB], ["the handoff", HANDOFF]] as const) {
    const asked = [...text.matchAll(/fbclid is not null and created_at < now\(\) - interval '(\d+) days'/g)];
    assert.ok(asked.length > 0, `${name} lost its check query`);
    for (const m of asked) assert.equal(Number(m[1]), days, `${name} checks a window the function does not use`);
  }
});
