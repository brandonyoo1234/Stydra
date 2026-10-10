/**
 * Today's square, where the clocks go forward at midnight.
 *
 * The study calendar is eighteen weeks of squares ending on the week today is
 * in. Days that have not happened yet are drawn as nothing. The grid decided
 * "not yet" by comparing two instants: a cursor stepped a day at a time from
 * the first Sunday, against today at 00:00.
 *
 * Chile, Egypt, Lebanon and Cuba move their clocks forward at midnight, so one
 * day a year starts at 01:00. A cursor stepped onto that day lands on 01:00,
 * and every step after it is 01:00 too. Today's square is then an hour after
 * "today", which made it the future: the student studies, the streak beside the
 * calendar goes up, and the square for the day stays empty. It lasted as long
 * as the gap day was inside the grid, about four months a year.
 *
 * The zone is read once, when Node starts, so every case below is its own child
 * process born with TZ set. Asked in this process the question would be "does
 * it work where the suite happens to run", which it always did.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ChildGrid } from "./heatmap-today-cell.child";
import { withoutComments } from "./strip-comments";

const ROOT = join(import.meta.dirname, "..");
const CHILD = join(import.meta.dirname, "heatmap-today-cell.child.ts");
const WEEKS = 18;

function gridsIn(zone: string, which: "new" | "old", nows: string[], weeks = WEEKS): ChildGrid[] {
  const run = spawnSync(process.execPath, ["--import", "tsx", CHILD, which, String(weeks), ...nows], {
    cwd: ROOT,
    env: { ...process.env, TZ: zone },
    encoding: "utf8",
    timeout: 60_000,
  });
  assert.equal(run.status, 0, `child in ${zone} exited ${run.status}\n${run.stderr}`);
  const grids = JSON.parse(run.stdout) as ChildGrid[];
  // A zone name the runtime does not know falls back to UTC without a word,
  // and every case would then pass for the wrong reason.
  for (const g of grids) assert.equal(g.zone, zone, `the child did not start in ${zone}`);
  return grids;
}

/** The day after a YYYY-MM-DD key, by the calendar and no clock at all. */
function nextKey(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/** Everything wrong with one grid, in words. Empty when it is drawn right. */
function faults(grid: ChildGrid, weeks = WEEKS): string[] {
  const out: string[] = [];
  const cells = grid.columns.flat();
  if (grid.columns.length !== weeks || grid.columns.some((c) => c.length !== 7)) {
    out.push(`not ${weeks} columns of 7`);
  }
  const todays = cells.filter((c) => c.key === grid.today);
  if (todays.length !== 1) out.push(`${todays.length} cells carry today's key ${grid.today}`);
  if (todays.some((c) => c.future)) out.push(`today's cell ${grid.today} is drawn as the future`);
  const early = cells.filter((c) => c.key <= grid.today && c.future).map((c) => c.key);
  if (early.length) out.push(`past days drawn as the future: ${early.join(", ")}`);
  const late = cells.filter((c) => c.key > grid.today && !c.future).map((c) => c.key);
  if (late.length) out.push(`days after today drawn as had: ${late.join(", ")}`);
  if (new Set(cells.map((c) => c.key)).size !== cells.length) out.push("a day is drawn twice");
  for (let i = 1; i < cells.length; i++) {
    if (cells[i].key !== nextKey(cells[i - 1].key)) {
      out.push(`${cells[i - 1].key} is followed by ${cells[i].key}`);
      break;
    }
  }
  const wrongRow = cells.filter((c, i) => c.weekday !== i % 7).map((c) => c.key);
  if (wrongRow.length) out.push(`cells on the wrong weekday row: ${wrongRow.slice(0, 3).join(", ")}`);
  const last = cells[cells.length - 1];
  if (last && last.weekday !== 6) out.push(`the grid ends on weekday ${last.weekday}, not a Saturday`);
  if (last && last.key < grid.today) out.push("the grid ends before today");
  if (last && cells[cells.length - 7].key > grid.today) out.push("today is not in the last column");
  return out;
}

/**
 * Zone, then local wall-clock times. The first four zones lose 00:00 once a
 * year; the times chosen are on the gap day itself, the day after, and months
 * later while the gap day is still inside eighteen weeks.
 */
const CASES: [string, string[]][] = [
  ["America/Santiago", ["2026-10-10T12:00", "2026-09-07T12:00", "2026-09-06T01:00", "2026-09-06T23:30", "2026-12-31T23:59"]],
  ["Africa/Cairo", ["2026-05-10T12:00", "2026-04-24T01:00", "2026-04-25T00:10"]],
  ["Asia/Beirut", ["2026-05-01T12:00", "2026-03-29T08:00"]],
  ["America/Havana", ["2026-04-01T12:00", "2026-03-08T01:00"]],
  // Clocks that change at 02:00 or 03:00, both directions, on the day itself.
  ["Europe/Berlin", ["2026-03-29T12:00", "2026-10-25T12:00", "2026-03-29T00:30", "2026-10-25T23:30"]],
  ["America/Sao_Paulo", ["2026-10-10T12:00"]],
  // No clock change, at either end of the map, a minute each side of midnight.
  ["Pacific/Kiritimati", ["2026-10-10T12:00", "2026-01-01T00:00", "2026-10-10T23:59"]],
  ["Pacific/Pago_Pago", ["2026-10-10T12:00", "2026-10-10T00:00"]],
  ["Asia/Seoul", ["2026-10-10T12:00", "2026-10-10T00:00", "2026-10-10T23:59", "2026-03-01T09:00"]],
  ["UTC", ["2026-10-10T12:00", "2028-02-29T12:00"]],
];

for (const [zone, nows] of CASES) {
  test(`${zone}: today's square is drawn, and the grid is ${WEEKS} whole weeks of days`, () => {
    for (const grid of gridsIn(zone, "new", nows)) {
      assert.deepEqual(faults(grid), [], `${zone} at ${grid.now}`);
    }
  });
}

test("a grid of one week and of fifty-three holds the same rules", () => {
  for (const weeks of [1, 53]) {
    for (const grid of gridsIn("America/Santiago", "new", ["2026-10-10T12:00", "2026-09-06T01:00"], weeks)) {
      assert.deepEqual(faults(grid, weeks), [], `${weeks} weeks at ${grid.now}`);
    }
  }
});

test("the walk the component had fails these checks where midnight is skipped", () => {
  // The assertions above have to be able to go red. This is the old loop,
  // unchanged, under the same zones: today's square comes back as the future in
  // each of the four, and nowhere else.
  const blank = (zone: string, now: string) => faults(gridsIn(zone, "old", [now])[0]);
  for (const [zone, now] of [
    ["America/Santiago", "2026-10-10T12:00"],
    ["America/Santiago", "2026-09-07T12:00"],
    ["Africa/Cairo", "2026-05-10T12:00"],
    ["Asia/Beirut", "2026-05-01T12:00"],
    ["America/Havana", "2026-04-01T12:00"],
  ] as const) {
    const found = blank(zone, now);
    assert.ok(
      found.some((f) => f.includes("today's cell") && f.includes("the future")),
      `${zone} at ${now}: expected today's cell to be blank, got ${JSON.stringify(found)}`,
    );
  }
  for (const [zone, now] of [
    ["Asia/Seoul", "2026-10-10T12:00"],
    ["Europe/Berlin", "2026-03-29T12:00"],
  ] as const) {
    assert.deepEqual(blank(zone, now), [], `${zone} at ${now}`);
  }
});

test("StudyHeatmap draws the grid lib/heatmap-grid builds and compares no instants of its own", () => {
  const heatmap = withoutComments(readFileSync(join(ROOT, "components/StudyHeatmap.tsx"), "utf8"));
  assert.match(heatmap, /buildHeatmapGrid\(weeks\)/);
  assert.doesNotMatch(heatmap, /setHours|setDate|cursor/);
  const grid = withoutComments(readFileSync(join(ROOT, "lib/heatmap-grid.ts"), "utf8"));
  assert.match(grid, /future: key > todayKey/);
  assert.doesNotMatch(grid, /setHours|setDate/);
});
