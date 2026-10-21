/**
 * What the usage ledger says the AI credit was spent on.
 *
 * The provider's token counts go to the console (`logAnthropicUsage`), and the
 * host keeps those about an hour. What lasts is `api_usage`: one row per call
 * that reached the provider. A call the provider refused is refunded (the row
 * is deleted) and one that was billed and delivered nothing is kept as
 * `<route>:void`, so the ledger is the calls that cost money and no others.
 * `anon_try_usage` is the same for the signed-out demo.
 *
 * A row carries no token count, so a row cannot be priced exactly. Each route
 * gets two prices instead: `low`, one ordinary English call, and `high`, one
 * call with every field the caller chooses at the cap the route enforces. The
 * true cost of a row lies between them, and a hundred rows from one account
 * lie between a hundred of each. That is enough to tell a student from a
 * script, which is the question this file exists to answer.
 *
 * Nothing in here reads or writes anything: rows in, a summary out, and the
 * summary as text. `scripts/ai-spend.ts` does the reading.
 */
import { outputTokens } from "@/lib/i18n/content-language";
import {
  MAX_CARD_TEXT_CHARS,
  MAX_MESSAGE_CHARS,
  MAX_NOTES_CHARS,
  MAX_PACK_TEXT_CHARS,
  MAX_TOPICS_CHARS,
  MAX_TUTOR_CONTEXT_CHARS,
} from "@/lib/input-limits";
import { TRY_MAX_CHARS } from "@/lib/demo-limits";
import { VOID_SUFFIX, type RouteName } from "@/lib/rate-limit";

/** Dollars per million tokens. Haiku 4.5 is every route but the two below. */
const HAIKU = { in: 1, out: 5 };
/** Sonnet 4.6: /api/generate and the demo. */
const SONNET = { in: 3, out: 15 };

/** English characters per token, the figure lib/rate-limit.ts measured. */
export const CHARS_PER_TOKEN = 3.67;

/** One call: `chars` of caller text plus `prompt` tokens of ours in, `out` tokens back. */
function usd(model: { in: number; out: number }, chars: number, out: number, prompt = 500): number {
  return ((chars / CHARS_PER_TOKEN + prompt) * model.in + out * model.out) / 1_000_000;
}

/** Tokens in, tokens out, for the calls whose input is a picture rather than text. */
function usdTokens(model: { in: number; out: number }, tokensIn: number, out: number): number {
  return (tokensIn * model.in + out * model.out) / 1_000_000;
}

/** The English output budget a route asks for. */
const en = (budget: number) => outputTokens(budget, "en");

export type Price = {
  /** One ordinary English call. An estimate: no row records its tokens. */
  low: number;
  /** One English call with every caller-chosen field at the route's cap. */
  high: number;
};

/**
 * What one ledger row costs, by route.
 *
 * `high` is arithmetic on the caps the routes enforce. `low` is the same
 * arithmetic on an ordinary request, and the ordinary request is a judgement
 * (a few pages of notes, a short answer), not a measurement.
 *
 * Both are English. A pack written in another language is allowed more output
 * tokens (`outputTokens`), up to 3.9 times as many in Sinhala, so an account
 * studying in a dense script can cost more than `high` says; `formatReport`
 * says so under the table.
 */
export const ROUTE_COST: Record<RouteName, Price> = {
  // Sonnet. High: MAX_NOTES_CHARS of notes + a 2k-token prompt in, 8000 out,
  // the $0.191 worked out beside LIMITS.generate. Low: 12k characters, 3500 out.
  generate: {
    low: usd(SONNET, 12_000, 3_500, 2_000),
    high: usd(SONNET, MAX_NOTES_CHARS, en(8_000), 2_000),
  },
  // Haiku vision, one row per scan. High: a PDF at the size cap read as images,
  // taken as 100k tokens in, and the 8000 out lib/vision-extract.ts allows.
  // Low: five pages, about 1600 tokens a page in and 500 out.
  extract: {
    low: usdTokens(HAIKU, 5 * 1_600, 2_500),
    high: usdTokens(HAIKU, 100_000, 8_000),
  },
  // Haiku. High: MAX_PACK_TEXT_CHARS of pack in, 2000 out. Low: 6k, 1200.
  podcast: {
    low: usd(HAIKU, 6_000, 1_200),
    high: usd(HAIKU, MAX_PACK_TEXT_CHARS, en(2_000)),
  },
  // Haiku vision, two calls a row (hint and solution) on one photo of about
  // 1600 tokens. High: 1000 + 2000 out. Low: 150 + 600.
  solve: {
    low: usdTokens(HAIKU, 2 * (1_600 + 500), 750),
    high: usdTokens(HAIKU, 2 * (1_600 + 500), en(1_000) + en(2_000)),
  },
  // Haiku. High: MAX_TOPICS_CHARS of topics in, 2000 out. Low: 300, 1200.
  deepdive: {
    low: usd(HAIKU, 300, 1_200),
    high: usd(HAIKU, MAX_TOPICS_CHARS, en(2_000)),
  },
  // Haiku. High: MAX_PACK_TEXT_CHARS of pack in, 3000 out. Low: 6k, 1500.
  quiz: {
    low: usd(HAIKU, 6_000, 1_500),
    high: usd(HAIKU, MAX_PACK_TEXT_CHARS, en(3_000)),
  },
  // Haiku. High: the pack plus a question, the right answer and the wrong one
  // at MAX_CARD_TEXT_CHARS each, 200 out. Low: 6k, 120.
  "quiz-explain": {
    low: usd(HAIKU, 6_000, 120),
    high: usd(HAIKU, MAX_PACK_TEXT_CHARS + 3 * MAX_CARD_TEXT_CHARS, en(200)),
  },
  // Haiku. High: MAX_PACK_TEXT_CHARS of pack in, 1200 out. Low: 6k, 700.
  "study-plan": {
    low: usd(HAIKU, 6_000, 700),
    high: usd(HAIKU, MAX_PACK_TEXT_CHARS, en(1_200)),
  },
  // Haiku. High: packs and history at MAX_TUTOR_CONTEXT_CHARS each plus a
  // MAX_MESSAGE_CHARS question and a 1500-token prompt in, 1000 out. This is
  // the dearest Haiku row by far. Low: 8k of context, 300 out.
  chat: {
    low: usd(HAIKU, 8_000, 300, 1_500),
    high: usd(HAIKU, 2 * MAX_TUTOR_CONTEXT_CHARS + MAX_MESSAGE_CHARS, en(1_000), 1_500),
  },
  // Haiku. High: a typed answer at MAX_MESSAGE_CHARS and both card faces at
  // MAX_CARD_TEXT_CHARS in, 250 out. Low: 600 characters, 120 out.
  grade: {
    low: usd(HAIKU, 600, 120),
    high: usd(HAIKU, MAX_MESSAGE_CHARS + 2 * MAX_CARD_TEXT_CHARS, en(250)),
  },
  // No model call: a .docx/.pptx is unzipped on our own server.
  doc: { low: 0, high: 0 },
  // No model call: the transcript comes from a third party, not Anthropic.
  youtube: { low: 0, high: 0 },
  // No model call: a one-time sign-in link.
  handoff: { low: 0, high: 0 },
};

/** The name the demo's rows are reported under. `anon_try_usage` has no route. */
export const DEMO_ROUTE = "try (demo)";

/**
 * One `anon_try_usage` row: a small Sonnet generate. High: TRY_MAX_CHARS of
 * notes and a 1500-token prompt in, and the 3000 tokens out the route caps
 * every language at. Low: the cent app/api/try/route.ts measured for an
 * ordinary English demo. A demo photo read is on this table too and is Haiku,
 * so this price overstates it.
 */
export const DEMO_COST: Price = {
  low: 0.01,
  high: usd(SONNET, TRY_MAX_CHARS, 3_000, 1_500),
};

/**
 * The price of a ledger row, or null for a route this file has never heard of.
 *
 * A `:void` row is priced as its route. Voided means billed and not delivered:
 * the tokens went out, which is the only thing a price is about. Pricing it at
 * nothing would hide exactly the loop the void exists to keep on the meter.
 */
export function priceOf(route: string): Price | null {
  if (route === DEMO_ROUTE) return DEMO_COST;
  const base = route.endsWith(VOID_SUFFIX) ? route.slice(0, -VOID_SUFFIX.length) : route;
  return Object.hasOwn(ROUTE_COST, base) ? ROUTE_COST[base as RouteName] : null;
}

export type UsageRow = { user_id: string | null; route: string; created_at: string };
export type AnonRow = { created_at: string };

export type RouteLine = { route: string; calls: number; low: number; high: number };
export type DayLine = { day: string; calls: number; low: number; high: number; routes: RouteLine[] };
export type UserLine = {
  user_id: string;
  calls: number;
  low: number;
  high: number;
  first: string;
  last: string;
  routes: RouteLine[];
};
export type AbruptStop = {
  day: string;
  /** The last priced call before the silence. */
  last: string;
  /** The next priced call after it, or null when there has been none. */
  next: string | null;
  quietHours: number;
  lastHour: RouteLine[];
};

export type Summary = {
  days: number;
  since: string;
  until: string;
  total: { calls: number; low: number; high: number };
  byDay: DayLine[];
  byRoute: RouteLine[];
  topUsers: UserLine[];
  abruptStops: AbruptStop[];
  /** Rows whose route has no price, by route. Counted as calls, priced at $0. */
  unpriced: RouteLine[];
  /** `board` rows in the window: a drawn board, not a call, costing nothing of its own. */
  boards: number;
};

/**
 * The route a drawn whiteboard is logged under (lib/rate-limit.ts's `logBoard`).
 * It rides on the chat or solve call that wrote it, so it is no call and no spend.
 */
export const BOARD_ROUTE = "board";

/** How many accounts the report names. */
export const TOP_USERS = 10;
/** A day "stops abruptly" when this many priced calls land in its last hour … */
export const ABRUPT_MIN_CALLS = 5;
/** … and no priced call follows for this long. */
export const ABRUPT_QUIET_HOURS = 6;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

type Tally = Map<string, RouteLine>;

function add(tally: Tally, route: string, price: Price | null): void {
  const line = tally.get(route) ?? { route, calls: 0, low: 0, high: 0 };
  line.calls += 1;
  line.low += price?.low ?? 0;
  line.high += price?.high ?? 0;
  tally.set(route, line);
}

/** Dearest first; a tie goes to the busier line, then to the name. */
function ranked<T extends { calls: number; high: number }>(lines: T[], name: (l: T) => string): T[] {
  return lines.sort(
    (a, b) => b.high - a.high || b.calls - a.calls || name(a).localeCompare(name(b)),
  );
}

const lines = (tally: Tally): RouteLine[] => ranked([...tally.values()], (l) => l.route);

function sum(routes: RouteLine[]): { calls: number; low: number; high: number } {
  return routes.reduce(
    (t, r) => ({ calls: t.calls + r.calls, low: t.low + r.low, high: t.high + r.high }),
    { calls: 0, low: 0, high: 0 },
  );
}

/**
 * Summarise the two ledgers over the last `days` days.
 *
 * Days are UTC, the way `created_at` is stored. Rows older than the window, and
 * rows whose time cannot be read, are left out rather than guessed at.
 *
 * @param now the end of the window; the clock, unless a test says otherwise.
 */
export function summarise(
  rows: readonly UsageRow[],
  anonRows: readonly AnonRow[],
  opts: { days: number; now?: Date },
): Summary {
  const until = (opts.now ?? new Date()).getTime();
  const since = until - opts.days * DAY_MS;

  type Event = { at: number; iso: string; user: string | null; route: string; price: Price | null };
  const events: Event[] = [];
  let boards = 0;
  const take = (iso: string, user: string | null, route: string) => {
    const at = Date.parse(iso);
    if (!Number.isFinite(at) || at < since || at > until) return;
    if (route === BOARD_ROUTE) {
      boards += 1;
      return;
    }
    events.push({ at, iso: new Date(at).toISOString(), user, route, price: priceOf(route) });
  };
  for (const r of rows) take(r.created_at, r.user_id, r.route);
  for (const r of anonRows) take(r.created_at, null, DEMO_ROUTE);
  events.sort((a, b) => a.at - b.at);

  const byRoute: Tally = new Map();
  const unpriced: Tally = new Map();
  const days = new Map<string, Tally>();
  const users = new Map<string, { tally: Tally; first: string; last: string }>();

  for (const e of events) {
    add(byRoute, e.route, e.price);
    if (!e.price) add(unpriced, e.route, null);

    const day = e.iso.slice(0, 10);
    if (!days.has(day)) days.set(day, new Map());
    add(days.get(day)!, e.route, e.price);

    if (e.user) {
      const u = users.get(e.user) ?? { tally: new Map(), first: e.iso, last: e.iso };
      add(u.tally, e.route, e.price);
      u.last = e.iso;
      users.set(e.user, u);
    }
  }

  const byDay: DayLine[] = [...days.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, tally]) => {
      const routes = lines(tally);
      return { day, ...sum(routes), routes };
    });

  const topUsers = ranked(
    [...users.entries()].map(([user_id, u]): UserLine => {
      const routes = lines(u.tally);
      return { user_id, ...sum(routes), first: u.first, last: u.last, routes };
    }),
    (u) => u.user_id,
  ).slice(0, TOP_USERS);

  // A burst and then nothing. When the credit runs out every later call is
  // refused by the provider and refunded, so its row is deleted: traffic goes
  // on and the ledger goes quiet. Only priced rows are looked at, because a
  // .docx upload or a sign-in link keeps writing rows with no credit at all.
  const priced = events.filter((e) => e.price && e.price.high > 0);
  const abruptStops: AbruptStop[] = [];
  for (let i = 0; i < priced.length; i++) {
    const here = priced[i];
    const after = priced[i + 1];
    const quietMs = (after ? after.at : until) - here.at;
    if (quietMs < ABRUPT_QUIET_HOURS * HOUR_MS) continue;
    const tally: Tally = new Map();
    for (let j = i; j >= 0 && here.at - priced[j].at <= HOUR_MS; j--) {
      add(tally, priced[j].route, priced[j].price);
    }
    const lastHour = lines(tally);
    if (sum(lastHour).calls < ABRUPT_MIN_CALLS) continue;
    abruptStops.push({
      day: here.iso.slice(0, 10),
      last: here.iso,
      next: after ? after.iso : null,
      quietHours: quietMs / HOUR_MS,
      lastHour,
    });
  }

  const routes = lines(byRoute);
  return {
    days: opts.days,
    since: new Date(since).toISOString(),
    until: new Date(until).toISOString(),
    total: sum(routes),
    byDay,
    byRoute: routes,
    topUsers,
    abruptStops,
    unpriced: lines(unpriced),
    boards,
  };
}

const money = (n: number) => `$${n.toFixed(2)}`;
const range = (l: { low: number; high: number }) => `${money(l.low)} to ${money(l.high)}`;
const when = (iso: string) => `${iso.slice(0, 16).replace("T", " ")} UTC`;
const routeLine = (r: RouteLine) =>
  `    ${r.route.padEnd(18)} ${String(r.calls).padStart(6)} calls  ${range(r)}`;

/**
 * The summary as plain text for a terminal.
 *
 * It prints user ids and nothing else about anybody: no email, no notes, no
 * address. And it says what the ledger cannot see, because a report that looks
 * complete and is not would send the owner after the wrong account.
 */
export function formatReport(s: Summary): string {
  const out: string[] = [];
  out.push(`AI spend, last ${s.days} days (${when(s.since)} to ${when(s.until)})`);
  out.push(
    `Estimated from the usage ledger: ${s.total.calls} calls, ${range(s.total)}.`,
    "The first figure prices every call as an ordinary one, the second prices",
    "every call at the caps the route enforces. No row records its tokens.",
    `Boards drawn: ${s.boards} (each rides on its chat or solve call: not a call, no cost).`,
    "",
  );

  out.push("BY ROUTE");
  if (s.byRoute.length === 0) out.push("    no rows in this window");
  for (const r of s.byRoute) out.push(routeLine(r));
  out.push("");

  out.push("BY DAY (UTC)");
  for (const d of s.byDay) {
    out.push(`  ${d.day}  ${String(d.calls).padStart(6)} calls  ${range(d)}`);
    for (const r of d.routes) out.push(routeLine(r));
  }
  out.push("");

  out.push(`TOP ${TOP_USERS} ACCOUNTS by the at-the-caps figure`);
  if (s.topUsers.length === 0) out.push("    no signed-in calls in this window");
  s.topUsers.forEach((u, i) => {
    out.push(`  ${String(i + 1).padStart(2)}. ${u.user_id}  ${u.calls} calls  ${range(u)}`);
    out.push(`      first ${when(u.first)}, last ${when(u.last)}`);
    for (const r of u.routes) out.push(routeLine(r));
  });
  out.push("");

  out.push(
    `DAYS THAT STOP ABRUPTLY (${ABRUPT_MIN_CALLS} or more paid calls in an hour, ` +
      `then none for ${ABRUPT_QUIET_HOURS} hours)`,
  );
  if (s.abruptStops.length === 0) out.push("    none");
  for (const a of s.abruptStops) {
    const then = a.next ? `next paid call ${when(a.next)}` : "no paid call since";
    out.push(`  ${a.day}  last paid call ${when(a.last)}, ${then} (${a.quietHours.toFixed(1)} h quiet)`);
    out.push("    its last hour:");
    for (const r of a.lastHour) out.push(routeLine(r));
  }
  out.push(
    "    A refused call is refunded and leaves no row, so a ledger that goes",
    "    quiet after a burst is what an empty balance looks like from here. A",
    "    student closing the laptop after a long session looks the same, so read",
    "    the last hour: one account on one route is a person or a loop.",
    "",
  );

  if (s.unpriced.length > 0) {
    out.push("ROUTES WITH NO PRICE (counted, priced at $0; add them to lib/ai-spend.ts)");
    for (const r of s.unpriced) out.push(routeLine(r));
    out.push("");
  }

  const sinhala = outputTokens(8_000, "si") / outputTokens(8_000, "en");
  out.push(
    "WHAT THIS CANNOT SEE",
    "  - Calls made with the same Anthropic key from a laptop: experiments, evals",
    "    and scripts write no row. If the Anthropic console shows more spend than",
    "    the second figure above, the difference is that, not a student.",
    "  - Tokens. Both figures are per-call prices for English. A pack written in",
    `    another language may run up to ${sinhala.toFixed(1)} times the output (Sinhala), so an`,
    "    account studying in a dense script can cost more than its second figure.",
    "  - Who an account is. These are user ids; look one up in Supabase under",
    "    Authentication, Users.",
    `  - ${DEMO_ROUTE} is the signed-out demo and belongs to no account. A demo`,
    "    photo read is on the same table and is priced here as a demo pack.",
  );
  return out.join("\n");
}
