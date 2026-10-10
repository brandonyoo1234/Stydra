import type { SupabaseClient } from "@supabase/supabase-js";
import { sendNotification, WebPushError } from "web-push";

import { loadDictionary, translate } from "@/lib/i18n";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/lib/i18n/config";
import { vapidKeys } from "@/lib/push-keys";
import {
  notePushSent,
  pushSentDayFrom,
  pushStepFrom,
  removeSub,
  subsFrom,
  MAX_PUSH_STEP,
  type PushSub,
} from "@/lib/push-store";
import { buildSubject, dueCampaign, fiveMinutesClearsIt, hasStreak, noPackSubject, reminderUrl } from "@/lib/reminders";
import { prefsVerdict, studiedTodayOn, type ReminderProfile } from "@/lib/reminder-queue";
import { getDaysUntilExam } from "@/lib/spaced-repetition";
import { dayKey, streakFromDays } from "@/lib/dates";

/**
 * The send half of web push: who gets a notification tonight, and what it says.
 *
 * Three messages, and they are the three the product already knows how to
 * write — cards due today, a streak about to break, and the day 1/3/7 nudge to
 * an account that signed up and never built a pack. Nothing here reads the
 * database for an audience: the cron has already fetched every map this needs
 * for the email half, and a second set of queries for the same people would
 * double the cost of the only scheduled job the app has.
 *
 * **This pass cannot change who gets an email**, and that is a structural
 * claim, not a careful one. It runs after the email loop has finished, it is
 * handed read-only copies of that loop's maps, and the only thing it writes is
 * `app_metadata` — never `profiles.last_reminder_sent`, which is the mark
 * every email decision is made from. A push that fails, a push that succeeds
 * and a push that was never attempted all leave tomorrow's email queue
 * identical.
 *
 * It is also not gated on `RESEND_API_KEY`. The cron's `dryRun` means "no mail
 * key, so don't send mail"; push has its own key pair and its own delivery,
 * and the whole reason this channel exists is that the mail domain's
 * reputation is spent. A deployment with email switched off entirely is
 * exactly the one where push must still run.
 */

/** Twelve hours. A reminder that arrives the next morning is noise, not a nudge. */
const TTL_SECONDS = 12 * 60 * 60;

/** Per-request socket timeout. One slow push service must not eat the run's budget. */
const TIMEOUT_MS = 5_000;

/** The days after signup an account with no pack hears from us, by step. */
export const NOPACK_DAYS = [1, 3, 7] as const;

export type PushKind = "due" | "streak" | "nopack";

export type PushDecision = {
  due: number;
  streak: number;
  studiedToday: boolean;
  holdsPack: boolean;
  /** False when the pack read was short — then nobody is told they have no pack. */
  holdersKnown: boolean;
  /** Whole days between signup and today, or null when we can't tell. */
  daysSinceSignup: number | null;
  /** How many 1/3/7 nudges this account has already had. */
  step: number;
};

/**
 * Which of the three messages this student is owed tonight, if any.
 *
 * Pure, and ordered by strength of reason. Cards due beats everything: it is
 * the only one of the three that is about work actually waiting. A streak at
 * risk is second — real, but it is a nudge about a number rather than about
 * cards. The no-pack nudge is last and is the only one that can reach somebody
 * who has never used the product, which is why it needs the account to hold no
 * pack *and* the read that says so to have been complete.
 */
export function pushKindFor(d: PushDecision): PushKind | null {
  if (d.due > 0) return "due";
  // "At risk" is the whole condition: a streak they have already protected
  // today is not at risk, and telling them it is would be a lie they can check.
  if (hasStreak(d.streak) && !d.studiedToday) return "streak";
  if (!d.holdersKnown || d.holdsPack) return null;
  if (d.daysSinceSignup === null) return null;
  return nopackStepDue(d.step, d.daysSinceSignup) ? "nopack" : null;
}

/**
 * Whether the next 1/3/7 nudge is due.
 *
 * The step is stored, not computed from the date, so a run that is missed —
 * the cron did not fire, the account had no subscription yet — does not skip a
 * message: the day-3 nudge is simply the second one this account gets, sent
 * the next night it qualifies. Three ever, then silence for good.
 */
export function nopackStepDue(step: number, daysSinceSignup: number): boolean {
  if (step >= MAX_PUSH_STEP || step < 0) return false;
  return daysSinceSignup >= NOPACK_DAYS[step];
}

/** Whole days from signup to today, or null when the timestamp is unusable. */
export function daysSinceSignup(createdAt: string | null | undefined, now: Date): number | null {
  const day = dayKey(createdAt);
  if (!day) return null;
  // `getDaysUntilExam` is days-until, from local midnight to local midnight —
  // the same arithmetic in the other direction, already tested, already the
  // one the exam countdown in this cron uses.
  const until = getDaysUntilExam(day, now);
  // Negating zero gives `-0`, which is a real and different value in
  // JavaScript: `Object.is(-0, 0)` is false, and so is a strict-equal
  // assertion on it. Nobody counting days should have to know that.
  return until === 0 ? 0 : -until;
}

export type PushNotification = { title: string; body: string; url: string; tag: string };

/**
 * Push copy, in the student's language.
 *
 * Same namespace and same loader as `copyFor` in lib/reminders.ts — these
 * sentences sit in the dictionary beside the reminder subjects they go out
 * with — but spelled out here instead of borrowed, because tests/i18n-vars
 * reads a file's namespace off the line that writes it. A `t` imported from
 * another module is a `t` whose keys that scan resolves to nothing, and what
 * it would stop resolving is whether `{streak}` gets filled. A lock-screen
 * title reading "Your {streak}-day streak ends tonight" is the failure.
 *
 * `loadDictionary` first for the reason it is first over there: `translate`
 * falls back to English per key rather than throwing, so a missing load is a
 * perfectly ordinary English notification and no error anywhere.
 */
async function pushCopy(locale: Locale): Promise<(key: string, vars?: Record<string, string | number>) => string> {
  await loadDictionary(locale);
  return (key, vars) => translate(locale, `email.${key}`, vars);
}

/**
 * The notification text, in the student's own language.
 *
 * The titles are the subject lines the email half already writes, because they
 * are the same message — `buildSubject` picks the streak, exam or plain-due
 * sentence, and a push that said something different would be a second voice
 * for no reason. What is new is the body: an email body is a paragraph, a push
 * body is one line under the title on a lock screen.
 *
 * The link is the email's link too, `locale` and all: `reminderUrl` puts the
 * language on it as `?lang=` for everyone but English, so a Sinhala
 * notification opens a Sinhala page in a browser with nothing stored.
 */
export async function pushNotificationFor(
  kind: PushKind,
  ctx: { locale: Locale; due: number; streak: number; username?: string | null; examDays?: number | null; studiedToday?: boolean },
): Promise<PushNotification> {
  const t = await pushCopy(ctx.locale);
  if (kind === "due") {
    const campaign = dueCampaign({ due: ctx.due, streak: ctx.streak, locale: ctx.locale, examDays: ctx.examDays });
    return {
      title: await buildSubject({
        due: ctx.due,
        streak: ctx.streak,
        username: ctx.username,
        locale: ctx.locale,
        examDays: ctx.examDays,
        // So the title is not a streak warning to a streak already kept today.
        studiedToday: ctx.studiedToday,
      }),
      // The line under a counted title has to be true of the same number. One
      // card is "a minute" and "it"; a backlog the home screen calls an hour
      // is not five minutes, so past that the body names no time at all.
      body: fiveMinutesClearsIt(ctx.due) ? t("pushDueBody", { count: ctx.due }) : t("pushDueBodyMany"),
      url: reminderUrl("/review", campaign, { medium: "push", locale: ctx.locale }),
      tag: "stydra-due",
    };
  }
  if (kind === "streak") {
    return {
      title: t("pushStreakTitle", { streak: ctx.streak }),
      body: t("pushStreakBody"),
      url: reminderUrl("/review", "streak", { medium: "push", locale: ctx.locale }),
      tag: "stydra-streak",
    };
  }
  return {
    title: await noPackSubject(ctx.locale),
    body: t("pushNoPackBody"),
    url: reminderUrl("/upload", "nopack", { medium: "push", locale: ctx.locale }),
    tag: "stydra-nopack",
  };
}

/** What the push service said. `gone` is the only one that costs the subscription. */
export type SendOutcome = "sent" | "gone" | "failed";

/**
 * One notification to one subscription.
 *
 * 404 and 410 are the two codes that mean the subscription is dead for good —
 * the browser was uninstalled, the student cleared site data, the service
 * retired the endpoint — and the only correct response is to forget it.
 * Everything else (429, 5xx, a socket timeout) is a bad night at somebody
 * else's service, and the subscription is left exactly as it is for tomorrow's
 * run. Deleting on a 500 would mean one push service's outage quietly emptying
 * our entire return channel.
 */
export async function sendOne(
  sub: PushSub,
  payload: PushNotification,
  keys: { subject: string; publicKey: string; privateKey: string },
): Promise<SendOutcome> {
  try {
    await sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(payload),
      { TTL: TTL_SECONDS, timeout: TIMEOUT_MS, vapidDetails: keys, urgency: "normal" },
    );
    return "sent";
  } catch (err) {
    const status = err instanceof WebPushError ? err.statusCode : 0;
    return status === 404 || status === 410 ? "gone" : "failed";
  }
}

export type PushAudienceUser = {
  id: string;
  createdAt?: string;
  /** `auth.users.app_metadata`, straight off the listUsers page. */
  appMetadata?: unknown;
};

export type PushRunInput = {
  admin: SupabaseClient;
  /** `localDateKey()` — the same day key the email half marks with. */
  today: string;
  users: readonly PushAudienceUser[];
  profiles: Map<string, ReminderProfile>;
  prefsKnown: boolean;
  due: Map<string, number>;
  holders: ReadonlySet<string>;
  holdersKnown: boolean;
  studyDays: Map<string, string[]>;
  examDays: Map<string, number>;
  /** True when the run has spent its budget; checked before every send. */
  spent: () => boolean;
  now?: Date;
  /**
   * Rehearse the run: decide everything, deliver nothing, write nothing.
   *
   * The email half has had this since it was written — `dryRun` — but it was
   * reachable only by *not* configuring Resend, so on the one deployment whose
   * behaviour anybody wants to know, it could never be asked. Push never had
   * it at all. See the `?preview=1` note on the cron route for why a job that
   * cannot be asked what it would do is a job nobody can tell is working.
   *
   * What this suppresses is every effect: no `webpush.sendNotification`, no
   * `notePushSent`, and no `removeSub` — a rehearsal that pruned a dead
   * endpoint would be a rehearsal that changed the thing it was measuring.
   */
  preview?: boolean;
};

export type PushStats = {
  /** Null when this deployment has no VAPID keys — then nothing was attempted. */
  pushConfigured: boolean;
  pushSubscribed: number;
  pushSent: number;
  /**
   * Subscriptions a `preview` run decided to push to, and 0 on a real one.
   *
   * Separate from `pushSent` on purpose. `pushSent` counts deliveries the push
   * service accepted, and a rehearsal has none — reporting the rehearsal's
   * answer there would make "nothing went out tonight" and "nothing would go
   * out tonight" the same number, which is the exact ambiguity `preview`
   * exists to remove.
   */
  pushWouldSend: number;
  pushGone: number;
  pushFailed: number;
  pushDue: number;
  pushStreak: number;
  pushNoPack: number;
  pushSkippedOptOut: number;
  pushSkippedAlreadyToday: number;
  pushOutOfTime: number;
};

const EMPTY_STATS: PushStats = {
  pushConfigured: false,
  pushSubscribed: 0,
  pushSent: 0,
  pushWouldSend: 0,
  pushGone: 0,
  pushFailed: 0,
  pushDue: 0,
  pushStreak: 0,
  pushNoPack: 0,
  pushSkippedOptOut: 0,
  pushSkippedAlreadyToday: 0,
  pushOutOfTime: 0,
};

/**
 * The whole push pass, over maps the caller has already read.
 *
 * Sequential rather than parallel: the audience is the app's entire user list,
 * the work is one HTTPS request each, and the budget check between sends is
 * what lets a run that is out of time stop cleanly instead of being killed
 * mid-flight by the platform.
 */
export async function runPushSends(input: PushRunInput): Promise<PushStats> {
  const keys = vapidKeys();
  if (!keys) return EMPTY_STATS;

  const stats: PushStats = { ...EMPTY_STATS, pushConfigured: true };
  const now = input.now ?? new Date();

  for (const u of input.users) {
    const subs = subsFrom(u.appMetadata);
    if (subs.length === 0) continue;
    stats.pushSubscribed++;

    // The same verdict the email half asks, from the same profile row. One
    // switch for both channels is the honest reading of "turn off reminders":
    // a student who opted out did not opt into a different delivery mechanism
    // for the same messages.
    const prof = input.profiles.get(u.id);
    if (prefsVerdict(prof, input.prefsKnown)) {
      stats.pushSkippedOptOut++;
      continue;
    }
    // Push's own once-a-day mark, in push's own store. See notePushSent.
    if (pushSentDayFrom(u.appMetadata) === input.today) {
      stats.pushSkippedAlreadyToday++;
      continue;
    }

    const days = input.studyDays.get(u.id) ?? [];
    // Asked once and used twice: which message, and how the due one is worded.
    const studiedToday = studiedTodayOn(days, input.today);
    const kind = pushKindFor({
      due: input.due.get(u.id) ?? 0,
      streak: streakFromDays(days),
      // Their calendar day, not this process's. `input.today` is the server's
      // key — correct for the once-a-day mark above, which is a server write —
      // but every key in `days` was written by a student's browser, and this
      // job runs at 14:00 UTC, by which hour everything from UTC+10 east has
      // already turned the page. A student in Auckland who came back at half
      // past midnight and cleared their queue wrote *tomorrow's* key, so this read
      // said they hadn't studied and the branch below told them, thirty
      // minutes later, that their streak ends tonight: the lie `pushKindFor`
      // says out loud it must not tell.
      //
      // Tomorrow and no further, the same one-day allowance `streakFromDays`
      // makes on the line above and `studiedWithin` makes on the same rows —
      // no timezone is further from any other than that. It can only ever
      // suppress a notification, never add one: a browser west of this process
      // cannot write a key past today unless its clock is wrong. The rule is
      // `studiedTodayOn`, shared with the mail.
      studiedToday,
      holdsPack: input.holders.has(u.id),
      holdersKnown: input.holdersKnown,
      daysSinceSignup: daysSinceSignup(u.createdAt, now),
      step: pushStepFrom(u.appMetadata),
    });
    if (!kind) continue;

    if (input.spent()) {
      stats.pushOutOfTime++;
      continue;
    }

    const locale: Locale = isLocale(prof?.language) ? prof.language : DEFAULT_LOCALE;
    const payload = await pushNotificationFor(kind, {
      locale,
      due: input.due.get(u.id) ?? 0,
      streak: streakFromDays(days),
      username: prof?.username,
      examDays: input.examDays.get(u.id) ?? null,
      studiedToday,
    });

    // Everything above this line is the decision; everything below it is the
    // network and the two writes. A rehearsal stops exactly here, having paid
    // for the dictionary load that builds `payload` — that call reads the
    // student's own locale and is the one step in this loop that can throw on
    // a real night, so a rehearsal that skipped it would be rehearsing the
    // easy part.
    if (input.preview) {
      stats.pushWouldSend += subs.length;
      if (kind === "due") stats.pushDue++;
      else if (kind === "streak") stats.pushStreak++;
      else stats.pushNoPack++;
      continue;
    }

    let delivered = false;
    for (const sub of subs) {
      const outcome = await sendOne(sub, payload, keys);
      if (outcome === "sent") {
        delivered = true;
        stats.pushSent++;
      } else if (outcome === "gone") {
        stats.pushGone++;
        await removeSub(input.admin, u.id, sub.endpoint);
      } else {
        stats.pushFailed++;
      }
    }
    if (!delivered) continue;

    if (kind === "due") stats.pushDue++;
    else if (kind === "streak") stats.pushStreak++;
    else stats.pushNoPack++;
    await notePushSent(input.admin, u.id, input.today, kind === "nopack");
  }

  return stats;
}
