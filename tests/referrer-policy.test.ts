/**
 * A page whose address names somebody's work sends no request its address.
 *
 * /pack/<id>, /quiz/<id>, /share/<token> and /invite/<token> carry the id in
 * the path, and the site-wide `strict-origin-when-cross-origin` still hands
 * the whole of it to every same-origin request, and to any request that is
 * not a downgrade only the origin. next.config.ts sets `strict-origin` on
 * those four, so the id stays in the address bar. Measured on main with
 * `next start` and `curl -I`: all four answered
 * `strict-origin-when-cross-origin`.
 *
 * Resolved the way Next resolves `headers()`: every entry whose source matches
 * the path, in order, the last value of a key winning
 * (node_modules/next/dist/docs/01-app/03-api-reference/05-config/
 * 01-next-config-js/headers.md), each source compiled the way the server
 * compiles it (`buildCustomRoute` in
 * node_modules/next/dist/server/lib/router-utils/filesystem.js): strict, one
 * optional trailing slash, and case-insensitive, since this app does not set
 * `caseSensitiveRoutes`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { getPathMatch } from "next/dist/shared/lib/router/utils/path-match";
import { modifyRouteRegex } from "next/dist/lib/redirect-status";
import nextConfig from "../next.config";

async function headersAt(path: string): Promise<Map<string, string>> {
  assert.equal(typeof nextConfig.headers, "function", "next.config.ts sets no headers");
  assert.equal(nextConfig.experimental?.caseSensitiveRoutes, undefined, "routes became case-sensitive; resolve them that way here");
  const out = new Map<string, string>();
  for (const entry of await nextConfig.headers!()) {
    const match = getPathMatch(entry.source, { strict: true, removeUnnamedParams: true, regexModifier: (regex) => modifyRouteRegex(regex), sensitive: false });
    if (match(path) === false) continue;
    for (const { key, value } of entry.headers) out.set(key.toLowerCase(), value);
  }
  return out;
}

const PACK = "3f2b8c1e-9a4d-4e6f-b7c2-5d8e1a0f9c34";

test("a page with an id in its path sends no request the path", async () => {
  for (const path of [`/pack/${PACK}`, `/pack/${PACK}/`, "/quiz/77", "/share/ab12cd", "/invite/tok9", `/pack/${PACK}/anything`, `/PACK/${PACK}`]) {
    assert.equal((await headersAt(path)).get("referrer-policy"), "strict-origin", `${path} still sends its address`);
  }
});

test("every other page keeps the site's policy, and the id pages keep every other header", async () => {
  const site = await headersAt("/");
  // `/` alone of these also states its language; tests/locale-pages.test.ts owns that header.
  assert.equal(site.get("content-language"), "en");
  site.delete("content-language");
  assert.equal(site.get("referrer-policy"), "strict-origin-when-cross-origin");
  for (const path of ["/try", "/auth", "/onboarding", "/upload", "/dashboard", "/claim", "/packs", "/quizzes", "/quiz", "/quiz/", "/pack", "/sharex/ab12"]) {
    assert.deepEqual(await headersAt(path), site, `${path} lost or changed a header`);
  }
  for (const path of [`/pack/${PACK}`, "/quiz/77", "/share/ab12cd", "/invite/tok9"]) {
    const here = await headersAt(path);
    for (const [key, value] of site) {
      if (key !== "referrer-policy") assert.equal(here.get(key), value, `${path} lost ${key}`);
    }
  }
});
