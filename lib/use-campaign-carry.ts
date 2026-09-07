"use client";

import { useSyncExternalStore } from "react";
import { withCampaign } from "@/lib/attribution";
import { LANG_PARAM } from "@/lib/i18n/config";
import { SITE_ORIGIN } from "@/lib/public-pages";

/**
 * A function that puts this visit's campaign back onto a link leaving the page.
 *
 * The problem it exists for is in `withCampaign`'s docblock: every exit from
 * /try builds a bare `/auth?mode=signup&…`, so the advert that paid for the
 * visit survives the hop only inside `localStorage`, and this funnel's paid
 * traffic arrives in the one kind of browser that can refuse it.
 *
 * WHY IT IS A HOOK AND NOT A FUNCTION CALLED IN RENDER
 *
 * /try is prerendered. Reading `window.location` straight from render would
 * have the server emit `/auth?mode=signup` and the first client render emit
 * `/auth?mode=signup&fbclid=…` — a hydration mismatch on every signup link on
 * the page, which React answers by throwing the tree away and rebuilding it on
 * the client.
 *
 * `useSyncExternalStore` is the primitive for exactly this and says so in its
 * shape: the third argument is the server's answer, used again during
 * hydration so both renders agree, and the real one is read on the pass after.
 * An effect writing state would do the same job while tripping
 * react-hooks/set-state-in-effect, and would deserve to — the search string is
 * a value to be read, not state to be synchronised.
 *
 * The cost is a click landing before hydration, which gets the bare link and
 * loses the campaign exactly as today. Nothing else on the page works in that
 * window either — `carryBlocked`, the stash and the demo's own state are all
 * set in effects — and a link that navigates somewhere real is the right thing
 * to ship into it.
 *
 * `lang` rides along with the campaign parameters and for the same reason. It
 * is not attribution and is not stored as any, but the advert sets it, the
 * same dropped query string loses it, and the visible symptom is worse: /auth
 * resolves the locale again from scratch, so a reader who has just read /try in
 * one language is handed the account form in another.
 */
export function useCampaignCarry(): (href: string) => string {
  const search = useSyncExternalStore(neverChanges, thisVisitsSearch, noSearchYet);
  if (!search) return (href) => href;
  return (href) => withLang(withCampaign(href, search), search);
}

/**
 * The URL a visit arrives on does not change under this page — /try navigates
 * away rather than rewriting its own query — so there is nothing to subscribe
 * to and the unsubscribe is a no-op. Declared at module scope because a new
 * function identity each render is what makes this hook resubscribe forever.
 */
const neverChanges = () => () => {};

/** Returns the same string for the same URL, which is the caching this needs. */
const thisVisitsSearch = () => window.location.search;

/** What the prerender emitted, and so what hydration has to agree with. */
const noSearchYet = () => "";

/**
 * `href` with the visit's `?lang` on it, if it had one and the link doesn't.
 *
 * `SITE_ORIGIN` is the parser's base and never reaches the return — see
 * `withCampaign`, which borrows it for the same reason.
 */
function withLang(href: string, search: string): string {
  try {
    const carried = new URLSearchParams(search).get(LANG_PARAM);
    if (!carried) return href;
    const url = new URL(href, SITE_ORIGIN);
    if (url.searchParams.has(LANG_PARAM)) return href;
    url.searchParams.set(LANG_PARAM, carried);
    return `${url.pathname}?${url.searchParams.toString()}${url.hash}`;
  } catch {
    return href;
  }
}
