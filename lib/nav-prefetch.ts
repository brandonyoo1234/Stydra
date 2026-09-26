/**
 * When the bottom nav's tabs may prefetch their routes.
 *
 * Next prefetches a <Link> the moment it is on screen, and the bottom nav is on
 * screen on every signed-in phone screen from its first paint. On a pack that
 * meant /dashboard, /review and /quiz — their route trees, their segments and
 * /quiz's code — all went out in the same few milliseconds as the pack page's
 * own reads, and landed inside the wait for the first card. On a phone those
 * bytes share one radio link with the pack's rows. Measured on the sample pack
 * (Slow 4G, the w27 harness): the tabs' first requests left ~15 ms after the
 * pack's, and ~11 KB of theirs arrived before the first card did.
 *
 * So on /pack/<id>, and only there, the tabs hold their prefetch until the pack
 * page says its reads are done (`settleNavPrefetch`, from its load effect) and
 * the browser is next idle — lib/route-warm.ts's `whenIdle`, the pattern the
 * sign-up path already warms routes with — and then prefetch exactly as they
 * always did. Held, not removed: a student who leaves a pack for Home or
 * Review still finds it instant.
 *
 * Idle alone is not enough, and that was measured too: `requestIdleCallback`
 * fires whenever the main thread is waiting, and the main thread is doing
 * nothing *but* waiting while the pack's reads are in flight. Held only until
 * idle, the tabs still went out ~150 ms into those reads.
 *
 * Every other screen is untouched: a tab that isn't held gets `undefined`,
 * Next's own default, which is the Link it always rendered.
 */
import { whenIdle } from "@/lib/route-warm";

/**
 * The longest the tabs wait for a pack that never says it is done — a load
 * that hangs without throwing, or an address that isn't spelled the way the
 * page reports it. A prefetch is an optimisation; it is never held for good.
 */
export const NAV_HOLD_MAX_MS = 10_000;

/** Whether the tabs hold their prefetch on this screen. Only a pack. */
export function holdsNavPrefetch(pathname: string): boolean {
  return pathname.startsWith("/pack/");
}

/**
 * The `prefetch` a tab gets: `false` while it is held — this screen holds and
 * has not been released yet — and otherwise `undefined`, Next's own default,
 * so a screen that doesn't hold renders the exact Link it always did.
 * `releasedFor` is the path the release fired on; a new pack is a new hold.
 */
export function navPrefetch(pathname: string, releasedFor: string | null): false | undefined {
  return holdsNavPrefetch(pathname) && releasedFor !== pathname ? false : undefined;
}

// The pack screen whose reads have finished, by path. It stays set rather than
// firing once, because the page and the nav are siblings with no order between
// their effects: a load that ends before the nav starts waiting (an id that is
// not a pack reads nothing at all) must still count.
let settledPath: string | null = null;
const waiting = new Set<() => void>();

/** The pack page at `path` has finished its reads. From its load effect. */
export function settleNavPrefetch(path: string): void {
  settledPath = path;
  for (const wake of [...waiting]) wake();
}

/**
 * The pack page at `path` is going away (or loading again), so its earlier
 * "done" no longer describes the screen. Without this, a student who left a
 * pack and came back to it had the tabs released while it was reloading.
 */
export function unsettleNavPrefetch(path: string): void {
  if (settledPath === path) settledPath = null;
}

/** The two clocks a hold runs on, handed in so a test can drive them. */
export type HoldTimers = {
  idle: (fn: () => void) => () => void;
  later: (fn: () => void, ms: number) => () => void;
};

const browserTimers: HoldTimers = {
  idle: (fn) => whenIdle(fn),
  later: (fn, ms) => {
    const handle = setTimeout(fn, ms);
    return () => clearTimeout(handle);
  },
};

/**
 * Calls `release` once the pack at `path` has settled and the browser is next
 * idle, or after `NAV_HOLD_MAX_MS`, whichever comes first, and never more than
 * once. Returns a cancel, after which it never calls `release`.
 */
export function holdNavPrefetch(path: string, release: () => void, timers: HoldTimers = browserTimers): () => void {
  let done = false;
  let cancelIdle = () => {};
  let cancelMax = () => {};
  const stop = () => {
    waiting.delete(wake);
    cancelIdle();
    cancelMax();
  };
  const finish = () => {
    if (done) return;
    done = true;
    stop();
    release();
  };
  function wake() {
    if (settledPath !== path) return;
    waiting.delete(wake);
    cancelIdle = timers.idle(finish);
  }
  cancelMax = timers.later(finish, NAV_HOLD_MAX_MS);
  waiting.add(wake);
  wake();
  return () => {
    done = true;
    stop();
  };
}
