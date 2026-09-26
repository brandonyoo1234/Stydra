"use client";

import { useEffect, useState, type ComponentType, type CSSProperties, type ReactNode } from "react";
import type { MotionValue } from "motion/react";
import { whenIdle } from "@/lib/route-warm";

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
 * components that use it swap their still kit for the live one.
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

/** The props `motion` keeps for the DOM, in the order they were given, with the style last. */
function domProps(props: KitProps): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key in props) {
    if (key === "style" || key === "initial" || key === "animate" || key === "exit") continue;
    out[key] = props[key as keyof KitProps];
  }
  out.style = stillStyle(props.style, props.initial);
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
  Config: PassThrough,
  Presence: PassThrough,
  Div: StillDiv,
  Span: StillSpan,
  P: StillP,
  Li: StillLi,
};

/**
 * The still kit on the server and at hydration, and `motion`'s own once the
 * browser is idle.
 *
 * Idle rather than on mount, so the chunk does not compete with the page's own
 * scripts for a slow connection — `whenIdle` is the same deferral the rest of
 * the app's warm-ups use, including its answer for Safari, which has no
 * `requestIdleCallback`. A failed download leaves the still picture standing,
 * which is a complete frame of the drawing and no worse than a reader with
 * reduced motion sees.
 */
export function useMotionKit(): MotionKit {
  const [kit, setKit] = useState<MotionKit>(STILL_KIT);
  useEffect(() => {
    let alive = true;
    const cancel = whenIdle(() => {
      import("./motion-live").then(
        (m) => {
          if (alive) setKit(m.MOTION_KIT);
        },
        () => {},
      );
    });
    return () => {
      alive = false;
      cancel();
    };
  }, []);
  return kit;
}
