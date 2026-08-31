/**
 * The IndexNow key file, and the list of URLs submitted with it.
 *
 * Both halves of this fail silently in production. The API answers 202 before
 * it has looked at the key, so a wrong key file produces a submission that
 * looks accepted and is thrown away minutes later with nothing logged
 * anywhere; and a page missing from the URL list is simply never announced,
 * which no report anywhere shows as an absence. Neither would surface as a
 * broken page, a type error or a failing build — this file is the only place
 * either one is checked.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  INDEXNOW_ENDPOINT,
  INDEXNOW_KEY,
  INDEXNOW_KEY_PATH,
  indexNowBody,
  submittedUrls,
} from "../lib/indexnow";
import { PUBLIC_PAGES, SITE_ORIGIN, canonicalUrl } from "../lib/public-pages";

const ROOT = join(import.meta.dirname, "..");

test("the file served at the key's path is named the key and contains the key", () => {
  // Renaming one half without the other is the whole failure mode, so both are
  // asserted against the same constant rather than against each other.
  const served = readFileSync(join(ROOT, "public", `${INDEXNOW_KEY}.txt`), "utf8");
  assert.equal(served.trim(), INDEXNOW_KEY);
  assert.equal(INDEXNOW_KEY_PATH, `/${INDEXNOW_KEY}.txt`);
});

test("the key is one the protocol accepts", () => {
  // 8-128 characters, hexadecimal or dashes. A key outside that is rejected at
  // submission, which is a 422 nobody is watching for.
  assert.match(INDEXNOW_KEY, /^[a-zA-Z0-9-]{8,128}$/);
});

test("every public page is submitted, and nothing else is", () => {
  // Derived from PUBLIC_PAGES on purpose: a hand-written list is right the day
  // it is written and short from the next page onwards. This is the assertion
  // that makes adding a page to the sitemap add it here too.
  assert.deepEqual(submittedUrls(), PUBLIC_PAGES.map((p) => canonicalUrl(p.path)));
  assert.ok(submittedUrls().length >= PUBLIC_PAGES.length);
  assert.ok(submittedUrls().length <= 10_000, "IndexNow takes 10,000 URLs per submission");
  assert.equal(new Set(submittedUrls()).size, submittedUrls().length, "a URL is listed twice");
  for (const url of submittedUrls()) {
    // The homepage's canonical is the bare origin — no trailing slash — which
    // is what the sitemap and every <link rel="canonical"> already say. It has
    // to be submitted in that spelling and not a tidied-up one: a URL
    // submitted in a form the site does not itself claim is a second URL.
    assert.ok(
      url === SITE_ORIGIN || url.startsWith(`${SITE_ORIGIN}/`),
      `${url} is not on this host`,
    );
  }
});

test("host is a hostname and keyLocation is a URL", () => {
  // The two fields the spec spells differently. Sending the origin as `host`
  // has the whole submission rejected for URLs that "do not belong to the
  // host" — and rejected asynchronously, so the POST still returns 202.
  const body = indexNowBody();
  assert.equal(body.host, "stydra.xyz");
  assert.equal(body.keyLocation, `${SITE_ORIGIN}${INDEXNOW_KEY_PATH}`);
  assert.equal(body.key, INDEXNOW_KEY);
  assert.match(INDEXNOW_ENDPOINT, /^https:\/\//);
});

test("the key file is not disallowed to the crawlers that read it", async () => {
  // It is served from public/ rather than a route, so nothing in app/robots.ts
  // covers it — but a future Disallow prefix could, and the ownership proof
  // being unfetchable is the one way this fails with everything else correct.
  const { default: robots } = await import("../app/robots");
  const rules = robots().rules;
  const disallow = (Array.isArray(rules) ? rules[0] : rules).disallow ?? [];
  for (const prefix of Array.isArray(disallow) ? disallow : [disallow]) {
    assert.equal(
      INDEXNOW_KEY_PATH.startsWith(prefix),
      false,
      `robots.txt disallows ${prefix}, which covers the key file`,
    );
  }
});
