/**
 * "Try again" has to try again at the page that failed.
 *
 * There is one cached offline document and it answers every navigation the
 * network refused. The service worker serves it in place — `respondWith` on the
 * request it could not fetch, no redirect — so the address in the bar is still
 * the page the student asked for: /pack/42, /review, /quiz/9?tab=cards. That
 * address is the only surviving record of what they wanted; the body they are
 * looking at knows nothing about it.
 *
 * So a retry control on that body cannot name a path. Any path it names is the
 * right page for exactly one of the addresses it is served under and the wrong
 * page for all the others — and it overwrites the address bar on its way, which
 * is where the failed URL was being kept. The href has to be resolved by the
 * browser at click time against the document's own address, which is what an
 * empty reference does.
 *
 * Two ways to get this wrong, and the rule below rejects both:
 *
 *  - landing somewhere else: `/`, `/dashboard`, `./`, `?retry=1` — the student
 *    pressed "try again" and got a different page, or the same page asked for
 *    differently.
 *  - landing here and fetching nothing: `#`. Per the HTML navigation algorithm
 *    a same-document target whose fragment is non-null is a scroll, so the one
 *    control on the screen would do nothing at all while looking like a retry.
 *
 * Written as a rule over generated addresses rather than as a value check,
 * because the defect is not "the href says /" — it is that a fixed address
 * cannot be the address of a page it was cached before anyone asked for.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { routesOnDisk, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

const page = withoutComments(src("app/offline/page.tsx"));
const worker = withoutComments(src("public/sw.js"));

const ORIGIN = "https://stydra.com";

/** Deterministic, so the corpus below is the same corpus on every machine. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

type Click = {
  /** Where the click lands, ignoring the fragment. */
  address: string;
  /** Whether following it issues a request at all. */
  requests: boolean;
};

/**
 * Following `href` from a document currently at `documentUrl`.
 *
 * `requests` is false only for a same-document target carrying a fragment: a
 * relative reference never inherits the base's fragment, so it has one exactly
 * when it is written with one.
 */
function follow(href: string, documentUrl: string): Click {
  const here = new URL(documentUrl);
  const target = new URL(href, here);
  const address = target.origin + target.pathname + target.search;
  const sameDocument = address === here.origin + here.pathname + here.search;
  return { address, requests: !(sameDocument && href.includes("#")) };
}

/** Whether `href` is a retry of `documentUrl` — lands there, and asks for it. */
function retries(href: string, documentUrl: string): boolean {
  const click = follow(href, documentUrl);
  const here = new URL(documentUrl);
  return click.requests && click.address === here.origin + here.pathname + here.search;
}

/** Concrete addresses the worker can serve the offline document under. */
function corpus(): string[] {
  const r = rng(20260818);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
  const QUERIES = ["", "", "?tab=cards", "?next=%2Fpack%2F7", "?lang=si", "?a=1&b=2"] as const;
  const HASHES = ["", "", "", "#main", "#card-3"] as const;

  const out: string[] = [];
  for (const route of routesOnDisk()) {
    for (let i = 0; i < 3; i++) {
      // A dynamic segment is a real value by the time a browser asks for it.
      const path = route.replace(/\[[^\]]+\]/g, () =>
        r() < 0.5 ? String(1 + Math.floor(r() * 9000)) : Math.floor(r() * 1e12).toString(36),
      );
      out.push(ORIGIN + path + pick(QUERIES) + pick(HASHES));
    }
  }
  return out;
}

const ADDRESSES = corpus();

/** The href of the one control on the fallback, as written in the source. */
function retryHref(): string {
  const hrefs = [...page.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
  assert.equal(
    hrefs.length,
    1,
    `app/offline/page.tsx has ${hrefs.length} links; this rule is about the one control on it`,
  );
  return hrefs[0];
}

test("the corpus is the shape the rule is about", () => {
  assert.ok(ADDRESSES.length >= 40, `only ${ADDRESSES.length} addresses generated`);

  const paths = new Set(ADDRESSES.map((u) => new URL(u).pathname));
  assert.ok(paths.size >= 20, `only ${paths.size} distinct paths`);
  assert.ok(paths.has("/"), "the corpus never includes the site root");
  assert.ok([...paths].filter((p) => p !== "/").length >= 19, "the corpus is nearly all root");
  assert.ok(
    [...paths].some((p) => p.split("/").length > 2),
    "the corpus has no nested path, which is where a directory-relative href goes wrong",
  );
  assert.ok(
    ADDRESSES.filter((u) => new URL(u).search !== "").length >= 5,
    "the corpus has no query strings, so it cannot see a retry that drops one",
  );
  assert.ok(
    ADDRESSES.filter((u) => new URL(u).hash !== "").length >= 5,
    "the corpus has no fragments, so it cannot see a retry that only scrolls",
  );
});

test("the retry control asks for the page that failed, whichever page that was", () => {
  const href = retryHref();
  const missed = ADDRESSES.filter((u) => !retries(href, u));
  assert.deepEqual(
    missed.slice(0, 5),
    [],
    `href="${href}" is not a retry of ${missed.length}/${ADDRESSES.length} of the addresses it is served under`,
  );
});

test("a control that names a path is wrong nearly everywhere it is shown", () => {
  // The discrimination guard: if the corpus could not tell the fixed hrefs
  // apart from the resolved one, the test above would pass on the defect.
  for (const fixed of ["/", "/dashboard", "/offline", "./", "..", "?retry=1", `${ORIGIN}/`]) {
    const wrong = ADDRESSES.filter((u) => !retries(fixed, u)).length;
    assert.ok(
      wrong >= ADDRESSES.length - 3,
      `href="${fixed}" retried ${ADDRESSES.length - wrong} addresses; the corpus is not discriminating`,
    );
  }
  // And the other failure: lands in the right place, asks for nothing.
  for (const scroll of ["#", "#main"]) {
    assert.equal(
      ADDRESSES.filter((u) => retries(scroll, u)).length,
      0,
      `href="${scroll}" counted as a retry somewhere; a fragment click issues no request`,
    );
    assert.ok(
      ADDRESSES.every((u) => follow(scroll, u).address === new URL(u).origin + new URL(u).pathname + new URL(u).search),
      `href="${scroll}" was rejected for the wrong reason — it does land on this document`,
    );
  }
});

test("the failed address survives, because the worker answers in place", () => {
  // The rule above only holds while the document's address is the one the
  // student asked for. A redirect to /offline would make every retry a retry of
  // the fallback, forever, and nothing on the page would look any different.
  const branch = worker.match(/if \(request\.mode === "navigate"\) \{[\s\S]*?\n  \}/)?.[0];
  assert.ok(branch, "public/sw.js no longer has a navigation branch to answer with");
  assert.match(
    branch,
    /caches\.match\(OFFLINE_URL\)[\s\S]*?return cached \?\? Response\.error\(\)/,
    "the navigation fallback no longer returns the cached body itself",
  );
  assert.doesNotMatch(branch, /redirect/i, "a redirect would move the address the retry resolves against");
});

test("the retry is a document navigation, not something the app has to be running to do", () => {
  // Nothing on this page can rely on the app's JavaScript: it is shown because
  // a fetch failed, which is also how the chunks fail to arrive.
  assert.doesNotMatch(page, /next\/link/, "the fallback imports the client router");
  assert.doesNotMatch(page, /"use client"/, "the fallback became a client component");
  assert.match(page, /<a\s+[\s\S]*?href="/, "the retry control is no longer an anchor");
  assert.doesNotMatch(page, /target=/, "a retry that opens a second tab leaves the first one on this page");
});
