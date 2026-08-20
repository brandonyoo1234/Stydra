/**
 * Chrome that pins itself to an edge of the screen, and whether it pays for
 * the edge it pinned to.
 *
 * `top-0` on a fixed or sticky element used to mean the top of the safe area,
 * because the document was not in cover — app/layout.tsx asked for
 * viewport-fit=cover in a hand-written <meta> and Next appended its own
 * viewport tag after it, which discarded the request. Every
 * env(safe-area-inset-*) in the stylesheet resolved to its 0px fallback, so
 * pinning to the physical edge and pinning to the safe edge were the same
 * thing and nothing in the app had to tell them apart.
 *
 * They are no longer the same thing. Measured on the homepage at 375x812 with
 * the four variables driven to an iPhone's portrait insets: the sticky header
 * is 73px tall and its content top is 0, so 59 of those 73 pixels are the
 * status bar, and the logo, the theme switch and Get started are all under the
 * clock. The 2px scroll-progress bar is at 0 too, which is to say invisible.
 *
 * So: an element pinned to an edge spends that edge's inset. This module says
 * which edges a tag pins and which it pays for, and the difference is the bug.
 */
import { block } from "./source-scan";

export type Edge = "top" | "bottom" | "left" | "right";
export const EDGES: Edge[] = ["top", "bottom", "left", "right"];

/** The body of `.token { … }` in a stylesheet, or null if the class is not defined. */
export function ruleFor(css: string, token: string): string | null {
  const m = new RegExp(`(^|[^-\\w.])\\.${token}\\s*\\{`, "m").exec(css);
  return m === null ? null : block(css, m.index + m[0].length - 1);
}

const has = (tag: string, token: string) =>
  new RegExp(`(^|[\\s"'\`])${token.replace(/[-[\]/{}()*+?.\\^$|]/g, "\\$&")}($|[\\s"'\`])`).test(tag);

/**
 * The edges this tag pins itself to.
 *
 * Only when it is positioned: `top-0` on a static element sets nothing, and a
 * responsive prefix (`md:top-0`) is a different question from the one this
 * rule asks — the insets that matter are a phone's.
 *
 * `inset-0` is deliberately not a pin. An element covering the whole viewport
 * is a scrim or a full-bleed panel; reaching the physical edge is the entire
 * point of it, and its contents are placed by its own alignment rather than by
 * the pin.
 */
export function edgesPinned(tag: string): Edge[] {
  if (!has(tag, "fixed") && !has(tag, "sticky")) return [];
  return EDGES.filter((e) => has(tag, `${e}-0`));
}

/** The edges whose inset this tag actually spends, by class or by inline style. */
export function insetsSpent(tag: string): Edge[] {
  const out = new Set<Edge>();
  const pay = (e: Edge) => out.add(e);
  if (has(tag, "safe-top") || has(tag, "safe-top-offset") || tag.includes("var(--safe-top)")) pay("top");
  if (has(tag, "safe-sides") || tag.includes("var(--safe-left)")) pay("left");
  if (has(tag, "safe-sides") || has(tag, "safe-right") || tag.includes("var(--safe-right)")) pay("right");
  if (tag.includes("var(--safe-bottom)")) pay("bottom");
  // The bottom nav's own class carries all three of its edges in globals.css,
  // which is why it names none of them here.
  if (has(tag, "bottom-nav")) { pay("bottom"); pay("left"); pay("right"); }
  return EDGES.filter((e) => out.has(e));
}

/** The rule: nothing. Every edge pinned is an edge paid for. */
export function unspentEdges(tag: string): Edge[] {
  const spent = new Set(insetsSpent(tag));
  return edgesPinned(tag).filter((e) => !spent.has(e));
}
