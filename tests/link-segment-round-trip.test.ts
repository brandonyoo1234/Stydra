/**
 * A link names one pack, and every URL the app builds from it names that pack.
 *
 * `/share/[share_id]` and `/invite/[token]` are the two screens a stranger
 * meets this app through, and both are handed their id by the router, already
 * percent-decoded. That value is not what `newShareId` minted — it is whatever
 * survived a chat app, a forwarded message and a paste. Putting it back into a
 * URL as written is how one link starts telling two stories:
 *
 *   - `#` and `?` end a URL early. `/share/a%23b` reaches the page as `a#b`,
 *     and the raw spelling asks `/api/share/a` — a different pack, or none,
 *     underneath the heading `generateMetadata` wrote for `a#b`. The same
 *     truncation happens on the way back from signing in, so the reader who
 *     did exactly what the gate asked lands somewhere else.
 *   - `..` is resolved by the URL parser before the request leaves the
 *     browser. An address bar holding `%2E%2E%2Finvite%2Fx` would choose which
 *     endpoint this reader's `Authorization` header is sent to.
 *
 * So the rule, and it is one line at each site: a value that arrived as a path
 * segment goes back into a URL encoded. This file measures that the encoded
 * spelling round-trips for everything a browser can hand us and that the raw
 * one does not, and then checks the two screens still spell it that way.
 *
 * The same shape exists under `app/pack/[id]` and `app/quiz/[id]`, which
 * interpolate their raw `id` into `href`s. Those files belong to another pair
 * of hands; the scan below is scoped to the two routes this unit owns rather
 * than made tree-wide and left failing on somebody else's screen.
 */
import test from "node:test";
import assert from "node:assert/strict";

import { newShareId } from "../lib/share-link";
import { signInHref, safeInternalPath } from "../lib/safe-path";
import { sources } from "./source-scan";
import { withoutComments } from "./strip-comments";

const BASE = "https://stydra.app";

/**
 * What the server is actually asked for, given a path the browser was handed.
 *
 * The real `URL` parser, because that is the thing between the string and the
 * request: it resolves `..`, it cuts at `#` and `?`, and it leaves `%2F` alone.
 * `null` means the request isn't for that route at all — either it climbed out
 * of it or it grew a second segment, and both are a different handler.
 */
function askedFor(route: string, built: string): string | null {
  const url = new URL(built, BASE);
  if (!url.pathname.startsWith(route)) return null;
  const rest = url.pathname.slice(route.length);
  if (rest.includes("/")) return null;
  // The router decodes the segment before a route ever sees it.
  try {
    return decodeURIComponent(rest);
  } catch {
    return rest;
  }
}

/** Deterministic corpus — mulberry32, so a failure is the same failure twice. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Everything a `[share_id]` can arrive as.
 *
 * The hazards are named rather than hoped for, because a random string over a
 * safe alphabet proves nothing about this rule. Lone surrogates are not here
 * and cannot be: `encodeURIComponent` throws on one, and the only path to a
 * param is `decodeURIComponent`, which refuses their UTF-8 spelling — the
 * assertion for that is in the first test below.
 */
const HAZARDS = [
  "a#b", "a#", "#b", "a?b", "a?", "?b", "a?b#c",
  "..", "../invite/x", "../../dashboard", "a/b", "/", "//",
  "a%b", "a%2Fb", "%2E%2E", "%", "%zz",
  "a b", "a+b", "a&b", "a=b", "a;b", "a:b", "a@b", "a\\b",
  "café", "日本語", "ü", "a.b", ".", "…", "'", '"', "<b>", "a|b",
  "",
];

/**
 * The two strings a path segment cannot hold, whatever anyone does about it.
 *
 * `encodeURIComponent` leaves a dot alone — it is unreserved — and the URL
 * parser resolves a dot segment however it is spelled, `%2E` included, before
 * a request is ever made. So no encoding rescues `.` or `..`, and equally no
 * browser can hand one to the route: the normalisation that breaks them is the
 * same normalisation that stops them arriving. The test below measures both
 * halves of that rather than leaving it as an excuse for the exception.
 */
const UNREACHABLE = new Set([".", ".."]);

const MINTED = Array.from({ length: 24 }, (_, i) => newShareId(i * 4099 + 1));

const CORPUS: string[] = (() => {
  const next = rng(20260820);
  const alphabet = "0123456789abcdefghjkmnpqrstvwxyz#?%/. &+=:@\\uü";
  const random: string[] = [];
  while (random.length < 96) {
    const length = 1 + Math.floor(next() * 14);
    let out = "";
    for (let i = 0; i < length; i++) out += alphabet[Math.floor(next() * alphabet.length)];
    random.push(out);
  }
  return [...HAZARDS, ...MINTED, ...random];
})();

test("an encoded segment asks the route for exactly what the address bar held", () => {
  // The premise the whole rule rests on, measured rather than assumed.
  assert.throws(() => decodeURIComponent("%ED%A0%80"), "a lone surrogate stopped being unreachable");

  // No spelling of a dot segment survives, and none has to: the parser that
  // eats it on the way out is the parser that ate it on the way in.
  for (const dots of [".", "..", "%2E", "%2E%2E", "%2e%2E"]) {
    // Either it climbed out of the route or it collapsed to nothing. Neither
    // is a segment naming a pack, which is the whole of what matters here.
    const asked = askedFor("/share/", `/share/${dots}`);
    assert.ok(
      asked === null || asked === "",
      `${dots} stopped being resolved by the URL parser — it arrived as ${JSON.stringify(asked)}`,
    );
  }
  assert.equal(askedFor("/api/share/", `/api/share/${encodeURIComponent("..")}`), null);

  for (const value of CORPUS) {
    if (UNREACHABLE.has(value)) continue;
    const encoded = `/api/share/${encodeURIComponent(value)}`;
    assert.equal(
      askedFor("/api/share/", encoded),
      value,
      `the encoded request for ${JSON.stringify(value)} named something else`,
    );
    const back = `/share/${encodeURIComponent(value)}`;
    assert.equal(
      askedFor("/share/", back),
      value,
      `the encoded way back to ${JSON.stringify(value)} named something else`,
    );
  }
});

test("and the raw spelling asks for something else, in three different ways", () => {
  const wrong = CORPUS.filter((v) => askedFor("/api/share/", `/api/share/${v}`) !== v);

  // Discrimination: if the corpus stops containing links that diverge, this
  // whole file passes by saying nothing.
  assert.ok(wrong.length >= 20, `only ${wrong.length} of ${CORPUS.length} values diverge`);

  // 1. Off the route entirely — the address bar chose the endpoint.
  const elsewhere = wrong.filter((v) => askedFor("/api/share/", `/api/share/${v}`) === null);
  assert.ok(elsewhere.length >= 3, "no value sent the request to a different handler");
  assert.equal(new URL("/api/share/../invite/x", BASE).pathname, "/api/invite/x");

  // 2. Cut short into an id that is itself a perfectly good id, so nothing
  //    downstream has any way to notice. This is the one that puts one pack's
  //    cards under another link's preview.
  const truncated = wrong.filter((v) => {
    const asked = askedFor("/api/share/", `/api/share/${v}`);
    return asked !== null && asked !== "" && v.startsWith(asked);
  });
  assert.ok(truncated.length >= 5, "no value was silently cut short");
  assert.equal(askedFor("/api/share/", "/api/share/a#b"), "a");
  assert.equal(askedFor("/api/share/", "/api/share/a?b"), "a");

  // 3. Read as a different string rather than cut — `%` sequences.
  const reread = wrong.filter((v) => {
    const asked = askedFor("/api/share/", `/api/share/${v}`);
    return asked !== null && asked !== "" && !v.startsWith(asked);
  });
  assert.ok(reread.length >= 1, "no value came back as a different string");

  // And the honest half: for an id this app actually mints, the fix changes
  // nothing at all. The rule is about links that arrived mangled.
  for (const id of MINTED) {
    assert.equal(askedFor("/api/share/", `/api/share/${id}`), id);
    // The alphabet, not the length: what makes a minted id need no encoding
    // is that every character it can hold is one a path can hold. The hyphen
    // after the pack's number is one of those — unreserved, and left alone.
    assert.match(id, /^[0-9a-z-]+$/);
    assert.equal(encodeURIComponent(id), id);
  }
});

test("the way back from signing in comes back to the same link", () => {
  // `signInHref` puts the destination in a query string, which carries a `#`
  // safely — and then `router.push` resolves it as a URL again, where the `#`
  // is a fragment once more. Encoding the segment is what survives both.
  const comesBackTo = (dest: string): string | null => {
    const redirect = new URL(signInHref(dest), BASE).searchParams.get("redirect");
    const back = safeInternalPath(redirect);
    return back === null ? null : askedFor("/share/", back);
  };

  for (const value of CORPUS) {
    if (UNREACHABLE.has(value)) continue;
    assert.equal(
      comesBackTo(`/share/${encodeURIComponent(value)}`),
      value,
      `signing in from ${JSON.stringify(value)} came back to a different link`,
    );
  }

  const lost = CORPUS.filter((v) => comesBackTo(`/share/${v}`) !== v);
  assert.ok(lost.length >= 20, `only ${lost.length} readers would be returned to the wrong link`);
});

// ── and the two screens still spell it that way ─────────────────────────────

/** `app/share/[share_id]/page.tsx` -> `["share_id"]`. */
function paramsOf(rel: string): string[] {
  return [...rel.matchAll(/\[([^\]/]+)\]/g)].map((m) => m[1]);
}

/** Every `` `/…` `` template in a file, with the expressions inside it. */
function pathTemplates(code: string): { text: string; parts: string[] }[] {
  return [...withoutComments(code).matchAll(/`(\/[^`]*)`/g)].map((m) => ({
    text: m[1],
    parts: [...m[1].matchAll(/\$\{([^{}]*)\}/g)].map((p) => p[1].trim()),
  }));
}

const OWNED = (rel: string) =>
  ["app/share/", "app/invite/", "app/api/share/", "app/api/invite/"].some((d) => rel.startsWith(d));

test("no path this pair of routes builds carries a raw route param", () => {
  let templates = 0;
  let carrying = 0;
  const seen = new Set<string>();

  for (const [rel, code] of sources()) {
    if (!OWNED(rel)) continue;
    const params = paramsOf(rel);
    assert.ok(params.length > 0, `${rel} sits under no dynamic segment`);
    for (const { text, parts } of pathTemplates(code)) {
      templates++;
      for (const expr of parts) {
        for (const param of params) {
          if (!new RegExp(`(?<![\\w$])${param}(?![\\w$])`).test(expr)) continue;
          carrying++;
          seen.add(param);
          assert.equal(
            expr,
            `encodeURIComponent(${param})`,
            `${rel} builds \`${text}\` from a ${param} the address bar chose`,
          );
        }
      }
    }
  }

  // The scan has to be seeing the files, not passing on an empty walk.
  assert.ok(templates >= 8, `only ${templates} path templates found across both routes`);
  assert.ok(carrying >= 4, `only ${carrying} of them interpolate a route param`);
  assert.deepEqual([...seen].sort(), ["share_id", "token"]);
});

test("and the scan is what would have caught the raw one", () => {
  // The defect as it was written, run past the same walk.
  const before = pathTemplates("const backHere = `/share/${share_id}`;");
  assert.equal(before.length, 1);
  assert.deepEqual(before[0].parts, ["share_id"]);
  assert.notEqual(before[0].parts[0], "encodeURIComponent(share_id)");

  // And a near miss the rule must leave alone: a value this page computed.
  const after = pathTemplates("<Link href={`/pack/${savedId}`} />");
  assert.deepEqual(after[0].parts, ["savedId"]);
});
