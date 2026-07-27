import crypto from "crypto";

import { anthropicFetch, AI_DEADLINE_MS } from "./ai-error";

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
 */

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://stydra.xyz";
const FROM = process.env.REMINDERS_FROM || "Stydra <reminders@stydra.xyz>";

export type ReminderCtx = {
  due: number;
  streak: number;
  username?: string | null;
};

// ── Unsubscribe tokens ────────────────────────────────────────────────────
// Signed so the one-click unsubscribe link can't be forged. Reuses CRON_SECRET
// as the signing key (already required for this feature).
function signingKey(): string {
  return process.env.CRON_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "insecure-dev-key";
}

export function makeUnsubToken(userId: string): string {
  const mac = crypto.createHmac("sha256", signingKey()).update(userId).digest("hex").slice(0, 32);
  return Buffer.from(`${userId}.${mac}`).toString("base64url");
}

export function verifyUnsubToken(token: string): string | null {
  try {
    const decoded = Buffer.from(token, "base64url").toString("utf8");
    const idx = decoded.lastIndexOf(".");
    if (idx < 0) return null;
    const userId = decoded.slice(0, idx);
    const mac = decoded.slice(idx + 1);
    const expected = crypto.createHmac("sha256", signingKey()).update(userId).digest("hex").slice(0, 32);
    // constant-time compare
    if (mac.length !== expected.length) return null;
    if (!crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
    return userId;
  } catch {
    return null;
  }
}

// ── Subject line (AI-personalized, with a safe fallback) ───────────────────
function fallbackSubject({ due, streak }: ReminderCtx): string {
  const pool = streak >= 2
    ? [
        `🔥 Don't break your ${streak}-day streak — ${due} cards due`,
        `${due} cards standing between you and a ${streak + 1}-day streak`,
        `Your ${streak}-day streak needs ${due} quick reviews today`,
      ]
    : [
        `${due} cards are due — 5 minutes to lock them in`,
        `You'll forget these ${due} cards unless you review today`,
        `${due} cards ready for review on Stydra`,
      ];
  return pool[Math.floor(Math.random() * pool.length)];
}

/**
 * Generate a punchy, personalized subject line with Claude Haiku (cheap/fast).
 * Falls back to a templated subject on any error or when no key is set.
 */
export async function buildSubject(ctx: ReminderCtx): Promise<string> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key || process.env.REMINDERS_AI === "0") return fallbackSubject(ctx);
  try {
    const res = await anthropicFetch("reminders", {
      method: "POST",
      headers: {
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: "claude-haiku-4-5-20251001",
        max_tokens: 40,
        messages: [
          {
            role: "user",
            content:
              `Write ONE email subject line (max 55 chars) nudging a student to review their spaced-repetition flashcards on a study app called Stydra. ` +
              `They have ${ctx.due} cards due today and a ${ctx.streak}-day study streak. ` +
              `Casual, a little funny, create urgency about forgetting or losing the streak. ` +
              `At most one emoji. Return ONLY the subject line, no quotes.`,
          },
        ],
      }),
    }, AI_DEADLINE_MS);
    if (!res.ok) return fallbackSubject(ctx);
    const data = await res.json();
    const text = (data?.content?.[0]?.text || "").trim().replace(/^["']|["']$/g, "");
    if (!text || text.length > 80) return fallbackSubject(ctx);
    return text;
  } catch {
    return fallbackSubject(ctx);
  }
}

// ── Email body ─────────────────────────────────────────────────────────────
function emailHtml(ctx: ReminderCtx, unsubToken: string): string {
  const name = ctx.username ? `, ${escapeHtml(ctx.username)}` : "";
  const unsubUrl = `${APP_URL}/api/reminders/unsubscribe?token=${unsubToken}`;
  const studyUrl = `${APP_URL}/dashboard`;
  const streakLine = ctx.streak >= 2
    ? `<p style="margin:0 0 20px;color:#a1a1aa;font-size:15px;line-height:1.5">You're on a <b style="color:#10B981">${ctx.streak}-day streak</b> — clear today's cards to keep it alive.</p>`
    : `<p style="margin:0 0 20px;color:#a1a1aa;font-size:15px;line-height:1.5">Review them now while they're still fresh — that's the whole point of spaced repetition.</p>`;
  return `<!doctype html><html><body style="margin:0;background:#0a0a0a;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0a0a0a;padding:32px 16px">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:460px;background:#111113;border:1px solid #26262b;border-radius:16px;overflow:hidden">
        <tr><td style="padding:32px 32px 8px">
          <div style="font-size:20px;font-weight:700;color:#fff;letter-spacing:-0.02em">Stydra</div>
        </td></tr>
        <tr><td style="padding:8px 32px 0">
          <div style="font-size:44px;font-weight:800;color:#10B981;letter-spacing:-0.03em">${ctx.due}</div>
          <div style="font-size:16px;font-weight:600;color:#fff;margin:2px 0 16px">card${ctx.due === 1 ? "" : "s"} due today${name}</div>
          ${streakLine}
        </td></tr>
        <tr><td style="padding:4px 32px 32px">
          <a href="${studyUrl}" style="display:inline-block;background:#10B981;color:#04120c;text-decoration:none;font-weight:700;font-size:15px;padding:13px 28px;border-radius:9999px">Study now →</a>
        </td></tr>
        <tr><td style="padding:16px 32px 28px;border-top:1px solid #1e1e22">
          <p style="margin:0;color:#5b5b63;font-size:12px;line-height:1.5">You get these because you have reviews waiting on Stydra.
            <a href="${unsubUrl}" style="color:#7a7a83;text-decoration:underline">Turn off reminders</a>.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
  </body></html>`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

// ── Send (Resend REST — no SDK dependency) ─────────────────────────────────
export type SendArgs = ReminderCtx & { to: string; userId: string; subject: string };

/**
 * Returns "sent" | "dry-run" | "error:<msg>". Dry-run when RESEND_API_KEY is
 * unset, so the cron is safe to deploy and observe before it emails anyone.
 */
export async function sendReminderEmail(args: SendArgs): Promise<string> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return "dry-run";
  const token = makeUnsubToken(args.userId);
  const html = emailHtml(args, token);
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: FROM,
        to: args.to,
        subject: args.subject,
        html,
        // Gmail and Yahoo require bulk senders to offer one-click unsubscribe,
        // and both weigh it when deciding what lands in spam. Without these,
        // the whole re-engagement feature quietly stops reaching anyone. The
        // pair matters: List-Unsubscribe-Post is what tells the client it may
        // POST the URL itself instead of opening it (RFC 8058).
        headers: {
          "List-Unsubscribe": `<${APP_URL}/api/reminders/unsubscribe?token=${token}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        },
      }),
    });
    if (!res.ok) return `error:${res.status} ${(await res.text()).slice(0, 120)}`;
    return "sent";
  } catch (e) {
    return `error:${(e as Error).message}`;
  }
}
