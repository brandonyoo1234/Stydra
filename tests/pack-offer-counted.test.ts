/**
 * The pack page's Pro offer is counted when the health route has answered for
 * it, not when it is drawn.
 *
 * w59 split an offer's one question in two (`offerVerdict` in
 * lib/use-ai-health.ts): `clear` draws it, `counted` lets the `upgrade_shown`
 * that counts it be written. The home and the dashboard's card moved to
 * `counted`. The pack page's panel did not. It took the drawing half alone
 * and started its observer on that, and `clear` is also true on 2.5 s of
 * silence and on an "ok" the tab heard hours ago. With health answering 503 at
 * 3 s and the reader already at the panel, the panel was drawn at 2.5 s, the
 * row was written, the panel was taken back half a second later and the row
 * stayed: an impression of an offer nobody could take, in the denominator the
 * price is judged by.
 *
 * What is held here, read from the source because there is no DOM in this
 * suite (the screen was walked in a browser; see the session notes):
 *
 *  - the panel asks `useOfferVerdict(true)` once and takes both halves;
 *  - it is still drawn on `clear`, at the moment it was drawn before;
 *  - the observer that calls `onSeen` is started on `counted` and restarted
 *    when `counted` turns, which is what counts a panel that was already on
 *    screen when the answer came;
 *  - the fallback with no IntersectionObserver waits for `counted` too;
 *  - the page's one `upgrade_shown` still has no other road than `onSeen`;
 *  - the drawing-only hook is gone, so the next offer cannot count on it.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { offerVerdict } from "../lib/use-ai-health";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/pack/[id]/page.tsx"));
const HOOK = withoutComments(src("lib/use-ai-health.ts"));
const at = PAGE.indexOf("\nfunction ProOffer(");
const OFFER = PAGE.slice(at, PAGE.indexOf("\nfunction ", at + 1));
const count = (text: string, needle: string) => text.split(needle).length - 1;
/** The effect that owns the observer: from its `useEffect(` to its deps. */
const effect = (() => {
  const from = OFFER.indexOf("useEffect(() => {");
  const to = OFFER.indexOf("\n  }, [", from);
  return OFFER.slice(from, OFFER.indexOf("\n", to + 1));
})();

test("the answer that draws an offer is not always one that counts it", () => {
  // The case this file exists for: the patience ran out, nothing was heard.
  assert.deepEqual(offerVerdict({ answer: "unknown", settled: false }), { clear: true, counted: false });
  // An "ok" remembered from earlier in the tab, while the route is asked again.
  assert.deepEqual(offerVerdict({ answer: "ok", settled: false }), { clear: true, counted: false });
  // The route's own word.
  assert.deepEqual(offerVerdict({ answer: "ok", settled: true }), { clear: true, counted: true });
  assert.deepEqual(offerVerdict({ answer: "unknown", settled: true }), { clear: true, counted: true });
  assert.deepEqual(offerVerdict({ answer: "down", settled: true }), { clear: false, counted: false });
  assert.deepEqual(offerVerdict(null), { clear: false, counted: false });
});

test("the panel takes both halves of the verdict, from one question", () => {
  assert.ok(at > 0 && OFFER.length > 500 && effect.length > 200, "the panel or its effect was not found");
  assert.match(OFFER, /const \{ clear, counted \} = useOfferVerdict\(true\);/);
  assert.equal(count(PAGE, "useOfferVerdict("), 1);
  assert.match(PAGE, /import \{ isAiOutageCode, useAiDown, useOfferVerdict \} from "@\/lib\/use-ai-health";/);
  assert.doesNotMatch(PAGE, /useOfferClear/);
  assert.doesNotMatch(PAGE, /useAiVerdict|watchAiVerdict|watchAiHealth/);
});

test("the panel is drawn on `clear`, exactly as before", () => {
  assert.equal(count(OFFER, "if (!clear) return null;"), 1);
  const gone = OFFER.indexOf("if (!clear) return null;");
  assert.ok(gone < OFFER.search(/return \(\s*</), "a shape of the panel is drawn before the verdict is read");
  // `counted` decides nothing that is drawn: it is named where it is taken,
  // in the effect's guard and in the effect's deps, and nowhere else.
  assert.equal(count(OFFER, "counted"), 3);
  assert.equal(count(OFFER.slice(gone), "counted"), 0);
});

test("the impression waits for `counted`, and is taken up the moment it turns", () => {
  // The guard: no observer, and no fallback call, on a panel the route has not answered for.
  assert.match(effect, /^useEffect\(\(\) => \{\s*const el = box\.current;\s*if \(!el \|\| !onSeen \|\| !counted\) return;/);
  assert.doesNotMatch(effect, /!clear|\bclear\b/);
  // The deps: a new observer is started when `counted` turns true, and an
  // observer reports its target's position as soon as it observes, so a
  // panel already on screen is counted then with no scroll.
  assert.match(effect, /\}, \[onSeen, counted\]\);$/);
  assert.match(effect, /io\.observe\(el\);\s*return \(\) => io\.disconnect\(\);/);
  // Both calls sit under the guard: the old-browser fallback and the observer's.
  assert.equal(count(OFFER, "onSeen()"), 2);
  assert.equal(count(effect, "onSeen()"), 2);
  const guard = effect.indexOf("!counted) return;");
  assert.ok(guard > 0 && guard < effect.indexOf("onSeen()"));
  assert.match(effect, /if \(typeof IntersectionObserver === "undefined"\) \{\s*onSeen\(\);\s*return;\s*\}/);
  // Counted once, and still only when it is on screen, 80px clear of the bottom edge.
  assert.match(effect, /if \(!entries\.some\(\(e\) => e\.isIntersecting\)\) return;\s*io\.disconnect\(\);\s*onSeen\(\);/);
  assert.match(effect, /\{ rootMargin: "0px 0px -80px 0px" \}/);
  // Hooks before the early return.
  assert.ok(OFFER.indexOf("[onSeen, counted]") < OFFER.indexOf("if (!clear) return null;"));
});

test("the page's upgrade_shown has no road around the panel's onSeen", () => {
  assert.equal(count(PAGE, 'useFunnelOnce("upgrade_shown"'), 1);
  assert.match(PAGE, /const \[offerSeen, setOfferSeen\] = useState\(false\);/);
  assert.match(PAGE, /const markOfferSeen = useCallback\(\(\) => setOfferSeen\(true\), \[\]\);/);
  assert.match(PAGE, /useFunnelOnce\("upgrade_shown", offerSeen, \{/);
  assert.equal(count(PAGE, "setOfferSeen("), 1);
  // Every mount of the panel hands it that one callback.
  const mounts = PAGE.match(/<ProOffer [^>]*>/g) ?? [];
  assert.equal(mounts.length, 2);
  for (const mount of mounts) assert.match(mount, /onSeen=\{markOfferSeen\}/);
});

test("no hook hands an offer the drawing half alone", () => {
  assert.doesNotMatch(HOOK, /useOfferClear/);
  assert.equal(count(HOOK, "export function useOfferVerdict("), 1);
  // Nor does the raw source say to look at a hook that is gone.
  assert.doesNotMatch(src("lib/use-ai-health.ts"), /useOfferClear/);
  assert.doesNotMatch(src("app/pack/[id]/page.tsx"), /useOfferClear/);
});
