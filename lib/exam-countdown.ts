/**
 * The one exam a returning student is closest to.
 *
 * A student's exam date is the strongest reason they have to open this app
 * again, and until now the only screen that knew about one was /dashboard —
 * behind a click, under a pack, next to twenty other packs. The signed-in home
 * is the screen every visit starts on, and it was saying "all clear, you're
 * ahead" to someone sitting four days out from a final.
 *
 * `exam_dates` is keyed (user_id, pack_id) — db/one-row-per-key.sql:44 — so a
 * student with six packs can have six dates and the home has room for one
 * sentence. This picks it, and stays a pure function over rows somebody else
 * read so it can be tested without a database.
 */

import { dayKey } from "@/lib/dates";
import { getDaysUntilExam } from "@/lib/spaced-repetition";

/** An `exam_dates` row, as both /dashboard and the home select it. */
export type ExamRow = { pack_id: number; exam_date: string };

/** As much of a pack as this needs: the title it puts on screen. */
export type ExamPack = { id: number; title: string };

export type NextExam = {
  packId: number;
  title: string;
  /** Whole calendar days away; 0 is today. Never negative — see below. */
  days: number;
};

/**
 * The soonest exam that hasn't happened, or null.
 *
 * Past dates are dropped rather than shown as a negative: an exam date stays
 * in the table after the day goes by (nothing deletes it, and `getDaysUntilExam`
 * answers -3 quite happily), and "Exam in -3 days" over a pack somebody has
 * finished with is the app being wrong out loud on the screen it opens with.
 *
 * A row whose pack isn't in `packs` is dropped too. Deleting a pack takes its
 * exam row with it (lib/pack-delete.ts), but a capped or partial pack read
 * arrives here as a shorter list, and a countdown to a title this screen can't
 * name is not something to render.
 *
 * Ties break on the title so two exams on the same morning don't swap places
 * between renders.
 */
export function nearestExam(
  rows: readonly ExamRow[],
  packs: readonly ExamPack[],
  now: Date = new Date(),
): NextExam | null {
  const titles = new Map(packs.map((p) => [p.id, p.title]));
  let best: NextExam | null = null;
  for (const row of rows) {
    const title = titles.get(row.pack_id);
    if (title === undefined) continue;
    // `getDaysUntilExam` answers 0 for a date it can't read, and 0 is "today" —
    // so an unparseable row would put an exam on the student's calendar for
    // this afternoon. Checked here rather than there: every other caller of it
    // holds a date a date-picker wrote.
    if (!dayKey(row.exam_date)) continue;
    const days = getDaysUntilExam(row.exam_date, now);
    if (days < 0) continue;
    if (best === null || days < best.days || (days === best.days && title < best.title)) {
      best = { packId: row.pack_id, title, days };
    }
  }
  return best;
}
