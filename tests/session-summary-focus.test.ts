/**
 * The end of a study session, which nobody was told about.
 *
 * Every study surface in this app finishes the same way: the last card is
 * rated, the last question answered, and the block holding the button that was
 * just pressed is replaced by a summary — "Session complete", a tally, and on
 * /review a streak line and, when a write failed, "one of your ratings didn't
 * save". The control the student pressed is inside the block that goes away,
 * so focus is destroyed with it and falls to `<body>`.
 *
 * That is four surfaces: the daily review and the mistake journal (both
 * `components/ReviewSession.tsx`), the pack's study overlay and its recall
 * overlay, and the quiz results. A keyboard user's next Tab after finishing a
 * session started again from the top of the document — past the skip link, the
 * nav, the language selector, the tutor sidebar — to reach a "Back to
 * dashboard" link that was two elements away from where they had been standing.
 * A screen reader user heard nothing at all: the page's middle was swapped out
 * underneath a reading cursor that had not moved, so the session simply stopped
 * responding, and the sentence saying a rating had been lost was never read.
 *
 * The app already knew how to do this. /feedback focuses its thank-you heading
 * when the form it replaces unmounts, /reset-password focuses its "done"
 * heading, and `lib/focus-on-arrival.ts` was written for exactly this shape on
 * the AI screens (tests/answer-announced.test.ts). The study sessions — the
 * thing this product is for — were the four that never got it.
 *
 * Focus goes to the summary's heading rather than to the panel: reading out
 * "Session complete" is the right amount to say, the tally is the next thing
 * under the cursor, and the next Tab lands on the panel's own buttons.
 *
 * WCAG 2.4.3 Focus Order (A) is the ordering half of this; what happens here is
 * the other failure, focus destroyed outright.
 *
 * The list of study surfaces is derived from the study day they each log, not
 * typed out, so a fifth one fails this file the day somebody writes it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, sources, tag } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { START } from "../lib/review-session";
import { NOTHING_RATED, deckProgress } from "../lib/study-deck";

/** Every .tsx under app/ and components/, comments already gone. */
function screens(): [string, string][] {
  return sources()
    .filter(([rel]) => rel.endsWith(".tsx") && !rel.startsWith("lib/"))
    .map(([rel, raw]) => [rel, withoutComments(raw)] as [string, string]);
}

const SCREENS = screens();

// ── The surfaces, and what each one's summary is ───────────────────────────

type Summary = {
  /**
   * The state the summary is drawn from. False on the first render, always.
   * Two summaries in one file may share a name — the pack's overlays both call
   * theirs `showSummary` — so the check below counts matches rather than
   * settling for one, and a second overlay cannot ride on the first one's hook.
   */
  flag: string;
  /** The ref the hook hands back, attached to the summary's heading. */
  ref: string;
  /**
   * What that heading renders, so the check finds the right one of them. The
   * pack's two headings now name the finished session and the paused one in a
   * ternary, so the marker is the finished half — which is still unique per
   * overlay, and is still the sentence the student hears read out.
   */
  marker: string;
  why: string;
};

const SUMMARIES: Record<string, Summary[]> = {
  "components/ReviewSession.tsx": [
    {
      flag: "finished",
      ref: "doneRef",
      marker: "{completionTitle}</h1>",
      why:
        "the three rating buttons are gone the moment the last one is pressed, and this " +
        "panel is where the daily review and the mistake journal both end up.",
    },
  ],
  "app/pack/[id]/page.tsx": [
    {
      flag: "showSummary",
      ref: "doneRef",
      marker: '{passDone ? t("pack.sessionComplete") : t("pack.sessionPaused")}',
      why:
        "the study overlay's ratings unmount themselves writing this summary — and " +
        "since Exit draws the same panel mid-session, it is now reached on purpose too.",
    },
    {
      flag: "showSummary",
      ref: "doneRef",
      marker: '{done ? t("pack.recallComplete") : t("pack.sessionPaused")}',
      why: "and Next on the recall overlay's last card does the same thing.",
    },
  ],
  "app/quiz/[id]/page.tsx": [
    {
      flag: "finished",
      ref: "scoreRef",
      marker: "{result.score}/{result.total}",
      why: "the results replace the question block the Finish button lived in.",
    },
  ],
};

/** Every screen that runs a study session — which is every screen that logs one. */
function studySurfaces(): string[] {
  return SCREENS.filter(([, code]) => code.includes("logStudySession(")).map(([rel]) => rel).sort();
}

test("every screen that runs a study session is on this list", () => {
  // Derived rather than typed. A study surface that doesn't log the day isn't
  // one — the streak, the heatmap and the dashboard's "studied today" all read
  // that row — so this is the same set by a different name, and a fifth
  // surface joins it by existing.
  assert.deepEqual(studySurfaces(), Object.keys(SUMMARIES).sort());
});

// ── The rule ───────────────────────────────────────────────────────────────

/** The opening tag of the heading immediately before `at`. */
function headingAt(code: string, at: number): { name: string; open: string } {
  let best = -1;
  for (const m of code.matchAll(/<h[1-6]\b/g)) {
    if (m.index > at) break;
    best = m.index;
  }
  assert.notEqual(best, -1, "no heading before this summary at all");
  return { name: code.slice(best + 1, best + 3), open: tag(code, best) };
}

test("every study session hands focus to the summary that replaces it", () => {
  for (const [file, summaries] of Object.entries(SUMMARIES)) {
    const code = withoutComments(src(file));
    assert.match(code, /from "@\/lib\/focus-on-arrival"/, `${file} doesn't move focus at all`);
    for (const s of summaries) {
      // Counted, not matched: where two overlays in one file draw their
      // summaries from same-named state, one hook call must not answer for both.
      const wants = summaries.filter((o) => o.flag === s.flag && o.ref === s.ref).length;
      const focuses = [...code.matchAll(
        new RegExp(`const ${s.ref} = useFocusOnArrival<\\w+>\\(${s.flag}\\);`, "g"))];
      assert.equal(focuses.length, wants,
        `${file}: ${focuses.length} of ${wants} summaries drawn from \`${s.flag}\` focus themselves — ${s.why}`);
      const at = code.indexOf(s.marker);
      assert.notEqual(at, -1, `${file}: ${s.marker} is no longer what this summary heads`);
      const { open } = headingAt(code, at);
      assert.match(open, new RegExp(`ref=\\{${s.ref}\\}`), `${file}: ${s.why}`);
    }
  }
});

test("a summary is reached, never opened on", () => {
  // The hook fires on a false → true transition and is seeded with the value at
  // mount, so a flag that is already true when the surface renders announces
  // nothing at all — the summary would be silent again, in the one state where
  // it looks fixed in the source. Each flag is checked against the thing it is
  // actually computed from.
  assert.equal(START.finished, false, "a review session starts on its summary");
  for (const total of [1, 7, 40]) {
    assert.equal(
      deckProgress(NOTHING_RATED, total).left,
      total,
      "a study overlay with nothing rated yet counts as finished",
    );
  }
  const quiz = withoutComments(src("app/quiz/[id]/page.tsx"));
  assert.match(quiz, /const \[finished, setFinished\] = useState\(false\);/);
  const pack = withoutComments(src("app/pack/[id]/page.tsx"));
  assert.match(pack, /const \[done, setDone\] = useState\(false\);/);
});

// ── And the general rule the four of them are instances of ─────────────────

/**
 * Anything the app moves focus to, anywhere in the tree.
 *
 * Four ways a ref becomes a focus target in a file: the arrival hook, its
 * rescue sibling (the quiz hands focus to Next when answering disables the
 * four options), the full-screen dialog hook, and a plain `ref.current?.focus()`
 * — which is what /feedback and /reset-password use, and what the four
 * summaries above should have been doing all along. Derived per file, so a
 * sixth mechanism written tomorrow is covered by the last of those the moment
 * it calls `.focus()`.
 */
function focusTargets(code: string): string[] {
  const refs = new Set<string>();
  for (const m of code.matchAll(/const (\w+) = use(?:FocusOnArrival|FocusRescue|FullscreenDialog)</g)) refs.add(m[1]);
  for (const m of code.matchAll(/(\w+)\.current\??\.focus\??\.?\(\)/g)) refs.add(m[1]);
  return [...refs];
}

/** Elements a browser focuses on its own, so `tabIndex` is not the question. */
const NATIVE = new Set(["input", "textarea", "select", "button", "a", "Link"]);

test("what the app moves focus to can take it, and says what it is", () => {
  const broken: string[] = [];
  let checked = 0;
  for (const [rel, code] of SCREENS) {
    for (const ref of focusTargets(code)) {
      for (const m of code.matchAll(new RegExp(`ref=\\{${ref}\\}`, "g"))) {
        const start = code.lastIndexOf("<", m.index);
        const open = tag(code, start);
        const name = /^<([A-Za-z][\w.]*)/.exec(open)?.[1] ?? "";
        const line = code.slice(0, start).split("\n").length;
        const where = `${rel}:${line} <${name} ref={${ref}}>`;
        checked++;
        if (NATIVE.has(name)) continue;
        // Without this, `.focus()` on it does nothing whatever and the student
        // stays on <body> with the page rearranged silently around them.
        if (!/tabIndex=\{-1\}/.test(open)) { broken.push(`${where} cannot be focused`); continue; }
        // And a name, or focus lands somewhere that announces nothing. A
        // heading is its own name; anything else has to borrow one.
        if (/^h[1-6]$/.test(name)) continue;
        if (/aria-label=/.test(open)) continue;
        const by = /aria-labelledby="([\w-]+)"/.exec(open);
        if (!by) { broken.push(`${where} has no name`); continue; }
        if (!code.includes(`id="${by[1]}"`)) broken.push(`${where} is named by ${by[1]}, which nothing renders`);
      }
    }
  }
  assert.deepEqual(broken, []);
  // The scan finding nothing would pass the assert above and prove nothing.
  assert.ok(checked >= 12, `only ${checked} focus targets found — the scan stopped seeing them`);
});
