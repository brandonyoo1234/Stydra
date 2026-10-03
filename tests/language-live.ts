/**
 * The real language provider, mounted, against a stand-in Supabase.
 *
 * What app/language-provider.tsx does with an account's row is three awaits
 * deep and runs only in an effect, so the suite held it by reading its source.
 * That cannot say what reaches the database, and the two faults this harness
 * exists for are exactly that: a write nobody asked for (a failed read taken as
 * an empty row), and a read that never happens (a sign-in inside a document
 * that started signed out). So this mounts the provider with React's client
 * renderer on tests/share-page-dom.ts's fake DOM, with a real supabase-js
 * client whose every request is answered here and counted.
 *
 * Import it before anything that loads React's client or lib/supabase: both
 * decide what they are running in when their module loads.
 */
import assert from "node:assert/strict";

import { fakeStorage, installWindow, type FakeWindow } from "./share-page-dom";

process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:9";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "fake-key";

/** One localStorage for the file: the Supabase client keeps the one it was built with. */
export const local = fakeStorage();

export const USER_ID = "00000000-0000-4000-8000-0000000000a7";

/** Every request that reached "Supabase", in order. */
export type Seen = { method: string; path: string; body: unknown };

export type Reply = { status: number; body: unknown };

/** How the stand-in answers. Replace a field to change what the next request gets. */
export const backend = {
  seen: [] as Seen[],
  /**
   * The profiles GET. Called once per read, so it can answer each one
   * differently — and a promise holds that read out until it settles.
   */
  profiles: (): Reply | Promise<Reply> => ({ status: 200, body: [] }),
  /** Every other GET under /rest/v1. */
  otherRead: (): Reply => ({ status: 200, body: [] }),
  user: { id: USER_ID, user_metadata: {} as Record<string, unknown>, email: "kasun@example.com" },
};

export const profileReads = () => backend.seen.filter((s) => s.method === "GET" && s.path.startsWith("/rest/v1/profiles"));
export const profileWrites = () => backend.seen.filter((s) => s.method !== "GET" && s.path.startsWith("/rest/v1/profiles"));
export const authReads = () => backend.seen.filter((s) => s.path.startsWith("/auth/v1/user"));

export function resetBackend(): void {
  backend.seen.length = 0;
  backend.profiles = () => ({ status: 200, body: [] });
  backend.otherRead = () => ({ status: 200, body: [] });
  backend.user.user_metadata = {};
}

/** The answer PostgREST gives for a query that failed on its side. */
export const failedRead = (): Reply => ({ status: 500, body: { code: "XX000", message: "the read failed", details: null, hint: null } });

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
let tokens = 0;

/**
 * What a successful sign-in leaves behind: supabase-js's session in storage.
 * A fresh token each time, so lib/shared-user.ts's ten-second memory of the
 * last answer does not carry from one test into the next.
 */
export function signIn(): void {
  const now = Math.floor(Date.now() / 1000);
  const user = { id: USER_ID, aud: "authenticated", role: "authenticated", email: backend.user.email, app_metadata: {}, user_metadata: backend.user.user_metadata, created_at: new Date().toISOString() };
  const access_token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: USER_ID, exp: now + 36000, iat: now, n: ++tokens, role: "authenticated", aud: "authenticated" })}.c2ln`;
  local.setItem("sb-127-auth-token", JSON.stringify({ access_token, refresh_token: "r", token_type: "bearer", expires_in: 36000, expires_at: now + 36000, user }));
}

export function signOut(): void {
  for (const k of Object.keys(local)) local.removeItem(k);
}

/** An en-US phone with nothing stored, at `url`. */
export function openAt(url: string): FakeWindow {
  const win = installWindow(url, { local });
  Object.defineProperty(globalThis, "navigator", { value: { language: "en-US", userAgent: "node" }, configurable: true, writable: true });
  return win;
}

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const href = typeof input === "string" || input instanceof URL ? String(input) : input.url;
  const method = (init?.method ?? (typeof input === "object" && "method" in input ? input.method : "GET")).toUpperCase();
  const json = (r: Reply) => new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json" } });
  const url = new URL(href, "https://stydra.test");
  let body: unknown = null;
  try { body = init?.body ? JSON.parse(String(init.body)) : null; } catch { body = String(init?.body); }
  // Only the stand-in. Anything else this file did not expect is a failure,
  // not a request to somewhere real.
  if (url.host !== "127.0.0.1:9") {
    if (url.host === "stydra.test") return json({ status: 200, body: {} });
    throw new Error(`a request left for ${url.host}`);
  }
  backend.seen.push({ method, path: `${url.pathname}${url.search}`, body });
  if (url.pathname === "/auth/v1/user") {
    return json({ status: 200, body: { ...backend.user, aud: "authenticated", role: "authenticated", app_metadata: {}, created_at: new Date().toISOString() } });
  }
  if (url.pathname === "/rest/v1/profiles") {
    if (method === "GET") return json(await backend.profiles());
    // A write: PATCH matched the row, so the insert after it never happens.
    return json({ status: 200, body: [{ user_id: USER_ID }] });
  }
  if (method === "GET") return json(backend.otherRead());
  return json({ status: 201, body: [] });
}) as typeof fetch;

export const until = async (what: string, cond: () => boolean, ms = 6000) => {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) assert.fail(`never happened: ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
};

/** Long enough for an effect that was going to fire, and its requests, to have. */
export const settle = (ms = 300) => new Promise((r) => setTimeout(r, ms));

/** Whether lib/supabase has been loaded into this process, by anything. */
export const supabaseLoaded = () => Object.keys(require.cache).some((k) => /[\\/]lib[\\/]supabase\.ts$/.test(k));

type I18n = { locale: string; wanted: string | null; ready: boolean; setLocale: (l: never) => void };

export type Mounted = {
  /** What the provider hands its children now. */
  i18n(): I18n;
  /** A client-side navigation: a new pathname, the same document. */
  go(pathname: string): void;
  leave(): void;
};

/** The provider, at the window's own pathname, with one child that reads it. */
export async function mountProvider(win: FakeWindow): Promise<Mounted> {
  const { createElement } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { PathnameContext } = await import("next/dist/shared/lib/hooks-client-context.shared-runtime");
  const { LanguageProvider, useI18n } = await import("../app/language-provider");
  let seen: I18n | null = null;
  function Probe() {
    seen = useI18n() as unknown as I18n;
    return createElement("p", null, seen.locale);
  }
  const container = win.document.createElement("div");
  win.document.body.appendChild(container);
  const root = createRoot(container as never, { onUncaughtError: (e) => { throw e; } });
  const draw = (pathname: string) =>
    root.render(createElement(PathnameContext.Provider, { value: pathname }, createElement(LanguageProvider, null, createElement(Probe))));
  draw(win.location.pathname);
  await until("the provider's first render", () => seen !== null);
  return {
    i18n: () => seen!,
    go(pathname) {
      win.location.pathname = pathname;
      win.location.search = "";
      win.location.href = `${win.location.origin}${pathname}`;
      draw(pathname);
    },
    leave: () => root.unmount(),
  };
}
