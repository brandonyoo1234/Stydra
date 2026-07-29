/**
 * YYYY-MM-DD key in the user's LOCAL timezone.
 *
 * Always use this (never `toISOString().split("T")[0]`, which returns the UTC
 * date) for study-day bookkeeping: streaks, heatmap cells, daily review keys,
 * and spaced-repetition due dates. With UTC keys a user in KST had their "day"
 * roll over at 9am and the heatmap rendered sessions one column off.
 */
export function localDateKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function daysBefore(from: Date, n: number): string {
  const d = new Date(from);
  d.setDate(from.getDate() - n);
  return localDateKey(d);
}

/**
 * Consecutive study days ending today or yesterday.
 *
 * `days` are local date keys in any order.
 *
 * Yesterday anchors the streak on purpose. The walk this replaces compared the
 * newest session against today, so a user who hadn't studied *yet* today had
 * their whole streak read as zero — on the dashboard, the landing page and the
 * profile, which is everywhere someone lands when they come back. It snapped
 * to its real value the moment they opened a pack, which reads as the app
 * losing the streak and handing it back.
 *
 * Lives here rather than in lib/streak.ts because it's calendar arithmetic and
 * that is what this file is — and because the dashboard and the home page call
 * it directly, over rows they already hold, rather than reading
 * `study_sessions` a second time through `getStreak`.
 */
export function streakFromDays(days: string[], today: Date = new Date()): number {
  // One entry per day, newest first. The check-then-insert in logStudySession
  // can write a day twice, and a duplicate would end the walk a day early.
  const unique = [...new Set(days)].sort().reverse();
  if (unique.length === 0) return 0;

  const offset =
    unique[0] === localDateKey(today) ? 0 : unique[0] === daysBefore(today, 1) ? 1 : -1;
  if (offset === -1) return 0; // last session is older than yesterday

  let streak = 0;
  for (const day of unique) {
    if (day !== daysBefore(today, offset + streak)) break;
    streak++;
  }
  return streak;
}
