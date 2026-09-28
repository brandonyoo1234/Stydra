import { DEFAULT_LOCALE, LOCALES, LOCALE_NAMES, type Locale } from "./config";
import { SITE_ORIGIN } from "../public-pages";
import type { Dictionary } from "./index";
import de from "./dictionaries/de";
import en from "./dictionaries/en";
import es from "./dictionaries/es";
import fr from "./dictionaries/fr";
import hi from "./dictionaries/hi";
import ja from "./dictionaries/ja";
import ko from "./dictionaries/ko";
import pt from "./dictionaries/pt";
import si from "./dictionaries/si";
import zh from "./dictionaries/zh";
import {
  FP_GLOBAL,
  FP_LABEL_ATTR,
  FP_LANG_ATTR,
  FP_PLACEHOLDER_ATTR,
  FP_SPLIT_ATTR,
  FP_SPLIT_PATTERN,
  FP_TEXT_ATTR,
  languageButtonLabel,
} from "./first-paint";

/**
 * The script that writes the reader's language into /auth's prerendered form
 * before the JavaScript arrives. ./first-paint.ts says why, and how the page
 * marks the words.
 *
 * Server-only: the table holds every locale's copy of these strings, so it is
 * built from the dictionaries here and inlined into the HTML by
 * app/auth/layout.tsx. The client bundle never carries it.
 *
 * The dictionaries are imported statically, not through `loadDictionary`, so
 * the table is built synchronously. The layout wraps the script in its own
 * Suspense boundary; app/auth/layout.tsx says why that matters for how soon
 * the form paints.
 */
const DICTIONARIES: Record<Locale, Dictionary> = { en, es, fr, pt, de, hi, zh, ja, ko, si };

/**
 * Every key the prerendered form marks. The HTML is rendered once, as a
 * signed-out sign-up visit, so only these words are ever in it.
 * tests/auth-first-paint.test.ts renders the page and fails if a translated
 * word in the form is unmarked, or if a key here is marked nowhere.
 *
 * It costs bytes for every reader, English included: each key's string in
 * nine languages.
 *
 * The last five are outside the form: the language button's name, and the
 * line under the form for a reader in an app's browser. That line is the
 * largest text on the first screen, so it was the page's LCP, in English for
 * every reader until hydration.
 */
export const AUTH_FIRST_PAINT_KEYS = [
  "auth.createAccount",
  "auth.signupSubtitle",
  "growth.auth.google",
  "growth.auth.orEmail",
  "auth.email",
  "auth.emailPlaceholder",
  "auth.password",
  "auth.passwordPlaceholder",
  "auth.show",
  "auth.signup",
  "auth.agree",
  "auth.termsOfService",
  "auth.privacyPolicy",
  "auth.haveAccount",
  "common.loading",
  "nav.language",
  "growth.webview.heading",
  "growth.webview.short",
  "growth.webview.copyLink",
  "common.dismiss",
] as const;

type Key = (typeof AUTH_FIRST_PAINT_KEYS)[number];

/** The host the in-app browser line names, as components/BrowserHint.tsx fills it. */
const SITE_HOST = new URL(SITE_ORIGIN).host;

/**
 * Keys whose element shows more than the dictionary's string: the page fills
 * it in, so the table holds it filled in the same way.
 */
const FORMAT: Partial<Record<Key, (value: string, locale: Locale) => string>> = {
  "growth.webview.short": (value) => value.replace(/\{host\}/g, SITE_HOST),
  "nav.language": (value, locale) => languageButtonLabel(value, LOCALE_NAMES[locale]),
};

/**
 * What the page shows for `key` in `locale`, given the dictionary's `value`.
 * The same thing the table holds, so tests can hold the page to it.
 */
export function authFirstPaintWord(key: string, value: string, locale: Locale): string {
  const format = FORMAT[key as Key];
  return format ? format(value, locale) : value;
}

/** Reads a key from one dictionary, and nothing else. No English fallback. */
function lookup(dictionary: unknown, key: string): unknown {
  return key.split(".").reduce<unknown>(
    (node, part) => (node && typeof node === "object" ? (node as Record<string, unknown>)[part] : undefined),
    dictionary,
  );
}

/** The placeholders of a split sentence, in order: "{terms},{privacy}". */
function placeholderOrder(s: string): string {
  return (s.match(new RegExp(FP_SPLIT_PATTERN.source, "g")) ?? []).join(",");
}

/**
 * One locale's strings, in the order of AUTH_FIRST_PAINT_KEYS.
 *
 * An entry is null when the script must leave the English there:
 *  - the key is missing or is not a plain string;
 *  - a split sentence's placeholders are in a different order from English's.
 *    The links are fixed in the English order, so it would put the wrong link
 *    text in the reader's order.
 *  - a string the page fills in still has a `{placeholder}` after filling:
 *    the translation names one the page does not send.
 */
export function authFirstPaintRow(dictionary: unknown, english: unknown, locale: Locale): Array<string | null> {
  return AUTH_FIRST_PAINT_KEYS.map((key) => {
    const value = lookup(dictionary, key);
    if (typeof value !== "string") return null;
    const source = lookup(english, key);
    if (typeof source === "string" && placeholderOrder(value) !== placeholderOrder(source)) return null;
    if (!FORMAT[key]) return value;
    const word = authFirstPaintWord(key, value, locale);
    return /\{\w+\}/.test(word) ? null : word;
  });
}

/** Every locale's row. English has none; the HTML is already English. */
export function authFirstPaintTable(): Record<string, Array<string | null>> {
  const table: Record<string, Array<string | null>> = {};
  for (const locale of LOCALES) {
    if (locale === DEFAULT_LOCALE) continue;
    table[locale] = authFirstPaintRow(DICTIONARIES[locale], DICTIONARIES[DEFAULT_LOCALE], locale);
  }
  return table;
}

/**
 * Set on <html> by the script, from the rewrite until the page's `load` event,
 * for readers whose script has a web font: Sinhala (127 KB) and Devanagari
 * (121 KB), one variable file each.
 *
 * Before this script, those words first appeared at hydration, after `load`,
 * so the file came after the JavaScript. Written at first paint, they sent the
 * browser for it at once, at a higher priority than every script: on Slow 4G a
 * Sinhala reader's form hydrated 1.25 s later and `load` came 4.5 s later. The
 * rule below draws the words in a system face meanwhile, as `font-display:
 * swap` did anyway until the file arrived, and the file is asked for when the
 * attribute goes.
 */
export const FP_FONT_ATTR = "data-fp-font";

/** The locales whose web font waits, and the stack they read in meanwhile. */
const FONT_WAIT: Record<string, string> = {
  // The face Chrome's own lookup returned on Apple platforms. Naming it spares
  // that lookup; see lib/i18n/sinhala-fonts.ts.
  si: `var(--font-geist-sans), "Sinhala Sangam MN", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`,
  hi: `var(--font-geist-sans), -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`,
};

/**
 * The stylesheet for FP_FONT_ATTR. It outranks globals.css's
 * `html[data-lang="si"] body` and `.font-display` rules by one attribute.
 */
export function authFirstPaintStyle(): string {
  return Object.entries(FONT_WAIT)
    .map(([locale, stack]) => {
      const root = `html[${FP_FONT_ATTR}][data-lang="${locale}"]`;
      return `${root} body,${root} .font-display{font-family:${stack}}`;
    })
    .join("");
}

/** JSON that is safe inside an inline <script>, whatever the translators wrote. */
function inlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/[<]/g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * The script. It reads `data-lang`, which lib/i18n/pre-hydration.ts has
 * already set in the head, and does nothing for English or for a language
 * with no row.
 *
 * Written in ES5 by hand, like pre-hydration.ts, because it ships as source
 * and nothing transpiles it. The whole body is in a try, so a failure leaves
 * the English, which is the page as it was.
 *
 * Every write is recorded with what was there before, and `settle`, left on
 * `window[FP_GLOBAL]`, puts the English back if the page turns out not to be
 * in the language written. `settleFirstPaint` in ./first-paint.ts says when.
 */
export function authFirstPaintScript(table: Record<string, Array<string | null>>): string {
  const T = inlineJson(table);
  const K = inlineJson(AUTH_FIRST_PAINT_KEYS);
  const t = JSON.stringify(FP_TEXT_ATTR);
  const ph = JSON.stringify(FP_PLACEHOLDER_ATTR);
  const la = JSON.stringify(FP_LABEL_ATTR);
  const lg = JSON.stringify(FP_LANG_ATTR);
  const sp = JSON.stringify(FP_SPLIT_ATTR);
  const fa = JSON.stringify(FP_FONT_ATTR);
  const G = JSON.stringify(FP_GLOBAL);
  const F = inlineJson(Object.keys(FONT_WAIT));
  // Without the capture group: the text parts only, which are the spans.
  const cut = new RegExp(FP_SPLIT_PATTERN.source.replace(/^\(|\)$/g, "")).toString();
  return [
    "(function(){try{",
    `var T=${T},K=${K},d=document,g=d.documentElement.getAttribute("data-lang");`,
    "if(!Object.prototype.hasOwnProperty.call(T,g))return;",
    "var r=T[g],m={},W=[],i,j,n,e,v,p,s,c;",
    // put(element, attribute, or null for the text, word): writes it and
    // records [element, attribute, what was there, what was written].
    "function put(e,a,v){var o=a?e.getAttribute(a):e.textContent;if(o===v)return;W.push([e,a,o,v]);if(a)e.setAttribute(a,v);else e.textContent=v;}",
    // settle(language): the page is in that language. For any other than the
    // one written, what was there goes back wherever the script's word still
    // is. Text goes back into the element's one text node, which is React's
    // own after hydration; a textContent write would swap in a node React
    // does not know, and its later updates would miss the screen.
    `window[${G}]={settle:function(l){var x=W,k,q,o,f;W=[];if(l===g)return;`,
    "for(k=x.length-1;k>=0;k--){q=x[k];o=q[1]?q[0].getAttribute(q[1]):q[0].textContent;if(o!==q[3])continue;",
    "if(q[1]){if(q[2]===null)q[0].removeAttribute(q[1]);else q[0].setAttribute(q[1],q[2]);continue;}",
    "f=q[0].firstChild;if(f&&f===q[0].lastChild&&f.nodeType===3)f.nodeValue=q[2];else q[0].textContent=q[2];}}};",
    "for(i=0;i<K.length;i++)if(typeof r[i]===\"string\")m[K[i]]=r[i];",
    `n=d.querySelectorAll("["+${t}+"]");`,
    `for(i=0;i<n.length;i++){e=n[i];v=m[e.getAttribute(${t})];if(typeof v==="string")put(e,null,v);}`,
    `n=d.querySelectorAll("["+${ph}+"]");`,
    `for(i=0;i<n.length;i++){e=n[i];v=m[e.getAttribute(${ph})];if(typeof v==="string")put(e,"placeholder",v);}`,
    `n=d.querySelectorAll("["+${la}+"]");`,
    `for(i=0;i<n.length;i++){e=n[i];v=m[e.getAttribute(${la})];if(typeof v==="string")put(e,"aria-label",v);}`,
    `n=d.querySelectorAll("["+${lg}+"]");`,
    "for(i=0;i<n.length;i++)put(n[i],\"lang\",g);",
    `n=d.querySelectorAll("["+${sp}+"]");`,
    `for(i=0;i<n.length;i++){e=n[i];v=m[e.getAttribute(${sp})];if(typeof v!=="string")continue;`,
    `p=v.split(${cut});s=[];c=e.children;`,
    'for(j=0;j<c.length;j++)if(c[j].tagName==="SPAN")s.push(c[j]);',
    // A different number of parts means a different sentence shape: leave it.
    "if(s.length===p.length)for(j=0;j<s.length;j++)put(s[j],null,p[j]);}",
    // The web font waits for `load`; see FP_FONT_ATTR.
    `for(i=0;i<${F}.length;i++)if(${F}[i]===g){e=d.documentElement;e.setAttribute(${fa},"");`,
    `window.addEventListener("load",function(){e.removeAttribute(${fa});});}`,
    "}catch(x){}})();",
  ].join("");
}
