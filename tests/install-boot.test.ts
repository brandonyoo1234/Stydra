/**
 * The install offer, and the one moment it is available.
 *
 * Chromium fires `beforeinstallprompt` once, decides from it whether its own
 * mini-infobar appears, and never fires it again. components/InstallPrompt.tsx
 * registered the listener in a `useEffect`, and app/loading-wrapper.tsx only
 * mounts that component once the splash has finished — over a second in. On a
 * production build the event arrived at 77ms and nothing was listening, so the
 * Install button had never once been reachable on Android. Nothing said so:
 * the iOS half of the same banner is a timer with no event behind it, and it
 * kept working.
 *
 * The listener now lives in a head script, and these tests run that script
 * against a stub browser: that it registers before anything can fire, that it
 * hands the event to the same stash the component reads, and that it and the
 * component answer the same question the same way about who gets offered an
 * install at all. A browser refusal is a third result, not a user dismissal:
 * the banner can spend that event without writing a choice the student never
 * made into permanent storage.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as installBoot from "../lib/install-boot";
import {
  INSTALL_DISMISS_KEY,
  INSTALL_READY_EVENT,
  INSTALL_STASH,
  MOBILE_MAX_WIDTH,
  canOfferInstall,
  clearStashedInstallEvent,
  installDismissed,
  isIOSAgent,
  onInstallOffer,
  preHydrationInstallScript,
  readStashedInstallEvent,
  rememberInstallDismissed,
  requestInstall,
  type BeforeInstallPromptEvent,
} from "../lib/install-boot";
import { src, sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ── Running the head script ────────────────────────────────────────────────

type FakeEvent = { preventDefault: () => void; tag: string };

type Options = {
  stored?: string | null;
  blocked?: boolean;
  displayMode?: boolean;
  mediaThrows?: boolean;
  navigatorStandalone?: boolean;
  width?: number;
  breakEvents?: boolean;
};

type Run = {
  /** The handler the script registered, or null if it never registered one. */
  fire: ((e?: FakeEvent) => FakeEvent) | null;
  window: Record<string, unknown>;
  dispatched: string[];
  prevented: FakeEvent[];
};

/**
 * Execute the real pre-hydration script against a stub browser.
 *
 * It is ES5 running as free-standing source in a page's head, so every global
 * it touches can be passed in as a parameter — no DOM and no vm needed. The
 * same trick as tests/theme-boot.ts and tests/lang-link.ts.
 */
function runScript(opts: Options = {}): Run {
  const registered: ((e: FakeEvent) => void)[] = [];
  const events: string[] = [];
  const dispatched: string[] = [];
  const prevented: FakeEvent[] = [];
  const win: Record<string, unknown> = {};

  const addEventListener = (type: string, fn: (e: FakeEvent) => void) => {
    if (opts.breakEvents) throw new Error("no listeners today");
    events.push(type);
    registered.push(fn);
  };
  const localStorage = {
    getItem(k: string) {
      if (opts.blocked) throw new Error("storage blocked");
      return k === INSTALL_DISMISS_KEY ? opts.stored ?? null : null;
    },
  };
  const matchMedia = (q: string) => {
    if (opts.mediaThrows) throw new Error("no matchMedia here");
    return { matches: q === "(display-mode: standalone)" && !!opts.displayMode };
  };
  const navigator = { standalone: opts.navigatorStandalone, userAgent: "stub" };
  const dispatchEvent = (e: Event) => dispatched.push(e.type);

  new Function(
    "addEventListener", "localStorage", "matchMedia", "navigator",
    "innerWidth", "window", "dispatchEvent",
    preHydrationInstallScript(),
  )(addEventListener, localStorage, matchMedia, navigator,
    opts.width ?? 390, win, dispatchEvent);

  assert.deepEqual(events.slice(1), [], "the script registers one listener, not several");
  const handler = registered[0] ?? null;
  return {
    window: win,
    dispatched,
    prevented,
    fire: handler
      ? (e?: FakeEvent) => {
          const event: FakeEvent = e ?? {
            tag: "beforeinstallprompt",
            preventDefault() { prevented.push(event); },
          };
          handler(event);
          return event;
        }
      : null,
  };
}

test("the listener is registered while the script runs, not later", () => {
  // The whole defect in one assertion. Chromium fires this once, early, and
  // never replays it: a listener that is not attached by the time the script
  // returns is a listener that can miss it, and missing it is unrecoverable.
  const r = runScript();
  assert.notEqual(r.fire, null);
  assert.equal(r.dispatched.length, 0, "nothing is announced until the event arrives");
});

test("a caught event is stashed where the component looks, and announced", () => {
  const r = runScript({ width: 390 });
  const event = r.fire!();
  assert.equal(r.window[INSTALL_STASH], event);
  assert.deepEqual(r.prevented, [event], "preventDefault is what suppresses Chromium's own bar");
  assert.deepEqual(r.dispatched, [INSTALL_READY_EVENT]);
});

test("what the script writes is what the component reads back", () => {
  // The two halves meet on one property name. A mismatch is silent in both
  // directions: an event caught and never found, or a banner that never shows.
  const r = runScript();
  const event = r.fire!();
  withWindow(r.window, () => {
    assert.equal(readStashedInstallEvent(), event as unknown as BeforeInstallPromptEvent);
    clearStashedInstallEvent();
    assert.equal(readStashedInstallEvent(), null);
  });
  assert.equal(INSTALL_STASH in r.window, false, "a spent event must not be left behind");
});

// ── The browser's answer is not always the student's answer ────────────────

function installEvent(
  outcome: "accepted" | "dismissed",
  fail: "prompt" | "choice" | null = null,
): BeforeInstallPromptEvent {
  return {
    prompt: fail === "prompt"
      ? () => Promise.reject(new Error("browser refused prompt"))
      : () => Promise.resolve(),
    userChoice: fail === "choice"
      ? Promise.reject(new Error("browser lost prompt state"))
      : Promise.resolve({ outcome }),
  } as BeforeInstallPromptEvent;
}

test("the install request keeps a browser refusal distinct from a user dismissal", async () => {
  assert.equal(await requestInstall(installEvent("accepted")), "accepted");
  assert.equal(await requestInstall(installEvent("dismissed")), "dismissed");

  for (const failure of ["prompt", "choice"] as const) {
    assert.equal(
      await requestInstall(installEvent("dismissed", failure)),
      "unavailable",
      `${failure} failure was recorded as a choice the student did not make`,
    );
  }
});

test("only the student's dismissal is remembered across page loads", () => {
  const component = withoutComments(src("components/InstallPrompt.tsx"));
  const install = component.slice(
    component.indexOf("async function install()"),
    component.indexOf("if (!show) return null"),
  );

  assert.match(install, /const outcome = await requestInstall\(e\)/,
    "the button stopped reading the browser result that distinguishes a refusal");
  assert.match(install, /if \(outcome === "dismissed"\) rememberInstallDismissed\(\)/,
    "a result other than the student's dismissal can suppress every future offer");
  assert.doesNotMatch(install, /\bdismiss\(\)/,
    "the install path uses the close button's persistent dismissal again");
});

// ── Subscribing to something that already happened ─────────────────────────

/** A window with a listener list, for driving onInstallOffer. */
function fakeWindow(stash?: unknown) {
  const listeners = new Map<string, Set<(e: Event) => void>>();
  const win: Record<string, unknown> = {
    addEventListener(type: string, fn: (e: Event) => void) {
      (listeners.get(type) ?? listeners.set(type, new Set()).get(type)!).add(fn);
    },
    removeEventListener(type: string, fn: (e: Event) => void) {
      listeners.get(type)?.delete(fn);
    },
  };
  if (stash !== undefined) win[INSTALL_STASH] = stash;
  return {
    win,
    count: (type: string) => listeners.get(type)?.size ?? 0,
    emit: (type: string) => listeners.get(type)?.forEach((fn) => fn(new Event(type))),
  };
}

test("a subscriber that arrives late is told about the event anyway", () => {
  // The defect, stated as a contract. The banner mounts a second into the page
  // and the event landed in the first hundred milliseconds; a subscription that
  // only listens forward hears nothing, for good.
  const stashed = { tag: "already caught" };
  const w = fakeWindow(stashed);
  const got: unknown[] = [];
  withWindow(w.win, () => onInstallOffer((e) => got.push(e)));
  assert.deepEqual(got, [stashed]);
});

test("a subscriber that arrives first is told when the event lands", () => {
  const w = fakeWindow();
  const got: unknown[] = [];
  withWindow(w.win, () => {
    onInstallOffer((e) => got.push(e));
    assert.deepEqual(got, [], "nothing has happened yet");
    w.win[INSTALL_STASH] = { tag: "just caught" };
    w.emit(INSTALL_READY_EVENT);
  });
  assert.deepEqual(got, [{ tag: "just caught" }]);
});

test("an announcement with an empty stash behind it delivers nothing", () => {
  const w = fakeWindow();
  const got: unknown[] = [];
  withWindow(w.win, () => {
    onInstallOffer((e) => got.push(e));
    w.emit(INSTALL_READY_EVENT);
  });
  assert.deepEqual(got, []);
});

test("unsubscribing detaches the listener", () => {
  // A React effect runs twice in development. A listener left behind is a
  // second banner's worth of state updates on a component that is gone.
  const w = fakeWindow();
  withWindow(w.win, () => {
    const off = onInstallOffer(() => {});
    assert.equal(w.count(INSTALL_READY_EVENT), 1);
    off();
    assert.equal(w.count(INSTALL_READY_EVENT), 0);
  });
});

// ── The script and the component answer the same question ──────────────────

test("the script offers an install in exactly the cases the component does", () => {
  // Two languages, so it cannot be one expression — but it can be held to the
  // same answers. Every combination of the three inputs both of them read.
  const widths = [320, MOBILE_MAX_WIDTH - 1, MOBILE_MAX_WIDTH, 1280];
  // Asserted rather than assumed: a matrix that never crosses the cut-off is a
  // matrix that agrees about the width rule by never reaching it.
  assert.ok(widths.includes(MOBILE_MAX_WIDTH - 1) && widths.includes(MOBILE_MAX_WIDTH),
    "the widths have to straddle the cut-off");
  let matrix = 0;
  let offered = 0;
  for (const stored of [null, "1"]) {
    for (const displayMode of [false, true]) {
      for (const navigatorStandalone of [false, true]) {
        for (const width of widths) {
          const r = runScript({ stored, displayMode, navigatorStandalone, width });
          r.fire!();
          const caught = INSTALL_STASH in r.window;
          const expected = canOfferInstall({
            dismissed: !!stored,
            standalone: displayMode || navigatorStandalone,
            width,
          });
          const where = JSON.stringify({ stored, displayMode, navigatorStandalone, width });
          assert.equal(caught, expected, where);
          // Suppressing the browser's own install affordance and then showing
          // nothing is worse than showing nothing: a student we are not going
          // to offer a banner to keeps whatever Chromium would have done.
          assert.equal(r.prevented.length > 0, expected, where);
          assert.equal(r.dispatched.length > 0, expected, where);
          matrix++;
          if (caught) offered++;
        }
      }
    }
  }
  assert.equal(matrix, 2 * 2 * 2 * widths.length);
  // Both answers actually happened, so "they agree" is not two functions that
  // have quietly stopped saying no — or stopped saying yes.
  assert.ok(offered > 0 && offered < matrix, `${offered} of ${matrix} offered`);
});

test("the width rule is exclusive at both ends", () => {
  // 768px is a tablet in portrait; the banner is phone-sized and sits above a
  // navigation bar that only exists below this width.
  assert.equal(canOfferInstall({ dismissed: false, standalone: false, width: MOBILE_MAX_WIDTH - 1 }), true);
  assert.equal(canOfferInstall({ dismissed: false, standalone: false, width: MOBILE_MAX_WIDTH }), false);
});

// ── Failing softly ─────────────────────────────────────────────────────────

test("blocked storage costs nothing — a read that throws is not a dismissal", () => {
  // Safari's private mode throws on read. Treating that as "they dismissed it"
  // would drop the event on the floor for every private-mode visitor, and drop
  // it in the one way that cannot be undone.
  const r = runScript({ blocked: true });
  r.fire!();
  assert.equal(INSTALL_STASH in r.window, true);
  assert.equal(installDismissed.length, 0);
});

test("a browser with no matchMedia still gets the offer", () => {
  const r = runScript({ mediaThrows: true });
  r.fire!();
  assert.equal(INSTALL_STASH in r.window, true);
});

test("the script cannot throw into the page it runs in front of", () => {
  // It is in the head, ahead of the first paint. An exception here is a blank
  // page, and this feature is worth nothing next to that.
  assert.doesNotThrow(() => runScript({ breakEvents: true }));
  assert.equal(runScript({ breakEvents: true }).fire, null);
});

test("a dismissal survives storage that will not take it", () => {
  const thrown: string[] = [];
  withGlobal("localStorage", {
    getItem() { throw new Error("blocked"); },
    setItem() { thrown.push("setItem"); throw new Error("blocked"); },
  }, () => {
    assert.equal(installDismissed(), false);
    assert.doesNotThrow(() => rememberInstallDismissed());
  });
  assert.deepEqual(thrown, ["setItem"]);
});

test("a stored dismissal reads back as one", () => {
  const store = new Map<string, string>();
  withGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  }, () => {
    assert.equal(installDismissed(), false);
    rememberInstallDismissed();
    assert.equal(installDismissed(), true);
    assert.deepEqual([...store.keys()], [INSTALL_DISMISS_KEY]);
  });
});

test("only Apple's phones and tablets take the instructions branch", () => {
  for (const ua of ["iPhone", "iPad", "iPod touch", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4)"]) {
    assert.equal(isIOSAgent(ua), true, ua);
  }
  for (const ua of ["Linux; Android 14; Pixel 8", "Macintosh; Intel Mac OS X 10_15_7", ""]) {
    assert.equal(isIOSAgent(ua), false, ua);
  }
});

// ── Nobody else listens for it ─────────────────────────────────────────────

/** Which files register their own `beforeinstallprompt` listener. */
function filesListening(files: [string, string][]): string[] {
  return files
    .filter(([rel]) => rel !== "lib/install-boot.ts")
    .filter(([, code]) => withoutComments(code).includes("beforeinstallprompt"))
    .map(([rel]) => rel);
}

test("the rule finds a second listener, and reads no comments", () => {
  const files: [string, string][] = [
    ["lib/install-boot.ts", `addEventListener('beforeinstallprompt',f)`],
    ["components/Late.tsx", `window.addEventListener("beforeinstallprompt", onPrompt)`],
    ["components/Note.tsx", `// caught by the beforeinstallprompt script in the head`],
    ["components/Ok.tsx", `window.addEventListener(INSTALL_READY_EVENT, offer)`],
  ];
  assert.deepEqual(filesListening(files), ["components/Late.tsx"]);
});

test("nothing but the head script listens for the browser's offer", () => {
  // A component listening for it is a component that has already missed it —
  // and a second `preventDefault` on an event that was already handled reads
  // like agreement while doing nothing.
  assert.deepEqual(filesListening(sources()), []);
});

test("the dismissal key is written in one place", () => {
  const retyped = sources()
    .filter(([rel]) => rel !== "lib/install-boot.ts")
    .filter(([, code]) => withoutComments(code).includes(`"${INSTALL_DISMISS_KEY}"`))
    .map(([rel]) => rel);
  assert.deepEqual(retyped, []);
});

// ── The two files that use it ──────────────────────────────────────────────

test("the layout runs the script, from the module", () => {
  const layout = src("app/layout.tsx");
  assert.match(layout, /import \{ preHydrationInstallScript \} from "@\/lib\/install-boot"/);
  assert.match(layout, /__html: preHydrationInstallScript\(\)/);
});

test("the component reads the stash instead of waiting for an event", () => {
  const component = src("components/InstallPrompt.tsx");
  assert.match(component, /from "@\/lib\/install-boot"/);
  // Below the import: importing a name and then doing the work by hand anyway
  // leaves the import sitting there looking like agreement.
  const body = component.replace(/import\s*\{[^}]*\}\s*from\s*"@\/lib\/install-boot";/, "");
  for (const name of ["onInstallOffer", "clearStashedInstallEvent", "canOfferInstall",
    "installDismissed", "rememberInstallDismissed", "isIOSAgent"]) {
    assert.match(body, new RegExp(`\\b${name}\\b`), name);
  }
});

test("the module exports nothing the two callers do not use", () => {
  // A guard on the shape of the contract rather than its behaviour: every name
  // here is either read by the head script's callers or by the component, and
  // a leftover from an earlier draft is a second way to do the same thing.
  assert.deepEqual(Object.keys(installBoot).sort(), [
    "INSTALL_DISMISS_KEY", "INSTALL_READY_EVENT", "INSTALL_STASH", "MOBILE_MAX_WIDTH",
    "canOfferInstall", "clearStashedInstallEvent", "installDismissed", "isIOSAgent",
    "onInstallOffer", "preHydrationInstallScript", "readStashedInstallEvent",
    "rememberInstallDismissed", "requestInstall",
  ]);
});

test("the banner's breakpoint is the one the layout around it uses", () => {
  // Tailwind's `md`. The banner is parked above the bottom navigation with a
  // fixed offset, and that navigation only exists below this width — offer it
  // any wider and it floats over nothing.
  assert.equal(MOBILE_MAX_WIDTH, 768);
});

// ── The banner is a banner ─────────────────────────────────────────────────

/** The ARIA role the banner gives itself. */
function bannerRole(source: string): string | null {
  const m = /\brole="([a-z]+)"/.exec(withoutComments(source));
  return m ? m[1] : null;
}

test("the rule reads a role off a banner", () => {
  assert.equal(bannerRole(`<div role="dialog" aria-label="x">`), "dialog");
  assert.equal(bannerRole(`{/* was role="dialog" */}`), null);
  assert.equal(bannerRole(`<div className="x">`), null);
});

test("the install banner is not announced as a dialog", () => {
  // It has no focus trap, nothing moves focus into it, Escape does not close
  // it and the page behind it stays usable. "dialog" promises all four to a
  // screen reader; "region" promises a landmark, which is what it is.
  assert.equal(bannerRole(src("components/InstallPrompt.tsx")), "region");
});

// ── Stubbing globals ───────────────────────────────────────────────────────

function withGlobal(name: string, value: unknown, fn: () => void): void {
  const holder = globalThis as unknown as Record<string, unknown>;
  const had = name in holder;
  const before = holder[name];
  holder[name] = value;
  try {
    fn();
  } finally {
    if (had) holder[name] = before;
    else delete holder[name];
  }
}

function withWindow(win: Record<string, unknown>, fn: () => void): void {
  withGlobal("window", win, fn);
}
