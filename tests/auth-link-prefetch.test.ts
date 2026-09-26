/**
 * /auth does not prefetch the terms and privacy pages.
 *
 * Both links sit under the sign-up button, so they are in view as soon as the
 * form is, and a `<Link>` in view prefetches its route by default. Measured on
 * a local production build, that was nine requests and about 35 KB in the
 * second after hydration, on the Slow 4G connection the Supabase client and
 * the sign-up request are about to need, for pages almost nobody opens from
 * here. A tap still navigates; it fetches the page then.
 *
 * Nor the landing page, through the wordmark at the top: in view from the
 * first paint, it was four requests for `/` and two chunks of about 65 KB,
 * for a page a visitor who came to sign up rarely goes back to.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const PAGE = withoutComments(src("app/auth/page.tsx"));

for (const href of ["/terms", "/privacy", "/"]) {
  test(`the ${href} link on /auth is not prefetched`, () => {
    const links = [...PAGE.matchAll(new RegExp(`<Link\\b[^>]*\\bhref="${href}"[^>]*>`, "g"))].map((m) => m[0]);
    assert.equal(links.length, 1, `expected exactly one ${href} link on /auth`);
    assert.match(links[0], /\bprefetch=\{false\}/, `the ${href} link prefetches its route again`);
  });
}
