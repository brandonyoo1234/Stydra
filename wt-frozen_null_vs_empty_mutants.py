#!/usr/bin/env python3
"""Mutation proof for the finite-count rule at the Supabase boundary."""

from pathlib import Path
import signal
import subprocess
import sys


ROOT = Path(__file__).resolve().parent

COUNTED = '  return typeof count === "number" && Number.isFinite(count);'
MONTH = (
    '  if (!countedRows(count)) return { used: null, error: unreadableCount("api_usage", count) };\n'
    '  return { used: count, error: null };'
)
LIMITER = (
    '    if (!countedRows(count)) {\n'
    '      note("couldn\'t count usage", unreadableCount("api_usage", count));\n'
    '      return null;\n'
    '    }\n'
    '    return count;'
)
EXISTENCE = (
    '    if (!countedRows(count)) {\n'
    '      return {\n'
    '        error: unreadableCount(table, count),\n'
    '        created: false,\n'
    '        skipped: false,\n'
    '      };\n'
    '    }\n'
    '    if (count > 0) return { error: null, created: false, skipped: true };'
)

MUTANTS = [
    (
        "helper accepts every non-null value",
        "lib/supabase-errors.ts",
        COUNTED,
        "  return count !== null;",
    ),
    (
        "helper accepts NaN and infinities",
        "lib/supabase-errors.ts",
        COUNTED,
        '  return typeof count === "number";',
    ),
    (
        "monthly usage folds a missing total into zero",
        "lib/usage-month.ts",
        MONTH,
        '  return { used: count ?? 0, error: null };',
    ),
    (
        "monthly usage publishes an unvalidated total",
        "lib/usage-month.ts",
        MONTH,
        '  return { used: count as number, error: null };',
    ),
    (
        "rate limiter folds a missing total into zero",
        "lib/rate-limit.ts",
        LIMITER,
        "    return count ?? 0;",
    ),
    (
        "rate limiter compares an unvalidated total",
        "lib/rate-limit.ts",
        LIMITER,
        "    return count as number;",
    ),
    (
        "existence check folds a missing total into zero",
        "lib/upsert.ts",
        EXISTENCE,
        "    if ((count ?? 0) > 0) return { error: null, created: false, skipped: true };",
    ),
    (
        "existence check lets unknown totals reach insert",
        "lib/upsert.ts",
        EXISTENCE,
        (
            '    if (typeof count === "number" && count > 0) {\n'
            "      return { error: null, created: false, skipped: true };\n"
            "    }"
        ),
    ),
]


def check_anchors() -> None:
    for name, rel, old, _new in MUTANTS:
        occurrences = (ROOT / rel).read_text().count(old)
        if occurrences != 1:
            raise SystemExit(f"{name}: expected one anchor in {rel}, found {occurrences}")


def run_tests() -> tuple[bool, str]:
    completed = subprocess.run(
        ["npm", "test"],
        cwd=ROOT,
        text=True,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        check=False,
    )
    output = completed.stdout
    failed = any(line.startswith("✖") for line in output.splitlines())
    return completed.returncode == 0 and not failed, output


active: tuple[Path, str] | None = None


def restore() -> None:
    global active
    if active is not None:
        path, original = active
        path.write_text(original)
        active = None


def interrupted(signum: int, _frame: object) -> None:
    restore()
    raise SystemExit(128 + signum)


for caught in (signal.SIGTERM, signal.SIGINT):
    signal.signal(caught, interrupted)


def main() -> None:
    global active
    check_anchors()

    green, baseline = run_tests()
    if not green:
        print(baseline, end="")
        raise SystemExit("baseline is red; refusing to mutate")

    selected = list(enumerate(MUTANTS))
    if len(sys.argv) > 1:
        index = int(sys.argv[1])
        if index < 0 or index >= len(MUTANTS):
            raise SystemExit(f"mutant index must be between 0 and {len(MUTANTS) - 1}")
        selected = [(index, MUTANTS[index])]

    killed = 0
    for index, (name, rel, old, new) in selected:
        path = ROOT / rel
        original = path.read_text()
        active = (path, original)
        path.write_text(original.replace(old, new, 1))
        try:
            _green, output = run_tests()
            is_killed = any(line.startswith("✖") for line in output.splitlines())
            if is_killed:
                killed += 1
                print(f"KILLED {index}: {name}")
            else:
                print(f"SURVIVED {index}: {name}")
                print(output, end="")
        finally:
            restore()

    print(f"{len(selected)} mutants, {killed} killed.")
    if killed != len(selected):
        raise SystemExit(1)


if __name__ == "__main__":
    main()
