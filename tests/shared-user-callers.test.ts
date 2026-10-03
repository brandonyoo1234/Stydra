/**
 * Who asks the auth server "who is this?" on a hard load of /pack/<id>, run for
 * real: the language provider's profile sync and its picker's save, and the
 * tutor chrome's library read, each lifted out of its own component and run
 * against a real supabase-js client over a stub `fetch`.
 *
 * All three mount in the same commit as the pack page, with the same stored
 * token, and all three want the same answer. The page and the tutor chrome
 * went through `sharedGetUser` (lib/shared-user.ts); the provider was the one
 * still sending its own GET /auth/v1/user, a second round trip on the same
 * phone in the same second (w29's T5 harness counted it). The page's own call
 * is driven for real in tests/pack-load.test.ts; here it is the one line it
 * comes down to, `sharedGetUser(client)`, so what is under test is the other
 * two callers' code as they have it.
 *
 * And the provider's rules stay what they were: the signed-in locale comes
 * from the profile, a signed-out visitor's comes from storage or the address
 * with no auth request at all, and a link that names a language wins.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { createClient } from "@supabase/supabase-js";

import { src, block, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { sharedGetUser } from "../lib/shared-user";
import { readProfile, saveProfile } from "../lib/profile";
import { isSessionOutage } from "../lib/supabase-errors";
import { readAllowance } from "../lib/usage-month";
import { readOwnedAndShared } from "../lib/study-packs";
import { coerceStoredPacks } from "../lib/pack-shape";
import { PLAN_CHAT_QUOTA } from "../lib/plan";
import { DEFAULT_LOCALE, STORAGE_KEY, detectLocale, isLocale, localeFromSearch, urlWithoutLangParam } from "../lib/i18n";
import { languageForEmptyProfile } from "../lib/i18n/account-language";

/* ------------------------------------------------------------- the data */

const HOST = "https://callers.supabase.co";
const AUTH_KEY = "callers-auth-key";
const USER = {
  id: "cccccccc-0000-4000-8000-00000000000c", aud: "authenticated", role: "authenticated",
  email: "c@example.com", app_metadata: {}, user_metadata: {}, created_at: "2025-01-02T00:00:00Z",
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

function memoryStorage(seed: Record<string, string> = {}) {
  const held = new Map(Object.entries(seed));
  return {
    held,
    getItem: (k: string) => held.get(k) ?? null,
    setItem: (k: string, v: string) => { held.set(k, v); },
    removeItem: (k: string) => { held.delete(k); },
  };
}

type Sent = { method: string; path: string; body: unknown };

/**
 * A real client over a stub `fetch`. `language` is what the reader's profile
 * row holds (undefined: no row); `signedUpIn` is the `user_metadata.language`
 * the signup form wrote. Every request is logged.
 */
function world({ signedIn = true, language, signedUpIn }: {
  signedIn?: boolean; language?: string | null; signedUpIn?: string;
} = {}) {
  const user = signedUpIn === undefined ? USER : { ...USER, user_metadata: { language: signedUpIn } };
  const sent: Sent[] = [];
  let pending = 0;
  let lastActivity = Date.now();
  const fetchStub = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? "GET").toUpperCase();
    let body: unknown = null;
    try { body = typeof init?.body === "string" ? JSON.parse(init.body) : null; } catch {}
    sent.push({ method, path: url.pathname, body });
    pending++;
    lastActivity = Date.now();
    try {
      await sleep(15);
      if (url.pathname === "/auth/v1/user") return json(200, user);
      const table = url.pathname.replace("/rest/v1/", "");
      if (table === "profiles" && method === "GET") {
        return json(200, language === undefined ? [] : [{ user_id: USER.id, plan: "free", language }]);
      }
      if (table === "profiles") return json(200, [{ user_id: USER.id }]);
      return json(200, [], { "Content-Range": "*/0" });
    } finally {
      pending--;
      lastActivity = Date.now();
    }
  };
  const session = JSON.stringify({
    access_token: "header.payload.signature", refresh_token: "refresh", token_type: "bearer",
    expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user,
  });
  const client = createClient(HOST, "anon-key", {
    auth: {
      storage: memoryStorage(signedIn ? { [AUTH_KEY]: session } : {}),
      storageKey: AUTH_KEY, autoRefreshToken: false, persistSession: true, detectSessionInUrl: false,
    },
    global: { fetch: fetchStub as unknown as typeof fetch },
  });
  async function settle() {
    const until = Date.now() + 3000;
    while (Date.now() < until) {
      await sleep(5);
      if (pending === 0 && Date.now() - lastActivity > 40) return;
    }
    assert.fail("never went quiet");
  }
  const userRequests = () => sent.filter((r) => r.path === "/auth/v1/user").length;
  const profileWrites = () => sent.filter((r) => r.path === "/rest/v1/profiles" && r.method !== "GET");
  return { client, sent, settle, userRequests, profileWrites };
}

/* ---------------------------------------------------------------- lifting */

/** Compiles `source` into a function of `names`, the way the component closes over them. */
function lift(source: string, names: string[], file: string) {
  const js = ts.transpileModule(`exports.make = (${names.join(", ")}) => ${source};`, {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
  }).outputText;
  const exported: Record<string, unknown> = {};
  new Function("exports", "module", js)(exported, { exports: exported });
  assert.equal(typeof exported.make, "function", `${file} didn't compile`);
  return (values: Record<string, unknown>) => {
    for (const n of names) assert.ok(n in values, `nothing supplied for ${n}`);
    return (exported.make as (...v: unknown[]) => unknown)(...names.map((n) => values[n]));
  };
}

const PROVIDER = withoutComments(src("app/language-provider.tsx"));
const CHROME = withoutComments(src("app/ai-tutor-chrome.tsx"));

/** The provider's mount effect, as `() => cleanup`. */
const MOUNT_BODY = (() => {
  const at = PROVIDER.indexOf("useEffect(() => {\n    let cancelled = false;");
  assert.ok(at > 0, "the provider's mount effect moved");
  const body = block(PROVIDER, PROVIDER.indexOf("{", at));
  assert.match(body, /readProfile/, "the lifted block is not the profile sync");
  return body;
})();

/** `setLocale`'s callback, as `(l) => void`. */
const PICK_FN = (() => {
  const at = PROVIDER.indexOf("const setLocale = useCallback(");
  assert.ok(at > 0, "setLocale moved");
  const open = PROVIDER.indexOf("(", at + "const setLocale = useCallback".length + 1);
  const arrow = PROVIDER.indexOf("=>", closeParen(PROVIDER, open));
  const body = block(PROVIDER, PROVIDER.indexOf("{", arrow));
  return `${PROVIDER.slice(open, arrow)}=> ${body}`;
})();

/** The tutor chrome's library read, as `() => cleanup`. */
const TUTOR_BODY = (() => {
  const fn = CHROME.indexOf("async function loadPacks()");
  assert.ok(fn > 0, "the tutor chrome no longer has a loadPacks");
  const at = CHROME.lastIndexOf("useEffect(() => {", fn);
  assert.ok(at > 0 && fn - at < 200, "loadPacks is no longer its effect's own function");
  return block(CHROME, CHROME.indexOf("{", at));
})();

const MOUNT_NAMES = [
  "localeFromSearch", "localStorage", "STORAGE_KEY", "isLocale", "navigator", "detectLocale",
  "addressCarriesSignIn", "adoptLocale", "setLocaleState", "setReady", "setWanted", "picked", "authHint",
  "loadSupabase", "sharedGetUser", "readProfile", "saveProfile", "DEFAULT_LOCALE", "window",
  "languageForEmptyProfile", "followed", "owedSync",
];
const PICK_NAMES = [
  "picked", "localStorage", "STORAGE_KEY", "urlWithoutLangParam", "window", "setLocaleState", "setWanted",
  "adoptLocale", "loadSupabase", "sharedGetUser", "saveProfile",
];
const TUTOR_NAMES = [
  "loadSupabase", "sharedGetUser", "isSessionOutage", "console", "setPacksFailed", "setUserId",
  "setUserEmail", "readAllowance", "PLAN_CHAT_QUOTA", "setUsage", "readOwnedAndShared",
  "coerceStoredPacks", "setPacks", "packsRef", "wanted", "awaitedRef",
];
const makeMount = lift(`() => ${MOUNT_BODY}`, MOUNT_NAMES, "provider-mount.tsx");
const makePick = lift(PICK_FN, PICK_NAMES, "provider-pick.tsx");
const makeTutor = lift(`() => ${TUTOR_BODY}`, TUTOR_NAMES, "tutor-load.tsx");

type Provider = {
  locales: string[];
  storage: ReturnType<typeof memoryStorage>;
  loads: number;
  /** The `?lang=` link pressed after the page was up, as the provider's ref holds it. */
  followed: { current: string | null };
  mount: () => () => void;
  pick: (l: string) => void;
};

/** The provider over `client`, with the browser around it described by the options. */
function provider(client: unknown, { hint = "in", search = "", stored = "en", pressedAtSdk }: {
  hint?: "in" | "out"; search?: string; stored?: string | null;
  /** A `?lang=` link pressed while the sync is waiting on the auth SDK chunk. */
  pressedAtSdk?: string;
} = {}): Provider {
  const storage = memoryStorage(stored ? { [STORAGE_KEY]: stored } : {});
  const p: Provider = {
    locales: [], storage, loads: 0, followed: { current: null }, mount: () => () => {}, pick: () => {},
  };
  const values: Record<string, unknown> = {
    localeFromSearch, localStorage: storage, STORAGE_KEY, isLocale, detectLocale, DEFAULT_LOCALE,
    navigator: { language: "en-US" },
    addressCarriesSignIn: () => false,
    adoptLocale: async (l: string) => l,
    setLocaleState: (l: string) => { p.locales.push(l); },
    setReady: () => {},
    setWanted: () => {},
    picked: { current: false },
    followed: p.followed,
    owedSync: { current: null },
    authHint: () => hint,
    loadSupabase: async () => {
      p.loads++;
      if (pressedAtSdk) p.followed.current = pressedAtSdk;
      return client;
    },
    sharedGetUser, readProfile, saveProfile, urlWithoutLangParam, languageForEmptyProfile,
    window: {
      location: { search, href: `https://stydra.test/pack/1${search}` },
      history: { state: null, replaceState: () => {} },
    },
  };
  p.mount = () => (makeMount(values) as () => () => void)();
  p.pick = makePick(values) as (l: string) => void;
  return p;
}

/** The tutor chrome's read over `client`; `errors` catches a name this file forgot to supply. */
function tutor(client: unknown) {
  const t = { userId: null as string | null, errors: [] as unknown[][], cleanup: () => {} };
  const noop = () => {};
  const values: Record<string, unknown> = {
    loadSupabase: async () => client, sharedGetUser, isSessionOutage, readAllowance, PLAN_CHAT_QUOTA,
    readOwnedAndShared, coerceStoredPacks,
    console: { error: (...a: unknown[]) => { t.errors.push(a); } },
    setPacksFailed: noop, setUserEmail: noop, setUsage: noop, setPacks: noop,
    setUserId: (id: string) => { t.userId = id; },
    packsRef: { current: null },
    // The read waits for the tutor to be opened (tests/tutor-lazy-library.test.ts);
    // on a pack that is a wide screen with the rail showing, or a press.
    wanted: true, awaitedRef: { current: [] },
  };
  t.cleanup = (makeTutor(values) as () => () => void)();
  return t;
}

function noReferenceError(errors: unknown[][]) {
  const crashed = errors.flat().find((e) => e instanceof ReferenceError || e instanceof TypeError);
  assert.equal(crashed, undefined, `the lifted code threw: ${String(crashed)}`);
}

/* ------------------------------------------------------------ the tests */

test("a hard load of a pack asks the auth server once, however many of its parts want the reader", async () => {
  // The T5 shape: the page, the language provider and the tutor chrome, all
  // mounted in one commit with one stored token.
  const w = world({ language: "en" });
  const page = sharedGetUser(w.client);
  const p = provider(w.client);
  p.mount();
  const t = tutor(w.client);
  await w.settle();
  noReferenceError(t.errors);
  assert.equal(w.userRequests(), 1, "a caller on the pack's first load sent its own GET /auth/v1/user");
  assert.equal((await page).data.user?.id, USER.id);
  assert.equal(t.userId, USER.id, "the tutor chrome never got the reader");
  assert.ok(w.sent.some((r) => r.path === "/rest/v1/profiles" && r.method === "GET"),
    "the provider never reached its profile read");
});

test("the provider's profile sync shares an answer the page already has", async () => {
  // Arriving after the page's answer has landed, not only alongside it: the
  // provider's sync is three awaits deep, so on a fast connection it asks
  // after the page's reply is already back.
  const w = world({ language: "ko" });
  await sharedGetUser(w.client);
  assert.equal(w.userRequests(), 1);
  const p = provider(w.client);
  p.mount();
  await w.settle();
  assert.equal(w.userRequests(), 1, "the provider asked the auth server again");
  // And the answer it was handed is used as it always was: the row's language
  // wins over the one this browser stored.
  assert.deepEqual(p.locales, ["en", "ko"]);
  assert.equal(p.storage.held.get(STORAGE_KEY), "ko");
});

test("a signed-in reader with no language on their row has this browser's written down", async () => {
  const w = world({ language: null });
  const p = provider(w.client, { stored: "si" });
  p.mount();
  await w.settle();
  assert.deepEqual(p.locales, ["si"]);
  const writes = w.profileWrites();
  assert.equal(writes.length, 1, `writes: ${JSON.stringify(writes)}`);
  assert.deepEqual(writes[0].body, { language: "si" });
});

test("a reader who signed up in Sinhala and opens the link on an English phone gets Sinhala, and it is written down", async () => {
  // The confirmation email opened in another browser: nothing stored here,
  // the phone says en-US, the row is empty, the signup said "si".
  const w = world({ language: null, signedUpIn: "si" });
  const p = provider(w.client, { stored: null });
  p.mount();
  await w.settle();
  assert.equal(p.locales.at(-1), "si", `the page settled on ${p.locales.at(-1)}`);
  assert.equal(p.storage.held.get(STORAGE_KEY), "si", "the next load on this device paints English again");
  const writes = w.profileWrites();
  assert.equal(writes.length, 1, `writes: ${JSON.stringify(writes)}`);
  assert.deepEqual(writes[0].body, { language: "si" }, "the phone's English went into the empty column");
});

test("the same reader's own choice on this device still beats the signup", async () => {
  const w = world({ language: null, signedUpIn: "si" });
  const p = provider(w.client, { stored: "es" });
  p.mount();
  await w.settle();
  assert.deepEqual(p.locales, ["es"]);
  assert.deepEqual(w.profileWrites().map((r) => r.body), [{ language: "es" }]);
});

test("a signed-out visitor's language comes from storage, with no auth request and no auth SDK", async () => {
  const w = world({ signedIn: false });
  const p = provider(w.client, { hint: "out", stored: "es" });
  p.mount();
  await w.settle();
  assert.deepEqual(p.locales, ["es"]);
  assert.equal(p.loads, 0, "the auth SDK was loaded for a visitor with no account");
  assert.equal(w.sent.length, 0);
});

test("a link that names a language wins, and asks nobody", async () => {
  const w = world({ language: "ko" });
  const p = provider(w.client, { search: "?lang=si", stored: "en" });
  p.mount();
  await w.settle();
  assert.deepEqual(p.locales, ["si"]);
  assert.equal(p.storage.held.get(STORAGE_KEY), "si");
  assert.equal(w.userRequests(), 0);
});

test("picking a language saves it to the row on the answer the page already has", async () => {
  const w = world({ language: "en" });
  await sharedGetUser(w.client);
  const p = provider(w.client);
  p.pick("es");
  await w.settle();
  assert.equal(w.userRequests(), 1, "the picker's save asked the auth server again");
  assert.deepEqual(p.locales, ["es"]);
  assert.equal(p.storage.held.get(STORAGE_KEY), "es");
  const writes = w.profileWrites();
  assert.equal(writes.length, 1, `writes: ${JSON.stringify(writes)}`);
  assert.deepEqual(writes[0].body, { language: "es" });
});

/* ------------------------------------------- a `?lang=` link, pressed late */

// The press itself — store, chunk, show — is lib/i18n/follow-link.ts and is
// run in tests/lang-soft-nav.test.ts. What is here is the other half: the
// sync that was already under way when it happened, and must now stand down.

test("a link pressed before the sync starts stops it before it loads the auth SDK", async () => {
  const w = world({ language: "ko" });
  const p = provider(w.client);
  p.mount();
  // Synchronously after mount: the effect is parked on its first dictionary.
  p.followed.current = "si";
  await w.settle();
  assert.equal(p.loads, 0, "the sync went on to the auth SDK for a reader who had just followed a link");
  assert.equal(w.sent.length, 0);
  assert.deepEqual(p.locales, ["en"], "the row's Korean was laid over the language the link asked for");
});

test("a link pressed while the sync is in flight is not turned back to the row's language", async () => {
  // Row says Korean, this browser stored English, and the reader presses a
  // Sinhala landing's button while the sync is three awaits deep.
  const w = world({ language: "ko" });
  const p = provider(w.client, { pressedAtSdk: "si" });
  p.mount();
  await w.settle();
  assert.deepEqual(p.locales, ["en"], "the row's Korean was laid over the language the link asked for");
  assert.equal(p.storage.held.get(STORAGE_KEY), "en", "and written to storage, where the next load reads it");
});

test("a link pressed while the sync is in flight leaves an empty row empty", async () => {
  // The fill would write `chosen` — the language from before the press. The
  // link is not the reader's choice either, so nothing is the right amount.
  const w = world({ language: null });
  const p = provider(w.client, { stored: "en", pressedAtSdk: "si" });
  p.mount();
  await w.settle();
  assert.deepEqual(w.profileWrites(), [], "the account was filed under the language the reader had just left");
});
