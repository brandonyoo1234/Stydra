"use client";

import { AnimatePresence, MotionConfig, motion } from "motion/react";
import type { MotionKit } from "@/components/still-motion";

/**
 * `motion`'s elements behind the kit the landing page's drawings are written
 * against. Reached only through components/motion-live.ts, which `/` loads
 * with `import()` once it is idle — see components/still-motion.tsx. A static
 * import of this file anywhere on the landing page's path puts all of `motion`
 * back in front of its first tap.
 */
export const MOTION_KIT = {
  live: true,
  Config: MotionConfig,
  Presence: AnimatePresence,
  Div: motion.div,
  Span: motion.span,
  P: motion.p,
  Li: motion.li,
} as unknown as MotionKit;
