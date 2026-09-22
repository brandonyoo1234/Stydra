/**
 * Which routes need a session, and where to send someone who hasn't got one.
 *
 * This list used to live inside app/loading-wrapper.tsx, where the gate that
 * reads it lives. It moved here because a second reader appeared —
 * tests/public-exits.test.ts — and a list copied into the test is a list that
 * agrees with the app right up until somebody adds a route. That is the exact
 * failure the wrapper's own `showsSplash` docblock was written about: two lists
 * of the same thing had already stopped agreeing, and nine public pages spent
 * 750ms invisible because of it. One list, two readers.
 */

/**
 * Routes that need a session, listed by hand.
 *
 * [app/dashboard/page.tsx] said "the signed-out case is handled by the redirect
 * in the layout" for some time. There was no such redirect. Every screen in this
 * list did its own `if (!userData.user) return` from inside a load effect, which
 * left `loading` true — so a signed-out visitor opening /friends, /profile,
 * /knowledge or /leaderboard got the word "Loading…" and nothing else, forever.
 * No error, no sign-in link, no way to tell whether the app was broken or they
 * were.
 *
 * A list of what's protected rather than a list of what's public, deliberately.
 * The inverse defaults every new page to protected, and the day someone adds a
 * marketing or SEO page and forgets to register it, Googlebot — which is signed
 * out, always — gets bounced to /auth and the page leaves the index. Failing
 * that way to save a line of registration is a bad trade. Getting this list
 * wrong in the other direction just leaves a new app screen behaving exactly as
 * every screen here did before, which is the situation this replaces.
 */
export const PROTECTED_ROUTES = [
  "/dashboard", "/deepdive", "/friends", "/knowledge", "/leaderboard",
  "/notes", "/onboarding", "/pack", "/podcast", "/profile", "/quiz",
  "/review", "/settings", "/solve", "/upload", "/voice-tutor", "/weak-spots",
];

/*
 * /upgrade is deliberately not on that list any more (live#5). It was, and it
 * is the only page in this product that names a price with a button under it:
 * every stranger an advert paid for, every classmate a pack was shared with
 * and every reader who simply wanted to know what it costs was bounced to a
 * sign-in form instead of shown the prices. A pricing page that requires an
 * account to read is a pricing page nobody reads.
 *
 * Nothing on it needs a session to render — the cards are the landing page's
 * own table — and the two controls that do need one say so: the checkout links
 * become "create an account" links carrying the plan that was pressed, because
 * lib/checkout.ts hangs the buyer's id on the URL and a checkout opened by
 * nobody is a payment that lands on nobody. It keeps its `robots: index:false`
 * layout: reachable is not the same as indexed, and the public pricing story
 * for a search engine is still the table on /#pricing.
 */

/** Whether opening `pathname` without a session ends at /auth. */
export function needsSession(pathname: string) {
  return PROTECTED_ROUTES.some((r) => pathname === r || pathname.startsWith(r + "/"));
}

/**
 * Where a "back to the app" link on a *public* page should point.
 *
 * Three of them pointed at /dashboard unconditionally: the two on /feedback,
 * which the landing page footer links to, and the one on the /invite/[token]
 * failure card — shown to the classmate a dead invite link was for, who by
 * definition hasn't got an account yet. All three are on pages a signed-out
 * stranger reaches, and all three named a route the gate above bounces. So the
 * button labelled "Back to studying" delivered a sign-in wall, and on the invite
 * page it was the only control on the screen.
 *
 * `/` is the answer for anyone, because the homepage already asks this question
 * itself: app/landing-page.tsx renders SignedInHome when there's a session and
 * the marketing page when there isn't. A link here can be wrong about the
 * session — /feedback renders its nav before the auth lookup lands — and still
 * land everybody somewhere real. That is why the fallback is the homepage and
 * not /auth: sending a signed-in student to a sign-in form is the same bug
 * pointed the other way.
 */
export function backToAppHref(signedIn: boolean): string {
  return signedIn ? "/dashboard" : "/";
}

/** A control that leaves a screen: where it goes, and what it may call itself. */
export type Exit = { href: string; labelKey: string };

/**
 * The one control on the crash screen that is a way out.
 *
 * app/error.tsx renders wherever a render throws, which is every public page in
 * the funnel — the landing page, /try, an invite, a shared pack, the three SEO
 * pages — and it offered two controls: "Try again" and "My packs". Retry
 * re-fetches and re-renders the segment that just threw, so for anything
 * deterministic it produces this same screen again. That leaves one exit, and
 * it named /dashboard, which the gate in app/loading-wrapper.tsx bounces to
 * /auth. A stranger whose first look at Stydra crashed was offered a sign-in
 * form as the only way off it.
 *
 * app/not-found.tsx keeps a bare "My packs" and is right to: it has "Back to
 * home" beside it, so the reader with no account still has somewhere to go.
 * That difference is the whole of this bug, and it was sitting in the two
 * exemptions in tests/public-exits.test.ts, one sentence apart.
 *
 * `null` means nobody has looked yet — the server render, and the first paint
 * before the hint lands — and it answers as signed out, because the signed-out
 * answer is the one that is right for everybody.
 */
export function crashExit(signedIn: boolean | null): Exit {
  // "My packs" is a promise, so it is only made to someone who has some.
  return signedIn === true
    ? { href: backToAppHref(true), labelKey: "errors.myPacks" }
    : { href: backToAppHref(false), labelKey: "common.backHome" };
}

/**
 * Whether the reader arrived on a shared-pack link.
 *
 * Read by the 404 (app/not-found-view.tsx), which is where a dead share link
 * lands: app/share/[share_id]/page.tsx calls `notFound()` when the id has been
 * revoked or was never one. The person holding that link is the opposite of
 * the reader the 404 was written for. They have no account — being sent a link
 * that opens without one is the whole point of `/share/` — so "your packs are
 * safe" names something they do not have, and "My packs" is a sign-in form for
 * an account they never made.
 *
 * `/share` on its own counts. A link cut short by the app it was pasted into
 * is one of the two ways to get here, and it lands on a path with no id, which
 * is no more a page than a revoked one is.
 *
 * `/shared-notes` does not, and that is the reason this is a function rather
 * than a `startsWith` written at the call site: a prefix test on `/share` is
 * right until somebody adds a route whose name begins with it, and then a page
 * with nothing to do with sharing starts telling its readers a link they never
 * followed has been taken down.
 */
export function isSharePath(pathname: string | null | undefined): boolean {
  return pathname === "/share" || (pathname?.startsWith("/share/") ?? false);
}
