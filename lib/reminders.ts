import crypto from "crypto";

import { fetchWithDeadline } from "./fetch-deadline";
import { dueMinutes } from "./home-hero-sub";
import { loadDictionary, translate } from "./i18n";
import { DEFAULT_LOCALE, LANG_PARAM, type Locale } from "./i18n/config";
import { SITE_ORIGIN } from "./public-pages";
import { SUPPORT_EMAIL } from "./support";
import { unsubPath } from "./unsub";

/**
 * Retention re-engagement helpers.
 *
 * Stydra's whole value is spaced repetition — "you have N cards due today,
 * come back or you'll forget." Until now that message only lived INSIDE the
 * app, so a user only saw it if they'd already decided to return. This module
 * delivers that nudge OUT to them (email) so the review loop actually pulls
 * people back. That return-visit loop is the prerequisite for retention →
 * subscriptions → scale.
 *
 * Everything degrades safely: no RESEND_API_KEY ⇒ dry-run (nothing sends);
 * no UNSUB_SECRET ⇒ the send is refused rather than made unsubscribable.
 *
 * All of the copy comes from the `email` namespace of the dictionaries. It used
 * to be written inline, in English, for everyone — in a product that ships in
 * nine languages and was built for a Sinhala-speaking audience. Someone who
 * picked their language on every screen in the app got the one message that
 * actually leaves the product in a language they may not read, and its whole
 * job is to bring them back.
 */

// REMINDERS-SETUP.md documents the override; the fallback is the site's own
// address, not a second copy of it. FROM is a mail domain rather than the
// site — a different DNS record, verified separately in Resend — so it is
// spelled out here on purpose. See tests/site-origin.test.ts.
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || SITE_ORIGIN;
const FROM = process.env.REMINDERS_FROM || "Stydra <reminders@stydra.xyz>";

export type ReminderCtx = {
  due: number;
  streak: number;
  username?: string | null;
  /** The student's own language, from profiles.language. */
  locale: Locale;
  /**
   * Days until this student's nearest exam, or null/undefined when they have
   * none. The cron reads `exam_dates`; nothing else in this module knows the
   * date itself, and it never reaches the subject line as text — only as a
   * number of days, which is the part that is ours to write.
   */
  examDays?: number | null;
  /**
   * Whether they have already studied today (`studiedTodayOn`). A streak that
   * is kept is not one to warn about: see `streakAtStake`. Absent reads as
   * false, which is every word this message said before the field existed.
   */
  studiedToday?: boolean;
};

/**
 * Copy for this reminder, in the student's language.
 *
 * Loading is done here rather than left to the caller. `translate` falls back
 * to English per key when a dictionary isn't in memory, so forgetting to load
 * one produces a perfectly ordinary English email and no error anywhere — the
 * exact failure this module is being changed to stop.
 */
export async function copyFor(locale: Locale): Promise<(key: string, vars?: Record<string, string | number>) => string> {
  await loadDictionary(locale);
  return (key, vars) => translate(locale, `email.${key}`, vars);
}

// ── Unsubscribe tokens ────────────────────────────────────────────────────
// Signed so the one-click unsubscribe link can't be forged.

/**
 * The keys an unsubscribe link may be signed with, the one to sign with first.
 *
 * `UNSUB_SECRET` is the key, and it is its own secret so that the one pasted
 * into a `curl` to trigger the cron is not also the one that decides whose
 * reminders a stranger can switch off. `CRON_SECRET` is second because every
 * link sent before `UNSUB_SECRET` existed was signed with it — the cron cannot
 * run without it, so in practice it was always the key — and a footer link in
 * last week's email has to keep working: a broken unsubscribe is answered with
 * the Spam button. It signs new links only until `UNSUB_SECRET` is set.
 *
 * There used to be two more after it: `SUPABASE_SERVICE_ROLE_KEY`, a database
 * master key doubling as an HMAC key, and a hardcoded string, which made every
 * token forgeable by anyone who had read this file on any deploy missing both
 * of the others. With no key there are no links: `makeUnsubToken` throws, the
 * senders refuse to send, and nothing verifies.
 */
function signingKeys(): string[] {
  return [process.env.UNSUB_SECRET, process.env.CRON_SECRET].filter((k): k is string => !!k);
}

function unsubMac(key: string, userId: string): string {
  return crypto.createHmac("sha256", key).update(userId).digest("hex").slice(0, 32);
}

export function makeUnsubToken(userId: string): string {
  const [key] = signingKeys();
  if (!key) throw new Error("No unsubscribe signing key: set UNSUB_SECRET");
  return Buffer.from(`${userId}.${unsubMac(key, userId)}`).toString("base64url");
}

/** An email without a working unsubscribe link is not sent at all. */
function unsubTokenOrNull(userId: string): string | null {
  return signingKeys().length ? makeUnsubToken(userId) : null;
}

const NO_UNSUB_KEY = "error:no unsubscribe signing key (set UNSUB_SECRET)";

export function verifyUnsubToken(token: string): string | null {
  try {
    const decoded = Buffer.from(token, "base64url").toString("utf8");
    const idx = decoded.lastIndexOf(".");
    if (idx < 0) return null;
    const userId = decoded.slice(0, idx);
    const mac = Buffer.from(decoded.slice(idx + 1));
    for (const key of signingKeys()) {
      const expected = Buffer.from(unsubMac(key, userId));
      // constant-time compare; timingSafeEqual throws on unequal lengths
      if (mac.length === expected.length && crypto.timingSafeEqual(mac, expected)) return userId;
    }
    return null;
  } catch {
    return null;
  }
}

// ── Subject line (AI-personalized, with a safe fallback) ───────────────────

/**
 * A mail header is a single line.
 *
 * This string is model output and it goes straight into the Subject of an
 * email. Resend takes it as JSON so a newline can't smuggle in a Bcc, but it
 * can still produce a subject that renders as a fragment with the rest missing.
 * One line, no stray quotes, no leading whitespace.
 */
/**
 * Is there a streak here worth putting in front of the student?
 *
 * Two, because one is not a streak — it is having studied yesterday — and a
 * sentence about protecting it reads as the app straining. Zero is worse than
 * that: it is the state this entire email exists to end, and mentioning it is
 * the app opening with the thing the student already feels bad about.
 *
 * Four places render this same fact — the templated subject, the prompt the
 * model writes the real subject from, and both halves of the body — and they
 * have to agree, or the subject line contradicts the sentence directly under
 * it in the same message. They did not: the prompt was the one without a gate.
 */
export function hasStreak(streak: number): boolean {
  return streak >= 2;
}

/**
 * Is there a streak tonight's cards would save?
 *
 * `hasStreak`, and not already studied today. All three streak subjects and the
 * body's streak line say the run is in danger ("don't break", "needs a review
 * today", "clear today's cards to keep it alive"), and a student who studied
 * this morning has a run that today can no longer break. The home screen tells
 * them it is safe; a mail that evening saying otherwise is the app
 * contradicting itself about a number they can see. They get the plain
 * sentences about the cards, which are true of anybody with cards due.
 *
 * The one gate for the subject, the push title built from it and both halves
 * of the body, for the reason `hasStreak` gives: they are one message.
 */
export function streakAtStake(ctx: Pick<ReminderCtx, "streak" | "studiedToday">): boolean {
  return hasStreak(ctx.streak) && !ctx.studiedToday;
}

/** Three per case, picked at random so the same nudge isn't in the inbox daily. */
const SUBJECT_KEYS = {
  streak: ["subjectStreak", "subjectStreakNext", "subjectStreakShort"],
  plain: ["subjectDue", "subjectForget", "subjectReady"],
} as const;

/** The one plain subject that names a length of time: "five minutes to lock them in". */
const FIVE_MINUTE_SUBJECT = "subjectDue";

/**
 * Is "five minutes" true of this many cards?
 *
 * `subjectDue` and the push body under every due title both promise it, and
 * neither asked how many cards there were. The home screen does ask:
 * `dueMinutes` is the estimate it prints, six cards a minute, and for 340 due
 * it prints 57. A student with the biggest backlog opened a session the app
 * itself labels an hour, from a subject line that said five minutes. So the
 * promise is made only where the app's own number agrees with it, and that
 * number is read from the one place that computes it.
 */
export function fiveMinutesClearsIt(due: number): boolean {
  return dueMinutes(due) <= 5;
}

/**
 * One of the six, filled in.
 *
 * `count` and not `due`, because all six are counted sentences and `count` is
 * the only name `pickForm` reads. The other two numbers need no forms of their
 * own: `hasStreak` keeps the streak pool above 1, so `{streak}` is never one
 * day and `{next}` is never two.
 */
function templateSubject(ctx: ReminderCtx, t: (key: string, vars?: Record<string, string | number>) => string): string {
  const pool = streakAtStake(ctx)
    ? SUBJECT_KEYS.streak
    : SUBJECT_KEYS.plain.filter((key) => key !== FIVE_MINUTE_SUBJECT || fiveMinutesClearsIt(ctx.due));
  const key = pool[Math.floor(Math.random() * pool.length)];
  return t(key, { count: ctx.due, streak: ctx.streak, next: ctx.streak + 1 });
}

/**
 * How close an exam has to be before it becomes the subject line.
 *
 * The same fortnight `ACTIVATION_WITHIN_DAYS` uses, and for a related reason:
 * past it a countdown is not news, it is a fact the student already knows and
 * a subject line that will say the same thing again tomorrow. Inside it, the
 * date is the single strongest reason this account has to come back tonight,
 * and it is the one thing the six lines above cannot say.
 */
export const EXAM_SUBJECT_WITHIN_DAYS = 14;

/**
 * The countdown this subject line may use, or null for the ordinary one.
 *
 * One rule, asked twice: `buildSubject` needs it to choose the sentence and
 * `dueCampaign` needs it to tag the link, and a second copy of the bounds is a
 * mail whose subject names an exam while its link is filed under `due`.
 *
 * The day of the exam itself (0) and every day after are out. An exam date
 * stays set once the day passes — see `getDaysUntilExam`, which answers -3 for
 * a student who still has the pack open — so a negative number here is routine
 * and means the deadline this email would count down to is already gone.
 */
function examDaysInWindow(ctx: ReminderCtx): number | null {
  const days = ctx.examDays;
  if (typeof days !== "number" || !Number.isFinite(days)) return null;
  if (days < 1 || days > EXAM_SUBJECT_WITHIN_DAYS) return null;
  // One card under an exam countdown oversells what is behind the link, and
  // this is the message that has to still be worth opening next week.
  if (ctx.due < 2) return null;
  return Math.round(days);
}

/**
 * Which of the two the daily reminder is, for the subject and for the link.
 *
 * Exported because the two halves of one message have to agree about it: the
 * body's `utm_campaign` is how a return gets counted, and counting an exam
 * night as an ordinary one is how the strongest reason anybody came back
 * becomes invisible in the numbers.
 */
export function dueCampaign(ctx: ReminderCtx): "due" | "exam" {
  return examDaysInWindow(ctx) === null ? "due" : "exam";
}

/**
 * The subject line, from the dictionaries.
 *
 * It used to be written by Haiku, one call per student per night, with the six
 * templates above standing behind it for the runs where the key was missing or
 * the answer came back cut in half. Three things were wrong with that. It is a
 * paid model call on the one message in this app that nobody is waiting for,
 * made to rewrite sentences that were already written and already translated
 * into ten languages. Its output was the only line in this email that nobody
 * could read before it left — on a domain whose entire problem is what mailbox
 * providers make of its mail, and which has had 65 of 66 sends refused for
 * exactly that. And the templates, being the branch that only ran with no API
 * key set, were the branch that never ran in production: every rule they keep
 * was a rule the real subject line did not have to follow.
 *
 * So the templates are the subject line now, and `cleanSubject` went with the
 * call it was written for — it took the newlines, quotes and emoji out of an
 * answer we did not write, and every subject this returns is one of ours.
 * tests/reminder-email.test.ts holds the ten dictionaries to that rule
 * instead, once, rather than paying to enforce it on every send.
 */
export async function buildSubject(ctx: ReminderCtx): Promise<string> {
  const t = await copyFor(ctx.locale);
  const days = examDaysInWindow(ctx);
  if (days === null) return templateSubject(ctx, t);
  return days === 1
    ? t("subjectExamTomorrow", { due: ctx.due })
    : t("subjectExam", { days, due: ctx.due });
}

/** Which message a link came out of. `utm_campaign`, and the names are the log. */
export type ReminderCampaign = "due" | "exam" | "activation" | "nopack" | "streak";

/**
 * Where a reminder's links point, tagged so a return can be counted.
 *
 * Every link in every one of these messages goes through here, which is the
 * only reason the tags can be trusted: an untagged link is not one missing
 * decoration, it is a student who came back and was recorded as having arrived
 * from nowhere. Until now that was all of them, and the question this channel
 * exists to answer — does any of this mail bring anybody back — had nothing
 * behind it at all.
 *
 * `medium` is a parameter rather than the constant "email" because the same
 * messages go out over web push next, and telling the two apart is the whole
 * point of the tag. `packId` rides along when the message is about one pack,
 * so a return can be attributed to the pack that earned it.
 *
 * `locale` is the language the message was written in, and the link carries it
 * as `?lang=`, which the app reads on any page ahead of anything the browser
 * guesses. Without it an email written in Sinhala opened /review in whatever
 * the phone was set to, and a phone set to English is the norm among the
 * people who read Sinhala: the link most likely to be tapped in a fresh
 * browser, with nothing stored, took them out of their language at the door.
 *
 * Every language but English. `DEFAULT_LOCALE` is also what the cron falls
 * back to when `profiles.language` is NULL — nobody has told us — and `?lang=`
 * does not only choose the first page, it overwrites the reader's stored
 * choice on the way in. A guess should never outrank the browser's own answer.
 */
export function reminderUrl(
  path: "/review" | "/upload",
  campaign: ReminderCampaign,
  opts: { medium?: "email" | "push"; packId?: number | null; locale?: Locale } = {},
): string {
  const medium = opts.medium ?? "email";
  const params = new URLSearchParams({
    // The source follows the medium rather than being the constant "reminder".
    // A readout that asks "where did this student come from" wants to see
    // `push` next to `facebook` and `google`, not one bucket holding both
    // channels with the answer hidden one column further right — and the email
    // half keeps the name every link already sent carries.
    utm_source: medium === "push" ? "push" : "reminder",
    utm_medium: medium,
    utm_campaign: campaign,
  });
  if (typeof opts.packId === "number" && Number.isFinite(opts.packId)) {
    params.set("pack", String(Math.trunc(opts.packId)));
  }
  if (opts.locale && opts.locale !== DEFAULT_LOCALE) params.set(LANG_PARAM, opts.locale);
  return `${APP_URL}${path}?${params.toString()}`;
}

// ── Email body ─────────────────────────────────────────────────────────────
type Translate = (key: string, vars?: Record<string, string | number>) => string;

export function emailHtml(ctx: ReminderCtx, unsubToken: string, t: Translate): string {
  const unsubUrl = `${APP_URL}${unsubPath(unsubToken, ctx.locale)}`;
  // /review, not /dashboard: `buildReviewQueue` deals exactly the cards this
  // email counted, and a student who came back to be handed a home screen has
  // to find them again. Tagged, like every other link that leaves here.
  const studyUrl = reminderUrl("/review", dueCampaign(ctx), { locale: ctx.locale });
  // The dictionary string is ours; the username is not. Escape the value going
  // in, not the sentence coming out, or the markup below gets escaped with it.
  const greeting = ctx.username
    ? `<p style="margin:0 0 4px;color:#a1a1aa;font-size:15px">${t("greeting", { name: escapeHtml(ctx.username) })}</p>`
    : "";
  const dueLabel = escapeHtml(ctx.due === 1 ? t("cardDue") : t("cardsDue"));
  const line = streakAtStake(ctx)
    ? t("streakLine", { streak: `<b style="color:#10B981">${ctx.streak}</b>` })
    : // Counted, like the label above it: "1 card due today. Review them now".
      t("freshLine", { count: ctx.due });
  return `<!doctype html><html lang="${ctx.locale}"><body style="margin:0;background:#0a0a0a;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0a0a0a;padding:32px 16px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:460px;background:#111113;border:1px solid #26262b;border-radius:16px;overflow:hidden">
        <tr><td style="padding:32px 32px 8px">
          <div style="font-size:20px;font-weight:700;color:#fff;letter-spacing:-0.02em">Stydra</div>
        </td></tr>
        <tr><td style="padding:8px 32px 0">
          ${greeting}
          <div style="font-size:44px;font-weight:800;color:#10B981;letter-spacing:-0.03em">${ctx.due}</div>
          <div style="font-size:16px;font-weight:600;color:#fff;margin:2px 0 16px">${dueLabel}</div>
          <p style="margin:0 0 20px;color:#a1a1aa;font-size:15px;line-height:1.5">${line}</p>
        </td></tr>
        <tr><td style="padding:4px 32px 32px">
          <a href="${escapeHtml(studyUrl)}" style="display:inline-block;background:#10B981;color:#04120c;text-decoration:none;font-weight:700;font-size:15px;padding:13px 28px;border-radius:9999px">${escapeHtml(t("cta"))}</a>
        </td></tr>
        <tr><td style="padding:16px 32px 28px;border-top:1px solid #1e1e22">
          <p style="margin:0;color:#5b5b63;font-size:12px;line-height:1.5">${escapeHtml(t("why"))}
            <a href="${escapeHtml(unsubUrl)}" style="color:#7a7a83;text-decoration:underline">${escapeHtml(t("unsubscribe"))}</a>.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
  </body></html>`;
}

/**
 * The same message as plain text.
 *
 * Not decoration: Gmail and Yahoo score a bulk sender partly on whether its
 * mail is a proper multipart message, and an HTML-only body is one of the
 * cheapest ways to land in Promotions or worse. It's also what someone reading
 * on a watch, a screen reader, or a client with images off actually gets.
 */
export function emailText(ctx: ReminderCtx, unsubToken: string, t: Translate): string {
  const unsubUrl = `${APP_URL}${unsubPath(unsubToken, ctx.locale)}`;
  const lines: string[] = [];
  if (ctx.username) lines.push(t("greeting", { name: ctx.username }), "");
  lines.push(`${ctx.due} ${ctx.due === 1 ? t("cardDue") : t("cardsDue")}`);
  lines.push(streakAtStake(ctx) ? t("streakLine", { streak: ctx.streak }) : t("freshLine", { count: ctx.due }));
  // The arrow is a button affordance; in text it's just a stray character.
  lines.push("", `${t("cta").replace(/\s*→\s*$/, "")}: ${reminderUrl("/review", dueCampaign(ctx), { locale: ctx.locale })}`);
  lines.push("", "—", `${t("why")} ${t("unsubscribe")}: ${unsubUrl}`);
  return lines.join("\n");
}

// ── The activation nudge ───────────────────────────────────────────────────
//
// A second message, and the only one an account created by an advert can
// receive. `/claim` writes a pack and no `card_progress`, the daily reminder is
// built from `card_progress` alone, and so that account had nothing due on its
// first night and on every night after. See `startersByUser` in
// lib/reminder-queue.ts for the cap: one of these per account, ever.
//
// It is a separate template rather than the one above with the numbers taken
// out, because the number is the whole shape of that one — a 44px count over a
// label. There is no honest count to put here: the cards a starter has are the
// ones nobody has rated, and counting those means the `flashcards` jsonb this
// job has always refused to read. So this says what is true without a number.

export type ActivationCtx = {
  /** Their own pack's title, trimmed and bounded; "" when it has none. */
  packTitle: string;
  /**
   * `packs.id` of that pack, for the link's `pack=`. Attribution only — the
   * screen the link opens deals whatever is due — so an absent id costs the
   * tag and nothing else.
   */
  packId?: number | null;
  username?: string | null;
  /** The student's own language, from profiles.language. */
  locale: Locale;
};

/**
 * The subject, written rather than generated.
 *
 * `buildSubject` tells the model a card count and asks for a line about it.
 * With no count to give, the same prompt would invent one — and a subject that
 * names a number the screen disagrees with is the failure `dueByUser` was
 * written to end.
 */
export async function activationSubject(locale: Locale): Promise<string> {
  const t = await copyFor(locale);
  return t("subjectActivation");
}

export function activationHtml(ctx: ActivationCtx, unsubToken: string, t: Translate): string {
  const unsubUrl = `${APP_URL}${unsubPath(unsubToken, ctx.locale)}`;
  // /review, not /dashboard: it is the screen that deals these cards.
  // buildReviewQueue offers never-seen cards, which is exactly what this
  // student has and what the message says is waiting for them.
  const studyUrl = reminderUrl("/review", "activation", { packId: ctx.packId, locale: ctx.locale });
  const greeting = ctx.username
    ? `<p style="margin:0 0 4px;color:#a1a1aa;font-size:15px">${t("greeting", { name: escapeHtml(ctx.username) })}</p>`
    : "";
  // The title is the student's own text. Escaped going in, like the username,
  // and skipped entirely when the pack has no name rather than leaving the
  // sentence hanging after its colon.
  const pack = ctx.packTitle
    ? `<p style="margin:0 0 12px;color:#fff;font-size:16px;font-weight:600">${t("activationPack", { title: escapeHtml(ctx.packTitle) })}</p>`
    : "";
  return `<!doctype html><html lang="${ctx.locale}"><body style="margin:0;background:#0a0a0a;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0a0a0a;padding:32px 16px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:460px;background:#111113;border:1px solid #26262b;border-radius:16px;overflow:hidden">
        <tr><td style="padding:32px 32px 8px">
          <div style="font-size:20px;font-weight:700;color:#fff;letter-spacing:-0.02em">Stydra</div>
        </td></tr>
        <tr><td style="padding:8px 32px 0">
          ${greeting}
          <div style="font-size:26px;font-weight:800;color:#10B981;letter-spacing:-0.02em;margin:2px 0 12px">${escapeHtml(t("activationHeadline"))}</div>
          ${pack}
          <p style="margin:0 0 20px;color:#a1a1aa;font-size:15px;line-height:1.5">${escapeHtml(t("activationLine"))}</p>
        </td></tr>
        <tr><td style="padding:4px 32px 32px">
          <a href="${escapeHtml(studyUrl)}" style="display:inline-block;background:#10B981;color:#04120c;text-decoration:none;font-weight:700;font-size:15px;padding:13px 28px;border-radius:9999px">${escapeHtml(t("activationCta"))}</a>
        </td></tr>
        <tr><td style="padding:16px 32px 28px;border-top:1px solid #1e1e22">
          <p style="margin:0;color:#5b5b63;font-size:12px;line-height:1.5">${escapeHtml(t("activationWhy"))}
            <a href="${escapeHtml(unsubUrl)}" style="color:#7a7a83;text-decoration:underline">${escapeHtml(t("unsubscribe"))}</a>.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
  </body></html>`;
}

/** The same message as plain text, for the reason `emailText` gives. */
export function activationText(ctx: ActivationCtx, unsubToken: string, t: Translate): string {
  const unsubUrl = `${APP_URL}${unsubPath(unsubToken, ctx.locale)}`;
  const lines: string[] = [];
  if (ctx.username) lines.push(t("greeting", { name: ctx.username }), "");
  lines.push(t("activationHeadline"));
  if (ctx.packTitle) lines.push(t("activationPack", { title: ctx.packTitle }));
  lines.push("", t("activationLine"));
  lines.push("", `${t("activationCta").replace(/\s*→\s*$/, "")}: ${reminderUrl("/review", "activation", { packId: ctx.packId, locale: ctx.locale })}`);
  lines.push("", "—", `${t("activationWhy")} ${t("unsubscribe")}: ${unsubUrl}`);
  return lines.join("\n");
}

// ── The no-pack nudge ──────────────────────────────────────────────────────
//
// The third message, and the last account this cron had nothing to say to.
// The daily reminder needs cards with a date on them; the activation nudge
// needs a pack. An account that signed up and never built one has neither, so
// it was filed under `skippedNoDue` on its first night and on every night
// after — and that is the majority of the accounts this product has: 62 of 99
// at the time this was written, most of them bought.
//
// It names no pack and counts nothing, because there is nothing of theirs to
// name. What it has instead is the one thing they have not seen: how little it
// takes to get the first one. Capped at one per account for the life of the
// account by `last_reminder_sent`, the same mark the activation nudge is
// capped by, and bounded to accounts that signed up inside the fortnight —
// mail to a stranger who signed up in March is the volume-without-signal this
// sending domain cannot afford. See `noPackNudge` in lib/reminder-queue.ts.

export type NoPackCtx = {
  username?: string | null;
  /** The student's own language, from profiles.language. */
  locale: Locale;
};

/** Written, not generated, for the reason `activationSubject` gives. */
export async function noPackSubject(locale: Locale): Promise<string> {
  const t = await copyFor(locale);
  return t("subjectNoPack");
}

export function noPackHtml(ctx: NoPackCtx, unsubToken: string, t: Translate): string {
  const unsubUrl = `${APP_URL}${unsubPath(unsubToken, ctx.locale)}`;
  // /upload, not /review: there is nothing to review. The one action this
  // account has never taken is the one the link opens.
  const startUrl = reminderUrl("/upload", "nopack", { locale: ctx.locale });
  const greeting = ctx.username
    ? `<p style="margin:0 0 4px;color:#a1a1aa;font-size:15px">${t("greeting", { name: escapeHtml(ctx.username) })}</p>`
    : "";
  return `<!doctype html><html lang="${ctx.locale}"><body style="margin:0;background:#0a0a0a;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0a0a0a;padding:32px 16px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:460px;background:#111113;border:1px solid #26262b;border-radius:16px;overflow:hidden">
        <tr><td style="padding:32px 32px 8px">
          <div style="font-size:20px;font-weight:700;color:#fff;letter-spacing:-0.02em">Stydra</div>
        </td></tr>
        <tr><td style="padding:8px 32px 0">
          ${greeting}
          <div style="font-size:26px;font-weight:800;color:#10B981;letter-spacing:-0.02em;margin:2px 0 12px">${escapeHtml(t("noPackHeadline"))}</div>
          <p style="margin:0 0 20px;color:#a1a1aa;font-size:15px;line-height:1.5">${escapeHtml(t("noPackLine"))}</p>
        </td></tr>
        <tr><td style="padding:4px 32px 32px">
          <a href="${escapeHtml(startUrl)}" style="display:inline-block;background:#10B981;color:#04120c;text-decoration:none;font-weight:700;font-size:15px;padding:13px 28px;border-radius:9999px">${escapeHtml(t("noPackCta"))}</a>
        </td></tr>
        <tr><td style="padding:16px 32px 28px;border-top:1px solid #1e1e22">
          <p style="margin:0;color:#5b5b63;font-size:12px;line-height:1.5">${escapeHtml(t("noPackWhy"))}
            <a href="${escapeHtml(unsubUrl)}" style="color:#7a7a83;text-decoration:underline">${escapeHtml(t("unsubscribe"))}</a>.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
  </body></html>`;
}

/** The same message as plain text, for the reason `emailText` gives. */
export function noPackText(ctx: NoPackCtx, unsubToken: string, t: Translate): string {
  const unsubUrl = `${APP_URL}${unsubPath(unsubToken, ctx.locale)}`;
  const lines: string[] = [];
  if (ctx.username) lines.push(t("greeting", { name: ctx.username }), "");
  lines.push(t("noPackHeadline"));
  lines.push("", t("noPackLine"));
  lines.push("", `${t("noPackCta").replace(/\s*→\s*$/, "")}: ${reminderUrl("/upload", "nopack", { locale: ctx.locale })}`);
  lines.push("", "—", `${t("noPackWhy")} ${t("unsubscribe")}: ${unsubUrl}`);
  return lines.join("\n");
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

// ── Send (Resend REST — no SDK dependency) ─────────────────────────────────
export type SendArgs = ReminderCtx & { to: string; userId: string; subject: string };
export type SendActivationArgs = ActivationCtx & { to: string; userId: string; subject: string };
export type SendNoPackArgs = NoPackCtx & { to: string; userId: string; subject: string };

/**
 * Returns "sent" | "dry-run" | "error:<msg>". Dry-run when RESEND_API_KEY is
 * unset, so the cron is safe to deploy and observe before it emails anyone.
 */
export async function sendReminderEmail(args: SendArgs): Promise<string> {
  const t = await copyFor(args.locale);
  const token = unsubTokenOrNull(args.userId);
  if (!token) return NO_UNSUB_KEY;
  return postEmail({
    to: args.to,
    subject: args.subject,
    html: emailHtml(args, token, t),
    text: emailText(args, token, t),
    token,
    locale: args.locale,
  });
}

/**
 * The activation nudge. Same return values, same unsubscribe token — a student
 * who unsubscribes from one is unsubscribed from both, because the token is
 * their user id and `prefsVerdict` is what reads the answer.
 */
export async function sendActivationEmail(args: SendActivationArgs): Promise<string> {
  const t = await copyFor(args.locale);
  const token = unsubTokenOrNull(args.userId);
  if (!token) return NO_UNSUB_KEY;
  return postEmail({
    to: args.to,
    subject: args.subject,
    html: activationHtml(args, token, t),
    text: activationText(args, token, t),
    token,
    locale: args.locale,
  });
}

/**
 * The nudge to an account that never built a pack. Same return values and the
 * same unsubscribe token as the other two: one opt-out covers everything this
 * cron sends, because `prefsVerdict` is what reads the answer and it is asked
 * once, before any of the three branches.
 */
export async function sendNoPackEmail(args: SendNoPackArgs): Promise<string> {
  const t = await copyFor(args.locale);
  const token = unsubTokenOrNull(args.userId);
  if (!token) return NO_UNSUB_KEY;
  return postEmail({
    to: args.to,
    subject: args.subject,
    html: noPackHtml(args, token, t),
    text: noPackText(args, token, t),
    token,
    locale: args.locale,
  });
}

/**
 * The one POST, shared by all three messages.
 *
 * Not a tidiness: the headers below are the difference between landing in an
 * inbox and being scored as bulk, and a second sender written next to this one
 * rather than through it is exactly where that pair goes missing. There is one
 * place to get it right, so there is one place to get it wrong. Two messages
 * became three without this file growing a second `fetch`, which is the whole
 * argument for it.
 */
async function postEmail(args: {
  to: string;
  subject: string;
  html: string;
  text: string;
  token: string;
  locale: Locale;
}): Promise<string> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return "dry-run";
  const { html, text, token } = args;
  try {
    const res = await fetchWithDeadline("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: FROM,
        // FROM is a sending domain with no mailbox: a student who answers
        // "stop" or "I can't log in" got a bounce, and the next press is Spam.
        // The address the app's own Contact links open is one somebody reads.
        reply_to: SUPPORT_EMAIL,
        to: args.to,
        subject: args.subject,
        html,
        text,
        // Gmail and Yahoo require bulk senders to offer one-click unsubscribe,
        // and both weigh it when deciding what lands in spam. Without these,
        // the whole re-engagement feature quietly stops reaching anyone. The
        // pair matters: List-Unsubscribe-Post is what tells the client it may
        // POST the URL itself instead of opening it (RFC 8058).
        headers: {
          "List-Unsubscribe": `<${APP_URL}${unsubPath(token, args.locale)}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      }),
    });
    if (!res.ok) return `error:${res.status} ${(await res.text()).slice(0, 120)}`;
    return "sent";
  } catch (e) {
    // The cron sends these in a loop with one budget for the whole run, so a
    // send that never answers isn't one lost email — it's every student after
    // this one going without, until the platform kills the function. `name` is
    // the fallback because a deadline throws with an empty message by design:
    // that message is a sentence for a screen, and nothing here has one.
    const err = e as Error;
    return `error:${err.message || err.name}`;
  }
}
