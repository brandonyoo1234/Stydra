/**
 * Live Notes and the recap player ask the phone to stay awake.
 *
 * Live Notes is sold as "record your lecture": phone on the desk, untouched,
 * forty minutes. A phone left alone locks in thirty seconds to two minutes,
 * the page is then hidden and recognition stops, and a lecture cannot be
 * recorded twice. The recap is the same phone in a pocket. On main
 * `grep -rn wakeLock app lib components` returned nothing, and a counter
 * around `navigator.wakeLock.request` in headless Chrome read 0 after Start
 * recording and 0 while a recap was being spoken.
 *
 * `holdAwake` is run here against a fake navigator and document: the request,
 * the release, the re-request the browser makes necessary by dropping the
 * lock whenever the page is hidden, the request that settles after Stop, and
 * the browsers that have no such API or refuse. Then the two screens are
 * pinned against their source, because the suite has no DOM to press Start
 * in.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { holdAwake, type WakeEnv, type WakeSentinel } from "../lib/wake-lock";
import { src, block } from "./source-scan";
import { withoutComments } from "./strip-comments";

type FakeSentinel = WakeSentinel & { released: boolean; releases: number };

/** A browser's worth of wake lock: counts what is asked, held and let go. */
function fakeBrowser(opts: { defer?: boolean; reject?: boolean; throwSync?: boolean } = {}) {
  const sentinels: FakeSentinel[] = [];
  const settle: Array<() => void> = [];
  const listeners = new Set<() => void>();
  const state = { requests: 0, types: [] as string[], visibility: "visible", reject: !!opts.reject };
  const env = {
    navigator: {
      wakeLock: {
        request(type: "screen"): Promise<WakeSentinel> {
          state.requests++;
          state.types.push(type);
          if (opts.throwSync) throw new Error("NotAllowedError");
          if (state.reject) return Promise.reject(new Error("NotAllowedError"));
          const sentinel: FakeSentinel = {
            released: false,
            releases: 0,
            release() {
              this.releases++;
              this.released = true;
              return Promise.resolve();
            },
          };
          sentinels.push(sentinel);
          if (!opts.defer) return Promise.resolve(sentinel);
          return new Promise((resolve) => settle.push(() => resolve(sentinel)));
        },
      },
    },
    document: {
      get visibilityState() { return state.visibility; },
      addEventListener(_type: "visibilitychange", fn: () => void) { listeners.add(fn); },
      removeEventListener(_type: "visibilitychange", fn: () => void) { listeners.delete(fn); },
    },
  } satisfies WakeEnv;
  return {
    env,
    state,
    sentinels,
    listeners,
    held: () => sentinels.filter((s) => !s.released).length,
    /** Let every deferred request resolve. */
    grant() { for (const go of settle.splice(0)) go(); },
    /** What the browser does to a hidden page: it drops every lock. */
    hide() {
      state.visibility = "hidden";
      for (const s of sentinels) s.released = true;
      for (const fn of [...listeners]) fn();
    },
    show() {
      state.visibility = "visible";
      for (const fn of [...listeners]) fn();
    },
  };
}

/** Long enough for every promise chained on a settled request to run. */
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

test("holding asks the browser for the screen, once", async () => {
  const b = fakeBrowser();
  holdAwake(b.env);
  await tick();
  assert.equal(b.state.requests, 1);
  assert.deepEqual(b.state.types, ["screen"]);
  assert.equal(b.held(), 1);
});

test("the release lets the screen sleep, and a second call does nothing", async () => {
  const b = fakeBrowser();
  const release = holdAwake(b.env);
  await tick();
  release();
  await tick();
  assert.equal(b.held(), 0);
  assert.equal(b.sentinels[0].releases, 1);
  release();
  release();
  await tick();
  assert.equal(b.sentinels[0].releases, 1, "released once, however often it is called");
  assert.equal(b.state.requests, 1);
  assert.equal(b.listeners.size, 0, "and it stops listening for the page coming back");
});

test("coming back to the page asks again while it is still held", async () => {
  const b = fakeBrowser();
  const release = holdAwake(b.env);
  await tick();
  b.hide();
  await tick();
  assert.equal(b.state.requests, 1, "a hidden page is not asked for: the browser refuses it");
  assert.equal(b.held(), 0, "the browser dropped the lock");
  b.show();
  await tick();
  assert.equal(b.state.requests, 2);
  assert.equal(b.held(), 1, "held again on return");
  // And every time after that.
  b.hide();
  b.show();
  await tick();
  assert.equal(b.state.requests, 3);
  assert.equal(b.held(), 1);
  release();
  await tick();
  assert.equal(b.held(), 0);
});

test("a visibility event with the lock still in hand does not take a second one", async () => {
  const b = fakeBrowser();
  const release = holdAwake(b.env);
  await tick();
  // Some browsers fire `visibilitychange` to visible without having dropped it.
  b.show();
  b.show();
  await tick();
  assert.equal(b.state.requests, 1);
  release();
  await tick();
  assert.equal(b.held(), 0, "so the one release lets go of everything that was taken");
});

test("coming back after the release asks for nothing", async () => {
  const b = fakeBrowser();
  const release = holdAwake(b.env);
  await tick();
  release();
  b.hide();
  b.show();
  await tick();
  assert.equal(b.state.requests, 1);
  assert.equal(b.held(), 0);
});

test("a release before the request settles releases the lock that arrives late", async () => {
  const b = fakeBrowser({ defer: true });
  const release = holdAwake(b.env);
  await tick();
  assert.equal(b.state.requests, 1);
  release(); // Stop pressed inside the request
  b.grant();
  await tick();
  assert.equal(b.sentinels.length, 1);
  assert.equal(b.sentinels[0].releases, 1, "the late sentinel is let go");
  assert.equal(b.held(), 0, "nothing keeps the screen on over a recording that ended");
});

test("a return while the first request is still out does not ask twice", async () => {
  const b = fakeBrowser({ defer: true });
  const release = holdAwake(b.env);
  b.show();
  b.show();
  await tick();
  assert.equal(b.state.requests, 1);
  b.grant();
  await tick();
  assert.equal(b.held(), 1);
  release();
  await tick();
  assert.equal(b.held(), 0);
});

test("no wake lock API: nothing is thrown and the release is still callable", () => {
  for (const env of [
    {},
    { navigator: null, document: null },
    { navigator: {}, document: fakeBrowser().env.document },
    { navigator: { wakeLock: undefined } },
  ] as WakeEnv[]) {
    let release: (() => void) | undefined;
    assert.doesNotThrow(() => { release = holdAwake(env); });
    assert.equal(typeof release, "function");
    assert.doesNotThrow(() => { release!(); release!(); });
  }
  // And with nothing passed at all, which is what the server render does.
  assert.doesNotThrow(() => holdAwake()());
});

test("a refused request ends quietly, and a later hold still works", async () => {
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => { unhandled.push(reason); };
  process.on("unhandledRejection", onUnhandled);
  try {
    const b = fakeBrowser({ reject: true });
    const release = holdAwake(b.env);
    await tick();
    assert.equal(b.state.requests, 1);
    assert.equal(b.held(), 0);
    // Still held as far as the caller knows, so the return asks again.
    b.state.reject = false;
    b.hide();
    b.show();
    await tick();
    assert.equal(b.state.requests, 2);
    assert.equal(b.held(), 1);
    release();
    await tick();
    assert.equal(b.held(), 0);

    // A fresh hold after a refused one.
    b.state.reject = true;
    const first = holdAwake(b.env);
    await tick();
    first();
    b.state.reject = false;
    const second = holdAwake(b.env);
    await tick();
    assert.equal(b.held(), 1);
    second();
    await tick();
    assert.equal(b.held(), 0);

    // A request that throws instead of rejecting.
    const thrower = fakeBrowser({ throwSync: true });
    assert.doesNotThrow(() => holdAwake(thrower.env)());

    // A sentinel whose release rejects.
    const sour = fakeBrowser();
    const let_go = holdAwake(sour.env);
    await tick();
    sour.sentinels[0].release = () => Promise.reject(new Error("already released"));
    assert.doesNotThrow(let_go);
    await tick();
    await tick();
    assert.deepEqual(unhandled, [], "no rejection is left unhandled");
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});

test("the helper never writes to the console", () => {
  const source = withoutComments(src("lib/wake-lock.ts"));
  assert.doesNotMatch(source, /console\./, "a courtesy the browser refused is not an error to report");
});

// The two screens.

const NOTES = withoutComments(src("app/notes/page.tsx"));
const PODCAST = withoutComments(src("app/podcast/page.tsx"));

/** The body of a function declared in the notes page. */
function notesFn(name: string): string {
  const at = NOTES.indexOf(`function ${name}(`);
  assert.notEqual(at, -1, `the notes page declares ${name}`);
  return block(NOTES, NOTES.indexOf("{", NOTES.indexOf(")", at)));
}

test("Live Notes holds the screen when a recording starts", () => {
  assert.match(NOTES, /import \{ holdAwake \} from "@\/lib\/wake-lock";/);
  const start = notesFn("startRecording");
  assert.match(start, /awakeRef\.current = holdAwake\(\);/);
  // Behind the capability check: a browser that cannot record holds nothing.
  assert.ok(start.indexOf("if (!supported) return;") < start.indexOf("holdAwake()"));
  // Any earlier hold is let go first, so two presses never leave two locks.
  assert.ok(start.indexOf("awakeRef.current?.();") !== -1 && start.indexOf("awakeRef.current?.();") < start.indexOf("holdAwake()"));
});

test("Live Notes lets the screen sleep on every way a recording ends", () => {
  const stop = notesFn("stopRecording");
  assert.match(stop, /awakeRef\.current\?\.\(\);\s*awakeRef\.current = null;/);
  // `stopRecording` is the only place the recording flag comes down, so the
  // refused microphone and the missing one release through it too.
  assert.equal(NOTES.match(/setRecording\(false\)/g)?.length, 1, "one place ends a recording");
  assert.ok(stop.includes("setRecording(false)"));
  // And on leaving the page mid-lecture: the unmount cleanup, which is the
  // block that retires the recogniser.
  const retire = NOTES.indexOf("retireRecognition(recognitionRef.current);");
  assert.notEqual(retire, -1);
  const cleanupEnd = NOTES.indexOf("}, []);", retire);
  assert.match(NOTES.slice(retire, cleanupEnd), /awakeRef\.current\?\.\(\);\s*awakeRef\.current = null;/);
  // Nowhere else takes a hold.
  assert.equal(NOTES.match(/holdAwake\(/g)?.length, 1);
});

test("the recap player holds the screen exactly while a playback is outstanding", () => {
  assert.match(PODCAST, /import \{ holdAwake \} from "@\/lib\/wake-lock";/);
  // One effect keyed on `playing`: up takes the hold, and its cleanup (pause,
  // stop, end, engine error, unmount) is the release `holdAwake` returned.
  assert.match(
    PODCAST,
    /useEffect\(\(\) => \{\s*if \(!playing\) return;\s*return holdAwake\(\);\s*\}, \[playing\]\);/,
  );
  assert.equal(PODCAST.match(/holdAwake\(/g)?.length, 1);
  // The exits the effect relies on all take `playing` down.
  for (const exit of ["onEnd: () => { setPlaybackStarted(false); setPlaying(false);", "onError: () => { setPlaybackStarted(false); setPlaying(false); }"]) {
    assert.ok(PODCAST.includes(exit), `the player still has: ${exit}`);
  }
  for (const name of ["pauseScript", "stopScript"]) {
    const at = PODCAST.indexOf(`function ${name}()`);
    assert.notEqual(at, -1);
    assert.ok(block(PODCAST, PODCAST.indexOf("{", at)).includes("setPlaying(false)"), `${name} takes playing down`);
  }
});
