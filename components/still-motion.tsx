"use client";

import { useEffect, useState, type ComponentType, type CSSProperties, type ReactNode } from "react";
import type { MotionValue } from "motion/react";
import { whenIdle } from "@/lib/route-warm";
import { prefersReducedMotion } from "@/lib/reduced-motion";

/**
 * The landing page's two animated drawings, before the animation library has
 * arrived.
 *
 * `motion` is about 54 KB compressed, and it used to sit in `/`'s own chunk: the
 * last script to finish on a phone, so every link on the page — the hero's
 * "try it" included — waited for it before it could be hydrated, and on slow
 * mobile data that was about ten seconds after the page had painted. None of
 * what it does is needed for the first frame. The hero window's opening beat is
 * a still picture, and the scroll story at progress 0 is a still picture too.
 *
 * So the drawings are written once against a kit of elements and rendered with
 * this one first. Each still element prints exactly the inline style `motion`
 * would have printed on the server — so the HTML is byte-for-byte what it was,
 * hydration has nothing to reconcile, and there is nothing for the eye to see
 * when the real elements replace these a moment later. `motion` itself comes in
 * on its own chunk once the page is idle (see `useMotionKit`), and the
 * components that use it swap their still kit for the live one — or, for a
 * reader who has asked for less motion and for a download that never lands,
 * for a settled one that draws the finished frame without moving to it.
 *
 * Why a swap and not `next/dynamic`: a lazy boundary around server-rendered
 * content is only safe while nothing above it changes, and the language
 * provider in the root layout re-renders every consumer on mount. A dehydrated
 * boundary that sees a context change before its code has arrived throws its
 * server HTML away and shows the fallback — a blank hero, which is worse than a
 * slow one.
 */

/** A scroll-linked value held at one number: what the live value reads before anyone scrolls. */
export class Still {
  constructor(readonly value: number) {}
  get(): number {
    return this.value;
  }
}

export const still = (value: number) => new Still(value);

/** Either half of a scrubbed value: the live one, or the number it starts at. */
export type Scrubbed = MotionValue<number> | Still;

/** An `initial` / `animate` / `exit` target. */
export type Pose = Record<string, number>;

export type KitProps = {
  className?: string;
  style?: Record<string, unknown>;
  initial?: Pose;
  animate?: Pose;
  exit?: Pose;
  "aria-hidden"?: boolean;
  children?: ReactNode;
};

export type KitElement = ComponentType<KitProps>;

export type MotionKit = {
  /** True once the elements are `motion`'s own and will actually move. */
  live: boolean;
  /** True when the elements will never move, and so are drawn where they come to rest — see `SETTLED_KIT`. */
  settled?: boolean;
  Config: ComponentType<{
    reducedMotion?: "user" | "always" | "never";
    transition?: Record<string, unknown>;
    children?: ReactNode;
  }>;
  Presence: ComponentType<{ mode?: "sync" | "wait" | "popLayout"; children?: ReactNode }>;
  Div: KitElement;
  Span: KitElement;
  P: KitElement;
  Li: KitElement;
};

/*
 * What follows is `motion`'s own server render, restated for the handful of
 * keys these drawings use. Read from motion-dom 12: raw style values are copied
 * first, in the order they were written; then every animatable value — the
 * style's MotionValues and transform keys, and then `initial`'s keys — in that
 * order; and the transform keys are not printed one by one but folded into one
 * `transform`, in a fixed order, with the ones at their default left out.
 * tests/still-motion.test.ts renders both kits and holds them to the same HTML.
 */
const TRANSFORM_ORDER = [
  "transformPerspective", "x", "y", "z", "translateX", "translateY", "translateZ",
  "scale", "scaleX", "scaleY", "rotate", "rotateX", "rotateY", "rotateZ", "skew", "skewX", "skewY",
] as const;
const TRANSFORMS = new Set<string>(TRANSFORM_ORDER);
const ALIAS: Record<string, string> = {
  x: "translateX", y: "translateY", z: "translateZ", transformPerspective: "perspective",
};
const unitOf = (key: string) =>
  key.startsWith("scale") ? "" : key.startsWith("rotate") || key.startsWith("skew") ? "deg" : "px";

function transformOf(latest: Record<string, unknown>): string {
  let out = "";
  for (const key of TRANSFORM_ORDER) {
    const value = latest[key];
    if (typeof value === "number") {
      if (value === (key.startsWith("scale") ? 1 : 0)) continue;
      out += `${ALIAS[key] ?? key}(${value}${unitOf(key)}) `;
    } else if (typeof value === "string") {
      if (parseFloat(value) === 0) continue;
      out += `${ALIAS[key] ?? key}(${value}) `;
    }
  }
  return out.trim() || "none";
}

/** The inline style `motion` prints on the server for this `style` and `initial`. */
export function stillStyle(style: Record<string, unknown> = {}, initial?: Pose): CSSProperties {
  const out: Record<string, unknown> = {};
  const latest: Record<string, unknown> = {};
  for (const key in style) {
    const value = style[key];
    if (value instanceof Still) latest[key] = value.value;
    else if (TRANSFORMS.has(key)) latest[key] = value;
    else out[key] = value;
  }
  if (initial) for (const key in initial) latest[key] = initial[key];
  let transformed = false;
  for (const key in latest) {
    if (TRANSFORMS.has(key)) {
      transformed = true;
      continue;
    }
    const value = latest[key];
    // `opacity` is the one animatable non-transform key here, and `motion`
    // clamps it on the way out.
    out[key] = key === "opacity" && typeof value === "number" ? Math.min(1, Math.max(0, value)) : value;
  }
  if (transformed) out.transform = transformOf(latest);
  return out as CSSProperties;
}

/**
 * The props `motion` keeps for the DOM, in the order they were given, with the
 * style last — drawn at `pose`, which is `initial` unless the caller says
 * otherwise.
 */
function domProps(props: KitProps, pose: Pose | undefined = props.initial): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key in props) {
    if (key === "style" || key === "initial" || key === "animate" || key === "exit") continue;
    out[key] = props[key as keyof KitProps];
  }
  out.style = stillStyle(props.style, pose);
  return out;
}

function StillDiv(props: KitProps) {
  return <div {...domProps(props)} />;
}
function StillSpan(props: KitProps) {
  return <span {...domProps(props)} />;
}
function StillP(props: KitProps) {
  return <p {...domProps(props)} />;
}
function StillLi(props: KitProps) {
  return <li {...domProps(props)} />;
}
function PassThrough({ children }: { children?: ReactNode }) {
  return <>{children}</>;
}

export const STILL_KIT: MotionKit = {
  live: false,
  settled: false,
  Config: PassThrough,
  Presence: PassThrough,
  Div: StillDiv,
  Span: StillSpan,
  P: StillP,
  Li: StillLi,
};

/** Where an element comes to rest: its `initial` pose with `animate` laid over it. */
const restingPose = (props: KitProps): Pose | undefined =>
  props.initial || props.animate ? { ...props.initial, ...props.animate } : undefined;

function SettledDiv(props: KitProps) {
  return <div {...domProps(props, restingPose(props))} />;
}
function SettledSpan(props: KitProps) {
  return <span {...domProps(props, restingPose(props))} />;
}
function SettledP(props: KitProps) {
  return <p {...domProps(props, restingPose(props))} />;
}
function SettledLi(props: KitProps) {
  return <li {...domProps(props, restingPose(props))} />;
}

/**
 * The kit for a drawing that is not going to move: every element drawn where
 * its entrance ends, with nothing taking it there.
 *
 * The still kit is not that, and cannot stand in for it. It prints each
 * element's `initial` pose, and an entrance's initial pose is invisible —
 * `opacity: 0` — which is right for a first frame `motion` is about to take
 * over and wrong for every frame `motion` never arrives for. The hero's cards,
 * mounted on the still kit, stay at opacity 0 for good.
 */
export const SETTLED_KIT: MotionKit = {
  live: false,
  settled: true,
  Config: PassThrough,
  Presence: PassThrough,
  Div: SettledDiv,
  Span: SettledSpan,
  P: SettledP,
  Li: SettledLi,
};

/**
 * How long a visitor who has not asked for less motion waits for `motion`
 * before the drawing is shown finished instead.
 *
 * Counted from mount. On slow mobile data (400 kbps, 400 ms, a phone 4× slower
 * than a laptop) the chunk lands about two and a half seconds after the page
 * hydrates, and under one second after it on fast mobile data. This is more
 * than twice the slow figure, so those visitors still get the reel, and only a
 * download that has stalled is given up on.
 */
export const SETTLE_AFTER_MS = 6000;

/** Everything `loadMotionKit` asks of a browser, so a test can be the browser. */
export type KitEnv = {
  reduced: () => boolean;
  load: () => Promise<MotionKit>;
  idle: (fn: () => void) => () => void;
  later: (fn: () => void, ms: number) => () => void;
};

const browserKitEnv: KitEnv = {
  reduced: () => prefersReducedMotion(),
  load: () => import("./motion-live").then((m) => m.MOTION_KIT),
  idle: (fn) => whenIdle(fn),
  later: (fn, ms) => {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
  },
};

/**
 * Decide which kit a drawing ends up with, and hand it to `take` once. Returns
 * the way to stop deciding.
 *
 * - A reader who has asked for less motion is handed the settled kit at once,
 *   and `motion` is never fetched for them. They were only ever going to be
 *   shown the finished drawing, so there is nothing for them to wait for — and
 *   waiting for it is what used to hold their hero blank until the chunk came.
 * - Anyone else gets `motion` once the page is idle rather than on mount, so
 *   the chunk does not compete with the page's own scripts for a slow
 *   connection. `whenIdle` is the deferral the rest of the app's warm-ups use,
 *   including its answer for Safari, which has no `requestIdleCallback`.
 * - A download that fails, or has not landed by `SETTLE_AFTER_MS`, gives the
 *   settled kit instead. The still kit is only a first frame; left standing, it
 *   is a window whose contents sit at opacity 0.
 * - Once settled, a late `motion` is ignored. Swapping it in would remount every
 *   element at its entrance pose and start the reel again from blank notes, in
 *   front of someone who has just been shown the finished pack.
 */
export function loadMotionKit(take: (kit: MotionKit) => void, env: KitEnv = browserKitEnv): () => void {
  if (env.reduced()) {
    take(SETTLED_KIT);
    return () => {};
  }
  let decided = false;
  const decide = (kit: MotionKit) => {
    if (decided) return;
    decided = true;
    stopWaiting();
    take(kit);
  };
  const stopWaiting = env.later(() => decide(SETTLED_KIT), SETTLE_AFTER_MS);
  const stopIdle = env.idle(() => {
    env.load().then(decide, () => decide(SETTLED_KIT));
  });
  return () => {
    decided = true;
    stopIdle();
    stopWaiting();
  };
}

/**
 * `loadMotionKit`, for a drawing that may be on a page nobody is looking at.
 *
 * `/` renders its marketing page, hidden, for the moment it takes to confirm
 * that a returning student is signed in, and the hero in it used to fetch
 * `motion` all the same: 44 kB on mobile data and a 135 KB parse, beside the
 * signed-in home's own chunks, for a reel that is unmounted before it is seen.
 *
 * While `hold` is true nothing is decided at all — no download, no deadline,
 * and no settled kit either, since there is nobody to show a finished drawing
 * to. The decision starts the moment it is called with `hold` false, which is
 * what counts `SETTLE_AFTER_MS` from then: a stored token the server refuses
 * turns that hidden page into the one on screen, and its hero then gets the
 * same six seconds as a hero that was visible from the start, rather than
 * whatever was left of a clock that began while it was hidden.
 */
export function loadMotionKitUnlessHeld(
  hold: boolean,
  take: (kit: MotionKit) => void,
  env: KitEnv = browserKitEnv,
): () => void {
  if (hold) return () => {};
  return loadMotionKit(take, env);
}

/**
 * The still kit on the server and at hydration, and then whichever kit
 * `loadMotionKit` decides on: `motion`'s own, or the settled one.
 *
 * `hold` keeps it on the still kit for as long as it is true; see
 * `loadMotionKitUnlessHeld`. A caller that passes nothing is never held.
 */
export function useMotionKit(hold = false): MotionKit {
  const [kit, setKit] = useState<MotionKit>(STILL_KIT);
  useEffect(() => loadMotionKitUnlessHeld(hold, setKit), [hold]);
  return kit;
}

/**
 * What a drawing does with the kit it has: `play` once it can move, `end` once
 * it is not going to, and nothing while that is still unknown. Returns what
 * `play` returns, so an effect can hand it straight back as its cleanup.
 *
 * Playing on the still kit is what this is for ruling out. Its elements never
 * leave their entrance pose, so every beat of a reel started on it mounts
 * invisible, and the first change of beat is a jump cut rather than the
 * animation it was drawn as.
 */
export function startDrawing(
  kit: MotionKit,
  play: () => () => void,
  end: () => void,
): (() => void) | undefined {
  if (kit.live) return play();
  if (kit.settled) end();
  return undefined;
}
