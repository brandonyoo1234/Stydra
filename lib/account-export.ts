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
 * The interesting part is `missing`. Five reads go out, any of them can fail or
 * come back capped, and a file handed over as "everything" while quietly
 * missing a table is worse than an error — it's the copy someone keeps after
 * deleting the account. So a table that didn't come back whole is named, and
 * the screen says so rather than reporting success.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { fetchAllRows } from "./paged";

/** Only what a student would recognise as theirs. Metering counters aren't. */
type Selects = {
  packs: "id, title, created_at, study_guide, key_concepts, flashcards";
  exam_dates: "pack_id, exam_date";
  study_sessions: "studied_at";
  card_progress: "pack_id, card_index, ease, review_count, next_review";
  deepdives: "pack_id, title, content, created_at";
};

export const EXPORT_SELECTS: Selects = {
  packs: "id, title, created_at, study_guide, key_concepts, flashcards",
  exam_dates: "pack_id, exam_date",
  study_sessions: "studied_at",
  card_progress: "pack_id, card_index, ease, review_count, next_review",
  deepdives: "pack_id, title, content, created_at",
};

export type ExportTable = keyof Selects;

/** The order they appear in the file, and the order they're read. */
export const EXPORT_TABLES: readonly ExportTable[] = [
  "packs",
  "exam_dates",
  "study_sessions",
  "card_progress",
  "deepdives",
];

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
      const { rows, complete } = await fetchAllRows<unknown>(
        () => db.from(table).select(EXPORT_SELECTS[table]).eq("user_id", user.id), "id",
      );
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
