/**
 * Whether the mail this app sends reaches an inbox, asked of the one party that
 * knows.
 *
 * The reminder cron counts `stats.sent` and writes `last_reminder_sent` when
 * Resend answers 2xx, and a 2xx means Resend *accepted* the message — nothing
 * about where it went next. On 2026-09-13, 5 of 7 mails from this domain
 * bounced at Gmail with `550-5.7.1 … very low reputation of the sending domain`,
 * DKIM, SPF and DMARC all passing, and nothing in the product could have said
 * so: the daily return loop for 25 of 36 pack-makers may be delivering nothing.
 * The production key is a Vercel "Sensitive" variable nobody can read and the
 * dashboard needs the owner's login, so the only way to see delivery is code
 * running in production that asks Resend.
 *
 * Resend's `GET /emails` lists the team's sent mail newest first, `limit` 1–100
 * per page, an `after` cursor that is the last id on the page, and a
 * `last_event` per email — the webhook event names without the `email.` prefix
 * (https://resend.com/docs/api-reference/emails/list-emails,
 * https://resend.com/docs/api-reference/pagination,
 * https://resend.com/docs/webhooks/event-types). A key made with
 * `sending_access` "can only send emails", and Resend answers it `401
 * restricted_api_key` (https://resend.com/docs/api-reference/errors); a key
 * that isn't one at all got `400 validation_error "API key is invalid"` when
 * this was tried on 2026-09-25. Either is why "unknown" is an answer here and
 * not an error.
 *
 * Counts only, ever. A recipient, a subject or an email id is never logged or
 * returned; the id is read for exactly one thing, the cursor to the next page.
 */
import { fetchWithDeadline } from "./fetch-deadline";

/** The window the verdict is about: a week of mail, newest first. */
export const WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/** At most this many pages of `PAGE_SIZE`, so one check is at most 500 emails. */
export const MAX_PAGES = 5;
export const PAGE_SIZE = 100;

/**
 * Between one page request and the next. Resend's rate limit is per team and
 * shared by every key (https://resend.com/docs/api-reference/rate-limit), so a
 * health check that bursts is a health check that can cost the cron a send.
 */
export const PAGE_GAP_MS = 600;

/**
 * One page's budget. Five of them and the four gaps come to 42.4s, inside the
 * route's `maxDuration` and the workflow's 60s curl.
 */
export const PAGE_DEADLINE_MS = 8_000;

/**
 * The outcomes that mean the mail did not reach an inbox. `bounced` is a
 * receiving server rejecting it, `failed` is Resend never sending it, and
 * `suppressed` is Resend refusing to try, because that address bounced or
 * complained before.
 *
 * Not `complained`: that mail *was* delivered, and a student marked it as spam.
 * It is the worse reputation signal, and it is logged beside the rest, but it
 * is not a delivery failure and counting it as one would make five emails and
 * one annoyed reader an alarm about bounces. Not `delivery_delayed` either: it
 * is a temporary deferral Resend is still retrying, it ends as `delivered` or
 * `bounced`, and at 15:37 it is mostly mail the 14:00 cron sent an hour ago.
 */
export const UNDELIVERED: ReadonlySet<string> = new Set(["bounced", "failed", "suppressed"]);

/** Below this many emails from one sender, a share is too noisy to alarm on. */
export const MIN_SAMPLE = 5;

/** Above this undelivered share, a sender is failing. 1 in 5 is not above it. */
export const MAX_UNDELIVERED_SHARE = 0.2;

export type SenderCounts = { total: number; undelivered: number; events: Record<string, number> };

/**
 * A week of mail by sender. `older` is how many of the emails read were outside
 * the window and left out.
 */
export type EmailSummary = { senders: Record<string, SenderCounts>; older: number };

/**
 * When Resend says an email was created, in ms, or null. The documented shape
 * is Postgres's (`2026-04-03 22:13:42.674981+00`), which `Date.parse` reads.
 */
export function emailTime(createdAt: unknown): number | null {
  if (typeof createdAt !== "string") return null;
  const t = Date.parse(createdAt);
  return Number.isFinite(t) ? t : null;
}

/**
 * The bare address of a sender, lowercased: `Stydra <reminders@stydra.xyz>` and
 * `reminders@stydra.xyz` are one group. A sender is one of our own verified
 * domains — never a recipient — which is why it is the one address that may be
 * logged. Anything that does not look like an address is "unknown" rather than
 * printed.
 */
function senderOf(from: unknown): string {
  if (typeof from !== "string") return "unknown";
  const addr = (from.match(/<([^>]*)>/)?.[1] ?? from).trim().toLowerCase();
  return /^[a-z0-9._+-]+@[a-z0-9.-]+$/.test(addr) ? addr : "unknown";
}

/** An event name as Resend spells them, or "other" for anything that isn't one. */
function eventOf(lastEvent: unknown): string {
  return typeof lastEvent === "string" && /^[a-z_]{1,32}$/.test(lastEvent) ? lastEvent : "other";
}

/**
 * Counts a list of Resend emails by sender and `last_event`, keeping only the
 * week before `nowMs`. Null when the list is not the documented shape — an email
 * with no readable `created_at` cannot be placed inside or outside the window,
 * and a guess would be a number nobody can trust.
 */
export function summarizeEmails(list: unknown, nowMs: number): EmailSummary | null {
  if (!Array.isArray(list)) return null;
  const senders: Record<string, SenderCounts> = {};
  let older = 0;
  for (const email of list) {
    if (!email || typeof email !== "object") return null;
    const e = email as { from?: unknown; created_at?: unknown; last_event?: unknown };
    const t = emailTime(e.created_at);
    if (t === null) return null;
    if (nowMs - t > WINDOW_MS) {
      older++;
      continue;
    }
    const from = senderOf(e.from);
    const event = eventOf(e.last_event);
    const g = (senders[from] ??= { total: 0, undelivered: 0, events: {} });
    g.total++;
    if (UNDELIVERED.has(event)) g.undelivered++;
    g.events[event] = (g.events[event] ?? 0) + 1;
  }
  return { senders, older };
}

/**
 * The public answer. False when any sender with at least `MIN_SAMPLE` emails
 * had more than `MAX_UNDELIVERED_SHARE` of them go undelivered; true otherwise,
 * a week with no mail at all included; null when there was nothing to judge.
 */
export function emailVerdict(summary: EmailSummary | null): boolean | null {
  if (!summary) return null;
  for (const g of Object.values(summary.senders)) {
    if (g.total >= MIN_SAMPLE && g.undelivered / g.total > MAX_UNDELIVERED_SHARE) return false;
  }
  return true;
}

/** The order events are logged in: the good news, the in-between, the bad. */
const EVENT_ORDER = [
  "delivered", "opened", "clicked", "sent", "queued", "scheduled",
  "delivery_delayed", "complained", "bounced", "failed", "suppressed",
];

/** One line per sender, counts only. */
export function senderLine(from: string, g: SenderCounts): string {
  const known = EVENT_ORDER.filter((e) => g.events[e]);
  const rest = Object.keys(g.events).filter((e) => !EVENT_ORDER.includes(e)).sort();
  const share = g.total ? Math.round((g.undelivered / g.total) * 100) : 0;
  const events = [...known, ...rest].map((e) => `${e}=${g.events[e]}`).join(" ");
  return `[health/email] 7d from=${from} total=${g.total} undelivered=${g.undelivered} share=${share}% ${events}`;
}

/**
 * A Resend error body, safe to log: any address or id taken out first, then cut
 * to 200 characters. Resend's errors name neither, but a body is whatever the
 * other end sent, and "never log a recipient" can't depend on that. An id is
 * any run of 16 or more hex digits and dashes — an email's uuid, and whatever
 * other id shape the body might carry — which is deliberately broader than
 * lib/uuid.ts: that one decides what may reach a query, this one what may not
 * reach a log, and a miss here costs more than a redacted word.
 */
export function loggableBody(text: string): string {
  return text
    .replace(/[^\s"'<>(),;:]+@[^\s"'<>(),;:]+/g, "<address>")
    .replace(/\b[0-9a-f][0-9a-f-]{14,}[0-9a-f]\b/gi, "<id>")
    .slice(0, 200);
}

type Get = (url: string, init: RequestInit) => Promise<Response>;

export type HealthDeps = {
  /** The Resend key, or undefined when the deployment has none. */
  key: string | undefined;
  nowMs: number;
  get?: Get;
  sleep?: (ms: number) => Promise<void>;
  log?: (line: string) => void;
};

const defaultGet: Get = (url, init) => fetchWithDeadline(url, init, { ms: PAGE_DEADLINE_MS });
const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Pages through the last week of sent mail and answers true, false or null,
 * logging the counts behind it. Never throws: anything that goes wrong is
 * "unknown", which the workflow reports as a warning and not as bouncing mail.
 */
export async function checkEmailHealth(deps: HealthDeps): Promise<boolean | null> {
  const { key, nowMs } = deps;
  const get = deps.get ?? defaultGet;
  const sleep = deps.sleep ?? defaultSleep;
  const log = deps.log ?? ((line: string) => console.log(line));
  let page = 0;
  try {
    if (!key) {
      log("[health/email] unknown: RESEND_API_KEY is not set");
      return null;
    }
    const emails: unknown[] = [];
    let cursor: string | null = null;
    let complete = false;
    while (page < MAX_PAGES) {
      if (page > 0) await sleep(PAGE_GAP_MS);
      page++;
      const url = `https://api.resend.com/emails?limit=${PAGE_SIZE}${cursor ? `&after=${encodeURIComponent(cursor)}` : ""}`;
      const res = await get(url, { headers: { Authorization: `Bearer ${key}` } });
      const text = await res.text();
      if (!res.ok) {
        log(`[health/email] unknown: resend answered ${res.status} on page ${page}: ${loggableBody(text)}`);
        return null;
      }
      let body: { data?: unknown; has_more?: unknown };
      try {
        body = JSON.parse(text);
      } catch {
        log(`[health/email] unknown: resend answered ${res.status} on page ${page} with a body that is not JSON (${text.length} chars)`);
        return null;
      }
      const data = body?.data;
      if (!Array.isArray(data)) {
        log(`[health/email] unknown: resend answered ${res.status} on page ${page} with no list in it`);
        return null;
      }
      emails.push(...data);
      // Newest first, so one email past the window means every later page is
      // too. A missing `created_at` is left to summarizeEmails, which refuses
      // the whole list over it.
      const reachedCutoff = data.some((e) => {
        const t = emailTime((e as { created_at?: unknown } | null)?.created_at);
        return t !== null && nowMs - t > WINDOW_MS;
      });
      if (reachedCutoff || body.has_more !== true || data.length === 0) {
        complete = true;
        break;
      }
      const last = data[data.length - 1] as { id?: unknown } | null;
      if (typeof last?.id !== "string") break;
      cursor = last.id;
    }

    const summary = summarizeEmails(emails, nowMs);
    if (!summary) {
      log(`[health/email] unknown: ${emails.length} emails read in ${page} pages, not all of them in the documented shape`);
      return null;
    }
    const ok = emailVerdict(summary);
    const senders = Object.keys(summary.senders).sort();
    for (const from of senders) log(senderLine(from, summary.senders[from]));
    log(`[health/email] 7d pages=${page} window=${complete ? "complete" : "partial"} senders=${senders.length} older=${summary.older} ok=${ok}`);
    return ok;
  } catch (e) {
    // The name and not the message: a network error's message can carry the
    // URL it was fetching, and the URL carries the cursor, which is an email id.
    log(`[health/email] unknown: ${(e as Error)?.name || "error"} on page ${page}`);
    return null;
  }
}
