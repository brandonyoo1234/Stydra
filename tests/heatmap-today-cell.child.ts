/**
 * Run by tests/heatmap-today-cell.test.ts, once per timezone, with TZ already
 * in the environment: Node reads the zone when it starts, so the only way to
 * ask "what does a phone in Santiago draw" on a machine in Seoul is a process
 * that was born there.
 *
 *   node --import tsx heatmap-today-cell.child.ts <new|old> <weeks> <now>...
 *
 * Each `now` is a local wall-clock time with no offset ("2026-10-10T12:00"),
 * which `new Date` reads in this process's zone. One line of JSON comes back:
 * a grid per `now`.
 */
import { localDateKey } from "../lib/dates";
import { buildHeatmapGrid } from "../lib/heatmap-grid";

export type ChildCell = { key: string; future: boolean; weekday: number };
export type ChildGrid = { now: string; today: string; zone: string; columns: ChildCell[][] };

/**
 * The walk StudyHeatmap had before lib/heatmap-grid, kept word for word with
 * the clock passed in. It is here so the test can show its own assertions go
 * red on it: a check that has only ever been seen passing proves nothing.
 */
function oldWalk(weeks: number, now: Date): ChildCell[][] {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const end = new Date(today);
  end.setDate(end.getDate() + (6 - end.getDay()));
  const totalDays = weeks * 7;
  const start = new Date(end);
  start.setDate(start.getDate() - (totalDays - 1));
  const cols: ChildCell[][] = [];
  const cursor = new Date(start);
  for (let w = 0; w < weeks; w++) {
    const col: ChildCell[] = [];
    for (let d = 0; d < 7; d++) {
      const key = localDateKey(cursor);
      const future = cursor > today;
      col.push({ key, future, weekday: cursor.getDay() });
      cursor.setDate(cursor.getDate() + 1);
    }
    cols.push(col);
  }
  return cols;
}

function main(argv: string[]) {
  const [which, weeksArg, ...nows] = argv;
  const weeks = Number(weeksArg);
  const grids: ChildGrid[] = nows.map((text) => {
    const now = new Date(text);
    const columns =
      which === "old"
        ? oldWalk(weeks, now)
        : buildHeatmapGrid(weeks, now).map((col) =>
            col.map((c) => ({ key: c.key, future: c.future, weekday: c.date.getDay() })),
          );
    return {
      now: text,
      today: localDateKey(now),
      zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      columns,
    };
  });
  process.stdout.write(JSON.stringify(grids));
}

if (process.argv[1]?.endsWith("heatmap-today-cell.child.ts")) main(process.argv.slice(2));
