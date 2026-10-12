/**
 * `npm run ai-spend` — what the usage ledger says spent the AI credit.
 *
 *   npm run ai-spend              the last 30 days
 *   npm run ai-spend -- --days 7  the last 7
 *
 * It reads two tables and prints a report: calls and estimated dollars by day
 * and by route, the ten accounts that cost the most, and any day whose paid
 * calls stop dead. The pricing and the reasoning are in lib/ai-spend.ts.
 *
 * It only reads. There is no write of any kind in this file or in the one it
 * prints from, and tests/ai-spend.test.ts fails if one is added. It prints user
 * ids, never an email, and never a key or any other setting: the credentials
 * are read by `adminClient`, which names a missing variable and never shows
 * one.
 *
 * `.env.local` on the owner's machine points at production, so this is the
 * owner's command. It needs the same two Supabase settings the app does.
 */
import { existsSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formatReport, summarise, type AnonRow, type UsageRow } from "../lib/ai-spend";
import { fetchAllRows, type PagedQuery } from "../lib/paged";
import { adminClient } from "../lib/supabase-admin";

export const DEFAULT_DAYS = 30;
const MAX_DAYS = 366;
const DAY_MS = 86_400_000;

/** `--days 7` or `--days=7`. Anything else that is not a whole day count is an error. */
export function daysFrom(argv: readonly string[]): number {
  const at = argv.findIndex((a) => a === "--days" || a.startsWith("--days="));
  if (at < 0) return DEFAULT_DAYS;
  const raw = argv[at].includes("=") ? argv[at].split("=")[1] : argv[at + 1];
  const days = Number(raw);
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) {
    throw new Error(`--days takes a whole number from 1 to ${MAX_DAYS}, not "${raw ?? ""}".`);
  }
  return days;
}

export type Ledger = { rows: UsageRow[]; anonRows: AnonRow[]; complete: boolean };

/**
 * Every row of both ledgers since `sinceIso`, a page at a time.
 *
 * Paged because PostgREST stops at a thousand rows and says nothing, and a
 * report on the first thousand calls of a month would name the wrong account
 * with a straight face. Ordered by `id`, the one column that cannot tie.
 * `complete` is false when a page failed; the caller says so rather than
 * print a prefix as the whole.
 */
export async function readLedger(db: SupabaseClient, sinceIso: string): Promise<Ledger> {
  const usage = await fetchAllRows<UsageRow>(
    () =>
      db
        .from("api_usage")
        .select("user_id, route, created_at")
        .gte("created_at", sinceIso) as unknown as PagedQuery<UsageRow>,
    "id",
  );
  const anon = await fetchAllRows<AnonRow>(
    () =>
      db
        .from("anon_try_usage")
        .select("created_at")
        .gte("created_at", sinceIso) as unknown as PagedQuery<AnonRow>,
    "id",
  );
  for (const [table, read] of [["api_usage", usage], ["anon_try_usage", anon]] as const) {
    if (read.error) console.error(`[ai-spend] reading ${table} failed:`, messageOf(read.error));
  }
  return { rows: usage.rows, anonRows: anon.rows, complete: usage.complete && anon.complete };
}

/** The database's own sentence about a failed read, and nothing else off the error. */
function messageOf(error: unknown): string {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === "string" ? message : "no message";
}

async function main(): Promise<void> {
  const days = daysFrom(process.argv.slice(2));
  // tsx does not read Next's env files. Node does, when asked.
  if (existsSync(".env.local")) process.loadEnvFile(".env.local");

  const db = adminClient("ai-spend");
  if (!db) {
    throw new Error("No Supabase service credentials. Run this from the project folder, beside .env.local.");
  }

  const now = new Date();
  const ledger = await readLedger(db, new Date(now.getTime() - days * DAY_MS).toISOString());
  console.log(formatReport(summarise(ledger.rows, ledger.anonRows, { days, now })));
  if (!ledger.complete) {
    console.log(
      "\nINCOMPLETE: a page of the ledger could not be read, so every figure above " +
        "is a floor. Run it again.",
    );
    process.exitCode = 1;
  }
}

// Only when run, not when a test imports the two functions above.
if (/scripts[\\/]ai-spend\.ts$/.test(process.argv[1] ?? "")) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
