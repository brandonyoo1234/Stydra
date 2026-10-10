import { localDateKey } from "./dates";

/** One square of the study calendar. */
export type HeatmapCell = {
  /** Local noon of the day the square stands for. */
  date: Date;
  /** The day as `localDateKey` spells it, which is what the studied set holds. */
  key: string;
  /** A day after today. Drawn as nothing, because nobody has had it yet. */
  future: boolean;
};

/**
 * The days the study calendar draws: `weeks` columns of seven, Sunday at the
 * top, the last column being the week today is in.
 *
 * Two rules, both about clocks that skip:
 *
 *  - A day is in the future when its key sorts after today's key. It was
 *    `cursor > today`, two instants, with today at 00:00. In Santiago, Cairo,
 *    Beirut and Havana the clocks go forward at midnight, so one day a year has
 *    no 00:00; a cursor stepped onto it lands on 01:00 and stays at 01:00 for
 *    every day after. Today's own square was then an hour later than "today",
 *    read as the future, and was drawn empty for as long as that day was inside
 *    the grid, which is about four months.
 *  - Each day is built at local noon from the calendar, not stepped from the
 *    one before. No zone moves its clocks at noon, so no square can land in a
 *    gap, and none is skipped or drawn twice.
 */
export function buildHeatmapGrid(weeks: number, now: Date = new Date()): HeatmapCell[][] {
  const todayKey = localDateKey(now);
  const y = now.getFullYear();
  const m = now.getMonth();
  // The Saturday that closes today's week, and the Sunday `weeks` columns back.
  const last = now.getDate() + (6 - new Date(y, m, now.getDate(), 12).getDay());
  const first = last - (weeks * 7 - 1);

  const columns: HeatmapCell[][] = [];
  for (let w = 0; w < weeks; w++) {
    const col: HeatmapCell[] = [];
    for (let d = 0; d < 7; d++) {
      const date = new Date(y, m, first + w * 7 + d, 12);
      const key = localDateKey(date);
      col.push({ date, key, future: key > todayKey });
    }
    columns.push(col);
  }
  return columns;
}
