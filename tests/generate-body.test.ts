/**
 * Every field a generation request carries is a field the route reads.
 *
 * /upload sent `carry` on every generation for months. It was there to stop
 * /api/generate folding the anonymous /try demo into the new account — the
 * fold found the demo by IP, which behind a campus or carrier NAT is somebody
 * else, and it charged a pack for cards nobody received. Both halves of that
 * were fixed at the source: `claimAnonPack` claims by the signed cap cookie
 * only, and it writes no usage row at all. The flag outlived its job by a long
 * way, and nothing said so, because a JSON field nobody reads is silent — it
 * typechecks, it serialises, it arrives, and `body.carry` is simply never
 * mentioned on the other side.
 *
 * That silence is the thing this closes. A field that is sent and not read is
 * either dead weight or a fix that was never wired up, and the two look
 * identical from either end. The route's own body type is the list of what it
 * reads, so the check is: whatever a client puts in the object, the route has
 * a name for.
 *
 * Only the two clients that post to this route. /try, /podcast and the landing
 * demo post to their own routes with their own shapes, and rolling them in
 * would make this a scan of every fetch in the app rather than a statement
 * about one contract.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { src, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";

const ROUTE = withoutComments(src("app/api/generate/route.ts"));
const CLIENTS = ["app/upload/page.tsx", "app/notes/page.tsx"] as const;

/** The names in the route's `let body: { … }` annotation. */
const READS: string[] = (() => {
  const m = ROUTE.match(/let body: \{([^}]*)\}/);
  assert.ok(m, "the route stopped declaring what it reads");
  const names = [...m[1].matchAll(/(\w+)\??:/g)].map((x) => x[1]);
  assert.ok(names.length >= 2, `only found ${names.join(", ")} — the shape of the annotation changed`);
  return names;
})();

/** The top-level keys of the object this file posts to /api/generate. */
function sent(rel: string): string[] {
  const code = withoutComments(src(rel));
  const at = code.indexOf('fetchWithDeadline("/api/generate"');
  assert.ok(at > 0, `${rel} no longer posts to /api/generate`);
  const call = code.slice(at, closeParen(code, code.indexOf("(", at)));
  const body = call.match(/JSON\.stringify\(\{([^}]*)\}\)/);
  assert.ok(body, `${rel}'s request body is not an object literal any more`);
  // `notes,` and `notes: transcript,` both name the field `notes`; a spread
  // hides its keys from a scan like this one and is caught separately below.
  return [...body[1].matchAll(/(?:^|,)\s*(\w+)\s*(?::|,|$)/g)].map((m) => m[1]);
}

test("nothing is sent to the generator that the generator does not read", () => {
  for (const rel of CLIENTS) {
    const keys = sent(rel);
    assert.ok(keys.includes("notes"), `${rel} sends no notes`);
    for (const key of keys) {
      assert.ok(READS.includes(key), `${rel} sends "${key}" and the route reads ${READS.join(", ")}`);
    }
  }
});

test("the body is written out, not spread in", () => {
  // A `...(cond ? { x } : {})` is exactly how `carry` got in, and it is the one
  // shape the scan above cannot see through: the keys are inside a nested
  // object and the test passes by finding nothing. Conditional fields are rare
  // enough here that banning the spread is cheaper than parsing it.
  for (const rel of CLIENTS) {
    const code = withoutComments(src(rel));
    const at = code.indexOf('fetchWithDeadline("/api/generate"');
    const call = code.slice(at, closeParen(code, code.indexOf("(", at)));
    const body = call.match(/JSON\.stringify\(\{([^}]*)\}\)/);
    assert.ok(body && !body[1].includes("..."), `${rel} spreads fields into the request body`);
  }
});

test("the route still reads each one", () => {
  // The other direction, and the reason this is not just a lint: a name in the
  // annotation that nothing destructures is the same dead field seen from the
  // server's end.
  const after = ROUTE.slice(ROUTE.indexOf("body = await request.json()"));
  for (const key of READS) {
    assert.match(after, new RegExp(`body\\??\\.${key}\\b`), `the route declares ${key} and never reads it`);
  }
});
