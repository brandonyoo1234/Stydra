/**
 * Where the pack editor's Cancel and Save ride, and what they must not sit on.
 *
 * Save used to live in the header beside the title and nowhere else. Editing
 * the last card of a 12-card pack left it 1285px above a 1280x720 screen, and
 * 37,745px above on a 180-card pack; on a phone the two buttons took the
 * title's own row and left the title field 71px wide in Sinhala at 320px.
 *
 * So they are a bar after the last card that sticks to the foot of the screen
 * until the student scrolls down to it (components/PackEditBar.tsx). Unlike
 * /upload's "Start studying" bar (lib/study-bar.ts) it never hides while a
 * field has focus: Save is the one press an editor cannot be without. The
 * page moves instead, so the field being typed in is above the bar.
 */
import { isTyping, navCovers } from "@/lib/study-bar";

/** Clear air between the field being typed in and the top of the bar. */
export const FIELD_GAP = 12;

/**
 * How far above the screen's foot the bar rides: over the phone tab bar when
 * one is drawn, and over whatever the fixed strips hold (lib/bottom-reserve.ts).
 */
export function editBarBelow(navTop: number | null, viewport: number, reserve: number): number {
  return navCovers(navTop, viewport) + Math.max(0, Math.round(reserve));
}

export type Span = { top: number; bottom: number };

/**
 * Pixels to scroll the page down by so a focused field stops being under the
 * bar; 0 when it is clear of it already.
 *
 * A field entirely below the bar's top is not under a riding bar at all — the
 * bar is where it sits in the page, after the last card, and the field is
 * part of the bar or below it. And the page never scrolls a field's own top
 * off the screen to free its bottom.
 */
export function coveredBy(field: Span, bar: Span, gap: number = FIELD_GAP): number {
  if (field.top >= bar.top) return 0;
  const over = field.bottom + gap - bar.top;
  if (over <= 0) return 0;
  return Math.max(0, Math.round(Math.min(over, field.top)));
}

type Listens = {
  addEventListener(type: string, fn: () => void): void;
  removeEventListener(type: string, fn: () => void): void;
};
type Boxed = { getBoundingClientRect(): Span };
type Field = Boxed & { tagName: string; isContentEditable?: boolean; type?: string };

/** What the bar reads and listens to: the browser's, or a test's stand-ins. */
export type EditBarEnv = {
  win: Listens & {
    innerHeight: number;
    visualViewport?: Listens | null;
    getComputedStyle(el: Boxed): { display: string };
    scrollBy(x: number, y: number): void;
  };
  doc: Listens & {
    querySelector(selector: string): Boxed | null;
    activeElement: Field | null;
    documentElement: { style: { scrollBehavior: string } };
    body: object;
  };
  /** MutationObserver: the reserve at the page's foot is a style on the body. */
  Observer: new (changed: () => void) => {
    observe(target: object, options: { attributes: boolean; attributeFilter: string[] }): void;
    disconnect(): void;
  };
  /** lib/bottom-reserve.ts's `bottomReserved`. */
  reserved: () => number;
  /** The bar's own element, once it is drawn. */
  bar: () => (Boxed & { contains(other: object | null): boolean }) | null;
  /** Takes the pixels the bar rides above the screen's foot. */
  setBelow: (px: number) => void;
};

/**
 * Places the bar and keeps it placed; returns what undoes the listening.
 *
 * The bar is placed once here, before anything fires. A phone that opens the
 * editor and never turns or resizes sends none of these events, and a bar left
 * at 0 sits behind the tab bar: Save and Cancel drawn where no thumb reaches
 * them. tests/pack-edit-phone.test.ts runs this against stand-ins, which is
 * why it is here and not inside the component's effect.
 */
export function watchEditBar(env: EditBarEnv): () => void {
  const { win, doc } = env;
  const place = () => {
    const nav = doc.querySelector("nav.bottom-nav");
    const shown = nav && win.getComputedStyle(nav).display !== "none" ? nav.getBoundingClientRect() : null;
    env.setBelow(editBarBelow(shown ? shown.top : null, win.innerHeight, env.reserved()));
  };
  // The field a student just put the cursor in, moved out from under the
  // bar. A tap scrolls nothing by itself when any of the field is showing.
  const uncover = () => {
    const el = env.bar();
    const field = doc.activeElement;
    if (!el || !field || el.contains(field) || !isTyping(field)) return;
    const by = coveredBy(field.getBoundingClientRect(), el.getBoundingClientRect());
    if (by <= 0) return;
    // No `behavior` in the call: tests/motion-safe-scroll.test.ts keeps every
    // scroll's manner in one place. The page scrolls smoothly by its
    // stylesheet, and a field sliding out while the keyboard opens is a
    // moving target, so the root is held at "auto" for this one jump.
    const root = doc.documentElement;
    const was = root.style.scrollBehavior;
    root.style.scrollBehavior = "auto";
    win.scrollBy(0, by);
    root.style.scrollBehavior = was;
  };
  place();
  win.addEventListener("resize", place);
  win.visualViewport?.addEventListener("resize", place);
  doc.addEventListener("focusin", uncover);
  const reserve = new env.Observer(place);
  reserve.observe(doc.body, { attributes: true, attributeFilter: ["style"] });
  return () => {
    win.removeEventListener("resize", place);
    win.visualViewport?.removeEventListener("resize", place);
    doc.removeEventListener("focusin", uncover);
    reserve.disconnect();
  };
}
