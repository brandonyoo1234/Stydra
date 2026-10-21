/**
 * No blank frame between the name step and the plans step.
 *
 * The plans step is its own chunk (`dynamic(..., { ssr: false })`), so the
 * name form carries none of the checkout code. It used to be requested only
 * once the step flipped to "plans", with no `loading`: between the name form
 * leaving and the chunk arriving the page drew nothing at all — on a phone, a
 * few hundred ms of empty screen on the step that sells Pro.
 *
 * Now the save warms the chunk before its plan read (a dynamic `import()`,
 * never a static one), and the `dynamic()` draws the plans' own frame while
 * it waits. There is no DOM in this suite, so these read the wiring.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { closeParen, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/onboarding/page.tsx"));
const MODULE = '"@/components/OnboardingPlans"';

/** The argument list of the `dynamic(...)` that loads the plans. */
function plansDynamic(): string {
  const m = /const\s+OnboardingPlans\s*=\s*dynamic\s*\(/.exec(PAGE);
  assert.ok(m, "the plans step is no longer loaded through dynamic()");
  const open = m.index + m[0].length - 1;
  return PAGE.slice(open, closeParen(PAGE, open) + 1);
}

/** The name save, from its declaration to its catch. */
function saveBody(): string {
  const start = PAGE.indexOf("async function runSaveUsername(");
  assert.ok(start >= 0, "the page has no runSaveUsername");
  const end = PAGE.indexOf("} catch", PAGE.indexOf("await readPlan(", start));
  assert.ok(end > start, "the name save lost its plan read or its catch");
  return PAGE.slice(start, end);
}

test("(a) the plans' dynamic() draws a frame while the chunk loads", () => {
  const args = plansDynamic();
  assert.ok(args.includes(`import(${MODULE})`), "the dynamic() no longer imports the plans");
  assert.match(args, /ssr\s*:\s*false/, "the plans step became server-rendered");
  const at = args.search(/\bloading\s*:/);
  assert.ok(at >= 0, "the plans' dynamic() has no loading: the step flips to an empty screen");
  // The frame is the plans' own: full height, the page background, and
  // nothing that moves or needs a translation key.
  const loading = args.slice(at);
  assert.match(loading, /min-h-\[100dvh\]|min-h-screen/, "the loading frame is not full height");
  assert.match(loading, /background:\s*S\.bg/, "the loading frame is not on the page background");
  assert.ok(!/animate-|\bt\(/.test(loading), "the loading frame moves or carries words");
});

test("(b) the save warms the plans chunk before it waits on the plan read", () => {
  const body = saveBody();
  const read = body.indexOf("await readPlan(");
  const warm = body.indexOf(`import(${MODULE})`);
  assert.ok(warm >= 0, "the name save never warms the plans chunk");
  assert.ok(warm < read, "the plans chunk is warmed only after the plan read");
  // Fire and forget: a failed warm-up must not reject the save; the dynamic()
  // fetches again when it mounts.
  assert.match(body.slice(warm), /^import\([^)]*\)\s*\.catch\(/, "the warm-up's failure is not caught");
  const awaited = body.slice(Math.max(0, warm - 12), warm);
  assert.ok(!/await\s*$/.test(awaited), "the save waits on the warm-up instead of the plan read");
});

test("(c) the name form's chunk stays free of checkout code", () => {
  // Every reference to the plans module is a dynamic import(): one in the
  // dynamic(), one in the warm-up, none static.
  assert.ok(!/^\s*import\b[^;]*from\s*"@\/components\/OnboardingPlans"/m.test(PAGE),
    "the page imports the plans statically");
  for (const m of PAGE.matchAll(/"@\/components\/OnboardingPlans"/g)) {
    assert.equal(PAGE.slice(m.index - 7, m.index), "import(", "a reference to the plans module is not a dynamic import()");
  }
  for (const mod of ["checkout", "launch-price", "plan", "use-ai-health", "checkout-link"]) {
    assert.ok(!new RegExp(`from\\s*"@/lib/${mod}"`).test(PAGE), `the page statically imports lib/${mod}`);
  }
  for (const c of ["CheckoutLink", "CheckoutTrust", "YearlyAlt", "AiDownNote"]) {
    assert.ok(!new RegExp(`from\\s*"@/components/${c}"`).test(PAGE), `the page statically imports ${c}`);
  }
});
