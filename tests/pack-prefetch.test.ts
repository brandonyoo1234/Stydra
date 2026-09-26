/**
 * What the pack page fetches besides the pack while the pack is loading.
 *
 * A <Link> prefetches its route as soon as it is on screen. On /pack that put
 * other routes on the student's connection in the same moment as the pack's
 * own reads, inside the wait for the first card.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/pack/[id]/page.tsx"));

/** Every opening <Link …> tag on the page whose href is exactly "/". */
function landingLinks(source: string): string[] {
  return [...source.matchAll(/<Link\b[^>]*\bhref="\/"[^>]*>/g)].map((m) => m[0]);
}

test("the pack page's links to the landing page never prefetch it", () => {
  const links = landingLinks(PAGE);
  // The wordmark in the header and the paused panel's "Done — see today". A
  // third one is a new link to decide about, not one to let through.
  assert.equal(links.length, 2, links.join("\n"));
  for (const link of links) assert.match(link, /\bprefetch=\{false\}/, link);
});

test("the landing-link scan sees a Link without the opt-out", () => {
  // The check above is only as good as this pattern, so it is run against the
  // shape it exists to catch.
  assert.deepEqual(landingLinks(`<Link href="/" className="x">`), [`<Link href="/" className="x">`]);
  assert.doesNotMatch(landingLinks(`<Link href="/" className="x">`)[0], /\bprefetch=\{false\}/);
  assert.deepEqual(landingLinks(`<Link href="/dashboard">`), []);
});
