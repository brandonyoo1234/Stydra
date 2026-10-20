/**
 * A signed-out reader in an app's browser gets the same one-tap way out as a
 * signed-in one.
 *
 * Only the `return` strip used to offer "Open in Safari / Open in Chrome",
 * because its press mints a sign-in token through /api/handoff. The strips a
 * signed-out reader sees — the panel on /try and the line under /auth's form —
 * offered Copy link and "use the ⋯ menu", on the two pages a webview's
 * visitor signs up from. A signed-out press needs no token: the address Copy
 * link already copies, handed to lib/handoff.ts's `escapeUrl`, is the way out.
 *
 * What this pins:
 *  - the press is drawn on a phone in every variant, not only `return`;
 *  - the signed-out handler asks no server and reads no session, and leaves
 *    for `escapeUrl(kind, href, ua)` with the copied, tokenless `href`;
 *  - the `return` strip's press is still the one that posts to /api/handoff;
 *  - /auth's HTML copy of the line holds the press's place on a phone, so
 *    Copy link does not move when React adds the press.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { block, guardsAt, src } from "./source-scan";
import { withoutComments } from "./strip-comments";
import { copyLinkFor } from "../lib/return-link";
import { escapeKind, escapeUrl } from "../lib/handoff";
import {
  ESCAPE_MARK,
  ESCAPE_RESERVE_ATTR,
  ESCAPE_RESERVE_CSS,
  ESCAPE_UA,
  HINT_CLEAR_ATTR,
  hintPrepaintScript,
} from "../lib/webview-prepaint";

const HINT = withoutComments(src("components/BrowserHint.tsx"));

const UA = {
  instagramAndroid:
    "Mozilla/5.0 (Linux; Android 14; SM-S911B Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.71 Mobile Safari/537.36 Instagram 337.0.0.35.102 Android (34/14; 480dpi; 1080x2340; samsung; SM-S911B; dm1q; qcom; en_US; 610231893)",
  tiktokAndroid:
    "Mozilla/5.0 (Linux; Android 14; Pixel 7 Build/UQ1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.71 Mobile Safari/537.36 trill_350102 BytedanceWebview/d8a21c6",
  instagramIOS:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 347.0.0.25.108 (iPhone15,3; iOS 17_6; en_US; en; scale=3.00; 1290x2796; 634108168)",
  tiktokIOS:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_35.1.0 JsSdk/2.0 NetType/WIFI Channel/App Store ByteLocale/en Region/US",
  facebookIOS:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/476.0.0.36.109;FBBV/650000000;FBDV/iPhone15,3;FBMD/iPhone;FBSN/iOS;FBSV/17.6;FBSS/3;FBCR/;FBID/phone;FBLC/en_US;FBOP/5]",
  iPadFacebook:
    "Mozilla/5.0 (iPad; CPU OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/476.0.0.36.109;FBDV/iPad13,4;FBMD/iPad;FBSN/iPadOS]",
  desktop:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
};

/** The one expression `name` is declared as, lifted out of the component. */
function expr(name: string): string {
  const m = new RegExp(`const ${name} = ([^;]+);`).exec(HINT);
  assert.ok(m, `${name} is no longer a single expression in BrowserHint`);
  return m[1];
}

const positions = (needle: string) => {
  const out: number[] = [];
  for (let at = HINT.indexOf(needle); at >= 0; at = HINT.indexOf(needle, at + 1)) out.push(at);
  return out;
};

/** A function of the component, by name, as TypeScript source. */
function fn(name: string, async = false): string {
  const head = `${async ? "async " : ""}function ${name}()`;
  const at = HINT.indexOf(head);
  assert.ok(at > 0, `${name} moved or was renamed`);
  return `${head} ${block(HINT, HINT.indexOf("{", at))}`;
}

// ── The press is on every strip ────────────────────────────────────────────

test("a signed-out strip on a phone draws the press, and nothing else decides it", () => {
  const handsOff = new Function("returning", "kind", `return ${expr("handsOff")};`) as (r: boolean, k: string | null) => boolean;
  // The two strips a signed-out reader sees: /try's panel and /auth's line.
  assert.equal(handsOff(false, "android"), true, "a signed-out strip on Android has no Open in Chrome");
  assert.equal(handsOff(false, "ios"), true, "a signed-out strip on an iPhone has no Open in Safari");
  assert.equal(handsOff(true, "android"), true, "the signed-in strip lost its press");
  // Not a phone: there is no way out to offer, only the copy.
  assert.equal(handsOff(false, null), false);
  assert.equal(handsOff(true, null), false);

  // Both shapes' presses sit under `handsOff` and nothing about the variant.
  const presses = positions("data-handoff");
  assert.equal(presses.length, 2);
  for (const at of presses) {
    const guards = guardsAt(HINT, at).map((g) => g.replace(/\s+/g, " ").trim());
    assert.ok(guards.some((g) => /^handsOff &&/.test(g)), `the press is not under handsOff: ${JSON.stringify(guards)}`);
    assert.ok(!guards.some((g) => /\breturning\b|variant/.test(g)), `the press is drawn only for one variant: ${JSON.stringify(guards)}`);
  }
  // And both say where they go in the reader's words, from the keys the
  // signed-in press already used: no new strings.
  assert.match(HINT, /t\(android \? "growth\.handoff\.openChrome" : "growth\.handoff\.openSafari"\)/);
});

test("the signed-out press goes to openOutside, and the signed-in one still to handOff", () => {
  const press = expr("press");
  const pick = new Function("returning", "handOff", "openOutside", `return ${press};`) as
    (r: boolean, h: () => string, o: () => string) => () => unknown;
  let called = "";
  const handOff = () => { called = "handOff"; return "minted"; };
  const openOutside = () => { called = "openOutside"; return "left"; };
  pick(false, handOff, openOutside)();
  assert.equal(called, "openOutside", "a signed-out press asked for a sign-in token");
  pick(true, handOff, openOutside)();
  assert.equal(called, "handOff", "the signed-in press stopped carrying the account across");

  assert.equal(positions("onClick={press}").length, 2, "a press is wired to something other than `press`");
  assert.doesNotMatch(HINT, /onClick=\{\(\) => void handOff\(\)\}/, "a press calls handOff whatever the variant");
});

// ── What the signed-out press does ─────────────────────────────────────────

/** `openOutside`, compiled out of the source and pressed against stand-ins. */
function pressOutside(opts: { kind: "android" | "ios" | null; href: string; ua: string; appKeepsPage?: boolean }) {
  const states: string[] = [];
  const left: string[] = [];
  let cancelled = 0;
  const given: Record<string, unknown> = {
    kind: opts.kind,
    href: opts.href,
    navigator: { userAgent: opts.ua },
    cancelLeave: { current: () => void cancelled++ },
    setHandoff: (s: string) => void states.push(s),
    escapeUrl,
    leaveFor: (target: string, onStuck: () => void) => {
      left.push(target);
      if (opts.appKeepsPage) onStuck();
      return () => {};
    },
  };
  const names = Object.keys(given);
  const js = ts.transpileModule(`exports.make = (${names.join(", ")}) => (${fn("openOutside")});`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const exported: Record<string, unknown> = {};
  // Anything the handler reaches for beyond these names is a ReferenceError,
  // which fails the test: the session, the server and the clipboard included.
  new Function("exports", "module", js)(exported, { exports: exported });
  const run = (exported.make as (...v: unknown[]) => () => unknown)(...names.map((n) => given[n]));
  const returned = run();
  return { states, left, cancelled, returned };
}

test("the signed-out press asks no server and reads no session", () => {
  const body = fn("openOutside");
  for (const word of ["/api/handoff", "loadAuthHeaders", "fetchWithDeadline", "Authorization", "fetch(", "leaveSignal", "checkedHandoffUrl", "await"]) {
    assert.ok(!body.includes(word), `the signed-out press reaches for ${word}`);
  }
  // Synchronous: nothing to wait on, so no 'busy' and no Opening… to show.
  assert.doesNotMatch(body, /setHandoff\("busy"\)/);
  assert.equal(HINT.split("function openOutside(").length, 2);
});

test("it leaves for escapeUrl of the address Copy link copies, signup mode and language kept", () => {
  // /auth's line on a Sinhala advert's signup visit: the copied link is the
  // tokenless page itself, `?lang=` written in.
  const href = copyLinkFor("https://stydra.xyz/auth?mode=signup&lang=si", "si", false);
  assert.equal(href, "https://stydra.xyz/auth?mode=signup&lang=si");

  for (const ua of [UA.instagramAndroid, UA.tiktokAndroid]) {
    const out = pressOutside({ kind: "android", href, ua });
    assert.deepEqual(out.left, ["intent://stydra.xyz/auth?mode=signup&lang=si#Intent;scheme=https;package=com.android.chrome;end"]);
    assert.deepEqual(out.states, ["idle"], "the press showed something before the app had a chance to leave");
    assert.equal(out.cancelled, 1, "a second press left a first one's stuck timer running");
  }
  const ig = pressOutside({ kind: "ios", href, ua: UA.instagramIOS });
  assert.deepEqual(ig.left, [`instagram://extbrowser/?url=${encodeURIComponent(href)}`]);
  for (const ua of [UA.facebookIOS, UA.tiktokIOS]) {
    assert.deepEqual(pressOutside({ kind: "ios", href, ua }).left, ["x-safari-https://stydra.xyz/auth?mode=signup&lang=si"]);
  }
  // /try's panel keeps the advert's query too, as the copy does.
  const tryHref = copyLinkFor("https://stydra.xyz/try?utm_source=ig&lang=en", "en", false);
  assert.deepEqual(pressOutside({ kind: "android", href: tryHref, ua: UA.instagramAndroid }).left,
    [escapeUrl("android", tryHref, UA.instagramAndroid)]);
  assert.ok(!/[#&?]h=/.test(tryHref), "the copied link carries a token");
});

test("an app that keeps the page ends on the copy's sentence, and no phone means no press", () => {
  const href = "https://stydra.xyz/try?lang=en";
  const kept = pressOutside({ kind: "ios", href, ua: UA.facebookIOS, appKeepsPage: true });
  assert.deepEqual(kept.states, ["idle", "stuck"]);
  // The guard the button's own condition also holds: nothing leaves for a
  // desktop, or before the effect has written the address.
  assert.deepEqual(pressOutside({ kind: null, href, ua: UA.desktop }).left, []);
  assert.deepEqual(pressOutside({ kind: "android", href: "", ua: UA.instagramAndroid }).left, []);
});

test("the signed-in press is still the one that posts to /api/handoff", () => {
  const body = fn("handOff", true);
  assert.match(body, /await loadAuthHeaders\(\)/);
  assert.match(body, /fetchWithDeadline\("\/api\/handoff", \{\s*method: "POST"/);
  assert.match(body, /checkedHandoffUrl\(/);
  assert.match(body, /escapeUrl\(kind, urlWithLangParam\(link, locale\), navigator\.userAgent\)/);
  // And the address Copy link copies is decided as it was: the way back in
  // for the signed-in strip, the page itself for the others.
  assert.match(HINT, /setHref\(copyLinkFor\(window\.location\.href, locale, ownDismissal\)\);/);
});

// ── /auth's HTML copy holds the press's place ──────────────────────────────

test("the inline script's phones are escapeKind's phones", () => {
  for (const [name, ua] of Object.entries(UA)) {
    assert.equal(ESCAPE_UA.test(ua), escapeKind(ua) !== null, `${name}: the HTML and React disagree on whether a press comes`);
  }
  assert.ok(!ESCAPE_UA.global && !ESCAPE_UA.sticky, "a stateful pattern answers differently on its second test");
});

/** Run the hint script on a fake page; the <html> attributes it set. */
function marks(search: string, ua: string, stored: Record<string, string> = {}): Set<string> {
  const attrs = new Set<string>();
  const localStorage = { getItem: (key: string) => (key in stored ? stored[key] : null) };
  const document = { documentElement: { setAttribute: (name: string) => void attrs.add(name) } };
  new Function("location", "localStorage", "document", "URLSearchParams", "navigator", hintPrepaintScript())(
    { search }, localStorage, document, URLSearchParams, { userAgent: ua },
  );
  return attrs;
}

test("the script marks a phone on a visit it clears, and nothing else", () => {
  assert.deepEqual([...marks("?mode=signup&lang=si", UA.instagramAndroid)].sort(), [ESCAPE_MARK, HINT_CLEAR_ATTR].sort());
  assert.deepEqual([...marks("?mode=signup", UA.facebookIOS)].sort(), [ESCAPE_MARK, HINT_CLEAR_ATTR].sort());
  // Not a phone: the line is cleared, with no room held for a press.
  assert.deepEqual([...marks("?mode=signup", UA.desktop)], [HINT_CLEAR_ATTR]);
  // A visit the line is wrong for gets neither.
  assert.deepEqual([...marks("?mode=signup&redirect=/claim", UA.instagramAndroid)], []);
  assert.deepEqual([...marks("?mode=signup", UA.instagramAndroid, { "stydra-pending-pack": "{}" })], []);
});

test("the reserve shows only on a marked phone, at the width where the press is a line of its own", () => {
  const rules = [...ESCAPE_RESERVE_CSS.matchAll(/(@media [^{]+\{)?([^{}]+)\{display:([\w-]+)\}\}?/g)];
  assert.equal(rules.length, 2, ESCAPE_RESERVE_CSS);
  const [hide, show] = rules;
  assert.equal(hide[1], undefined);
  assert.equal(hide[2], `[${ESCAPE_RESERVE_ATTR}]`);
  assert.equal(hide[3], "none");
  // Tailwind's `sm:` is 40rem: below it the press is `w-full`, which is the
  // only width the HTML can hold for it.
  assert.equal(show[1], "@media (max-width:39.99rem){");
  assert.equal(show[2], `html[${ESCAPE_MARK}] [${ESCAPE_RESERVE_ATTR}]`);
  assert.equal(show[3], "inline-block", "the reserve is not laid out the way the press's inline button is");
});

test("the reserve is drawn only in the HTML's copy, as the press's box, beside the press", () => {
  const at = HINT.indexOf("[ESCAPE_RESERVE_ATTR]");
  assert.ok(at > 0, "BrowserHint no longer holds the press's place");
  assert.equal(HINT.split("[ESCAPE_RESERVE_ATTR]").length, 2);
  const guards = guardsAt(HINT, at).map((g) => g.replace(/\s+/g, " ").trim());
  assert.ok(guards.some((g) => /^early &&/.test(g)), `the reserve outlives the HTML's copy: ${JSON.stringify(guards)}`);

  // The press it stands for: the panel/line shape's, the second data-handoff.
  const press = positions("data-handoff")[1];
  const pressClass = /className="([^"]+)"/.exec(HINT.slice(press))?.[1] ?? "";
  const reserveClass = /className="([^"]+)"/.exec(HINT.slice(at))?.[1] ?? "";
  const phoneBox = (c: string) => c.split(/\s+/).filter((k) => !k.startsWith("sm:")).sort();
  assert.deepEqual(phoneBox(reserveClass).filter((k) => k !== "invisible"), phoneBox(pressClass),
    "the reserve's box differs from the press's on a phone, so Copy link moves when the press comes");
  assert.ok(reserveClass.split(/\s+/).includes("invisible"));
  // Right before Copy link, where the press goes, with no label for the
  // first-paint script to miss.
  const between = HINT.slice(press, HINT.indexOf("onClick={() => void copyLink()}", press));
  assert.ok(between.includes("[ESCAPE_RESERVE_ATTR]"), "the reserve is not between the press and Copy link");
  const reserve = HINT.slice(HINT.lastIndexOf("<span", at), HINT.indexOf("</span>", at));
  assert.doesNotMatch(reserve, /\bt\(/, "the reserve prints a word");
  assert.match(reserve, /aria-hidden/);
  assert.match(reserve, /__html: ESCAPE_RESERVE_CSS/);
});
