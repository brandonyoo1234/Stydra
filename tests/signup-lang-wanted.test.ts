/**
 * The language a signup records is the one the reader asked for, not the one
 * whose words happened to arrive.
 *
 * The provider tells a page two different things. `locale` is what the page
 * may claim to be showing, and it only moves once a dictionary is in memory:
 * a Sinhala reader whose chunk 404s is shown English and `locale` says `en`,
 * honestly. `wanted` is what that reader asked for — the `?lang=` on the
 * advert's link, this device's stored choice, the browser's language — and it
 * is known before anything is fetched.
 *
 * /auth used the first where it needed the second. The confirmation link went
 * out stamped `?lang=en`, which on the far side outranks storage and is then
 * written into it, and `language: "en"` went into the account's metadata, which
 * is what onboarding copies to `profiles.language` and the reminder mail is
 * written in. One failed chunk on a slow phone made a Sinhala signup English
 * for good.
 *
 * Run for real here: the provider's mount effect and its picker, lifted out of
 * app/language-provider.tsx, and the two option objects /auth hands to
 * Supabase, lifted out of app/auth/page.tsx, with `wanted` passed from one to
 * the other the way the context does.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { createClient } from "@supabase/supabase-js";

import { src, block, closeParen } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { sharedGetUser } from "../lib/shared-user";
import { readProfile, saveProfile } from "../lib/profile";
import { DEFAULT_LOCALE, STORAGE_KEY, detectLocale, isLocale, localeFromSearch, urlWithoutLangParam } from "../lib/i18n";
import { languageForEmptyProfile, withReadersLanguage } from "../lib/i18n/account-language";
import { resetLandingPath } from "../lib/auth-way-back";

const PROVIDER = withoutComments(src("app/language-provider.tsx"));
const AUTH = withoutComments(src("app/auth/page.tsx"));
const ORIGIN = "https://stydra.test";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

/** What /auth hands `signUp` as `options`, as an expression. */
const SIGNUP_OPTIONS = (() => {
  const call = AUTH.indexOf("supabase.auth.signUp({");
  assert.ok(call > 0, "the signup call moved");
  const at = AUTH.indexOf("options: {", call);
  assert.ok(at > 0 && at - call < 400, "signUp no longer passes options");
  return block(AUTH, AUTH.indexOf("{", at));
})();

/** What /auth hands `resetPasswordForEmail` as its second argument. */
const RESET_OPTIONS = (() => {
  const call = AUTH.indexOf("supabase.auth.resetPasswordForEmail(address, {");
  assert.ok(call > 0, "the reset call moved");
  return block(AUTH, AUTH.indexOf("{", call));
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
const FORM_NAMES = [
  "window", "withReadersLanguage", "wanted", "signupDestination", "redirect", "attributionFields", "firstTouch",
  "resetLandingPath",
];
const makeMount = lift(`() => ${MOUNT_BODY}`, MOUNT_NAMES, "provider-mount.tsx");
const makePick = lift(PICK_FN, PICK_NAMES, "provider-pick.tsx");
const makeSignup = lift(`(${SIGNUP_OPTIONS})`, FORM_NAMES, "auth-signup-options.tsx");
const makeReset = lift(`(${RESET_OPTIONS})`, FORM_NAMES, "auth-reset-options.tsx");

/* ------------------------------------------------------------- the world */

function memoryStorage(seed: Record<string, string> = {}) {
  const held = new Map(Object.entries(seed));
  return {
    held,
    getItem: (k: string) => held.get(k) ?? null,
    setItem: (k: string, v: string) => { held.set(k, v); },
    removeItem: (k: string) => { held.delete(k); },
  };
}

const USER = {
  id: "dddddddd-0000-4000-8000-00000000000d", aud: "authenticated", role: "authenticated",
  email: "d@example.com", app_metadata: {}, created_at: "2025-01-02T00:00:00Z",
};
const AUTH_KEY = "wanted-auth-key";

/** A real supabase-js client over a stub `fetch`: an account that signed up in `signedUpIn`, its row's language empty. */
function account(signedUpIn: string) {
  const user = { ...USER, user_metadata: { language: signedUpIn } };
  const writes: unknown[] = [];
  const fetchStub = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const method = (init?.method ?? "GET").toUpperCase();
    const reply = (body: unknown) =>
      new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    await sleep(5);
    if (url.pathname === "/auth/v1/user") return reply(user);
    if (url.pathname === "/rest/v1/profiles" && method === "GET") {
      return reply([{ user_id: USER.id, plan: "free", language: null }]);
    }
    if (url.pathname === "/rest/v1/profiles") {
      writes.push(typeof init?.body === "string" ? JSON.parse(init.body) : null);
      return reply([{ user_id: USER.id }]);
    }
    return reply([]);
  };
  const session = JSON.stringify({
    access_token: "header.payload.signature", refresh_token: "refresh", token_type: "bearer",
    expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user,
  });
  const client = createClient("https://wanted.supabase.co", "anon-key", {
    auth: {
      storage: memoryStorage({ [AUTH_KEY]: session }),
      storageKey: AUTH_KEY, autoRefreshToken: false, persistSession: true, detectSessionInUrl: false,
    },
    global: { fetch: fetchStub as unknown as typeof fetch },
  });
  return { client, writes };
}

type Page = {
  /** Every language the page claimed, in order. */
  locales: string[];
  ready: boolean;
  /** What the context hands a page as `wanted`. */
  wanted: string | null;
  storage: ReturnType<typeof memoryStorage>;
  mount: () => () => void;
  pick: (l: string) => void;
  /** The `options` /auth would send with a signup pressed now. */
  signup: () => { emailRedirectTo: string; data: Record<string, unknown> };
  /** The options /auth would send with a reset asked for now. */
  reset: () => { redirectTo: string };
};

/**
 * The provider and the /auth form over one browser.
 *
 * `adopt` is the chunk loader: what it resolves with is the language whose
 * words arrived, and it may take as long as the test likes.
 */
function page({ search = "", stored = null, browser = "en-US", adopt = async (l) => l, client = null, hint = "out" }: {
  search?: string; stored?: string | null; browser?: string | null;
  adopt?: (l: string) => Promise<string>; client?: unknown; hint?: "in" | "out";
} = {}): Page {
  const storage = memoryStorage(stored ? { [STORAGE_KEY]: stored } : {});
  const window = {
    location: { search, origin: ORIGIN, href: `${ORIGIN}/auth${search}` },
    history: { state: null, replaceState: () => {} },
  };
  const p: Page = {
    locales: [], ready: false, wanted: null, storage,
    mount: () => () => {}, pick: () => {},
    signup: () => ({ emailRedirectTo: "", data: {} }), reset: () => ({ redirectTo: "" }),
  };
  const values: Record<string, unknown> = {
    localeFromSearch, localStorage: storage, STORAGE_KEY, isLocale, detectLocale, DEFAULT_LOCALE,
    navigator: browser === null ? undefined : { language: browser },
    addressCarriesSignIn: () => false,
    adoptLocale: adopt,
    setLocaleState: (l: string) => { p.locales.push(l); },
    setReady: (r: boolean) => { p.ready = r; },
    setWanted: (l: string | null) => { p.wanted = l; },
    picked: { current: false },
    followed: { current: null },
    owedSync: { current: null },
    authHint: () => hint,
    loadSupabase: async () => client,
    sharedGetUser, readProfile, saveProfile, urlWithoutLangParam, languageForEmptyProfile,
    window,
  };
  const form = () => ({
    window, withReadersLanguage, wanted: p.wanted,
    signupDestination: () => "/onboarding", redirect: null,
    attributionFields: (touch: unknown) => touch, firstTouch: () => ({ utm_source: "ig" }),
    resetLandingPath,
  });
  p.mount = () => (makeMount(values) as () => () => void)();
  p.pick = makePick(values) as (l: string) => void;
  p.signup = () => makeSignup(form()) as ReturnType<Page["signup"]>;
  p.reset = () => makeReset(form()) as ReturnType<Page["reset"]>;
  return p;
}

/** Lets every already-resolved promise run. */
const settle = () => sleep(20);

/** Waits for `done`, for as long as a loaded machine needs; the assertion after it says what was expected. */
async function until(done: () => boolean) {
  for (let i = 0; i < 600 && !done(); i++) await sleep(5);
}

/* ------------------------------------------------------------- the tests */

test("a Sinhala reader whose dictionary never arrives still signs up in Sinhala", async () => {
  // Storage says `si`; the chunk 404s, so the loader answers with the English
  // that is in memory and the page — correctly — says it is showing English.
  const p = page({ stored: "si", adopt: async () => "en" });
  p.mount();
  await settle();
  assert.deepEqual(p.locales, ["en"], "the page claimed a language it has no words for");
  assert.equal(p.ready, true);
  assert.equal(p.wanted, "si", "what the reader asked for was replaced by what loaded");

  const sent = p.signup();
  assert.equal(sent.emailRedirectTo, `${ORIGIN}/onboarding?lang=si`,
    "the confirmation link overwrites this reader's Sinhala on the device it is opened on");
  assert.equal(sent.data.language, "si", "the account was filed as English, and so is every reminder after it");
  assert.equal(sent.data.utm_source, "ig", "the campaign fell out of the metadata");
  assert.equal(p.reset().redirectTo, `${ORIGIN}/reset-password?lang=si`);
});

test("an advert's ?lang= is what the signup records when its dictionary fails", async () => {
  const p = page({ search: "?mode=signup&lang=ko", adopt: async () => "en" });
  p.mount();
  await settle();
  assert.equal(p.wanted, "ko");
  assert.equal(p.signup().emailRedirectTo, `${ORIGIN}/onboarding?lang=ko`);
  assert.equal(p.signup().data.language, "ko");
});

test("a form submitted before the dictionary lands records the language being fetched", async () => {
  // Autofill and a thumb, two seconds in: the chunk is still on its way, so
  // `locale` is the English placeholder and `ready` is false.
  const p = page({ stored: "hi", adopt: () => new Promise(() => {}) });
  p.mount();
  // No await: `wanted` is known before the first one.
  assert.equal(p.wanted, "hi", "the language asked for is not known until its dictionary has loaded");
  await settle();
  assert.deepEqual(p.locales, []);
  assert.equal(p.ready, false);
  const sent = p.signup();
  assert.equal(sent.emailRedirectTo, `${ORIGIN}/onboarding?lang=hi`);
  assert.equal(sent.data.language, "hi", "the English placeholder went into the account");
});

test("a form submitted before the page knows anything records no language at all", () => {
  // Before the provider's effect has run there is nothing to say, and a bare
  // link and an absent field are both read on the far side as "not known":
  // storage, then the browser. `en` would be read as an answer.
  const p = page({ stored: "si" });
  assert.equal(p.wanted, null);
  const sent = p.signup();
  assert.equal(sent.emailRedirectTo, `${ORIGIN}/onboarding`);
  assert.equal("language" in sent.data, false, `metadata: ${JSON.stringify(sent.data)}`);
  assert.equal(sent.data.utm_source, "ig");
  assert.equal(p.reset().redirectTo, `${ORIGIN}/reset-password`);
});

test("a browser that names no language leaves the link bare", async () => {
  const p = page({ browser: null });
  p.mount();
  await settle();
  assert.deepEqual(p.locales, ["en"]);
  assert.equal(p.wanted, null, "English was recorded as this reader's wish on no evidence");
  assert.equal(p.signup().emailRedirectTo, `${ORIGIN}/onboarding`);
  assert.equal("language" in p.signup().data, false);
});

test("an English browser with nothing stored signs up in English, as before", async () => {
  const p = page();
  p.mount();
  await settle();
  assert.equal(p.wanted, "en");
  assert.equal(p.signup().emailRedirectTo, `${ORIGIN}/onboarding?lang=en`);
  assert.equal(p.signup().data.language, "en");
});

test("a language picked from the menu is the one recorded, whether or not it loads", async () => {
  const p = page({ stored: "si", adopt: async (l) => (l === "ko" ? "en" : l) });
  p.mount();
  await settle();
  assert.equal(p.wanted, "si");
  p.pick("ko");
  // Before the chunk: the pick is the reader's word the moment it is made.
  assert.equal(p.wanted, "ko", "the pick is not what a signup pressed now would record");
  await settle();
  assert.equal(p.locales.at(-1), "en");
  assert.equal(p.signup().emailRedirectTo, `${ORIGIN}/onboarding?lang=ko`);
  assert.equal(p.signup().data.language, "ko");
});

test("an account's own language, adopted on a device that knew nothing, is what a link from there carries", async () => {
  // Signed in, row empty, signed up in Sinhala, English phone: the sync turns
  // the page to Sinhala, and a reset link asked for now has to say so too.
  const a = account("si");
  const p = page({ client: a.client, hint: "in" });
  p.mount();
  assert.equal(p.wanted, "en");
  await until(() => a.writes.length > 0);
  assert.equal(p.locales.at(-1), "si");
  assert.equal(p.wanted, "si", "the page turned and what it would record did not");
  assert.equal(p.reset().redirectTo, `${ORIGIN}/reset-password?lang=si`);
  assert.deepEqual(a.writes, [{ language: "si" }]);
});

test("a language picked while the signup's is still loading is not turned back", async () => {
  // The same account, and its Sinhala chunk is slow. The reader opens the menu
  // inside that wait and picks Korean; the chunk then lands.
  const a = account("si");
  let landSinhala: (l: string) => void = () => {};
  let asking = false;
  const p = page({
    client: a.client, hint: "in",
    adopt: (l) => {
      if (l !== "si") return Promise.resolve(l);
      asking = true;
      return new Promise<string>((resolve) => { landSinhala = resolve; });
    },
  });
  p.mount();
  await until(() => asking);
  assert.equal(asking, true, "the sync never went to fetch the signup's language");
  assert.deepEqual(p.locales, ["en"]);

  p.pick("ko");
  await until(() => a.writes.length > 0);
  landSinhala("si");
  await sleep(100);

  assert.equal(p.locales.at(-1), "ko", `the page settled on ${p.locales.at(-1)} over the reader's pick`);
  assert.equal(p.locales.includes("si"), false, "the page flashed the language the reader had just turned down");
  assert.equal(p.storage.held.get(STORAGE_KEY), "ko", "the next load on this device undoes the pick");
  assert.equal(p.wanted, "ko", "a link sent from here names the language the reader turned down");
  assert.deepEqual(a.writes, [{ language: "ko" }], "the account recorded something other than the pick");
});

/* ------------------------------------------------------------ the wiring */

test("the context hands every page the language asked for", () => {
  assert.match(PROVIDER, /const \[wanted, setWanted\] = useState<Locale \| null>\(null\)/);
  assert.match(PROVIDER, /<LanguageContext\.Provider value=\{\{ locale, wanted, setLocale, t, ready \}\}>/,
    "`wanted` is worked out and never handed down");
  // Outside the provider there is nothing asked for, which is not English.
  assert.match(PROVIDER, /createContext<I18nCtx>\(\{[^}]*wanted: null,/);
});

test("the form reads it from the provider and sends nothing else as the language", () => {
  assert.match(AUTH, /function AuthForm\(\) \{\s*const \{ locale, wanted, t \} = useI18n\(\);/);
  assert.doesNotMatch(AUTH, /withReadersLanguage\([^\n]*\blocale\b/, "a link is stamped with the language that loaded");
  assert.doesNotMatch(AUTH, /language: locale/, "the account is filed under the language that loaded");
});

test("a link carries the language asked for, or none", () => {
  assert.equal(withReadersLanguage("https://stydra.xyz/onboarding", "si"), "https://stydra.xyz/onboarding?lang=si");
  assert.equal(withReadersLanguage("https://stydra.xyz/claim?x=1", "ko"), "https://stydra.xyz/claim?x=1&lang=ko");
  assert.equal(withReadersLanguage("https://stydra.xyz/onboarding", null), "https://stydra.xyz/onboarding");
  // And it takes no third word: whether the dictionary arrived is not its business.
  assert.equal(withReadersLanguage.length, 2);
});
