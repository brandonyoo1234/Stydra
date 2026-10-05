/**
 * The static account form is shown only to a reader nobody could call signed in.
 *
 * /auth's form is in the prerendered HTML now (tests/auth-prerender.test.ts),
 * and a sign-in form is a claim that the reader is signed out. Before React
 * runs, the only things that can know are app/layout.tsx's head script, which
 * reads storage and writes `data-auth`, and the page's own pre-paint script,
 * which reads the address (lib/auth-prepaint.ts). The stylesheet shows the
 * form only when both say so. After React runs, lib/auth-screen.ts decides the
 * same thing from the same two reads.
 *
 * So this file runs the real scripts against fake documents, evaluates the
 * real stylesheet for each state <html> can be left in, and checks that the
 * page's own logic agrees — above all that a token holder is never shown the
 * form on the way to the server's answer. It also covers the second half of
 * the change: what was typed, or submitted, before React arrived is kept.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { AUTH_TOKEN_MARKER, AUTH_TOKEN_PREFIX, addressCarriesSignIn, authHintFromKeys } from "../lib/auth-hint";
import {
  EARLY_KEY,
  FORM_ID,
  PREPAINT_CSS,
  PREPAINT_QUERY,
  adoptEarly,
  claimEarlySubmit,
  markWebview,
  prepaintScript,
} from "../lib/auth-prepaint";
import { asksServer, authScreen, formPresence, sessionHint, showsAuthForm, type SessionHint } from "../lib/auth-screen";
import { INTENT_PARAM, authIntent } from "../lib/auth-intent";
import { isInAppBrowser } from "../lib/webview";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

// ── The stylesheet, evaluated ──────────────────────────────────────────────

type Rule = { html: Array<[string, string | null]>; target: string; display: string | null; spec: number; order: number };

/**
 * The rules about `[data-auth-prepaint]`, parsed. Each is either the bare
 * attribute selector or `html[...]... [data-auth-prepaint="x"]`, and this
 * refuses any other shape rather than guessing what a browser would do.
 */
function prepaintRules(css: string): Rule[] {
  const rules: Rule[] = [];
  css.split("}").filter(Boolean).forEach((chunk, order) => {
    const [selector, body] = chunk.split("{");
    if (!selector.includes("data-auth-prepaint")) return;
    const m = /^(?:html((?:\[[^\]]+\])+)\s+)?\[data-auth-prepaint="(\w+)"\]$/.exec(selector.trim());
    assert.ok(m, `a pre-paint rule this test cannot read: ${selector}`);
    const html = [...(m[1] ?? "").matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)].map(
      (a) => [a[1], a[2] ?? null] as [string, string | null],
    );
    const display = /display:\s*(\w+)/.exec(body)?.[1] ?? null;
    // Attribute selectors weigh 10, the `html` type selector 1.
    rules.push({ html, target: m[2], display, spec: 10 * (html.length + 1) + (m[1] ? 1 : 0), order });
  });
  return rules;
}

/** Whether `[data-auth-prepaint=target]` is displayed, given <html>'s attributes. */
function shown(target: "form" | "wait", attrs: Record<string, string>): boolean {
  const winning = prepaintRules(PREPAINT_CSS)
    .filter((r) => r.target === target && r.display !== null)
    .filter((r) => r.html.every(([name, value]) => name in attrs && (value === null || attrs[name] === value)))
    .sort((a, b) => a.spec - b.spec || a.order - b.order)
    .at(-1);
  return (winning?.display ?? "block") !== "none";
}

// ── The two scripts, run ───────────────────────────────────────────────────

/**
 * app/layout.tsx's head script, read out of the layout and run. Not a copy:
 * the stylesheet is keyed on what *this* script writes, so this is the one
 * that has to be tested against it.
 */
function headScript(): string {
  const layout = src("app/layout.tsx");
  const m = /__html: `(try\{var P=[^`]*setAttribute\("data-auth",__a\)[^`]*)`/.exec(layout);
  assert.ok(m, "app/layout.tsx no longer writes data-auth the way this test reads it");
  const values: Record<string, string> = { AUTH_TOKEN_PREFIX, AUTH_TOKEN_MARKER };
  const script = m[1].replace(/\$\{JSON\.stringify\((\w+)\)\}/g, (_, name: string) => {
    assert.ok(name in values, `the head script interpolates ${name}, which this test does not know`);
    return JSON.stringify(values[name]);
  });
  assert.doesNotMatch(script, /\$\{/, "the head script interpolates something this test did not fill in");
  return script;
}

type Listener = { type: string; fn: (e: unknown) => void; capture: unknown };

function fakePage() {
  const attrs: Record<string, string> = {};
  const listeners: Listener[] = [];
  const documentElement = {
    setAttribute: (name: string, value: string) => void (attrs[name] = value),
    removeAttribute: (name: string) => void delete attrs[name],
  };
  const document = {
    documentElement,
    addEventListener: (type: string, fn: (e: unknown) => void, capture: unknown) => void listeners.push({ type, fn, capture }),
  };
  const window: Record<string, unknown> & { document: typeof document } = { document };
  return { attrs, listeners, document, window };
}

type Visit = { search?: string; hash?: string; ua?: string; storage?: string[] | "throws" };

/** Load a page: the head script, then the pre-paint script, on one fake document. */
function load(visit: Visit, page = fakePage()) {
  const keys = visit.storage ?? [];
  const localStorage =
    keys === "throws"
      ? {
          get length(): number {
            throw new Error("SecurityError");
          },
          key: () => null,
        }
      : { length: keys.length, key: (i: number) => keys[i] ?? null };
  new Function("document", "localStorage", headScript())(page.document, localStorage);
  new Function("window", "document", "location", "navigator", prepaintScript())(
    page.window,
    page.document,
    { search: visit.search ?? "", hash: visit.hash ?? "" },
    { userAgent: visit.ua ?? "" },
  );
  return page;
}

const TOKEN = `${AUTH_TOKEN_PREFIX}abcdefghijkl${AUTH_TOKEN_MARKER}`;
const SIGNUP = `?${PREPAINT_QUERY}`;

// ── Before React: what the visitor sees ────────────────────────────────────

test("a stranger who asked to sign up sees the form, and not the loading line", () => {
  const { attrs } = load({ search: SIGNUP });
  assert.equal(attrs["data-auth"], "out");
  assert.equal(attrs["data-auth-early"], "signup");
  assert.equal(shown("form", attrs), true);
  assert.equal(shown("wait", attrs), false);
});

test("a token holder never sees the form before the server has answered", () => {
  for (const storage of [[TOKEN], ["theme", TOKEN], [`${TOKEN}.0`, `${TOKEN}.1`]]) {
    const { attrs } = load({ search: SIGNUP, storage });
    assert.equal(attrs["data-auth"], "in");
    assert.equal(shown("form", attrs), false, `the static form was shown to ${storage.join(", ")}`);
    assert.equal(shown("wait", attrs), true, "and they were left with nothing on screen");
  }
});

test("storage that cannot be read is not a no", () => {
  const { attrs } = load({ search: SIGNUP, storage: "throws" });
  assert.equal("data-auth" in attrs, false);
  assert.equal(shown("form", attrs), false);
  assert.equal(shown("wait", attrs), true);
});

test("only a visit that asked for sign-up is shown the static form, which is the sign-up form", () => {
  const visits: Visit[] = [
    { search: "" },
    { search: `?${INTENT_PARAM}=login` },
    { search: `?${INTENT_PARAM}=Signup` },
    { search: "?redirect=/claim" },
    { search: `${SIGNUP}&code=abc` },
    { search: SIGNUP, hash: "#access_token=x&type=recovery" },
    { search: SIGNUP, hash: "#error=access_denied&error_description=nope" },
  ];
  for (const visit of visits) {
    const { attrs } = load(visit);
    assert.equal(shown("form", attrs), false, `the static form was shown to ${visit.search}${visit.hash ?? ""}`);
    assert.equal(shown("wait", attrs), true);
  }
});

test("the script's address test is the page's address test", () => {
  // Written twice, once as ES5 for the script — so checked against the two
  // functions React uses after hydration, over the addresses that matter.
  const searches = ["", SIGNUP, `?${INTENT_PARAM}=login`, `${SIGNUP}&redirect=/claim`, `?code=1&${PREPAINT_QUERY}`, `?${PREPAINT_QUERY}&code=`];
  const hashes = ["", "#access_token=x", "#access_token=", "#error_description=x", "#type=recovery", "access_token=x"];
  for (const search of searches) {
    for (const hash of hashes) {
      const { attrs } = load({ search, hash });
      const signup = authIntent(new URLSearchParams(search).get(INTENT_PARAM)) === "signup";
      const early = signup && !addressCarriesSignIn({ search, hash });
      assert.equal(attrs["data-auth-early"] === "signup", early, `${search}${hash}`);
    }
  }
});

test("the script's webview test is lib/webview.ts's", () => {
  const agents = [
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 339.0.3.12.91",
    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/470.0.0.40.97;]",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari Line/14.9.0",
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36",
    "",
  ];
  for (const ua of agents) {
    const { attrs } = load({ search: SIGNUP, ua });
    assert.equal("data-auth-webview" in attrs, isInAppBrowser(ua), ua);
    // And the React-side mark says the same.
    const marked: Record<string, string> = {};
    markWebview(ua, { setAttribute: (n, v) => void (marked[n] = v) });
    assert.equal("data-auth-webview" in marked, isInAppBrowser(ua), ua);
  }
});

// ── After React: the same answer from the page's own logic ─────────────────

const keysOf = (storage: string[] | "throws") => () => {
  if (storage === "throws") throw new Error("SecurityError");
  return storage;
};
const clean = { search: SIGNUP, hash: "" };

test("the page reads the same storage the head script reads", () => {
  for (const storage of [[], [TOKEN], ["theme", "sb-x-other"], [`${TOKEN}.0`]] as string[][]) {
    const hint = sessionHint(keysOf(storage), clean);
    assert.equal(hint === "none", authHintFromKeys(storage) === "out", storage.join(","));
    assert.equal(hint === "none", load({ search: SIGNUP, storage }).attrs["data-auth"] === "out");
  }
  assert.equal(sessionHint(keysOf("throws"), clean), "unreadable");
  assert.equal(sessionHint(keysOf([]), { search: "?code=1", hash: "" }), "arriving");
  assert.equal(sessionHint(keysOf([]), { search: "", hash: "#access_token=x" }), "arriving");
});

test("a token holder never gets the form from the pre-paint path", () => {
  // Every hint but "none" waits for the server, whatever the query says.
  for (const hint of ["held", "unreadable", "arriving"] as SessionHint[]) {
    assert.equal(asksServer(hint), true, hint);
    for (const queryKnown of [false, true]) {
      const state = authScreen(hint, queryKnown, "checking");
      assert.equal(showsAuthForm(state), false, `${hint} was shown the form before the check`);
      // Unasked is the hidden, stylesheet-decided form; after that, no form.
      assert.equal(formPresence(state), queryKnown ? "absent" : "prepaint", `${hint}, query ${queryKnown}`);
    }
    // And the server's own answers still decide.
    assert.equal(authScreen(hint, true, "failed"), "failed");
    assert.equal(authScreen(hint, true, "signedOut"), "signedOut");
  }
});

test("before the browser has been read, nothing is claimed", () => {
  for (const checked of ["checking", "failed", "signedOut"] as const) {
    assert.equal(authScreen(null, true, checked), "unasked");
  }
  assert.equal(authScreen("none", false, "checking"), "unasked");
  assert.equal(asksServer(null), false);
  assert.equal(formPresence("unasked"), "prepaint");
  assert.equal(formPresence("checking"), "absent");
  assert.equal(formPresence("failed"), "absent");
  assert.equal(formPresence("signedOut"), "shown");
});

test("no token and a clean address is signed out without a round trip", () => {
  assert.equal(asksServer("none"), false);
  assert.equal(authScreen("none", true, "checking"), "signedOut");
});

// ── Typing and pressing before React ───────────────────────────────────────

function submitEvent(id: string) {
  const calls: string[] = [];
  return {
    calls,
    event: {
      target: { getAttribute: (name: string) => (name === "id" ? id : null) },
      preventDefault: () => void calls.push("preventDefault"),
      stopPropagation: () => void calls.push("stopPropagation"),
    },
  };
}

test("a submit before React is held, not sent as a navigation", () => {
  const page = load({ search: SIGNUP });
  const submits = page.listeners.filter((l) => l.type === "submit");
  assert.equal(submits.length, 1);
  assert.equal(submits[0].capture, true, "a bubble-phase listener runs after React's and cannot stop it");
  const { event, calls } = submitEvent(FORM_ID);
  submits[0].fn(event);
  // preventDefault: no GET to /auth? that reloads the page as a login and
  // loses both fields. stopPropagation: React's handler, on the document in
  // the bubble phase, does not send the prerendered form's sign-up early.
  assert.deepEqual(calls, ["preventDefault", "stopPropagation"]);
  assert.equal(page.attrs["data-auth-queued"], "");

  // Handed to React: it says a press is waiting, once, and lets go.
  assert.equal(claimEarlySubmit(page.window as never), true);
  assert.equal("data-auth-queued" in page.attrs, false);
  assert.equal(claimEarlySubmit(page.window as never), false);

  // After that every submit is React's.
  const later = submitEvent(FORM_ID);
  submits[0].fn(later.event);
  assert.deepEqual(later.calls, []);
  assert.equal(claimEarlySubmit(page.window as never), false);
});

test("the listener leaves every other form alone, and is added once per document", () => {
  const page = load({ search: SIGNUP });
  const other = submitEvent("settings-form");
  page.listeners[0].fn(other.event);
  assert.deepEqual(other.calls, []);
  assert.equal(claimEarlySubmit(page.window as never), false);
  // The script is rendered by React, and a second run in the same document
  // must not add a second listener.
  load({ search: SIGNUP }, page);
  assert.equal(page.listeners.filter((l) => l.type === "submit").length, 1);
  assert.ok(page.window[EARLY_KEY]);
});

test("a page React drew itself has no early state, and claims nothing", () => {
  assert.equal(claimEarlySubmit({ document: { documentElement: { removeAttribute() {} } } }), false);
});

test("what was typed before hydration wins over React's empty state", () => {
  assert.equal(adoptEarly("", "ada@example.com"), "ada@example.com");
  assert.equal(adoptEarly("", ""), "");
  assert.equal(adoptEarly("", null), "");
  // A value React already has is newer than the DOM's.
  assert.equal(adoptEarly("typed-after", "typed-before"), "typed-after");
});

// ── The page wires it up ──────────────────────────────────────────────────

const PAGE = withoutComments(src("app/auth/page.tsx"));

test("both fields are adopted in a layout effect at mount", () => {
  // Layout, not passive: the first re-render after hydration — the one the
  // query string causes — writes the controlled value back into the field.
  // Only a layout effect lands before it.
  const form = PAGE.slice(PAGE.indexOf("function AuthForm()"));
  const mount = /\n {2}useLayoutEffect\(\(\) => \{([\s\S]*?)\n {2}\}, \[\]\);/.exec(form);
  assert.ok(mount, "the mount layout effect is gone");
  const body = mount[1];
  assert.match(body, /emailRef\.current\?\.value/);
  assert.match(body, /passwordRef\.current\?\.value/);
  assert.match(body, /setEmail\(\(current\) => adoptEarly\(current, earlyEmail\)\)/, "the typed address is dropped");
  assert.match(body, /setPassword\(\(current\) => adoptEarly\(current, earlyPassword\)\)/, "the typed password is dropped");
  assert.match(PAGE, /<input\s+ref=\{emailRef\}\s+id="email"/);
  assert.match(PAGE, /<input\s+ref=\{passwordRef\}\s+id="password"/);
});

test("a held submit is replayed as the job the visit asked for, after the page agrees the reader is signed out", () => {
  // The static form is shown before React as the sign-up form to a sign-up
  // visit and, since lib/i18n/first-paint-script.ts makes it one, as the
  // login form to a login visit. A press on either is replayed as what the
  // button said: `intent`, read from the parameter both scripts read. On
  // main a login visit's press was dropped; it must never be sent as sign-up.
  assert.match(PAGE, /const intent = authIntent\(searchParams\.get\(INTENT_PARAM\)\);/);
  const flight = PAGE.indexOf("const auth = useSingleFlight(handleAuth);");
  const claim = PAGE.indexOf("claimEarlySubmit()");
  assert.ok(flight !== -1 && claim > flight, "the replay runs before useSingleFlight has this render's handler");
  const effect = PAGE.slice(PAGE.lastIndexOf("useEffect(() => {", claim), PAGE.indexOf("}, [", claim));
  assert.match(effect, /^useEffect\(\(\) => \{\s*if \(!showsAuthForm\(sessionState\)\) return;\s*const queued = claimEarlySubmit\(\);/);
  assert.match(effect, /if \(queued && formRef\.current\?\.reportValidity\(\)\) void auth\(intent\);\s*$/);
  assert.doesNotMatch(effect, /auth\((?!intent\))/, "the replay sends a job other than the visit's");
  assert.doesNotMatch(effect, /"signup"|"login"/, "the replay names a job of its own");
  assert.match(PAGE, /\}, \[auth, intent, sessionState\]\);/);
});

test("the form is the one the listener matches", () => {
  assert.match(PAGE, /<form ref=\{formRef\} id=\{FORM_ID\} method="post"/);
});
