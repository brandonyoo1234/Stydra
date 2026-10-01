/**
 * An invitation is in the reader's stored language at first paint, and a join
 * the server refused for want of a session is finished when the reader returns.
 *
 * A. /invite/[token] is rendered per request, in English, for nobody in
 *    particular. On Slow 4G a classmate with Sinhala stored read "You've been
 *    invited to study" and "Create a free account" from first paint, about
 *    1.9 s, until their dictionary arrived at about 9.5 s, and then every label
 *    changed under them. lib/i18n/first-paint-script.ts now builds a table for
 *    the invitation and app/invite/[token]/layout.tsx inlines /auth's script
 *    with it. This pins what a type check cannot see:
 *
 *    - Every translated word in the server's HTML is marked, for a live
 *      invitation, an unnamed pack, a pack with no sample, and both dead
 *      links; and the marked keys are exactly INVITE_FIRST_PAINT_KEYS. One
 *      render has no provider, so `t()` answers with its key and an unmarked
 *      word shows up as a key left in the markup.
 *    - Every locale has every one of those words, with this invitation's
 *      numbers in them. A sentence whose number is unknown is left English: a
 *      raw `{count}` is never written.
 *    - The script, run against the page's own markup, leaves exactly what
 *      `translate` — the page's `t()` — says in that language, so React's
 *      render after hydration changes nothing on screen.
 *    - English and unknown languages are untouched, a dictionary that never
 *      arrives gets the English back, and the script is ES5.
 *    - The layout puts the script after the page, outside the shell.
 *    - /auth's script holds none of the invitation's words.
 *
 * B. A reader whose browser holds a session the server refuses got a 401 from
 *    the join, was sent to `/auth?redirect=/invite/T` with no intent, and came
 *    back to press "Join pack" again — the automatic join had already claimed
 *    the pack in sessionStorage. The 401 now carries the intent and gives the
 *    claim back first.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { parse } from "acorn";
import { createElement, type ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { withoutComments } from "./strip-comments";
import {
  AUTH_FIRST_PAINT_KEYS,
  INVITE_FIRST_PAINT_KEYS,
  authFirstPaintScript,
  authFirstPaintTable,
  inviteFirstPaintRow,
  inviteFirstPaintScript,
  inviteFirstPaintTable,
} from "../lib/i18n/first-paint-script";
import { FP_GLOBAL, FP_TEXT_ATTR } from "../lib/i18n/first-paint";
import { DEFAULT_LOCALE, LOCALES, loadDictionary, translate, type Locale } from "../lib/i18n";
import { type InviteInitial } from "../app/invite/[token]/first-paint";
import { inviteCounts } from "../app/invite/[token]/invite-counts";
import { claimAutoJoin, releaseAutoJoin, withJoinIntent } from "../app/invite/[token]/join-intent";
import { signInHref } from "../lib/safe-path";

const ROOT = join(import.meta.dirname, "..");
const raw = (file: string) => readFileSync(join(ROOT, file), "utf8");
const VIEW = withoutComments(raw("app/invite/[token]/InviteView.tsx"));
const LAYOUT = withoutComments(raw("app/invite/[token]/layout.tsx"));

const CARDS = [
  { question: "What is a cell?", answer: "The basic unit of life." },
  { question: "What does a ribosome do?", answer: "It builds proteins." },
  { question: "Where is DNA kept?", answer: "In the nucleus." },
];

type Ok = Extract<InviteInitial, { status: "ok" }>;

/** Every screen the server can send words on. */
const CASES: Record<string, InviteInitial> = {
  live: { status: "ok", title: "Cell biology basics", cardCount: 12, previewCards: CARDS } as Ok,
  untitled: { status: "ok", title: "  ", cardCount: 1234, previewCards: CARDS } as Ok,
  // The sample is the whole pack: nothing is left behind it to count.
  whole: { status: "ok", title: "Three cards", cardCount: 3, previewCards: CARDS } as Ok,
  // One card, so the singular form of each counted sentence is on screen.
  one: { status: "ok", title: "One card", cardCount: 2, previewCards: CARDS.slice(0, 1) } as Ok,
  // No sample: a title, a count and the doors.
  bare: { status: "ok", title: "No sample", cardCount: 7, previewCards: [] } as Ok,
  invalid: { status: "refused", httpStatus: 404 },
  expired: { status: "refused", httpStatus: 410 },
};

const countsOf = (initial: InviteInitial) => (initial.status === "ok" ? inviteCounts(initial).byKey : {});

/**
 * The screen's HTML, as the server renders it for a reader it knows nothing
 * about. `english` wraps it in the real provider, which renders in English on
 * the server: that is the production HTML. Without it the default context's
 * `t()` answers with the key, which is how an unmarked word shows.
 */
async function render(initial: InviteInitial, english: boolean): Promise<string> {
  delete process.env.NEXT_PUBLIC_SUPABASE_URL;
  delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  (globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage = AsyncLocalStorage;
  const { workAsyncStorage } = await import("next/dist/server/app-render/work-async-storage.external");
  const { workUnitAsyncStorage } = await import("next/dist/server/app-render/work-unit-async-storage.external");
  const { AppRouterContext } = await import("next/dist/shared/lib/app-router-context.shared-runtime");
  const View = (await import("../app/invite/[token]/InviteView")).default as ComponentType<{ token: string; initial: InviteInitial }>;
  const { LanguageProvider } = await import("../app/language-provider");
  const page = createElement(View, { token: "tok", initial });
  const router = { push() {}, replace() {}, prefetch() {}, back() {}, forward() {}, refresh() {} };
  return workAsyncStorage.run({ route: "/invite/[token]", forceStatic: false } as never, () =>
    workUnitAsyncStorage.run({ type: "prerender-legacy" } as never, () =>
      renderToString(createElement(AppRouterContext.Provider, { value: router as never }, english ? createElement(LanguageProvider, null, page) : page)),
    ),
  );
}

const decode = (s: string) =>
  s.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** Just enough of an element for the script: attributes, text, children. */
class El {
  tagName: string;
  attrs: Record<string, string>;
  children: El[] = [];
  text = "";
  constructor(tag: string, attrs: Record<string, string>) {
    this.tagName = tag.toUpperCase();
    this.attrs = attrs;
  }
  getAttribute(name: string) {
    return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
  }
  setAttribute(name: string, value: string) {
    this.attrs[name] = String(value);
  }
  removeAttribute(name: string) {
    delete this.attrs[name];
  }
  get textContent(): string {
    return this.children.length ? this.children.map((c) => c.textContent).join("") : this.text;
  }
  set textContent(v: string) {
    this.children = [];
    this.text = String(v);
  }
}

const VOID = new Set(["input", "br", "img", "meta", "link", "hr", "path", "source", "circle", "rect", "line", "polyline"]);

/** The markup as a flat list of elements, in document order. */
function elements(markup: string): El[] {
  const clean = markup
    .replace(/<script[\s\S]*?<\/script>/g, "")
    .replace(/<style[\s\S]*?<\/style>/g, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  const all: El[] = [];
  const stack: El[] = [];
  for (const m of clean.matchAll(/<(\/?)([a-zA-Z][\w-]*)([^>]*?)(\/?)>|([^<]+)/g)) {
    if (m[5] !== undefined) {
      const top = stack[stack.length - 1];
      if (top) {
        if (top.children.length) top.children.push(Object.assign(new El("#text", {}), { text: decode(m[5]) }));
        else top.text += decode(m[5]);
      }
      continue;
    }
    const [, close, tag, rest, selfClose] = m;
    if (close) {
      stack.pop();
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of rest.matchAll(/([\w-:]+)(?:="([^"]*)")?/g)) attrs[a[1]] = decode(a[2] ?? "");
    const el = new El(tag, attrs);
    const parent = stack[stack.length - 1];
    if (parent) {
      if (parent.text && !parent.children.length) {
        parent.children.push(Object.assign(new El("#text", {}), { text: parent.text }));
        parent.text = "";
      }
      parent.children.push(el);
    }
    all.push(el);
    if (!selfClose && !VOID.has(tag)) stack.push(el);
  }
  return all;
}

function fakeDocument(els: El[], lang: string | null) {
  const root = new El("html", lang === null ? {} : { "data-lang": lang });
  return {
    documentElement: root,
    querySelectorAll(selector: string) {
      const m = /^\[([\w-]+)\]$/.exec(selector);
      assert.ok(m, `the script asked for ${selector}, which this stub does not answer`);
      return els.filter((e) => e.getAttribute(m[1]) !== null);
    },
  };
}

type Settle = { settle(locale: string): void };

const htmlOf = new Map<string, Promise<string>>();
/** One render per screen and kind, in order: the page module reads env once. */
let chain: Promise<unknown> = Promise.resolve();
function html(name: string, english: boolean): Promise<string> {
  const id = `${name}:${english}`;
  let got = htmlOf.get(id);
  if (!got) {
    got = chain.then(() => render(CASES[name], english));
    chain = got.catch(() => {});
    htmlOf.set(id, got);
  }
  return got;
}

/** The layout's script for this screen, run for a reader whose stored language is `lang`. */
async function run(name: string, lang: string | null, window: Record<string, unknown> = {}): Promise<El[]> {
  const els = elements(await html(name, true));
  const script = inviteFirstPaintScript(await inviteFirstPaintTable(countsOf(CASES[name])));
  vm.runInNewContext(script, { document: fakeDocument(els, lang), window: Object.assign(window, { addEventListener() {} }) });
  return els;
}

const marked = (els: El[]) => els.filter((e) => e.getAttribute(FP_TEXT_ATTR) !== null);
const COUNTED = new Set(["invite.meta", "invite.previewCount", "invite.previewMore"]);

/** What the page's own `t()` shows for a marked key on this screen, in `locale`. */
function word(name: string, locale: Locale, key: string): string {
  if (!COUNTED.has(key)) return translate(locale, key);
  const count = countsOf(CASES[name])[key];
  assert.equal(typeof count, "number", `${name} shows ${key} with no number for it`);
  return translate(locale, key, { count: count as number });
}

const shown = (els: El[]) => els.map((e) => [e.tagName, e.textContent]);

/* ── A. the reader's language at first paint ──────────────────────────── */

test("every translated word in the invitation's server HTML is marked, and the table has exactly those keys", async () => {
  const isKey = (s: string) => /^(auth|common|invite|upload|pack|nav|growth)\.[\w.]+$/.test(s.trim());
  const keys = new Set<string>();
  for (const name of Object.keys(CASES)) {
    const unmarked: string[] = [];
    for (const e of elements(await html(name, false))) {
      const k = e.getAttribute(FP_TEXT_ATTR);
      if (k) {
        keys.add(k);
        assert.equal(e.children.length, 0, `${name}: ${k} is marked on an element holding more than its word`);
        // The mark names the key the element shows, so the script writes the
        // word that was there, in the reader's language.
        assert.equal(e.text.trim(), k, `${name}: a mark names another key than its element shows`);
        continue;
      }
      if (isKey(e.text)) unmarked.push(e.text.trim());
      for (const c of e.children) if (c.tagName === "#TEXT" && isKey(c.text)) unmarked.push(c.text.trim());
    }
    assert.deepEqual(unmarked, [], `${name}: words the first-paint script cannot reach`);
  }
  assert.deepEqual([...keys].sort(), [...INVITE_FIRST_PAINT_KEYS].sort());
});

test("the English HTML is the English it always was, under the marks", async () => {
  for (const name of Object.keys(CASES)) {
    const els = marked(elements(await html(name, true)));
    assert.ok(els.length >= 4, `${name} marks ${els.length} words`);
    for (const e of els) assert.equal(e.textContent.trim(), word(name, DEFAULT_LOCALE, e.getAttribute(FP_TEXT_ATTR)!), name);
  }
  const live = elements(await html("live", true));
  // The pack's own name is the owner's, and is not ours to rewrite.
  const h1 = live.find((e) => e.tagName === "H1")!;
  assert.equal(h1.textContent, "Cell biology basics");
  assert.equal(h1.getAttribute(FP_TEXT_ATTR), null, "a pack's own name is marked for rewriting");
  const untitled = elements(await html("untitled", true)).find((e) => e.tagName === "H1")!;
  assert.equal(untitled.getAttribute(FP_TEXT_ATTR), "upload.untitledPack");
});

test("every locale has every word an invitation shows, filled with its numbers", async () => {
  const full = { "invite.meta": 12, "invite.previewCount": 3, "invite.previewMore": 9 };
  const t = await inviteFirstPaintTable(full);
  assert.deepEqual(Object.keys(t).sort(), LOCALES.filter((l) => l !== DEFAULT_LOCALE).sort());
  for (const [locale, row] of Object.entries(t)) {
    assert.equal(row.length, INVITE_FIRST_PAINT_KEYS.length);
    row.forEach((v, i) => {
      assert.equal(typeof v, "string", `${locale} ${INVITE_FIRST_PAINT_KEYS[i]} would stay English`);
      assert.doesNotMatch(v as string, /\{\w+\}/, `${locale} ${INVITE_FIRST_PAINT_KEYS[i]} prints a raw placeholder`);
    });
    // The reader's words, not English handed back by `translate`'s fallback.
    const same = row.filter((v, i) => v === translate(DEFAULT_LOCALE, INVITE_FIRST_PAINT_KEYS[i], { count: full[INVITE_FIRST_PAINT_KEYS[i] as keyof typeof full] ?? 0 }));
    assert.ok(same.length <= 2, `${locale}: ${same.length} of its words are the English ones`);
  }
});

test("a counted sentence with no number is left in English, never written with a raw {count}", async () => {
  await Promise.all(LOCALES.map((l) => loadDictionary(l)));
  for (const locale of LOCALES.filter((l) => l !== DEFAULT_LOCALE)) {
    const row = inviteFirstPaintRow(locale, {});
    INVITE_FIRST_PAINT_KEYS.forEach((key, i) => {
      if (COUNTED.has(key)) assert.equal(row[i], null, `${locale} ${key}`);
      else assert.equal(typeof row[i], "string", `${locale} ${key}`);
    });
    // Zero is a number: "0" is filled in, not treated as missing.
    const zero = inviteFirstPaintRow(locale, { "invite.meta": 0 });
    assert.equal(zero[INVITE_FIRST_PAINT_KEYS.indexOf("invite.meta")], translate(locale, "invite.meta", { count: 0 }));
  }
});

test("the script leaves each locale's words exactly as the page's own t() says them", async () => {
  await Promise.all(LOCALES.map((l) => loadDictionary(l)));
  for (const name of Object.keys(CASES)) {
    const english = shown(elements(await html(name, true)));
    for (const locale of LOCALES) {
      const els = await run(name, locale);
      for (const e of marked(els)) {
        assert.equal(e.textContent, word(name, locale, e.getAttribute(FP_TEXT_ATTR)!), `${name} ${locale}`);
        assert.doesNotMatch(e.textContent, /\{\w+\}/, `${name} ${locale}`);
      }
      if (locale === DEFAULT_LOCALE) assert.deepEqual(shown(els), english, `${name}: English was rewritten`);
      else assert.notDeepEqual(shown(els), english, `${name} ${locale}: nothing was written`);
    }
  }
  // The numbers are the reader's digits and the reader's plural form.
  const one = marked(await run("one", "es")).find((e) => e.getAttribute(FP_TEXT_ATTR) === "invite.previewCount")!;
  assert.equal(one.textContent, translate("es", "invite.previewCount", { count: 1 }));
  const big = marked(await run("untitled", "de")).find((e) => e.getAttribute(FP_TEXT_ATTR) === "invite.meta")!;
  assert.match(big.textContent, /1\.234/, "a German reader's count is not in German digits grouping");
});

test("what only the pack's owner wrote is never rewritten", async () => {
  for (const locale of ["si", "ko", "hi"]) {
    const text = (await run("live", locale)).map((e) => e.textContent).join("\n");
    assert.match(text, /Cell biology basics/);
    for (const card of CARDS) {
      assert.ok(text.includes(card.question), `${locale}: a card's question was rewritten`);
      assert.ok(text.includes(card.answer), `${locale}: a card's answer was rewritten`);
    }
  }
});

test("a reader with no known language keeps the invitation as it was", async () => {
  for (const name of ["live", "expired"]) {
    const before = shown(elements(await html(name, true)));
    for (const lang of [null, "", "xx", "__proto__", "constructor", DEFAULT_LOCALE]) {
      assert.deepEqual(shown(await run(name, lang)), before, `${name} data-lang=${lang}`);
    }
  }
});

test("a reader whose dictionary never arrives gets the invitation back in English, and one whose does keeps their words", async () => {
  const english = shown(elements(await html("live", true)));
  for (const lang of LOCALES.filter((l) => l !== DEFAULT_LOCALE)) {
    const window: Record<string, unknown> = {};
    const els = await run("live", lang, window);
    const written = shown(els);
    assert.notDeepEqual(written, english);
    (window[FP_GLOBAL] as Settle).settle(DEFAULT_LOCALE);
    assert.deepEqual(shown(els), english, `${lang}: words stayed after the page settled in English`);

    const kept: Record<string, unknown> = {};
    const again = await run("live", lang, kept);
    (kept[FP_GLOBAL] as Settle).settle(lang);
    assert.deepEqual(shown(again), written);
  }
  // The screen calls it, once the provider knows the page's language.
  assert.match(VIEW, /const \{ t, locale, ready \} = useI18n\(\);/);
  assert.match(VIEW, /useEffect\(\(\) => \{\s*if \(ready\) settleFirstPaint\(locale\);\s*\}, \[ready, locale\]\);/);
});

test("the invitation's script is ES5 and cannot end its own script element", async () => {
  const script = inviteFirstPaintScript(await inviteFirstPaintTable({ "invite.meta": 12, "invite.previewCount": 3, "invite.previewMore": 9 }));
  assert.doesNotThrow(() => parse(script, { ecmaVersion: 5 }));
  assert.doesNotMatch(script, /<\/|<!--/);
  const nasty = "</script><script>alert(1)</script><!-- " + String.fromCharCode(0x2028, 0x2029);
  const hostile = inviteFirstPaintScript({ si: INVITE_FIRST_PAINT_KEYS.map(() => nasty) });
  assert.doesNotMatch(hostile, new RegExp("</|<!--|[" + String.fromCharCode(0x2028, 0x2029) + "]"));
  assert.doesNotThrow(() => parse(hostile, { ecmaVersion: 5 }));
});

test("the layout sends the script after the page, outside the shell, and none for a read that failed", () => {
  // After `children`, so the words exist when it runs; in a Suspense boundary
  // of its own, so its bytes are not in the HTML's shell (app/auth/layout.tsx).
  assert.match(
    LAYOUT,
    /\{children\}\s*<Suspense fallback=\{null\}>\s*<style dangerouslySetInnerHTML=\{\{ __html: authFirstPaintStyle\(\) \}\} \/>\s*<script dangerouslySetInnerHTML=\{\{ __html: inviteFirstPaintScript\(table\) \}\} \/>\s*<\/Suspense>/,
  );
  // The numbers come from the page's own read and the page's own count.
  assert.match(LAYOUT, /const invite = await readInvite\(token\);/);
  assert.match(LAYOUT, /inviteFirstPaintTable\(invite\.status === "ok" \? inviteCounts\(invite\)\.byKey : \{\}\)/);
  assert.match(LAYOUT, /if \(invite\.status === "unavailable"\) return children;/);
  // And the screen counts with the same function.
  assert.match(VIEW, /const counts = invite \? inviteCounts\(invite\) : null;/);
  assert.match(VIEW, /const restCount = counts\?\.rest \?\? 0;/);
});

test("the sample's numbers are counted once, for the screen and the table", () => {
  assert.deepEqual(inviteCounts({ title: "T", cardCount: 12, previewCards: CARDS }), {
    preview: 3, rest: 9, untitled: false,
    byKey: { "invite.meta": 12, "invite.previewCount": 3, "invite.previewMore": 9 },
  });
  // Nothing behind the sample: no "and N more" sentence, so no number for one.
  assert.deepEqual(inviteCounts({ title: "T", cardCount: 3, previewCards: CARDS }).byKey, { "invite.meta": 3, "invite.previewCount": 3 });
  // A sample longer than the stored count never goes negative.
  assert.equal(inviteCounts({ title: "T", cardCount: 2, previewCards: CARDS }).rest, 0);
  // No sample, or a body from before the field existed: the count alone.
  assert.deepEqual(inviteCounts({ title: "T", cardCount: 5 }).byKey, { "invite.meta": 5 });
  assert.deepEqual(inviteCounts({ title: "T", cardCount: 5, previewCards: [] }).byKey, { "invite.meta": 5 });
  assert.equal(inviteCounts({ title: " \n", cardCount: 5 }).untitled, true);
  assert.equal(inviteCounts({ title: "x", cardCount: 5 }).untitled, false);
});

test("/auth's script carries none of the invitation's words", () => {
  const auth = authFirstPaintScript(authFirstPaintTable());
  const both = new Set<string>(AUTH_FIRST_PAINT_KEYS);
  for (const key of INVITE_FIRST_PAINT_KEYS) {
    if (both.has(key)) continue;
    assert.ok(!auth.includes(JSON.stringify(key)), `/auth's inline table grew ${key}`);
  }
  assert.ok(!auth.includes(translate("ko", "invite.invitedToStudy")));
});

/* ── B. a refused session keeps the join ──────────────────────────────── */

test("a join refused for want of a session comes back with the join intent", () => {
  const INVITE = "`/invite/${encodeURIComponent(token)}`";
  const branch = /if \(result\.status === 401\) \{([\s\S]*?)return;\s*\}/.exec(VIEW);
  assert.ok(branch, "the 401 branch of joinPack is no longer readable");
  assert.ok(branch[1].includes("router.push(signInHref(withJoinIntent(" + INVITE + ")));"), "the 401 drops the join the reader asked for");
  // An account exists, so /auth opens as "Welcome back", not as the signup form.
  assert.doesNotMatch(branch[1], /signupPath/);
  // What that address is: /auth, with a redirect that decodes to the invite and its intent.
  const href = signInHref(withJoinIntent("/invite/T"));
  assert.equal(new URL(href, "https://x.test").pathname, "/auth");
  assert.equal(new URL(href, "https://x.test").searchParams.get("redirect"), "/invite/T?join=1");
});

test("the claim an automatic join made is given back before the reader is sent to sign in", () => {
  const branch = /if \(result\.status === 401\) \{([\s\S]*?)return;\s*\}/.exec(VIEW);
  assert.ok(branch);
  const release = branch[1].indexOf('if (typeof invite.packId === "number") releaseAutoJoin(() => window.sessionStorage, invite.packId);');
  const push = branch[1].indexOf("router.push(");
  assert.ok(release >= 0, "the 401 leaves the claim, so the return cannot join");
  assert.ok(release < push, "the claim is released after the navigation has started");
  // Only there: any other failure keeps the claim and the button.
  assert.equal(VIEW.split("releaseAutoJoin(").length - 1, 1);
});

test("a released claim can be made again, once", () => {
  const data = new Map<string, string>();
  const store = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
  const storage = () => store;
  assert.equal(claimAutoJoin(storage, 4242), true);
  assert.equal(claimAutoJoin(storage, 4242), false, "Back would join again");
  // Another pack's release is not this one's.
  releaseAutoJoin(storage, 7);
  assert.equal(claimAutoJoin(storage, 4242), false);
  releaseAutoJoin(storage, 4242);
  assert.equal(data.size, 0, "the release left something behind");
  // The return from /auth claims it and joins; Back after that does not.
  assert.equal(claimAutoJoin(storage, 4242), true);
  assert.equal(claimAutoJoin(storage, 4242), false);
  // Storage that refuses is not a crash on the way to /auth.
  assert.doesNotThrow(() => releaseAutoJoin(() => { throw new Error("denied"); }, 4242));
  assert.doesNotThrow(() => releaseAutoJoin(() => ({ removeItem() { throw new Error("denied"); } }), 4242));
});
