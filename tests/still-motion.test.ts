/**
 * `/`'s drawings render their first frame without `motion`, and that frame is
 * the one `motion` would have drawn.
 *
 * The animation library is about 54 KB compressed and it used to be part of
 * `/`'s own chunk — the last script to arrive on a phone, so the hero's "try
 * it" link sat unhydrated for about ten seconds on slow mobile data waiting for
 * a library the first frame does not use. components/still-motion.tsx draws
 * that frame with plain elements and swaps `motion`'s in once the page is idle.
 * The swap is only invisible if the two print the same HTML, so that is what
 * this renders and compares: each still element against the `motion` element
 * it stands in for, with the props the landing page actually gives them, and
 * the whole scroll story still against the whole scroll story live.
 *
 * Then the other half, which is what the change was for and which no type
 * check can see: that nothing on `/`'s path imports `motion` by value, so the
 * bundler cannot put it back in front of the first tap.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h, type ComponentType, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { motionValue } from "motion/react";
import {
  SETTLED_KIT,
  SETTLE_AFTER_MS,
  STILL_KIT,
  loadMotionKit,
  startDrawing,
  still,
  stillStyle,
  type KitEnv,
  type MotionKit,
} from "../components/still-motion";
import { MOTION_KIT } from "../components/motion-kit";
import { ScrollStory, STEP_RANGES, TRACKS, cardTracks } from "../components/ScrollStory";
import ScrollStoryMotion from "../components/ScrollStoryMotion";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const EASE = [0.16, 1, 0.3, 1];
const enter = { initial: { opacity: 0, y: 6 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0 } };

/**
 * The hero window's shape, drawn with one kit: a config, a presence, and each
 * element it uses. `poses` is the entrance every element is given — the hero's
 * own unless a test says otherwise.
 */
function heroWith(K: MotionKit, poses: typeof enter = enter): ReactNode {
  return h(K.Config, { reducedMotion: "user", transition: { duration: 0.24, ease: EASE } },
    h("div", { "aria-hidden": true, className: "overflow-hidden" },
      h(K.Presence, null,
        h(K.P, { key: "processed", ...poses, className: "mt-4 inline-flex", style: { color: "var(--primary)" } }, "processed")),
      h(K.Presence, { mode: "wait" },
        h(K.Div, { key: "waiting", ...poses, className: "space-y-2.5" }, h("div", { className: "h-3" }))),
      h("ol", null,
        h(K.Li, { key: "a", ...poses, className: "flex", style: { color: "var(--text)" } }, "step")),
      h(K.Div, { key: "card", ...poses, className: "rounded-lg p-3", style: { background: "var(--bg)", border: "1px solid var(--border)" } }, "card")));
}

test("each still element prints the HTML its motion element prints, in the hero's own props", () => {
  const first = renderToString(heroWith(STILL_KIT));
  const live = renderToString(heroWith(MOTION_KIT));
  assert.equal(first, live);
  // Anti-vacuity: the entrance really is printed, so the equality above is
  // over the styles and not over two renders that both dropped them.
  assert.match(live, /style="opacity:0;transform:translateY\(6px\)"/);
  assert.match(live, /style="color:var\(--primary\);opacity:0;transform:translateY\(6px\)"/);
});

test("a scrubbed value at rest prints as motion prints the value it rests at", () => {
  // Raw keys first in the order written, then the animated ones, transforms
  // folded into one `transform` with the ones at their default left out — and
  // opacity clamped, which a keyframe table can overshoot.
  const cases: [Record<string, number | string>, string][] = [
    [{ opacity: 1, y: 30, scale: 1, willChange: "transform" }, "notes sheet"],
    [{ scaleY: 0, background: "var(--primary)" }, "rail line"],
    [{ opacity: 0, x: -143, y: 26, rotate: 0, scale: 1, background: "var(--bg)", border: "1px solid var(--border)", willChange: "transform" }, "flying card"],
    [{ scale: 0.97 }, "stage"],
    [{ scale: 1, rotate: 0, x: 0 }, "every transform at its default"],
    [{ opacity: 1.4, color: "var(--muted)" }, "overshooting opacity"],
    [{ x: 120, rotate: -5, scaleY: 0.5, skewX: 3 }, "transform order"],
  ];
  const WRAPPED = new Set(["opacity", "x", "y", "rotate", "scale", "scaleY", "skewX"]);
  for (const [style, name] of cases) {
    const asStill: Record<string, unknown> = {};
    const asLive: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(style)) {
      const scrubbed = WRAPPED.has(key) && typeof value === "number";
      asStill[key] = scrubbed ? still(value) : value;
      asLive[key] = scrubbed ? motionValue(value) : value;
    }
    const a = renderToString(h(STILL_KIT.Div, { className: "x", style: asStill }));
    const b = renderToString(h(MOTION_KIT.Div, { className: "x", style: asLive }));
    assert.equal(a, b, `the ${name} prints differently before motion arrives`);
  }
  // And the function itself, for the one case above whose answer is easy to
  // get wrong by reading motion's source: nothing to transform is "none".
  assert.equal(stillStyle({ scale: still(1), rotate: still(0) }).transform, "none");
});

test("the scroll story's still frame is its live frame at the top of the section", () => {
  const before = renderToString(h(ScrollStory as ComponentType));
  const after = renderToString(h(ScrollStoryMotion as ComponentType));
  assert.equal(before, after, "the scroll story would change on screen when motion arrives");
  // Anti-vacuity: the frame has its opening pose in it — the notes sheet in,
  // the review panel out to the right, the stage slightly scaled down.
  assert.match(after, /will-change:transform;opacity:1;transform:translateY\(30px\)/);
  assert.match(after, /opacity:0;transform:translateX\(120px\)/);
  assert.match(after, /class="col-span-8" style="transform:scale\(0.97\)"/);
  assert.ok(after.length > 10_000, "the story rendered almost nothing");
});

test("the still frame is every track's first keyframe", () => {
  // Which is only the frame at the top of the section while every track starts
  // at or after zero, since `useTransform` clamps below its first input. A
  // track that started before zero would rest part-way along it instead.
  const tracks = [
    ...Object.values(TRACKS),
    ...[0, 1, 2, 3].flatMap((i) => Object.values(cardTracks(i))),
    ...STEP_RANGES.map((r) => ({ at: r.at, to: r.opacity })),
  ];
  assert.ok(tracks.length > 40, "the story has fewer tracks than it draws");
  for (const tr of tracks) {
    assert.equal(tr.at.length, tr.to.length, "a track's positions and values are different lengths");
    assert.ok(tr.at[0] >= 0 && tr.at.every((x, i) => i === 0 || x >= tr.at[i - 1]) && tr.at.at(-1)! <= 1,
      `track at [${tr.at}] is not an ascending run inside [0, 1]`);
  }
});

/** The module specifiers a file imports by value — `import type` excluded. */
function valueImports(code: string): string[] {
  return [...code.matchAll(/^\s*import\s+(?!type\b)[^;]*?from\s+"([^"]+)"/gm)].map((m) => m[1]);
}

test("nothing on the landing page's path imports motion before it is idle", () => {
  // The whole point, and the part a green type check and a green build both
  // miss: one static import of `motion/react` anywhere below `/` puts all of it
  // back in the page's own chunk.
  const onPath = ["app/landing-page.tsx", "components/ScrollStory.tsx", "components/still-motion.tsx"];
  for (const rel of onPath) {
    const code = withoutComments(src(rel));
    assert.ok(!valueImports(code).includes("motion/react"), `${rel} imports motion by value`);
    for (const lazy of ["motion-live", "motion-kit", "ScrollStoryMotion"]) {
      assert.ok(!valueImports(code).some((m) => m.endsWith(`/${lazy}`)),
        `${rel} imports ${lazy} statically, and ${lazy} is motion`);
    }
    // One door, and only one: an `import()` of either half on its own gets
    // its own copy of the library from the bundler, and a laptop that reaches
    // the scroll story downloads `motion` twice.
    for (const half of ["motion-kit", "ScrollStoryMotion"]) {
      assert.ok(!new RegExp(`import\\("[^"]*/${half}"\\)`).test(code),
        `${rel} loads ${half} by its own import(), not through motion-live`);
    }
  }
  // Both drawings are reached, through the same `import()`.
  assert.match(withoutComments(src("components/still-motion.tsx")), /import\("\.\/motion-live"\)/);
  assert.match(withoutComments(src("components/ScrollStory.tsx")), /import\("\.\/motion-live"\)/);
  const door = withoutComments(src("components/motion-live.ts"));
  assert.match(door, /export \{ MOTION_KIT \} from "\.\/motion-kit"/);
  assert.match(door, /export \{ default as ScrollStoryMotion \} from "\.\/ScrollStoryMotion"/);
  // And the two halves that are motion really are.
  assert.ok(valueImports(withoutComments(src("components/motion-kit.tsx"))).includes("motion/react"));
  assert.ok(valueImports(withoutComments(src("components/ScrollStoryMotion.tsx"))).includes("motion/react"));
});

// ── a hero that motion never reaches ────────────────────────────────────────
//
// The still kit prints each element's entrance pose, and the hero's entrance
// starts at opacity 0. That is invisible on purpose for the first frame, and
// it was also every frame for anyone `motion` never reached: the reel only
// started on the live kit, so a reader with reduced motion saw an empty window
// until the chunk arrived (four seconds on fast mobile data, twelve and a half
// on slow), and a failed download left it empty for good.

test("the settled kit prints the pose motion comes to rest on", () => {
  // What `motion` prints for an element that starts where it ends — the frame
  // its entrance finishes on — and the settled kit has to print that from the
  // hero's real entrance, which starts somewhere else.
  const resting = { initial: enter.animate, animate: enter.animate, exit: enter.exit };
  const settled = renderToString(heroWith(SETTLED_KIT));
  assert.equal(settled, renderToString(heroWith(MOTION_KIT, resting)));
  assert.doesNotMatch(settled, /opacity:0/, "an element of the settled hero is still invisible");
  assert.match(settled, /style="color:var\(--primary\);opacity:1;transform:none"/);
  // And the still kit is not that, which is why the settled one exists.
  assert.match(renderToString(heroWith(STILL_KIT)), /opacity:0/);
});

/**
 * A browser for `loadMotionKit` to run in: a clock, an idle callback, and a
 * `motion` download that answers when the test says so.
 */
function fakeBrowser(reduced: boolean) {
  let now = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  let nextId = 1;
  const schedule = (fn: () => void, at: number) => {
    const id = nextId++;
    timers.set(id, { at, fn });
    return () => void timers.delete(id);
  };
  const idle: (() => void)[] = [];
  let answer: { resolve: (k: MotionKit) => void; reject: (e: Error) => void } | null = null;
  let loads = 0;
  const used: { kit: MotionKit; at: number }[] = [];
  const env: KitEnv = {
    reduced: () => reduced,
    load: () => {
      loads++;
      return new Promise<MotionKit>((resolve, reject) => {
        answer = { resolve, reject };
      });
    },
    idle: (fn) => {
      idle.push(fn);
      return () => {
        const i = idle.indexOf(fn);
        if (i >= 0) idle.splice(i, 1);
      };
    },
    later: (fn, ms) => schedule(fn, now + ms),
  };
  const settle = () => new Promise<void>((r) => setImmediate(r));
  return {
    env,
    used,
    take: (kit: MotionKit) => void used.push({ kit, at: now }),
    get loads() {
      return loads;
    },
    get pending() {
      return timers.size + idle.length;
    },
    goIdle() {
      for (const fn of idle.splice(0)) fn();
    },
    async arrive(kit: MotionKit) {
      answer!.resolve(kit);
      await settle();
    },
    async fail() {
      answer!.reject(new Error("ChunkLoadError"));
      await settle();
    },
    advance(ms: number) {
      const until = now + ms;
      for (;;) {
        const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
        if (!next || next[1].at > until) break;
        timers.delete(next[0]);
        now = next[1].at;
        next[1].fn();
      }
      now = until;
    },
  };
}

test("a reader who asked for less motion gets the finished frame at once, and no motion download", () => {
  const b = fakeBrowser(true);
  loadMotionKit(b.take, b.env);
  assert.deepEqual(b.used, [{ kit: SETTLED_KIT, at: 0 }], "the reduced-motion hero waited for something");
  b.goIdle();
  b.advance(SETTLE_AFTER_MS * 3);
  assert.equal(b.loads, 0, "motion was fetched for a reader who will never see it move");
  assert.equal(b.used.length, 1);
});

test("motion that arrives in time is the kit, and the deadline is dropped", async () => {
  const b = fakeBrowser(false);
  loadMotionKit(b.take, b.env);
  assert.deepEqual(b.used, [], "the hero decided before the page was idle");
  b.goIdle();
  assert.equal(b.loads, 1);
  b.advance(SETTLE_AFTER_MS - 1);
  await b.arrive(MOTION_KIT);
  assert.deepEqual(b.used, [{ kit: MOTION_KIT, at: SETTLE_AFTER_MS - 1 }]);
  assert.equal(b.pending, 0, "the deadline is still set after motion arrived");
  b.advance(SETTLE_AFTER_MS * 3);
  assert.equal(b.used.length, 1, "the hero was settled after motion had already started it");
});

test("a motion download that fails shows the finished frame then, not at the deadline", async () => {
  const b = fakeBrowser(false);
  loadMotionKit(b.take, b.env);
  b.goIdle();
  b.advance(800);
  await b.fail();
  assert.deepEqual(b.used, [{ kit: SETTLED_KIT, at: 800 }], "a failed download left the hero empty");
  assert.equal(b.pending, 0);
  b.advance(SETTLE_AFTER_MS * 3);
  assert.equal(b.used.length, 1);
});

test("a motion download that stalls shows the finished frame at the deadline, and a late one is ignored", async () => {
  const b = fakeBrowser(false);
  loadMotionKit(b.take, b.env);
  b.goIdle();
  b.advance(SETTLE_AFTER_MS - 1);
  assert.deepEqual(b.used, []);
  b.advance(1);
  assert.deepEqual(b.used, [{ kit: SETTLED_KIT, at: SETTLE_AFTER_MS }], "a stalled download left the hero empty");
  // Taking it now would remount every card at opacity 0 and replay the reel
  // from blank notes, in front of someone already shown the finished pack.
  await b.arrive(MOTION_KIT);
  assert.equal(b.used.length, 1, "a late motion replaced a hero that had already finished");
});

test("the deadline also covers a page that never goes idle", () => {
  const b = fakeBrowser(false);
  loadMotionKit(b.take, b.env);
  b.advance(SETTLE_AFTER_MS);
  assert.deepEqual(b.used, [{ kit: SETTLED_KIT, at: SETTLE_AFTER_MS }]);
});

test("leaving the page stops the decision, whatever it was waiting on", async () => {
  const before = fakeBrowser(false);
  loadMotionKit(before.take, before.env)();
  assert.equal(before.pending, 0, "leaving before idle left a callback or the deadline behind");
  before.goIdle();
  before.advance(SETTLE_AFTER_MS * 2);
  assert.equal(before.loads, 0);
  assert.deepEqual(before.used, []);

  const during = fakeBrowser(false);
  const stop = loadMotionKit(during.take, during.env);
  during.goIdle();
  stop();
  await during.arrive(MOTION_KIT);
  during.advance(SETTLE_AFTER_MS * 2);
  assert.deepEqual(during.used, [], "a kit was handed to a hero that had gone");
});

test("a drawing plays on the live kit, ends on the settled one, and waits on the still one", () => {
  const calls: string[] = [];
  const stop = () => void calls.push("stop");
  const play = () => {
    calls.push("play");
    return stop;
  };
  const end = () => void calls.push("end");

  assert.equal(startDrawing(STILL_KIT, play, end), undefined);
  assert.deepEqual(calls, [], "the reel started on the still kit, whose every beat mounts at opacity 0");

  assert.equal(startDrawing(SETTLED_KIT, play, end), undefined);
  assert.deepEqual(calls, ["end"]);

  assert.equal(startDrawing(MOTION_KIT, play, end), stop, "the reel's own stop is not what the effect gets back");
  assert.deepEqual(calls, ["end", "play"]);
});

test("the hero goes through that decision, and the kit through the loader", () => {
  const page = withoutComments(src("app/landing-page.tsx"));
  // One effect starts the reel, and it is this one: a second `playReel(` — or
  // this one un-wrapped — is a reel started on whatever kit happens to be in.
  assert.match(page, /useEffect\(\(\) => startDrawing\(K, \(\) => playReel\(\{ show \}\), \(\) => show\(REEL_END\)\), \[K\]\);/);
  assert.equal(page.match(/playReel\s*\(/g)?.length, 1, "the reel is started somewhere other than through startDrawing");
  const kit = withoutComments(src("components/still-motion.tsx"));
  assert.match(kit, /useEffect\(\(\) => loadMotionKit\(setKit\), \[\]\);/);
  assert.equal(kit.match(/setKit\(/g)?.length ?? 0, 0, "the kit is set somewhere other than by loadMotionKit");
});
