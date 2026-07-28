/**
 * Is this string a UUID?
 *
 * Every user id in this app ends up interpolated into a PostgREST filter — the
 * `or()` and `eq()` expressions are text, not bound parameters — so the shape
 * gets checked rather than trusted. Two things follow from that.
 *
 * A value that isn't a uuid is not a harmless miss. PostgREST hands it to
 * Postgres, which answers `22P02 invalid input syntax for type uuid`, and a
 * caller that only knows "the write failed" reports it as a database problem.
 * The Lemon Squeezy webhook did exactly that: a checkout whose custom user_id
 * was malformed logged the same line as a Supabase outage and returned a 500,
 * so the delivery was retried — with the same payload, against the same
 * column, to the same end — while the customer sat on the free plan.
 *
 * And where a value is interpolated rather than bound, its shape is the only
 * thing keeping a comma or a quote out of the expression around it.
 *
 * Case-insensitive: Postgres accepts either and stores lower. Version and
 * variant nibbles are deliberately not checked — Postgres doesn't check them
 * either, and this is here to agree with the database, not to be stricter than
 * it.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

/**
 * A value from a payload, made safe to put in a log line.
 *
 * Log lines are how somebody finds the purchase that didn't land, so the bad
 * value has to appear in one — but it arrived over the wire, and a newline in
 * it forges a second log entry while a few kilobytes of it buries the rest of
 * the request. Whitespace collapses and the tail is cut.
 */
export function forLog(value: unknown, max = 60): string {
  const flat = String(value).replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max)}…` : flat;
}
