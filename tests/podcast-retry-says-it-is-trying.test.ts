/**
 * A Retry button has to change the screen it is pressed on.
 *
 * /podcast is behind the Max wall, and everything it draws comes from three
 * reads: the session, the profile row that holds the plan, and the pack list
 * with this month's recap count. Any of them failing raises a flag, and each
 * flag puts the same red banner up — "We couldn't load this", with a Retry
 * button in it. That button is the whole of what a subscriber locked out of a
 * feature they pay for can do.
 *
 * Pressing it re-ran the reads and lowered nothing. The failure flags are only
 * ever written again by the new read, which for the session-read failure is two
 * round trips away, so the screen kept the red banner up the entire time — and
 * both of the pending lines this screen has are *inside* the negation of a
 * failure flag: the picker's "Loading…" sits under `!loadFailed`, and
 * PlanUnknown draws its loading text only when `failed` is false. So a stale
 * flag was not merely a sentence that had stopped being true. It was the thing
 * holding down the only line that could have said a second attempt was under
 * way. Nothing on the screen moved, and the honest reading of a button that
 * does nothing is that it is broken.
 *
 * The rule this file encodes, in the page's own terms rather than by name:
 * every flag that draws a failure banner on this screen is lowered by the
 * function that banner offers as its retry, in the same click that raises the
 * pending flag and starts the read — from whatever combination of those flags
 * the screen happened to be in.
 *
 * Nothing here is asserted about the page's wording, and nothing names a state
 * variable that wasn't read out of the page first. The failure flags are
 * discovered from where `<LoadFailed>` is drawn and from what is handed to a
 * `failed` prop; the retry is discovered from what the banners pass as
 * `onRetry`; and the function that runs over the corpus is the page's own,
 * compiled out of its source.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src, block, guardsAt } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = "app/podcast/page.tsx";
const CODE = withoutComments(src(PAGE));
const PLAN_UNKNOWN = withoutComments(src("components/PlanUnknown.tsx"));

/* ------------------------------------------------------- reading the page */

/** Deterministic, so a failure is the same failure tomorrow. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

/** Every `const [x, setX] = useState(init)` on the page, by setter and by name. */
type Decl = { name: string; setter: string; initial: string };
const DECLS: Decl[] = [
  ...CODE.matchAll(/const\s*\[\s*(\w+)\s*,\s*(\w+)\s*\]\s*=\s*useState[^(]*\(([^)]*)\)/g),
].map((m) => ({ name: m[1], setter: m[2], initial: m[3].trim() }));

const BY_SETTER = new Map(DECLS.map((d) => [d.setter, d]));
const BY_NAME = new Map(DECLS.map((d) => [d.name, d]));

/** The identifier a JSX guard head is decided by: `loadFailed && …` → loadFailed. */
function leadingName(head: string): string | null {
  const m = /^\s*([A-Za-z_$][\w$]*)\s*(\?|&&|\|\|)/.exec(head);
  return m && BY_NAME.has(m[1]) ? m[1] : null;
}

/**
 * The flags this screen draws a failure banner from.
 *
 * Two shapes, because the screen has two: a banner rendered inline under a
 * guard, and one handed to a component as the verdict it should show. Both are
 * read out of the page rather than listed here, so a third failure banner added
 * later is covered by this file the day it appears.
 */
function failureFlags(): string[] {
  const found = new Set<string>();
  let at = -1;
  while ((at = CODE.indexOf("<LoadFailed", at + 1)) >= 0) {
    for (const head of guardsAt(CODE, at)) {
      const name = leadingName(head);
      if (name) { found.add(name); break; }
    }
  }
  for (const m of CODE.matchAll(/\bfailed=\{([A-Za-z_$][\w$]*)\}/g)) {
    if (BY_NAME.has(m[1])) found.add(m[1]);
  }
  return [...found];
}

const FLAGS = failureFlags();

/** The flag that says a read is in flight — the one the pending line is under. */
function pendingFlag(): { name: string; hiddenBy: string[] } {
  const at = CODE.indexOf('t("common.loading")');
  assert.ok(at > 0, "the picker no longer has a line that says it is still reading");
  const heads = guardsAt(CODE, at);
  const name = heads.map(leadingName).find((n): n is string => n !== null);
  assert.ok(name, "nothing decides whether the picker's loading line is shown");
  // Which failure flags, if any, that line is drawn inside the negation of.
  const hiddenBy = FLAGS.filter((f) => heads.some((h) => new RegExp(`!\\s*${f}\\b`).test(h)));
  return { name, hiddenBy };
}

const PENDING = pendingFlag();

/** The function every failure banner on this page offers as its retry. */
function retryBinding(): string {
  const handlers = [...CODE.matchAll(/onRetry=\{([^}]*)\}/g)].map((m) => m[1].trim());
  assert.ok(handlers.length >= 2, `only ${handlers.length} retry control(s) on this screen`);
  const names = new Set(handlers);
  assert.equal(
    names.size, 1,
    `the failure banners offer different retries: ${[...names].join(" / ")}`,
  );
  const name = [...names][0];
  assert.match(name, /^[A-Za-z_$][\w$]*$/, `the retry handed to a banner is an expression, not a binding: ${name}`);
  return name;
}

const RETRY = retryBinding();

/** That binding's arrow, lifted whole and compiled. */
function liftRetry() {
  const declAt = CODE.indexOf(`const ${RETRY} =`);
  assert.ok(declAt > 0, `the retry the banners name (${RETRY}) is not declared on this page`);
  const bodyAt = CODE.indexOf("{", declAt);
  const body = block(CODE, bodyAt);
  assert.ok(body.length < 500, `the retry scanned is ${body.length} chars — the walk overran`);
  const arrow = CODE.slice(CODE.indexOf("=", declAt) + 1, bodyAt + body.length);
  const setters = [...new Set([...body.matchAll(/\bset[A-Z]\w*/g)].map((m) => m[0]))];
  for (const s of setters) {
    assert.ok(BY_SETTER.has(s), `${s} is not a state setter declared on this page`);
  }
  const make = new Function(...setters, `return (${arrow});`) as (
    ...fns: ((v: unknown) => void)[]
  ) => () => void;
  return { arrow, setters, make };
}

const LIFTED = liftRetry();

/* ------------------------------------------------------------- the corpus */

/** A screen state: every declared piece of state this file cares about. */
type State = Record<string, unknown>;

/** Run the page's own retry over `before`, and hand back the state it leaves. */
function afterRetry(before: State): State {
  const after: State = { ...before };
  const impl = LIFTED.setters.map((setter) => (value: unknown) => {
    const key = BY_SETTER.get(setter)!.name;
    after[key] = typeof value === "function"
      ? (value as (prev: unknown) => unknown)(after[key])
      : value;
  });
  LIFTED.make(...impl)();
  return after;
}

/** The state names the retry writes, which is what a corpus has to vary. */
const TOUCHED = LIFTED.setters.map((s) => BY_SETTER.get(s)!.name);

/** The one the retry bumps rather than sets — the read it starts is keyed on it. */
function reloadKeyName(): string {
  const bumped = TOUCHED.filter((name) => {
    const probe: State = Object.fromEntries(TOUCHED.map((n) => [n, n === name ? 7 : false]));
    return afterRetry(probe)[name] !== 7;
  });
  const numeric = bumped.filter((n) => typeof afterRetry(
    Object.fromEntries(TOUCHED.map((x) => [x, x === n ? 7 : false])),
  )[n] === "number");
  assert.equal(numeric.length, 1, `${numeric.length} pieces of state are bumped rather than set`);
  return numeric[0];
}

const RELOAD_KEY = reloadKeyName();

function corpus(): State[] {
  const r = rng(20260820);
  const out: State[] = [];
  const base = (key: number): State => Object.fromEntries(
    TOUCHED.map((n) => [n, n === RELOAD_KEY ? key : r() < 0.5]),
  );
  // Every combination of the failure flags: the rule may not depend on which
  // of them was up, and the session-read failure raises a different one from
  // the pack-read failure.
  for (let mask = 0; mask < (1 << FLAGS.length); mask++) {
    const s = base(Math.floor(r() * 50));
    FLAGS.forEach((f, i) => { s[f] = Boolean(mask & (1 << i)); });
    out.push(s);
  }
  for (let i = 0; i < 40; i++) out.push(base(Math.floor(r() * 100_000)));
  return out;
}

const CASES = corpus();

/* ------------------------------------------------------------------ tests */

test("the page names its own failure banners, and there is more than one", () => {
  assert.ok(FLAGS.length >= 2, `only ${FLAGS.length} failure flag(s) found on ${PAGE}`);
  for (const f of FLAGS) {
    // "Lowered" only means something if the flag starts down. A flag whose
    // resting state were true would make every assertion below vacuous.
    assert.equal(BY_NAME.get(f)!.initial, "false", `${f} does not start as "no failure"`);
    assert.ok(TOUCHED.includes(f), `${f} draws a failure banner the retry never touches`);
  }
  assert.ok(!FLAGS.includes(PENDING.name), "the pending flag is also being read as a failure");
});

test("the pending line is unreachable while a failure claim stands", () => {
  // This is why a stale flag costs something rather than merely being untrue,
  // and it is measured off the page rather than assumed: the line that would
  // say a read is under way is rendered inside the negation of the failure
  // flag, so leaving that flag up leaves the screen with nothing to say.
  assert.ok(
    PENDING.hiddenBy.length >= 1,
    "the picker's loading line is no longer hidden by any failure flag",
  );
  // The other banner is the whole screen, and its component draws the failure
  // and the pending line out of one verdict — so the same flag decides both.
  assert.equal(
    PLAN_UNKNOWN.split("<LoadFailed").length - 1, 1,
    "PlanUnknown draws its failure banner in more than one place",
  );
  const guards = guardsAt(PLAN_UNKNOWN, PLAN_UNKNOWN.indexOf("<LoadFailed"));
  assert.match(
    guards[0] ?? "", /^\s*failed\s*\?/,
    "PlanUnknown's failure banner is no longer decided by the verdict it is passed",
  );
});

test("the corpus covers every way this screen can already be failing", () => {
  assert.ok(CASES.length >= 40, `only ${CASES.length} states`);
  for (const f of FLAGS) {
    assert.ok(
      CASES.filter((s) => s[f] === true).length >= 8,
      `${f} is up in fewer than 8 states`,
    );
    assert.ok(CASES.some((s) => s[f] === false), `${f} is never down`);
  }
  assert.ok(CASES.some((s) => FLAGS.every((f) => s[f] === true)), "no state has every banner up");
  assert.ok(CASES.some((s) => FLAGS.every((f) => s[f] === false)), "no state has every banner down");
  assert.ok(
    CASES.some((s) => s[PENDING.name] === true) && CASES.some((s) => s[PENDING.name] === false),
    "the corpus never varies whether a read was already in flight",
  );
  assert.ok(
    new Set(CASES.map((s) => s[RELOAD_KEY])).size >= 20,
    "the corpus retries from essentially one reload key",
  );
});

test("the retry lowers every banner it is offered from", () => {
  for (const before of CASES) {
    const after = afterRetry(before);
    for (const f of FLAGS) {
      assert.equal(
        after[f], false,
        `a retry pressed with ${FLAGS.filter((x) => before[x]).join("+") || "nothing"} showing left ${f} up`,
      );
    }
  }
});

test("the retry says a second attempt is under way", () => {
  for (const before of CASES) {
    assert.equal(
      afterRetry(before)[PENDING.name], true,
      `a retry pressed from ${JSON.stringify(before)} left the screen claiming nothing is happening`,
    );
  }
});

test("and it starts the read it is claiming to have started", () => {
  // Lowering the banners without re-running anything is the worse bug of the
  // two: the screen would then say it is loading, forever, with the button
  // that could have fixed it gone.
  for (const before of CASES) {
    const key = before[RELOAD_KEY] as number;
    assert.equal(
      afterRetry(before)[RELOAD_KEY], key + 1,
      `a retry from key ${key} did not ask for a fresh read`,
    );
  }
  // And the read is keyed on it: the loader's dependency list is where a bump
  // turns into a request.
  const readAt = CODE.indexOf("readCounted(");
  assert.ok(readAt > 0, "the pack read is no longer where this file expects it");
  const effect = CODE.lastIndexOf("useEffect(", readAt);
  const bodyAt = CODE.indexOf("{", effect);
  const tail = CODE.slice(bodyAt + block(CODE, bodyAt).length);
  assert.match(
    tail.slice(0, tail.indexOf(")") + 1),
    new RegExp(`\\[[^\\]]*\\b${RELOAD_KEY}\\b`),
    `the loader does not re-run when ${RELOAD_KEY} changes`,
  );
});

test("the retry is one function, and it is the one the banners press", () => {
  // Two buttons, and the one nobody thinks about is the one that gets it
  // wrong — so the rule is that there is only one of them to get wrong.
  assert.ok([...CODE.matchAll(/onRetry=\{/g)].length >= 2, "fewer than two retry controls");
  assert.ok(
    LIFTED.setters.length >= 3,
    `the retry writes only ${LIFTED.setters.length} pieces of state`,
  );
});
