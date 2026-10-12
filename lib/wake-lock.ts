/**
 * Ask the phone to keep its screen on, for as long as something is held.
 *
 * Live Notes is sold as "record your lecture": the phone goes on the desk and
 * nobody touches it for forty minutes. A phone left alone locks after thirty
 * seconds to two minutes, a locked phone hides the page, and a hidden page's
 * speech recognition stops. The recap player is the same phone in a pocket on
 * the walk to class. Neither screen asked for the one thing that prevents it.
 *
 * `holdAwake()` asks, and hands back the way to stop asking. Three things it
 * has to get right, each of which is a way the screen stays on or goes dark
 * when it should not:
 *
 * - The browser takes the lock away whenever the page is hidden (a glance at
 *   a message, the app switcher) and does not give it back. So while the hold
 *   stands, every return to the page asks again.
 * - The request is a promise. A Stop pressed before it settles must still
 *   stop: the lock that arrives late is released the moment it arrives, or the
 *   screen stays lit over a recording that ended.
 * - It is a courtesy, not a feature. No API (Firefox on Android before 126,
 *   every in-app browser on older iOS), a refusal (battery saver, a page that
 *   is not visible yet), a throw: all end with nothing held and nothing said.
 *   The recording does not depend on it and no student is told about it.
 *
 * The navigator and document are taken as arguments so all of that can be run
 * without a browser. See tests/wake-lock.test.ts.
 */

/** What the browser hands back for a granted request. */
export interface WakeSentinel {
  /** True once it has been released, by us or by the browser. */
  readonly released?: boolean;
  release(): Promise<void>;
}

export interface WakeEnv {
  navigator?: {
    wakeLock?: { request(type: "screen"): Promise<WakeSentinel> };
  } | null;
  document?: {
    readonly visibilityState?: string;
    addEventListener(type: "visibilitychange", listener: () => void): void;
    removeEventListener(type: "visibilitychange", listener: () => void): void;
  } | null;
}

function browserEnv(): WakeEnv {
  return {
    navigator: typeof navigator === "undefined" ? null : (navigator as WakeEnv["navigator"]),
    document: typeof document === "undefined" ? null : (document as WakeEnv["document"]),
  };
}

/** Release one sentinel, whatever it does about it. */
function letGo(sentinel: WakeSentinel | null) {
  if (!sentinel || sentinel.released) return;
  try {
    // A sentinel the browser already dropped rejects in some engines.
    void Promise.resolve(sentinel.release()).catch(() => {});
  } catch {
    // Nothing to do: it is not holding the screen either way.
  }
}

/**
 * Keep the screen on until the returned function is called.
 *
 * Safe to call anywhere: with no API it returns a release that does nothing.
 * The release is idempotent.
 */
export function holdAwake(env: WakeEnv = browserEnv()): () => void {
  const api = env.navigator?.wakeLock;
  const doc = env.document;
  if (!api || typeof api.request !== "function") return () => {};

  let held = true;
  let sentinel: WakeSentinel | null = null;
  let asking = false;
  // The page came back while a request was still out. If that request then
  // fails (it was made while the page was hidden), this is what asks again.
  let askAgain = false;

  function ask() {
    if (!held) return;
    if (asking) { askAgain = true; return; }
    // Still holding one the browser has not taken: a second would be a second
    // lock to release, and nothing would.
    if (sentinel && !sentinel.released) return;
    // A hidden page is always refused, and the return asks anyway.
    if (doc?.visibilityState === "hidden") return;
    asking = true;
    askAgain = false;
    let request: Promise<WakeSentinel>;
    try {
      request = Promise.resolve(api!.request("screen"));
    } catch {
      asking = false;
      return;
    }
    request.then(
      (got) => {
        asking = false;
        // Released while this was out: the late lock is let go on arrival.
        if (!held) { letGo(got); return; }
        sentinel = got;
        // Hidden and shown again while it was out, and it arrived already
        // dropped: ask once more.
        if (askAgain && got?.released) ask();
      },
      () => {
        asking = false;
        if (askAgain) ask();
      },
    );
  }

  const onVisibility = () => {
    if (doc?.visibilityState === "visible") ask();
  };

  try {
    doc?.addEventListener("visibilitychange", onVisibility);
  } catch {
    // No listener means no re-request; the first one still stands.
  }
  ask();

  return function release() {
    if (!held) return;
    held = false;
    try {
      doc?.removeEventListener("visibilitychange", onVisibility);
    } catch {
      // As above.
    }
    const mine = sentinel;
    sentinel = null;
    letGo(mine);
  };
}
