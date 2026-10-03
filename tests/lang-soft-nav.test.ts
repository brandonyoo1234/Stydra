/**
 * A language named by a link that loaded no new document.
 *
 * `?lang=si` had two readers, the script in the head and the provider's mount
 * effect, and both run once per document. Every button on a locale landing is
 * a `next/link` to `…?lang=si` (components/LocalizedLanding.tsx, `LangLink`),
 * and the provider is in the root layout, so a press replaced the page under
 * it and ran neither. Measured on a build of main, phone set to English,
 * nothing stored: /si → "අත්හදා බලන්න" → /try?lang=si with an English
 * headline, `data-lang="en"` and nothing in storage; /si → the signup button →
 * "Create your account". The same for /ko and /hi. A hard load of the same
 * address was Sinhala, which is why nobody saw it from the address bar.
 *
 * The fix has two parts and this file has two halves. What happens on a
 * press — store, fetch, show, and the three things it must not do — is
 * `followLinkLanguage`, run here against stand-ins. That something calls it on
 * a navigation is a fact about app/language-provider.tsx that only its source
 * can show without a browser, so the second half reads the source.
 *
 * The sync that may already be in flight when the press lands is run for real
 * in tests/shared-user-callers.test.ts, on the harness that file already has.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { followLinkLanguage, type LinkLanguageDoors } from "../lib/i18n/follow-link";
import type { Locale } from "../lib/i18n/config";
import { block, src } from "./source-scan";
import { withoutComments } from "./strip-comments";

/* ------------------------------------------------------------ the press */

type Chunk = { asked: Locale; land: (got?: Locale) => void };

/** The provider's side of a press, with every chunk held until the test lets it land. */
function app() {
  const a = {
    log: [] as string[],
    picked: false,
    followed: null as Locale | null,
    stored: null as Locale | null,
    shown: [] as Locale[],
    chunks: [] as Chunk[],
    doors: null as unknown as LinkLanguageDoors,
  };
  a.doors = {
    picked: () => a.picked,
    claim: (l) => { a.followed = l; a.log.push(`claim ${l}`); },
    latest: () => a.followed,
    store: (l) => { a.stored = l; a.log.push(`store ${l}`); },
    adopt: (l) => {
      a.log.push(`fetch ${l}`);
      return new Promise<Locale>((resolve) => {
        a.chunks.push({ asked: l, land: (got = l) => { a.log.push(`landed ${l}`); resolve(got); } });
      });
    },
    show: (l) => { a.shown.push(l); a.log.push(`show ${l}`); },
  };
  return a;
}

test("a pressed link's language is kept before its dictionary arrives and shown only after", async () => {
  const a = app();
  const done = followLinkLanguage("si", a.doors);
  // The chunk is still on the wire. A second press now — the signup button,
  // straight after the try one — has to find the language already kept.
  assert.equal(a.stored, "si", "a press made while the dictionary downloads lands in an app that kept nothing");
  assert.deepEqual(a.shown, [], "the page was turned before it had the words: a frame labelled Sinhala, worded English");
  a.chunks[0].land();
  await done;
  assert.deepEqual(a.shown, ["si"]);
  assert.deepEqual(a.log, ["claim si", "store si", "fetch si", "landed si", "show si"]);
});

test("a dictionary that never arrived is not announced, and the language is still kept for the next load", async () => {
  const a = app();
  const done = followLinkLanguage("si", a.doors);
  // What `adoptLocale` answers when the chunk 404s: the language in memory.
  a.chunks[0].land("en");
  await done;
  assert.deepEqual(a.shown, ["en"], "the page claims a language it has no words for");
  assert.equal(a.stored, "si", "the fallback was made permanent");
});

test("a reader who has picked a language is not moved by a link afterwards", async () => {
  // Back, after a pick, to an entry whose address still says `?lang=si`.
  const a = app();
  a.picked = true;
  const done = followLinkLanguage("si", a.doors);
  // Nothing should be on the wire. If something is, let it land, so that a
  // press which went ahead fails here instead of waiting for ever.
  a.chunks[0]?.land();
  await done;
  assert.deepEqual(a.log, [], "a navigation undid the reader's own choice");
});

test("a pick made while a link's dictionary downloads is the one that stands", async () => {
  const a = app();
  const done = followLinkLanguage("si", a.doors);
  a.picked = true;
  a.chunks[0].land();
  await done;
  assert.deepEqual(a.shown, [], "the link's language landed on top of the pick");
});

test("of two links pressed in a row, a slower dictionary for the first does not land on the second", async () => {
  const a = app();
  const first = followLinkLanguage("si", a.doors);
  const second = followLinkLanguage("ko", a.doors);
  a.chunks[1].land();
  await second;
  a.chunks[0].land();
  await first;
  assert.deepEqual(a.shown, ["ko"]);
  assert.equal(a.stored, "ko");
});

/* ------------------------------------------------------------ the wiring */

const PROVIDER = withoutComments(src("app/language-provider.tsx"));

/** `function HtmlLanguage() { … }`, braces balanced. */
function htmlLanguage(): string {
  const at = PROVIDER.indexOf("function HtmlLanguage()");
  assert.ok(at > 0, "HtmlLanguage moved or was renamed; these guards now check nothing");
  return block(PROVIDER, PROVIDER.indexOf("{", at));
}

/** Each `useEffect(() => { … }, [deps])` in `body`, as its block and its dependency list. */
function effects(body: string): { code: string; deps: string }[] {
  const found: { code: string; deps: string }[] = [];
  for (let at = body.indexOf("useEffect(() => {"); at >= 0; at = body.indexOf("useEffect(() => {", at + 1)) {
    const code = block(body, body.indexOf("{", at));
    const after = body.slice(body.indexOf("{", at) + code.length);
    const deps = /^\s*,\s*\[([^\]]*)\]/.exec(after);
    assert.ok(deps, "an effect with no dependency list runs on every render");
    found.push({ code, deps: deps[1] });
  }
  return found;
}

/** The effect that reads the address, out of HtmlLanguage. */
function navigationRead() {
  const reads = effects(htmlLanguage()).filter((e) => /localeFromSearch\(/.test(e.code));
  assert.equal(reads.length, 1,
    "a client-side navigation to a `?lang=` link reads nothing: the address is only read once per document");
  return reads[0];
}

test("a client-side navigation reads the language the address names", () => {
  const { code, deps } = navigationRead();
  assert.match(code, /localeFromSearch\(window\.location\.search\)/,
    "the navigation reads something other than the address the reader is now at");
  assert.match(deps, /\bpathname\b/,
    "the read is not keyed on the route, so it runs at mount and never on a navigation");
  assert.match(code, /if \(asked\) followLink\(asked\);/,
    "the language is read on a navigation and then nothing is done with it");
});

test("the navigation's read waits for the first language to settle", () => {
  // Before `ready` the mount effect is still deciding, from the same address.
  // Following a link then would race it for the one piece of state.
  const { code, deps } = navigationRead();
  assert.match(code, /^\{\s*if \(!ready\) return;/, "the read runs before the mount effect has settled a language");
  assert.match(deps, /\bready\b/, "a link the page was opened on a moment early is never read once the page is ready");
});

test("the navigation's read does not re-run when the language changes", () => {
  // If it did, picking English on /try?lang=si with an address that could not
  // be rewritten would ask for Sinhala again the moment English was shown.
  const { deps } = navigationRead();
  assert.doesNotMatch(deps, /\blocale\b/);
});

test("what the navigation calls is the link's path, not the picker's", () => {
  const body = htmlLanguage();
  assert.match(body, /const followLink = useContext\(LinkLanguageContext\);/);
  assert.doesNotMatch(body, /setLocale\b/,
    "a followed link is recorded as the reader's own pick: saved to their profile, and `?lang=` stripped from the URL");

  const at = PROVIDER.indexOf("const followLink = useCallback(");
  assert.ok(at > 0, "the provider's followLink moved or was renamed; this guard now checks nothing");
  const follow = block(PROVIDER, PROVIDER.indexOf("{", at));
  assert.match(follow, /followLinkLanguage\(asked, \{/);
  // The three things the mount path leaves alone and the picker does not.
  assert.doesNotMatch(follow, /picked\.current\s*=/, "following a link claims the reader picked");
  assert.doesNotMatch(follow, /saveProfile|loadSupabase|sharedGetUser/, "following a link writes to the account");
  assert.doesNotMatch(follow, /replaceState|urlWithoutLangParam/, "following a link rewrites the address");
  // And the doors are the real ones.
  assert.match(follow, /picked: \(\) => picked\.current/);
  assert.match(follow, /localStorage\.setItem\(STORAGE_KEY, l\)/);
  assert.match(follow, /adopt: adoptLocale,/, "the page is turned without asking whether a dictionary arrived");
  assert.match(follow, /show: setLocaleState,/);
  assert.match(follow, /latest: \(\) => followed\.current/);

  assert.match(PROVIDER, /<LinkLanguageContext\.Provider value=\{followLink\}>\s*<SignInContext\.Provider value=\{signedInSince\}>\s*<HtmlLanguage \/>/,
    "HtmlLanguage is handed the context's default, which does nothing");
});

test("the provider itself still does not subscribe to the route", () => {
  // `usePathname()` in the provider would re-render every consumer of the
  // language context on every navigation. One call, and it is HtmlLanguage's.
  assert.equal(PROVIDER.split("usePathname()").length - 1, 1);
  assert.match(htmlLanguage(), /usePathname\(\)/);
  assert.doesNotMatch(PROVIDER, /useSearchParams/,
    "useSearchParams in the root layout takes every static page out of prerendering");
});

test("every write the profile sync has left to make asks whether a link was followed", () => {
  const from = PROVIDER.indexOf("if (asked || picked.current) return;");
  const to = PROVIDER.indexOf("const setLocale");
  assert.ok(from > 0 && to > from, "the mount effect's profile sync moved; this guard now checks nothing");
  const sync = PROVIDER.slice(from, to);
  assert.match(sync, /^if \(asked \|\| picked\.current\) return;\s*if \(followed\.current\) return;/,
    "the sync starts without asking whether a link was followed since the page loaded");
  const line = (needle: string, start = 0) => {
    const at = sync.indexOf(needle, start);
    assert.ok(at > 0, `no ${needle} in the sync any more`);
    return sync.slice(sync.lastIndexOf("\n", at) + 1, sync.indexOf("\n", at));
  };
  assert.match(line("saveProfile("), /!followed\.current/,
    "the sync fills an empty profiles.language with the language from before the press");
  // Both adopts: each is a network round trip the press can land inside.
  let chunk = sync.indexOf("await adoptLocale(");
  let seen = 0;
  for (; chunk >= 0; chunk = sync.indexOf("await adoptLocale(", chunk + 1)) {
    const apply = sync.indexOf("setLocaleState(", chunk);
    assert.ok(apply > chunk, "an adopt that is never applied");
    assert.match(sync.slice(chunk, apply), /followed\.current/,
      "the sync applies a dictionary it decided to load before the link was pressed");
    seen++;
  }
  assert.equal(seen, 2, `${seen} adopts in the sync; this guard was written for two`);
});

test("the landing's buttons are still next/link, with the language on them", () => {
  // The fix is on the reading side. Turning LangLink into a plain <a> would
  // also have worked, by making every press a full document load — and thrown
  // away the prefetch that makes /try and /auth open at once.
  const landing = withoutComments(src("components/LocalizedLanding.tsx"));
  const at = landing.indexOf("function LangLink(");
  assert.ok(at > 0, "LangLink moved or was renamed; this guard now checks nothing");
  const body = landing.slice(at, landing.indexOf("\n}\n", at));
  assert.match(body, /<Link href=\{inLang\(href, locale\)\}/);
  assert.match(landing, /import Link from "next\/link";/);
});
