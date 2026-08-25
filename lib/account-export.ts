/**
 * A copy of everything, for the student who wants to keep it.
 *
 * /privacy tells the reader they have "the right to get a copy of your personal
 * data" and points them at /settings. /settings had exactly one control for
 * their data and it deleted all of it. This is the other half.
 *
 * Read entirely in the browser with the signed-in user's own client, so RLS is
 * the thing deciding what comes back and no service-role key is involved. That
 * also means it costs nothing to run and needs no new API route.
 *
 * The interesting part is `missing`. The reads go out one table at a time, any
 * of them can fail or come back capped, and a file handed over as "everything"
 * while quietly missing a table is worse than an error — it's the copy someone
 * keeps after deleting the account. So a table that didn't come back whole is
 * named, and the screen says so rather than reporting success.
 *
 * `missing` only ever knew about the tables somebody remembered to list,
 * though, and that is a different question from whether the list is right. A
 * table nobody read cannot come back short: it is absent from the file and
 * absent from `incomplete`, so the copy reports itself whole while a part of
 * the student's account was never asked for. `NOT_EXPORTED` is the other half
 * of the answer — every table this app touches is either read here or written
 * down there with the reason it isn't, and tests/export-covers-account.test.ts
 * fails on a table that is in neither. Adding a table to the app is then a
 * decision about the export rather than a silent omission from it.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { readFriendships } from "./friendship";
import { fetchAllRows } from "./paged";

/** Only what a student would recognise as theirs. Metering counters aren't. */
type Selects = {
  packs: "id, title, created_at, study_guide, key_concepts, flashcards";
  pack_members: "pack_id, created_at";
  exam_dates: "pack_id, exam_date";
  study_sessions: "studied_at";
  card_progress: "pack_id, card_index, ease, review_count, next_review";
  deepdives: "pack_id, title, content, created_at";
  friends: "id, user_id, friend_id, status";
};

export const EXPORT_SELECTS: Selects = {
  packs: "id, title, created_at, study_guide, key_concepts, flashcards",
  pack_members: "pack_id, created_at",
  exam_dates: "pack_id, exam_date",
  study_sessions: "studied_at",
  card_progress: "pack_id, card_index, ease, review_count, next_review",
  deepdives: "pack_id, title, content, created_at",
  friends: "id, user_id, friend_id, status",
};

export type ExportTable = keyof Selects;

/** The order they appear in the file, and the order they're read. */
export const EXPORT_TABLES: readonly ExportTable[] = [
  "packs",
  "pack_members",
  "exam_dates",
  "study_sessions",
  "card_progress",
  "deepdives",
  "friends",
];

/**
 * The tables this app touches that a copy of an account deliberately leaves
 * out, and why. Every reason is load-bearing: the test that reads this map
 * checks that a table is named here or read above, so the only way to keep a
 * table out of the file is to say something about it.
 */
export const NOT_EXPORTED: Record<string, string> = {
  profiles: "The student's own row is the `account` block above — id, email, username, plan and language — read once by the screen rather than a second time here.",
  feedback:
    "db/feedback.sql grants insert to anyone and select to no one, so the student's own key reads their bug reports back as an empty list rather than as their words. Exporting it would add a table that is always empty and always looks complete, which is the failure this file exists to avoid; a copy of these has to come from the dashboard.",
  pack_invites:
    "A share link is a door, not a possession: it expires, and the pack screen makes a fresh one on demand. Handing over a live token in a file that gets emailed around is a way to lose a pack, not a way to keep one.",
  api_usage: "Metering. How many generations a plan has spent is our accounting, not the student's work.",
  anon_try_usage: "Metering, made by a signed-out visitor — how the demo was spent is our accounting, like api_usage.",
  funnel_events:
    "Analytics about the site, not work the student did. Its rows are which page loaded, in which order, and which advert the visit came from — our own measurement of whether this app is worth advertising, written mostly before the account existed and belonging to it only by accident of timing. There is nothing in it a student would recognise as theirs, and the rows that do carry their id are deleted with the account rather than handed back. See db/funnel-events.sql.",
};

export type AccountExport = {
  /** So a future importer can tell this file apart from any other JSON. */
  format: "stydra-account-export";
  version: 1;
  exportedAt: string;
  account: {
    id: string;
    email: string | null;
    username: string | null;
    plan: string | null;
    language: string | null;
  };
  /** Named here as well as in the result, so the file itself says what's short. */
  incomplete: string[];
  data: Record<ExportTable, unknown[]>;
};

export type ExportProfile = {
  username?: unknown;
  plan?: unknown;
  language?: unknown;
};

const str = (value: unknown): string | null => (typeof value === "string" ? value : null);

/**
 * How a table says a row is this student's.
 *
 * `user_id` for all but one of them. `friends` is the exception: a row about
 * you carries your id in `user_id` if you sent the request and `friend_id` if
 * you received it, so filtering on the first alone would hand over half a
 * friend list and call it whole — dropping every person who reached out first.
 *
 * That filter is not written here. `readFriendships` is the one place allowed
 * to build it, because the expression is *text* whose commas are syntax rather
 * than data, and it refuses an id that isn't a uuid instead of pasting it in;
 * tests/friendship.test.ts fails any `.or(` in the app built anywhere else. A
 * refusal comes back as `complete: false`, which is already how this loop says
 * a table did not arrive whole.
 */
function ownRows(db: SupabaseClient, table: ExportTable, userId: string) {
  // Built fresh per page rather than once — a PostgREST builder is a thenable
  // that runs a single time, which is why both readers take a factory.
  const build = () => db.from(table).select(EXPORT_SELECTS[table]);
  return table === "friends"
    ? readFriendships<unknown>(build, userId)
    : fetchAllRows<unknown>(() => build().eq("user_id", userId), "id");
}

/**
 * Build the file. Never throws: a client that rejects mid-read leaves that one
 * table empty and named in `missing`, because a student who asked for a copy of
 * their work should get the tables that did answer, not a stack trace.
 */
export async function buildAccountExport(
  db: SupabaseClient,
  user: { id: string; email?: string | null },
  profile: ExportProfile | null,
): Promise<{ bundle: AccountExport; missing: ExportTable[] }> {
  const data = {} as Record<ExportTable, unknown[]>;
  const missing: ExportTable[] = [];

  for (const table of EXPORT_TABLES) {
    try {
      // Every one of EXPORT_TABLES has an `id` primary key, so one order key
      // covers the loop. It is what makes the pages line up; see lib/paged.ts.
      const { rows, complete } = await ownRows(db, table, user.id);
      data[table] = rows;
      if (!complete) missing.push(table);
    } catch {
      data[table] = [];
      missing.push(table);
    }
  }

  return {
    bundle: {
      format: "stydra-account-export",
      version: 1,
      exportedAt: new Date().toISOString(),
      account: {
        id: user.id,
        email: str(user.email),
        username: str(profile?.username),
        plan: str(profile?.plan),
        language: str(profile?.language),
      },
      incomplete: [...missing],
      data,
    },
    missing,
  };
}
