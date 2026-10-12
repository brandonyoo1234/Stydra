/**
 * The dashboard's own load, `loadAll`, lifted out of app/dashboard/page.tsx and
 * run for real against a supabase-js client over a stub `fetch`.
 *
 * Shared by tests/dashboard-asks-auth-once.test.ts (how often it asks the auth
 * server) and tests/dashboard-sign-out-goes-to-auth.test.ts (what the shell
 * above it does with the same client when the answer is "signed out").
 *
 * Nothing here reaches a network: every request the client makes is answered
 * by `fetchStub`, and a path it does not know gets an empty list.
 */
import assert from "node:assert/strict";
import ts from "typescript";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import { src, block } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { sharedGetUser } from "../lib/shared-user";
import { speculate, storedUserId } from "../lib/pack-load";
import { readProfile } from "../lib/profile";
import { needsOnboarding, ONBOARDING_PATH } from "../lib/needs-onboarding";
import { isSessionOutage } from "../lib/supabase-errors";
import { readStudyPacks } from "../lib/study-packs";
import { fetchAllRows } from "../lib/paged";
import { coerceStoredPacks } from "../lib/pack-shape";
import { toEase } from "../lib/spaced-repetition";
import { dayKey, streakFromDays } from "../lib/dates";
import { getReviewedToday, claimMilestoneOnce, STREAK_MILESTONES } from "../lib/daily";
import { authHintFromKeys, type AuthHint } from "../lib/auth-hint";

const HOST = "https://dash-once.supabase.co";
/** The key shape lib/auth-hint looks for, so the hint read off this storage is the real predicate. */
export const AUTH_KEY = "sb-dashonce-auth-token";
export const USER = {
  id: "dddddddd-0000-4000-8000-00000000000d", aud: "authenticated", role: "authenticated",
  email: "ada@example.com", app_metadata: {}, user_metadata: {}, created_at: "2025-01-02T00:00:00Z",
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

/** What GET /auth/v1/user answers: the reader, a revoked session, or a token the server rejects. */
export type UserReply = "ok" | "session_not_found" | "bad_jwt";

/**
 * A browser and its auth server. `stored` is what the browser holds: a live
 * session, one past its expiry (so reading it refreshes it), or nothing.
 * `refresh` is what POST /auth/v1/token answers a refresh with: a new session,
 * or GoTrue refusing the refresh token.
 */
export function world({
  signedIn = true,
  stored = signedIn ? "valid" : "none",
  reply = "ok" as UserReply,
  refresh = "ok" as "ok" | "refused",
  profile = { username: "ada" } as { username: string | null } | "none" | "fails",
  packs = 0 as number | "fails",
  progress = "ok" as "ok" | "fails",
  exams = "ok" as "ok" | "fails",
}: {
  signedIn?: boolean; stored?: "valid" | "expired" | "none"; reply?: UserReply; refresh?: "ok" | "refused";
  /** What GET /rest/v1/profiles answers: this row, no row at all, or a 500. */
  profile?: { username: string | null } | "none" | "fails";
  /** How many packs the account owns, or a packs read answered with a 500. */
  packs?: number | "fails";
  /** A card_progress read, or an exam_dates read, answered with a 500. */
  progress?: "ok" | "fails";
  exams?: "ok" | "fails";
} = {}) {
  const sent: { method: string; path: string }[] = [];
  // The three reads sit on `state` beside the auth replies, so a test can fail
  // a later run over the same client: the re-read that follows a first load.
  const state = { reply, refresh, packs, progress, exams };
  const fetchStub = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    sent.push({ method: (init?.method ?? "GET").toUpperCase(), path: url.pathname });
    await sleep(10);
    if (url.pathname === "/auth/v1/user") {
      if (state.reply === "session_not_found") {
        return json(403, { code: 403, error_code: "session_not_found", msg: "Session from session_id claim in JWT does not exist" });
      }
      if (state.reply === "bad_jwt") {
        return json(401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" });
      }
      return json(200, USER);
    }
    if (url.pathname === "/auth/v1/token") {
      if (state.refresh === "refused") {
        return json(400, { code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token: Refresh Token Not Found" });
      }
      const now = Math.floor(Date.now() / 1000);
      return json(200, {
        access_token: "header.payload.rotated", refresh_token: "rotated", token_type: "bearer",
        expires_in: 3600, expires_at: now + 3600, user: USER,
      });
    }
    if (url.pathname === "/rest/v1/profiles") {
      if (profile === "fails") return json(500, { code: "XX000", message: "the profile read failed" });
      return json(200, profile === "none" ? [] : [{ user_id: USER.id, username: profile.username, plan: "free" }]);
    }
    if (url.pathname === "/rest/v1/card_progress" && state.progress === "fails") {
      return json(500, { code: "XX000", message: "the card_progress read failed" });
    }
    if (url.pathname === "/rest/v1/exam_dates" && state.exams === "fails") {
      return json(500, { code: "XX000", message: "the exam_dates read failed" });
    }
    if (url.pathname === "/rest/v1/packs") {
      const packs = state.packs;
      if (packs === "fails") return json(500, { code: "XX000", message: "the packs read failed" });
      if (packs > 0) {
        const rows = Array.from({ length: packs }, (_, i) => ({
          id: i + 1, user_id: USER.id, title: `Pack ${i + 1}`, created_at: "2025-01-03T00:00:00Z", flashcards: [],
        }));
        return json(200, rows, { "Content-Range": `0-${packs - 1}/${packs}` });
      }
    }
    return json(200, [], { "Content-Range": "*/0" });
  };
  const now = Math.floor(Date.now() / 1000);
  const expired = stored === "expired";
  const session = JSON.stringify({
    access_token: "header.payload.signature", refresh_token: "refresh", token_type: "bearer",
    expires_in: expired ? -3600 : 3600, expires_at: expired ? now - 3600 : now + 3600, user: USER,
  });
  const storage = memoryStorage(stored === "none" ? {} : { [AUTH_KEY]: session });
  const client: SupabaseClient = createClient(HOST, "anon-key", {
    auth: {
      storage, storageKey: AUTH_KEY, autoRefreshToken: false, persistSession: true, detectSessionInUrl: false,
    },
    global: { fetch: fetchStub as unknown as typeof fetch },
  });
  const userRequests = () => sent.filter((r) => r.path === "/auth/v1/user").length;
  /** lib/auth-hint's answer for this browser's storage, as the shell reads it. */
  const hint = (): AuthHint => authHintFromKeys([...storage.held.keys()]);
  return { client, sent, state, userRequests, hint, stored: storage.held };
}

/* ---------------------------------------------------------------- lifting */

const PAGE = withoutComments(src("app/dashboard/page.tsx"));

/** `async function loadAll() { ... }`, exactly as the dashboard's effect declares it. */
const LOAD_ALL = (() => {
  const at = PAGE.indexOf("async function loadAll()");
  assert.ok(at > 0, "the dashboard no longer has a loadAll");
  return `async function loadAll() ${block(PAGE, PAGE.indexOf("{", at))}`;
})();

const SETTERS = [
  "setLoadError", "setLoading", "setUserId", "setPacks", "setSharedPacks", "setPackTotal", "setQueueWhole",
  "setExamDates", "setCardProgress", "setStreak", "setFirstName", "setPlan", "setUserEmail",
  "setStudiedDates", "setReviewedToday", "setMilestone", "setConfetti", "setWholeReadFor",
];
const NAMES = [
  "alive", "supabase", "sharedGetUser", "speculate", "storedUserId", "isSessionOutage", "console", "readStudyPacks", "fetchAllRows",
  "readProfile", "coerceStoredPacks", "toEase", "streakFromDays", "dayKey", "getReviewedToday",
  "claimMilestoneOnce", "STREAK_MILESTONES", "needsOnboarding", "ONBOARDING_PATH", "router", "libraryOf", ...SETTERS,
];

const makeLoadAll = (() => {
  const js = ts.transpileModule(`exports.make = (${NAMES.join(", ")}) => ${LOAD_ALL};`, {
    fileName: "dashboard-load-all.tsx",
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.React },
  }).outputText;
  const exported: Record<string, unknown> = {};
  new Function("exports", "module", js)(exported, { exports: exported });
  assert.equal(typeof exported.make, "function", "loadAll didn't compile");
  return exported.make as (...v: unknown[]) => () => Promise<void>;
})();

/**
 * One run of the dashboard's load over `client`, recording every setter it calls.
 *
 * `libraryOf` is the page's ref of the same name: whose library is on screen
 * when the run starts. A fresh one, holding nobody, is a first load; hand the
 * same object to a second run and that run is a re-read over what the first
 * one drew (tests/dashboard-reread-keeps-library.test.ts).
 */
export async function dashboard(
  client: unknown, clock: () => number = Date.now, libraryOf: { current: string | null } = { current: null },
) {
  const set: Record<string, unknown[]> = {};
  const errors: unknown[][] = [];
  /** Every address the load handed to `router.replace`, in order. */
  const replaced: string[] = [];
  const values: Record<string, unknown> = {
    alive: true, supabase: client, libraryOf,
    sharedGetUser: (c: Parameters<typeof sharedGetUser>[0]) => sharedGetUser(c, clock),
    speculate, storedUserId, isSessionOutage, readStudyPacks, fetchAllRows, readProfile, coerceStoredPacks, toEase,
    streakFromDays, dayKey, getReviewedToday, claimMilestoneOnce, STREAK_MILESTONES,
    needsOnboarding, ONBOARDING_PATH, router: { replace: (href: string) => { replaced.push(href); } },
    console: { error: (...a: unknown[]) => { errors.push(a); } },
  };
  for (const s of SETTERS) values[s] = (v: unknown) => { (set[s] ??= []).push(v); };
  for (const n of NAMES) assert.ok(n in values, `nothing supplied for ${n}`);
  await makeLoadAll(...NAMES.map((n) => values[n]))();
  const crashed = errors.flat().find((e) => e instanceof ReferenceError || e instanceof TypeError);
  assert.equal(crashed, undefined, `the lifted loadAll threw: ${String(crashed)}`);
  return { set, errors, replaced, last: (s: string) => set[s]?.at(-1) };
}
