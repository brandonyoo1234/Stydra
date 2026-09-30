/**
 * `npx tsx scripts/landing-ink.ts` — after `npm run build`, check in a real
 * Chrome that what `/` defers is not drawn before it nears the screen, and
 * that once it is drawn none of its ink is cut off.
 *
 * Why a browser: `/` skips the layout of a few pieces far down the page with
 * `content-visibility: auto` (today the solver demo's `∫ 2x · eˣ² dx` line), so
 * the first load does not pay for them. Two things can go wrong with that and
 * neither shows in the source or the HTML:
 *
 * - the piece is drawn with the first screen anyway (the property is dropped,
 *   overridden, or the piece moved up), and the deferral buys nothing;
 * - it is deferred, but paint containment clips its glyphs to the element's
 *   padding box. w31's first version cut the ∫'s top curl off on every locale,
 *   and only a pixel diff by a reviewer caught it.
 *
 * tests/landing-deferral-built.test.ts reads the built HTML for the shape
 * (padding for the ink, an equal negative margin, an intrinsic size); this
 * reads the pixels. For each element whose computed `content-visibility` is
 * `auto`, at an Instagram phone's 390×844 with reduced motion:
 *
 * 1. Before it is scrolled to, Chrome reports it skipped (its own
 *    `contentvisibilityautostatechange` event, recorded from the first byte)
 *    and has never reported it drawn.
 * 2. Scrolled to, Chrome reports it drawn, and a screenshot of its box grown
 *    by 8 px on every side holds ink: it differs from the same region with the
 *    element hidden.
 * 3. That screenshot is identical, pixel for pixel, to one taken with the
 *    element's `content-visibility` set to `visible`, the same box with no
 *    containment. Any glyph clipped to the padding box shows up here.
 *
 * It starts `next start` on the build in .next and a headless Chrome of its
 * own, and stops both. Nothing leaves the machine: every host but localhost
 * resolves to nothing, every request is intercepted, anything not on this
 * server fails, and this server's /api/* and every non-GET fail too. The
 * Supabase client is answered locally with "signed out" (401 on /auth/, []
 * elsewhere), so no request ever reaches a real project.
 *
 * Options: --port <n> (default 3787) for `next start`, --debug-port <n>
 * (default 9787) for Chrome, --chrome <path> (default: macOS Google Chrome, or
 * $CHROME). Exits 0 when every check holds, 1 when one fails, 2 when it could
 * not run.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const PORT = Number(arg("port", "3787"));
const DEBUG_PORT = Number(arg("debug-port", "9787"));
const CHROME = arg("chrome", process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome");
const ORIGIN = `http://localhost:${PORT}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Json = Record<string, unknown>;
type Message = { id?: number; method?: string; params?: Json; result?: Json; error?: Json; sessionId?: string };

class Cdp {
  private id = 0;
  private waiting = new Map<number, { res: (v: Json) => void; rej: (e: Error) => void }>();
  private listeners: ((m: Message) => void)[] = [];
  constructor(private ws: WebSocket) {
    ws.onmessage = (ev) => {
      const m = JSON.parse(String(ev.data)) as Message;
      const w = m.id ? this.waiting.get(m.id) : undefined;
      if (w && m.id) {
        this.waiting.delete(m.id);
        if (m.error) w.rej(new Error(JSON.stringify(m.error)));
        else w.res(m.result ?? {});
        return;
      }
      for (const l of this.listeners) l(m);
    };
  }
  send(method: string, params: Json = {}, sessionId?: string): Promise<Json> {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.waiting.set(id, { res, rej });
      this.ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }));
    });
  }
  on(l: (m: Message) => void) {
    this.listeners.push(l);
  }
}

/** Every request, decided here: this server's pages and assets pass, Supabase is answered as signed out, the rest fail. */
function route(cdp: Cdp, sessionId: string, refused: string[]) {
  cdp.on((m) => {
    if (m.method !== "Fetch.requestPaused" || m.sessionId !== sessionId) return;
    const { requestId, request } = m.params as { requestId: string; request: { url: string; method: string } };
    const fail = (why: string) => {
      refused.push(`${why} ${request.method} ${request.url.slice(0, 120)}`);
      return cdp.send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" }, sessionId).catch(() => {});
    };
    let u: URL;
    try {
      u = new URL(request.url);
    } catch {
      return fail("unparseable");
    }
    if (u.protocol === "data:" || u.protocol === "blob:") return cdp.send("Fetch.continueRequest", { requestId }, sessionId).catch(() => {});
    if (u.hostname.endsWith(".supabase.co")) {
      const headers = [
        { name: "access-control-allow-origin", value: "*" },
        { name: "access-control-allow-headers", value: "*" },
        { name: "access-control-allow-methods", value: "GET,POST,PATCH,PUT,DELETE,OPTIONS" },
        { name: "content-type", value: "application/json" },
      ];
      if (request.method === "OPTIONS") return cdp.send("Fetch.fulfillRequest", { requestId, responseCode: 204, responseHeaders: headers }, sessionId).catch(() => {});
      const auth = u.pathname.startsWith("/auth/");
      const body = Buffer.from(auth ? '{"code":401,"msg":"no session"}' : "[]").toString("base64");
      return cdp.send("Fetch.fulfillRequest", { requestId, responseCode: auth ? 401 : 200, responseHeaders: headers, body }, sessionId).catch(() => {});
    }
    const local = (u.hostname === "localhost" || u.hostname === "127.0.0.1") && u.port === String(PORT);
    if (!local) return fail("off-machine");
    if (u.pathname.startsWith("/api/")) return fail("local api");
    if (request.method !== "GET" && request.method !== "HEAD") return fail("local write");
    return cdp.send("Fetch.continueRequest", { requestId }, sessionId).catch(() => {});
  });
}

/** Recorded from the first byte: every skip/draw decision Chrome makes about a content-visibility: auto element. */
const RECORDER = `(() => {
  const log = (window.__cv = []);
  document.addEventListener("contentvisibilityautostatechange", (e) => {
    const el = e.target;
    if (!el.dataset.inkId) el.dataset.inkId = String(document.querySelectorAll("[data-ink-id]").length);
    log.push({ id: el.dataset.inkId, skipped: e.skipped, t: Math.round(performance.now()), y: Math.round(window.scrollY) });
  }, true);
})()`;

async function waitFor(url: string, ms: number) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      const r = await fetch(url);
      if (r.ok) return true;
    } catch {
      /* not up yet */
    }
    await sleep(250);
  }
  return false;
}

async function main(): Promise<number> {
  if (!existsSync(join(ROOT, ".next/BUILD_ID"))) {
    console.error("no production build in .next: run `npm run build` first");
    return 2;
  }
  if (await waitFor(`${ORIGIN}/robots.txt`, 300)) {
    console.error(`port ${PORT} is already serving something; pass --port`);
    return 2;
  }
  const children: ChildProcess[] = [];
  const profile = mkdtempSync(join(tmpdir(), "landing-ink-"));
  const failures: string[] = [];
  const refused: string[] = [];
  try {
    const server = spawn(join(ROOT, "node_modules/.bin/next"), ["start", "-p", String(PORT)], { cwd: ROOT, stdio: "ignore" });
    children.push(server);
    if (!(await waitFor(`${ORIGIN}/robots.txt`, 60_000))) {
      console.error("next start did not come up");
      return 2;
    }
    const chrome = spawn(
      CHROME,
      [
        "--headless=new",
        `--remote-debugging-port=${DEBUG_PORT}`,
        `--user-data-dir=${profile}`,
        "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-background-networking",
        "--disable-component-update",
        "--disable-sync",
        "--disable-extensions",
        "--hide-scrollbars",
        "about:blank",
      ],
      { stdio: "ignore" },
    );
    children.push(chrome);
    let wsUrl: string | undefined;
    for (let i = 0; i < 80 && !wsUrl; i++) {
      try {
        wsUrl = ((await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/version`)).json()) as { webSocketDebuggerUrl?: string }).webSocketDebuggerUrl;
      } catch {
        await sleep(250);
      }
    }
    if (!wsUrl) {
      console.error("Chrome did not open its debugging port");
      return 2;
    }
    const ws = new WebSocket(wsUrl);
    await new Promise((res, rej) => {
      ws.onopen = res;
      ws.onerror = rej;
    });
    const cdp = new Cdp(ws);

    const { targetId } = (await cdp.send("Target.createTarget", { url: "about:blank" })) as { targetId: string };
    const { sessionId } = (await cdp.send("Target.attachToTarget", { targetId, flatten: true })) as { sessionId: string };
    const s = (method: string, params: Json = {}) => cdp.send(method, params, sessionId);
    route(cdp, sessionId, refused);
    // The kill switch is on before the page asks for anything.
    await s("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
    await s("Page.enable");
    await s("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await s("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await s("Page.addScriptToEvaluateOnNewDocument", { source: RECORDER });
    const loaded = new Promise<void>((res) => cdp.on((m) => m.method === "Page.loadEventFired" && m.sessionId === sessionId && res()));
    await s("Page.navigate", { url: `${ORIGIN}/` });
    await loaded;
    const js = async <T>(expression: string): Promise<T> => {
      const r = (await s("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })) as { result: { value: T }; exceptionDetails?: Json };
      if (r.exceptionDetails) throw new Error(`page threw: ${JSON.stringify(r.exceptionDetails).slice(0, 300)}`);
      return r.result.value;
    };
    await js("document.fonts.ready.then(() => new Promise((r) => setTimeout(r, 1500)))");

    type Piece = { id: string; text: string; top: number };
    const pieces = await js<Piece[]>(`[...document.querySelectorAll("body *")]
      .filter((el) => getComputedStyle(el).contentVisibility === "auto")
      .map((el) => {
        if (!el.dataset.inkId) el.dataset.inkId = String(document.querySelectorAll("[data-ink-id]").length);
        return { id: el.dataset.inkId, text: (el.textContent || "").trim().slice(0, 40), top: Math.round(el.getBoundingClientRect().top + scrollY) };
      })`);
    if (!pieces.length) failures.push("nothing on / has content-visibility: auto — the deferral is gone");
    console.log(`/ at 390×844: ${pieces.length} deferred piece(s)`);

    for (const p of pieces) {
      const name = `"${p.text}" (${p.top} px down)`;
      type State = { id: string; skipped: boolean; t: number; y: number };
      const before = (await js<State[]>("window.__cv")).filter((e) => e.id === p.id);
      if (!before.length) failures.push(`${name}: Chrome never reported it skipped — it was drawn with the first screen`);
      else if (before.some((e) => !e.skipped)) failures.push(`${name}: drawn before it was scrolled to (at ${before.find((e) => !e.skipped)!.t} ms)`);
      else if (!before[before.length - 1].skipped) failures.push(`${name}: not skipped before its trigger`);

      await js(`(() => { const el = document.querySelector('[data-ink-id="${p.id}"]'); el.scrollIntoView({ block: "center" }); })()`);
      await js("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 400))))");
      const after = (await js<State[]>("window.__cv")).filter((e) => e.id === p.id);
      if (!after.length || after[after.length - 1].skipped) failures.push(`${name}: still skipped once scrolled to the middle of the screen`);

      const box = await js<{ x: number; y: number; width: number; height: number }>(`(() => {
        const r = document.querySelector('[data-ink-id="${p.id}"]').getBoundingClientRect();
        // The clip is in document coordinates, not the viewport's.
        return { x: Math.max(0, r.left + scrollX - 8), y: Math.max(0, r.top + scrollY - 8), width: r.width + 16, height: r.height + 16 };
      })()`);
      const shot = async () =>
        ((await s("Page.captureScreenshot", { format: "png", clip: { ...box, scale: 1 } })) as { data: string }).data;
      const setStyle = (prop: string, value: string) =>
        js(`(() => { document.querySelector('[data-ink-id="${p.id}"]').style.${prop} = "${value}"; return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); })()`);

      const drawn = await shot();
      const orig = await js<string>(`document.querySelector('[data-ink-id="${p.id}"]').style.visibility`);
      await setStyle("visibility", "hidden");
      const hidden = await shot();
      await setStyle("visibility", orig);
      await setStyle("contentVisibility", "visible");
      const uncontained = await shot();
      await setStyle("contentVisibility", "auto");

      if (drawn === hidden) failures.push(`${name}: scrolled to, its box holds no ink — it is still blank`);
      if (drawn !== uncontained) failures.push(`${name}: its ink differs from the same box without containment — glyphs are clipped to the padding box`);
      if (failures.length === 0) console.log(`  ok ${name}: skipped until scrolled to, then drawn whole`);
    }
    ws.close();
  } finally {
    for (const c of children.reverse()) c.kill("SIGTERM");
    await sleep(500);
    for (const c of children) if (c.exitCode === null) c.kill("SIGKILL");
    rmSync(profile, { recursive: true, force: true });
  }
  const offMachine = refused.filter((r) => r.startsWith("off-machine"));
  if (offMachine.length) console.log(`refused ${offMachine.length} off-machine request(s), as intended`);
  for (const f of failures) console.error(`FAIL ${f}`);
  return failures.length ? 1 : 0;
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e);
    process.exit(2);
  },
);
