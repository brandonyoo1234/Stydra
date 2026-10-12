/**
 * The child half of the best-streak timezone cases in tests/streak.test.ts.
 *
 * A zone is a property of the process, so the question "is a 23-hour day still
 * one day" can only be asked by a process born in a zone that has one. Prints
 * the zone it really started in beside the answer, because a zone name the
 * runtime does not know falls back to UTC without a word.
 *
 * argv: the day keys.
 */
import { bestStreakFromDays } from "../lib/dates";

process.stdout.write(JSON.stringify({
  zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  best: bestStreakFromDays(process.argv.slice(2)),
}));
