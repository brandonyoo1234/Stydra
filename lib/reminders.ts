import crypto from "crypto";

import { anthropicFetch, AI_DEADLINE_MS, AI_MODEL } from "./ai-error";
import { fetchWithDeadline } from "./fetch-deadline";
import { loadDictionary, translate } from "./i18n";
import { DEFAULT_LOCALE, LOCALE_ENGLISH_NAMES, type Locale } from "./i18n/config";
import { outputTokens } from "./i18n/content-language";
import { readProse } from "./model-json";
import { SITE_ORIGIN } from "./public-pages";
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
 * no ANTHROPIC_API_KEY ⇒ templated subject instead of an AI-personalized one.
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
export function cleanSubject(raw: string): string {
  return raw
    .replace(/[\r\n\t\u2028\u2029]+/g, " ")
    // Emoji last, because the prompt asking for none of them is a request and
    // this is the header itself. Gmail refused 65 of 66 of these emails for
    // the sending domain's reputation, and a daily 🧠 in the subject line is
    // part of what a mailbox provider is reading when it decides a new domain
    // is sending bulk mail. Variation selectors and zero-width joiners go with
    // the glyph they modify, or removing a two-part emoji leaves its seam
    // behind as a stray box.
    .replace(/[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\uFE0F\u200D]/gu, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^["'\s]+|["'\s]+$/g, "");
}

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

/** Three per case, picked at random so the same nudge isn't in the inbox daily. */
const SUBJECT_KEYS = {
  streak: ["subjectStreak", "subjectStreakNext", "subjectStreakShort"],
  plain: ["subjectDue", "subjectForget", "subjectReady"],
} as const;

function fallbackSubject(ctx: ReminderCtx, t: (key: string, vars?: Record<string, string | number>) => string): string {
  const pool = hasStreak(ctx.streak) ? SUBJECT_KEYS.streak : SUBJECT_KEYS.plain;
  const key = pool[Math.floor(Math.random() * pool.length)];
  return t(key, { due: ctx.due, streak: ctx.streak, next: ctx.streak + 1 });
}

/**
 * What the model is asked for, kept out here so it can be read.
 *
 * It was written inline, and inline is where it drifted from every other
 * sentence in this file: it stated the streak and asked for urgency about
 * losing it no matter what the number was. For a student on zero — which is
 * most of the people this email goes to, since not having studied is what puts
 * them on the list — that is an instruction to write "don't lose your 0-day
 * streak", above a body whose first line is the one for someone starting over.
 *
 * The templated subject has had the gate since it was written. So has the
 * body. But the template only runs with no ANTHROPIC_API_KEY set, which is to
 * say never in production, and the test that covers this rule ran on that
 * path — so the guarantee was real everywhere except where it mattered.
 */
export function subjectPrompt(ctx: ReminderCtx, language: string): string {
  const streaked = hasStreak(ctx.streak);
  return (
    `Write ONE email subject line (max 55 characters) telling a student that their spaced-repetition flashcards are ready to review on a study app called Stydra. ` +
    (streaked
      ? `They have ${ctx.due} cards due today and a ${ctx.streak}-day study streak, which they keep by reviewing today. `
      : `They have ${ctx.due} cards due today. ` +
        // Spelled out rather than left to the absence of the word. A streak is
        // the first thing a model reaches for on a study app — the one this
        // student does not have.
        `Do not mention a streak. `) +
    // This used to ask for casual, funny, and urgent, with an emoji, and it
    // got what it asked for: "Your brain called—41 Stydra cards are
    // evaporating 🧠". Gmail refused 65 of the 66 reminders this app sent in
    // fifteen days, every one of them for the sending domain's reputation
    // rather than a bad address. A new domain writing like that to a list of
    // strangers is indistinguishable from the thing spam filters exist to
    // stop, and an undelivered subject line is not funny to anybody.
    `Plain and factual, the way one person writes to another. No emoji, no exclamation marks, no capitalised words, no marketing phrases, and nothing that manufactures alarm about forgetting. ` +
    `Return ONLY the subject line, on one line, no quotes. ` +
    // The student picked this language in the app. A perfect English
    // subject on a Sinhala account is worse than the template.
    `Write it in ${language}.`
  );
}

/**
 * Generate a punchy, personalized subject line with Claude Haiku (cheap/fast).
 * Falls back to a templated subject on any error or when no key is set.
 */
export async function buildSubject(ctx: ReminderCtx): Promise<string> {
  const t = await copyFor(ctx.locale);
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key || process.env.REMINDERS_AI === "0") return fallbackSubject(ctx, t);
  const language = LOCALE_ENGLISH_NAMES[ctx.locale] ?? LOCALE_ENGLISH_NAMES[DEFAULT_LOCALE];
  try {
    const res = await anthropicFetch("reminders", {
      method: "POST",
      // The one call in the app with no caller signal, deliberately. Everywhere
      // else forwards `request.signal`, so a student who closes the tab stops
      // paying for tokens they will never see. Nobody is watching this one: the
      // subject line is for an email that goes out whether or not Vercel's
      // scheduler is still holding the connection, and relaying that hang-up
      // would swap a written subject for the template on every student left in
      // the batch. tests/ai-error.ts names this file as the exception.
      headers: {
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: AI_MODEL,
        // 40 is a 55-character English subject with room to spare. It is a
        // third of one in Sinhala — and a cut-off subject is *shorter*, so the
        // 80-character sanity check below waves it through and it ships.
        max_tokens: outputTokens(40, ctx.locale),
        messages: [{ role: "user", content: subjectPrompt(ctx, language) }],
      }),
    }, AI_DEADLINE_MS);
    if (!res.ok) return fallbackSubject(ctx, t);
    // `readProse` rather than `content[0].text`: every text block, and
    // `stop_reason` read as its own fact. The ceiling here is 40 English
    // tokens for "max 55 characters", which a model that gets chatty reaches —
    // and a subject line cut mid-word is the one place in the app where saying
    // so is impossible. It is the first thing an inbox shows, there is no room
    // for a note beside it, and nobody is on a screen to read one. So this is
    // the one truncation the app throws away: the handwritten subject below is
    // whole, and whole beats generated.
    const { text: written, truncated } = readProse(await res.json());
    if (truncated) return fallbackSubject(ctx, t);
    const text = cleanSubject(written);
    if (!text || text.length > 80) return fallbackSubject(ctx, t);
    return text;
  } catch {
    return fallbackSubject(ctx, t);
  }
}

// ── Email body ─────────────────────────────────────────────────────────────
type Translate = (key: string, vars?: Record<string, string | number>) => string;

export function emailHtml(ctx: ReminderCtx, unsubToken: string, t: Translate): string {
  const unsubUrl = `${APP_URL}${unsubPath(unsubToken, ctx.locale)}`;
  const studyUrl = `${APP_URL}/dashboard`;
  // The dictionary string is ours; the username is not. Escape the value going
  // in, not the sentence coming out, or the markup below gets escaped with it.
  const greeting = ctx.username
    ? `<p style="margin:0 0 4px;color:#a1a1aa;font-size:15px">${t("greeting", { name: escapeHtml(ctx.username) })}</p>`
    : "";
  const dueLabel = escapeHtml(ctx.due === 1 ? t("cardDue") : t("cardsDue"));
  const line = hasStreak(ctx.streak)
    ? t("streakLine", { streak: `<b style="color:#10B981">${ctx.streak}</b>` })
    : t("freshLine");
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
          <a href="${studyUrl}" style="display:inline-block;background:#10B981;color:#04120c;text-decoration:none;font-weight:700;font-size:15px;padding:13px 28px;border-radius:9999px">${escapeHtml(t("cta"))}</a>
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
  lines.push(hasStreak(ctx.streak) ? t("streakLine", { streak: ctx.streak }) : t("freshLine"));
  // The arrow is a button affordance; in text it's just a stray character.
  lines.push("", `${t("cta").replace(/\s*→\s*$/, "")}: ${APP_URL}/dashboard`);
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
  const studyUrl = `${APP_URL}/review`;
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
          <a href="${studyUrl}" style="display:inline-block;background:#10B981;color:#04120c;text-decoration:none;font-weight:700;font-size:15px;padding:13px 28px;border-radius:9999px">${escapeHtml(t("activationCta"))}</a>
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
  lines.push("", `${t("activationCta").replace(/\s*→\s*$/, "")}: ${APP_URL}/review`);
  lines.push("", "—", `${t("activationWhy")} ${t("unsubscribe")}: ${unsubUrl}`);
  return lines.join("\n");
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

// ── Send (Resend REST — no SDK dependency) ─────────────────────────────────
export type SendArgs = ReminderCtx & { to: string; userId: string; subject: string };
export type SendActivationArgs = ActivationCtx & { to: string; userId: string; subject: string };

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
 * The one POST, shared by both messages.
 *
 * Not a tidiness: the headers below are the difference between landing in an
 * inbox and being scored as bulk, and a second sender written next to this one
 * rather than through it is exactly where that pair goes missing. There is one
 * place to get it right, so there is one place to get it wrong.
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
