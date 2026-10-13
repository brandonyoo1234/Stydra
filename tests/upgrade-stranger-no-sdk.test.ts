/**
 * /upgrade shows a reader with no account the buy buttons without first
 * downloading the auth SDK to be told they have no account.
 *
 * Measured on main with headless Chrome against the local production build
 * (360x740, CPU 4x, Slow 4G, cold, signed out, three runs): no Get Pro link
 * existed in the page until 5754, 6108 and 6558 ms, and each run fetched the
 * chunk holding the Supabase client. The two buy controls are drawn only once
 * somebody has said whether a session exists, and the only one asked was the
 * client, a chunk away, for an answer the browser's own storage already gives
 * every visitor who has never signed in.
 *
 * What has to stay true:
 *
 *  - the page decides "signed out" from the device before it asks for the
 *    client, and a reader it decides about never asks for it;
 *  - "signed out" is said only on evidence. A wrong one is a buy button in
 *    front of a subscriber, so a store that cannot be read, a stored token
 *    (stale or not) and an address finishing a sign-in all go to the client,
 *    as every reader did before. This is the difference from `authHint()`,
 *    which calls a store it cannot read "out";
 *  - the lines are /upgrade's alone: lib/auth-hint.ts is in every page's first
 *    scripts and did not grow for this.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { withoutComments } from "./strip-comments";
import { src } from "./source-scan";
import { knownStranger } from "../app/upgrade/known-stranger";
import { authHint } from "../lib/auth-hint";

const NOWHERE = { search: "", hash: "" };
const none = () => [] as string[];
const refuses = () => { throw new DOMException("The operation is insecure.", "SecurityError"); };

test("a browser holding no session token, on a plain address, is a known stranger", () => {
  assert.equal(knownStranger(none, NOWHERE), true);
  assert.equal(knownStranger(() => ["stydra-lang", "theme", "sb-nothing", "my-auth-token"], NOWHERE), true);
  assert.equal(knownStranger(none, { search: "?plan=pro&billing=monthly", hash: "" }), true);
  assert.equal(knownStranger(none, null), true, "no address at all is not an address finishing a sign-in");
});

test("a stored token goes to the client, whole or chunked, among any other keys", () => {
  assert.equal(knownStranger(() => ["sb-abcdefgh-auth-token"], NOWHERE), false);
  assert.equal(knownStranger(() => ["theme", "sb-127-auth-token.0", "sb-127-auth-token.1"], NOWHERE), false);
});

test("a store that cannot be read is not an empty one", () => {
  assert.equal(knownStranger(refuses, NOWHERE), false);
  // The same store, asked the way every other page asks: "out". That answer is
  // right where it is used and is the one this page must not take.
  assert.equal(authHint(refuses), "out");
});

test("an address finishing a sign-in goes to the client, whatever storage says", () => {
  for (const where of [
    { search: "?code=x", hash: "" },
    { search: "?plan=pro&code=abc", hash: "" },
    { search: "", hash: "#access_token=x" },
    { search: "", hash: "#access_token=x&type=signup" },
    { search: "", hash: "#error_description=Email+link+is+invalid+or+has+expired" },
  ]) {
    assert.equal(knownStranger(none, where), false, JSON.stringify(where));
  }
});

test("the address is read before storage, so a store that throws is never the answer for a sign-in link", () => {
  let asked = 0;
  const counted = () => { asked++; return []; };
  assert.equal(knownStranger(counted, { search: "?code=x", hash: "" }), false);
  assert.equal(asked, 0);
});

/**
 * The page calls `knownStranger()` bare, so the reader it runs with is the
 * default one, and every test above hands in its own. These put a store on
 * `globalThis` and let the default read it: a default that answered "empty"
 * without looking would call every subscriber on a plain address a stranger.
 */
function withBrowser<T>(storage: PropertyDescriptor | null, where: { search: string; hash: string } | null, run: () => T): T {
  const had = {
    localStorage: Object.getOwnPropertyDescriptor(globalThis, "localStorage"),
    window: Object.getOwnPropertyDescriptor(globalThis, "window"),
  };
  const put = (name: "localStorage" | "window", d: PropertyDescriptor | null | undefined) => {
    Reflect.deleteProperty(globalThis, name);
    if (d) Object.defineProperty(globalThis, name, { ...d, configurable: true });
  };
  put("localStorage", storage);
  put("window", where ? { value: { location: where } } : null);
  try {
    return run();
  } finally {
    put("localStorage", had.localStorage);
    put("window", had.window);
  }
}
// Methods on the prototype and entries as own properties, as a Storage has them.
const holding = (...names: string[]): PropertyDescriptor => ({
  value: Object.assign(Object.create({ getItem: () => null, setItem: () => {}, key: () => null }), Object.fromEntries(names.map((n) => [n, "x"]))),
});

test("called bare, as the page calls it, it reads this browser's own storage and address", () => {
  assert.equal(withBrowser(holding("theme", "sb-x-auth-token"), NOWHERE, () => knownStranger()), false, "a stored token was not seen");
  assert.equal(withBrowser(holding("stydra-lang", "sb-x-auth-token.0", "sb-x-auth-token.1"), NOWHERE, () => knownStranger()), false);
  assert.equal(withBrowser(holding("stydra-lang", "theme"), NOWHERE, () => knownStranger()), true, "a readable store with no token is the stranger this is for");
  assert.equal(withBrowser(holding(), NOWHERE, () => knownStranger()), true);
  assert.equal(withBrowser(holding(), { search: "?code=x", hash: "" }, () => knownStranger()), false, "the address the default reads is the window's");
});

test("called bare, a store that refuses is not an empty one, however it refuses", () => {
  const insecure = () => { throw new DOMException("The operation is insecure.", "SecurityError"); };
  // Safari with storage blocked: naming `localStorage` is what throws.
  assert.equal(withBrowser({ get: insecure }, NOWHERE, () => knownStranger()), false);
  // A store that can be named and not listed.
  assert.equal(withBrowser({ value: new Proxy({}, { ownKeys: insecure }) }, NOWHERE, () => knownStranger()), false);
  // No such global at all.
  assert.equal(withBrowser(null, NOWHERE, () => knownStranger()), false);
  assert.equal(withBrowser({ value: null }, NOWHERE, () => knownStranger()), false);
});

const PAGE = withoutComments(src("app/upgrade/page.tsx"));
const loadAt = PAGE.indexOf("await loadSupabase()");
const effect = PAGE.slice(PAGE.lastIndexOf("useEffect(", loadAt), PAGE.indexOf("}, [reloadKey]);", loadAt));

test("/upgrade settles a known stranger before it asks for the Supabase client, and then never asks", () => {
  assert.ok(loadAt > 0 && effect.length > 0, "the session effect is no longer where it was");
  const early = /^useEffect\(\(\) => \{\s*let alive = true;\s*void \(async \(\) => \{\s*if \(knownStranger\(\)\) \{\s*setSignedOut\(true\);\s*return;\s*\}/.exec(effect);
  assert.ok(early, "the first thing the effect does is no longer the device's own answer");
  assert.ok(effect.indexOf("loadSupabase") > early[0].length, "the client is asked for before the device is");
  // Nothing awaited in front of it: the client strips `?code=` and the
  // fragment from the address once it has read them.
  assert.doesNotMatch(early[0], /\bawait\b/);
  // Asked with no arguments, so it is this browser's storage and this address.
  assert.equal(PAGE.split("knownStranger(").length - 1, 1, "the decision is made in more than one place");
});

test("the retry still runs the whole effect, and the outage branch is as it was", () => {
  assert.match(PAGE, /\}, \[reloadKey\]\);/);
  assert.match(effect, /if \(isSessionOutage\(userError\)\) \{[\s\S]*?setPlanFailed\(true\);\s*\} else \{\s*setSignedOut\(true\);\s*\}/);
});

test("the decision is /upgrade's own file, built on the shared predicates and nothing heavier", () => {
  const helper = withoutComments(src("app/upgrade/known-stranger.ts"));
  const imports = [...helper.matchAll(/from\s*["']([^"']+)["']/g)].map((m) => m[1]);
  assert.deepEqual(imports, ["@/lib/auth-hint"]);
  assert.match(helper, /import \{ addressCarriesSignIn, isAuthTokenKey \} from/);
  assert.doesNotMatch(helper, /authHint\(|import\(/);
  assert.doesNotMatch(withoutComments(src("lib/auth-hint.ts")), /knownStranger/, "lib/auth-hint.ts is in every page's first scripts");
});
