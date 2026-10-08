# pack-page-prose-and-missed-finish — the pack page prints model markdown raw, and the "missed in the quiz" pass ends generically

Read `_common.md` in this folder first. Two changes in `app/pack/[id]/page.tsx`. Part A matters more; land B only
if A is done and measured.

## A. Summary, concepts and card faces draw markdown literally
Verified on main 6728a457:
- :4038-4039 `{step.heading}` / `{step.content}` and :4068-4069 `{concept.term}` / `{concept.definition}` go
  straight into `<p>` with no cleaner and no line breaks kept. Card faces at ~:441/447 and ~:948/957 likewise.
- The file imports only `stripEmphasis` from lib/markdown-inline (:60) and uses it only in StudyPlanText (:1473-1490).
- Auditor's harness (/pack/4242, 390x844 and 320x568): heading drawn as "### The quadratic formula", content shows
  `**Complete the square**` with stars, three `- ` bullet lines plus a table fold into one run-on paragraph, ko
  shows `**판별식**은`. Screenshot scratchpad/w47/ai/shots/x1-pack.png; script scratchpad/w47/ai/x1.mjs.
- Every other AI surface got a cleaner in w44-w46; this, the first screen a new pack owner reads, did not.
  Frequency on real packs is unproven (the JSON contract forbids fences, not inline emphasis or newlines).

Fix: on the READ-ONLY draw only (the edit inputs at :4026/:4030/:4057/:4061 keep the raw value):
- heading and term through `lineAsProse` / `proseLine` from lib/markdown-inline.ts (read both; use the one that
  drops a leading `#` run and bullets as /solve does);
- content and definition split on "\n", each non-empty line through the same function, drawn as separate lines
  (block spans or `whitespace-pre-line`), same typography classes;
- card question/answer text at the four card-face sites through the same function, line breaks kept.
Call the lib function rather than writing a local regex: another w47 item adds LaTeX handling inside `proseLine`,
and this page gets it for free after the merge. Do not edit lib/markdown-inline.ts.

## B. After fixing the cards a quiz caught, the finish is the generic "Session complete"
- :800-805 the StudyMode summary heading is `pack.sessionComplete`; :873-881 the buttons are Study again | Done.
  `studyDeal.kind === "missed"` (:3281) only sets the header label.
- Harness: quiz 3/5 → "Study the 2 cards you missed" → /pack/101?study=missed&cards=1,3 → rate both → "Session
  complete ... Study again | Done" then the Pro offer (scratchpad/w47-return/en-390-missed-finish2.png).
Fix: pass a `missedFromQuiz` boolean to StudyMode. When set and the pass is done: heading `pack.missedFixed`
("Quiz misses fixed") when no card was rated Forgot, else the plain heading; sub-line `pack.missedFixedSub` ("You
went back over the {total} cards the quiz caught."); primary button becomes a link `pack.retakeQuiz` ("Retake the
quiz") to /quiz/<packId> (min 44 px, btn-glow) with Done beside it; Study again is dropped in this mode only.
Three keys in ten dictionaries. No new animation.

## Owned files
- app/pack/[id]/page.tsx
- the ten dictionaries (shared)
- new tests: tests/pack-summary-prose.test.ts, tests/pack-missed-finish.test.ts

## Reproduce before, measure after
- A: x1.mjs page text. Before: contains `###`, `**Complete the square**`, "- D > 0: two real roots - D = 0".
  After: no `**`, no leading `###`, the three cases on three lines (innerText has "\n" between them); a card face
  with `**Why**` shows "Why". documentElement.scrollWidth stays 390 / 320. Editing a step still shows and saves the
  raw text. Study card height and the 44 px rating row unchanged (w45/w46 measured them).
- B: before/after as above at 320x568 in ko and si; the link's box is 44 px or taller; one Forgot keeps the plain
  heading but still offers the retake. A normal ?study=1 finish is identical to main. CLS 0 on the summary.

## Tests that must fail on main
- Source pins: the four summary fields and the card faces are not printed bare on the read-only draw.
- Source pin: the missed deal passes the flag and the summary links to /quiz/<id> in that mode.

## Do not change
- lib/*, the frozen card prompt, StudyPlanText, the finish burst, run badge, back guard and `leave`/`restart`
  handlers (tests/summary-truth.test.ts pins Keep studying's handler text; tests/pack-study-finish.test.ts pins the
  finish). app/upload, app/notes and components/ExamplePack.tsx draw the same fields raw: leave them, list them.
