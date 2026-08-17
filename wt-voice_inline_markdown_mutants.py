#!/usr/bin/env python3
"""Mutation proof for the inline-markdown asterisk-content rule."""

from __future__ import annotations

import signal
import subprocess
import sys
from pathlib import Path


MUTANTS = [
    (
        "solve deletes every asterisk again",
        "app/solve/page.tsx",
        "  const clean = stripEmphasis;",
        '  const clean = (str: string) => str.replace(/\\*\\*/g, "").replace(/\\*/g, "");',
    ),
    (
        "app shell deletes every asterisk again",
        "app/loading-wrapper.tsx",
        "  const clean = stripEmphasis;",
        '  const clean = (str: string) => str.replace(/\\*\\*/g, "").replace(/\\*/g, "");',
    ),
    (
        "study-plan day heading trims a trailing operator again",
        "app/pack/[id]/page.tsx",
        '<p className="text-sm font-semibold" style={{ color: S.accent }}>{stripEmphasis(line)}</p>',
        '<p className="text-sm font-semibold" style={{ color: S.accent }}>{line.replace(/^\\*+|\\*+$/g, "")}</p>',
    ),
    (
        "study-plan bold line deletes every double-star operator again",
        "app/pack/[id]/page.tsx",
        'if (isBold) return <p key={i} className="text-sm font-semibold mt-1" style={{ color: S.text }}>{stripEmphasis(line)}</p>;',
        'if (isBold) return <p key={i} className="text-sm font-semibold mt-1" style={{ color: S.text }}>{line.replace(/\\*\\*/g, "")}</p>;',
    ),
    (
        "study-plan prose deletes every double-star operator again",
        "app/pack/[id]/page.tsx",
        'return <p key={i} className="text-sm leading-relaxed" style={{ color: S.muted }}>{stripEmphasis(line)}</p>;',
        'return <p key={i} className="text-sm leading-relaxed" style={{ color: S.muted }}>{line.replace(/\\*\\*/g, "")}</p>;',
    ),
    (
        "strong markers can pair across two exponentiations",
        "lib/markdown-inline.ts",
        "const STRONG = /(?<![\\p{L}\\p{N}])\\*\\*(?=\\S)((?:[^*]|\\*(?!\\*))*?\\S)\\*\\*(?![\\p{L}\\p{N}])/gu;",
        "const STRONG = /\\*\\*(?=\\S)((?:[^*]|\\*(?!\\*))*?\\S)\\*\\*/g;",
    ),
    (
        "emphasis markers can pair across two products",
        "lib/markdown-inline.ts",
        "const EM = /(?<![\\p{L}\\p{N}*])\\*(?=[^\\s*])([^*]*?[^\\s*])\\*(?![\\p{L}\\p{N}*])/gu;",
        "const EM = /\\*(?=[^\\s*])([^*]*?[^\\s*])\\*/g;",
    ),
    (
        "shared helper deletes every asterisk again",
        "lib/markdown-inline.ts",
        '  return text.replace(STRONG, "$1").replace(EM, "$1");',
        '  return text.replace(/\\*\\*/g, "").replace(/\\*/g, "");',
    ),
]


active_path: Path | None = None
active_original: str | None = None


def restore() -> None:
    global active_path, active_original
    if active_path is not None and active_original is not None:
        active_path.write_text(active_original, encoding="utf-8")
    active_path = None
    active_original = None


def stop(signum: int, _frame: object) -> None:
    restore()
    raise SystemExit(128 + signum)


signal.signal(signal.SIGTERM, stop)
signal.signal(signal.SIGINT, stop)


def check_anchors() -> None:
    for name, rel, old, _new in MUTANTS:
        count = Path(rel).read_text(encoding="utf-8").count(old)
        if count != 1:
            raise SystemExit(f"anchor for {name!r} occurs {count} times in {rel}")


def test_run() -> tuple[int, str, bool]:
    result = subprocess.run(
        ["npm", "test"],
        capture_output=True,
        text=True,
        check=False,
    )
    output = result.stdout + result.stderr
    failed = any(line.startswith("✖") for line in output.splitlines())
    return result.returncode, output, failed


def main() -> None:
    global active_path, active_original

    check_anchors()
    baseline_code, baseline_output, baseline_failed = test_run()
    if baseline_code != 0 or baseline_failed:
        sys.stderr.write(baseline_output)
        raise SystemExit("baseline is red; refusing to apply mutants")

    selected = list(enumerate(MUTANTS))
    if len(sys.argv) > 2:
        raise SystemExit("usage: wt-voice_inline_markdown_mutants.py [index]")
    if len(sys.argv) == 2:
        try:
            index = int(sys.argv[1])
            selected = [(index, MUTANTS[index])]
        except (ValueError, IndexError):
            raise SystemExit(f"index must be between 0 and {len(MUTANTS) - 1}") from None

    killed = 0
    survived = False
    for index, (name, rel, old, new) in selected:
        active_path = Path(rel)
        active_original = active_path.read_text(encoding="utf-8")
        active_path.write_text(active_original.replace(old, new, 1), encoding="utf-8")
        try:
            _code, output, failed = test_run()
            if failed:
                killed += 1
                print(f"KILLED {index}: {name}")
            else:
                survived = True
                print(f"SURVIVED {index}: {name}")
                sys.stderr.write(output)
        finally:
            restore()

    print(f"{len(selected)} mutants, {killed} killed.")
    if survived:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
