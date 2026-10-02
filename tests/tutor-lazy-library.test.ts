/**
 * The tutor reads the student's library when the tutor is opened, not on every
 * signed-in page.
 *
 * `AITutorChrome` mounts on every signed-in screen, and its loader used to run
 * with the mount: the session, the plan, this month's replies, and then
 * `packs?select=id,title,created_at,flashcards` — every card of every pack the
 * student owns. On a phone the tutor is a closed sheet, so that was a library
 * downloaded for a panel nobody was looking at, on every hard load of every
 * page: 69 KB for ten packs of thirty cards on the local harness, on the mobile
 * data of the students this app is sold to.
 *
 * So the library waits for an open. The plan and this month's replies do not:
 * they are two small requests, and they decide whether the sheet opens with a
 * meter above its composer or, at the quota, with a wall where the composer
 * was. Read after the open, they landed about a second into a sheet already on
 * screen and pushed the three suggestions out from under a thumb — 24 px for
 * the meter, 258 px for the wall — so the closed tutor already holds them.
 *
 * What has to stay true is the thing the library read exists for — tests/tutor-packs.test.ts — which is that a turn is never sent
 * without the library: a question typed the instant the sheet opens waits for
 * the read in flight, and a turn that arrives before any read has started
 * starts one and waits for that.
 *
 * At the rail's width the tutor is on screen from the first paint, with a
 * header that counts the packs and a meter that counts the replies, so there an
 * expanded rail is an open and the read still runs with the page.
 *
 * Driven for real rather than read from source: the chrome's own function is
 * hosted with tests/hook-host.ts, the Supabase client is the app's own with its
 * session answered here, and every request it makes lands in the `fetch` below.
 */
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";

import { hookHost, elements, type HookHost } from "./hook-host";
import type { AITutor, AISidebar as Panel } from "../app/ai-tutor-chrome";
import type ChromeFn from "../app/ai-tutor-chrome";

// ── everything the chrome can reach ────────────────────────────────────────
const UID = "00000000-0000-4000-8000-0000000000aa";
const BASE = "http://127.0.0.1:9";
process.env.NEXT_PUBLIC_SUPABASE_URL = BASE;
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "not-a-real-key";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "not-a-real-key";

type Seen = { method: string; path: string; query: string; body: string };
/** Every request since the last reset, in order. */
let seen: Seen[] = [];
/** How the packs read answers: the rows, a refusal, or not until released. */
let packsAnswer: "rows" | "refuse" = "rows";
let hold: Promise<void> | null = null;
/** The plan on the student's row, and how many replies the month's count says are spent. */
let plan: "free" | "pro" = "free";
let spent = 1;

const LIBRARY = Array.from({ length: 3 }, (_, k) => ({
  id: k + 1,
  title: `Pack ${k + 1}`,
  created_at: `2026-09-0${k + 1}T00:00:00Z`,
  flashcards: [{ question: `What is term ${k}?`, answer: `Definition ${k}.` }],
}));

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(body === null ? null : JSON.stringify(body), {
    status, headers: { "content-type": "application/json", ...headers },
  });

globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const req = input instanceof Request ? input : null;
  const href = req ? req.url : String(input);
  const url = new URL(href, "http://app.test");
  const method = (init?.method ?? req?.method ?? "GET").toUpperCase();
  const body = typeof init?.body === "string" ? init.body : "";
  seen.push({ method, path: url.pathname, query: decodeURIComponent(url.search), body });
  const accept = new Headers(init?.headers ?? req?.headers).get("accept") ?? "";
  if (url.pathname === "/api/chat") return json({ reply: "It is facilitated diffusion." });
  if (url.pathname === "/rest/v1/profiles") {
    return json(/vnd\.pgrst\.object/.test(accept) ? { plan } : [{ plan }]);
  }
  if (url.pathname === "/rest/v1/api_usage") return json(null, 200, { "content-range": `*/${spent}` });
  if (url.pathname === "/rest/v1/pack_members") return json([]);
  if (url.pathname === "/rest/v1/packs") {
    if (hold) await hold;
    if (packsAnswer === "refuse") return json({ code: "XX000", message: "refused by the test" }, 500);
    return json(LIBRARY, 200, { "content-range": `0-${LIBRARY.length - 1}/${LIBRARY.length}` });
  }
  throw new Error(`the tutor made a request this test does not answer: ${method} ${href}`);
}) as typeof fetch;

/** The reads of every card of every pack — the request this file is about. */
const libraryReads = () =>
  seen.filter((r) => r.path === "/rest/v1/packs" && /select=id,title,created_at,flashcards(&|$)/.test(r.query));
/** Anything read for the library: the packs, and the groups they are shared through. */
const libraryRequests = () => seen.filter((r) => r.path === "/rest/v1/packs" || r.path === "/rest/v1/pack_members");
const planReads = () => seen.filter((r) => r.path === "/rest/v1/profiles");
const countReads = () => seen.filter((r) => r.path === "/rest/v1/api_usage");
const chats = () => seen.filter((r) => r.path === "/api/chat").map((r) => JSON.parse(r.body) as { packs: unknown[] });

// ── the browser the chrome reads ───────────────────────────────────────────
type Listener = (e: unknown) => void;
const windowListeners = new Map<string, Set<Listener>>();
let wide = false;
const mediaListeners = new Set<Listener>();
const asked: string[] = [];
const fakeWindow = {
  addEventListener: (type: string, fn: Listener) => {
    if (!windowListeners.has(type)) windowListeners.set(type, new Set());
    windowListeners.get(type)!.add(fn);
  },
  removeEventListener: (type: string, fn: Listener) => { windowListeners.get(type)?.delete(fn); },
  dispatchEvent: (e: { type: string }) => {
    for (const fn of [...(windowListeners.get(e.type) ?? [])]) fn(e);
    return true;
  },
  matchMedia: (query: string) => {
    asked.push(query);
    return {
      get matches() { return wide; },
      addEventListener: (_: string, fn: Listener) => { mediaListeners.add(fn); },
      removeEventListener: (_: string, fn: Listener) => { mediaListeners.delete(fn); },
    };
  },
};

type Props = Parameters<typeof ChromeFn>[0];
let AITutorChrome: typeof ChromeFn;
let AISidebar: typeof Panel;

before(async () => {
  // The app's own client, with the session answered here: there is no storage
  // in this process to keep one in, and the request it would verify with is
  // not what this file counts.
  const { supabase } = await import("../lib/supabase");
  const user = { id: UID, email: "student@example.test" };
  const session = { access_token: "test-token", user };
  const auth = supabase.auth as unknown as Record<string, unknown>;
  auth.getSession = async () => ({ data: { session }, error: null });
  auth.getUser = async () => ({ data: { user }, error: null });
  ({ default: AITutorChrome, AISidebar } = await import("../app/ai-tutor-chrome"));
});

beforeEach(() => {
  seen = [];
  packsAnswer = "rows";
  hold = null;
  plan = "free";
  spent = 1;
  wide = false;
  mediaListeners.clear();
  windowListeners.clear();
  asked.length = 0;
  (globalThis as unknown as { window: unknown }).window = fakeWindow;
  // The tutor listens for the tab coming back (usePlanRefresh), which is a
  // listener on the document. Nothing here fires it: with no checkout marked
  // it reads nothing, and the counts below stay the tutor's own.
  (globalThis as unknown as { document: unknown }).document = {
    visibilityState: "visible",
    addEventListener: noListener,
    removeEventListener: noListener,
  };
});

function noListener() {}

/** Let every promise in flight land, then draw what it set. */
async function settle(host: HookHost<Props, unknown>) {
  for (let pass = 0; pass < 3; pass++) {
    for (let n = 0; n < 25; n++) await new Promise((r) => setImmediate(r));
    host.flush();
  }
}

const noop = () => {};
const closed: Props = { collapsed: false, setCollapsed: noop, sheetOpen: false, onCloseSheet: noop };
const open: Props = { ...closed, sheetOpen: true };

function chrome() {
  const host = hookHost((p: Props) => AITutorChrome(p), new Map<unknown, unknown>([[PathnameContext, "/dashboard"]]));
  /** The one state both surfaces are handed, as last drawn. */
  const tutor = () => {
    const found = [...elements(host.last)].filter((e) => e.type === AISidebar);
    assert.equal(found.length, 1, "the chrome no longer draws one AISidebar");
    return found[0].props.tutor as AITutor;
  };
  return { host, tutor };
}

/** Type a question and press send, the way the composer does. */
async function ask(c: ReturnType<typeof chrome>, text: string) {
  c.tutor().setInput(text);
  c.host.flush();
  c.tutor().sendMessage();
}

// ── closed means nothing is read ───────────────────────────────────────────
test("on a phone, a page that loads with the tutor closed reads no library for it", async () => {
  const c = chrome();
  c.host.render(closed);
  await settle(c.host);
  assert.deepEqual(asked, ["(min-width: 48rem)"], "the rail's breakpoint is the one question asked about width");
  assert.equal(libraryReads().length, 0, "every card of every pack was downloaded for a tutor nobody opened");
  assert.deepEqual(libraryRequests(), [], "the closed tutor still asked for the library");
  assert.equal(c.tutor().packs.length, 0);
  c.host.unmount();
});

// ── but the sheet opens at the height it keeps ─────────────────────────────
test("the closed tutor already knows the plan and the month's replies, so the sheet opens with its meter", async () => {
  const c = chrome();
  c.host.render(closed);
  await settle(c.host);
  // Two small requests, once each, and nothing else.
  assert.equal(planReads().length, 1, "the plan was not read with the page");
  assert.equal(countReads().length, 1, "this month's replies were not read with the page");
  assert.equal(seen.length, 2, `the closed tutor asked for more than its meter: ${JSON.stringify(seen.map((r) => r.path))}`);
  const before = c.tutor().usage;
  assert.deepEqual(before, { used: 1, quota: before?.quota },
    "the sheet would open without its meter, and the meter would land under the student's thumb");
  assert.equal(c.tutor().userId, UID, "the upgrade the meter leads to has nobody to put on the checkout");
  // And the open adds the library to that, not a second copy of it.
  c.host.render(open);
  await settle(c.host);
  assert.equal(libraryReads().length, 1);
  assert.equal(planReads().length, 1, "opening the sheet read the plan again");
  assert.equal(countReads().length, 1, "opening the sheet counted the month again");
  assert.deepEqual(c.tutor().usage, before, "the meter changed under an open sheet");
  c.host.unmount();
});

test("at the quota, the wall is what the sheet opens on rather than what arrives in it", async () => {
  const c = chrome();
  spent = 10_000;
  c.host.render(closed);
  await settle(c.host);
  const usage = c.tutor().usage;
  assert.ok(usage && usage.used >= usage.quota,
    "a student out of replies opens a sheet that looks usable, and the wall lands on the chip they were pressing");
  assert.deepEqual(libraryRequests(), []);
  c.host.unmount();
});

test("a paid plan draws no meter, closed or open", async () => {
  plan = "pro";
  const c = chrome();
  c.host.render(closed);
  await settle(c.host);
  assert.equal(c.tutor().usage, null);
  c.host.render(open);
  await settle(c.host);
  assert.equal(c.tutor().usage, null);
  assert.equal(c.tutor().packs.length, LIBRARY.length);
  c.host.unmount();
});

test("a collapsed rail is closed too, at any width", async () => {
  wide = true;
  const c = chrome();
  c.host.render({ ...closed, collapsed: true });
  await settle(c.host);
  assert.deepEqual(libraryRequests(), [], "a rail showing nothing but its handle read the library");
  c.host.unmount();
});

// ── and an open reads it, once ─────────────────────────────────────────────
test("opening the sheet reads the library", async () => {
  const c = chrome();
  c.host.render(closed);
  await settle(c.host);
  c.host.render(open);
  await settle(c.host);
  assert.equal(libraryReads().length, 1, "the open sheet has no library behind it");
  assert.equal(c.tutor().packs.length, LIBRARY.length);
  assert.equal(c.tutor().packsFailed, false);
  assert.equal(c.tutor().userId, UID);
  c.host.unmount();
});

test("a press, a focus and the open that follows are one read between them", async () => {
  const c = chrome();
  c.host.render(closed);
  await settle(c.host);
  c.tutor().warmPacks();
  c.tutor().warmPacks();
  await settle(c.host);
  assert.equal(libraryReads().length, 1, "asking for the library did not start the read");
  c.host.render(open);
  await settle(c.host);
  c.host.render(closed);
  await settle(c.host);
  c.host.render(open);
  await settle(c.host);
  assert.equal(libraryReads().length, 1, "the library was read again for a tutor that already had it");
  assert.equal(planReads().length, 1, "and so was the plan");
  c.host.unmount();
});

test("the rail's handle asks for the library on press and on focus", () => {
  let warmed = 0;
  const stub = {
    messages: [], input: "", setInput: noop, loading: false, packs: [], packsFailed: false, retryPacks: noop,
    warmPacks: () => { warmed++; }, sendMessage: noop, t: (key: string) => key, canHear: false, listening: false,
    speaking: false, startListening: noop, stopListening: noop, stopSpeaking: noop,
  } as unknown as AITutor;
  type PanelProps = Parameters<typeof Panel>[0];
  const host = hookHost((p: PanelProps) => AISidebar(p), new Map<unknown, unknown>([[PathnameContext, "/dashboard"]]));
  host.render({ tutor: stub, collapsed: true, setCollapsed: noop });
  const handles = [...elements(host.last)].filter((e) => e.type === "button" && "aria-expanded" in e.props);
  assert.equal(handles.length, 1, "the collapsed rail no longer draws exactly one handle");
  const { onPointerDown, onFocus } = handles[0].props as { onPointerDown?: () => void; onFocus?: () => void };
  assert.equal(typeof onPointerDown, "function", "a press on the handle does not start the read");
  assert.equal(typeof onFocus, "function", "tabbing to the handle does not start the read");
  onPointerDown!();
  assert.equal(warmed, 1);
  onFocus!();
  assert.equal(warmed, 2);
  host.unmount();
});

test("whatever opens the tutor by event has opened it", async () => {
  const c = chrome();
  c.host.render(closed);
  await settle(c.host);
  // What app/signed-in-home.tsx dispatches. The shell turns it into `sheetOpen`
  // a render later; the read does not wait for that.
  fakeWindow.dispatchEvent({ type: "open-ai-tutor" });
  await settle(c.host);
  assert.equal(libraryReads().length, 1, "the home card's press did not start the read");
  c.host.unmount();
  assert.equal(windowListeners.get("open-ai-tutor")?.size ?? 0, 0, "the listener outlives the chrome");
});

// ── at the rail's width the tutor is on screen from the start ──────────────
test("an expanded rail on a wide screen is an open tutor, and reads with the page", async () => {
  wide = true;
  const c = chrome();
  c.host.render(closed);
  await settle(c.host);
  assert.equal(libraryReads().length, 1, "the rail's header has no pack count to draw");
  assert.equal(c.tutor().packs.length, LIBRARY.length);
  c.host.unmount();
});

test("a window that grows to the rail's width opens it then", async () => {
  const c = chrome();
  c.host.render(closed);
  await settle(c.host);
  assert.equal(libraryReads().length, 0);
  assert.equal(mediaListeners.size, 1, "nothing is watching for the rail to come on screen");
  wide = true;
  for (const fn of [...mediaListeners]) fn({ matches: true });
  await settle(c.host);
  assert.equal(libraryReads().length, 1, "the rail came on screen with no library behind it");
  c.host.unmount();
  assert.equal(mediaListeners.size, 0, "the watch outlives the chrome");
});

// ── a turn is never sent without the library ───────────────────────────────
test("a question sent while the library is still arriving waits for it", async () => {
  let release = noop;
  hold = new Promise<void>((r) => { release = r; });
  const c = chrome();
  c.host.render(open);
  await settle(c.host);
  assert.equal(libraryReads().length, 1, "the read is not in flight");
  assert.equal(c.tutor().packs.length, 0, "the library landed before it was released");
  await ask(c, "What is term 1?");
  await settle(c.host);
  assert.equal(chats().length, 0, "the turn went out before the library it is answered from");
  release();
  await settle(c.host);
  assert.equal(chats().length, 1, "the turn never went out");
  assert.equal(chats()[0].packs.length, LIBRARY.length, "the turn was sent without the student's packs");
  assert.equal(libraryReads().length, 1, "the turn read the library a second time instead of waiting");
  c.host.unmount();
});

test("a turn that arrives before any read has started starts one, and waits for it", async () => {
  const c = chrome();
  c.host.render(closed);
  await settle(c.host);
  assert.deepEqual(libraryRequests(), []);
  // A spoken question, or a surface that sends without opening first.
  await ask(c, "What is term 2?");
  await settle(c.host);
  assert.equal(libraryReads().length, 1, "the turn did not ask for the library");
  assert.equal(chats().length, 1, "the turn never went out");
  assert.equal(chats()[0].packs.length, LIBRARY.length, "the turn was answered from general knowledge");
  c.host.unmount();
});

// ── and a read that failed can be asked for again ──────────────────────────
test("retry after a failed read reads the library again", async () => {
  packsAnswer = "refuse";
  const c = chrome();
  c.host.render(open);
  await settle(c.host);
  assert.equal(libraryReads().length, 1);
  assert.equal(c.tutor().packsFailed, true, "a refused read was not reported");
  packsAnswer = "rows";
  c.tutor().retryPacks();
  await settle(c.host);
  assert.equal(libraryReads().length, 2, "retry did not read the library again");
  assert.equal(c.tutor().packsFailed, false);
  assert.equal(c.tutor().packs.length, LIBRARY.length);
  c.host.unmount();
});

test("retry before anything was opened still reads nothing", async () => {
  // The retry link only exists inside the panel, but the key it bumps is a
  // dependency of the same effect: bumping it must not be a way round the wait.
  const c = chrome();
  c.host.render(closed);
  await settle(c.host);
  c.tutor().retryPacks();
  await settle(c.host);
  assert.deepEqual(libraryRequests(), []);
  assert.equal(planReads().length, 1, "retry read the plan a second time");
  c.host.unmount();
});
