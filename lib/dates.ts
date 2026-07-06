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
