/**
 * Fetching the screen a visitor is about to be sent to, while they are still
 * on the one before it.
 *
 * Every step of the paid path is a client-side navigation, and on a phone on
 * mobile data each one paid for the next page's code at the moment it was
 * pressed: /auth's "Sign up" waited on /onboarding's chunks after the signup
 * reply had already come back, and onboarding's sample-pack button waited on
 * /pack/[id]'s, about 72 KB, after the pack had already been saved. Neither
 * needs to. The press is seconds away in both places — an address and a
 * password to type, a username to accept — so the code can be in the cache
 * before it happens.
 *
 * What Next will fetch ahead depends on the route, and the docs say so
 * (node_modules/next/dist/docs/01-app/02-guides/prefetching.md):
 *
 *     |                | Static page     | Dynamic page                 |
 *     | Prefetched     | Yes, full route | No, unless loading.js        |
 *
 * /onboarding, /upload, /claim and /dashboard are static, so a plain
 * `router.prefetch(href)` brings their payload and their chunks. /pack/[id] is
 * dynamic with no loading.js, and a plain prefetch of it brings the route tree
 * and nothing else. The documented way past that is Link's `prefetch={true}` —
 * "The full route will be prefetched for both static and dynamic routes"
 * (…/02-components/link.md) — and `router.prefetch` takes the same thing as
 * `{ kind: "full" }` in its typed options, though the useRouter page documents
 * only `onInvalidate`. It still needs an id, and the pack's id doesn't exist
 * until the press has inserted it. It doesn't need the *right* id: the page is
 * a client component that reads its pack in the browser, so every id's payload
 * names the same chunks, and fetching one id's payload fetches the code every
 * id runs. `/pack/0` is the id: `packIdFrom` refuses 0, so it is never anybody's
 * pack, and the payload the server builds for it reads nothing.
 *
 * Never with Save-Data on. A visitor who asked their browser to spend less
 * data did not ask for pages they might not open.
 */
import type { useRouter } from "next/navigation";
import type { AuthIntent } from "@/lib/auth-intent";
import { safeInternalPath, signupDestination } from "@/lib/safe-path";

type AppRouter = ReturnType<typeof useRouter>;
type PrefetchOptions = NonNullable<Parameters<AppRouter["prefetch"]>[1]>;

/** The one thing a warm needs from the router, so a test can hand it a fake. */
export type Prefetcher = { prefetch(href: string, options?: PrefetchOptions): void };

/**
 * A route to fetch ahead, and whether it is dynamic and needs the full payload
 * — or code the next screen imports lazily, which no route prefetch brings,
 * fetched by calling its own loader and warmed once under `chunk`.
 */
export type RouteTarget = { href: string; full?: boolean };
export type WarmTarget = RouteTarget | { chunk: string; load: () => unknown };

/**
 * Next's own value for a full prefetch. The enum it belongs to is not exported
 * from anywhere public, and its members are the strings themselves.
 */
const FULL_PREFETCH = { kind: "full" } as unknown as PrefetchOptions;

/** Whether the browser has been asked to save data (Chrome's Lite mode and kin). */
export function saveDataOn(nav: unknown): boolean {
  if (!nav || typeof nav !== "object") return false;
  const connection = (nav as { connection?: { saveData?: unknown } | null }).connection;
  return connection?.saveData === true;
}

/** Only for resolving a path against; never fetched. */
const PAGE_ORIGIN = "https://page.invalid";

/**
 * Whether `href` is a page of this app, and so a thing to prefetch.
 *
 * Both destinations here come out of the address — /auth's `?redirect=` and
 * onboarding's `?next=` — through `safeInternalPath`, the sanitiser both
 * screens already apply before they navigate. That keeps a rooted,
 * same-origin path, which is enough to go to after a press and not enough to
 * fetch ahead of one: `/auth?redirect=/api/generate` is a same-origin path,
 * and with an address typed the warm asked the router to prefetch it. So the
 * same sanitiser first, and then what proxy.ts's matcher calls a page:
 * nothing under /api/ or /_next/, and no dot in the path. Read as the server
 * will — dot segments resolved and escapes decoded, so `/upload/../api/x` and
 * `/%61pi/x` are the routes they name — and refused when it can't be read.
 * The query is not the path: `/onboarding?next=%2Fapi%2Fx` is onboarding.
 */
export function isPagePath(href: string | null | undefined): href is string {
  const path = safeInternalPath(href);
  if (path === null || path !== href) return false;
  let pathname: string;
  try {
    const url = new URL(path, PAGE_ORIGIN);
    if (url.origin !== PAGE_ORIGIN) return false;
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return false;
  }
  return !/^\/(?:api|_next)(?:\/|$)/i.test(pathname) && !pathname.includes(".");
}

/** What a target is warmed once under: its address, or its chunk's name. */
function targetId(target: WarmTarget): string {
  return "chunk" in target ? target.chunk : target.href;
}

function currentNavigator(): unknown {
  return typeof navigator === "undefined" ? undefined : navigator;
}

/**
 * A warm that fetches each route at most once for as long as it lives.
 *
 * Once, because the callers are effects that run again on every keystroke,
 * and a second prefetch of a route already in the cache is still a call into
 * the router's queue for nothing.
 */
export function createWarmer(nav: () => unknown = currentNavigator) {
  const warmed = new Set<string>();
  return function warm(router: Prefetcher, targets: readonly WarmTarget[]): string[] {
    if (saveDataOn(nav())) return [];
    const sent: string[] = [];
    for (const target of targets) {
      // A route is fetched only if it is a page — see `isPagePath` — whoever
      // built the list.
      if (!("chunk" in target) && !isPagePath(target.href)) continue;
      const id = targetId(target);
      if (warmed.has(id)) continue;
      warmed.add(id);
      try {
        if ("chunk" in target) target.load();
        else if (target.full) router.prefetch(target.href, FULL_PREFETCH);
        else router.prefetch(target.href);
      } catch {
        // A prefetch is an optimisation. The press still navigates.
      }
      sent.push(id);
    }
    return sent;
  };
}

/** The page-lifetime warm the screens share, so a route warmed on /auth isn't warmed again on /onboarding. */
export const warmRoutes = createWarmer();

/**
 * Where /auth's button sends this visitor, once they have started typing.
 *
 * Nothing before the address has something in it. A visitor who hasn't typed
 * yet may be about to leave, and the page's own first load is still using the
 * connection. After it, the destination the press will push: onboarding for a
 * new account (or /claim, which does its own onboarding), carrying `?redirect=`
 * through as `?next=` — so the screen after onboarding is fetched too — and
 * the redirect or the dashboard for a log-in.
 *
 * Pages only (`isPagePath`): a redirect to anything else is still where the
 * press goes, and is not fetched ahead of it — a log-in to one warms nothing,
 * and a signup warms onboarding alone.
 */
export function authWarmTargets(intent: AuthIntent, redirect: string | null, email: string): RouteTarget[] {
  if (!email.trim()) return [];
  const hrefs = intent === "login" ? [redirect ?? "/dashboard"] : [signupDestination(redirect)];
  if (intent !== "login" && redirect && !hrefs.includes(redirect)) hrefs.push(redirect);
  return hrefs.filter(isPagePath).map((href) => ({ href }));
}

/** An id no pack has, for fetching the code every pack page runs. */
export const PACK_CODE_HREF = "/pack/0";

/**
 * Where onboarding sends a new account next. With a `?next=` that is the only
 * place: the save forwards there and step 2 never shows. Without one it is
 * step 2's two ways out — the sample pack, whose id the press itself creates,
 * so its code is fetched under an id that belongs to nobody, and /upload,
 * which the "create" button and the topic box both open.
 *
 * Wherever it is, it draws the tutor chrome: app/loading-wrapper.tsx mounts
 * it on every signed-in screen but this one and /auth, and imports it lazily,
 * so no route prefetch brings it. Measured on the sample pack, its ~25 KB
 * arrived after the press alongside the pack's own reads. `tutorChrome` is
 * that module's loader, passed in because only its own `import()` is sure to
 * name the chunks the mount will ask for.
 *
 * A `?next=` that is not a page (`isPagePath`) is dropped from the list, not
 * fetched: it is still where the save forwards, but a route prefetch of
 * `/api/generate` is a request to an endpoint, not a page warmed. The tutor
 * chrome is kept all the same. It is our own code and reads nothing, and the
 * screen such a `next` most often ends on is a signed-in one that draws it —
 * the not-found page, which app/loading-wrapper.tsx wraps like any other.
 * Dropping the whole list for one bad parameter was a cold tutor on that
 * screen, for nothing.
 */
export function onboardingWarmTargets(next: string | null, tutorChrome: () => unknown): WarmTarget[] {
  const chrome: WarmTarget = { chunk: "tutor-chrome", load: tutorChrome };
  if (next) return isPagePath(next) ? [{ href: next, full: next.startsWith("/pack/") }, chrome] : [chrome];
  return [{ href: PACK_CODE_HREF, full: true }, { href: "/upload" }, chrome];
}

type IdleHost = {
  requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
  setTimeout: (cb: () => void, ms: number) => number;
  clearTimeout: (handle: number) => void;
};

/**
 * Run `fn` once the main thread has nothing else to do, and return a cancel.
 *
 * Safari has no `requestIdleCallback`, and Instagram's browser on an iPhone is
 * Safari, so the fallback is the path most of the paid traffic takes: a short
 * timer, which at least lets the render that scheduled it finish first.
 */
export function whenIdle(fn: () => void, host: IdleHost | undefined = typeof window === "undefined" ? undefined : window): () => void {
  if (!host) return () => {};
  if (typeof host.requestIdleCallback === "function") {
    const handle = host.requestIdleCallback(fn, { timeout: 2000 });
    return () => host.cancelIdleCallback?.(handle);
  }
  const handle = host.setTimeout(fn, 200);
  return () => host.clearTimeout(handle);
}
