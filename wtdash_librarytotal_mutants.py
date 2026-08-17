#!/usr/bin/env python3
"""Mutation suite for the library-total rule.

THE RULE
    A screen may print how many things are in a list only once it has read the
    list; and a *total* -- a claim about all of them -- only once that read
    landed in full. Until then there is no number, not a zero.

Each mutant below restores some part of the defect: the header counting the
array in hand, the total starting out as a number, the gate coming off, the
read's `complete`/`error` stopping being consulted, or a retry leaving the
previous attempt's total standing over the next read.

Usage:
    python3 wtdash_librarytotal_mutants.py          # all mutants
    python3 wtdash_librarytotal_mutants.py 4        # just mutant #4
"""

import os
import re
import signal
import subprocess
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
DASH = "app/dashboard/page.tsx"
LOG = os.path.join(ROOT, "wtdash_librarytotal_mutants.log")

# (name, path, old, new)
MUTANTS = [
    (
        "header counts the array in hand again",
        DASH,
        '{t("dashboard.totalPacks", { count: packTotal })}',
        '{t("dashboard.totalPacks", { count: packs.length })}',
    ),
    (
        "gate comes off the header entirely",
        DASH,
        "{packTotal !== null && (",
        "{true && (",
    ),
    (
        "gate asks whether it is known but draws when it is not",
        DASH,
        "{packTotal !== null && (",
        "{packTotal === null && (",
    ),
    (
        "the total starts out as a zero instead of unknown",
        DASH,
        "const [packTotal, setPackTotal] = useState<number | null>(null);",
        "const [packTotal, setPackTotal] = useState<number | null>(0);",
    ),
    (
        "a truncated read is counted as a whole library",
        DASH,
        "setPackTotal(packsRes.complete && !packsRes.error ? owned.length : null);",
        "setPackTotal(!packsRes.error ? owned.length : null);",
    ),
    (
        "a failed read is counted as a whole library",
        DASH,
        "setPackTotal(packsRes.complete && !packsRes.error ? owned.length : null);",
        "setPackTotal(packsRes.complete ? owned.length : null);",
    ),
    (
        "either half of the read's word is good enough",
        DASH,
        "setPackTotal(packsRes.complete && !packsRes.error ? owned.length : null);",
        "setPackTotal(packsRes.complete || !packsRes.error ? owned.length : null);",
    ),
    (
        "the read's word is ignored altogether",
        DASH,
        "setPackTotal(packsRes.complete && !packsRes.error ? owned.length : null);",
        "setPackTotal(owned.length);",
    ),
    (
        "the branches are the wrong way round",
        DASH,
        "setPackTotal(packsRes.complete && !packsRes.error ? owned.length : null);",
        "setPackTotal(packsRes.complete && !packsRes.error ? null : owned.length);",
    ),
    (
        "a retry leaves the failed attempt's total standing",
        DASH,
        "    setPackTotal(null);\n    setReloadKey((k) => k + 1);",
        "    setReloadKey((k) => k + 1);",
    ),
    (
        "a retry restarts the read and reasserts the old total",
        DASH,
        "    setPackTotal(null);\n    setReloadKey((k) => k + 1);",
        "    setPackTotal(packTotal);\n    setReloadKey((k) => k + 1);",
    ),
]

FAIL_LINE = re.compile(r"^✖")


def read(path):
    with open(os.path.join(ROOT, path), encoding="utf-8") as fh:
        return fh.read()


def write(path, text):
    with open(os.path.join(ROOT, path), "w", encoding="utf-8") as fh:
        fh.write(text)


def check_anchors():
    bad = []
    for i, (name, path, old, _new) in enumerate(MUTANTS):
        n = read(path).count(old)
        if n != 1:
            bad.append("  #%d %s: anchor occurs %d times in %s" % (i, name, n, path))
    if bad:
        print("anchor pre-flight failed:")
        print("\n".join(bad))
        sys.exit(1)
    print("anchors ok: %d mutants, each anchored exactly once" % len(MUTANTS))


def run_suite():
    """Returns (exit_code, failing_lines, raw_output)."""
    proc = subprocess.run(
        ["npm", "test"],
        cwd=ROOT,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    out = proc.stdout
    fails = [ln for ln in out.splitlines() if FAIL_LINE.match(ln)]
    return proc.returncode, fails, out


def main():
    only = None
    if len(sys.argv) > 1:
        only = int(sys.argv[1])

    check_anchors()

    log = open(LOG, "w", encoding="utf-8")

    def say(msg):
        print(msg)
        log.write(msg + "\n")
        log.flush()

    say("baseline: running the suite unmutated")
    exit_code, fails, output = run_suite()
    if exit_code != 0 or fails or "ℹ fail 0" not in output:
        say("BASELINE IS RED -- refusing to run:")
        if fails:
            for ln in fails:
                say("  " + ln)
        else:
            say("  npm test exited %d without a clean failure summary" % exit_code)
        log.close()
        sys.exit(1)
    say("baseline green")

    killed = 0
    ran = 0
    for i, (name, path, old, new) in enumerate(MUTANTS):
        if only is not None and i != only:
            continue
        original = read(path)
        assert original.count(old) == 1, "anchor moved under us: #%d" % i
        restored = {"done": False}

        def restore(*_args):
            if not restored["done"]:
                write(path, original)
                restored["done"] = True

        prev_term = signal.signal(signal.SIGTERM, lambda *_a: (restore(), sys.exit(1)))
        prev_int = signal.signal(signal.SIGINT, lambda *_a: (restore(), sys.exit(1)))
        try:
            write(path, original.replace(old, new, 1))
            ran += 1
            _exit_code, fails, _out = run_suite()
            if fails:
                killed += 1
                say("KILLED   #%d %s" % (i, name))
                for ln in fails[:6]:
                    say("           by %s" % ln.strip())
            else:
                say("SURVIVED #%d %s" % (i, name))
        finally:
            restore()
            signal.signal(signal.SIGTERM, prev_term)
            signal.signal(signal.SIGINT, prev_int)

    say("")
    say("%d mutants, %d killed." % (ran, killed))
    log.close()
    sys.exit(0 if killed == ran else 1)


if __name__ == "__main__":
    main()
