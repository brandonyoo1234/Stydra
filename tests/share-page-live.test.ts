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
 *  - A reader whose storage holds no session has the doors, the nav's sign-up
 *    and the way to the demo before the route answers, is asked for no
 *    Authorization header, never loads lib/supabase, and is shown no failure of
 *    ours. The route's answer changes nothing they may be pressing.
 *  - A reader whose storage holds one has the cards and nothing to press in the
 *    Save panel until the route answers; the doors' room is already taken — the
 *    same two links, laid out and not shown, so the cards do not move if they
 *    appear. The route's answer is what draws the doors or Save.
 *  - Save pressed on a session that has lapsed leaves by the log-in door, and
 *    the return finishes the save once.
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
  /** The Authorization header of each request to /api/share, null for none. */
  asked: (string | null)[];
  /** Run the click handler of the button whose text is `label`. */
  press(label: string): void;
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
  const asked: (string | null)[] = [];
  let reply: (a: Answer) => void = () => {};
  const replied = new Promise<Answer>((r) => { reply = r; });
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const href = typeof input === "string" || input instanceof URL ? String(input) : input.url;
    const method = init?.method ?? (typeof input === "object" && "method" in input ? input.method : "GET");
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (href.startsWith(`/api/share/${SHARE_ID}`)) {
      asked.push(new Headers(init?.headers).get("authorization"));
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
    win, container, inserts, pushes, asked,
    answer: (a) => reply(a),
    // The fake DOM stores no listeners, so a press is the handler React keeps
    // on the element itself.
    press: (label) => {
      const hit = elements(container).filter((e) => e.el.tagName === "BUTTON" && e.visible && e.el.textContent === label);
      assert.equal(hit.length, 1, `one visible button reading ${label}`);
      const bag = hit[0].el as unknown as Record<string, { onClick?: () => void } | undefined>;
      const key = Object.keys(bag).find((k) => k.startsWith("__reactProps$"));
      assert.ok(key && bag[key]?.onClick, "the button has nothing to press");
      bag[key]!.onClick!();
    },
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
const NAV_SIGN_UP = `/auth?mode=signup&redirect=%2Fshare%2F${SHARE_ID}&utm_source=share&utm_medium=pack_signup`;
/** Whether lib/supabase has been loaded into this process, by anything. */
const supabaseLoaded = () => Object.keys(require.cache).some((k) => /[\\/]lib[\\/]supabase\.ts$/.test(k));

// The Supabase client keeps a refresh timer; nothing else holds the process.
after(() => { setTimeout(() => process.exit(process.exitCode ?? 0), 50).unref(); });

test("a friend with no account: the doors can be pressed before the route answers, and the auth SDK is never loaded", async () => {
  local.clear();
  assert.equal(supabaseLoaded(), false, "this test has to run before anything else loads lib/supabase");
  const v = await open(`/share/${SHARE_ID}`);
  await settle();
  assert.match(v.text(), /What does the mitochondrion make\?/, "the server's cards are readable");
  // The route has not answered, and nothing here waits for it: storage holds no
  // session, so there is nothing the route could verify.
  assert.deepEqual(v.links(true).filter(isSaveDoor), SAVE_DOORS, "the two ways into an account wait on the route");
  assert.deepEqual(v.links(false), [], "nothing is held back from them");
  assert.ok(v.links(true).includes(NAV_SIGN_UP), "the nav's Sign up waits on the route");
  assert.match(v.text(), /share\.signUpFree/);
  assert.doesNotMatch(v.text(), /share\.saveToMyPacks|share\.myDashboard/, "no Save and no dashboard for a reader with no session");
  assert.ok(v.links(true).includes("/try?utm_source=share&utm_medium=pack"), "the closing button leads to the demo");
  assert.ok(!v.links(true).includes("/upload"), "and not to a page that bounces them to a sign-in form");
  // What it cost. The route was asked — it is where the arrival is counted and
  // where an unshared pack is found out — with no Authorization header, and
  // lib/supabase, the largest script this page can load, was not fetched to
  // learn there was none to send.
  await until("the request to the route", () => v.asked.length === 1);
  assert.deepEqual(v.asked, [null], "an Authorization header went along for a reader with no session");
  assert.equal(supabaseLoaded(), false, "the auth SDK was loaded to tell a signed-out reader they are signed out");

  const before = elements(v.container).filter((e) => e.el.tagName === "A" && isSaveDoor(e.el.getAttribute("href") ?? "")).map((e) => e.el);
  const row = before[0].parentNode as FakeElement;
  const was = { row: row.getAttribute("class"), hiddenFromReaders: row.getAttribute("aria-hidden"), doors: before.map((a) => [a.getAttribute("class"), a.textContent]) };
  assert.equal(was.hiddenFromReaders, null);
  assert.match((row.parentNode as FakeElement).getAttribute("class") ?? "", /\bshrink-0\b/, "the slot takes the doors' full width, as the doors do");

  v.answer(packAnswer({ signedIn: false }));
  await settle();
  // The answer changes nothing a reader may be in the middle of pressing: the
  // same two elements, in the same box, under the same classes.
  const now = elements(v.container).filter((e) => e.el.tagName === "A" && isSaveDoor(e.el.getAttribute("href") ?? "")).map((e) => e.el);
  assert.equal(now.length, 2);
  assert.ok(now[0] === before[0] && now[1] === before[1], "the doors were replaced under the reader's thumb when the route answered");
  assert.equal(now[0].parentNode, row);
  assert.deepEqual({ row: row.getAttribute("class"), hiddenFromReaders: row.getAttribute("aria-hidden"), doors: now.map((a) => [a.getAttribute("class"), a.textContent]) }, was);
  assert.deepEqual(v.links(true).filter(isSaveDoor), SAVE_DOORS);
  assert.equal(v.asked.length, 1, "asked once");
  assert.equal(supabaseLoaded(), false);
  assert.equal(v.inserts.length, 0);
  v.leave();
});

test("a friend with no account is not shown our failure: a 503 keeps the cards and the doors", async () => {
  local.clear();
  const v = await open(`/share/${SHARE_ID}`);
  v.answer({ status: 503, body: "<html>gateway</html>" });
  await until("the request to the route", () => v.asked.length === 1);
  await settle();
  assert.match(v.text(), /What does the mitochondrion make\?/);
  assert.deepEqual(v.links(true).filter(isSaveDoor), SAVE_DOORS, "the doors need nothing the route sends");
  assert.doesNotMatch(v.text(), /common\.retry|share\.loadError/, "a failed check of who they are is reported to a reader it told nothing");
  v.leave();
});

test("a stored token is a guess: the doors keep their room unseen, and Save is not drawn until the route says who is reading", async () => {
  local.clear();
  signIn();
  const v = await open(`/share/${SHARE_ID}`);
  await settle();
  assert.match(v.text(), /What does the mitochondrion make\?/);
  assert.doesNotMatch(v.text(), /share\.saveToMyPacks/, "Save before the route answered copies a pack without its guide");
  assert.doesNotMatch(v.text(), /share\.createFreeAccount|share\.logIn|share\.signUpFree/, "a reader holding a session is offered an account");
  assert.deepEqual(v.links(true).filter(isSaveDoor), [], "nothing that leads to /auth with the save asked for can be pressed");
  // The room. The same two links, in the tree and sized, under one element
  // CSS hides and assistive tech skips.
  assert.deepEqual(v.links(false), SAVE_DOORS, "the two doors are laid out, unseen, before anyone knows who is reading");
  const held = elements(v.container).filter((e) => e.el.tagName === "A" && !e.visible).map((e) => e.el);
  const sizer = held[0].parentNode as FakeElement;
  assert.equal(held[1].parentNode, sizer);
  assert.equal(sizer.getAttribute("aria-hidden"), "true");
  const sizerClass = (sizer.getAttribute("class") ?? "").split(" ");
  assert.ok(sizerClass.includes("invisible"), "`invisible` keeps the box; `hidden` would give the room back");
  assert.ok(!sizerClass.includes("hidden"));
  assert.match((sizer.parentNode as FakeElement).getAttribute("class") ?? "", /\bshrink-0\b/);
  assert.equal(v.asked.length, 1);
  assert.match(v.asked[0] ?? "", /^Bearer /, "the token is how the route knows who is reading");

  v.answer(packAnswer({ signedIn: true }));
  await until("Save", () => /share\.saveToMyPacks/.test(v.text()));
  assert.deepEqual(v.links(true).filter(isSaveDoor), [], "a signed-in reader is not offered an account");
  assert.deepEqual(v.links(false), [], "and the held doors are gone");
  await settle();
  assert.equal(v.inserts.length, 0, "nobody asked for a save");
  v.leave();
});

test("a stored token the route does not accept: the held doors are shown, and they are the same doors", async () => {
  local.clear();
  signIn();
  const v = await open(`/share/${SHARE_ID}`);
  await settle();
  const held = elements(v.container).filter((e) => e.el.tagName === "A" && !e.visible).map((e) => e.el);
  assert.deepEqual(held.map((a) => a.getAttribute("href")), SAVE_DOORS);
  const box = held[0].parentNode as FakeElement;
  const wraps = (box.getAttribute("class") ?? "").split(" ").filter((c) => c !== "invisible" && c !== "").sort();
  v.answer(packAnswer({ signedIn: false }));
  await until("the doors", () => v.links(true).filter(isSaveDoor).length === 2);
  assert.deepEqual(v.links(true).filter(isSaveDoor), SAVE_DOORS);
  assert.deepEqual(v.links(false), [], "and no unseen pair is left behind them");
  const shown = elements(v.container).filter((e) => e.el.tagName === "A" && isSaveDoor(e.el.getAttribute("href") ?? "")).map((e) => e.el);
  // The box that arrives is the box that was held. That is what keeps the
  // cards where they were.
  assert.ok(shown[0] === held[0] && shown[1] === held[1]);
  assert.equal(shown[0].parentNode, box);
  assert.equal(box.getAttribute("aria-hidden"), null);
  assert.deepEqual((box.getAttribute("class") ?? "").split(" ").filter((c) => c !== "").sort(), wraps);
  assert.match(v.text(), /share\.signUpFree/);
  assert.equal(v.inserts.length, 0);
  v.leave();
});

test("a session that lapsed while they read: Save leaves by the log-in door, and coming back finishes it once", async () => {
  local.clear();
  signIn();
  const tab = fakeStorage();
  const v = await open(`/share/${SHARE_ID}`, { session: tab });
  v.answer(packAnswer({ signedIn: true }));
  await until("Save", () => /share\.saveToMyPacks/.test(v.text()));
  // Signed out in another tab, or the token ran out, between the answer and
  // the press.
  local.clear();
  v.press("share.saveToMyPacks");
  await until("the way to sign in", () => v.pushes.length === 1);
  assert.deepEqual(v.pushes, [SAVE_DOORS[1]], "the press is forgotten on the way to sign in, or /auth is asked to open as a sign-up form");
  assert.equal(new URL(v.pushes[0], "https://stydra.test").searchParams.get("mode"), null);
  assert.equal(v.inserts.length, 0);
  v.leave();

  // /auth follows `redirect=` back. The reader is signed in again and has
  // pressed nothing since.
  const back = new URL(v.pushes[0], "https://stydra.test").searchParams.get("redirect") ?? "";
  assert.equal(back, `/share/${SHARE_ID}?save=1`);
  signIn();
  const returned = await open(back, { session: tab });
  returned.answer(packAnswer({ signedIn: true }));
  await until("the save they pressed", () => returned.pushes.length === 1);
  assert.deepEqual(returned.pushes, ["/pack/9001"], "onto the copy");
  assert.equal(returned.inserts.length, 1);
  await settle();
  assert.equal(returned.inserts.length, 1, "once");
  returned.leave();

  // Back, Back replays the same address in the same tab.
  const again = await open(back, { session: tab });
  again.answer(packAnswer({ signedIn: true }));
  await until("Save", () => /share\.saveToMyPacks/.test(again.text()));
  await settle();
  assert.equal(again.inserts.length, 0, "the round trip saved a second copy");
  assert.deepEqual(again.pushes, []);
  again.leave();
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
  const refuses = fakeStorage();
  refuses.setItem = () => { throw new DOMException("QuotaExceededError"); };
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

test("a failed load for a reader who may be signed in keeps the server's cards and offers the retry in the held slot", async () => {
  local.clear();
  signIn();
  const v = await open(`/share/${SHARE_ID}`);
  v.answer({ status: 503, body: "<html>gateway</html>" });
  await until("the retry", () => /common\.retry/.test(v.text()));
  assert.match(v.text(), /What does the mitochondrion make\?/);
  assert.match(v.text(), /share\.loadError/);
  assert.deepEqual(v.links(true).filter(isSaveDoor), [], "still nobody verified, still no door");
  assert.deepEqual(v.links(false), SAVE_DOORS, "the room stays held, so the retry does not move the cards either");
  v.leave();
});
