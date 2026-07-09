import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { localDateKey } from "@/lib/dates";
import { buildSubject, sendReminderEmail } from "@/lib/reminders";

/**
 * Daily re-engagement cron.
 *
 * For every user with spaced-repetition cards due today, send one email nudge
 * (AI-personalized subject) to pull them back into the review loop. This is the
 * retention engine: Stydra's "N cards due" signal, delivered instead of just
 * displayed. Triggered by Vercel Cron (see vercel.json) once per day.
 *
 * Safety rails:
 *   • Requires Bearer CRON_SECRET (Vercel Cron sends it) so it isn't public.
 *   • No RESEND_API_KEY ⇒ dry-run: reports who WOULD be emailed, sends nothing.
 *   • One email per user per day (last_reminder_sent guard).
 *   • Respects profiles.reminders_enabled (one-click unsubscribe).
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function dueCount(admin: SupabaseClient, userId: string, today: string): Promise<number> {
  const { count } = await admin
    .from("card_progress")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .lte("next_review", today);
  return count || 0;
}

// Server-side streak (mirrors lib/streak.ts but via the service-role client,
// since the anon client would be blocked by RLS in this context).
async function getStreak(admin: SupabaseClient, userId: string): Promise<number> {
  const { data } = await admin
    .from("study_sessions")
    .select("studied_at")
    .eq("user_id", userId)
    .order("studied_at", { ascending: false });
  if (!data || data.length === 0) return 0;
  const today = new Date();
  let streak = 0;
  for (let i = 0; i < data.length; i++) {
    const sessionStr = String(data[i].studied_at).slice(0, 10);
    const expected = new Date(today);
    expected.setDate(today.getDate() - i);
    if (sessionStr === localDateKey(expected)) streak++;
    else break;
  }
  return streak;
}

export async function GET(req: Request) {
  // ── Auth ──
  // Dormant-by-default: with no CRON_SECRET set, this endpoint does nothing at
  // all (no DB access, not public). It only activates once you set the secret
  // in the environment, so it's safe to ship to production before you're ready.
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return Response.json({ error: "CRON_SECRET not set — reminder cron is disabled" }, { status: 503 });
  }
  const auth = req.headers.get("authorization");
  if (auth !== `Bearer ${secret}`) return new Response("Unauthorized", { status: 401 });

  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) {
    return Response.json({ error: "SUPABASE_SERVICE_ROLE_KEY not configured" }, { status: 500 });
  }
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const today = localDateKey();
  const dryRun = !process.env.RESEND_API_KEY;

  // ── All users (email lives in auth.users) ──
  const users: { id: string; email?: string }[] = [];
  for (let page = 1; page <= 50; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error || !data?.users?.length) break;
    users.push(...data.users.map((u) => ({ id: u.id, email: u.email })));
    if (data.users.length < 1000) break;
  }

  // ── Profile prefs (opt-out + last-sent + name) ──
  // Keyed by user_id: that's the column linking a profile row to auth.users.id
  // (profiles.id is a separate auto-generated PK). Must match the auth uid we
  // compare against below, or opt-outs and the once-per-day guard silently break.
  const { data: profiles } = await admin
    .from("profiles")
    .select("user_id, username, reminders_enabled, last_reminder_sent");
  const pmap = new Map((profiles || []).map((p) => [p.user_id, p]));

  const stats = {
    dryRun,
    date: today,
    users: users.length,
    withDue: 0,
    sent: 0,
    skippedOptOut: 0,
    skippedAlreadyToday: 0,
    skippedNoDue: 0,
    skippedNoEmail: 0,
    errors: [] as string[],
  };
  // In dry-run, list who would be contacted (no PII beyond first email char).
  const wouldEmail: { user: string; due: number; streak: number; subject: string }[] = [];

  for (const u of users) {
    const prof = (pmap.get(u.id) || {}) as {
      username?: string;
      reminders_enabled?: boolean;
      last_reminder_sent?: string;
    };
    if (prof.reminders_enabled === false) {
      stats.skippedOptOut++;
      continue;
    }
    if (prof.last_reminder_sent && String(prof.last_reminder_sent).slice(0, 10) === today) {
      stats.skippedAlreadyToday++;
      continue;
    }
    if (!u.email) {
      stats.skippedNoEmail++;
      continue;
    }

    const due = await dueCount(admin, u.id, today);
    if (due <= 0) {
      stats.skippedNoDue++;
      continue;
    }
    stats.withDue++;

    const streak = await getStreak(admin, u.id);
    const subject = await buildSubject({ due, streak, username: prof.username });

    if (dryRun) {
      wouldEmail.push({ user: u.id.slice(0, 8), due, streak, subject });
      continue;
    }

    const result = await sendReminderEmail({ to: u.email, userId: u.id, username: prof.username, due, streak, subject });
    if (result === "sent") {
      stats.sent++;
      await admin.from("profiles").update({ last_reminder_sent: new Date().toISOString() }).eq("user_id", u.id);
    } else {
      stats.errors.push(`${u.id.slice(0, 8)}: ${result}`);
    }
  }

  return Response.json(dryRun ? { ...stats, wouldEmail } : stats);
}
