"use client";

import { useMemo } from "react";
import { localDateKey } from "@/lib/dates";

/**
 * GitHub-style "don't break the chain" study calendar.
 * `studiedDates` is a set of YYYY-MM-DD strings the user studied on.
 * Renders the last `weeks` weeks as a grid (7 rows × N columns).
 */
export function StudyHeatmap({
  studiedDates,
  weeks = 18,
}: {
  studiedDates: Set<string>;
  weeks?: number;
}) {
  const { columns, monthLabels } = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Find the most recent Sunday (end of the current week column).
    const end = new Date(today);
    end.setDate(end.getDate() + (6 - end.getDay())); // upcoming Saturday-end grid

    const totalDays = weeks * 7;
    const start = new Date(end);
    start.setDate(start.getDate() - (totalDays - 1));

    const cols: { date: Date; key: string; studied: boolean; future: boolean }[][] = [];
    const labels: { col: number; label: string }[] = [];
    let lastMonth = -1;

    const cursor = new Date(start);
    for (let w = 0; w < weeks; w++) {
      const col: { date: Date; key: string; studied: boolean; future: boolean }[] = [];
      for (let d = 0; d < 7; d++) {
        const key = localDateKey(cursor);
        const future = cursor > today;
        col.push({ date: new Date(cursor), key, studied: studiedDates.has(key), future });
        // Month label when a new month starts in the top row of a column.
        if (d === 0 && cursor.getMonth() !== lastMonth) {
          labels.push({ col: w, label: cursor.toLocaleString("default", { month: "short" }) });
          lastMonth = cursor.getMonth();
        }
        cursor.setDate(cursor.getDate() + 1);
      }
      cols.push(col);
    }
    return { columns: cols, monthLabels: labels };
  }, [studiedDates, weeks]);

  return (
    <div className="w-full overflow-x-auto no-scrollbar">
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
                  title={cell.future ? "" : `${cell.key}${cell.studied ? " · studied" : ""}`}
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
