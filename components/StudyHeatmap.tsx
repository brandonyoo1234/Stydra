"use client";

import { useMemo } from "react";
import { localDateKey } from "@/lib/dates";
import { formatDate, formatMonthShort } from "@/lib/i18n";
import { useI18n } from "@/app/language-provider";

/** Stable stand-in so the grid arithmetic below can run before the branch. */
const NO_DAYS: ReadonlySet<string> = new Set<string>();

/**
 * GitHub-style "don't break the chain" study calendar.
 * `studiedDates` is a set of YYYY-MM-DD strings the user studied on, or `null`
 * when the read that would have filled it came back short.
 * Renders the last `weeks` weeks as a grid (7 rows × N columns).
 *
 * `null` is not an empty set and the difference is the whole point of the
 * component. Eighty-four grey squares is a sentence — "you have not studied on
 * any of these days" — and it is the most discouraging sentence the app can
 * say to the student it is least true of. `study_sessions` is read in pages,
 * and a page that fails takes days with it without saying which; a read that
 * fails on page one leaves nothing at all, and the caption underneath then
 * invites a student with a two-hundred-day history to light up their first
 * square. The streak beside it already answers `null` rather than counting a
 * prefix. This is the same read, so it gets the same answer, and it is
 * answered here rather than at each call site because a third screen that
 * forgets would go on drawing the discouraging version.
 *
 * Two things this has to get right beyond the arithmetic:
 *
 *  - The month headings are printed in the language the student chose, not the
 *    one their phone is set to. They used to be formatted against the runtime's
 *    own locale, so a student reading a Japanese dashboard got "Jan Feb Mar".
 *  - Eighty-four unlabelled squares announce as eighty-four nothings to a
 *    screen reader, so the grid is one `role="img"` with a sentence for a name.
 *    Per-cell labels would be worse than silence.
 */
export function StudyHeatmap({
  studiedDates,
  weeks = 18,
}: {
  studiedDates: Set<string> | null;
  weeks?: number;
}) {
  const { locale, t } = useI18n();
  // The hooks run either way — the unknown state is a render branch, not an
  // early return, because an early return above a `useMemo` is the one thing
  // React will not have.
  const days = studiedDates ?? NO_DAYS;

  const { columns, monthLabels } = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Find the most recent Sunday (end of the current week column).
    const end = new Date(today);
    end.setDate(end.getDate() + (6 - end.getDay())); // upcoming Saturday-end grid

    const totalDays = weeks * 7;
    const start = new Date(end);
    start.setDate(start.getDate() - (totalDays - 1));

    const cols: { date: Date; key: string; label: string; studied: boolean; future: boolean }[][] = [];
    const labels: { col: number; label: string }[] = [];
    let lastMonth = -1;

    const cursor = new Date(start);
    for (let w = 0; w < weeks; w++) {
      const col: { date: Date; key: string; label: string; studied: boolean; future: boolean }[] = [];
      for (let d = 0; d < 7; d++) {
        const key = localDateKey(cursor);
        const future = cursor > today;
        const studied = days.has(key);
        // The hover label is a real date in the reader's language, not the
        // ISO key: "27 July 2026", not "2026-07-27".
        const date = formatDate(locale, cursor, { year: "numeric", month: "long", day: "numeric" });
        col.push({
          date: new Date(cursor),
          key,
          label: future ? "" : t(studied ? "common.heatmapDayStudied" : "common.heatmapDay", { date }),
          studied,
          future,
        });
        // Month label when a new month starts in the top row of a column.
        if (d === 0 && cursor.getMonth() !== lastMonth) {
          labels.push({ col: w, label: formatMonthShort(locale, cursor) });
          lastMonth = cursor.getMonth();
        }
        cursor.setDate(cursor.getDate() + 1);
      }
      cols.push(col);
    }
    return { columns: cols, monthLabels: labels };
  }, [days, weeks, locale, t]);

  // Only the days actually drawn — `studiedDates` holds the user's whole
  // history, and counting all of it would describe a grid this isn't.
  const studiedShown = useMemo(
    () => columns.reduce((n, col) => n + col.filter((c) => c.studied).length, 0),
    [columns],
  );

  // Said in words rather than drawn in a paler grey, because a grid of any
  // shade is still a grid of days and the reader would count it.
  if (studiedDates === null) {
    return (
      <p
        className="rounded-lg px-3 py-5 text-center text-sm"
        style={{ color: "var(--muted)", border: "1px dashed var(--border)" }}
      >
        {t("common.heatmapUnknown")}
      </p>
    );
  }

  return (
    /* The box that scrolls is the box that is the image, and it is focusable:
       18 columns at 14px is 252px of grid in whatever the card leaves of a
       375px phone, the scrollbar is hidden, and nothing inside is focusable —
       so a keyboard could not reach the older weeks at all (WCAG 2.1.1).
       `role="img"` sits out here rather than on the grid within so that the
       one element a reader lands on is also the one that has a name. */
    <div
      className="w-full overflow-x-auto no-scrollbar"
      tabIndex={0}
      role="img"
      aria-label={t("common.heatmapLabel", {
        weeks,
        count: studiedShown,
      })}
    >
      <div className="inline-flex flex-col gap-1 min-w-full">
        {/* Month labels */}
        <div className="flex gap-1 pl-0">
          {columns.map((_, w) => {
            const lbl = monthLabels.find((m) => m.col === w);
            return (
              // The label is absolutely placed inside a fixed 13px column so a
              // three-letter month cannot wrap: "Sep" in a 13px box wrapped to
              // three stacked letters and made the strip three lines tall.
              <div key={w} className="relative h-3 shrink-0" style={{ width: 13 }}>
                {lbl ? (
                  <span className="mono absolute left-0 top-0 whitespace-nowrap text-[9px] leading-3" style={{ color: "var(--muted)" }}>
                    {lbl.label}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
        {/* Grid: 7 rows × weeks cols */}
        <div className="flex gap-1">
          {columns.map((col, w) => (
            <div key={w} className="flex flex-col gap-1">
              {col.map((cell) => (
                <div
                  key={cell.key}
                  title={cell.label}
                  className="rounded-[3px]"
                  style={{
                    width: 13,
                    height: 13,
                    background: cell.future
                      ? "transparent"
                      : cell.studied
                        ? "var(--primary)"
                        : "var(--border)",
                    opacity: cell.future ? 0 : cell.studied ? 1 : 0.5,
                  }}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
