"use client";

import { useMemo } from "react";
import { localDateKey } from "@/lib/dates";
import { formatDate, formatMonthShort } from "@/lib/i18n";
import { useI18n } from "@/app/language-provider";

/**
 * GitHub-style "don't break the chain" study calendar.
 * `studiedDates` is a set of YYYY-MM-DD strings the user studied on.
 * Renders the last `weeks` weeks as a grid (7 rows × N columns).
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
  studiedDates: Set<string>;
  weeks?: number;
}) {
  const { locale, t } = useI18n();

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
        const studied = studiedDates.has(key);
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
  }, [studiedDates, weeks, locale, t]);

  // Only the days actually drawn — `studiedDates` holds the user's whole
  // history, and counting all of it would describe a grid this isn't.
  const studiedShown = useMemo(
    () => columns.reduce((n, col) => n + col.filter((c) => c.studied).length, 0),
    [columns],
  );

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
              <div key={w} className="text-[9px]" style={{ width: 13, color: "var(--muted)" }}>
                {lbl?.label ?? ""}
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
