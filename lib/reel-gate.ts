/**
 * The hero reel, held while nobody can see it.
 *
 * lib/preview-reel.ts hands the landing page a frame thirteen times every nine
 * seconds for as long as the page is open, and the page set state on each one.
 * The panel is on the first screen and the page under it is some 13,000 px
 * long, so for most of a visit — the pricing, the questions, the footer — the
 * reel was re-rendering and Framer was animating a window scrolled far out of
 * view: about an eighth of a slow phone's core, taken from the scrolling.
 *
 * This sits between the reel and the state. The reel's timers keep their
 * schedule, which costs nothing; what stops is the frame reaching React. The
 * last frame held back is kept, so the moment the panel is back on screen it
 * shows the beat the reel is on now rather than the one it was on when it left.
 *
 * `REEL_END` always goes through. It is what a settled kit is given once
 * (reduced motion, or a `motion` chunk that failed), and that has to land
 * whether or not the window is in view. The reel's own last beat is the same
 * object, so an off-screen panel takes it once and rests on the finished pack:
 * setting state to the value it already holds is not a render.
 *
 * On screen until told otherwise, so a browser with no IntersectionObserver,
 * or one that has not reported yet, plays the reel as before.
 * tests/landing-reel-offscreen.test.ts.
 */
import { REEL_END, type ReelFrame } from "@/lib/preview-reel";

export type ReelGate = {
  /** What the reel calls with each frame. */
  show: (frame: ReelFrame) => void;
  /** What the observer calls: whether any of the panel is in the viewport. */
  seen: (onScreen: boolean) => void;
};

export function reelGate(apply: (frame: ReelFrame) => void): ReelGate {
  let onScreen = true;
  let held: ReelFrame | null = null;
  return {
    show(frame) {
      if (!onScreen && frame !== REEL_END) {
        held = frame;
        return;
      }
      held = null;
      apply(frame);
    },
    seen(now) {
      onScreen = now;
      if (!now || !held) return;
      const frame = held;
      held = null;
      apply(frame);
    },
  };
}
