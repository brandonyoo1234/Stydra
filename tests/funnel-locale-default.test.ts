/**
 * Every funnel event carries the reader's language, whether or not the screen
 * that fired it remembered to pass one.
 *
 * Before this, `locale` reached a row only where a call site handed it over,
 * and eight events never did: every `upgrade_shown`, `initiate_checkout`,
 * `checkout_intent`, `first_pack`, `first_study`, `return_visit`, `claim_lost`
 * and `share_created` row had a null language. A signed-in row could be joined
 * to `profiles.language`; a stranger's could not, so "how often does a Korean
 * visitor reach the price" had no denominator.
 *
 * `trackFunnel` now fills it from the document, which has known the answer
 * since before first paint: lib/i18n/pre-hydration.ts writes `data-lang` (the
 * reader's language) and `lang` (the language of the words on this page) in the
 * head, and app/language-provider.tsx keeps both equal to a language switched
 * in the client. The reader's language is the one sent, because that is what
 * every call site that does pass `locale` already means by it.
 */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { CONSENT_COOKIE, pageLocale, trackFunnel } from "../lib/funnel";
import { LOCALES } from "../lib/i18n/config";
import { src } from "./source-scan";
import { withoutComments } from "./strip-comments";

let sent: string[];
let attributes: Record<string, string>;
let lang: string;

beforeEach(() => {
  sent = [];
  attributes = {};
  lang = "";
  const map = new Map<string, string>();
  const store = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
  const g = globalThis as Record<string, unknown>;
  g.localStorage = store;
  g.document = {
    cookie: `${CONSENT_COOKIE}=granted`,
    documentElement: {
      get lang() { return lang; },
      getAttribute: (name: string) => (name === "lang" ? lang || null : attributes[name] ?? null),
    },
  };
  g.window = { location: { pathname: "/dashboard", search: "", href: "https://x/dashboard", protocol: "https:" }, localStorage: store };
  Object.defineProperty(g, "navigator", { configurable: true, value: {
    sendBeacon: (_url: string, blob: Blob) => {
      sent.push((blob as unknown as { __body?: string }).__body ?? "");
      return true;
    },
  } });
  const RealBlob = globalThis.Blob;
  g.Blob = class extends RealBlob {
    __body: string;
    constructor(parts: BlobPart[], options?: BlobPropertyBag) {
      super(parts, options);
      this.__body = String(parts[0]);
    }
  };
});

function only(): Record<string, unknown> {
  assert.equal(sent.length, 1, "exactly one beacon was expected");
  return JSON.parse(sent[0]) as Record<string, unknown>;
}

test("a price impression nobody labelled with a language carries the page's", () => {
  lang = "ko";
  trackFunnel("upgrade_shown", { refusalCode: "wall" });
  const body = only();
  assert.equal(body.event, "upgrade_shown");
  assert.equal(body.refusal_code, "wall");
  assert.equal(body.locale, "ko", "a Korean reader's price impression went out with no language");
});

test("every language the app ships is one the default can send", () => {
  for (const locale of LOCALES) {
    sent = [];
    lang = locale;
    trackFunnel("first_study");
    assert.equal(only().locale, locale);
  }
});

test("a language the call site passes wins over the document's", () => {
  lang = "ko";
  attributes["data-lang"] = "ko";
  trackFunnel("upgrade_shown", { refusalCode: "wall", locale: "si" });
  assert.equal(only().locale, "si");
});

test("a document that names no language we ship sends none", () => {
  for (const said of ["xx", "", "en-US", "KO", "constructor", "__proto__"]) {
    sent = [];
    lang = said;
    trackFunnel("upgrade_shown", { refusalCode: "wall" });
    assert.equal("locale" in only(), false, `lang="${said}" was sent as a language`);
  }
});

test("on a page whose words are in a fixed language, the reader's own is the one recorded", () => {
  // /privacy is English for everyone and /es is Spanish for everyone, so on
  // those `lang` describes the page and `data-lang` the reader. The column is
  // the reader's on every row a call site fills, and joins to profiles.language.
  lang = "en";
  attributes["data-lang"] = "ko";
  trackFunnel("checkout_intent", { refusalCode: "pricing_page" });
  assert.equal(only().locale, "ko");

  // And a `data-lang` that is not a language we ship falls back to `lang`.
  sent = [];
  attributes["data-lang"] = "tlh";
  lang = "ja";
  trackFunnel("checkout_intent", { refusalCode: "pricing_page" });
  assert.equal(only().locale, "ja");
});

test("a document with no root element, and no document at all, are both no language", () => {
  // The first is what every other test's stub looks like, and what a detached
  // or half-built document looks like; neither may cost the event.
  (globalThis as Record<string, unknown>).document = { cookie: `${CONSENT_COOKIE}=granted` };
  assert.equal(pageLocale(), undefined);
  trackFunnel("first_pack");
  assert.equal("locale" in only(), false);

  delete (globalThis as Record<string, unknown>).document;
  assert.equal(pageLocale(), undefined);
});

test("the document is kept in step with a language switched in the client", () => {
  // What makes the read above trustworthy. If the provider stops writing these
  // two attributes when `locale` changes, the default goes stale for the rest
  // of the visit and this is the only place that would say so.
  const provider = withoutComments(src("app/language-provider.tsx"));
  const effect = provider.match(/useEffect\(\(\) => \{[^}]*?setAttribute\("lang"[\s\S]*?\}, \[([^\]]*)\]\)/);
  assert.ok(effect, "language-provider.tsx no longer sets <html lang> in an effect");
  assert.match(effect[0], /setAttribute\("lang", pageLanguage\(pathname, locale\)\)/);
  assert.match(effect[0], /setAttribute\("data-lang", locale\)/);
  assert.match(effect[1], /\blocale\b/, "the effect no longer re-runs when the language changes");
  assert.match(effect[1], /\bpathname\b/, "the effect no longer re-runs on a navigation");
});
