"use client";

import { useSyncExternalStore } from "react";
import type { UploadMode } from "@/lib/upload-mode";
import { scrollBehavior } from "@/lib/reduced-motion";

/**
 * /upload's notes box, within reach of a new account on a small phone.
 *
 * Onboarding sends every new account here, and on a 320x568 phone the box sat
 * entirely under the bottom nav: between the tab row and the box are the photo
 * line, the topic line and — for an account that owns no pack — the no-notes
 * sentence and the ready-made pack button. The one control that looked like it
 * would help, the bright green "Paste notes" tab, was already the active one,
 * and pressing it did nothing anyone could see.
 */

/**
 * What a press on one of /upload's three tabs does.
 *
 * - `"switch"` — another tab: change the input, as tabs always have.
 * - `"focus"` — the notes tab while it is already showing the notes box: put
 *   the caret in the box and bring it on screen. Nothing is cleared; the press
 *   is "where do I paste?", not "start again".
 * - `"closeTopic"` — the notes tab while the topic entry is open in the box's
 *   place: what the entry's own way back, "I have something to paste after
 *   all", does — close it, keeping the topic typed so far — and then the box
 *   gets the caret as with `"focus"`.
 */
export function tabPress(mode: UploadMode, key: UploadMode, topicOpen: boolean): "switch" | "focus" | "closeTopic" {
  if (key !== mode || key !== "text") return "switch";
  return topicOpen ? "closeTopic" : "focus";
}

/**
 * Below Tailwind's `sm` (640px) — the width at which /upload stacks its rows.
 * Here the ready-made pack offer is drawn under the notes box and its Generate
 * row instead of above them, so the box the student came for is what arrives
 * on screen. Onboarding made the same offer a screen earlier; the student who
 * reached /upload chose the notes path.
 */
export const BELOW_SM_QUERY = "(max-width: 639.98px)";

function belowSmQuery(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null;
  return window.matchMedia(BELOW_SM_QUERY);
}

function subscribeBelowSm(onChange: () => void): () => void {
  const mq = belowSmQuery();
  if (!mq) return () => {};
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

const belowSmNow = () => belowSmQuery()?.matches ?? false;
// The server has no viewport: it draws the `sm`-and-up order, and the client
// corrects on hydration. The offer waits on a client read (`ownsPack`), so it
// is not on screen in that first frame either way.
const notBelowSmOnServer = () => false;

/**
 * True below `sm`, kept live through rotation. One answer for both places the
 * offer can go, so exactly one of them draws it: it writes a pack, and two
 * mounted buttons that both claim it — one merely hidden by CSS — is one more
 * than this screen can afford.
 */
export function useBelowSm(): boolean {
  return useSyncExternalStore(subscribeBelowSm, belowSmNow, notBelowSmOnServer);
}

/**
 * The caret in the notes box, and the box on screen. `preventScroll` on the
 * focus and then one scroll of our own, to the middle: focus alone scrolls
 * only as far as the box's nearest edge, which on a phone can leave it under
 * the bottom nav. Smooth unless they asked for less movement — see
 * lib/reduced-motion.ts for why that is `scrollBehavior()` and not "smooth".
 */
export function bringIntoReach(box: HTMLElement | null): void {
  if (!box) return;
  box.focus({ preventScroll: true });
  box.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
}

/**
 * A tab label split into its emoji and its words, for the phone tab row.
 *
 * Every locale writes the three tab labels as one emoji, a space and the
 * words ("📝 Paste notes", "📷 Foto / archivo"). From `sm` up they stay one
 * line, as they always were. Below `sm` the row is a three-segment control
 * and each segment stacks the emoji over the words, which may wrap inside
 * their third of the 288px row: on a 320px phone the old wrapping row of
 * pills took two or three rows in es, fr, pt, de and si and, with the heading
 * above it, put the notes box a new account came for under the bottom nav.
 *
 * Only a leading token with no letter or digit in it counts as the icon, so a
 * label a translator writes without one comes back whole, as words.
 */
export function tabFace(label: string): { icon: string; text: string } {
  const whole = label.trim();
  const m = /^(\S+)\s+(\S[\s\S]*)$/u.exec(whole);
  if (!m || /[\p{L}\p{N}]/u.test(m[1])) return { icon: "", text: whole };
  return { icon: m[1], text: m[2] };
}
