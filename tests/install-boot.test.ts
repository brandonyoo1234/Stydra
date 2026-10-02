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
  firstSessionDone,
  markFirstSessionDone,
  FIRST_SESSION_KEY,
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
import { withoutComments, withoutCssComments } from "./strip-comments";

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
  // Every shape the key is found in out in the world: never dismissed, said
  // no today, said no last month, and the literal "1" that every dismissal
  // written before the timestamp change still holds. The two sides are fed the
  // *same string* and the component's answer comes from the real
  // `installDismissed` rather than a restatement of its rule here — that is
  // the whole point, and the older `dismissed: !!stored` would now be wrong
  // about three of these four.
  const now = Date.now();
  const storedValues = [null, String(now), String(now - 30 * 864e5), "1"];
  let matrix = 0;
  let offered = 0;
  for (const stored of storedValues) {
    for (const displayMode of [false, true]) {
      for (const navigatorStandalone of [false, true]) {
        for (const width of widths) {
          const r = runScript({ stored, displayMode, navigatorStandalone, width });
          r.fire!();
          const caught = INSTALL_STASH in r.window;
          let dismissed = false;
          withGlobal("localStorage", {
            getItem: (k: string) => (k === INSTALL_DISMISS_KEY ? stored : null),
          }, () => { dismissed = installDismissed(); });
          const expected = canOfferInstall({
            dismissed,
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
  assert.equal(matrix, storedValues.length * 2 * 2 * widths.length);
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

test("a no lasts a week, and the old forever-no has run out", () => {
  const DAY = 864e5;
  const store = new Map<string, string>();
  const stub = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  };

  withGlobal("localStorage", stub, () => {
    rememberInstallDismissed();
    const at = Number(store.get(INSTALL_DISMISS_KEY));
    // A timestamp, not a flag. The flag is what made the dismissal permanent.
    assert.ok(Number.isFinite(at) && Math.abs(Date.now() - at) < 5000,
      `expected a recent timestamp, got ${store.get(INSTALL_DISMISS_KEY)}`);

    // Inside the week it still stands: this is a respected no, not a nag.
    assert.equal(installDismissed(at + 6 * DAY), true, "6 days");
    // And on the far side of it the banner may ask once more.
    assert.equal(installDismissed(at + 8 * DAY), false, "8 days");
  });

  // The value on every device that dismissed the old banner. It has to read as
  // expired — those are precisely the students who were asked before they had
  // studied anything, and under the old rule they could never be asked again.
  for (const legacy of ["1", "", "yes", "NaN"]) {
    store.set(INSTALL_DISMISS_KEY, legacy);
    withGlobal("localStorage", stub, () => {
      assert.equal(installDismissed(), false, `legacy ${JSON.stringify(legacy)}`);
    });
  }

  // A dismissal stamped in the future — a device with a wrong clock, since
  // corrected — expires rather than suppressing the banner until it arrives.
  store.set(INSTALL_DISMISS_KEY, String(Date.now() + 400 * DAY));
  withGlobal("localStorage", stub, () => {
    assert.equal(installDismissed(), false, "a dismissal from next year");
  });
});

test("the banner waits for a session, and a blocked read keeps it waiting", () => {
  const store = new Map<string, string>();
  withGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  }, () => {
    // The state every new student is in: nothing rated, so nothing to ask
    // about. This is the whole point of the flag — the prompt used to land on
    // the second screen of a first visit.
    assert.equal(firstSessionDone(), false);
    markFirstSessionDone();
    assert.equal(firstSessionDone(), true);
    // Rating a card calls this, so it is called per card and not per session.
    markFirstSessionDone();
    assert.deepEqual([...store.keys()], [FIRST_SESSION_KEY]);
  });

  // A browser that will not talk about storage answers "no session" rather
  // than "no opinion", which is the opposite default from `installDismissed`
  // and deliberate: there is nowhere useful to install to from a window whose
  // storage does not survive it. It must not throw into a card rating either.
  withGlobal("localStorage", {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); },
  }, () => {
    assert.equal(firstSessionDone(), false);
    assert.doesNotThrow(() => markFirstSessionDone());
  });
});

test("the two flags are different keys, so studying is not a dismissal", () => {
  // They are both "1" in the same storage, and a shared key would have meant
  // the first rated card silently dismissed the banner forever.
  assert.notEqual(FIRST_SESSION_KEY, INSTALL_DISMISS_KEY);
  const store = new Map<string, string>();
  withGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  }, () => {
    markFirstSessionDone();
    assert.equal(installDismissed(), false, "studying dismissed the banner");
    rememberInstallDismissed();
    assert.equal(firstSessionDone(), true, "dismissing the banner unstudied the day");
  });
});

test("every screen that rates a card marks the session done", () => {
  // The flag is only as good as its call sites, and there are exactly two
  // places a card is rated. A third would have to opt in here.
  const raters = ["components/ReviewSession.tsx", "app/pack/[id]/page.tsx"];
  for (const file of raters) {
    const code = src(file);
    assert.match(code, /markFirstSessionDone\(\)/, `${file} rates cards and never marks the session`);
    assert.match(code, /from "@\/lib\/install-boot"/, `${file} does not import it`);
  }
});

// ── The first session, heard on the page it happens in ─────────────────────
//
// Read through the namespace rather than the import list above so that, on a
// tree without them, these fail one by one instead of taking the file down.

/** Storage that answers like a browser's, and a window that records what it is told. */
function studyDevice(stored: string | null = null) {
  const store = new Map<string, string>();
  if (stored !== null) store.set(FIRST_SESSION_KEY, stored);
  const w = fakeWindow();
  const heard: string[] = [];
  w.win.dispatchEvent = (e: Event) => {
    heard.push(e.type);
    return true;
  };
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  };
  return { heard, run: (fn: () => void) => withGlobal("localStorage", storage, () => withWindow(w.win, fn)) };
}

test("the first rated card is announced once, on the page it was rated on", () => {
  // The defect: the banner read the flag when it mounted, before any card was
  // rated, and nothing told it the flag had since been set. The student who
  // had just finished studying was not asked until a later page load.
  assert.equal(installBoot.FIRST_SESSION_EVENT, "stydra:firstsession");
  const d = studyDevice();
  d.run(() => {
    markFirstSessionDone();
    markFirstSessionDone(); // every rating calls it; the second is not news
    markFirstSessionDone();
  });
  assert.deepEqual(d.heard, ["stydra:firstsession"]);
});

test("a device that has studied before announces nothing", () => {
  const d = studyDevice("1");
  d.run(() => markFirstSessionDone());
  assert.deepEqual(d.heard, [], "the banner already read this flag when it mounted");
});

test("storage that will not take the flag announces nothing", () => {
  // The banner would re-read `firstSessionDone()` on the event and find no —
  // an announcement with nothing behind it.
  const w = fakeWindow();
  const heard: string[] = [];
  w.win.dispatchEvent = (e: Event) => void heard.push(e.type);
  withGlobal("localStorage", {
    getItem: () => null,
    setItem() { throw new Error("quota"); },
  }, () => withWindow(w.win, () => assert.doesNotThrow(() => markFirstSessionDone())));
  assert.deepEqual(heard, []);
});

/**
 * A device for `afterFirstSession`: storage that can be studied on, and a
 * window whose `dispatchEvent` really reaches its listeners — so
 * `markFirstSessionDone` and the banner's listener meet the way they do in a
 * browser, rather than each being checked against a recording of the other.
 */
function listeningDevice(studied = false) {
  const store = new Map<string, string>();
  if (studied) store.set(FIRST_SESSION_KEY, "1");
  const w = fakeWindow();
  w.win.dispatchEvent = (e: Event) => {
    w.emit(e.type);
    return true;
  };
  const storage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  };
  const calls = { armed: 0, disarmed: 0 };
  const arm = () => {
    calls.armed++;
    return () => void calls.disarmed++;
  };
  return {
    calls,
    arm,
    listeners: () => w.count(installBoot.FIRST_SESSION_EVENT),
    announce: () => w.emit(installBoot.FIRST_SESSION_EVENT),
    run: <T>(fn: () => T): T => {
      let out: T;
      withGlobal("localStorage", storage, () => withWindow(w.win, () => void (out = fn())));
      return out!;
    },
  };
}

test("a banner mounted before the first card is rated is armed by that rating, once", () => {
  // The component half of the defect, run rather than read: a listener that
  // hears the event and does nothing looks, to a regex, exactly like this one.
  const d = listeningDevice();
  d.run(() => {
    const stop = installBoot.afterFirstSession(d.arm);
    assert.equal(d.calls.armed, 0, "asked before anything was studied");
    assert.equal(d.listeners(), 1, "nothing is waiting for the first session");
    markFirstSessionDone(); // the rating, on the same page
    assert.equal(d.calls.armed, 1, "the banner heard the first session and did not ask");
    assert.equal(d.listeners(), 0, "the listener outlives the one thing it waits for");
    markFirstSessionDone();
    d.announce(); // and a stray announcement is not a second banner
    assert.equal(d.calls.armed, 1);
    assert.equal(d.calls.disarmed, 0);
    stop();
    assert.equal(d.calls.disarmed, 1, "the banner's own timer or listener was left running");
  });
});

test("a device with a session behind it is armed at mount, with nothing left listening", () => {
  const d = listeningDevice(true);
  d.run(() => {
    const stop = installBoot.afterFirstSession(d.arm);
    assert.equal(d.calls.armed, 1);
    assert.equal(d.listeners(), 0);
    stop();
    assert.equal(d.calls.disarmed, 1);
  });
});

test("an announcement with no flag behind it arms nothing", () => {
  const d = listeningDevice();
  d.run(() => {
    installBoot.afterFirstSession(d.arm);
    d.announce();
    assert.equal(d.calls.armed, 0, "armed on the event alone; the flag is the fact");
  });
});

test("a banner that unmounts before the first session stops listening for it", () => {
  const d = listeningDevice();
  d.run(() => {
    const stop = installBoot.afterFirstSession(d.arm);
    stop();
    assert.equal(d.listeners(), 0, "the listener outlives the banner");
    markFirstSessionDone();
    assert.equal(d.calls.armed, 0, "an unmounted banner was armed");
    assert.equal(d.calls.disarmed, 0);
  });
});

test("an arm with nothing to undo is still safe to stop", () => {
  // `arm` returns undefined when the offer cannot be made on this device.
  const d = listeningDevice(true);
  d.run(() => assert.doesNotThrow(() => installBoot.afterFirstSession(() => undefined)()));
});

test("the banner hands its own arming to that rule, and gates on nothing else", () => {
  const body = withoutComments(src("components/InstallPrompt.tsx"))
    .replace(/import\s*\{[^}]*\}\s*from\s*"@\/lib\/install-boot";/, "");
  // The whole effect: define `arm`, then let the rule decide when to call it.
  // The cleanup React is handed is the rule's own.
  assert.match(
    body,
    /useEffect\(\(\) => \{\s*function arm\(\)[\s\S]*?\n {4}\}\s*return afterFirstSession\(arm\);\s*\}, \[\]\);/,
    "the mount effect does not end by returning afterFirstSession(arm)",
  );
  assert.equal(body.match(/\bafterFirstSession\(/g)?.length, 1);
  // A second reading of the flag in the component is a second rule, and the
  // one that was wrong: read once at mount, never again.
  assert.doesNotMatch(body, /\bfirstSessionDone\b/, "the banner reads the flag for itself again");
  assert.doesNotMatch(body, /\bFIRST_SESSION_EVENT\b/, "the banner keeps a listener of its own");
  // And `arm` is the thing that draws: the stashed offer, then the banner.
  const arm = body.slice(body.indexOf("function arm()"), body.indexOf("return afterFirstSession(arm)"));
  assert.match(arm, /return onInstallOffer\(\(e\) => \{[\s\S]*?setShow\(true\);/);
  assert.match(arm, /setTimeout\(\(\) => setShow\(true\)/, "the iOS instructions are never shown");
});

test("the signed-in home is a place to offer the install; the landing page and /try are not", () => {
  const on = installBoot.offersInstallOn;
  assert.equal(typeof on, "function");
  // "/" is two pages at one address.
  assert.equal(on("/", true), true, "the home a returning student lands on");
  assert.equal(on("/", false), false, "the landing page's one job is the sign-up");
  // /try is built around "Save my cards" whoever is looking.
  assert.equal(on("/try", false), false);
  assert.equal(on("/try", true), false);
  // The screens that own themselves stay owned, signed in or not.
  for (const path of ["/auth", "/onboarding"]) {
    assert.equal(on(path, true), false, path);
    assert.equal(on(path, false), false, path);
  }
  // /continue marks the session on arrival, which arms the banner on that
  // screen — over its Continue button on a short phone. The offer is for the
  // screen Continue leads to.
  assert.equal(on("/continue", true), false, "the banner covers the way forward on the handoff landing");
  assert.equal(on("/continue", false), false);
  assert.equal(on("/pack/12", true), true);
  assert.equal(on("/dashboard", true), true);
  assert.equal(on(null, true), true);
});

test("a review in progress is not a place to offer the install; the screen it ends on is", () => {
  const on = installBoot.offersInstallOn;
  // components/ReviewSession.tsx pins Show answer and the ratings above the
  // bottom nav on a phone — the band the bar is drawn in — and the first
  // rating is what arms the bar. Offered here, it lay over the row from the
  // second card of a first review.
  for (const path of ["/review", "/weak-spots", "/review/", "/weak-spots/", "/review/anything", "/weak-spots/anything"]) {
    assert.equal(on(path, true), false, `${path} is offered the install over its rating row`);
    assert.equal(on(path, false), false, path);
  }
  // Both screens still draw that row where the bar would sit; if either stops
  // using the shared session, this rule is describing a screen that moved.
  for (const page of ["app/review/page.tsx", "app/weak-spots/page.tsx"]) {
    assert.match(withoutComments(src(page)), /<ReviewSession\b/, `${page} no longer runs a ReviewSession`);
  }
  assert.match(
    withoutComments(src("components/ReviewSession.tsx")),
    /max-md:sticky max-md:bottom-\[calc\(4rem\+1px\+var\(--safe-bottom\)\)\]/,
    "the rating row is no longer pinned above the bottom nav",
  );
  // The session is still marked from the first rating, so the bar is armed
  // and waiting when the student leaves for one of these.
  assert.match(withoutComments(src("components/ReviewSession.tsx")), /markFirstSessionDone\(\)/);
  assert.equal(on("/dashboard", true), true, "the screen Back to dashboard leads to");
  assert.equal(on("/", true), true, "the signed-in home");
  assert.equal(on("/settings", true), true);
  // A prefix is not a path: only the two screens and what is under them.
  assert.equal(on("/reviews", true), true);
  assert.equal(on("/weak-spots-archive", true), true);
  assert.equal(on("/pack/review", true), true);
  // And the earlier refusal stands.
  assert.equal(on("/continue", true), false);
});

test("the banner decides where it may appear by the shared rule, not a list of its own", () => {
  const body = withoutComments(src("components/InstallPrompt.tsx"));
  // Asked once, of this screen and this session — not of a constant. With
  // `false` in the second seat "/" is hidden from everyone again and every
  // word of the rule above still passes.
  assert.deepEqual(
    body.match(/\boffersInstallOn\([^)]*\)/g),
    ["offersInstallOn(pathname, signedIn)"],
    "InstallPrompt does not ask offersInstallOn about this screen and this session",
  );
  assert.match(body, /const visible = show && scrolledIn && offersInstallOn\(pathname, signedIn\);/);
  assert.match(body, /if \(!visible\) return null;/, "the answer is computed and not obeyed");
  assert.match(body, /const pathname = usePathname\(\);/);
  // `signedIn` is the auth hint, live: the same store app/error.tsx reads.
  assert.match(
    body,
    /const signedIn = useSyncExternalStore\(subscribeAuthHint, readerNow, readerBeforeAsking\) === true;/,
    "signedIn is not the auth hint",
  );
  assert.equal(body.match(/\b(?:const|let|var)\s+(?:signedIn|pathname|visible)\b/g)?.length, 3, "one of the three is declared twice");
  assert.doesNotMatch(body, /\[\s*"\/"\s*,\s*"\/try"\s*\]/, "\"/\" is hidden for everyone again");
});

test("the screen that sells Pro and the screen that makes a pack are not places to offer the install", () => {
  const on = installBoot.offersInstallOn;
  // Measured on main with the bar armed: on /upgrade it lay over the Pro buy
  // link at 360x700 and 393x720 (5 of 5 sample points), and on /upload at its
  // 3/3 wall over the yearly link and the Upgrade button at 320x568.
  for (const path of [
    "/upgrade", "/upload",
    "/upgrade/", "/upload/",
    // What the router hands the banner is a pathname, but the wall is reached
    // by links that carry a query, and a rule that only knows the bare path is
    // one `usePathname` change away from covering the button again.
    "/upload?draft=topic", "/upgrade?plan=pro", "/upload#notes", "/upload/anything",
  ]) {
    assert.equal(on(path, true), false, `${path} is offered the install over its buttons`);
    assert.equal(on(path, false), false, path);
  }
  // A prefix is not a path.
  for (const path of ["/uploads", "/upgraded", "/pack/upload", "/pack/1?from=/upload"]) {
    assert.equal(on(path, true), true, path);
  }
  // The screens around them are still offered it.
  for (const path of ["/pack/1", "/settings", "/dashboard", "/notes", "/profile"]) {
    assert.equal(on(path, true), true, path);
  }
  // And the review rule reads a query the same way.
  assert.equal(on("/review?pack=3", true), false);
});

test("on the two homes the bar waits for a scroll past the opening; nowhere else does it wait", () => {
  const waits = installBoot.installWaitsForScroll;
  assert.equal(typeof waits, "function");
  // Measured on main: /dashboard at 320x568 had Daily Review under the bar,
  // signed-in / at 360x640 had Start review under it, and at 390x844 the bar
  // sat on "View all" and two of the home's tiles — so a height rule would
  // have left the tall phone covered. A scroll is the student's own word that
  // they are past the first thing the screen asks of them.
  const table: [string | null, boolean, number, boolean][] = [
    ["/dashboard", true, 0, true],
    ["/dashboard", true, 1, true],
    ["/dashboard", true, 100, true],
    ["/dashboard", true, 120, true],
    ["/dashboard", true, 121, false],
    ["/dashboard", true, 200, false],
    ["/dashboard", true, 5000, false],
    ["/", true, 0, true],
    ["/", true, 120, true],
    ["/", true, 121, false],
    // iOS rubber-bands above the top; that is not a scroll down the page.
    ["/dashboard", true, -40, true],
    // A position that cannot be read is not a scroll.
    ["/dashboard", true, Number.NaN, true],
    // A signed-out dashboard is a redirect in flight, and still that screen.
    ["/dashboard", false, 0, true],
    // The landing page is refused outright by offersInstallOn; nothing waits.
    ["/", false, 0, false],
    // Every other screen draws the bar the moment it is armed, as before.
    ["/pack/1", true, 0, false],
    ["/settings", true, 0, false],
    ["/notes", true, 0, false],
    ["/dashboard/anything", true, 0, false],
    ["/dashboards", true, 0, false],
    [null, true, 0, false],
  ];
  for (const [path, signedIn, y, expected] of table) {
    assert.equal(waits(path, signedIn, y), expected, `${path} signedIn=${signedIn} scrollY=${y}`);
  }
});

/** A window that can be scrolled, for driving whilePastOpening. */
function scrollingWindow(scrollY: number) {
  const fake = fakeWindow();
  fake.win.scrollY = scrollY;
  return {
    ...fake,
    scrollTo(y: number) {
      fake.win.scrollY = y;
      fake.emit("scroll");
    },
  };
}

test("the home's bar is told on each crossing of the opening, and only then", () => {
  const w = scrollingWindow(0);
  const told: boolean[] = [];
  withWindow(w.win, () => {
    const stop = installBoot.whilePastOpening("/dashboard", true, (past) => told.push(past));
    assert.deepEqual(told, [false], "the bar is drawn over the hero before any scroll");
    assert.equal(w.count("scroll"), 1);
    w.scrollTo(100);
    assert.deepEqual(told, [false], "a nudge of 100 px is not past the opening");
    w.scrollTo(200);
    assert.deepEqual(told, [false, true]);
    // A fling is a scroll event a frame; each telling is a render.
    w.scrollTo(260);
    w.scrollTo(900);
    assert.deepEqual(told, [false, true], "told again without a crossing");
    // Back at the top the hero is the screen again. Measured with the bar left
    // up: Daily Review under it at 320x568, as before the rule.
    w.scrollTo(0);
    assert.deepEqual(told, [false, true, false], "the bar stays over the hero on the way back up");
    w.scrollTo(121);
    assert.deepEqual(told, [false, true, false, true]);
    assert.equal(w.count("scroll"), 1);
    stop();
    assert.equal(w.count("scroll"), 0, "the listener outlives the banner");
    w.scrollTo(0);
    assert.deepEqual(told, [false, true, false, true]);
  });
});

test("a home that is already scrolled when the bar is armed is told at once", () => {
  // A reload restores the scroll before the banner is armed; the scroll event
  // that would have said so has already gone by.
  const w = scrollingWindow(292);
  const told: boolean[] = [];
  withWindow(w.win, () => {
    const stop = installBoot.whilePastOpening("/", true, (past) => told.push(past));
    assert.deepEqual(told, [true]);
    stop();
    assert.equal(w.count("scroll"), 0);
  });
});

test("a screen that holds nothing listens to nothing", () => {
  const w = scrollingWindow(0);
  let told = 0;
  withWindow(w.win, () => {
    const stops = [
      installBoot.whilePastOpening("/pack/1", true, () => { told += 1; }),
      installBoot.whilePastOpening("/", false, () => { told += 1; }),
      installBoot.whilePastOpening("/upgrade", true, () => { told += 1; }),
      installBoot.whilePastOpening(null, true, () => { told += 1; }),
    ];
    assert.equal(w.count("scroll"), 0);
    w.scrollTo(900);
    for (const stop of stops) assert.doesNotThrow(stop);
  });
  assert.equal(told, 0, "the component already has its answer for these screens");
});

test("the banner obeys the scroll rule for the screen it is on now, not the one it came from", () => {
  const body = withoutComments(src("components/InstallPrompt.tsx"));
  // What is kept is the pathname the page is scrolled on: a student who
  // scrolled a pack and then went home has not scrolled the home.
  assert.match(body, /const \[pastOpeningOn, setPastOpeningOn\] = useState<string \| null>\(null\);/);
  assert.match(
    body,
    /useEffect\(\(\) => \{\s*if \(!show\) return;\s*const stop = whilePastOpening\(pathname, signedIn, \(past\) => setPastOpeningOn\(past \? pathname : null\)\);\s*return \(\) => \{\s*stop\(\);\s*setPastOpeningOn\(null\);\s*\};\s*\}, \[show, pathname, signedIn\]\);/,
    "the scroll watch is not handed this screen and this session, or leaving the screen does not spend it",
  );
  assert.match(
    body,
    /const scrolledIn = pastOpeningOn === pathname \|\| !installWaitsForScroll\(pathname, signedIn, 0\);/,
  );
  assert.equal(body.match(/\bwhilePastOpening\(/g)?.length, 1);
  assert.equal(body.match(/\bsetPastOpeningOn\(/g)?.length, 2);
  // The component does no scroll listening of its own.
  assert.doesNotMatch(body, /addEventListener\(\s*["']scroll["']/);
  // The reserve under the page follows the bar: held only while it is drawn.
  assert.match(
    body,
    /const bar = visible \? barRef\.current : null;\s*if \(!bar\) return;\s*return holdBottomReserve\("install", bar\);\s*\}, \[visible\]\);/,
    "the bottom reserve is held while the bar is not drawn, or not held while it is",
  );
});

test("a student carried out of the in-app browser counts as having studied there", () => {
  // /continue is where the IG webview hands a signed-in student to a real
  // browser. The flag lives in the webview's storage, which the real browser
  // does not share, so without this the student arrives as brand new and is
  // not offered the install — in the one browser that can install it.
  const code = withoutComments(src("app/continue/page.tsx"));
  assert.match(code, /import\s*\{[^}]*\bmarkFirstSessionDone\b[^}]*\}\s*from\s*"@\/lib\/install-boot"/);
  const at = code.indexOf("function SignedIn(");
  assert.ok(at > 0, "no SignedIn component on /continue");
  const signedIn = code.slice(at);
  assert.match(signedIn, /markFirstSessionDone\(\)/, "SignedIn does not mark the session");
  // And only there: the expired and other-account screens are not a session here.
  assert.equal(code.slice(0, at).includes("markFirstSessionDone()"), false);
  // Marked there, offered on the screen Continue leads to: the banner is
  // armed by the mark and held back from /continue by `offersInstallOn`.
  assert.equal(installBoot.offersInstallOn("/continue", true), false);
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
    "FIRST_SESSION_EVENT", "FIRST_SESSION_KEY", "INSTALL_DISMISS_KEY", "INSTALL_READY_EVENT",
    "INSTALL_STASH", "MOBILE_MAX_WIDTH", "afterFirstSession", "canOfferInstall", "clearStashedInstallEvent",
    "firstSessionDone", "installDismissed", "installWaitsForScroll", "isIOSAgent", "markFirstSessionDone",
    "offersInstallOn", "onInstallOffer",
    "preHydrationInstallScript", "readStashedInstallEvent", "rememberInstallDismissed",
    "requestInstall", "whilePastOpening",
  ]);
});

test("the banner's breakpoint is the one the layout around it uses", () => {
  // Tailwind's `md`. The banner parks above the bottom navigation wherever
  // there is one, and that navigation only exists below this width — offer the
  // banner any wider and it is a card floating over a desktop layout.
  assert.equal(MOBILE_MAX_WIDTH, 768);
});

// ── Where the banner sits ──────────────────────────────────────────────────

/** The z-index a Tailwind class list names — `z-50` and `z-[55]` alike. */
function zIndex(classes: string): number | null {
  const m = /(?:^|\s)z-(?:\[(\d+)\]|(\d+))(?:\s|$)/.exec(classes);
  return m ? Number(m[1] ?? m[2]) : null;
}

/**
 * Every fixed layer in the app that covers the screen or is anchored to the
 * foot of it, as `where → z-index`.
 *
 * Discovered rather than listed, because the number this banner has to stay
 * under is whatever the app grows next: a fifth overlay added at z-50 is
 * exactly the thing a hand-written list would not know about.
 *
 * A fixed layer with no `z-` at all is skipped, and that is not a hole — it
 * paints at `z-auto`, which is beneath anything positive, so it is already
 * behind the banner. The two in the tree are decorative backdrops.
 */
function fixedLayers(): Map<string, number> {
  const out = new Map<string, number>();
  for (const [rel, raw] of sources()) {
    for (const m of withoutComments(raw).matchAll(/className="([^"]*\bfixed\b[^"]*)"/g)) {
      const classes = m[1];
      if (!/\binset-0\b/.test(classes) && !/\bbottom-0\b/.test(classes)) continue;
      const z = zIndex(classes);
      if (z !== null) out.set(`${rel} — ${classes}`, z);
    }
  }
  return out;
}

/** The banner's own outer class list, which is the one carrying `fixed`. */
function bannerClasses(): string | null {
  const m = /className="([^"]*\bfixed\b[^"]*)"/.exec(withoutComments(src("components/InstallPrompt.tsx")));
  return m ? m[1] : null;
}

test("the rule reads a z-index off either spelling, and finds the layers it is about", () => {
  assert.equal(zIndex("fixed inset-0 z-50 flex"), 50);
  assert.equal(zIndex("fixed inset-0 z-[100] pointer-events-none"), 100);
  assert.equal(zIndex("fixed inset-0"), null);
  assert.equal(zIndex("fixed inset-0 z-auto"), null);

  const layers = fixedLayers();
  // The navigation, the tutor sheet and its scrim, and the two study overlays
  // on /pack/[id], at the least. A scan that stopped matching would find none
  // of them and then agree that the banner is under all of them.
  assert.ok(layers.size >= 5, `only ${layers.size} fixed layers found — the scan stopped matching`);
  assert.ok(
    [...layers.keys()].some((k) => k.startsWith("app/loading-wrapper.tsx") && k.includes("bottom-nav")),
    "the bottom navigation is not among the layers found",
  );
});

test("the install offer is behind every layer it can appear under", () => {
  // It was `z-[55]`, which is above the two `aria-modal` study overlays on
  // /pack/[id] and above the tutor sheet, all three of them z-50. Measured at
  // 375x812 that put an animated card across the Hard/Medium/Easy row a student
  // presses on every card in a session, and over the theme popover, which opens
  // upward out of the navigation's z-30 and so paints inside it. An offer is the
  // thing on a screen with the least claim to be in front of anything.
  const classes = bannerClasses();
  assert.ok(classes, "the install banner is no longer a fixed element");
  const banner = zIndex(classes);
  assert.ok(banner !== null, "the install banner names no z-index, so it paints wherever it lands");
  const layers = fixedLayers();
  const over = [...layers].filter(([, z]) => z <= banner).map(([where]) => where);
  assert.deepEqual(over, [], `the banner is at z-${banner}, level with or in front of these`);
});

test("the offer asks whether there is a navigation instead of assuming one", () => {
  // The old offset was `4.75rem` unconditionally — 4rem of navigation and a
  // gap. There is no navigation for a signed-out visitor, which is everyone an
  // advert delivers, nor on /, /auth or /onboarding: lib/bottom-nav.ts decides,
  // and the banner floated 64px above nothing while covering whatever was
  // actually at the foot of the page.
  const code = withoutComments(src("components/InstallPrompt.tsx"));
  assert.match(code, /from "@\/lib\/bottom-nav"/, "the banner is seated without asking whether a navigation is drawn");
  assert.match(code, /showsBottomNav\(authHint\(\) === "in", pathname\)/,
    "the banner asks a different question than app/loading-wrapper.tsx asks before it draws the navigation");
});

test("the offer parks exactly on top of the navigation", () => {
  // Two files decide this and neither knows it. The bar is a `h-14` grid with
  // `.bottom-nav`'s padding under it; a banner seated at less overlaps the tabs
  // and at more floats above them. `--safe-bottom` is inside the navigation's
  // own box already, which is why it is added once here and not twice.
  const wrapper = withoutComments(src("app/loading-wrapper.tsx"));
  const nav = wrapper.indexOf('className="fixed bottom-0');
  assert.notEqual(nav, -1, "the bottom navigation stopped being fixed to the bottom");
  const row = /\bh-(\d+)\b/.exec(wrapper.slice(nav, nav + 400));
  assert.ok(row, "the navigation's row no longer states its height");
  const under = /\.bottom-nav\s*\{[^}]*padding-bottom:\s*calc\((\d+(?:\.\d+)?)rem \+ var\(--safe-bottom\)\)/
    .exec(withoutCssComments(src("app/globals.css")));
  assert.ok(under, "the navigation's own bottom padding is no longer a rem plus the safe area");
  const navHeight = Number(row[1]) / 4 + Number(under[1]); // Tailwind's scale is quarter-rems

  const seat = /bottom: overNav \? "calc\((\d+(?:\.\d+)?)rem \+ var\(--safe-bottom\)\)"/
    .exec(withoutComments(src("components/InstallPrompt.tsx")));
  assert.ok(seat, "the banner no longer seats itself above the navigation by measurement");
  assert.equal(Number(seat[1]), navHeight, "the banner sits at a height the navigation stopped being");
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
