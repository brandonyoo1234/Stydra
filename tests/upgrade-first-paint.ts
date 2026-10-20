/**
 * Reading /upgrade's server HTML the way the first paint does: which buy
 * links and silhouettes are in it, and which of them each guess the layout's
 * script can make leaves standing. Shared by tests/upgrade-first-paint-buy
 * and its yearly twin.
 */
import assert from "node:assert/strict";

export type Tag = { classes: string[]; href: string; view: string | null };

function attr(tag: string, name: string): string | null {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return m ? m[1].replace(/&amp;/g, "&") : null;
}

function read(tag: string): Tag {
  return {
    classes: (attr(tag, "class") ?? "").split(/\s+/).filter(Boolean),
    href: attr(tag, "href") ?? "",
    view: attr(tag, "data-billing-view"),
  };
}

/** Every <a> in the markup. */
export function anchors(html: string): Tag[] {
  return [...html.matchAll(/<a\s[^>]*>/g)].map((m) => read(m[0]));
}

/** The buy buttons' sleeping silhouettes. */
export function silhouettes(html: string): Tag[] {
  return [...html.matchAll(/<span\s[^>]*role="button"[^>]*aria-disabled="true"[^>]*>/g)].map((m) => read(m[0]));
}

/** Where a signup link brings the reader back to, as plan and period. */
export function arrivesWith(href: string): { plan: string | null; billing: string | null } {
  const back = new URLSearchParams(new URL(href, "http://x").searchParams.get("redirect")?.split("?")[1] ?? "");
  return { plan: back.get("plan"), billing: back.get("billing") };
}

/** What the layout's script, and the pending script, can leave on <html>. */
export type Guess = { auth: "in" | "out" | null; pending: boolean };
export const GUESSES: Guess[] = [
  { auth: "out", pending: false },
  { auth: "out", pending: true },
  { auth: "in", pending: false },
  { auth: "in", pending: true },
  { auth: null, pending: false },
  { auth: null, pending: true },
];

/**
 * The selectors the page's arbitrary variants compile to, each as the guess it
 * matches. A class naming <html> in any other way fails, so a variant that is
 * edited is noticed here rather than silently matching nothing.
 */
const VARIANTS: Record<string, (g: Guess) => boolean> = {
  "[html[data-auth=in]_&]:hidden": (g) => g.auth === "in",
  "[html:not([data-auth])_&]:hidden": (g) => g.auth === null,
  "[html[data-auth-pending]_&]:hidden": (g) => g.pending,
  "[html[data-auth=out]:not([data-auth-pending])_&]:hidden": (g) => g.auth === "out" && !g.pending,
};

export function hiddenOn(tag: Tag, g: Guess): boolean {
  return tag.classes.some((c) => {
    if (!c.startsWith("[html")) return false;
    const rule = VARIANTS[c];
    assert.ok(rule, `an unknown guess variant: ${c}`);
    return rule(g);
  });
}

/** The links stand only on a plain "out"; the silhouettes everywhere else. */
export function assertExactlyOneStands(links: Tag[], skeletons: Tag[]): void {
  assert.ok(links.length > 0 && skeletons.length > 0);
  for (const g of GUESSES) {
    const stranger = g.auth === "out" && !g.pending;
    for (const link of links) {
      assert.equal(!hiddenOn(link, g), stranger, `${link.href}: shown=${!stranger} on ${JSON.stringify(g)}`);
    }
    for (const s of skeletons) {
      assert.equal(!hiddenOn(s, g), !stranger, `a silhouette shown=${stranger} on ${JSON.stringify(g)}`);
    }
  }
}
