/**
 * The hero reel that played to an empty room.
 *
 * The landing page's product demo is on its first screen, and the page under
 * it is some 13,000 px long. The reel hands the page a frame thirteen times
 * every nine seconds and the page set state on every one, so a visitor reading
 * the pricing or the footer had the hero re-rendering, and Framer animating
 * it, eleven thousand pixels above the screen: on a signed-out `/` scrolled to
 * the footer, ten idle seconds at a 4x CPU throttle held some 200 DOM writes
 * in a window nobody could see. It was the one page in the app that did not
 * idle.
 *
 * lib/reel-gate.ts stands between the reel and the state. The first group
 * drives it by hand; the second runs the real schedule through it on a fake
 * clock; the last pins that the page wires it to an observer on the window.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { playReel, REEL_BEATS, REEL_CYCLE_MS, REEL_END, REEL_LEAD_MS, type Clock, type ReelFrame } from "../lib/preview-reel";
import { reelGate } from "../lib/reel-gate";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const READING: ReelFrame = REEL_BEATS[1].frame;
const GUIDE: ReelFrame = REEL_BEATS[3].frame;

function gated() {
  const applied: ReelFrame[] = [];
  return { applied, gate: reelGate((frame) => void applied.push(frame)) };
}

test("on screen, every frame reaches the page, and it is on screen until told otherwise", () => {
  const { applied, gate } = gated();
  // Nothing has reported yet: a browser with no IntersectionObserver never will.
  gate.show(READING);
  gate.show(GUIDE);
  assert.deepEqual(applied, [READING, GUIDE]);
  gate.seen(true);
  assert.deepEqual(applied, [READING, GUIDE], "being told it is on screen, with nothing held back, drew a frame");
});

test("off screen, a frame does not reach the page", () => {
  const { applied, gate } = gated();
  gate.seen(false);
  for (const beat of REEL_BEATS) if (beat.frame !== REEL_END) gate.show(beat.frame);
  assert.deepEqual(applied, [], "the hero was re-rendered while it was out of view");
});

test("back on screen, the last frame held back is shown at once, and once", () => {
  const { applied, gate } = gated();
  gate.seen(false);
  gate.show(READING);
  gate.show(GUIDE);
  gate.seen(true);
  assert.deepEqual(applied, [GUIDE], "the window came back on a beat other than the one the reel is on");
  gate.seen(true);
  assert.deepEqual(applied, [GUIDE], "the held frame was shown a second time");
  gate.seen(false);
  gate.seen(true);
  assert.deepEqual(applied, [GUIDE], "a frame already shown was kept and shown again on the next return");
  gate.show(READING);
  assert.deepEqual(applied, [GUIDE, READING], "the reel did not carry on once the window was back");
});

test("a frame shown on screen is not what comes back after a later trip away", () => {
  const { applied, gate } = gated();
  gate.seen(false);
  gate.show(READING);
  gate.seen(true);
  gate.show(GUIDE);
  gate.seen(false);
  gate.seen(true);
  assert.deepEqual(applied, [READING, GUIDE]);
});

test("the finished pack is shown on screen or off: it is what a settled kit is given", () => {
  const { applied, gate } = gated();
  gate.seen(false);
  gate.show(REEL_END);
  assert.deepEqual(applied, [REEL_END], "reduced motion, or a failed chunk, left an out-of-view hero on its first beat");
  // And it is not then undone by an older frame on the way back.
  gate.seen(true);
  assert.deepEqual(applied, [REEL_END]);
});

test("a frame held back before the finished pack does not replace it on the way back", () => {
  const { applied, gate } = gated();
  gate.seen(false);
  gate.show(GUIDE);
  gate.show(REEL_END);
  gate.seen(true);
  assert.deepEqual(applied, [REEL_END]);
});

/** A clock that runs when told to, as tests/preview-reel.test.ts has it. */
function fakeClock() {
  let now = 0;
  let next = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const clock: Clock = {
    setTimer: (fn, ms) => {
      const id = next++;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimer: (id) => void timers.delete(id),
  };
  function advance(ms: number) {
    const end = now + ms;
    for (;;) {
      let due: [number, { at: number; fn: () => void }] | undefined;
      for (const entry of timers) if (entry[1].at <= end && (!due || entry[1].at < due[1].at)) due = entry;
      if (!due) break;
      timers.delete(due[0]);
      now = due[1].at;
      due[1].fn();
    }
    now = end;
  }
  return { clock, advance };
}

test("ten cycles of the real reel out of view set state once, and the return shows the beat it is on", () => {
  const { applied, gate } = gated();
  const { clock, advance } = fakeClock();
  const stop = playReel({ show: gate.show, reduced: false, clock });

  // One second in, at the top of the page: the first beat and the second.
  advance(REEL_LEAD_MS + 1000);
  assert.deepEqual(applied, [REEL_BEATS[0].frame, READING]);

  // Scrolled away for ten cycles. The reel's last beat is `REEL_END` itself,
  // so it lands, and after that there is nothing new to draw: every later
  // `REEL_END` is the same object React already holds, which is not a render.
  gate.seen(false);
  applied.length = 0;
  advance(REEL_CYCLE_MS * 10);
  assert.ok(applied.length > 0, "nothing reached the page at all");
  assert.ok(applied.every((frame) => frame === REEL_END), "a beat other than the finished pack was drawn out of view");
  assert.equal(new Set(applied).size, 1);

  // Back: the reel is one second into a cycle, on "reading".
  applied.length = 0;
  gate.seen(true);
  assert.deepEqual(applied, [READING], "the window came back stale");
  // And it plays on from there.
  advance(REEL_CYCLE_MS);
  assert.equal(applied.length, 1 + REEL_BEATS.length);
  stop();
});

test("the hero's window is watched, and the reel reaches its state only through the gate", () => {
  const page = withoutComments(src("app/landing-page.tsx"));
  // The reel is given `show`, pinned by tests/still-motion.test.ts. That name
  // was the state's own setter; it is the gate's door now.
  assert.doesNotMatch(page, /,\s*show\s*\]\s*=\s*useState/, "the reel is handed the raw state setter");
  assert.match(page, /\[\{ phase, stepCount, cardCount \}, setFrame\] = useState<ReelFrame>\(REEL_BEATS\[0\]\.frame\);/);
  assert.match(page, /const \[gate\] = useState\(\(\) => reelGate\(setFrame\)\);/);
  assert.match(page, /const show = useEffectEvent\(\(frame: ReelFrame\) => gate\.show\(frame\)\);/);
  assert.equal(page.match(/\bsetFrame\b/g)?.length, 2, "the frame is set somewhere other than through the gate");
  // One observer, on the window's own root, telling the gate what it sees and
  // let go of when the hero unmounts.
  assert.equal(page.match(/new IntersectionObserver\(/g)?.length, 1);
  assert.match(page, /new IntersectionObserver\(\(entries\) => gate\.seen\(entries\[entries\.length - 1\]\.isIntersecting\)\);/);
  assert.match(page, /io\.observe\(el\);\s*return \(\) => io\.disconnect\(\);/);
  // Set up by the element's own ref callback, so the observer follows the
  // window when the live kit replaces the still one. Watching `ref.current`
  // from an effect that runs once leaves it holding an element that is no
  // longer in the page, which is never in view: the reel then never plays.
  assert.match(
    page,
    /const panel = useCallback\(\s*\(el: HTMLDivElement \| null\) => \{\s*if \(!el \|\| typeof IntersectionObserver === "undefined"\) return;\s*const io = new IntersectionObserver/,
  );
  assert.doesNotMatch(page, /panel\.current/);
  assert.match(page, /<div ref=\{panel\} aria-hidden className="overflow-hidden"/);
  assert.equal(page.match(/gate\.seen\(/g)?.length, 1);
});
