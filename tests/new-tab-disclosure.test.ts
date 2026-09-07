/**
 * A link that opens a new tab has to say it opens a new tab.
 *
 * `target="_blank"` is a behaviour, and behaviour that is not in the label is a
 * claim the control does not make. "Manage billing" navigates, as far as the
 * label goes. It does not: it opens the Lemon Squeezy portal beside the app, so
 * a student on VoiceOver presses it, hears nothing, and is reading a different
 * site with no history behind it to go back through. Eight controls in this app
 * did that — the two billing links on the home screen, the one on /settings,
 * the two on /profile, the upgrade wall, the /upload switch prompt, and the
 * checkout anchor every upgrade button in the tree renders — and seven anchors
 * in the pasted privacy policy did it too.
 *
 * The rule, rather than those fifteen:
 *
 *   **Nothing the app is built from opens a new tab without saying so.**
 *
 * Every `.ts` and `.tsx` under `app/`, `components/` and `lib/` — the same set
 * `sources()` hands every other tree-wide guard here, so a link cannot escape
 * the rule by being written somewhere the rule was not looking. In JSX it is
 * enforced by allowing exactly one element in that set to carry the attribute
 * at all — the one in components/NewTabLink, which renders the disclosure
 * inside the anchor where it joins the accessible name. A ninth screen written
 * with a raw `<a target="_blank">` fails here whether or not anybody remembers
 * this file; a test naming today's eight would not.
 *
 * The privacy policy is a template literal handed to dangerouslySetInnerHTML,
 * so no component can go in it. Those are held by the same rule read against
 * the HTML: an anchor in a string that opens a new tab carries an `sr-only`
 * span saying so. See the docblock over PRIVACY_HTML for why that one is
 * spelled out in English while the JSX one comes from the dictionary.
 *
 * Comments are stripped before any of this reads a file. Three files in the
 * tree discuss `target="_blank"` in prose — components/CheckoutLink and
 * lib/plan-refresh explain why they do and don't use it — and a scan that
 * counted those would be reporting on what the code says about itself.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { sources, src, skipString, tag, tagEnd } from "./source-scan";
import { withoutComments } from "./strip-comments";
import en from "../lib/i18n/dictionaries/en";
import de from "../lib/i18n/dictionaries/de";
import es from "../lib/i18n/dictionaries/es";
import fr from "../lib/i18n/dictionaries/fr";
import hi from "../lib/i18n/dictionaries/hi";
import ja from "../lib/i18n/dictionaries/ja";
import ko from "../lib/i18n/dictionaries/ko";
import pt from "../lib/i18n/dictionaries/pt";
import si from "../lib/i18n/dictionaries/si";
import zh from "../lib/i18n/dictionaries/zh";
import { LOCALES } from "../lib/i18n/config";

/** The one file allowed to write the attribute. */
const DISCLOSING = "components/NewTabLink.tsx";

/** The key the disclosure is read from, spelled once. */
const KEY = "common.opensNewTab";

/**
 * The English sentence, read out of the dictionary rather than retyped.
 *
 * The anchors inside PRIVACY_HTML cannot call `t()` — they are characters in a
 * string handed to dangerouslySetInnerHTML — so they carry this wording
 * literally, and taking it from `en` is what keeps the two halves of the rule
 * saying the same thing when somebody rewords one of them.
 */
const SENTENCE = en.common.opensNewTab;

/** What the app is built from, comments gone. */
const TREE = (): [string, string][] =>
  sources().map(([file, text]) => [file, withoutComments(text)]);

const lineOf = (text: string, at: number) => text.slice(0, at).split("\n").length;

/**
 * Every JSX `target=` attribute in `code`, as `[index, the attribute value]`.
 *
 * String literals are stepped over rather than searched, which is what keeps
 * the privacy policy's own anchors out of this: the whole template literal is
 * skipped from its opening backtick. That is also why the walk cannot be a
 * regex — `target="_blank"` inside a 200-line HTML string is not JSX, and a
 * regex has no way to tell the two apart.
 *
 * `target=` with no space before the `=` and a `"` or `{` after it is an
 * attribute; `const target = e.target` is not, and neither is `target ===`.
 */
function targetAttrs(code: string): [number, string][] {
  const out: [number, string][] = [];
  for (let i = 0; i < code.length; i++) {
    if (code.startsWith("target=", i) && !/[a-zA-Z]/.test(code[i - 1] ?? " ")) {
      const open = code[i + "target=".length];
      if (open === '"' || open === "'") {
        const end = skipString(code, i + "target=".length);
        out.push([i, code.slice(i + "target=".length + 1, end)]);
        i = end;
        continue;
      }
      if (open === "{") {
        // `target={cond ? "_blank" : "_self"}` — the whole expression, so a
        // computed new tab is not a way around this.
        let depth = 0;
        let j = i + "target=".length;
        for (; j < code.length; j++) {
          const c = code[j];
          if (c === '"' || c === "'" || c === "`") { j = skipString(code, j); continue; }
          if (c === "{") depth++;
          else if (c === "}" && --depth === 0) break;
        }
        out.push([i, code.slice(i + "target=".length, Math.min(j + 1, code.length))]);
        i = j;
        continue;
      }
    }
    const c = code[i];
    if (c === '"' || c === "'" || c === "`") i = skipString(code, i);
  }
  return out;
}

test("only the link that discloses a new tab is allowed to open one", () => {
  const raw: string[] = [];
  for (const [file, code] of TREE()) {
    for (const [at, value] of targetAttrs(code)) {
      if (!value.includes("_blank")) continue;
      if (file === DISCLOSING) continue;
      raw.push(`${file}:${lineOf(code, at)}`);
    }
  }
  assert.deepEqual(
    raw,
    [],
    `these open a new tab without saying so — render <NewTabLink href=…> from ${DISCLOSING} instead`,
  );
});

test("and it is a link, and it does disclose", () => {
  // The rule above is only worth anything while the one exemption earns it. A
  // NewTabLink that stopped rendering the sentence would empty this whole file
  // out: nothing else in the tree carries the attribute, so every other test
  // here would still pass over a tree where no link says anything.
  const code = withoutComments(src(DISCLOSING));

  // Premise change, 2026-09-04: this used to take the FIRST anchor in the file
  // and assert it opened a tab. The file now renders two, because the boss loop
  // found that `target="_blank"` inside Meta's in-app browser opens a second
  // webview with no way back, is ignored, or drops the visitor into the system
  // browser with no session — and the link this component carries is the
  // cancel route a buyer is promised on /upgrade. So there is a same-tab branch
  // for that browser, and it is deliberately first, where an early return
  // belongs. "The first anchor" was never the thing being asserted; "the anchor
  // that discloses" was. This finds that one by the disclosure it renders.
  const disclosed = code.indexOf("sr-only");
  assert.notEqual(disclosed, -1, `${DISCLOSING} no longer renders the disclosure`);
  const at = code.lastIndexOf("<a ", disclosed);
  assert.notEqual(at, -1, `${DISCLOSING} no longer renders an anchor`);

  const open = tag(code, at);
  assert.match(open, /target=["']_blank["']/, "the exempt element is not the one opening a tab");

  // And the branch that opens no tab must carry no attribute claiming it does,
  // and no disclosure of a tab that never opens. Added with the branch: without
  // it, a later edit could give the in-app path `target="_blank"` back and
  // every assertion in this file would still pass.
  const sameTab = tag(code, code.indexOf("<a "));
  assert.notEqual(at, code.indexOf("<a "), `${DISCLOSING} lost its same-tab branch`);
  assert.doesNotMatch(sameTab, /target=/, "the in-app branch claims a new tab");
  // A new tab handed a live `window.opener` can navigate the tab it came from.
  assert.match(open, /rel=["'][^"']*noopener[^"']*["']/, "the opened page keeps a handle on this one");
  assert.match(open, /rel=["'][^"']*noreferrer[^"']*["']/);

  const close = code.indexOf("</a>", at);
  assert.notEqual(close, -1, `${DISCLOSING}: the anchor never closes`);
  const inside = code.slice(tagEnd(code, at), close);

  // Inside the anchor, not beside it: the disclosure is part of the accessible
  // name of the control, which is the only place it is read at the moment the
  // reader has to decide whether to press.
  assert.match(
    inside,
    /className=\{?["'][^"']*\bsr-only\b[^"']*["']\}?[\s\S]{0,200}?t\(\s*["']common\.opensNewTab["']/,
    "the disclosure is not an sr-only element inside the anchor",
  );
  // `hidden` and `display: none` are not announced either — that would be a
  // comment, not a disclosure.
  assert.doesNotMatch(inside, /className=\{?["'][^"']*\bhidden\b/, "a hidden disclosure discloses nothing");
  // And it is drawn every time, not under a condition some caller can miss.
  assert.doesNotMatch(inside, /&&\s*<span/, "the disclosure is conditional");
});

/**
 * The disclosing text inside an anchor's children, if there is any.
 *
 * `sr-only` and the sentence, in that order and in the same element: a span
 * carrying the class but some other words is not a disclosure, and the sentence
 * sitting in visible body text next to the link is not one either — it has to
 * be the part of the anchor a screen reader reads out as the control's name.
 */
const discloses = (inner: string) =>
  new RegExp(
    `class=["'][^"']*\\bsr-only\\b[^"']*["'][^>]*>[^<]{0,40}?${SENTENCE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`,
  ).test(inner);

test("every anchor in an HTML string says it too", () => {
  // The privacy policy is the only one today. Written over every string literal
  // the app is built from, so the next pasted document inherits it.
  const missing: string[] = [];
  for (const [file, code] of TREE()) {
    for (let i = 0; i < code.length; i++) {
      const c = code[i];
      if (c !== '"' && c !== "'" && c !== "`") continue;
      const end = skipString(code, i);
      const literal = code.slice(i + 1, end);
      i = end;
      // Generous bounds: two of these anchors wrap a sentence, and one wraps a
      // URL sixty characters long inside a paragraph of legal prose.
      for (const m of literal.matchAll(/<a\b[^>]*>([\s\S]{0,600}?)<\/a>/g)) {
        if (!/target=["']_blank["']/.test(m[0])) continue;
        if (discloses(m[1])) continue;
        missing.push(`${file}:${lineOf(code, i)} — ${m[0].slice(0, 90)}`);
      }
    }
  }
  assert.deepEqual(missing, [], "these HTML anchors open a new tab and no sr-only text says so");
});

test("the scan can tell JSX from the HTML it renders as a string", () => {
  // Both halves of the pair above pass by finding nothing, which is also what a
  // walk that has stopped walking returns. So: known answers.
  const jsx = [
    'const a = <a href={u} target="_blank" rel="noopener noreferrer">x</a>;',
    "const b = <a href={u} target={open ? \"_blank\" : \"_self\"}>y</a>;",
    'const HTML = `<p>see <a target="_blank" href="https://x.test">x</a></p>`;',
    "const target = e.target; if (target === el) return;",
  ].join("\n");
  assert.deepEqual(
    targetAttrs(jsx).map(([, v]) => v),
    ["_blank", '{open ? "_blank" : "_self"}'],
    "the walk either missed a JSX target or read one out of a string",
  );

  // And the HTML half sees the anchor the JSX half skipped.
  const found = [...jsx.matchAll(/<a\b[^>]*>([\s\S]{0,600}?)<\/a>/g)].filter((m) =>
    /target=["']_blank["']/.test(m[0]),
  );
  assert.equal(found.length, 2, "the anchor pattern stopped matching this shape");

  // `discloses` passes by finding something, so it fails safe the other way:
  // known answers for what it must accept and what it must not.
  assert.ok(discloses(`x<span class="sr-only"> ${SENTENCE}</span>`), "the real shape stopped counting");
  assert.ok(!discloses(`x<span class="sr-only"> (external)</span>`), "sr-only alone counted as disclosure");
  assert.ok(!discloses(`x<span> ${SENTENCE}</span>`), "visible text counted as an accessible disclosure");
  assert.ok(!discloses("x"), "an anchor with no disclosure at all counted");
});

test("all ten locales have a sentence to disclose with", () => {
  // `Dictionary = typeof en` makes a missing key a compile error rather than a
  // failure here — but a key that resolves to an empty string compiles, and
  // renders a control that discloses nothing.
  const dicts: Record<string, { common: { opensNewTab?: string } }> = {
    en, de, es, fr, hi, ja, ko, pt, si, zh,
  };
  assert.deepEqual(Object.keys(dicts).sort(), [...LOCALES].sort(), "a locale has no dictionary here");
  for (const [locale, dict] of Object.entries(dicts)) {
    const value = dict.common.opensNewTab;
    assert.equal(typeof value, "string", `${locale}: ${KEY} is not a sentence`);
    assert.ok((value ?? "").trim().length > 3, `${locale}: ${KEY} is ${JSON.stringify(value)}`);
    // And in that locale's own language. The English sentence copied into si.ts
    // is a Sinhala reader's screen reader saying nine English words in the
    // middle of a Sinhala button — which is how the control fails to disclose
    // for exactly the reader least able to guess what it meant. Sinhala is a
    // real audience here, not a placeholder waiting for a translator.
    if (locale === "en") continue;
    assert.notEqual(value, SENTENCE, `${locale}: ${KEY} is still the English sentence`);
    assert.doesNotMatch(
      value ?? "",
      /new tab/i,
      `${locale}: ${KEY} is written in English — ${JSON.stringify(value)}`,
    );
  }
});
