/**
 * The share page, mounted, with its effects run.
 *
 * tests/share-page.test.ts reads the source and renders the first frame. A
 * review found what that leaves unheld: with the line that records the route's
 * answer deleted, with the auto-save effect cut off from the state it waits
 * on, with a 404 no longer clearing the cards, and with Save drawn before
 * anyone knew who was reading, every test still passed. Four broken pages,
 * zero failures. Each of those is something the page does after it loads, so
 * this file loads it: the real component on tests/share-page-dom.ts, the real
 * lib/supabase reading a session out of a fake localStorage, and a fetch that
 * answers /api/share and counts inserts into `packs`.
 *
 * What it holds:
 *
 *  - Before the route answers, the cards are readable, nothing in the Save
 *    panel can be pressed, and the doors' room is already taken — the same two
 *    links, laid out and not shown, so the cards do not move when they appear.
 *  - The route's answer is what draws the doors or Save.
 *  - `?save=1` on a signed-in return saves once, lands on the copy, and comes
 *    off the address; the same tab arriving with the intent again — which is
 *    what Back, Back does, through /auth's history entry — saves nothing.
 *  - Never on your own pack, never signed out, and a signed-out arrival does
 *    not spend the tab's one save.
 *  - A pack unshared after the server drew it stops being drawn.
 */
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { elements, fakeStorage, installWindow, visibleText, type FakeElement, type FakeWindow } from "./share-page-dom";

const SHARE_ID = "abc123def456";
const CARDS = [
  { question: "What does the mitochondrion make?", answer: "ATP" },
  { question: "Where is DNA kept?", answer: "The nucleus" },
];
const INITIAL = { title: "Cell biology basics", flashcards: CARDS };

// Before anything imports React's client or lib/supabase: both decide what
// they are running in when their module loads.
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:9";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "fake-key";
// One localStorage for the file. The Supabase client keeps the one it was
// built with, so a test changes who is signed in by changing what is in it.
const local = fakeStorage();
installWindow(`/share/${SHARE_ID}`, { local });

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function signIn(): void {
  const now = Math.floor(Date.now() / 1000);
  const user = { id: "00000000-0000-4000-8000-00000000000b", aud: "authenticated", role: "authenticated", email: "reader@example.com", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
  const access_token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: user.id, exp: now + 36000, iat: now, role: "authenticated", aud: "authenticated" })}.c2ln`;
  local.setItem("sb-127-auth-token", JSON.stringify({ access_token, refresh_token: "r", token_type: "bearer", expires_in: 36000, expires_at: now + 36000, user }));
}

type Answer = { status: number; body: unknown };
const packAnswer = (who: { signedIn: boolean; owner?: boolean }): Answer => ({
  status: 200,
  body: {
    pack: { id: 4242, title: INITIAL.title, flashcards: CARDS, studyGuide: [{ title: "Step 1", content: "Read" }], keyConcepts: [] },
    signedIn: who.signedIn,
    owner: who.owner === true,
  },
});

type Visit = {
  win: FakeWindow;
  container: FakeElement;
  inserts: unknown[];
  pushes: string[];
  /** Let /api/share reply. Until this is called the page is the server's. */
  answer(a: Answer): void;
  text(): string;
  /** hrefs of links, by whether a reader can see them. */
  links(visible: boolean): string[];
  leave(): void;
};

const until = async (what: string, cond: () => boolean, ms = 4000) => {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) assert.fail(`never happened: ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
};
/** Long enough for an effect that was going to fire to have fired. */
const settle = () => new Promise((r) => setTimeout(r, 250));

async function open(url: string, opts: { session?: Storage; initialPack?: typeof INITIAL | null } = {}): Promise<Visit> {
  const win = installWindow(url, { local, session: opts.session });
  const inserts: unknown[] = [];
  const pushes: string[] = [];
  let reply: (a: Answer) => void = () => {};
  const replied = new Promise<Answer>((r) => { reply = r; });
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const href = typeof input === "string" || input instanceof URL ? String(input) : input.url;
    const method = init?.method ?? (typeof input === "object" && "method" in input ? input.method : "GET");
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (href.startsWith(`/api/share/${SHARE_ID}`)) {
      const a = await replied;
      return json(a.status, a.body);
    }
    if (href.includes("/rest/v1/packs") && method === "POST") {
      inserts.push(JSON.parse(String(init?.body ?? "{}")));
      return json(201, { id: 9000 + inserts.length });
    }
    return json(200, {});
  }) as typeof fetch;

  const { createElement } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
  const View = (await import("../app/share/[share_id]/SharePackView")).default;
  const container = win.document.createElement("div");
  win.document.body.appendChild(container);
  const router = { push: (href: string) => { pushes.push(href); }, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
  const root = createRoot(container as never, { onUncaughtError: (e) => { throw e; } });
  root.render(
    createElement(AppRouterContext.Provider, { value: router as never },
      createElement(View, { share_id: SHARE_ID, initialPack: opts.initialPack === undefined ? INITIAL : opts.initialPack })),
  );
  await until("the first render", () => container.childNodes.length > 0);
  return {
    win, container, inserts, pushes,
    answer: (a) => reply(a),
    text: () => visibleText(container),
    links: (visible) =>
      elements(container)
        .filter((e) => e.el.tagName === "A" && e.visible === visible)
        .map((e) => e.el.getAttribute("href") ?? ""),
    leave: () => root.unmount(),
  };
}

const SAVE_DOORS = [
  `/auth?mode=signup&redirect=%2Fshare%2F${SHARE_ID}%3Fsave%3D1&utm_source=share&utm_medium=pack_signup`,
  `/auth?redirect=%2Fshare%2F${SHARE_ID}%3Fsave%3D1`,
];
const isSaveDoor = (href: string) => href.includes("save%3D1");

// The Supabase client keeps a refresh timer; nothing else holds the process.
after(() => { setTimeout(() => process.exit(process.exitCode ?? 0), 50).unref(); });

test("before the route answers: the cards, nothing to press in the Save panel, and the doors' room already taken", async () => {
  local.clear();
  const v = await open(`/share/${SHARE_ID}`);
  await settle();
  assert.match(v.text(), /What does the mitochondrion make\?/, "the server's cards are readable");
  assert.doesNotMatch(v.text(), /share\.createFreeAccount|share\.logIn|share\.saveToMyPacks/, "no door and no Save yet");
  assert.deepEqual(v.links(true).filter(isSaveDoor), [], "nothing that leads to /auth with the save asked for can be pressed");
  // The room. The same two links the reader will be shown, in the tree and
  // sized, under one element CSS hides and assistive tech skips.
  assert.deepEqual(v.links(false), SAVE_DOORS, "the two doors are laid out, unseen, before anyone knows who is reading");
  const held = elements(v.container).filter((e) => e.el.tagName === "A" && !e.visible).map((e) => e.el);
  const sizer = held[0].parentNode as FakeElement;
  assert.equal(held[1].parentNode, sizer);
  assert.equal(sizer.getAttribute("aria-hidden"), "true");
  const sizerClass = (sizer.getAttribute("class") ?? "").split(" ");
  assert.ok(sizerClass.includes("invisible"), "`invisible` keeps the box; `hidden` would give the room back");
  assert.ok(!sizerClass.includes("hidden"));
  const slot = sizer.parentNode as FakeElement;
  const before = {
    slot: slot.getAttribute("class"),
    wraps: sizerClass.filter((c) => !["invisible", "col-start-1", "row-start-1"].includes(c)).sort(),
    doors: held.map((a) => [a.getAttribute("class"), a.textContent]),
  };
  assert.match(before.slot ?? "", /\bshrink-0\b/, "the slot takes the doors' full width, as the doors do");

  v.answer(packAnswer({ signedIn: false }));
  await until("the doors", () => v.links(true).filter(isSaveDoor).length === 2);
  assert.deepEqual(v.links(true).filter(isSaveDoor), SAVE_DOORS);
  assert.deepEqual(v.links(false), [], "and the unseen pair is gone, not left behind them");
  const shown = elements(v.container).filter((e) => e.el.tagName === "A" && isSaveDoor(e.el.getAttribute("href") ?? "")).map((e) => e.el);
  const row = shown[0].parentNode as FakeElement;
  const rowClass = (row.getAttribute("class") ?? "").split(" ");
  // The box that arrives is the box that was held: same links, same classes,
  // same wrapping row. That is what keeps the cards where they were.
  assert.deepEqual(shown.map((a) => [a.getAttribute("class"), a.textContent]), before.doors);
  assert.deepEqual(rowClass.filter((c) => c !== "shrink-0").sort(), before.wraps);
  assert.ok(rowClass.includes("shrink-0"));
  assert.equal(v.inserts.length, 0);
  v.leave();
});

test("a stored token is a guess: Save is not drawn until the route says who is reading", async () => {
  local.clear();
  signIn();
  const v = await open(`/share/${SHARE_ID}`);
  await settle();
  assert.match(v.text(), /What does the mitochondrion make\?/);
  assert.doesNotMatch(v.text(), /share\.saveToMyPacks/, "Save before the route answered copies a pack without its guide");
  v.answer(packAnswer({ signedIn: true }));
  await until("Save", () => /share\.saveToMyPacks/.test(v.text()));
  assert.deepEqual(v.links(true).filter(isSaveDoor), [], "a signed-in reader is not offered an account");
  assert.deepEqual(v.links(false), [], "and the held doors are gone");
  await settle();
  assert.equal(v.inserts.length, 0, "nobody asked for a save");
  v.leave();
});

test("save=1 on a signed-in return saves once, and the same tab arriving with it again saves nothing", async () => {
  local.clear();
  signIn();
  const tab = fakeStorage();
  const first = await open(`/share/${SHARE_ID}?save=1&utm_source=x`, { session: tab });
  await until("the intent off the address", () => first.win.location.search === "?utm_source=x");
  await settle();
  assert.equal(first.inserts.length, 0, "not on the stored token's word");
  first.answer(packAnswer({ signedIn: true }));
  await until("the save", () => first.pushes.length === 1);
  assert.deepEqual(first.pushes, ["/pack/9001"], "onto the copy");
  assert.equal(first.inserts.length, 1);
  assert.deepEqual(
    (first.inserts[0] as { study_guide: { content: string }[] }).study_guide.map((s) => s.content), ["Read"],
    "the route's pack, guide included — not the two fields the server drew",
  );
  await settle();
  assert.equal(first.inserts.length, 1, "once");
  first.leave();

  // Back from the copy, Back again: /auth's history entry still names
  // `?save=1` as the way back, and /auth forwards a signed-in reader there.
  const again = await open(`/share/${SHARE_ID}?save=1`, { session: tab });
  again.answer(packAnswer({ signedIn: true }));
  await until("Save", () => /share\.saveToMyPacks/.test(again.text()));
  await settle();
  assert.equal(again.inserts.length, 0, "Back replayed the intent and the page saved a second copy");
  assert.deepEqual(again.pushes, [], "and they stay on the pack they came back to");
  assert.equal(again.win.location.search, "");
  again.leave();

  // A different tab has no such history, and no claim.
  const other = await open(`/share/${SHARE_ID}?save=1`, { session: fakeStorage() });
  other.answer(packAnswer({ signedIn: true }));
  await until("the save in a fresh tab", () => other.pushes.length === 1);
  assert.equal(other.inserts.length, 1);
  other.leave();
});

test("never your own pack, never signed out — and arriving signed out does not spend the save", async () => {
  local.clear();
  signIn();
  const owner = await open(`/share/${SHARE_ID}?save=1`, { session: fakeStorage() });
  owner.answer(packAnswer({ signedIn: true, owner: true }));
  await until("the owner's panel", () => /invite\.ownPack/.test(owner.text()));
  await settle();
  assert.equal(owner.inserts.length, 0, "the owner was handed a fork of their own pack");
  assert.deepEqual(owner.links(false), [], "nothing is held for a panel that has no doors");
  owner.leave();

  local.clear();
  const tab = fakeStorage();
  const out = await open(`/share/${SHARE_ID}?save=1`, { session: tab });
  out.answer(packAnswer({ signedIn: false }));
  await until("the doors", () => out.links(true).filter(isSaveDoor).length === 2);
  await settle();
  assert.equal(out.inserts.length, 0);
  assert.deepEqual(out.pushes, []);
  out.leave();

  signIn();
  const back = await open(`/share/${SHARE_ID}?save=1`, { session: tab });
  back.answer(packAnswer({ signedIn: true }));
  await until("the save after signing in", () => back.pushes.length === 1);
  assert.equal(back.inserts.length, 1);
  back.leave();
});

test("a browser that cannot record the save does not save by itself", async () => {
  local.clear();
  signIn();
  const refuses = { ...fakeStorage(), setItem() { throw new DOMException("QuotaExceededError"); } } as Storage;
  const v = await open(`/share/${SHARE_ID}?save=1`, { session: refuses });
  v.answer(packAnswer({ signedIn: true }));
  await until("Save", () => /share\.saveToMyPacks/.test(v.text()));
  await settle();
  assert.equal(v.inserts.length, 0);
  v.leave();
});

test("a pack unshared after the server drew it stops being drawn", async () => {
  local.clear();
  const v = await open(`/share/${SHARE_ID}`);
  assert.match(v.text(), /What does the mitochondrion make\?/);
  v.answer({ status: 404, body: { error: "Not found", code: "not_found" } });
  await until("the not-available screen", () => /share\.notFound/.test(v.text()));
  assert.doesNotMatch(v.text(), /mitochondrion/, "the cards of a pack that is no longer shared are still on the page");
  assert.deepEqual(v.links(false), []);
  v.leave();
});

test("a failed load keeps the server's cards and offers the retry in the held slot", async () => {
  local.clear();
  const v = await open(`/share/${SHARE_ID}`);
  v.answer({ status: 503, body: "<html>gateway</html>" });
  await until("the retry", () => /common\.retry/.test(v.text()));
  assert.match(v.text(), /What does the mitochondrion make\?/);
  assert.match(v.text(), /share\.loadError/);
  assert.deepEqual(v.links(true).filter(isSaveDoor), [], "still nobody verified, still no door");
  assert.deepEqual(v.links(false), SAVE_DOORS, "the room stays held, so the retry does not move the cards either");
  v.leave();
});
