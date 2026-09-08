# The prompt to paste

Copy everything between the lines into a **new Claude Code session started in
`/Users/brandon/stydra-video`**, and attach the Ad 1 footage in the same message.

---

I'm building three Meta ads for Stydra (AI study app) and I'm sending you the
raw footage in three batches. **This message is batch 1 of 3.**

## STAGING — read this before you do anything

Attached now: **Ad 1** — my talking takes (4–5 of them, untrimmed) plus one
screen recording of the app.

**Do not edit, cut, or build anything yet.** After this message:

1. Copy my files into `public/`, watch/inspect them, and tell me back: the
   duration, resolution and fps of each file, which take has the best delivery
   and why, and the exact timestamps in the screen recording where the paste
   happens, where cards first appear, and where a card flips. Flag anything
   unusable (blown audio, out of focus, demo error on screen).
2. Then **stop and wait.** Say "ready for Ad 2." Ask me nothing else.
3. I'll send Ad 2. Do the same: inspect, report, **stop, wait.**
4. I'll send Ad 3. Do the same: inspect, report, **stop, wait.**
5. Only after I confirm all three are in do you write any Remotion code.

The reason for the wait is that all three ads share one caption system and one
export spec. If you design it around Ad 1 alone, Ads 2 and 3 will look like a
different account made them, and I lose the ability to read the test — three
ads that look inconsistent are testing style, not concept.

## The project

- Remotion 4.0.478 at `/Users/brandon/stydra-video`. Compositions in `src/`,
  registered in that project's `Root.tsx`. Footage goes in its `public/`.
- Render: `npx remotion render <CompId> out/<CompId>.mp4 --overwrite`
- Preview: `npm start`
- `ffmpeg` IS installed at `/usr/local/bin/ffmpeg` — use it freely for probing
  and frame extraction. (An old note in memory says there's no ffmpeg. That
  note is stale; verify with `ffmpeg -version` and trust the terminal.)
- **Composition ids cannot contain underscores** — a-z A-Z 0-9 and `-` only.
- macOS TCC gotcha: literal `/Users/brandon/Desktop/x.mov` paths often fail with
  "No such file" even when the file exists. A tilde glob like
  `~/Desktop/Screen\ Recording*` works. Copy with Swift
  `Data(contentsOf:).write(to:)` if `cp` is blocked.
- There are ~30 existing compositions in this repo from an older organic-content
  push. **Do not reuse them and do not copy their style.** They were built for
  a different job and they are much busier than these ads should be. Start
  clean.

## The three ads

All three point at `stydra.xyz/try` and promise exactly one thing: paste your
notes, get six flashcards, free, no signup. Nothing else is claimed.

- **Ad 1 "Four times"** (~13s) — me to camera, then the screen recording covers
  the middle while my voice keeps running, then back to me.
- **Ad 2 "Colouring"** (~9s) — me to camera, highlighter in the first frame,
  contrarian line, deadpan.
- **Ad 3 "Nine hours"** (~10s) — me in the scene at a desk, **never looking at
  the lens**, silent, no voiceover. Captions carry it.

## Do NOT make this look AI-made

This is the part I care about most. These need to look like a person edited
them in twenty minutes, not like a template rendered them. Every item below is
banned:

- Zoom punches, scale pulses or shake on cuts
- Whoosh / ding / swoosh / riser sound effects of any kind
- Word-by-word karaoke captions that pop, bounce, scale or change colour
- Emoji anywhere
- Multi-colour, gradient, or thick-outlined caption text
- Animated backgrounds, gradient meshes, floating particles, confetti, glows
- Circles, arrows, or highlight sweeps drawn over the UI to point at things
- Progress bars, countdown timers, timers of any kind
- Any transition that isn't a hard cut — no dissolve, whip pan, glitch, RGB
  split, iris, letterbox reveal
- Ken Burns pan/zoom on static footage
- Background music under my voice
- An intro logo card or animated logo of any kind
- Captions that paraphrase me instead of quoting me exactly

If you catch yourself adding something because the cut "feels empty," stop.
Empty is correct. The footage is the ad.

## What good looks like

- **Hard cuts only.** Cut *on* a word, mid-phrase — not in the silence between
  sentences. Cutting in the gap is what makes an edit feel like an edit.
- **Original audio only**, unbroken across the whole ad. In Ad 1 my voice runs
  continuously underneath while the picture cuts to the screen recording — the
  audio must not have a seam there. No music bed. (Ad 3 is silent by design;
  leave quiet room tone rather than pure digital silence.)
- **No dead air at the head.** Frame 1 is already my face mid-expression. No
  fade in, no black frame, no static pose, no breath before the first word.
- **Full bleed.** No borders, no rounded corners, no letterboxing, no drop
  shadow on the screen recording. It fills the frame.
- **The screen recording must be readable at phone size.** Crop in until the
  flashcard text is legible on a 6-inch screen. If a viewer can't read it, that
  second is wasted and you should cut it shorter instead of showing more.
- **An end frame is fine here.** These are paid ads bought on the click, not
  organic posts — 1 to 1.5 seconds of plain text, same font as the captions,
  reading `stydra.xyz/try — free, no signup`. Static. No animation on it.

## Caption spec — one system, all three ads

- Heavy sans, white. Use a real weight (700–800), not a synthesised bold.
- **Phrase-timed, not word-timed.** 2–4 words on screen at a time, appearing as
  a whole phrase and holding until the next one replaces it. No per-word
  animation.
- Timed to my actual audio within ~80ms. Late captions are the single most
  common tell of a cheap edit. Read the timings off the waveform, don't guess.
- Legibility: a soft dark shadow or a subtle scrim behind the text. Not a thick
  black stroke.
- **Safe zone:** keep captions below 250px from the top and above 400px from
  the bottom of the 1080×1920 frame, so Instagram's own UI doesn't cover them.
- Verbatim quotes of what I said. If a take has a stumble in it, caption the
  stumble.
- Ad 3 is silent, so its captions are the whole script and can sit a little
  larger and more centred — but same font, same colour, same treatment.

## Export

1080×1920, 30fps, H.264, ~10 Mbps. One file per ad, named
`ad1-fourtimes.mp4`, `ad2-colouring.mp4`, `ad3-ninehours.mp4` in `out/`.

## Before you tell me it's done

Render each ad, then extract frames with ffmpeg and **actually look at them** —
at minimum frame 1, the first cut, and the last frame of each. Check that
frame 1 has my face in it, that captions are inside the safe zone, and that the
screen recording is readable. Tell me what you saw. Don't report a render as
finished on the basis that the command exited 0.
