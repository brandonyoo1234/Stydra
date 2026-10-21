# w68 spec: a calm voice tutor around the whiteboard, and the w67 live-test fixes

Builds on w66 SPEC.md (sections 1-6, 8) and w67 SPEC67.md. No route, price,
allowance, quota or model change beyond B. No live model call. Colour: the
existing tokens (`S.*`, `var(--primary)` etc.) as they are (w70 softens them).
Before-PNGs: `~/.stydra-waves/w68/before/{idle,board}-{360,1280}.png` (the
360 board shot also shows the hidden tutor sheet: captureBeyondViewport
artefact; take after-shots with the viewport only, plus one full page).

## A. /voice-tutor layout (app/voice-tutor/page.tsx; logic and hooks unchanged)

Phone, 360x740 and 390 (one column, 16px gutters, no sideways scroll):
```
[logo 44px]  [pack picker pill, flex-1, max 280]          <- top bar, 56px
Tutor replies 2/10 this month ▬▬▬                         <- Free only (UsageMeter), + amber quota box at the cap
┌──────────── board stage (w 100%, min-h 240) ─────────┐
│ no board: the tutor's last sentence, 18px, prose ink   │
│           or, idle, voiceTutor.stageIdle               │
│ board:    <TutorBoard/> + its own 44px controls        │
│           (prev / pause-play / next / replay, Step n/N)│
└────────────────────────────────────────────────────────┘
        ● Listening…            <- THE state indicator (role="status")
        "what the student is saying" (italic, max 2 lines)
        [TextTutorOffer when micBlocked]
   [ End 48px ]   [  TALK / STOP 72px circle  ]           <- control dock
▸ Conversation (details/summary, closed; last 4 turns)    <- AiDownNote inside
```
1280: the same single column, centred, max-width 640 (the AI tutor rail keeps
its own right side); stage min-h 360; nothing else moves.

**The one indicator.** A pill: 8px dot + the existing status text (`shownStatus`,
`role="status"`, the only live region). Idle: muted dot, `voiceTutor.tapToStart`
(en text changes to "Tap the button to talk", all ten locales). Listening:
primary dot with one slow opacity pulse (respects prefers-reduced-motion).
Thinking: muted dot, "Thinking…". Speaking: primary dot, steady. No other
moving thing on the screen besides the board.

**Controls.** One big circle button (72px, `rounded-full`, primary fill, icon
mic / stop, its accessible name `t(orb.labelKey)`, `onClick={handleOrbClick}`,
`disabled={!orb.press}`): it IS today's orb (same OrbAction contract,
tests/orb-action.test.ts). End: 48px ghost button, shown only while `active`,
`toggleSession`, `voiceTutor.endSession` as visible text. Before a session the
big button starts it (orb press "toggleSession") and the separate
"Start talking" btn-glow button goes (key removed if unused). Board pause /
replay are the board's own controls under the board (44px, already pinned).

**Removed on this screen.** TutorOrb, SoundWave, the `soundBar`/`fadeUp`
keyframes, the orb's tinted halo, `btn-glow`, the red tinted End button, the
"▾" glyph (use `Icon` chevron), the "You"/"Tutor" labels above each bubble
(alignment says it), and the visible "Voice Tutor" h1 text (h1 stays, `sr-only`).
Keys that become unused leave all ten dictionaries; the key count line in
HANDOFF-CONVERSION.md follows (tests/docs.test.ts).

**What stays, and what pins it** (`grep -l voice-tutor/page tests/`: 36 files):
mic-blocked + TextTutorOffer (voice-tutor-mic-blocked, mic-cleanup,
tutor-mic-prefetch); the no-speech panel with BrowserHint under `inAppBrowser`
and the TikTok/IG UA paths (webview, notes-webview-exit, voice-qualified);
walls and meter (plan-wall, plan-unknown, tutor-not-padlocked, quota tests,
ai-down-screens/notice, transcript-announced); board gating and speech sync
(tutor-board, speech-left, barge-in, reply-stopped, orb-action); locales
(i18n, i18n-vars, docs). A test that pinned removed markup is rewritten to
pin the new markup with equal strength, never deleted.

## B1. Parser: prose after BOARD is kept; the text wins (lib/whiteboard/reply.ts)

`splitBoardReply(text) -> { prose, json, trailing }`:
- the LAST line whose trimmed start is `BOARD:`; earlier BOARD lines leave the prose (unchanged);
- after the marker (fence tolerated), `json` is the FIRST balanced `{...}`
  (string- and escape-aware brace match); unbalanced -> the rest as today (parse fails);
- `trailing` = everything after that object (fence closer dropped), trimmed;
- `prose` = before + (trailing ? "\n\n" + trailing : ""): the reply's text whole, JSON out.
`takeBoard`: the board is kept only when `trailing` is "" or ONE closing
question (one paragraph, <= 240 chars, ends with "?"). Any other trailing
prose means the model kept explaining after drawing (w67 p2 corrected itself
there), so **the board is dropped and the student gets the whole text**
(text wins). Truncation and empty-prose rules of SPEC67 3 unchanged.
Pinned by hand-written replies: the w67 p2 incline reply (correction kept,
board dropped, "does slide" in the text), x2 (question kept, board kept),
a `}` inside a JSON string, a fenced board followed by a question, no trailing.

## B2. Prompt rule changes (BOARD_RULE, both kinds)

Add, as short lines: chemistry working (balancing, moles) is in the "only when"
list; numbers are JSON numbers, never quoted; force `size` is relative 1-5
(equal forces equal size), newtons go in `label`; a body on a slope sends
`surface:"incline"` and `incline`, and always the normal force; draw the
figure once in step 1, later steps only write, label, highlight, underline or
box; targets and refs are names, never coordinates or descriptions; settle
the answer before writing: the reply and the board give the same final
answer, and nothing comes after the BOARD line. /solve: the last-line rule
becomes "the final answer is the last line of the solution; the BOARD line,
when there is one, comes after it" when `board === true` (unchanged otherwise).
Budget: BOARD_RULE("chat") <= 3,300 chars (2,756 now, so at most ~+140 input
tokens), examples unchanged, no new example; expected extra output stays at or
under w67's ~220 tokens on a board turn (fewer re-drawn figures). Pinned by
length tests; the next live test measures it.

## B3. Drawing fixes (lib/whiteboard, components/whiteboard)

1. `_` subscripts the rest of the word: the following run of letters, digits
   and further `_` (drawn as spaces): `W_parallel` -> W, sub "parallel";
   `f_s_max` -> f, sub "s max"; `x_1` unchanged; `^` unchanged.
2. A row never breaks between a number and the unit after it (a token of
   1-5 letters, or `°`, `%`, `m/s²`-style tokens) nor right after an operator.
3. Tick labels clear every curve and grid stroke (place by the label boxes,
   flip side or skip a middle label; ends kept) and draw with a bg halo.
4. Forces: on floor/incline the normal force is always drawn (added as `N`,
   size = weight's, x cos(incline) on a slope, when none is given); the body
   label never crosses an arrow (placed by place.ts against arrow boxes).
5. Validator: numeric strings coerce to numbers; `incline` without `surface`
   means incline; force sizes over 10 are scaled so the largest is 5 (newtons sent as sizes).
6. "Step n of N" stays on one line at 360; ring/box padding uses textWidth
   so rings do not clip "cm" and the box clears "13" (if time).
7. Session 77: the typed tutor mounts each board ONCE (rail when the rail
   media matches and it is open; sheet otherwise).

## B4. Ledger
`npm run ai-spend`: rows with route `board` are not calls and cost nothing;
they are left out of calls/dollars and reported as one "boards drawn" count.
